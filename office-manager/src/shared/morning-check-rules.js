  // ---------- Morning check (0.6.0): the rules for yesterday's attendance (no page needed; tested in tests/) ----------
  // Abigail, through Mendy (17 Dec 2026): each morning Tamara checks yesterday's PHP and IOP list in LightningStep: who
  // was here, who wasn't and why, who was discharged, and whose notes aren't done. Mendy's decisions: the reasons live in
  // LightningStep only, on the absence note ("Client was absent from group today (excused). Reason: Hospital."), written
  // by the C.A.'s panel (LS Forms / C.A. Tools 2.9.0) or here; the C.A. picks the reason when she marks someone absent;
  // Tamara fills the gaps and marks anyone nobody marked (that note carries her name on its signature line).
  // 0.6.3 (Mendy, 22 Dec 2026): three more excused reasons for a stay away the person comes back from. Same list and
  // order as C.A. Tools 2.9.3 and the CEO dashboard (it leaves these days out of the attendance rate).
  var MC_REASONS = { 2: ['Sick or medical', 'Hospital', 'Court or legal', 'Family emergency', 'Transportation', 'Work', 'Psychiatric or detox stay', 'Jail or lockup', 'Out of town (family visit)'], 3: ['No call, no show', 'Left early', 'Refused group'] };
  var MC_ABS = { 2: 'Client was absent from group today (excused).', 3: 'Client was absent from group today (unexcused).' };
  var MC_ABS_RE = /^Client was absent from group today \((excused|unexcused)\)\.(?:\s*Reason:\s*(.{1,120}?)\.?)?$/i;
  var mcCleanReason = function (v) { return String(v == null ? '' : v).replace(/[<>]/g, '').replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim().slice(0, 100); }; // 0.6.2: no < > (they don't come back)
  // 0.6.2 (review): the C.A. panel's group note in a note ("Individual participation and response:" is its own line)
  var MC_GROUP_RE = /Individual participation and response\s*:/i;
  // The absence line in a note's text: { mark: 2 excused | 3 unexcused, reason } or null when the note says something else.
  var mcAbsence = function (text) { var m = attStrip(text).match(MC_ABS_RE); return m ? { mark: /^un/i.test(m[1]) ? 3 : 2, reason: m[2] ? m[2].trim() : '' } : null; };
  var mcAbsenceText = function (mark, reason) { var b = MC_ABS[mark] || '', r = mcCleanReason(reason); return b && r ? b + ' Reason: ' + r + '.' : b; };
  // 0.6.2: the days the clinic is closed, the same list as Abigail's dashboard (Mendy's pick, 16 Dec 2026): New Year's
  // Day, Memorial Day, July 4, Labor Day, Thanksgiving (the day after is open), Christmas Eve (weekdays only) and Christmas. A
  // Saturday holiday is kept the Friday before, a Sunday one the Monday after.
  function mcHolidays(y) {
    var nth = function (mo, dow, n) { if (n > 0) { var f = new Date(Date.UTC(y, mo, 1)); return new Date(Date.UTC(y, mo, 1 + (dow - f.getUTCDay() + 7) % 7 + 7 * (n - 1))); } var l = new Date(Date.UTC(y, mo + 1, 0)); return new Date(Date.UTC(y, mo, l.getUTCDate() - (l.getUTCDay() - dow + 7) % 7)); };
    var kept = function (d) { var w = d.getUTCDay(); if (w === 6) d.setUTCDate(d.getUTCDate() - 1); if (w === 0) d.setUTCDate(d.getUTCDate() + 1); return d; };
    var iso = function (d) { return d.toISOString().slice(0, 10); };
    var L = {}; L[iso(kept(new Date(Date.UTC(y, 0, 1))))] = 'New Year\'s Day'; L[iso(nth(4, 1, -1))] = 'Memorial Day'; L[iso(kept(new Date(Date.UTC(y, 6, 4))))] = 'Independence Day'; L[iso(nth(8, 1, 1))] = 'Labor Day';
    // 1 Jan 2027: the day after Thanksgiving is open (Mendy, 24 Dec 2026: 11/27/2026 had groups), same as C.A. Tools 2.10.0.
    var tg = nth(10, 4, 4); L[iso(tg)] = 'Thanksgiving';
    // Mendy, 17 Dec 2026: Christmas on a Saturday is kept Friday the 24th and Christmas Eve moves to Thursday the 23rd.
    var ce = new Date(Date.UTC(y, 11, 24)); if (new Date(Date.UTC(y, 11, 25)).getUTCDay() === 6) L[iso(new Date(Date.UTC(y, 11, 23)))] = 'Christmas Eve'; else if (ce.getUTCDay() > 0 && ce.getUTCDay() < 6) L[iso(ce)] = 'Christmas Eve';
    L[iso(kept(new Date(Date.UTC(y, 11, 25))))] = 'Christmas';
    return L;
  }
  var mcHoliday = function (iso) { var y = +String(iso || '').slice(0, 4); return y ? mcHolidays(y)[iso] || mcHolidays(y + 1)[iso] || '' : ''; };
  // The last open weekday before a day: Monday's is the Friday before, and a holiday is skipped. "YYYY-MM-DD" in and out.
  var mcPrevWeekday = function (iso) {
    var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return '';
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    do { d.setUTCDate(d.getUTCDate() - 1); } while (d.getUTCDay() === 0 || d.getUTCDay() === 6 || mcHoliday(d.toISOString().slice(0, 10)));
    return d.toISOString().slice(0, 10);
  };
  // What one person's day needs. row: a joinAttendance row (mark, noteId, attended, charged, notOnCensus).
  // note: { signed, eie, empty, text } for their group note that day, or null (no note, or it couldn't be read).
  // dc: their discharge { date, type } dated that day or later, or null. day: the day checked. awayBefore: program days in a row before this
  // one when they were on the census and not marked attended (0 to 2).
  // Returns { level, who, text, reason, canReason, canMark }:
  //   level 'ok' (nothing to do), 'you' (Tamara acts here), 'others' (someone else: who says who)
  function mcStatus(row, note, dc, awayBefore, day) {
    var out = { level: 'ok', who: '', text: '', reason: '', canReason: false, canMark: false };
    var dcLine = dc ? 'Discharged ' + usDate(dc.date) + (dc.type ? ' (' + dc.type + ')' : '') + '.' : '';
    var longAway = !dc && awayBefore >= 2 ? ' Not here ' + (awayBefore + 1) + ' program days in a row. If they left, use Discharge a patient.' : '';
    if (row.notOnCensus) return Object.assign(out, { level: 'others', who: 'Mendy', text: 'In the group but not on the census that day.' });
    // 0.6.2 (review): a note that couldn't be read isn't "no note".
    if (note && note.error) return Object.assign(out, { level: 'you', text: 'Couldn\'t read the group note. Click Check again.' });
    if (row.mark === 1) {
      if (!note) return Object.assign(out, { level: 'others', who: 'Christy', text: 'Marked here, but no group note was found.' });
      if (note.eie) return Object.assign(out, { level: 'others', who: 'Christy', text: 'Marked here, but the note was entered in error.' });
      // 0.6.2 (review): here, but the note still says absent (a mark changed from absent): Christy's step 2 writes the
      // group note; once signed only Mendy can sort it out.
      if (mcAbsence(note.text)) return Object.assign(out, { level: 'others', who: note.signed ? 'Mendy' : 'Christy', text: note.signed ? 'Here, but the signed note says absent.' : 'Here, but the note still says absent. Christy\'s step 2 writes the group note.' });
      if (note.signed) return Object.assign(out, { text: 'Here. Note signed.' + (dcLine ? ' ' + dcLine : '') });
      if (note.empty) return Object.assign(out, { level: 'others', who: 'Christy', text: 'Here. Note not written yet.' });
      return Object.assign(out, { level: 'others', who: 'Connie', text: 'Here. Note written, waiting for Connie to sign.' });
    }
    if (row.mark === 2 || row.mark === 3) {
      var kind = row.mark === 2 ? 'Absent, excused' : 'Absent, unexcused';
      if (!note) return Object.assign(out, { level: 'others', who: 'Christy', text: kind + ', but no note was found.' });
      if (note.eie) return Object.assign(out, { level: 'others', who: 'Christy', text: kind + ', but the note was entered in error.' });
      var ab = mcAbsence(note.text), why = ab && ab.mark === row.mark ? ab.reason : '';
      // 0.6.2 (review): the note still holds the group note (marked absent after it was written), or says the other kind
      // of absence: Christy's step 2 rewrites it. Picking a reason here would only race her.
      if (!note.empty && MC_GROUP_RE.test(note.text)) return Object.assign(out, { level: 'others', who: note.signed ? 'Mendy' : 'Christy', text: note.signed ? kind + ', but the signed note still has the group note.' : kind + ', but the note still has the group note. Christy\'s step 2 changes it to the absence line.' });
      if (ab && ab.mark !== row.mark) return Object.assign(out, { level: 'others', who: note.signed ? 'Mendy' : 'Christy', text: note.signed ? kind + ', but the signed note says ' + (ab.mark === 2 ? 'excused' : 'unexcused') + '.' : kind + ', but the note says ' + (ab.mark === 2 ? 'excused' : 'unexcused') + '. Christy\'s step 2 fixes the note.' });
      var own = !note.empty && !ab; // text someone wrote by hand: kept as it is
      out.reason = why;
      if (own) return Object.assign(out, { level: note.signed ? 'ok' : 'others', who: note.signed ? '' : 'Connie', text: kind + '. The note has its own wording' + (note.signed ? '.' : ', waiting for Connie to sign.') + (dcLine ? ' ' + dcLine : '') + longAway });
      if (note.signed) return why ? Object.assign(out, { text: kind + '. Reason: ' + why + '. Note signed.' + (dcLine ? ' ' + dcLine : '') + longAway, level: longAway ? 'you' : 'ok' })
        : Object.assign(out, { level: 'others', who: 'Connie', text: kind + '. No reason, and the note is already signed. Connie can unlock it if the reason should go on it.' + (dcLine ? ' ' + dcLine : '') + longAway });
      out.canReason = true;
      if (!why) return Object.assign(out, { level: 'you', text: kind + '. Pick the reason.' + (dcLine ? ' ' + dcLine : '') + longAway });
      return Object.assign(out, { level: longAway ? 'you' : 'others', who: longAway ? '' : 'Connie', text: kind + '. Reason: ' + why + '. Waiting for Connie to sign.' + (dcLine ? ' ' + dcLine : '') + longAway });
    }
    // Nobody marked them in the group that day.
    if (dc && dc.date === day) return Object.assign(out, { text: dcLine });
    if (row.attended) return Object.assign(out, { level: 'others', who: 'Christy', text: 'Checked in at the front desk, not marked in the group. Christy marks them here and writes the note.' });
    if (row.charged) return Object.assign(out, { level: 'others', who: 'Mendy', text: 'Not marked, and the day is already billed.' });
    return Object.assign(out, { level: 'you', canMark: true, text: 'Nobody marked them. If they weren\'t here, mark them absent with the reason.' + (dcLine ? ' ' + dcLine : '') + longAway });
  }
  // How many program days in a row before the day someone was on the census and not marked attended.
  // days: [{ onCensus: {key:true}, attended: {key:true} }] newest first (the day before, then the one before that).
  var mcAwayBefore = function (key, days) { var n = 0; for (var i = 0; i < (days || []).length; i++) { var d = days[i]; if (d.onCensus[key] && !d.attended[key]) n++; else break; } return n; };
