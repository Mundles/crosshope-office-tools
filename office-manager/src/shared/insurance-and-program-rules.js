  // ----- member ID shapes (0.5.1) -----
  // Read from every BCBS, Ambetter, Arkansas Total Care and CareSource payer in LightningStep (10 Dec 2026):
  //   Medicaid Arkansas: 10 digits.  CareSource: 11 digits (113...).
  //   BCBS Arkansas: 3 or 4 letters, then a digit (EXX6..., XCM92..., SXA86..., OOS16..., SIMM6..., PXGY0...).
  //   Ambetter and Arkansas Total Care (both Centene): U then digits, or UZ then digits. The ID can't tell them apart.
  //   Medicare (MBI): 11 characters, digit-letter pattern (1EG4-TE5-MK73).
  // Returns 'medicaid', 'caresource', 'bcbs', 'centene', 'medicare' or '' (unknown shape: no conclusion).
  function idKind(id) {
    var s = String(id || '').replace(/[\s-]/g, '').toUpperCase();
    if (!s) return '';
    if (/^\d{10}$/.test(s)) return 'medicaid';
    if (/^\d{11}$/.test(s)) return 'caresource';
    if (/^\d[AC-HJKMNP-RT-Y][AC-HJKMNP-RT-Y0-9]\d[AC-HJKMNP-RT-Y][AC-HJKMNP-RT-Y0-9]\d[AC-HJKMNP-RT-Y]{2}\d{2}$/.test(s)) return 'medicare';
    if (/^UZ?\d{8,10}$/.test(s)) return 'centene';
    if (/^[A-Z]{3,4}\d[A-Z0-9]{5,12}$/.test(s)) return 'bcbs';
    return '';
  }
  var KIND_OF = { '43': 'medicaid', '70': 'caresource', '3': 'bcbs', '27': 'centene', '60': 'centene' };
  var KIND_NAME = { medicaid: 'an Arkansas Medicaid ID (10 digits)', caresource: 'a CareSource ID (11 digits)', bcbs: 'a BCBS Arkansas ID (letters, then numbers)', centene: 'an Ambetter or Arkansas Total Care ID (starts with U)', medicare: 'a Medicare ID' };
  var MEDICARE_WORDS = /medicare|\bd-?snp\b|wellcare|allwell|humana|\bqmb\b/i;

  // ----- contract map (Mendy's table, tenant findings 23 Nov 2026) -----
  function pickContract(v, demo) {
    v = v || {};
    var t = ((v.insurance || '') + ' ' + (v.plan || '') + ' ' + (v.planType || '')).toLowerCase();
    var res = { id: '', name: '', program: '', flags: [] };
    var ids = { medicaid: v.medicaidId || '', member: v.memberId || '' };
    // 0.5.1: an inactive or ended policy stops before anything else.
    if (v.inactive) { res.stop = 'The VOB says this policy is inactive or terminated' + (v.active ? ' (ACTIVE: ' + v.active + ')' : '') + '. Don\'t admit on it. Ask Mendy.'; return res; }
    if (v.termDate && isoDate(v.termDate) && isoDate(v.termDate) < new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })) { res.stop = 'The VOB says this policy ended on ' + v.termDate + '. Don\'t admit on it. Ask Mendy.'; return res; }
    var named = t.replace(/\s+/g, ' ').trim();
    if (!named) {
      // 0.5.1: no insurance line (James's short Medicaid reply has only Name, DOB, Medicaid ID # and Effective Date).
      if (MEDICARE_WORDS.test(v.text || '')) { res.stop = 'The VOB talks about a Medicare plan and has no insurance line. Medicare plans aren\'t in the contract table. Ask Mendy.'; return res; }
      var k = idKind(ids.medicaid) || idKind(ids.member), why = ' (no insurance line in the VOB, so it was picked from the member ID: ' + (KIND_NAME[k] || '') + '). Check it against the card or MMIS.';
      if (k === 'medicaid') { res.id = '43'; res.name = 'Medicaid Arkansas'; res.program = 'IOP'; res.flags.push('Medicaid Arkansas' + why); res.flags.push('A PASSE or ARHOME carrier would show in MMIS, not the VOB. If one shows up, the payer and program change (PHP).'); return res; }
      if (k === 'bcbs') { res.id = '3'; res.name = 'BCBS Arkansas'; res.program = 'PHP'; res.flags.push('BCBS Arkansas' + why); return res; }
      if (k === 'caresource') { res.id = '70'; res.name = 'Caresource Arkansas'; res.program = 'PHP'; res.flags.push('CareSource' + why); return res; }
      if (k === 'centene') { res.stop = 'The VOB has no insurance line, and the member ID starts with U. Ambetter and Arkansas Total Care IDs both look like that. Ask Mendy which one it is.'; return res; }
      if (k === 'medicare') { res.stop = 'The member ID looks like a Medicare ID, and the VOB has no insurance line. Medicare plans aren\'t in the contract table. Ask Mendy.'; return res; }
      res.stop = 'The VOB has no insurance line (INSURANCE:, INSURANCE PROVIDER: or Primary Insurance:), and the member ID doesn\'t show which plan it is. Ask Mendy which contract to use.'; return res;
    }
    if (MEDICARE_WORDS.test(t) || /empower|summit|\buhc\b|united|optum|\bumr\b|aetna|cigna|anthem/.test(t)) { res.stop = 'This plan (' + (v.insurance || v.plan) + ') isn\'t in the contract table yet. Ask Mendy which contract to use.'; return res; }
    if (/caresource/.test(t)) { res.id = '70'; res.name = 'Caresource Arkansas'; res.program = 'PHP'; }
    else if (/total\s*care|\batc\b/.test(t)) { res.id = '60'; res.name = 'Arkansas Total Care'; res.program = 'PHP'; }
    else if (/ambetter|celtic|qualchoice/.test(t)) { res.id = '27'; res.name = 'Ambetter of Arkansas'; res.program = 'PHP'; }
    else if (/health\s*advantage|arkansas\s*blue|blue\s*cross.*arkansas|arkansas.*blue\s*cross|bcbs\s*(of\s*)?(ar|arkansas)\b|arhome.*(bcbs|blue)|^bcbs\b|\bbcbs$|blue\s*cross/.test(named)) { res.id = '3'; res.name = 'BCBS Arkansas'; res.program = 'PHP'; }
    else if (/medicaid|fee.for.service|\barkids\b/.test(t)) { res.id = '43'; res.name = 'Medicaid Arkansas'; res.program = 'IOP'; res.flags.push('The VOB says Medicaid only. A PASSE or ARHOME carrier would show in MMIS, not the VOB. If one shows up, the payer and program change (PHP).'); }
    else { res.stop = 'The VOB insurance (' + v.insurance + ') doesn\'t match the contract table. Ask Mendy which contract to use.'; return res; }
    // 0.5.1: the member ID's shape must agree with the plan named.
    var want = KIND_OF[res.id], idUsed = res.id === '43' ? (ids.medicaid || ids.member) : (ids.member || ids.medicaid), got = idKind(idUsed);
    if (want && got && got !== want) { res.stop = 'The VOB names ' + res.name + ', but the member ID looks like ' + KIND_NAME[got] + '. One of them is wrong. Check the VOB, the card or MMIS, then ask Mendy.'; return res; }
    if (res.id !== '43' && ids.medicaid && ids.member && ids.medicaid !== ids.member) res.flags.push('The VOB also has a Medicaid ID. If Medicaid is a second insurance, add it with the Insurance button after the admission.');
    return res;
  }

  // The contracts pickContract() can hand back, as [contract id, name]. New patient's Outpatient screen offers
  // this list when there is no insurance line to go by (0.2.0).
  var CONTRACTS = [['70', 'Caresource Arkansas'], ['60', 'Arkansas Total Care'], ['27', 'Ambetter of Arkansas'], ['3', 'BCBS Arkansas'], ['43', 'Medicaid Arkansas']];

  // ----- program by insurance (CrossHope's rule) -----
  // Medicaid Arkansas (straight Medicaid, contract 43: not a PASSE, Ambetter,
  // CareSource or Blue plan) goes to IOP. Every other payer goes to PHP.
  var RULE_IOP_CONTRACT = '43';

  // The same name test LS Forms uses on the census payer name.
  function isStraightMedicaid(payerName) {
    var n = String(payerName || '');
    return /medicaid/i.test(n) && !/passe|caresource|total care|ambetter|blue/i.test(n);
  }
  // What the rule gives for a contract: 'IOP' for Medicaid Arkansas, 'PHP' for every other payer.
  function ruleProgram(contractId) { return String(contractId) === RULE_IOP_CONTRACT ? 'IOP' : 'PHP'; }

  // ----- Outpatient (0.2.0) -----
  // LightningStep's outpatient program at Cross Hope: name "OP", program_id 21, subprogram_id 3 (seen live
  // 6 Dec 2026: 22 admissions since June). The IOP and PHP insurance rule does not cover it.
  var OP_SUB = '3', OP_LABEL = 'Outpatient (OP)';
  // Is this LightningStep program name the outpatient one? "OP" (and "OP.", "Outpatient") yes; "IOP", "OBOT" no.
  // Seen live (night of 5 to 6 Dec 2026, a demo patient admitted to OP with this tool): Chart check read "In
  // Outpatient (OP) since ..." and its rule row was green, so the census names the program in a way this takes.
  // If a chart ever reads "In <something else>", the census calls the program by another name: add it here.
  function isOutpatient(programName) { return /^(?:OP|outpatient)(?![A-Za-z0-9])/i.test(String(programName || '').trim()); }

  // 'IOP' or 'PHP' for a LightningStep program name ("IOP", "PHP", "IOP. 1", "PHP."), '' for anything else.
  function programType(programName) {
    var p = String(programName || '').trim();
    return /^IOP\b/i.test(p) ? 'IOP' : /^PHP\b/i.test(p) ? 'PHP' : '';
  }
  // What a VOB or prescreen asked for: '' (nothing), 'IOP', 'PHP', 'EITHER' (both named) or 'OTHER'.
  // TODO(live): check the real answer choices of "Program wanted" on the CrossHope Phone Prescreen (Jotform)
  // against this list, so a normal PHP or IOP answer never reads as OTHER and "Ask Mendy" stops only when it should.
  // OTHER means it names another kind of care (outpatient, OBOT and so on), or names neither IOP nor PHP.
  function requestedProgram(text) {
    var s = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!s || /^(n\/?a|none|no|not sure|unsure|unknown|undecided|tbd|\?+)\.?$/.test(s)) return '';
    var iop = false, php = false;
    var rest = s.replace(/intensive[\s-]*out[\s-]*patient|\biop\b/g, function () { iop = true; return ' '; })
      .replace(/partial[\s-]*hospitali[sz]ation|\bphp\b/g, function () { php = true; return ' '; });
    if (/out[\s-]*patient|\bop\b|\bobot\b|\bmat\b|suboxone|detox|residential|\bin[\s-]?patient\b|\bgaba\b|springs|nursing/.test(rest)) return 'OTHER';
    if (iop && php) return 'EITHER';
    if (iop) return 'IOP';
    if (php) return 'PHP';
    return 'OTHER';
  }
  // c: what pickContract returned. v: the parsed VOB. pre: the parsed prescreen.
  // Returns { program: 'IOP' | 'PHP' | '', reason: one plain sentence, stop: '' or why to stop, note: '' or a warning }.
  function programRule(c, v, pre) {
    c = c || {}; v = v || {}; pre = pre || {};
    var res = { program: '', reason: '', stop: '', note: '' };
    var asks = [['VOB', v.program], ['prescreen', pre.program]], wanted = [];
    for (var i = 0; i < asks.length; i++) {
      var r = requestedProgram(asks[i][1]);
      if (r === 'OTHER') { res.stop = 'The ' + asks[i][0] + ' asks for "' + String(asks[i][1]).trim() + '". New patient only admits to IOP or PHP. Ask Mendy.'; return res; }
      if (r === 'IOP' || r === 'PHP') wanted.push([asks[i][0], r]);
    }
    if (!c.id) return res; // no contract: pickContract already said why
    res.program = String(c.id) === RULE_IOP_CONTRACT ? 'IOP' : 'PHP';
    res.reason = res.program === 'IOP' ? 'Medicaid Arkansas goes to IOP.' : (c.name || 'This payer') + ' is not Medicaid Arkansas, so it goes to PHP.';
    var other = wanted.filter(function (x) { return x[1] !== res.program; })[0];
    if (other) res.note = 'The ' + other[0] + ' asked for ' + other[1] + '. CrossHope\'s rule picks ' + res.program + ' for this insurance. Change it only if Mendy said so.';
    return res;
  }

  // ----- is this VOB for the person on the chart? (no page needed, 0.2.0) -----
  // The same compare New patient makes between the prescreen and the VOB: the chart's name must hold the VOB's
  // last name (letters only, capitals or not), and the two dates of birth must be the same day.
  // v: { name, dob } from the VOB. chart: { name, dob } from LightningStep. A date is "MM/DD/YYYY" or "YYYY-MM-DD".
  // Returns { name, dob }, each true (agrees), false (does not) or null (one side is empty or can't be read, so
  // there was nothing to compare).
  function samePerson(v, chart) {
    v = v || {}; chart = chart || {};
    var letters = function (s) { return String(s || '').toLowerCase().replace(/[^a-z]/g, ''); };
    var day = function (s) { s = String(s || '').trim(); var m = s.match(/^\d{4}-\d{2}-\d{2}/); return m ? m[0] : (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(s) ? isoDate(s) : ''); };
    var nm = String(v.name || '').trim().split(/\s+/), last = letters(nm[nm.length - 1]), have = letters(chart.name);
    var a = day(v.dob), b = day(chart.dob);
    return { name: last && have ? have.indexOf(last) > -1 : null, dob: a && b ? a === b : null };
  }

  // "2026-12-01" -> "2026-11-30". '' when it is not a date.
  var dayBefore = function (iso) {
    var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '';
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]) - 864e5);
    return isNaN(d) ? '' : d.toISOString().slice(0, 10);
  };

  // ----- the message for the VOB chat in Teams (no page needed, 0.2.0) -----
  // Plain lines with the same labels parseVob() reads, so the message can be pasted back into New patient or
  // Insurance later. kind: 'added' (New patient) or 'insurance' (the Insurance button).
  // d: { name, dob, insurance, contractId, member, group, eff, verified, program, adate, atime, old }.
  //   dob, eff, verified, adate and old.ended are "YYYY-MM-DD" or "MM/DD/YYYY". verified '' gives "not verified".
  //   old: { name, ended: its last day, or '' when it was kept as secondary }, or null when there was none.
  // The member ID is in this message because the office manager typed or pasted it herself a moment ago. It is
  // put on the screen for her to copy into Teams. It is never stored and never logged.
  function chatMessage(kind, d) {
    d = d || {};
    var one = function (s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); };
    var day = function (s) { s = one(s); return /^\d{4}-\d{2}-\d{2}/.test(s) ? usDate(s) : s; };
    // "MEDICAID ID" only when parseVob() would read it back as one: Medicaid Arkansas and ten digits.
    var medicaid = String(d.contractId) === RULE_IOP_CONTRACT && /^\d{10}$/.test(one(d.member));
    var out = [
      kind === 'insurance' ? 'INSURANCE UPDATED IN LIGHTNINGSTEP' : 'ADDED TO LIGHTNINGSTEP',
      'NAME: ' + one(d.name),
      'DOB: ' + day(d.dob),
      'INSURANCE PROVIDER: ' + one(d.insurance),
      (medicaid ? 'MEDICAID ID: ' : 'MEMBER ID: ') + one(d.member),
      'GROUP #: ' + (one(d.group) || 'N/A'),
      'EFFECTIVE DATE: ' + day(d.eff),
      'DATE VERIFIED: ' + (day(d.verified) || 'not verified')
    ];
    if (kind === 'insurance') {
      var old = d.old && one(d.old.name) ? d.old : null;
      out.push('OLD INSURANCE: ' + (old ? one(old.name) + (old.ended ? ', ended ' + day(old.ended) : ', kept as secondary') : 'none on the chart'));
    } else {
      out.push('PROGRAM: ' + one(d.program));
      out.push('ADMITTED: ' + day(d.adate) + (d.atime ? ' at ' + t12(d.atime) : ''));
    }
    return out.join('\n');
  }

  // ----- Insurance: did the change land? (no page needed, 0.2.0) -----
  // rows: what parsePayerRows() read from the chart's payer table AFTER the save.
  // want: { newId: the new payer's id ('' when it is not known), before: the payer ids that were on the chart
  //         before the save, oldId: the old primary payer's id ('' when there was none), ended: true when its
  //         last day was set, false when it was kept }.
  // The new payer must be Primary and active. The old one must be not active (ended), or active and Secondary
  // (kept). Returns { ok, newOk, oldOk, newRow, oldRow }. With no rows at all nothing is ok.
  function checkInsuranceChange(rows, want) {
    want = want || {};
    var res = { ok: false, newOk: false, oldOk: false, newRow: null, oldRow: null };
    if (!Array.isArray(rows)) return res;
    var before = (want.before || []).map(String), newId = String(want.newId || ''), oldId = String(want.oldId || '');
    res.newRow = rows.filter(function (r) { return r && (newId ? String(r.id) === newId : before.indexOf(String(r.id)) < 0); })[0] || null;
    res.oldRow = oldId ? rows.filter(function (r) { return r && String(r.id) === oldId; })[0] || null : null;
    res.newOk = !!res.newRow && res.newRow.primary === true && res.newRow.active === true;
    if (!oldId) res.oldOk = true;
    else if (!res.oldRow) res.oldOk = false;
    else if (want.ended) res.oldOk = res.oldRow.active === false;
    else res.oldOk = res.oldRow.active === true && /^secondary$/i.test(String(res.oldRow.priority || '').trim());
    res.ok = res.newOk && res.oldOk;
    return res;
  }

