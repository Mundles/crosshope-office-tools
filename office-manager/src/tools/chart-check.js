// ---------- Chart check (read only) ----------
// Three parts: (a) small readers, one per place the facts come from; (b) the
// parsers and the rules, evaluateChart(), near the top of this file, which need
// no page; (c) the panel. Every reader only READS: a GET of a page or a list, or
// one of the list POSTs in READ_ONLY_POST. When a read fails, or the answer does
// not look as expected, the reader returns { unknown: true } and the panel shows
// "Couldn't check". The pages and lists were seen on the live site on 5 Dec 2026
// (read only, on a test chart, signed in as Director of Operations), and again
// on a demo chart on 6 Dec 2026, which is where 0.1.2's three fixes come from.
// TODO(live): these reads were only tried under the Director of Operations sign-in. Run Chart check once under
// the office manager's OWN sign-in and compare each row with the chart: the chart page (payer table, emergency
// box), /payor/<id>, the diagnosis list, the consent list and the appointments list. A sign-in without one of
// those rights should give "Couldn't check"; make sure none of them answers with an empty list instead.
var CK = (function () {
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var strip = DCH.strip;
  var JSON_H = { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json' };
  // The time now at the clinic (Central), as "YYYY-MM-DDTHH:MM".
  var nowCentral = function () {
    var p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
    var g = function (t) { return (p.find(function (x) { return x.type === t; }) || {}).value; };
    return g('year') + '-' + g('month') + '-' + g('day') + 'T' + (g('hour') === '24' ? '00' : g('hour')) + ':' + g('minute');
  };

  // (a) readers. Each returns plain facts, or { unknown: true }.

  // readAdmission: the census list and the admissions list, the same two reads
  // the Discharge button makes. Also fills in the other id (chart or inquiry)
  // and the open admission's episode id, which the consent list needs.
  // A census row has no episode id (its current_episode is something else).
  async function readAdmission(ctx) {
    var cen = await DCH.post('/home/census', { draw: 1, start: 0, length: 2000, 'programfilter[]': 0 });
    if (!cen || !Array.isArray(cen.data)) return { unknown: true };
    var rows = cen.data.filter(function (r) { return (ctx.clientId ? String(r.client_id) === String(ctx.clientId) : String(r.inquiry_id) === String(ctx.inquiryId)) && String(r.isdc) !== '1'; });
    var row = rows.filter(function (r) { return /Cross Hope/i.test(strip(r.location)); })[0] || rows[0];
    if (!row) return { admitted: false };
    ctx.clientId = ctx.clientId || String(row.client_id || '');
    ctx.inquiryId = ctx.inquiryId || String(row.inquiry_id || '');
    // For the Insurance button only (0.2.0): the census row's own name ("last|first") and, when the row has
    // one, its date of birth. Kept on ctx, never put in a Chart check row.
    ctx.censusName = String(row.lnamefname || '');
    ctx.censusDob = strip(row.dob || row.dateofbirth || row.birthdate || '');
    // `payor` is the payer name on the census row. The rules use it only when the chart's own payer table
    // could not be read (see evaluateChart).
    var out = { admitted: true, program: strip(row.pgmname), since: strip(row.datepgmadmission), location: strip(row.location), payerName: strip(row.payor) };
    try {
      var adm = await DCH.post('/admission/getadmissionsdatatable', { inquiry_id: ctx.inquiryId, client_id: ctx.clientId, profile: 'client', draw: 1 });
      if (adm && Array.isArray(adm.data)) {
        var open = adm.data.filter(function (a) { return /admitted/i.test(strip(a.status)); })[0];
        var ep = open ? strip(open.episode_id) : '';
        out.openAdmission = !!open;
        out.episodeId = ctx.episodeId = /^\d+$/.test(ep) ? ep : '';
        // 0.3.0: every episode on the chart (newest first, at most 5). Consents follow the episode they were made in,
        // so a patient moved from PHP to IOP (a new episode) can have signed consents on the earlier one.
        ctx.episodeIds = uniq([ctx.episodeId].concat(adm.data.map(function (a) { return strip(a.episode_id); }))).filter(function (x) { return /^\d+$/.test(x); }).slice(0, 5);
      }
    } catch (e) {}
    return out;
  }

  // The chart page, read once per check and shared by readPayers and readContacts (kept on ctx, which lives
  // only as long as one check). LightningStep sends the whole chart for any section; this is the address that
  // was seen. Gives the page's HTML, or null when it could not be read.
  function chartPage(ctx) {
    if (!ctx.clientId) return Promise.resolve(null);
    if (!ctx.chartHtml) {
      ctx.chartHtml = chotFetch('/client/index/' + encodeURIComponent(ctx.clientId) + '?section=finance', { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } }).then(function (res) {
        if (!res.ok || String(res.url || '').indexOf('/client/index/' + ctx.clientId) < 0) return null;
        return res.text();
      }).catch(function () { return null; });
    }
    return ctx.chartHtml;
  }

  // readPayers: the payer table on the chart page, then the primary payer's own page for the "verified" box
  // and whether a member ID is filled in. Only ACTIVE payers go in the list. The member ID and the policy
  // number are never kept: parsePayerView() hands back yes or no.
  async function readPayers(ctx, adm) {
    var censusName = (adm && adm.payerName) || '';
    var html = await chartPage(ctx);
    var rows = html ? parsePayerRows(html) : null;
    // No chart yet, no payer table, or a row whose Active? answer can't be read: fall back to the count.
    if (!rows || rows.some(function (r) { return r.active === null; })) return readPayerCount(ctx, censusName);
    var active = rows.filter(function (r) { return r.active === true; });
    var prim = active.filter(function (r) { return r.primary; })[0], view = null;
    if (prim) {
      try {
        var res = await chotFetch('/payor/' + encodeURIComponent(prim.id), { credentials: 'same-origin' });
        if (res.ok && String(res.url || '').indexOf('/payor/' + prim.id) > -1) view = parsePayerView(await res.text());
      } catch (e) {}
      if (view && view.unknown) view = null; // not a payer's page (a sign-in page, say): go by the table alone
    }
    var list = active.map(function (r) {
      var v = r === prim ? view : null;
      return { name: r.name, primary: r.primary, verified: v && typeof v.verified === 'boolean' ? v.verified : r.listVerified, hasMemberId: v ? v.hasMemberId : null, subscriberAddress: v && typeof v.subscriberAddress === 'boolean' ? v.subscriberAddress : null };
    });
    return { count: rows.length, censusPayerName: censusName, list: list };
  }
  // readPayerRows (0.2.0, for the Insurance button): every row of the chart's payer table, active or not, as
  // parsePayerRows() gives them: { id, type, name, priority, primary, active, listVerified }. null when the
  // table could not be read. A fresh ctx reads the chart page afresh.
  async function readPayerRows(ctx) {
    var html = await chartPage(ctx);
    return html ? parsePayerRows(html) : null;
  }
  // The fallback: the Payers list on the inquiry page, the same read New patient uses to see that a payer
  // saved. It only gives how many payers there are (list: null), so Primary, Verified and the member ID show
  // "Couldn't check".
  async function readPayerCount(ctx, censusName) {
    if (!ctx.inquiryId) return { unknown: true };
    var res = await chotFetch('/inquiry/show/' + ctx.inquiryId + '?section=payors', { credentials: 'same-origin' });
    if (!res.ok || String(res.url || '').indexOf('/inquiry/show/' + ctx.inquiryId) < 0) return { unknown: true };
    var ph = await res.text();
    var ids = uniq((ph.match(/\/payor\/(\d+)\/edit/g) || []).map(function (x) { return x.match(/\d+/)[0]; }));
    return { count: ids.length, censusPayerName: censusName, list: null };
  }

  // readAddress (0.9.0): the address on the chart's ACTIVE demographics record. The chart page (chartPage) links
  // each demographics record as /demographic/<id>/edit; a chart keeps older, inactive ones, so each is opened (at
  // most 4) and the one whose Active box is ticked is used. Gives { filled, missing } or { unknown: true }.
  // A claim copies the client address from here, so a blank one fails "Client Address ... is missing!".
  async function readAddress(ctx) {
    if (!ctx.clientId) return undefined; // an inquiry with no chart yet: the line is left out, not "Couldn't check"
    var html = await chartPage(ctx);
    if (!html) return { unknown: true };
    // Newest first (the highest id), at most 8.
    var ids = uniq((html.match(/\/demographic\/(\d+)\/edit/g) || []).map(function (x) { return x.match(/\d+/)[0]; })).sort(function (a, b) { return b - a; }).slice(0, 8);
    var read = [];
    for (var i = 0; i < ids.length; i++) {
      try {
        var res = await chotFetch('/demographic/' + ids[i] + '/edit', { credentials: 'same-origin' });
        if (!res.ok || String(res.url || '').indexOf('/demographic/' + ids[i]) < 0) continue;
        var d = parseDemographicAddress(await res.text());
        if (d.unknown) continue;
        if (d.active) return { filled: d.filled, missing: d.missing };
        read.push(d);
      } catch (e) {}
    }
    // Only one record and its Active box couldn't be read as ticked: it's the chart's only address, so use it.
    if (ids.length === 1 && read.length === 1) return { filled: read[0].filled, missing: read[0].missing };
    return { unknown: true };
  }

  // readAllergies: the Allergies table in the chart's Medical section, read in a
  // hidden frame the same way New patient reads it before and after it adds one.
  // (The chart page read by chartPage() can't be used for this: in that HTML the
  // table always says "No allergies to display". The rows are filled in later by script.)
  async function readAllergies(ctx) {
    if (!ctx.clientId) return { unknown: true };
    var fr;
    try {
      fr = await NP.frame('/client/index/' + ctx.clientId + '?section=medicalassess');
      var w = fr.contentWindow; await NP.idle(w);
      for (var k = 0; k < 20 && !w.document.querySelector('#taballergies table tbody tr'); k++) await sleep(300);
      var trs = [].slice.call(w.document.querySelectorAll('#taballergies table tbody tr'));
      if (!trs.length) return { unknown: true };
      var rows = trs.filter(function (tr) { return !/No allergies to display/i.test(tr.textContent); }).map(function (tr) { return tr.textContent.replace(/\s+/g, ' ').trim(); });
      // Seen live (6 Dec 2026): a saved NKDA allergy shows in this table as a row that reads NKDA.
      return { count: rows.length, nkda: rows.some(function (t) { return /\bNKDA\b|no known/i.test(t); }) };
    } finally { try { if (fr) fr.remove(); } catch (e) {} }
  }

  // readContacts: the emergency contact box on the chart page (the same read as readPayers).
  async function readContacts(ctx) {
    var html = await chartPage(ctx);
    return html ? parseEmergency(html) : { unknown: true };
  }

  // readDiagnosis: the diagnosis list of the open admission's episode. The id in the address is the EPISODE
  // id (readAdmission finds it), and clientId rides along. With a client id in the address LightningStep sends
  // another patient's rows, so without both ids this says "unknown", and pickPrimaryDiagnosis() checks that
  // every row that comes back is this patient's. Only "is there an active primary one" is kept.
  async function readDiagnosis(ctx) {
    if (!ctx.clientId || !ctx.episodeId) return { unknown: true };
    var res = await chotFetch('/clientdx/profile/records/' + encodeURIComponent(ctx.episodeId) + '?clientId=' + encodeURIComponent(ctx.clientId), { credentials: 'same-origin', headers: JSON_H });
    return res.ok ? pickPrimaryDiagnosis(await res.json(), ctx.clientId) : { unknown: true };
  }

  // readConsents: the list of consents on the chart. LightningStep sends no rows at all when the episode id
  // is left out, so without the open admission's episode (readAdmission) this says "unknown", never "none".
  // The titles are only matched by the rules. They are never shown, logged or stored.
  // 0.3.0: read for every episode on the chart (ctx.episodeIds), not only the open one, and joined. Seen 6 Dec 2026:
  // one patient in IOP had all their consents on the earlier PHP episode. If any one read fails: unknown.
  async function readConsents(ctx) {
    if (!ctx.clientId || !ctx.inquiryId || !ctx.episodeId) return { unknown: true };
    return consentsFor(ctx.inquiryId, ctx.clientId, ctx.episodeIds && ctx.episodeIds.length ? ctx.episodeIds : [ctx.episodeId]);
  }
  async function consentsFor(inq, cid, eps) {
    var list = [];
    for (var n = 0; n < eps.length; n++) {
      var j = await DCH.post('/listconsent/getconsents', { inquiry_id: inq, clientId: cid, episode_id: eps[n], filterByEntity: 1 });
      var got = j && !j.practice ? parseConsents(j) : { unknown: true };
      if (got.unknown) return { unknown: true };
      list = list.concat(got.list);
    }
    return { list: list };
  }

  // readAppointments: this person's upcoming calendar entries, ten at a time. ("timeframe=past" also works;
  // "future" is refused.) A patient in a program has a group session on most days, so the first ten rows can
  // all be group sessions. It reads the next page only while no one-to-one appointment has been found and the
  // list says it has more rows, and never more than APPT_PAGES pages.
  // TODO(live): only page=1 of this list was seen live. Check on a patient with more than ten upcoming calendar
  // entries that page=2 answers with the NEXT ten rows (not the same ten, and not an error).
  var APPT_PAGES = 5;
  async function readAppointments(ctx) {
    if (!ctx.inquiryId) return { unknown: true };
    var rows = [], out = { unknown: true };
    for (var page = 1; page <= APPT_PAGES; page++) {
      var j = null;
      try {
        var res = await chotFetch('/api/v1/inquiries/' + encodeURIComponent(ctx.inquiryId) + '/appointments?timeframe=upcoming&page=' + page + '&per_page=10', { credentials: 'same-origin', headers: { 'Accept': 'application/json' } });
        if (res.ok) j = await res.json();
      } catch (e) {}
      if (!j || !Array.isArray(j.data)) break; // this page did not come: go by the pages that did
      rows = rows.concat(j.data);
      var total = j.meta ? Number(j.meta.total) || 0 : 0;
      out = pickNextAppointment({ data: rows, meta: { total: total } }, nowCentral());
      if (out.next || !j.data.length || rows.length >= total) break;
    }
    return out;
  }

  // readAdmission runs first, because the others need the ids it finds. The rest run side by side.
  async function gather() {
    var ctx = { clientId: (location.pathname.match(/\/client\/index\/(\d+)/) || [])[1] || '', inquiryId: (location.pathname.match(/\/inquiry\/show\/(\d+)/) || [])[1] || '' };
    var safe = function (fn) { return Promise.resolve().then(fn).catch(function () { return { unknown: true }; }); };
    var admission = await safe(function () { return readAdmission(ctx); });
    var rest = await Promise.all([readPayers, readContacts, readAllergies, readDiagnosis, readConsents, readAppointments, readAddress].map(function (fn) { return safe(function () { return fn(ctx, admission); }); }));
    var out = { ids: { clientId: ctx.clientId, inquiryId: ctx.inquiryId }, admission: admission, payers: rest[0], contacts: rest[1], allergies: rest[2], diagnosis: rest[3], consents: rest[4], appointments: rest[5] };
    if (rest[6] !== undefined) out.address = rest[6]; // left out (not checked) for an inquiry with no chart yet
    return out;
  }

  // (c) the panel
  var LOOK = { ok: { color: '#166534', bg: '#f0fdf4', word: 'Done' }, missing: { color: '#b91c1c', bg: '#fef2f2', word: 'Missing' }, warn: { color: '#b45309', bg: '#fffbeb', word: 'Look' } };
  function render(box, items) {
    var body = box.querySelector('#chot-check-body'); body.innerHTML = '';
    var n = { ok: 0, missing: 0, warn: 0 };
    items.forEach(function (it) { n[it.status] = (n[it.status] || 0) + 1; });
    var sum = document.createElement('div'); sum.style.cssText = 'margin:6px 0 10px;font-weight:600';
    sum.textContent = (n.missing ? n.missing + ' to fix' : 'Nothing to fix') + ', ' + n.warn + ' to look at, ' + n.ok + ' done.';
    body.appendChild(sum);
    ['missing', 'warn', 'ok'].forEach(function (status) {
      items.filter(function (it) { return it.status === status; }).forEach(function (it) {
        var k = LOOK[it.status] || LOOK.warn;
        var row = document.createElement('div');
        row.setAttribute('data-check', it.id); row.setAttribute('data-status', it.status);
        row.style.cssText = 'display:flex;gap:10px;align-items:flex-start;padding:8px 10px;margin:5px 0;border-radius:8px;border-left:6px solid ' + k.color + ';background:' + k.bg;
        var tag = document.createElement('span'); tag.textContent = k.word; tag.style.cssText = 'flex:0 0 62px;font-weight:700;color:' + k.color; row.appendChild(tag);
        var mid = document.createElement('div'); mid.style.cssText = 'flex:1';
        var lab = document.createElement('b'); lab.textContent = it.label; mid.appendChild(lab);
        var det = document.createElement('div'); det.style.cssText = 'color:#333;font-size:14px'; det.textContent = it.detail; mid.appendChild(det);
        row.appendChild(mid);
        if (it.fixUrl && it.status !== 'ok') {
          var a = document.createElement('a'); a.href = it.fixUrl; a.textContent = it.status === 'missing' ? 'Fix' : 'Open';
          a.style.cssText = 'flex:0 0 auto;align-self:center;padding:5px 12px;border-radius:8px;background:' + k.color + ';color:#fff;font-weight:700;text-decoration:none';
          row.appendChild(a);
        }
        body.appendChild(row);
      });
    });
  }
  async function open() {
    var old = document.getElementById('chot-check');
    if (old) { old.remove(); return; }
    var box = document.createElement('div');
    box.id = 'chot-check';
    box.style.cssText = 'position:fixed;top:40px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;border:3px solid #7c3aed;border-radius:12px;padding:16px;width:min(680px,96vw);max-height:88vh;overflow:auto;font:15px system-ui,"Segoe UI",sans-serif;color:#111;box-shadow:0 8px 30px rgba(0,0,0,.3)';
    box.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">Chart check</b><span><button type="button" id="chot-check-again" style="border:1px solid #ccc;background:#fff;border-radius:6px;padding:4px 10px;cursor:pointer;margin-right:6px">Check again</button><button type="button" id="chot-check-x" style="font-size:22px;border:0;background:none;cursor:pointer" title="Close">&times;</button></span></div>' +
      '<div id="chot-check-body" style="margin-top:8px"></div>' +
      '<div style="margin-top:10px;color:#555;font-size:13px">This only reads the chart. It changes nothing. Green is done, red is missing, amber is something to look at.</div>';
    document.body.appendChild(box);
    box.querySelector('#chot-check-x').onclick = function () { box.remove(); };
    var run = async function () {
      var body = box.querySelector('#chot-check-body');
      body.textContent = 'Reading the chart...';
      try { render(box, evaluateChart(await gather())); }
      catch (e) { body.textContent = 'The chart could not be read. Make sure you are signed in to LightningStep, then click Check again.'; }
    };
    box.querySelector('#chot-check-again').onclick = run;
    run();
  }

  return { open: open, gather: gather, consentsFor: consentsFor, readAdmission: readAdmission, readPayers: readPayers, readPayerRows: readPayerRows, readContacts: readContacts, readAllergies: readAllergies, readDiagnosis: readDiagnosis, readConsents: readConsents, readAppointments: readAppointments, readAddress: readAddress };
})();

