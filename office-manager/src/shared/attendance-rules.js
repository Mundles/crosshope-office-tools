  // ---------- Attendance: reading LightningStep's answers (0.4.0, no page needed; tested in tests/) ----------
  // Recorded 7 Dec 2026 (Playwright, Mendy's sign-in, read only):
  //   POST /attendance/enrolleddatatable {location_id, datechosen, service_id:0} -> people on that day's census NOT yet
  //     marked attended: census_id, name "Last, First", programname, and a <select> whose selected option is the
  //     program's service (PHP 219, IOP 20). The page's "+" posts /attendance/markattended {census_id, service_id}.
  //   POST /attendance/attendeddatatable (same body) -> people marked attended: name, programname, totalhours, and
  //     unenrollbutton: a button whose value is the census id, disabled with a "Charged" label once billed.
  //   POST /groupsession/listsupervisor {datestart, dateend, provider_id:0, location_id, subprogram_id:0}
  //     -> {groupsessions:[{id, datedoc, timestart, timestop, groupname "PHP (Cross Hope By Restaura)", providername}]}
  //   GET /groupsession/<id>/edit -> one <tr id="mainrow<client>"> per enrolled person, with
  //     var at = "<mark>"; var cid = "<client>";  (0 none, 1 Present, 2 Absent Excused, 3 Absent Unexcused),
  //     radios data-client_id/data-inquiry_id, the name link /client/index/<client>?section=notes, and
  //     id="btnpart<client>" data-note_id="<note id or 0>".
  var ATT_PROGRAMS = { PHP: { service: 219, groupdef: 37 }, IOP: { service: 20, groupdef: 2 } };
  var ATT_MARK = { 0: '', 1: 'Present', 2: 'Absent, excused', 3: 'Absent, unexcused' };
  var attStrip = function (s) { return String(s == null ? '' : s).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#039;|&#39;/g, "'").replace(/\s+/g, ' ').trim(); };
  // "PHP", "IOP" or '' for any program name ("PHP.", "IOP. 1", "IOP (Cross Hope by Restaura)", "OBOT/OP" -> '')
  var attProgram = function (name) { var m = String(name || '').trim().match(/^(PHP|IOP)\b/i); return m ? m[1].toUpperCase() : ''; };
  // One key for a person's name, whatever the order: "Wizardtest, Demo", "demo wizardtest", "wizardtest|demo" -> "demo|wizardtest"
  var attNameKey = function (name) {
    var s = String(name || '').toLowerCase();
    var parts;
    if (s.indexOf('|') > -1) parts = s.split('|').reverse();
    else if (s.indexOf(',') > -1) { var c = s.split(','); parts = [c.slice(1).join(' '), c[0]]; }
    else parts = s.split(/\s+/);
    var w = parts.join(' ').replace(/[^a-z\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
    return w.length ? w[0] + '|' + w[w.length - 1] : '';
  };
  // "Wizardtest, Demo" -> "Demo W."
  var attShort = function (name) {
    var s = attStrip(name), first, last;
    if (s.indexOf(',') > -1) { last = s.split(',')[0].trim(); first = s.split(',').slice(1).join(' ').trim(); }
    else { var w = s.split(/\s+/); first = w[0] || ''; last = w[w.length - 1] || ''; }
    first = first.split(/\s+/)[0] || '';
    return (first + ' ' + (last ? last.charAt(0).toUpperCase() + '.' : '')).trim();
  };
  function parseEnrolledRows(rows) {
    return (rows || []).map(function (r) {
      var sel = String(r.program || '');
      var svc = (sel.match(/<option value='(\d+)'[^>]*selected/) || sel.match(/value='(\d+)'/) || [])[1];
      return { censusId: Number(r.census_id) || Number((String(r.enrollbutton || '').match(/value='(\d+)'/) || [])[1]) || 0, name: attStrip(r.name), program: attProgram(r.programname), programName: attStrip(r.programname), serviceId: Number(svc) || 0, attended: false, charged: false };
    }).filter(function (x) { return x.censusId; });
  }
  function parseAttendedRows(rows) {
    return (rows || []).map(function (r) {
      var b = String(r.unenrollbutton || '');
      return { censusId: Number((b.match(/value='(\d+)'/) || [])[1]) || 0, name: attStrip(r.name), program: attProgram(r.programname), programName: attStrip(r.programname), hours: attStrip(r.totalhours), attended: true, charged: /Charged/i.test(b) || /\bdisabled\b/.test(b.split('>')[0]) };
    }).filter(function (x) { return x.censusId; });
  }
  // The day's PHP and IOP sessions at one location, from listsupervisor's answer.
  function pickSessions(answer, locationId) {
    var list = (answer && answer.groupsessions) || [];
    if (!Array.isArray(list)) list = Object.keys(list).map(function (k) { return list[k]; });
    var out = { PHP: [], IOP: [] };
    list.forEach(function (s) {
      if (locationId && Number(s.location_id) !== Number(locationId)) return;
      var p = attProgram(s.groupname);
      if (p) out[p].push({ id: Number(s.id), date: String(s.datedoc || '').slice(0, 10), start: String(s.timestart || ''), stop: String(s.timestop || ''), groupName: attStrip(s.groupname), provider: attStrip(s.providername) });
    });
    return out;
  }
  // Everyone enrolled in a session, from the session page's html.
  function parseSessionRoster(html) {
    html = String(html || '');
    var out = [], seen = {}, re = /var at = "(\d+)";\s*var cid = "(\d+)";/g, m;
    while ((m = re.exec(html))) {
      var cid = m[2]; if (seen[cid]) continue; seen[cid] = 1;
      var nm = '', a, reA = new RegExp('<a href="/client/index/' + cid + '\\?section=notes">([^<]*)</a>', 'g');
      while ((a = reA.exec(html))) { if (attStrip(a[1])) { nm = attStrip(a[1]); break; } }
      var inq = (html.match(new RegExp('data-client_id="' + cid + '" data-inquiry_id="(\\d+)"')) || [])[1] || '';
      // The note's id: once a note exists the page has <input type="hidden" id="note_id<client>" name="note_id" value="<note>">
      // and the Participation button loses its data-note_id (seen 7 Dec 2026 after a mark); before that, btnpart<client> carries it (0).
      var note = (html.match(new RegExp('id="note_id' + cid + '"[^>]*value="(\\d+)"')) || html.match(new RegExp('data-note_id="(\\d+)"[^>]*data-client_id="' + cid + '"')) || html.match(new RegExp('id="btnpart' + cid + '"[^>]*data-note_id="(\\d+)"')) || html.match(new RegExp('btngoedit' + cid + '"[^>]*data-note_id="(\\d+)"')) || [])[1] || '0';
      out.push({ clientId: Number(cid), inquiryId: Number(inq) || 0, name: nm, mark: Number(m[1]), noteId: Number(note) || 0 });
    }
    return out;
  }
  // One row per person for a day and program: the census (marked or not) joined to the session's roster by name.
  function joinAttendance(enrolled, attended, roster, program) {
    var rows = [], byKey = {};
    enrolled.concat(attended).forEach(function (c) {
      if (program && c.program !== program) return;
      var k = attNameKey(c.name);
      if (byKey[k]) { byKey[k].dupName = true; return; } // the same person can't be both: the first answer wins. 0.8.0: two census rows with one name key are marked, so nothing acts on the wrong one
      var r = { key: k, name: c.name, short: attShort(c.name), program: c.program, censusId: c.censusId, serviceId: c.serviceId || 0, attended: c.attended, charged: c.charged, hours: c.hours || '', clientId: 0, inquiryId: 0, mark: 0, noteId: 0, enrolled: false };
      byKey[k] = r; rows.push(r);
    });
    var rosterSeen = {};
    (roster || []).forEach(function (p) {
      var k = attNameKey(p.name), r = byKey[k];
      // 0.8.0 (review): two people on the group list with one name key would overwrite each other's note id.
      if (rosterSeen[k]) { if (r) r.dupName = true; return; }
      rosterSeen[k] = 1;
      if (!r) { r = { key: k, name: p.name, short: attShort(p.name), program: program || '', censusId: 0, serviceId: 0, attended: false, charged: false, hours: '', notOnCensus: true }; byKey[k] = r; rows.push(r); }
      r.clientId = p.clientId; r.inquiryId = p.inquiryId; r.mark = p.mark; r.noteId = p.noteId; r.enrolled = true;
    });
    rows.sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : 0; });
    return rows;
  }
  // A past day is only safe to mark when the patient's newest admission had already started by then. LightningStep
  // files a new group note on the patient's CURRENT admission (seen 3 Dec 2026: Nickolas C.'s October notes landed on
  // his November admission), so a day from an earlier admission would get its note on the wrong one.
  // rows: /admission/getadmissionsdatatable's data (dateadmission 'YYYY-MM-DD', status). Returns the later start date, or ''.
  function admissionStartedAfter(rows, day) {
    var later = (rows || []).filter(function (a) { return !/error/i.test(attStrip(a.status)) && /^\d{4}-\d{2}-\d{2}/.test(String(a.dateadmission || '')) && String(a.dateadmission).slice(0, 10) > day; })
      .map(function (a) { return String(a.dateadmission).slice(0, 10); }).sort();
    return later.length ? later[later.length - 1] : '';
  }
