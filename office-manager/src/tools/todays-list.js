// ---------- Today's list (0.3.0) ----------
// Read only. The patients admitted at CrossHope (location 21) on today's census, and what each one still needs:
// the Primary insurance verified, an emergency contact, and the Release of Information, financial agreement and
// Telehealth consents signed. Seen 6 Dec 2026: location 21's census holds about 560 people, 435 of them in
// "OBOT/OP - Gaba/Springs" (the nursing-home patients, not the front office's work). So the list covers PHP and IOP and
// Outpatient (OP) by default, OBOT only when she ticks it, and never the Gaba/Springs program. Per patient it reads the chart page (insurance table and emergency box), the admissions
// list (for the open episode) and the consent list, three reads, a few patients at a time. The rules are Chart
// check's own (evaluateChart), so both buttons always agree. Consent titles and contact names are never shown.
var TODAY = (function () {
  var $id = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var strip = DCH.strip;
  var COLOR = '#9333ea';
  var WANT = ['payer', 'emergency-contact', 'consent-roi', 'consent-financial', 'consent-telehealth'];
  var SHORT = { 'emergency-contact': 'No emergency contact', 'consent-roi': 'ROI not signed', 'consent-financial': 'Financial agreement not signed', 'consent-telehealth': 'Telehealth consent not signed' };
  var CHECK = { payer: 'Insurance: check it', 'emergency-contact': 'Emergency contact: check it', 'consent-roi': 'ROI: check it', 'consent-financial': 'Financial agreement: check it', 'consent-telehealth': 'Telehealth consent: check it' };
  var running = false;
  // [key, label, program name test, on at first]. Gaba, Springs and Nightingale programs are never in the list.
  var GROUPS = [['php', 'PHP and IOP', /^(PHP|IOP)\b/i, true], ['op', 'Outpatient (OP)', /^(OP|outpatient)(?![A-Za-z0-9])/i, true], ['obot', 'OBOT', /^OBOT/i, false]];
  var NEVER = /gaba|springs|nightingale/i;
  var GKEY = 'chot-today-groups';
  function groupsOn() {
    var saved = null; try { saved = JSON.parse(localStorage.getItem(GKEY) || 'null'); } catch (e) {}
    var on = {}; GROUPS.forEach(function (g) { on[g[0]] = saved && typeof saved[g[0]] === 'boolean' ? saved[g[0]] : g[3]; }); return on;
  }

  // One short tag for one Chart check row that is not done.
  function tag(it) {
    if (it.status === 'warn') return CHECK[it.id] || it.label;
    if (it.id === 'payer') return /not marked verified/i.test(it.detail) ? 'Insurance not verified' : /primary/i.test(it.detail) ? 'No Primary insurance' : 'No insurance';
    return SHORT[it.id] || it.label;
  }

  async function onePatient(r) {
    var cid = String(r.client_id || ''), inq = String(r.inquiry_id || '');
    var safe = function (p) { return Promise.resolve().then(p).catch(function () { return { unknown: true }; }); };
    var html = await safe(async function () {
      var res = await chotFetch('/client/index/' + encodeURIComponent(cid) + '?section=finance', { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
      return res.ok && String(res.url || '').indexOf('/client/index/' + cid) > -1 ? res.text() : null;
    });
    var payers = { unknown: true }, contacts = { unknown: true };
    if (typeof html === 'string') {
      var rows = parsePayerRows(html);
      if (rows && !rows.some(function (x) { return x.active === null; })) payers = { count: rows.length, censusPayerName: strip(r.payor), list: rows.filter(function (x) { return x.active === true; }).map(function (x) { return { name: x.name, primary: x.primary, verified: x.listVerified, hasMemberId: null }; }) };
      contacts = parseEmergency(html);
    }
    var consents = await safe(async function () {
      var adm = await DCH.post('/admission/getadmissionsdatatable', { inquiry_id: inq, client_id: cid, profile: 'client', draw: 1 });
      if (!adm || !Array.isArray(adm.data)) return { unknown: true };
      var open = adm.data.filter(function (a) { return /admitted/i.test(strip(a.status)); })[0];
      var ep = open ? strip(open.episode_id) : '';
      if (!/^\d+$/.test(ep)) return { unknown: true };
      var eps = uniq([ep].concat(adm.data.map(function (a) { return strip(a.episode_id); }))).filter(function (x) { return /^\d+$/.test(x); }).slice(0, 5);
      return CK.consentsFor(inq, cid, eps);
    });
    var items = evaluateChart({ ids: { clientId: cid, inquiryId: inq }, admission: { admitted: true, program: strip(r.pgmname), since: strip(r.datepgmadmission), payerName: strip(r.payor), openAdmission: true }, payers: payers, contacts: contacts, allergies: { unknown: true }, diagnosis: { unknown: true }, consents: consents, appointments: { unknown: true } });
    var need = items.filter(function (it) { return WANT.indexOf(it.id) > -1 && it.status !== 'ok'; });
    var nm = String(r.lnamefname || '').split('|');
    return { cid: cid, name: (tc(strip(nm[1] || '')) + ' ' + tc(strip(nm[0] || ''))).trim() || '(no name)', program: isOutpatient(strip(r.pgmname)) ? 'OP' : strip(r.pgmname), since: strip(r.datepgmadmission), need: need };
  }

  async function open() {
    var old = $id('chot-today');
    if (old) { if (!running) old.remove(); return; }
    var b = document.createElement('div'); b.id = 'chot-today';
    b.style.cssText = 'position:fixed;top:40px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;border:3px solid ' + COLOR + ';border-radius:12px;padding:16px;width:min(860px,96vw);max-height:88vh;overflow:auto;font:15px system-ui,"Segoe UI",sans-serif;color:#111;box-shadow:0 8px 30px rgba(0,0,0,.3)';
    b.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">Today\'s list</b><span><button type="button" id="chot-today-again" style="border:1px solid #ccc;background:#fff;border-radius:6px;padding:4px 10px;cursor:pointer;margin-right:6px">Check again</button><button type="button" id="chot-today-x" style="font-size:22px;border:0;background:none;cursor:pointer" title="Close">&times;</button></span></div>' +
      '<div id="chot-today-groups" style="margin-top:6px;font-size:14px">Show: ' + GROUPS.map(function (g) { return '<label style="margin-right:12px;white-space:nowrap"><input type="checkbox" data-g="' + g[0] + '"' + (groupsOn()[g[0]] ? ' checked' : '') + '> ' + g[1] + '</label>'; }).join('') + '</div>' +
      '<div id="chot-today-body" style="margin-top:8px"></div>' +
      '<div style="margin-top:10px;color:#555;font-size:13px">This only reads. It changes nothing. Open a chart, then use Verify insurance, Emergency contact or ROI to fix it. Consents are signed on the chart.</div>';
    document.body.appendChild(b);
    $id('chot-today-x').onclick = function () { if (running) return; b.remove(); };
    $id('chot-today-again').onclick = function () { if (!running) go(); };
    [].forEach.call(b.querySelectorAll('#chot-today-groups input'), function (cb) { cb.onchange = function () {
      var on = groupsOn(); on[cb.getAttribute('data-g')] = cb.checked;
      try { localStorage.setItem(GKEY, JSON.stringify(on)); } catch (e) {}
      if (!running) go();
    }; });
    go();
  }

  async function go() {
    var body = $id('chot-today-body'); if (!body) return;
    running = true;
    body.textContent = 'Reading the census...';
    try {
      var cen = await DCH.post('/home/census', { draw: 1, start: 0, length: 2000, 'programfilter[]': 0 });
      if (!cen || !Array.isArray(cen.data)) throw new Error('census');
      var on = groupsOn();
      var inGroup = function (pg) { if (NEVER.test(pg)) return false; return GROUPS.some(function (g) { return on[g[0]] && g[2].test(pg); }); };
      var seen = {}, rows = cen.data.filter(function (r) {
        var k = String(r.client_id || '');
        if (!k || seen[k] || String(r.isdc) === '1' || !/Cross Hope/i.test(strip(r.location)) || !inGroup(strip(r.pgmname))) return false;
        seen[k] = 1; return true;
      });
      if (!rows.length) { body.textContent = 'No one in the programs you ticked is admitted at CrossHope on today\'s census.'; running = false; return; }
      var out = new Array(rows.length), next = 0, doneN = 0;
      var worker = async function () {
        while (next < rows.length) {
          var n = next++;
          try { out[n] = await onePatient(rows[n]); } catch (e) { out[n] = { cid: String(rows[n].client_id), name: '(could not read)', program: '', need: [{ id: 'x', status: 'warn', label: 'Could not read this chart' }] }; }
          doneN++; if ($id('chot-today-body')) body.textContent = 'Checking ' + rows.length + ' patients: ' + doneN + ' done...';
        }
      };
      await Promise.all([worker(), worker(), worker(), worker(), worker()]);
      if (!$id('chot-today-body')) { running = false; return; }
      render(body, out);
    } catch (e) {
      body.textContent = 'The census could not be read. Make sure you are signed in to LightningStep, then click Check again.';
    }
    running = false;
  }

  // Three columns: insurance, emergency contact, consents (the three consents in one cell). Insurance comes first in
  // the sort: an insurance that is not verified holds up billing.
  function render(body, list) {
    var part = function (p, ids) { return p.need.filter(function (x) { return ids.indexOf(x.id) > -1; }); };
    var CONS = ['consent-roi', 'consent-financial', 'consent-telehealth'];
    var need = list.filter(function (p) { return p.need.length; });
    var weight = function (p) { return (part(p, ['payer']).length ? 100 : 0) + (part(p, ['emergency-contact']).length ? 10 : 0) + part(p, CONS).length; };
    need.sort(function (a, b) { return weight(b) - weight(a) || a.name.localeCompare(b.name); });
    var count = function (ids) { return list.filter(function (p) { return part(p, ids).length; }).length; };
    var chip = function (text, red) { return '<span style="display:inline-block;margin:2px 4px 2px 0;padding:2px 8px;border-radius:10px;font-size:13px;font-weight:600;background:' + (red ? '#fef2f2' : '#fffbeb') + ';color:' + (red ? '#b91c1c' : '#b45309') + ';border:1px solid ' + (red ? '#fca5a5' : '#fcd34d') + '">' + esc(text) + '</span>'; };
    var okMark = '<span style="color:#166534;font-weight:600">OK</span>';
    var cell = function (its) { return its.length ? its.map(function (it) { return chip(tag(it), it.status === 'missing'); }).join('') : okMark; };
    var consCell = function (its) {
      if (!its.length) return okMark;
      var miss = its.filter(function (x) { return x.status === 'missing'; }).map(function (x) { return { 'consent-roi': 'ROI', 'consent-financial': 'Financial', 'consent-telehealth': 'Telehealth' }[x.id]; });
      var look = its.filter(function (x) { return x.status !== 'missing'; });
      return (miss.length ? chip(miss.join(', ') + ' not signed', true) : '') + look.map(function (it) { return chip(tag(it), false); }).join('');
    };
    var td = 'padding:6px 10px 6px 0;border-top:1px solid #e5e7eb;vertical-align:top';
    body.innerHTML = '<div style="font-weight:600;margin:4px 0 4px">' + list.length + ' patients admitted in the programs you ticked. ' + (need.length ? need.length + ' need something.' : 'Nothing to fix.') + '</div>' +
      '<div style="font-size:14px;color:#333;margin:0 0 10px">Insurance to fix: ' + count(['payer']) + '. No emergency contact: ' + count(['emergency-contact']) + '. Consents not signed: ' + count(CONS) + '.</div>' +
      (need.length ? '<table style="width:100%;border-collapse:collapse;font-size:14px"><tr>' + ['Patient', 'Program', 'Insurance', 'Emergency contact', 'Consents'].map(function (h) { return '<th style="text-align:left;padding:4px 10px 4px 0;color:#555;font-weight:600">' + h + '</th>'; }).join('') + '</tr>' +
        need.map(function (p) { return '<tr><td style="' + td + ';white-space:nowrap"><a href="/client/index/' + esc(p.cid) + '" style="color:' + COLOR + ';font-weight:600">' + esc(p.name) + '</a></td><td style="' + td + '">' + esc(p.program) + '</td><td style="' + td + '">' + cell(part(p, ['payer', 'x'])) + '</td><td style="' + td + '">' + cell(part(p, ['emergency-contact'])) + '</td><td style="' + td + '">' + consCell(part(p, CONS)) + '</td></tr>'; }).join('') + '</table>' : '') +
      '<div style="margin-top:8px;color:#555;font-size:13px">Red: missing. Amber: the tool could not tell, so open the chart and look. Consents are read from the chart\'s Consents list, every episode.</div>';
  }

  return { open: open };
})();

