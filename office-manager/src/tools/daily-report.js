// ---------- End of day report (0.7.0): the daily report for Abigail, from LightningStep ----------
// Mendy, 28 Dec 2026. Reads the day from LightningStep (read only, nothing is saved there), shows it, makes the Excel
// file in Tamara's template and opens a new email to Abigail with Malky, Esther Freund and Mendy copied. Tamara attaches
// the file, reads it and sends it. The rules and the workbook are in shared/daily-report-rules.js.
// What it reads, all with Tamara's own sign-in:
//   - census by payor: /dbkeymetrics/censusbydaterange for the day, PHP (219, 233) and IOP (20, 230); and for the last
//     open day before, to find program and payor changes;
//   - who was in group: the day's group marks (the Attendance page's lists and each group's page), the same reads as
//     Morning check; the absence reason from each absence note;
//   - other visits: Staff Documentation's notes and assessments for the day (group notes and GABA notes left out, only
//     CrossHope's own patients);
//   - admissions and discharges (findAdmissions, findDischarges), and for each admission whether a biopsych and a visit
//     with Trish are on the chart since the admission.
var EOD = (function () {
  var $id = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var tok = function () { return document.querySelector('meta[name="csrf-token"]').content; };
  var COLOR = '#1d4ed8', LOC = 21, P2 = ['PHP', 'IOP'];
  var state = { running: false, gen: 0, day: '', rep: null, info: null, msg: '' };

  function todayCT() {
    var p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    var g = function (t) { return (p.find(function (x) { return x.type === t; }) || {}).value; };
    return g('year') + '-' + g('month') + '-' + g('day');
  }
  function dayLabel(iso) {
    var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return iso;
    return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()] + ' ' + m[2] + '/' + m[3] + '/' + m[1].slice(2);
  }
  async function readJson(url, body) {
    var t = tok();
    var r = await chotFetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-TOKEN': t, 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json' }, body: new URLSearchParams(Object.assign({ _token: t }, body)) }, 'read');
    var txt = ''; try { txt = await r.text(); } catch (e) {}
    var j = null; try { j = JSON.parse(txt); } catch (e) {}
    if (!r.ok || !j) throw new Error('LightningStep didn\'t answer ' + url + ' (' + (r.status || 'no answer') + '). Make sure you are signed in, then click Check again.');
    return j;
  }
  async function getHtml(url) {
    var r = await chotFetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } }, 'read');
    var h = await r.text();
    if (/name=["']password["']/i.test(h) && /\/(auth\/)?login/i.test(String(r.url || '') + h.slice(0, 4000))) throw new Error('LightningStep signed you out. Sign in, then click Check again.');
    if (!r.ok) throw new Error('LightningStep answered ' + r.status + ' on ' + url.split('?')[0] + '.');
    return h;
  }
  async function noteText(id) {
    var d = new DOMParser().parseFromString(await getHtml('/groupnote/' + id + '/edit'), 'text/html'), f = d.getElementById('frmgroup');
    if (!f) throw new Error('no note on the page');
    var el = f.querySelector('[name="data"]'); return el ? el.value || '' : '';
  }
  async function pool(items, n, f) { var i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async function () { while (i < items.length) { var k = i++; await f(items[k]); } })); }
  var cidOf = function (link) { var m = String(link || '').match(/\/client\/index\/(\d+)/); return m ? Number(m[1]) : 0; };
  var progOf = function (name) { return attProgram(attStrip(name)); }; // 'PHP', 'IOP' or ''
  var outpatient = function (name) { var s = attStrip(name); return /^(OP|OBOT)/i.test(s) && !/gaba|springs|nightingale/i.test(s); };

  async function load(day) {
    var prev = mcPrevWeekday(day);
    var cen = function (d, id) { return readJson('/dbkeymetrics/censusbydaterange', { datefrom: d, dateto: d, pgm_id: id, location_id: LOC }); };
    var att = { location_id: LOC, datechosen: day, service_id: 0, draw: 1, start: 0, length: 2000 };
    var docs = { datestart: day, dateend: day, location_id: LOC, staff_id: 0, client_id: 0, signed: '', episode_type: '', draw: 1, start: 0, length: 1000 };
    var win = { draw: 1, start: 0, length: -1, datefrom: prev, dateto: day, locationId: String(LOC) };
    var ids = [219, 233, 20, 230];
    var res = await Promise.all(ids.map(function (id) { return cen(day, id); }).concat(ids.map(function (id) { return cen(prev, id); }), [
      readJson('/attendance/enrolleddatatable', att), readJson('/attendance/attendeddatatable', att),
      readJson('/groupsession/listsupervisor', { datestart: day, dateend: day, provider_id: 0, location_id: LOC, subprogram_id: 0 }),
      readJson('/dbadmission/findAdmissions', win), readJson('/dbadmission/findDischarges', win),
      readJson('/dbstaffdoc/getnotes', docs), readJson('/dbstaffdoc/getassessments', docs),
      readJson('/home/census', { draw: 1, start: 0, length: 5000, 'programfilter[]': 0 })]));
    var info = { warn: [], other: {}, notRead: 0, prev: prev };
    // Census: one row per person and program (a program and its copy count once), test patients left out.
    var census = function (parts) {
      var out = { PHP: {}, IOP: {} };
      parts.forEach(function (j, i) { var p = i < 2 ? 'PHP' : 'IOP'; ((j && j.alldata) || []).forEach(function (r) {
        if (String(r.location_id) !== String(LOC)) return; // review: CrossHope's rows only, as the CEO dashboard reads them
        var nm = attStrip(r.fname) + ' ' + attStrip(r.lname); if (drIsTest(nm)) return;
        var k = String(r.client_id || r.mrn || attNameKey(nm)); if (!out[p][k]) out[p][k] = { cid: Number(r.client_id) || 0, name: nm.trim(), payor: attStrip(r.payor) };
      }); });
      return out;
    };
    var today = census(res.slice(0, 4)), before = census(res.slice(4, 8));
    // Admissions and discharges in the window (the day and the open day before), PHP and IOP, no test patients.
    var adms = ((res[11] && res[11].data) || []).map(function (r) { return { cid: cidOf(r.clientlink), name: drFirstLast(r.clientlink), date: isoDate(attStrip(r.dateadmission)), program: attStrip(r.program) }; }).filter(function (r) { return !drIsTest(r.name); });
    var dcs = ((res[12] && res[12].data) || []).map(function (r) { return { cid: cidOf(r.clientlink), name: drFirstLast(r.clientlink), date: isoDate(attStrip(r.datedischarge)), program: attStrip(r.program), type: attStrip(r.dctype) }; }).filter(function (r) { return !drIsTest(r.name); });
    var changes = [], seenChange = {}, admitted = [], discharged = [];
    var addChange = function (cid, name, text) { var k = (cid || attNameKey(name)) + '|' + text; if (!seenChange[k]) { seenChange[k] = 1; changes.push([name, text]); } };
    // A move between PHP and IOP (or to outpatient) shows as a discharge and an admission a day apart: it is a status
    // change, not an admission and a discharge (as on Abigail's dashboard).
    var inDay = function (x) { return x.date > prev && x.date <= day; };
    // Second review: a copy swap (PHP 219 to "PHP." 233, IOP 20 to 230) is a discharge and an admission on the same day in the
    // same program family with a different program name. A readmission days later, or a same-day admit and discharge in one
    // program, is real and counts.
    var swap = function (d, a) { return d.cid === a.cid && d.date === a.date && progOf(d.program) && progOf(d.program) === progOf(a.program) && d.program !== a.program; };
    dcs.filter(function (d) { return inDay(d) && progOf(d.program); }).forEach(function (d) {
      var later = adms.filter(function (a) { return a.cid === d.cid && a.date >= d.date; });
      if (later.some(function (a) { return swap(d, a); })) return; // a copy swap: no change
      var to = later.filter(function (a) { return (progOf(a.program) && progOf(a.program) !== progOf(d.program)) || outpatient(a.program); })[0];
      if (to) addChange(d.cid, d.name, progOf(d.program) + ' to ' + (progOf(to.program) || 'outpatient'));
      else discharged.push(d);
    });
    adms.filter(function (a) { return inDay(a) && progOf(a.program); }).forEach(function (a) {
      var earlier = dcs.filter(function (d) { return d.cid === a.cid && d.date <= a.date && progOf(d.program); });
      if (earlier.some(function (d) { return swap(d, a); })) return; // a copy swap, not an admission
      var from = earlier.filter(function (d) { return progOf(d.program) !== progOf(a.program); })[0];
      if (from) addChange(a.cid, a.name, progOf(from.program) + ' to ' + progOf(a.program)); else admitted.push(a);
    });
    // Program and payor changes on the census since the last open day (a Power Edit move shows only here).
    P2.forEach(function (p) { Object.keys(today[p]).forEach(function (k) {
      var r = today[p][k], other = p === 'PHP' ? 'IOP' : 'PHP';
      if (before[other][k] && !before[p][k] && !today[other][k]) addChange(r.cid, r.name, other + ' to ' + p);
      else if (before[p][k] && before[p][k].payor && r.payor && drPayorChanged(before[p][k].payor, r.payor, p)) addChange(r.cid, r.name, before[p][k].payor + ' to ' + r.payor); // the same payor written another way isn't a change
    }); });
    // Someone on both lists the same day (moved that day): counted where they ended up.
    var doneDc = {}; dcs.forEach(function (d) { if (inDay(d) && progOf(d.program)) doneDc[d.cid + '|' + progOf(d.program)] = 1; });
    var payors = { PHP: {}, IOP: {} }, totals = { PHP: 0, IOP: 0 };
    P2.forEach(function (p) { Object.keys(today[p]).forEach(function (k) {
      var r = today[p][k], other = p === 'PHP' ? 'IOP' : 'PHP';
      if (today[other][k] && doneDc[r.cid + '|' + p]) return;
      var b = drBucket(r.payor, p); payors[p][b] = (payors[p][b] || 0) + 1; totals[p]++;
      if (b === 'Other / self-pay') info.other[r.payor || '(no payor)'] = (info.other[r.payor || '(no payor)'] || 0) + 1;
    }); });
    // Group attendance: the marks in the day's PHP and IOP groups.
    var sessions = pickSessions(res[10], LOC), enrolled = parseEnrolledRows(res[8].data), attended = parseAttendedRows(res[9].data), rows = {};
    for (var pi = 0; pi < 2; pi++) {
      var p = P2[pi], s = sessions[p] || [], roster = [];
      if (s.length === 1) roster = parseSessionRoster(await getHtml('/groupsession/' + s[0].id + '/edit'));
      rows[p] = joinAttendance(enrolled, attended, roster, p).filter(function (r) { return !drIsTest(r.name); });
      var onCensus = rows[p].filter(function (r) { return !r.notOnCensus; }).length;
      if (onCensus && !s.length) info.warn.push('No ' + p + ' group in LightningStep that day, so nobody in ' + p + ' shows as in group. Christy makes it with Take attendance.');
      if (s.length > 1) info.warn.push('There are ' + s.length + ' ' + p + ' groups that day. Tell Mendy which one stays; the marks were read from neither.');
    }
    var goneKeys = {}; dcs.forEach(function (d) { if (d.date <= day && progOf(d.program) && !adms.some(function (a) { return swap(d, a); })) goneKeys[attNameKey(d.name) + '|' + progOf(d.program)] = 1; });
    var groupRows = [], absences = [], unmarked = [], inGroup = { PHP: 0, IOP: 0 }, absent = [];
    P2.forEach(function (p) { rows[p].forEach(function (r) {
      if (r.mark === 1) { groupRows.push([drFirstLast(r.name), p]); inGroup[p]++; }
      else if (r.mark === 2 || r.mark === 3) absent.push({ r: r, p: p });
      else if (!r.notOnCensus && !goneKeys[r.key + '|' + p]) { unmarked.push(r.short); absences.push([drFirstLast(r.name), 'Not marked in LightningStep yet']); }
    }); });
    await pool(absent, 4, async function (a) { var t = ''; if (a.r.noteId) { try { t = await noteText(a.r.noteId); } catch (e) { info.notRead++; } } a.reason = drAbsReason(a.r.mark, t); });
    absent.forEach(function (a) { absences.push([drFirstLast(a.r.name), a.reason]); });
    if (unmarked.length) info.warn.push(unmarked.length + ' on the census not marked in group yet: ' + unmarked.join(', ') + '. They are listed under Absences as "Not marked". Ask Christy to mark them (Take attendance), then click Check again.');
    // Other visits: notes and assessments that day for CrossHope's own patients.
    var ours = {}, oursId = {};
    ((res[15] && res[15].data) || []).forEach(function (r) { if (/cross\s*hope/i.test(attStrip(r.location)) && !/gaba|springs|nightingale/i.test(attStrip(r.pgmname))) { ours[attNameKey(r.lnamefname)] = 1; oursId[Number(r.client_id)] = 1; } });
    P2.forEach(function (p) { Object.keys(today[p]).forEach(function (k) { ours[attNameKey(today[p][k].name)] = 1; if (today[p][k].cid) oursId[today[p][k].cid] = 1; }); });
    adms.concat(dcs).forEach(function (x) { if (progOf(x.program) || outpatient(x.program)) { ours[attNameKey(x.name)] = 1; if (x.cid) oursId[x.cid] = 1; } });
    var visits = [], seenV = {};
    ((res[13] && res[13].data) || []).concat((res[14] && res[14].data) || []).forEach(function (d) {
      var name = attStrip(d.notename || d.assessname), who = attStrip(d.clientname);
      if (drSkipDoc(name, d.tablename) || drIsTest(who) || !drIsVisit(name, attStrip(d.dss) !== 'No')) return;
      if (!(Number(d.client_id) && oursId[Number(d.client_id)]) && !ours[attNameKey(who)]) return;
      var row = [drFirstLast(who) + '/' + drStaffFirst(d.staffname), drService(name, d.staffname)], k = row.join('|');
      if (!seenV[k]) { seenV[k] = 1; visits.push(row); }
    });
    visits.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; });
    groupRows.sort(function (a, b) { return a[1] !== b[1] ? (a[1] === 'PHP' ? -1 : 1) : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; });
    // Admissions: was the biopsych done, and did Trish see them, since the admission?
    var admissions = [];
    // Review: only signed documents count (the intake links make a draft on one click), only rows that name this patient.
    await pool(admitted, 3, async function (a) {
      var bio = false, trish = false;
      if (!a.cid) { a.assessed = 'Not checked'; info.warn.push('Couldn\'t tell who ' + a.name + ' is in the admissions list, so Assessed wasn\'t checked.'); return; }
      try {
        var q = { datestart: a.date, dateend: day, location_id: 0, staff_id: 0, client_id: a.cid, signed: '', episode_type: '', draw: 1, start: 0, length: 500 };
        var two = await Promise.all([readJson('/dbstaffdoc/getnotes', q), readJson('/dbstaffdoc/getassessments', q)]);
        (two[0].data || []).concat(two[1].data || []).forEach(function (d) {
          if (d.client_id == null || String(d.client_id) === '' || Number(d.client_id) !== a.cid) return;
          if (attStrip(d.dss) === 'No') return;
          if (/biopsych/i.test(attStrip(d.notename || d.assessname))) bio = true;
          if (drIsTrish(d.staffname)) trish = true;
        });
        a.assessed = drAssessed(bio, trish);
      } catch (e) { a.assessed = 'Not checked'; info.warn.push('Couldn\'t check ' + attShort(a.name) + '\'s chart for the biopsych and Trish\'s visit.'); }
    });
    admitted.forEach(function (a) { admissions.push([a.name, a.assessed]); });
    var discharges = discharged.map(function (d) { return [d.name, drDcReason(d.type)]; });
    if (info.notRead) info.warn.push(info.notRead + ' absence note(s) couldn\'t be read, so their reason shows as Not given. Click Check again.');
    return { rep: { day: day, payors: payors, totals: totals, inGroup: inGroup, attendance: visits.concat(groupRows), admissions: admissions, absences: absences, notMarked: unmarked.length, discharges: discharges, changes: changes }, info: info };
  }

  function box() {
    var b = document.createElement('div'); b.id = 'chot-eod';
    b.style.cssText = 'position:fixed;top:30px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;border:3px solid ' + COLOR + ';border-radius:12px;padding:16px;width:min(920px,96vw);max-height:calc(100vh - 60px);overflow:auto;font:15px system-ui,"Segoe UI",sans-serif;color:#111;box-shadow:0 10px 30px rgba(0,0,0,.3)';
    b.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">End of day report</b><span>' +
      '<button type="button" id="chot-eod-again" style="border:1px solid #ccc;background:#fff;border-radius:6px;padding:4px 10px;cursor:pointer;margin-right:6px">Check again</button>' +
      '<button type="button" id="chot-eod-x" title="Close" style="border:0;background:none;font-size:22px;cursor:pointer">&times;</button></span></div>' +
      '<div style="margin-top:8px">Day: <input type="date" id="chot-eod-date" max="' + todayCT() + '" value="' + state.day + '" style="font-size:15px;padding:3px 6px"></div><div id="chot-eod-body"></div>';
    document.body.appendChild(b);
    $id('chot-eod-x').onclick = function () { if (state.running) { alert('Still reading. Please wait a moment.'); return; } b.remove(); };
    $id('chot-eod-again').onclick = function () { if (!state.running) refresh(); };
    // A new day can be picked while the last one is still being read: the newer read wins (state.gen).
    $id('chot-eod-date').onchange = function () { var v = this.value; if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v > todayCT()) { this.value = state.day; return; } state.day = v; refresh(); };
  }
  function table(head, rows, empty) {
    if (!rows.length) return '<div style="color:#6b7280;font-size:14px;margin:2px 0 8px">' + esc(empty) + '</div>';
    return '<table style="width:100%;border-collapse:collapse;font-size:14px;margin:2px 0 8px"><tr>' + head.map(function (h) { return '<th style="text-align:left;background:#dce9ed;padding:3px 6px">' + esc(h) + '</th>'; }).join('') + '</tr>' +
      rows.map(function (r) { return '<tr style="border-top:1px solid #e5e7eb">' + r.map(function (c) { return '<td style="padding:3px 6px">' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>';
  }
  function draw() {
    var body = $id('chot-eod-body'); if (!body) return;
    var rep = state.rep, info = state.info, h = '';
    if (state.msg) h += '<div style="margin:8px 0;padding:8px 10px;border-radius:8px;background:#f1f5f9">' + state.msg + '</div>';
    if (!rep) { body.innerHTML = h; return; }
    var closed = mcHoliday(rep.day) || (/^(Saturday|Sunday)/.test(dayLabel(rep.day)) ? 'the weekend' : '');
    h += '<div style="margin-top:8px;font-size:16px">Report for <b>' + esc(dayLabel(rep.day)) + '</b>' + (rep.day === todayCT() ? ' (today)' : '') + (closed ? ' <span style="color:#991b1b;font-weight:700">Clinic closed: ' + esc(closed) + '</span>' : '') + '</div>';
    if (info.warn.length) h += '<div style="margin:8px 0;padding:8px 12px;border-radius:8px;background:#fef3c7;border:2px solid #d97706;color:#78350f"><b>Check before sending:</b><ul style="margin:4px 0 0 18px;padding:0">' + info.warn.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul></div>';
    h += '<div style="margin:10px 0;display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
      '<button type="button" id="chot-eod-xlsx" style="padding:8px 14px;border-radius:8px;border:0;background:#15803d;color:#fff;font-weight:700;cursor:pointer">1. Download the Excel report</button>' +
      '<button type="button" id="chot-eod-mail" style="padding:8px 14px;border-radius:8px;border:0;background:' + COLOR + ';color:#fff;font-weight:700;cursor:pointer">2. Open the email (Outlook)</button>' +
      '<a id="chot-eod-mailto" href="#" style="font-size:13px;color:#1a73e8">or in your mail app</a></div>' +
      '<div style="font-size:13px;color:#555;margin-bottom:6px">The email goes to Abigail, with Malky, Esther Freund and Mendy copied. Attach the file you downloaded (it\'s in Downloads), read it over, then send.</div>';
    var pay = function (p) { return DR_PAYORS[p].filter(function (n) { return rep.payors[p][n]; }).map(function (n) { return [n, String(rep.payors[p][n])]; }).concat([['Total ' + p, String(rep.totals[p])]]); };
    h += '<div style="display:flex;gap:16px;flex-wrap:wrap"><div style="flex:1;min-width:260px"><b>PHP census by payor</b>' + table(['Payor', 'Clients'], pay('PHP'), '') + '</div><div style="flex:1;min-width:260px"><b>IOP census by payor</b>' + table(['Payor', 'Clients'], pay('IOP'), '') + '</div></div>';
    var oth = Object.keys(info.other); if (oth.length) h += '<div style="font-size:13px;color:#555;margin:-4px 0 8px">In Other / self-pay: ' + esc(oth.map(function (k) { return k + ' (' + info.other[k] + ')'; }).join(', ')) + '</div>';
    h += '<b>Attendance</b> <span style="color:#555;font-size:14px">(in group: PHP ' + rep.inGroup.PHP + ', IOP ' + rep.inGroup.IOP + ')</span>' + table(['Name', 'Program / service'], rep.attendance, 'Nobody yet.');
    h += '<b>Admissions</b>' + table(['Name', 'Assessed?'], rep.admissions, 'None.');
    h += '<b>Absences</b>' + table(['Name', 'Reason'], rep.absences, 'None.');
    h += '<b>Discharges</b>' + table(['Name', 'Reason'], rep.discharges, 'None.');
    h += '<b>Status changes (program or payor)</b>' + table(['Name', 'Change'], rep.changes, 'None.');
    h += '<div style="font-size:13px;color:#555;margin-top:6px">Drug tests aren\'t in LightningStep\'s notes, so add them in the Excel file. A therapist\'s note shows as Individual therapy and Trish\'s as Prescriber visit: change it in the file if it was a telehealth visit.</div>';
    body.innerHTML = h;
    $id('chot-eod-xlsx').onclick = download;
    $id('chot-eod-mail').onclick = function () { window.open(drComposeUrl(drSubject(rep.day), drMailBody(rep, dayLabel(rep.day))), '_blank', 'noopener'); };
    $id('chot-eod-mailto').onclick = function (e) { e.preventDefault(); location.href = drMailto(drSubject(rep.day), drMailBody(rep, dayLabel(rep.day))); };
  }
  function download() {
    var rep = state.rep; if (!rep) return;
    var blob = new Blob([drWorkbook(rep)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = drFileName(rep.day);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
  }
  async function refresh() {
    var gen = ++state.gen, day = state.day;
    state.running = true; state.rep = null; state.msg = 'Reading LightningStep...'; draw();
    try {
      var r = await load(day);
      if (gen !== state.gen || day !== state.day) return;
      state.rep = r.rep; state.info = r.info; state.msg = '';
    } catch (e) { if (gen === state.gen) state.msg = '<span style="color:#b91c1c">' + esc(e.message || e) + '</span>'; }
    finally { if (gen === state.gen) { state.running = false; draw(); } }
  }
  function open() {
    var old = $id('chot-eod'); if (old) { if (!state.running) old.remove(); else try { old.animate([{ boxShadow: '0 0 0 8px ' + COLOR }, { boxShadow: '0 0 0 0 ' + COLOR }], { duration: 900 }); } catch (e) {} return; }
    state.day = todayCT(); state.rep = null; state.msg = '';
    box(); refresh();
  }
  return { open: open, busy: function () { return state.running; } };
})();

