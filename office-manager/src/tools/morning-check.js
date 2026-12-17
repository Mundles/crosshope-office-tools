// ---------- Morning check (0.6.0): yesterday's PHP and IOP attendance, checked each morning ----------
// For Tamara (Abigail's ask, through Mendy, 17 Dec 2026). Opens on the last weekday before today. For each person on
// that day's PHP or IOP census it reads, from LightningStep only: the group mark (Present, Absent excused, Absent
// unexcused or none), their group note (written? signed? the absence reason on it), a discharge dated that day or
// later, and whether they were away the program days before. Rules: mcStatus in shared/morning-check-rules.js.
// What she can do here, and only this:
//   - pick the reason for someone absent whose note isn't signed yet: the note becomes "Client was absent from group
//     today (excused). Reason: Hospital." with Participation N/A, the way the C.A.'s panel writes it;
//   - mark someone nobody marked as Absent excused or Absent unexcused, with the reason. That makes their absence note
//     under her login (LightningStep keeps her name on its signature line; Mendy accepted that on 17 Dec).
// It never marks anyone Present (that's the clinical team's, with the note), never signs, and never touches a signed
// note. Everything goes through practice mode.
var MC = (function () {
  var $id = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var tok = function () { return document.querySelector('meta[name="csrf-token"]').content; };
  var COLOR = '#b45309', LOC = 21;
  var state = { running: false, gen: 0, day: '', rows: { PHP: [], IOP: [] }, sessions: { PHP: [], IOP: [] }, notes: {}, dcs: {}, away: {}, msg: '', other: {} };

  function todayCT() {
    var p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    var g = function (t) { return (p.find(function (x) { return x.type === t; }) || {}).value; };
    return g('year') + '-' + g('month') + '-' + g('day');
  }
  async function send(method, url, body, step) {
    var t = tok();
    var r = await chotFetch(url, { method: method, credentials: 'same-origin', headers: { 'X-CSRF-TOKEN': t, 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json' }, body: body ? new URLSearchParams(Object.assign({ _token: t }, body)) : undefined }, step);
    if (r && r.practice) return { practice: true };
    var txt = ''; try { txt = await r.text(); } catch (e) {}
    var j = null; try { j = JSON.parse(txt); } catch (e) {}
    return { ok: r.ok, status: r.status, json: j, text: txt };
  }
  async function readJson(url, body) {
    var r = await send('POST', url, body, 'read');
    if (!r.ok || !r.json) throw new Error('LightningStep didn\'t answer ' + url + ' (' + (r.status || 'no answer') + ').');
    return r.json;
  }
  async function getHtml(url) {
    var r = await chotFetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    var h = await r.text();
    if (/name=["']password["']/i.test(h) && /\/(auth\/)?login/i.test(String(r.url || '') + h.slice(0, 4000))) throw new Error('LightningStep signed you out. Sign in, then click Check again.');
    if (!r.ok) throw new Error('LightningStep answered ' + r.status + ' on ' + url.split('?')[0] + '.');
    return h;
  }
  // A group note's page, read only: is it signed, in error, written, and what it says.
  async function readNote(id) {
    var h = await getHtml('/groupnote/' + id + '/edit');
    var d = new DOMParser().parseFromString(h, 'text/html'), f = d.getElementById('frmgroup');
    if (!f) throw new Error('LightningStep didn\'t show note ' + id + '.');
    var g = function (n) { var el = f.querySelector('[name="' + n + '"]'); return el ? el.value || '' : ''; };
    return { id: id, form: f, text: g('data'), part: g('participation'), gsid: g('groupsession_id'), signed: !d.getElementById('dss'), eie: !d.getElementById('iseie'), empty: !attStrip(g('data')), objectives: d.querySelectorAll('.btnremoveobj').length };
  }
  async function pool(items, n, f) { var i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async function () { while (i < items.length) { var k = i++; await f(items[k]); } })); }

  async function load(day) {
    var body = { location_id: LOC, datechosen: day, service_id: 0, draw: 1, start: 0, length: 2000 };
    var prev1 = mcPrevWeekday(day), prev2 = mcPrevWeekday(prev1);
    var res = await Promise.all([
      readJson('/attendance/enrolleddatatable', body),
      readJson('/attendance/attendeddatatable', body),
      readJson('/groupsession/listsupervisor', { datestart: day, dateend: day, provider_id: 0, location_id: LOC, subprogram_id: 0 }),
      readJson('/dbadmission/findDischarges', { draw: 1, start: 0, length: -1, datefrom: day, dateto: todayCT(), locationId: String(LOC) }),
      readJson('/home/census', { draw: 1, start: 0, length: 2000, 'programfilter[]': 0 })
    ].concat([prev1, prev2].map(function (d) { var b = Object.assign({}, body, { datechosen: d }); return Promise.all([readJson('/attendance/enrolleddatatable', b), readJson('/attendance/attendeddatatable', b)]); })));
    var enrolled = parseEnrolledRows(res[0].data), attended = parseAttendedRows(res[1].data);
    var sessions = pickSessions(res[2], LOC), rosters = {};
    for (var p in sessions) rosters[p] = sessions[p].length === 1 ? parseSessionRoster(await getHtml('/groupsession/' + sessions[p][0].id + '/edit')) : [];
    var rows = { PHP: joinAttendance(enrolled, attended, rosters.PHP, 'PHP'), IOP: joinAttendance(enrolled, attended, rosters.IOP, 'IOP') };
    // Client ids for people not on the group list (from the census as it is now), so they can be added and marked.
    // 0.6.2 (review): a name two people share on the census is never matched (the wrong person could be marked).
    var ids = {}; (res[4].data || []).forEach(function (r) { if (/cross\s*hope/i.test(String(r.location || ''))) { var k = attNameKey(r.lnamefname), v = { clientId: Number(r.client_id), inquiryId: Number(r.inquiry_id) }; ids[k] = ids[k] && ids[k].clientId !== v.clientId ? { dup: true } : v; } });
    ['PHP', 'IOP'].forEach(function (pg) { rows[pg].forEach(function (r) { var x = ids[r.key]; if (x && x.dup) { r.dupName = true; return; } if (!r.clientId && x) { r.clientId = x.clientId; r.inquiryId = x.inquiryId; } if (!r.inquiryId && x) r.inquiryId = x.inquiryId; }); });
    // Discharges dated that day or later, by name.
    var dcs = {}; (res[3].data || []).forEach(function (r) { var k = attNameKey(attStrip(r.clientlink)); var d = isoDate(attStrip(r.datedischarge)); if (k && d && (!dcs[k] || d < dcs[k].date)) dcs[k] = { date: d, type: attStrip(r.dctype).replace(/^discharge\s+/i, '') }; });
    // The two program days before: on the census and not marked attended.
    var before = [res[5], res[6]].map(function (pair) {
      var on = {}, at = {};
      parseEnrolledRows(pair[0].data).forEach(function (r) { on[attNameKey(r.name)] = true; });
      parseAttendedRows(pair[1].data).forEach(function (r) { on[attNameKey(r.name)] = true; at[attNameKey(r.name)] = true; });
      return { onCensus: on, attended: at };
    });
    var away = {}; ['PHP', 'IOP'].forEach(function (pg) { rows[pg].forEach(function (r) { away[r.key] = mcAwayBefore(r.key, before); }); });
    // Each group note, read only (4 at a time).
    var notes = {}, list = rows.PHP.concat(rows.IOP).filter(function (r) { return r.noteId; });
    await pool(list, 4, async function (r) { try { notes[r.noteId] = await readNote(r.noteId); } catch (e) { notes[r.noteId] = { error: e.message || String(e) }; } });
    return { rows: rows, sessions: sessions, notes: notes, dcs: dcs, away: away };
  }
  async function reload() {
    var gen = ++state.gen, day = state.day;
    var r = await load(day);
    if (gen !== state.gen || day !== state.day) return false;
    Object.assign(state, r); return true;
  }
  function statusOf(r) {
    var n = r.noteId ? state.notes[r.noteId] : null; // 0.6.2: a note that couldn't be read says so (n.error)
    return mcStatus(r, n, state.dcs[r.key] || null, state.away[r.key] || 0, state.day);
  }
  function find(p, key) { return (state.rows[p] || []).filter(function (r) { return r.key === key; })[0]; }

  function reasonPick(p, r, mark, cur) {
    var list = MC_REASONS[mark] || [], other = !!cur && list.indexOf(cur) < 0, typing = other || !!state.other[p + r.key];
    return '<select data-reason="' + esc(r.key) + '" data-p="' + p + '" style="font-size:14px;max-width:190px"><option value="">' + (cur ? 'Not known' : 'Pick the reason') + '</option>' +
      list.map(function (o) { return '<option' + (o === cur ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') + '<option value="*"' + (typing ? ' selected' : '') + '>Other (type it)</option></select>' +
      (typing ? '<input data-other="' + esc(r.key) + '" data-p="' + p + '" maxlength="100" value="' + esc(other ? cur : '') + '" placeholder="Type the reason, then press Enter" style="font-size:14px;margin-top:4px;padding:3px 6px;border:1px solid #bbb;border-radius:6px;width:190px">' : '');
  }
  // For someone nobody marked: both lists, so the reason can be picked before choosing excused or unexcused.
  function reasonPickBoth(p, r, cur) {
    var all = MC_REASONS[2].concat(MC_REASONS[3]), other = !!cur && all.indexOf(cur) < 0, typing = other || !!state.other[p + r.key];
    var opts = function (L) { return L.map(function (o) { return '<option' + (o === cur ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join(''); };
    return '<select data-reason="' + esc(r.key) + '" data-p="' + p + '" style="font-size:14px;max-width:190px"><option value="">Reason (if known)</option><optgroup label="Excused">' + opts(MC_REASONS[2]) + '</optgroup><optgroup label="Not excused">' + opts(MC_REASONS[3]) + '</optgroup><option value="*"' + (typing ? ' selected' : '') + '>Other (type it)</option></select>' +
      (typing ? '<input data-other="' + esc(r.key) + '" data-p="' + p + '" maxlength="100" value="' + esc(other ? cur : '') + '" placeholder="Type the reason" style="font-size:14px;padding:3px 6px;border:1px solid #bbb;border-radius:6px;width:190px">' : '');
  }
  function rowHtml(p, r) {
    var s = statusOf(r);
    var col = s.level === 'ok' ? '#15803d' : s.level === 'you' ? COLOR : '#1d4ed8';
    var tag = s.level === 'ok' ? 'Done' : s.level === 'you' ? 'You' : s.who;
    var grp = r.mark ? ATT_MARK[r.mark] : 'Not marked';
    var act = '';
    if (s.canReason) act = reasonPick(p, r, r.mark, s.reason);
    else if (s.canMark) act = '<div style="display:flex;flex-direction:column;gap:4px;align-items:flex-end">' + reasonPickBoth(p, r, (state.pending || {})[p + r.key] || '') +
      '<span><button type="button" data-mark="2" data-key="' + esc(r.key) + '" data-p="' + p + '" style="padding:4px 9px;border-radius:6px;border:2px solid #b45309;background:#fff;color:#b45309;font-weight:600;cursor:pointer">Absent excused</button> ' +
      '<button type="button" data-mark="3" data-key="' + esc(r.key) + '" data-p="' + p + '" style="padding:4px 9px;border-radius:6px;border:2px solid #b91c1c;background:#fff;color:#b91c1c;font-weight:600;cursor:pointer">Absent unexcused</button></span></div>';
    var link = r.noteId ? ' <a href="/groupnote/' + r.noteId + '/edit" target="_blank" rel="noopener" style="color:#1a73e8;font-size:13px">Open note</a>' : '';
    var dcBtn = / If they left, use Discharge a patient\./.test(s.text) ? ' <button type="button" data-dc="1" style="padding:2px 8px;border-radius:6px;border:1px solid #b91c1c;background:#fff;color:#b91c1c;font-size:13px;cursor:pointer">Discharge a patient</button>' : '';
    return '<tr style="border-top:1px solid #e5e7eb;vertical-align:top"><td style="padding:6px 4px"><b>' + esc(r.short) + '</b><div style="font-size:13px;color:#555">' + esc(grp) + link + '</div></td>' +
      '<td style="padding:6px 4px"><span style="display:inline-block;font-size:12px;font-weight:700;color:#fff;background:' + col + ';border-radius:10px;padding:1px 8px;margin-right:6px">' + esc(tag) + '</span>' + esc(s.text) + dcBtn + '</td>' +
      '<td style="padding:6px 4px;text-align:right;white-space:nowrap">' + act + '</td></tr>';
  }
  function counts() {
    var c = { you: 0, Christy: 0, Connie: 0, Mendy: 0, ok: 0, total: 0 };
    ['PHP', 'IOP'].forEach(function (p) { (state.rows[p] || []).forEach(function (r) { var s = statusOf(r); c.total++; if (s.level === 'ok') c.ok++; else if (s.level === 'you') c.you++; else c[s.who] = (c[s.who] || 0) + 1; }); });
    return c;
  }
  function draw() {
    var body = $id('chot-mc-body'); if (!body) return;
    var c = counts();
    var head = !c.total ? '<div style="margin-top:8px;padding:10px;border-radius:8px;background:#f1f5f9">Nobody was on the PHP or IOP census that day (a weekend or a day the clinic was closed?).</div>'
      : c.ok === c.total ? '<div style="margin-top:8px;padding:10px;border-radius:8px;background:#f0fdf4;border:2px solid #15803d;color:#14532d"><b>All done for ' + esc(usDate(state.day)) + '.</b> Everyone is marked, every absence has a reason and every note is signed.</div>'
      : '<div style="margin-top:8px;padding:10px;border-radius:8px;background:#fffbeb;border:2px solid ' + COLOR + '"><b>' + (c.total - c.ok) + ' of ' + c.total + ' still need something.</b> ' +
        [c.you ? 'You: ' + c.you : '', c.Christy ? 'Christy: ' + c.Christy : '', c.Connie ? 'Connie: ' + c.Connie : '', c.Mendy ? 'Mendy: ' + c.Mendy : ''].filter(Boolean).join(' · ') +
        (c.Christy || c.Connie ? ' <button type="button" id="chot-mc-copy" style="margin-left:6px;padding:3px 10px;border-radius:6px;border:1px solid #1d4ed8;background:#fff;color:#1d4ed8;cursor:pointer">Copy the list for Teams</button>' : '') + '</div>';
    // 0.6.1 (live test 17 Dec 2026): a weekend lists everyone on the census as not marked. Say so instead of leaving 30 items.
    var wd = new Date(state.day + 'T12:00:00').getDay(), wkend = wd === 0 || wd === 6;
    var html = '<div id="chot-mc-day" data-day="' + esc(state.day) + '" style="margin-top:6px">Checking <b>' + esc(usDate(state.day)) + '</b></div>' +
      (wkend || mcHoliday(state.day) ? '<div id="chot-mc-weekend" style="margin-top:8px;padding:8px 10px;border-radius:8px;background:#eff6ff;border:1px solid #93c5fd;color:#1e3a8a">' + (wkend ? 'That day is a ' + (wd === 0 ? 'Sunday' : 'Saturday') + '. The clinic doesn\'t run groups on weekends' : 'That day is ' + esc(mcHoliday(state.day)) + '. The clinic is closed') + ', so nobody needs to be marked. Pick another day.</div>' : '') + head;
    html += state.msg ? '<div id="chot-mc-msg" style="position:sticky;top:-16px;z-index:2;margin:8px 0;padding:8px 10px;border-radius:8px;background:#f1f5f9;border:2px solid ' + COLOR + '">' + state.msg + '</div>' : '';
    ['PHP', 'IOP'].forEach(function (p) {
      var rows = state.rows[p] || [], s = state.sessions[p] || [];
      var here = rows.filter(function (r) { return r.mark === 1; }).length, away = rows.filter(function (r) { return r.mark === 2 || r.mark === 3; }).length;
      html += '<div style="margin-top:14px"><b style="font-size:16px">' + p + '</b> <span style="color:#555">' + rows.length + ' on the list · ' + here + ' here · ' + away + ' absent · ' + (rows.length - here - away) + ' not marked</span>' +
        (!s.length ? '<div style="color:#b45309;font-size:14px">No ' + p + ' group was set up that day.</div>' : s.length > 1 ? '<div style="color:#b91c1c;font-size:14px"><b>' + s.length + ' ' + p + ' groups that day. Nothing can be marked here. Tell Mendy.</b></div>' : '') +
        (rows.length ? '<table style="width:100%;border-collapse:collapse;margin-top:4px;font-size:15px">' + rows.map(function (r) { return rowHtml(p, r); }).join('') + '</table>' : '<div style="color:#777">Nobody on the ' + p + ' census that day.</div>') + '</div>';
    });
    body.innerHTML = html;
    var mg = $id('chot-mc-msg'); if (mg && mg.scrollIntoView) mg.scrollIntoView({ block: 'nearest' });
    [].forEach.call(body.querySelectorAll('select[data-reason]'), function (x) { x.onchange = function () {
      var p = x.getAttribute('data-p'), key = x.getAttribute('data-reason'), r = find(p, key); if (!r) return;
      if (x.value === '*') { state.other[p + key] = true; draw(); var i = body.querySelector('input[data-other="' + key + '"][data-p="' + p + '"]'); if (i) i.focus(); return; }
      state.other[p + key] = false;
      if (r.mark === 2 || r.mark === 3) saveReason(p, key, x.value); else keepPending(p, key, x.value);
    }; });
    [].forEach.call(body.querySelectorAll('input[data-other]'), function (x) {
      var go = function () { var p = x.getAttribute('data-p'), key = x.getAttribute('data-other'), r = find(p, key); if (!r || !mcCleanReason(x.value)) return; if (r.mark === 2 || r.mark === 3) saveReason(p, key, x.value); else keepPending(p, key, x.value); };
      x.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); go(); } };
      x.onchange = go;
    });
    [].forEach.call(body.querySelectorAll('button[data-mark]'), function (x) { x.onclick = function () { markAbsent(x.getAttribute('data-p'), x.getAttribute('data-key'), Number(x.getAttribute('data-mark'))); }; });
    [].forEach.call(body.querySelectorAll('button[data-dc]'), function (x) { x.onclick = function () { if (typeof DCH !== 'undefined') DCH.openPicker(); }; });
    var cp = $id('chot-mc-copy'); if (cp) cp.onclick = copyList;
  }
  // For someone not marked yet, the reason picked waits here until she clicks Absent excused or unexcused.
  function keepPending(p, key, v) { state.pending = state.pending || {}; state.pending[p + key] = mcCleanReason(v); }
  function copyList() {
    var lines = ['Attendance check for ' + usDate(state.day) + ':'];
    ['PHP', 'IOP'].forEach(function (p) { (state.rows[p] || []).forEach(function (r) { var s = statusOf(r); if (s.level === 'others') lines.push(s.who + ': ' + r.short + ' (' + p + ') ' + s.text); }); });
    var t = lines.join('\n');
    var done = function () { state.msg = 'Copied. Paste it in Teams for Christy and Connie.'; draw(); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, function () { prompt('Copy this:', t); });
    else prompt('Copy this:', t);
  }
  async function refresh(msg) {
    var body = $id('chot-mc-body'); if (!body) return;
    if (msg !== undefined) state.msg = msg;
    body.innerHTML = '<div style="color:#555;margin-top:10px">Reading LightningStep (the day\'s list, the group, each note)...</div>';
    try { if (await reload()) draw(); }
    catch (e) { body.innerHTML = '<div style="color:#b91c1c;margin-top:10px">' + esc(e.message) + ' Make sure you are signed in, then click Check again.</div>'; }
  }

  // Writes the absence line with the reason into an absence note that isn't signed. The note is read again first.
  async function writeAbsence(noteId, mark, reason, sid, step) {
    var info = await readNote(noteId);
    if (info.signed) return 'The note was signed meanwhile. Nothing was changed.';
    if (info.eie) return 'The note was entered in error. Nothing was changed.';
    if (sid && info.gsid && Number(info.gsid) !== Number(sid)) return 'The note belongs to another group. Nothing was changed. Tell Mendy.';
    var ab = mcAbsence(info.text);
    if (!info.empty && !ab) return 'The note has its own wording, so it wasn\'t changed. Open it and add the reason by hand.';
    if (ab && ab.mark !== mark) return 'The note says ' + (ab.mark === 2 ? 'excused' : 'unexcused') + ' but the group says ' + (mark === 2 ? 'excused' : 'unexcused') + '. Nothing was changed. Christy\'s step 2 fixes the note.'; // 0.6.2
    var want = mcAbsenceText(mark, reason);
    if (ab && attStrip(info.text) === attStrip(want) && info.part === 'N/A') return '';
    var fd = new FormData(info.form);
    fd.delete('dss'); fd.delete('action');
    fd.set('data', want); fd.set('participation', 'N/A');
    fd.set('origin', location.origin + '/groupnote/' + noteId + '/edit');
    var res = await chotFetch(info.form.getAttribute('action'), { method: 'POST', credentials: 'same-origin', body: fd }, step);
    if (res && res.practice) return 'practice';
    if (!res.ok) return 'LightningStep answered ' + res.status + '. Nothing else was changed.';
    var back = await readNote(noteId);
    if (attStrip(back.text) !== attStrip(want) || back.part !== 'N/A') return 'The note doesn\'t read back right. Open it and check.';
    if (back.signed) return 'The note shows as signed. Tell Mendy.';
    return '';
  }
  async function saveReason(p, key, reason) {
    if (state.running) { state.msg = 'Still saving. Wait a moment, then pick again.'; draw(); return; } // 0.6.2: said, not silent
    state.running = true;
    try {
      var r0 = find(p, key); if (!r0) return;
      // 0.6.2 (review): what her list showed. The note and the group are read again, and nothing is written when either
      // changed since (Christy may have changed the mark or the reason after the list loaded).
      var seen = r0.noteId && state.notes[r0.noteId] ? attStrip(state.notes[r0.noteId].text) : null;
      state.msg = 'Checking LightningStep...'; draw();
      if (!(await reload())) { state.msg = 'The day changed while checking. Nothing was saved.'; draw(); return; }
      var r = find(p, key), now = r && r.noteId ? state.notes[r.noteId] : null;
      if (!r || r.mark !== r0.mark || r.noteId !== r0.noteId || !now || now.error || seen === null || attStrip(now.text) !== seen) {
        state.msg = '<span style="color:#b45309">' + esc(r0.short) + ' was changed by someone else after this list loaded. Nothing was saved. The list now shows what LightningStep has: pick again if the reason still needs changing.</span>'; draw(); return;
      }
      var sx = statusOf(r); if (!sx.canReason) { state.msg = '<span style="color:#b45309">' + esc(r.short) + ': ' + esc(sx.text) + ' Nothing was saved.</span>'; draw(); return; }
      state.msg = 'Saving the reason for ' + esc(r.short) + '...'; draw();
      var s = (state.sessions[p] || []); if (s.length !== 1) { state.msg = '<span style="color:#b91c1c">There isn\'t exactly one ' + p + ' group that day. Nothing was saved. Tell Mendy.</span>'; draw(); return; }
      var e = await writeAbsence(r.noteId, r.mark, reason, s[0].id, 'Save the absence reason on the note');
      if (e === 'practice') { await refresh('Practice mode: the reason was not saved.'); return; }
      await reload();
      state.msg = e ? '<span style="color:#b91c1c">' + esc(r.short) + ': ' + esc(e) + '</span>' : '<b style="color:#15803d">' + esc(r.short) + ': ' + (mcCleanReason(reason) ? 'reason saved on the note.' : 'the reason was taken off the note.') + '</b>';
      draw();
    } catch (e2) { state.msg = '<span style="color:#b91c1c">' + esc(e2.message || e2) + '</span>'; draw(); }
    finally { state.running = false; }
  }
  // Marks someone nobody marked as absent in that day's group, then writes the absence line with the reason.
  async function markAbsent(p, key, t) {
    if (state.running) { state.msg = 'Still saving. Wait a moment.'; draw(); return; }
    var r0 = find(p, key); if (!r0) return;
    if (state.day >= todayCT()) { alert('Today\'s group is Christy\'s to mark while it runs. Check today\'s list tomorrow morning.'); return; } // 0.6.2 (review)
    if (r0.dupName) { alert('Two people on the census have the name ' + r0.short + ', so this can\'t tell which one. Ask Christy to mark them in the group.'); return; } // 0.6.2 (review)
    var reason = (state.pending || {})[p + key] || '';
    if (reason && (MC_REASONS[t === 2 ? 3 : 2] || []).indexOf(reason) >= 0) { alert('"' + reason + '" is ' + (t === 2 ? 'a not-excused' : 'an excused') + ' reason. Click ' + (t === 2 ? 'Absent unexcused' : 'Absent excused') + ', or pick another reason.'); return; }
    var dayUs = usDate(state.day);
    if (!confirm('Mark ' + r0.short + ' ' + (t === 2 ? 'absent, excused' : 'absent, unexcused') + ' in the ' + p + ' group for ' + dayUs + '?' + (reason ? '\nReason: ' + reason : '\nNo reason picked.') +
      '\n\nThis makes an absence note under your name and keeps the day off billing.')) return;
    state.running = true;
    try {
      state.msg = 'Checking LightningStep...'; draw();
      if (!(await reload())) { state.msg = 'The day changed while checking. Nothing was saved.'; draw(); return; }
      var r = find(p, key), s = state.sessions[p] || [];
      if (!r) { state.msg = esc(r0.short) + ' isn\'t on the list anymore. Nothing was saved.'; draw(); return; }
      if (r.mark) { state.msg = esc(r.short) + ' was marked meanwhile (' + esc(ATT_MARK[r.mark]) + '). Nothing was changed.'; draw(); return; }
      if (r.dupName) { state.msg = '<span style="color:#b45309">Two people on the census have the name ' + esc(r.short) + '. Nothing was saved. Ask Christy.</span>'; draw(); return; }
      var sm = statusOf(r); if (!sm.canMark) { state.msg = '<span style="color:#b45309">' + esc(r.short) + ': ' + esc(sm.text) + ' Nothing was saved.</span>'; draw(); return; } // 0.6.2 (review): not on the census, discharged that day
      if (r.attended) { state.msg = esc(r.short) + ' was checked in that day. Ask Christy instead of marking them absent.'; draw(); return; }
      if (r.charged) { state.msg = esc(r.short) + '\'s day is billed. Tell Malky and Mendy.'; draw(); return; }
      if (s.length !== 1) { state.msg = '<span style="color:#b91c1c">There isn\'t exactly one ' + p + ' group that day. Nothing was saved. Tell Mendy.</span>'; draw(); return; }
      if (!r.clientId) { state.msg = '<span style="color:#b45309">' + esc(r.short) + ' isn\'t on the group list and isn\'t on today\'s census, so they can\'t be added from here. Ask Christy.</span>'; draw(); return; }
      if (state.day < todayCT()) {
        if (!r.inquiryId) { state.msg = '<span style="color:#b45309">Couldn\'t check ' + esc(r.short) + '\'s admissions. Nothing was saved. Ask Christy.</span>'; draw(); return; }
        var adm = await send('POST', '/admission/getadmissionsdatatable', { inquiry_id: r.inquiryId, client_id: r.clientId, profile: 'client', draw: 1 }, 'read');
        if (!adm.ok || !adm.json || !Array.isArray(adm.json.data)) { state.msg = '<span style="color:#b91c1c">Couldn\'t read ' + esc(r.short) + '\'s admissions. Nothing was saved.</span>'; draw(); return; }
        var later = admissionStartedAfter(adm.json.data, state.day);
        if (later) { state.msg = '<span style="color:#b45309">' + esc(r.short) + ' has a newer admission (from ' + esc(usDate(later)) + '), so this day can\'t be marked here. Ask Mendy.</span>'; draw(); return; }
      }
      if (!r.enrolled) {
        var en = await send('POST', '/groupsession/enrollclient', { groupsession_id: s[0].id, client_id: r.clientId, groupdef_id: ATT_PROGRAMS[p].groupdef, groupname: s[0].groupName }, 'Add to the ' + p + ' group list');
        if (en.practice) { await refresh('Practice mode: ' + esc(r.short) + ' was not marked.'); return; }
        if (!en.ok) { state.msg = '<span style="color:#b91c1c">Couldn\'t add ' + esc(r.short) + ' to the group (' + en.status + '). Nothing else was changed.</span>'; draw(); return; }
      }
      var a = await send('POST', '/groupsession/markattendii', { attendancetype_id: t, groupsession_id: s[0].id, secprovider_id: 0, client_id: r.clientId, doc_id: 0 }, 'Mark absent in the ' + p + ' group');
      if (a.practice) { await refresh('Practice mode: ' + esc(r.short) + ' was not marked.'); return; }
      if (!a.ok) { await refresh('<span style="color:#b91c1c">LightningStep didn\'t take the mark for ' + esc(r.short) + ' (' + a.status + ').</span>'); return; }
      await reload();
      var now = find(p, key);
      if (!now || now.mark !== t) { state.msg = '<span style="color:#b91c1c">' + esc(r.short) + ' doesn\'t show as marked yet. Click Check again, then tell Mendy if it still doesn\'t.</span>'; draw(); return; }
      var e = now.noteId ? await writeAbsence(now.noteId, t, reason, s[0].id, 'Write the absence note') : 'No note was made for the mark.';
      if (state.pending) delete state.pending[p + key];
      await reload();
      state.msg = e && e !== 'practice' ? '<span style="color:#b45309">' + esc(r.short) + ' is marked ' + esc(ATT_MARK[t]) + ', but the note: ' + esc(e) + '</span>' : '<b style="color:#15803d">' + esc(r.short) + ' is marked ' + esc(ATT_MARK[t]) + (reason ? ', reason on the note.' : '. Pick the reason when you know it.') + '</b>';
      draw();
    } catch (e2) { state.msg = '<span style="color:#b91c1c">' + esc(e2.message || e2) + '</span>'; draw(); }
    finally { state.running = false; }
  }

  function open() {
    var old = $id('chot-mc');
    if (old) { if (!state.running) old.remove(); return; }
    state.day = mcPrevWeekday(todayCT()); state.msg = ''; state.other = {}; state.pending = {};
    var b = document.createElement('div'); b.id = 'chot-mc';
    b.style.cssText = 'position:fixed;top:40px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;border:3px solid ' + COLOR + ';border-radius:12px;padding:16px;width:min(980px,96vw);max-height:88vh;overflow:auto;font:15px system-ui,"Segoe UI",sans-serif;color:#111;box-shadow:0 8px 30px rgba(0,0,0,.3)';
    b.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">Morning check</b><span><button type="button" id="chot-mc-again" style="border:1px solid #ccc;background:#fff;border-radius:6px;padding:4px 10px;cursor:pointer;margin-right:6px">Check again</button><button type="button" id="chot-mc-x" style="font-size:22px;border:0;background:none;cursor:pointer" title="Close">&times;</button></span></div>' +
      '<div style="margin-top:6px">Day: <input type="date" id="chot-mc-date" max="' + todayCT() + '" value="' + state.day + '" style="font-size:15px;padding:3px 6px"> <span style="color:#555;font-size:13px">(opens on the last weekday)</span></div>' +
      '<div id="chot-mc-body"></div>' +
      '<div style="margin-top:12px;color:#555;font-size:13px">Each person on that day\'s PHP or IOP census, from LightningStep: the group mark, the note (written, signed, the reason for an absence) and any discharge. You can pick the reason for an absence whose note isn\'t signed, and mark someone nobody marked as absent. Marking someone Present and writing their note stay with Christy and Connie.</div>';
    document.body.appendChild(b);
    $id('chot-mc-x').onclick = function () { if (state.running) { alert('Still working. Please wait until it finishes.'); return; } b.remove(); };
    $id('chot-mc-again').onclick = function () { if (!state.running) refresh(''); };
    $id('chot-mc-date').onchange = function () {
      var v = this.value;
      if (state.running || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v > todayCT()) { this.value = state.day; return; }
      state.day = v; state.other = {}; state.pending = {}; refresh('');
    };
    refresh('');
  }
  return { open: open, busy: function () { return !!state.running; } };
})();
