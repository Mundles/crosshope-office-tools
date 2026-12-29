// ---------- Attendance (0.4.0): front-desk check-in ----------
// For the office manager. Marks a PHP or IOP patient's day attended, the way LightningStep's Attendance page does
// (Attendance menu > date > "+" on Enrolled Clients). What that does, verified on 7 Dec 2026 (Playwright, Demo patient):
//   - the census day is marked attended, and one attendance row is made under the name of whoever checked them in;
//     that row is what the biller sees in the Charges Queue;
//   - no clinical note. When Connie later marks the person Present in her group, LightningStep reuses this same row
//     (no second charge). If Connie marks them Absent, LightningStep takes the row and the census mark away.
// Check in also puts the person on that day's group list (enrollment) when they're missing from it, so Connie sees
// them in her session. It never marks Present in the group and never writes a note: those are Connie's.
// Undo takes the census mark and the attendance row away (DELETE /attendance/unmarkattended/<census id>, the route the
// Attendance page's hidden "-" button uses). Undo is refused once the day is billed ("Charged") or once Connie has
// marked the person Present in group.
// Not here (0.8.0): for a day someone was marked Present by mistake (checked in AND marked Present in Connie's group,
// so Undo is refused). It does what Mendy did by hand for Martell L. on 28 Dec 2026, in the connector's proven order:
//   1. marks that day's group note Entered in Error (POST /eielog/markeie, the note screen's Mark as Error), then reads
//      the note back. LightningStep then sets the session mark back to none;
//   2. takes the day off the census and retires the attendance row (DELETE /attendance/unmarkattended/<census id>).
// Retiring the note alone never takes the attendance away (verified 7 Dec 2026), which is why both steps run.
// Only when the day isn't billed and the note isn't signed. Anything else goes to Connie or Mendy.
var ATT = (function () {
  var $id = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var tok = function () { return document.querySelector('meta[name="csrf-token"]').content; };
  var COLOR = '#15803d';
  var LOC = 21;
  var state = { running: false, gen: 0, date: '', rows: { PHP: [], IOP: [] }, sessions: { PHP: [], IOP: [] }, msg: '' };

  // Today's date in Pine Bluff (Central time), "YYYY-MM-DD".
  function todayCT() {
    var p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    var g = function (t) { return (p.find(function (x) { return x.type === t; }) || {}).value; };
    return g('year') + '-' + g('month') + '-' + g('day');
  }
  // A POST through practice mode. LightningStep answers JSON or a page; both are fine.
  async function send(method, url, body, step) {
    var t = tok();
    var r = await chotFetch(url, { method: method, credentials: 'same-origin', headers: { 'X-CSRF-TOKEN': t, 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json' }, body: body ? new URLSearchParams(Object.assign({ _token: t }, body)) : undefined }, step);
    if (r && r.practice) return { practice: true };
    var txt = ''; try { txt = await r.text(); } catch (e) {}
    var j = null; try { j = JSON.parse(txt); } catch (e) {}
    return { ok: r.ok, status: r.status, json: j };
  }
  async function readJson(url, body) {
    var r = await send('POST', url, body, 'read');
    if (!r.ok || !r.json) throw new Error('LightningStep didn\'t answer ' + url + ' (' + (r.status || 'no answer') + ').');
    return r.json;
  }
  // 0.8.0: a group note's page, read only (the same reader as Morning check): signed? already in error? which day and client?
  async function readNote(id) {
    var r = await chotFetch('/groupnote/' + id + '/edit', { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    var h = await r.text();
    if (/name=["']password["']/i.test(h) && /\/(auth\/)?login/i.test(String(r.url || '') + h.slice(0, 4000))) throw new Error('LightningStep signed you out. Sign in, then click Check again.');
    if (!r.ok) throw new Error('LightningStep answered ' + r.status + ' on the group note.');
    var d = new DOMParser().parseFromString(h, 'text/html'), f = d.getElementById('frmgroup');
    if (!f) throw new Error('LightningStep didn\'t show the group note.');
    var g = function (n) { var el = f.querySelector('[name="' + n + '"]'); return el ? el.value || '' : ''; };
    return { signed: !d.getElementById('dss'), eie: !d.getElementById('iseie'), gsid: Number(g('groupsession_id')) || 0, clientId: Number(g('client_id')) || 0, inquiryId: Number(g('inquiry_id')) || 0 };
  }

  async function load(date) {
    var body = { location_id: LOC, datechosen: date, service_id: 0, draw: 1, start: 0, length: 2000 };
    var res = await Promise.all([
      readJson('/attendance/enrolleddatatable', body),
      readJson('/attendance/attendeddatatable', body),
      readJson('/groupsession/listsupervisor', { datestart: date, dateend: date, provider_id: 0, location_id: LOC, subprogram_id: 0 })
    ]);
    var enrolled = parseEnrolledRows(res[0].data), attended = parseAttendedRows(res[1].data);
    var sessions = pickSessions(res[2], LOC);
    var rosters = {};
    for (var p in sessions) {
      if (!sessions[p].length) { rosters[p] = []; continue; }
      var h = await (await chotFetch('/groupsession/' + sessions[p][0].id + '/edit', { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } })).text();
      rosters[p] = parseSessionRoster(h);
    }
    // Today only: client ids for people not on the group list yet, so Check in can add them to it.
    var censusIds = {};
    if (date === todayCT()) {
      try {
        var c = await readJson('/home/census', { draw: 1, start: 0, length: 2000, 'programfilter[]': 0 });
        (c.data || []).forEach(function (r) { if (/cross\s*hope/i.test(String(r.location || ''))) censusIds[attNameKey(r.lnamefname)] = { clientId: Number(r.client_id), inquiryId: Number(r.inquiry_id) }; });
      } catch (e) {}
    }
    var out = { PHP: joinAttendance(enrolled, attended, rosters.PHP, 'PHP'), IOP: joinAttendance(enrolled, attended, rosters.IOP, 'IOP') };
    ['PHP', 'IOP'].forEach(function (p) { out[p].forEach(function (r) { if (!r.clientId && censusIds[r.key]) { r.clientId = censusIds[r.key].clientId; r.inquiryId = censusIds[r.key].inquiryId; } }); });
    return { rows: out, sessions: sessions };
  }
  // Reads the chosen day again. An answer for a day that is no longer chosen (she changed the date while it loaded)
  // is thrown away, so a slow earlier read can't overwrite a newer one (seen in the 7 Dec test).
  async function reload() {
    var gen = ++state.gen, date = state.date;
    var r = await load(date);
    if (gen !== state.gen || date !== state.date) return false;
    state.rows = r.rows; state.sessions = r.sessions; return true;
  }

  function sessionLine(p) {
    var s = state.sessions[p] || [];
    if (!s.length) return '<div style="color:#b45309;font-size:14px">No ' + p + ' group is set up for this day yet. Connie makes it (Clinical &gt; Group Notes &gt; ' + p + '). Check in still works.</div>';
    var x = s[0];
    return '<div style="color:#444;font-size:14px">' + p + ' group ' + esc(t12(x.start)) + ' to ' + esc(t12(x.stop)) + ', ' + esc(x.provider || 'no provider') + (s.length > 1 ? ' <b style="color:#b91c1c">(' + s.length + ' groups that day: tell Mendy)</b>' : '') + '</div>';
  }
  function rowHtml(r, p) {
    var group = r.mark ? '<span style="color:' + (r.mark === 1 ? '#15803d' : '#b45309') + '">' + esc(ATT_MARK[r.mark]) + '</span>' : '<span style="color:#777">not yet</span>';
    var status, action = '';
    if (r.notOnCensus) { status = '<span style="color:#b91c1c">Not on the census that day</span>'; }
    else if (r.attended) {
      status = '<b style="color:#15803d">Checked in</b>' + (r.charged ? ' <span style="background:#fee2e2;color:#991b1b;border-radius:4px;padding:1px 6px;font-size:12px">Billed</span>' : '');
      if (!r.charged && r.mark !== 1) action = '<button type="button" data-undo="' + r.censusId + '" data-p="' + p + '" style="padding:5px 12px;border-radius:6px;border:1px solid #b91c1c;background:#fff;color:#b91c1c;cursor:pointer">Undo</button>';
      // 0.8.0: marked Present in group by mistake (Undo is refused then). Not here clears the note and the day.
      else if (!r.charged && r.mark === 1 && r.noteId) action = '<button type="button" data-nothere="' + r.censusId + '" data-p="' + p + '" style="padding:5px 12px;border-radius:6px;border:1px solid #b91c1c;background:#fff;color:#b91c1c;cursor:pointer">' + (state.date === todayCT() ? 'Not here today' : 'Not here') + '</button>';
    } else if (r.mark === 2 || r.mark === 3) {
      status = '<span style="color:#b45309">Marked absent in group</span>';
    } else {
      status = '<span style="color:#555">Not checked in</span>';
      if (state.date === todayCT()) action = '<button type="button" data-in="' + r.censusId + '" data-p="' + p + '" style="padding:6px 14px;border-radius:6px;border:0;background:' + COLOR + ';color:#fff;font-weight:600;cursor:pointer">Check in</button>';
    }
    return '<tr style="border-top:1px solid #e5e7eb"><td style="padding:6px 4px">' + esc(r.short) + '</td><td style="padding:6px 4px">' + status + '</td><td style="padding:6px 4px">' + group + '</td><td style="padding:6px 4px;text-align:right">' + action + '</td></tr>';
  }
  function draw() {
    var b = $id('chot-att'); if (!b) return;
    var body = $id('chot-att-body');
    var html = '<div id="chot-att-day" data-day="' + esc(state.date) + '" style="margin-top:6px;color:#111">Showing <b>' + esc(usDate(state.date)) + '</b></div>';
    // 0.4.2: the message sticks to the top of the box while the list scrolls, so a result is never out of view.
    html += state.msg ? '<div id="chot-att-msg" style="position:sticky;top:-16px;z-index:2;margin:6px 0;padding:8px 10px;border-radius:8px;background:#f1f5f9;border:2px solid ' + COLOR + '">' + state.msg + '</div>' : '';
    ['PHP', 'IOP'].forEach(function (p) {
      var rows = state.rows[p] || [];
      var done = rows.filter(function (r) { return r.attended; }).length, all = rows.filter(function (r) { return !r.notOnCensus; }).length;
      html += '<div style="margin-top:12px"><b style="font-size:16px">' + p + '</b> <span style="color:#555">' + done + ' of ' + all + ' checked in</span>' + sessionLine(p) +
        (rows.length ? '<table style="width:100%;border-collapse:collapse;margin-top:4px;font-size:15px"><tr style="color:#555;font-size:13px;text-align:left"><th style="padding:4px">Patient</th><th style="padding:4px">Today</th><th style="padding:4px">Group (Connie)</th><th></th></tr>' + rows.map(function (r) { return rowHtml(r, p); }).join('') + '</table>' : '<div style="color:#777">Nobody on the ' + p + ' census that day.</div>') + '</div>';
    });
    body.innerHTML = html;
    var mg = $id('chot-att-msg'); if (mg && mg.scrollIntoView) mg.scrollIntoView({ block: 'nearest' });
    [].forEach.call(body.querySelectorAll('button[data-in]'), function (x) { x.onclick = function () { act('in', x.getAttribute('data-p'), Number(x.getAttribute('data-in'))); }; });
    [].forEach.call(body.querySelectorAll('button[data-undo]'), function (x) { x.onclick = function () { act('undo', x.getAttribute('data-p'), Number(x.getAttribute('data-undo'))); }; });
    [].forEach.call(body.querySelectorAll('button[data-nothere]'), function (x) { x.onclick = function () { act('nothere', x.getAttribute('data-p'), Number(x.getAttribute('data-nothere'))); }; });
  }
  async function refresh(msg) {
    var body = $id('chot-att-body'); if (!body) return;
    if (msg !== undefined) state.msg = msg;
    body.innerHTML = '<div style="color:#555;margin-top:10px">Reading LightningStep...</div>';
    try { if (await reload()) draw(); }
    catch (e) { body.innerHTML = '<div style="color:#b91c1c;margin-top:10px">' + esc(e.message) + ' Make sure you are signed in, then click Check again.</div>'; }
  }
  function find(p, censusId) { return (state.rows[p] || []).filter(function (r) { return r.censusId === censusId; })[0]; }

  async function act(kind, p, censusId) {
    if (state.running) return;
    var r = find(p, censusId); if (!r) return;
    state.running = true;
    try {
      // 0.4.2: the list on screen can be minutes old (Connie may have marked the group, Malky may have billed the day,
      // someone else may have checked them in). Read LightningStep again and decide from what it says now.
      state.msg = 'Checking LightningStep...'; draw();
      if (!(await reload())) { state.msg = 'The day changed while checking. Nothing was saved.'; draw(); return; }
      var was = r; r = find(p, censusId);
      if (!r) { state.msg = '<span style="color:#b45309">' + esc(was.short) + ' isn\'t on the list anymore. Nothing was saved. Click Check again.</span>'; draw(); return; }
      if (kind === 'in') {
        if (r.attended) { state.msg = esc(r.short) + ' was already checked in (someone else did it a moment ago). Nothing was changed.'; draw(); return; }
        if (r.notOnCensus) { state.msg = '<span style="color:#b91c1c">' + esc(r.short) + ' isn\'t on the census that day. Nothing was saved. Tell Mendy.</span>'; draw(); return; }
        // 0.4.0: check-in is for today only, and never on top of an absence Connie marked: that would make an absent day
        // billable. Earlier days can be looked at and undone.
        if (state.date !== todayCT()) { state.msg = 'Check in is for today only. For an earlier day, ask Connie or Mendy.'; draw(); return; }
        if (r.mark === 2 || r.mark === 3) { state.msg = 'Connie marked ' + esc(r.short) + ' absent in group that day. Ask Connie before checking them in.'; draw(); return; }
        var a = await send('POST', '/attendance/markattended', { census_id: r.censusId, service_id: r.serviceId || ATT_PROGRAMS[p].service }, 'Check in ' + p);
        if (a.practice) { await refresh('Practice mode: ' + esc(r.short) + ' was not checked in.'); return; }
        if (!a.ok) { await refresh('<span style="color:#b91c1c">LightningStep didn\'t take the check-in for ' + esc(r.short) + ' (' + a.status + '). Nothing else was changed.</span>'); return; }
        var extra = '';
        var s = (state.sessions[p] || [])[0];
        if (s && !r.enrolled) {
          if (r.clientId) {
            var e = await send('POST', '/groupsession/enrollclient', { groupsession_id: s.id, client_id: r.clientId, groupdef_id: ATT_PROGRAMS[p].groupdef, groupname: s.groupName }, 'Add to the ' + p + ' group list');
            extra = e.ok ? ' Added to the ' + p + ' group list for Connie.' : ' <span style="color:#b45309">Couldn\'t add them to the ' + p + ' group list (' + e.status + '). Tell Connie.</span>';
          } else extra = ' <span style="color:#b45309">They\'re not on the ' + p + ' group list for that day. Tell Connie.</span>';
        }
        await reload();
        var now = find(p, censusId);
        state.msg = now && now.attended ? '<b style="color:#15803d">' + esc(r.short) + ' is checked in.</b>' + extra : '<span style="color:#b91c1c">' + esc(r.short) + ' doesn\'t show as checked in yet. Click Check again in a moment, then tell Mendy if it still doesn\'t.</span>';
        draw();
      } else if (kind === 'nothere') {
        await notHere(p, censusId, r);
      } else {
        if (!r.attended) { state.msg = esc(r.short) + ' isn\'t checked in anymore (someone else changed it a moment ago). Nothing was changed.'; draw(); return; }
        if (r.charged) { state.msg = esc(r.short) + '\'s day is already billed. Tell Malky and Mendy instead of undoing it.'; draw(); return; }
        if (r.mark === 1) { state.msg = 'Connie marked ' + esc(r.short) + ' Present in group. Ask Connie: she changes it in her group.'; draw(); return; }
        if (!confirm('Undo the check-in for ' + r.short + ' on ' + usDate(state.date) + '? The day comes off the census.')) return;
        var u = await send('DELETE', '/attendance/unmarkattended/' + r.censusId, null, 'Undo check-in');
        if (u.practice) { await refresh('Practice mode: the check-in was not undone.'); return; }
        await reload();
        var after = find(p, censusId);
        state.msg = after && !after.attended ? 'The check-in for ' + esc(r.short) + ' was undone.' : '<span style="color:#b91c1c">The check-in for ' + esc(r.short) + ' still shows. Tell Mendy.</span>';
        draw();
      }
    } catch (e) {
      if (e && e.practice) state.msg = 'Practice mode: nothing was saved.';
      else state.msg = '<span style="color:#b91c1c">' + esc(e.message || e) + '</span>';
      draw();
    } finally { state.running = false; }
  }

  // 0.8.0: Not here. r is the row as LightningStep shows it right now (act() read it again just before).
  async function notHere(p, censusId, r) {
    var day = usDate(state.date);
    if (!r.attended) { state.msg = esc(r.short) + ' isn\'t marked here on ' + esc(day) + ' anymore (someone changed it a moment ago). Nothing was changed.'; draw(); return; }
    if (r.charged) { state.msg = esc(r.short) + '\'s day on ' + esc(day) + ' is already billed. Nothing was changed. Tell Malky and Mendy.'; draw(); return; }
    if (r.mark !== 1) { state.msg = esc(r.short) + ' isn\'t marked Present in group anymore. Nothing was changed. Click Check again.'; draw(); return; }
    if (r.dupName) { state.msg = '<span style="color:#b91c1c">Two people share the name ' + esc(r.short) + ' on that day\'s list. Nothing was changed. Tell Mendy.</span>'; draw(); return; }
    if (!r.noteId || !r.clientId) { state.msg = '<span style="color:#b91c1c">The group note for ' + esc(r.short) + ' couldn\'t be found. Nothing was changed. Tell Mendy.</span>'; draw(); return; }
    var s = (state.sessions[p] || [])[0];
    if ((state.sessions[p] || []).length !== 1) { state.msg = '<span style="color:#b91c1c">There\'s more than one ' + p + ' group on ' + esc(day) + '. Nothing was changed. Tell Mendy.</span>'; draw(); return; }
    var n = await readNote(r.noteId);
    // The note must be this person's, in this day's group, live and not signed. A signed note is Connie's to unlock.
    if (n.eie) { state.msg = 'The group note for ' + esc(r.short) + ' is already marked Entered in Error. Nothing was changed. Click Check again, then tell Mendy if the day still shows.'; draw(); return; }
    if (n.signed) { state.msg = '<span style="color:#b45309">Connie already signed ' + esc(r.short) + '\'s group note for ' + esc(day) + '. Nothing was changed. Ask Connie: she unlocks the note and marks them Absent.</span>'; draw(); return; }
    // The client and inquiry come from the note page itself: on an earlier day the list has no inquiry ids (seen live
    // 28 Dec 2026, Demo P. on 12/27), and the note page always has both.
    if (n.clientId !== r.clientId || !n.inquiryId || n.gsid !== s.id) { state.msg = '<span style="color:#b91c1c">The group note doesn\'t match ' + esc(r.short) + ' on ' + esc(day) + '. Nothing was changed. Tell Mendy.</span>'; draw(); return; }
    if (!confirm(r.short + ' was NOT here on ' + day + '?\n\nThis marks their ' + p + ' group note for that day Entered in Error and takes the day off the census and the attendance. Use it only when they weren\'t here.')) { state.msg = 'Nothing was changed.'; draw(); return; }
    var reason = 'Not here ' + day + '. Marked Present by mistake. Cleared with ' + TOOL + '.';
    var e = await send('POST', '/eielog/markeie', { inquiry_id: n.inquiryId, client_id: n.clientId, modelname: 'groupnote', docname: 'Group Note', eiereason: reason, doc_id: r.noteId, tablename: 'groupnotes' }, 'Not here: note Entered in Error');
    if (e.practice) { await refresh('Practice mode: nothing was changed.'); return; }
    var n2 = null; try { n2 = await readNote(r.noteId); } catch (x) {}
    if (!n2) { await refresh('<span style="color:#b91c1c">Couldn\'t confirm the group note for ' + esc(r.short) + ' was marked Entered in Error. The day was left alone. Click Check again, then tell Mendy.</span>'); return; }
    if (!n2.eie) { await refresh('<span style="color:#b91c1c">LightningStep didn\'t mark the group note for ' + esc(r.short) + ' Entered in Error' + (e.status && !e.ok ? ' (' + e.status + ')' : '') + ' (it may already be on a charge). Nothing else was changed. Ask Connie or Mendy.</span>'); return; }
    var u = await send('DELETE', '/attendance/unmarkattended/' + r.censusId, null, 'Not here: take the day off');
    try { await reload(); }
    catch (x) { state.msg = '<span style="color:#b45309">The group note for ' + esc(r.short) + ' is Entered in Error and the day was sent to come off, but the list couldn\'t be read again. Click Check again to see the day. Tell Mendy if it still shows.</span>'; draw(); return; }
    var after = find(p, censusId);
    if (after && !after.attended) state.msg = '<b style="color:#15803d">Done. ' + esc(r.short) + ' isn\'t marked here on ' + esc(day) + ' anymore.</b> The group note is Entered in Error and the day is off the census. A discharge can go through now.';
    else state.msg = '<span style="color:#b91c1c">The group note for ' + esc(r.short) + ' is Entered in Error, but the day still shows as here' + (u && u.status ? ' (' + u.status + ')' : '') + '. Tell Mendy.</span>';
    draw();
  }

  function open() {
    var old = $id('chot-att');
    if (old) { if (!state.running) old.remove(); return; }
    state.date = todayCT(); state.msg = '';
    var b = document.createElement('div'); b.id = 'chot-att';
    b.style.cssText = 'position:fixed;top:40px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;border:3px solid ' + COLOR + ';border-radius:12px;padding:16px;width:min(760px,96vw);max-height:88vh;overflow:auto;font:15px system-ui,"Segoe UI",sans-serif;color:#111;box-shadow:0 8px 30px rgba(0,0,0,.3)';
    b.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">Attendance (check in)</b><span><button type="button" id="chot-att-again" style="border:1px solid #ccc;background:#fff;border-radius:6px;padding:4px 10px;cursor:pointer;margin-right:6px">Check again</button><button type="button" id="chot-att-x" style="font-size:22px;border:0;background:none;cursor:pointer" title="Close">&times;</button></span></div>' +
      '<div style="margin-top:6px">Day: <input type="date" id="chot-att-date" max="' + state.date + '" value="' + state.date + '" style="font-size:15px;padding:3px 6px"></div>' +
      '<div id="chot-att-body"></div>' +
      '<div style="margin-top:12px;color:#555;font-size:13px">Check in is for today. Earlier days show what was marked, and a check-in can be undone. Not here is for someone marked Present in group who wasn\'t here: it clears that day (only before Connie signs the note and before it\'s billed). Check in marks the patient\'s PHP or IOP day attended in LightningStep (the census and the attendance the biller sees) and puts them on the group list if they\'re missing. It doesn\'t mark the group or write a note: Connie marks Present in her group and writes the note.</div>';
    document.body.appendChild(b);
    $id('chot-att-x').onclick = function () { if (state.running) { alert('Still working. Please wait until it finishes.'); return; } b.remove(); };
    $id('chot-att-again').onclick = function () { if (!state.running) refresh(''); };
    $id('chot-att-date').onchange = function () {
      var v = this.value;
      if (state.running) { this.value = state.date; return; } // 0.8.0 (review): never switch days in the middle of a save
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v > todayCT()) { this.value = state.date; return; }
      state.date = v; refresh('');
    };
    refresh('');
  }

  return { open: open, busy: function () { return !!state.running; } };
})();
