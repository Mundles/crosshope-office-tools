  // ---------- Morning check (0.6.0): the rules for yesterday's attendance (no page needed; tested in tests/) ----------
  // Abigail, through Mendy (17 Dec 2026): each morning Tamara checks yesterday's PHP and IOP list in LightningStep: who
  // was here, who wasn't and why, who was discharged, and whose notes aren't done. Mendy's decisions: the reasons live in
  // LightningStep only, on the absence note ("Client was absent from group today (excused). Reason: Hospital."), written
  // by the C.A.'s panel (LS Forms / C.A. Tools 2.9.0) or here; the C.A. picks the reason when she marks someone absent;
  // Tamara fills the gaps and marks anyone nobody marked (that note carries her name on its signature line).
  var MC_REASONS = { 2: ['Sick or medical', 'Hospital', 'Court or legal', 'Family emergency', 'Transportation', 'Work'], 3: ['No call, no show', 'Left early', 'Refused group'] };
  var MC_ABS = { 2: 'Client was absent from group today (excused).', 3: 'Client was absent from group today (unexcused).' };
  var MC_ABS_RE = /^Client was absent from group today \((excused|unexcused)\)\.(?:\s*Reason:\s*(.{1,120}?)\.?)?$/i;
  var mcCleanReason = function (v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim().slice(0, 100); };
  // The absence line in a note's text: { mark: 2 excused | 3 unexcused, reason } or null when the note says something else.
  var mcAbsence = function (text) { var m = attStrip(text).match(MC_ABS_RE); return m ? { mark: /^un/i.test(m[1]) ? 3 : 2, reason: m[2] ? m[2].trim() : '' } : null; };
  var mcAbsenceText = function (mark, reason) { var b = MC_ABS[mark] || '', r = mcCleanReason(reason); return b && r ? b + ' Reason: ' + r + '.' : b; };
  // The last weekday before a day: Monday's is the Friday before. "YYYY-MM-DD" in and out.
  var mcPrevWeekday = function (iso) {
    var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return '';
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    do { d.setUTCDate(d.getUTCDate() - 1); } while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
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
    if (row.mark === 1) {
      if (!note) return Object.assign(out, { level: 'others', who: 'Christy', text: 'Marked here, but no group note was found.' });
      if (note.eie) return Object.assign(out, { level: 'others', who: 'Christy', text: 'Marked here, but the note was entered in error.' });
      if (note.signed) return Object.assign(out, { text: 'Here. Note signed.' + (dcLine ? ' ' + dcLine : '') });
      if (note.empty) return Object.assign(out, { level: 'others', who: 'Christy', text: 'Here. Note not written yet.' });
      return Object.assign(out, { level: 'others', who: 'Connie', text: 'Here. Note written, waiting for Connie to sign.' });
    }
    if (row.mark === 2 || row.mark === 3) {
      var kind = row.mark === 2 ? 'Absent, excused' : 'Absent, unexcused';
      if (!note) return Object.assign(out, { level: 'others', who: 'Christy', text: kind + ', but no note was found.' });
      if (note.eie) return Object.assign(out, { level: 'others', who: 'Christy', text: kind + ', but the note was entered in error.' });
      var ab = mcAbsence(note.text), why = ab && ab.mark === row.mark ? ab.reason : '';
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
