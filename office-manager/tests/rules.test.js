// Checks the parts of Office Tools that need no page. Run: node --test office-manager/tests/
// Only made-up test data here. Never put a real patient's name, date of birth or member ID in this file.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const T = require('../../office-manager.user.js');

const VOB = [
  'NAME: Demo Testperson',
  'DOB: 01/15/1990',
  'PHONE: 8705550123',
  'ADDRESS: 100 Main St, Pine Bluff, AR 71601',
  'INSURANCE PROVIDER: Ambetter of Arkansas',
  'MEMBER ID: U9999-0003',
  'GROUP #: N/A',
  'EFFECTIVE DATE: 01/01/2026',
  'AUTHORIZATION REQUIRED: No',
  'DATE VERIFIED: 12/6/26',
  'INSURANCE REP: Kayla',
  'CALL REF #: 778899'
].join('\n');

test('parseVob reads the VOB lines', () => {
  const v = T.parseVob(VOB);
  assert.strictEqual(v.name, 'Demo Testperson');
  assert.strictEqual(v.dob, '01/15/1990');
  assert.strictEqual(v.memberId, 'U99990003');
  assert.strictEqual(v.group, '');
  assert.strictEqual(v.city, 'Pine Bluff');
  assert.strictEqual(v.state, 'AR');
  assert.strictEqual(v.zip, '71601');
  assert.strictEqual(v.verified, '12/6/26', 'a two-digit year still counts as a date');
  assert.strictEqual(v.rep, 'Kayla');
  assert.strictEqual(v.callRef, '778899');
});

test('pickContract maps Ambetter to contract 27', () => {
  const c = T.pickContract(T.parseVob(VOB), true);
  assert.strictEqual(c.id, '27');
});

test('samePerson: same name and date, and a different person', () => {
  const v = T.parseVob(VOB);
  assert.deepStrictEqual(T.samePerson(v, { name: 'Demo Testperson', dob: '1990-01-15' }), { name: true, dob: true });
  assert.strictEqual(T.samePerson(v, { name: 'Demo Someoneelse', dob: '1990-01-15' }).name, false);
  assert.strictEqual(T.samePerson(v, { name: 'Demo Testperson', dob: '1990-01-16' }).dob, false);
});

test('isOutpatient and programType', () => {
  assert.strictEqual(T.isOutpatient('OP'), true);
  assert.strictEqual(T.isOutpatient('OBOT/OP'), false);
  assert.strictEqual(T.programType('IOP. 1'), 'IOP');
  assert.strictEqual(T.programType('PHP.'), 'PHP');
});

test('parseConsents keeps only the start of an ROI title', () => {
  const c = T.parseConsents({ data: [{ title: 'Release of Information: Jane Example', status: 'Signed' }, { title: 'Financial Agreement', status: 'Not Signed' }] });
  assert.deepStrictEqual(c.list.map(x => [x.name, x.signed]), [['Release of Information', true], ['Financial Agreement', false]]);
});

test('evaluateChart: an unverified Primary and no emergency contact are missing', () => {
  const items = T.evaluateChart({
    ids: { clientId: '1', inquiryId: '2' },
    admission: { admitted: true, program: 'OP', since: '12/06/2026', payerName: 'Ambetter of Arkansas', openAdmission: true },
    payers: { count: 1, list: [{ name: 'Ambetter of Arkansas', primary: true, verified: false, hasMemberId: true }] },
    contacts: { list: [] },
    allergies: { unknown: true }, diagnosis: { unknown: true },
    consents: { list: [{ name: 'Telehealth Consent', signed: true, expired: false }] },
    appointments: { unknown: true }
  });
  const by = Object.fromEntries(items.map(i => [i.id, i.status]));
  assert.strictEqual(by.payer, 'missing');
  assert.strictEqual(by['emergency-contact'], 'missing');
  assert.strictEqual(by['consent-telehealth'], 'ok');
  assert.strictEqual(by['consent-roi'], 'missing');
  assert.strictEqual(by['program-rule'], 'ok');
});

test('the @version line and VERSION agree', () => {
  const fs = require('fs');
  const src = fs.readFileSync(require.resolve('../../office-manager.user.js'), 'utf8');
  assert.strictEqual((src.match(/@version\s+(\S+)/) || [])[1], T.VERSION);
});

// ---------- 0.4.0 Attendance (made-up people; shapes as LightningStep answered on 7 Dec 2026) ----------
const ENROLLED = [
  { enrollbutton: "<button type='button' class='btn btn-raised btn-primary btn-sm markattended' value='500001'><i class='fa fa-plus'> </i></button>", program: "<select name='service_id' id='service_id500001' class='form-control service_id'><option value='20' selected >IOP</option></select>", name: 'Testperson, Demo', census_id: 500001, programname: 'IOP', totalhours: '0.00' },
  { enrollbutton: "<button value='500002'></button>", program: "<select><option value='219' selected >PHP</option></select>", name: 'Sample, Alex', census_id: 500002, programname: 'PHP' },
  { enrollbutton: "<button value='500003'></button>", program: "<select><option value='83' selected >OBOT/OP - Gaba/Springs</option></select>", name: 'Nursing, Home', census_id: 500003, programname: 'OBOT/OP - Gaba/Springs' }
];
const ATTENDED = [
  { unenrollbutton: "<button disabled type='button' class='btn btn-raised btn-primary btn-sm unmarkattended' value='500004'><i class='fa fa-minus'> </i></button><label class='label label-danger'>Charged</label>", name: 'Billed, Bea', totalhours: '6.00', programname: 'PHP' },
  { unenrollbutton: "<button  type='button' class='btn btn-raised btn-primary btn-sm unmarkattended' value='500005'><i class='fa fa-minus'> </i></button>", name: 'Checked, Carl', totalhours: '0.00', programname: 'IOP' }
];
const SESSION_HTML = '<tr id="mainrow901"><td><input type="radio" name="attendancetype901" data-client_id="901" data-inquiry_id="1901" value="1"></td><script> var at = "1"; var cid = "901"; </script><td><a href="/client/index/901?section=notes"> </a></td><td><a href="/client/index/901?section=notes"> Checked, Carl </a></td><td><button type="button" disabled="disabled" id="btnpart901" data-note_id="7001" class="btn">P</button></td></tr>' +
  '<tr id="mainrow902"><td><input type="radio" name="attendancetype902" data-client_id="902" data-inquiry_id="1902" value="1"></td><script> var at = "0"; var cid = "902"; </script><td><a href="/client/index/902?section=notes"> Testperson, Demo </a></td><td><button type="button" id="btnpart902" data-note_id="0">P</button></td></tr>' +
  '<tr id="mainrow903"><script> var at = "2"; var cid = "903"; </script><td><a href="/client/index/903?section=notes"> Gone, Gary </a></td><td><button id="btnpart903" data-note_id="7003">P</button></td></tr>' +
  // after a mark the page holds the note id in a hidden input and the Participation button has none (seen 7 Dec 2026)
  '<tr id="mainrow904"><td><input type="radio" name="attendancetype904" data-client_id="904" data-inquiry_id="1904" value="1"></td><script> var at = "1"; var cid = "904"; </script><td><a href="/client/index/904?section=notes"> Marked, Mia </a></td><td><input type="hidden" id="note_id904" name="note_id" value="7004"><button type="button" id="btnpart904" class="btn">P</button><ul><li><a href="#" class="markparticipation" id="participation7004" data-note_id="7004" data-session_id="1" data-client_id="904">A</a></li></ul></td></tr>';

test('attNameKey matches the same person in every LightningStep name format', () => {
  assert.strictEqual(T.attNameKey('Testperson, Demo'), 'demo|testperson');
  assert.strictEqual(T.attNameKey('testperson|demo'), 'demo|testperson');
  assert.strictEqual(T.attNameKey('Demo Testperson'), 'demo|testperson');
  assert.strictEqual(T.attShort('Testperson, Demo'), 'Demo T.');
  assert.strictEqual(T.attProgram('IOP (Cross Hope by Restaura)'), 'IOP');
  assert.strictEqual(T.attProgram('PHP.'), 'PHP');
  assert.strictEqual(T.attProgram('OBOT/OP'), '');
});

test('parseEnrolledRows and parseAttendedRows read the census id, service and Charged label', () => {
  const e = T.parseEnrolledRows(ENROLLED);
  assert.deepStrictEqual(e.map(x => [x.censusId, x.program, x.serviceId]), [[500001, 'IOP', 20], [500002, 'PHP', 219], [500003, '', 83]]);
  const a = T.parseAttendedRows(ATTENDED);
  assert.deepStrictEqual(a.map(x => [x.censusId, x.program, x.charged]), [[500004, 'PHP', true], [500005, 'IOP', false]]);
});

test('pickSessions keeps the location\'s PHP and IOP sessions', () => {
  const s = T.pickSessions({ groupsessions: [
    { id: 1624, location_id: 21, datedoc: '2026-12-01', timestart: '10:30:00', timestop: '13:30:00', groupname: 'IOP (Cross Hope by Restaura)', providername: 'Connie Taute' },
    { id: 1625, location_id: 21, datedoc: '2026-12-01', timestart: '09:00:00', timestop: '15:00:00', groupname: 'PHP (Cross Hope By Restaura)', providername: 'Connie Taute' },
    { id: 9999, location_id: 20, groupname: 'IOP (Georgia)' }
  ] }, 21);
  assert.deepStrictEqual(s.IOP.map(x => x.id), [1624]);
  assert.deepStrictEqual(s.PHP.map(x => x.id), [1625]);
});

test('parseSessionRoster reads each person\'s mark, note and ids', () => {
  const r = T.parseSessionRoster(SESSION_HTML);
  assert.deepStrictEqual(r.map(x => [x.clientId, x.inquiryId, x.name, x.mark, x.noteId]), [[901, 1901, 'Checked, Carl', 1, 7001], [902, 1902, 'Testperson, Demo', 0, 0], [903, 0, 'Gone, Gary', 2, 7003], [904, 1904, 'Marked, Mia', 1, 7004]]);
});

test('joinAttendance joins the census and the group list by name, per program', () => {
  const rows = T.joinAttendance(T.parseEnrolledRows(ENROLLED), T.parseAttendedRows(ATTENDED), T.parseSessionRoster(SESSION_HTML), 'IOP');
  const by = Object.fromEntries(rows.map(r => [r.short, r]));
  assert.strictEqual(by['Demo T.'].attended, false);
  assert.strictEqual(by['Demo T.'].clientId, 902);
  assert.strictEqual(by['Demo T.'].serviceId, 20);
  assert.strictEqual(by['Carl C.'].attended, true);
  assert.strictEqual(by['Carl C.'].mark, 1);
  assert.strictEqual(by['Carl C.'].noteId, 7001);
  assert.strictEqual(by['Gary G.'].notOnCensus, true);
  assert.ok(!by['Alex S.'], 'PHP people are not in the IOP list');
  assert.ok(!by['Home N.'], 'Gaba/Springs is never in the list');
});

test('admissionStartedAfter: a past day is refused when a newer admission started after it', () => {
  const rows = [
    { id: 900, dateadmission: '2026-09-23', status: '<span>Transfer</span>' },
    { id: 990, dateadmission: '2026-11-23', status: 'Admitted' },
    { id: 991, dateadmission: '2026-12-05', status: 'Entered in Error' }
  ];
  assert.strictEqual(T.admissionStartedAfter(rows, '2026-10-05'), '2026-11-23');
  assert.strictEqual(T.admissionStartedAfter(rows, '2026-11-23'), '');
  assert.strictEqual(T.admissionStartedAfter(rows, '2026-12-01'), '', 'an admission entered in error does not count');
  assert.strictEqual(T.admissionStartedAfter([], '2026-12-01'), '');
});

// ---- 0.5.1: every VOB reply format seen in the VOB chat (1-10 Dec 2026). Made-up names and IDs only. ----
const pc = (lines) => T.pickContract(T.parseVob(lines.join('\n')), false);

test('0.5.1 short Medicaid reply with no insurance line picks Medicaid Arkansas from the 10-digit ID', () => {
  const c = pc(['Name : DEMO SHORTFORM', 'DOB : 01/02/1990', 'Medicaid ID # 9200000001', 'Effective Date : 07/01/2026']);
  assert.strictEqual(c.stop, undefined);
  assert.strictEqual(c.id, '43');
  assert.match(c.flags.join(' '), /picked from the member ID/);
  assert.strictEqual(T.programRule(c, {}, {}).program, 'IOP');
});

test('0.5.1 Steve\'s short Medicaid reply still works', () => {
  const c = pc(['Name: DEMO STEVEFORM', 'DOB: 03/04/1985', 'Medicaid ID: 9200000002', 'Effective date: 12/01/2026', 'Insurance: AR Medicaid']);
  assert.strictEqual(c.id, '43');
});

test('0.5.1 inactive note stops, even with Insurance: AR Medicaid', () => {
  const c = pc(['Note : Policy is showing as currently Inactive.', 'Name: DEMO INACTIVE', 'DOB: 06/25/1985', 'Medicaid ID: 2100000003', 'Insurance: AR Medicaid']);
  assert.match(c.stop, /inactive/);
});

test('0.5.1 ACTIVE: No stops; ACTIVE: Active and ACTIVE: YES do not', () => {
  const base = ['NAME: DEMO LONG', 'DOB: 01/01/1990', 'INSURANCE PROVIDER: Ambetter of Arkansas', 'MEMBER ID: U9000000001'];
  assert.match(pc(base.concat(['ACTIVE: No'])).stop, /inactive/);
  assert.strictEqual(pc(base.concat(['ACTIVE:  Active'])).id, '27');
  assert.strictEqual(pc(base.concat(['ACTIVE: YES'])).id, '27');
});

test('0.5.1 a termination date in the past stops; one in the future does not', () => {
  const base = ['NAME: DEMO TERM', 'DOB: 01/01/1990', 'INSURANCE PROVIDER: BCBS of AR', 'MEMBER ID: EXX60000000001'];
  assert.match(pc(base.concat(['TERMINATION DATE: 01/31/2020'])).stop, /ended/);
  assert.strictEqual(pc(base.concat(['TERMINATION DATE: 12/31/2099'])).id, '3');
});

test('0.5.1 long VOB with Primary Insurance and BCBS ARHOME plan goes to BCBS, PHP', () => {
  const c = pc(['Primary Insurance :  BCBS of AR (Commercial)', 'NAME :  DEMO ARHOME', 'DOB : 03/26/1967', 'INSURANCE PROVIDER :   BCBS of AR', 'MEMBER ID:  EXX60000000002', 'PLAN NAME:  BC SILVER PLAN AH ARHOME', 'ACTIVE:  ACTIVE', 'TERMINATION DATE:  12/31/2099']);
  assert.strictEqual(c.id, '3');
  assert.strictEqual(T.programRule(c, {}, {}).program, 'PHP');
});

test('0.5.1 Ambetter goes to PHP', () => {
  const c = pc(['Primary Insurance : Ambetter  (Commercial)', 'NAME : DEMO AMB', 'DOB : 06/22/1978', 'INSURANCE PROVIDER :  Ambetter', 'MEMBER ID:  U9300000001']);
  assert.strictEqual(c.id, '27');
  assert.strictEqual(T.programRule(c, {}, {}).program, 'PHP');
});

test('0.5.1 plan named BCBS with an Ambetter-shaped ID stops', () => {
  const c = pc(['NAME: DEMO MISMATCH', 'DOB: 10/1/1993', 'INSURANCE: BCBS', 'MEMBER ID: UZ100000001']);
  assert.match(c.stop, /looks like an Ambetter or Arkansas Total Care ID/);
});

test('0.5.1 plan named Medicaid with a BCBS-shaped ID stops', () => {
  const c = pc(['NAME: DEMO MISMATCH', 'DOB: 10/1/1993', 'INSURANCE: AR Medicaid', 'MEMBER ID: XCM92000000001']);
  assert.match(c.stop, /BCBS Arkansas ID/);
});

test('0.5.1 no insurance line with a U-type ID stops and asks Ambetter or Total Care', () => {
  const c = pc(['NAME: DEMO UTYPE', 'DOB: 01/01/1990', 'MEMBER ID: U5600000001']);
  assert.match(c.stop, /Ambetter and Arkansas Total Care/);
});

test('0.5.1 no insurance line: BCBS-shaped ID picks BCBS, 11 digits picks CareSource', () => {
  assert.strictEqual(pc(['NAME: DEMO B', 'DOB: 01/01/1990', 'MEMBER ID: SXA86000000001']).id, '3');
  assert.strictEqual(pc(['NAME: DEMO C', 'DOB: 01/01/1990', 'MEMBER ID: 11300000000']).id, '70');
});

test('0.5.1 Medicare replies stop with a Medicare reason', () => {
  assert.match(pc(['Member has a Medicare Advantage DSNP plan as primary.', 'NAME: DEMO MA', 'DOB: 01/01/1950']).stop, /Medicare/);
  assert.match(pc(['NAME: DEMO HUM', 'DOB: 01/01/1950', 'INSURANCE: Humana Medicare']).stop, /isn't in the contract table/);
  assert.match(pc(['NAME: DEMO WC', 'DOB: 01/01/1950', 'Primary Insurance: Wellcare Assist HMO']).stop, /isn't in the contract table/);
});

test('0.5.1 idKind shapes', () => {
  assert.strictEqual(T.idKind('9200000001'), 'medicaid');
  assert.strictEqual(T.idKind('11300000000'), 'caresource');
  assert.strictEqual(T.idKind('EXX60000000001'), 'bcbs');
  assert.strictEqual(T.idKind('SIMM6100000000'), 'bcbs');
  assert.strictEqual(T.idKind('U9999-0003'), 'centene');
  assert.strictEqual(T.idKind('UZ172000001'), 'centene');
  assert.strictEqual(T.idKind('1EG4-TE5-MK73'), 'medicare');
  assert.strictEqual(T.idKind('R58000000'), '');
});

// ---------- Morning check (0.6.0), made-up rows only ----------
test('morning check: absence line, reasons, last weekday', () => {
  assert.deepStrictEqual(T.mcAbsence('Client was absent from group today (excused). Reason: Hospital.'), { mark: 2, reason: 'Hospital' });
  assert.deepStrictEqual(T.mcAbsence('<p>Client was absent from group today (unexcused).</p>'), { mark: 3, reason: '' });
  assert.deepStrictEqual(T.mcAbsence('Client was absent from group today (unexcused). Reason: No call, no show.'), { mark: 3, reason: 'No call, no show' });
  assert.strictEqual(T.mcAbsence('Client called out sick.'), null);
  assert.strictEqual(T.mcAbsenceText(2, 'Hospital.'), 'Client was absent from group today (excused). Reason: Hospital.');
  assert.strictEqual(T.mcAbsenceText(3, '  '), 'Client was absent from group today (unexcused).');
  assert.strictEqual(T.mcPrevWeekday('2026-12-21'), '2026-12-18'); // Monday -> Friday
  assert.strictEqual(T.mcPrevWeekday('2026-12-17'), '2026-12-16');
  assert.strictEqual(T.mcPrevWeekday('2026-12-20'), '2026-12-18'); // Sunday -> Friday
  assert.strictEqual(T.mcAwayBefore('a|b', [{ onCensus: { 'a|b': 1 }, attended: {} }, { onCensus: { 'a|b': 1 }, attended: {} }]), 2);
  assert.strictEqual(T.mcAwayBefore('a|b', [{ onCensus: { 'a|b': 1 }, attended: { 'a|b': 1 } }, { onCensus: { 'a|b': 1 }, attended: {} }]), 0);
});
test('morning check: what each person needs', () => {
  const D = '2026-12-16', row = o => Object.assign({ mark: 0, noteId: 0, attended: false, charged: false }, o);
  const st = (r, n, dc, away) => T.mcStatus(row(r), n, dc || null, away || 0, D);
  assert.deepStrictEqual([st({ mark: 1, noteId: 5 }, { signed: true, empty: false, text: 'x' }).level], ['ok']);
  assert.deepStrictEqual([st({ mark: 1, noteId: 5 }, { signed: false, empty: true, text: '' }).who], ['Christy']);
  assert.deepStrictEqual([st({ mark: 1, noteId: 5 }, { signed: false, empty: false, text: 'group' }).who], ['Connie']);
  const a1 = st({ mark: 2, noteId: 6 }, { signed: false, empty: false, text: 'Client was absent from group today (excused).' });
  assert.deepStrictEqual([a1.level, a1.canReason, a1.reason], ['you', true, '']);
  const a2 = st({ mark: 2, noteId: 6 }, { signed: false, empty: false, text: 'Client was absent from group today (excused). Reason: Work.' });
  assert.deepStrictEqual([a2.level, a2.who, a2.reason, a2.canReason], ['others', 'Connie', 'Work', true]);
  const a3 = st({ mark: 3, noteId: 6 }, { signed: true, empty: false, text: 'Client was absent from group today (unexcused).' });
  assert.deepStrictEqual([a3.level, a3.who, a3.canReason], ['others', 'Connie', false]);
  const a4 = st({ mark: 2, noteId: 6 }, { signed: true, empty: false, text: 'Client was absent from group today (excused). Reason: Hospital.' });
  assert.deepStrictEqual([a4.level, a4.reason], ['ok', 'Hospital']);
  const own = st({ mark: 2, noteId: 6 }, { signed: false, empty: false, text: 'Client called to say he is sick.' });
  assert.deepStrictEqual([own.level, own.canReason], ['others', false]);
  // an unexcused reason on an excused mark doesn't count
  assert.strictEqual(st({ mark: 2, noteId: 6 }, { signed: false, empty: false, text: 'Client was absent from group today (unexcused). Reason: Left early.' }).reason, '');
  const n1 = st({ mark: 0 }, null);
  assert.deepStrictEqual([n1.level, n1.canMark], ['you', true]);
  assert.strictEqual(st({ mark: 0, attended: true }, null).who, 'Christy');
  assert.strictEqual(st({ mark: 0, charged: true }, null).who, 'Mendy');
  assert.strictEqual(st({ mark: 0 }, null, { date: D, type: 'Successful' }).level, 'ok'); // discharged that day
  const later = st({ mark: 0 }, null, { date: '2026-12-17', type: 'Against Staff Advice' });
  assert.deepStrictEqual([later.level, later.canMark, /Discharged 12\/17\/2026/.test(later.text)], ['you', true, true]);
  assert.ok(/3 program days in a row/.test(st({ mark: 0 }, null, null, 2).text));
  assert.strictEqual(st({ notOnCensus: true, mark: 1 }, null).who, 'Mendy');
  assert.ok(T.MC_REASONS[2].includes('Hospital') && T.MC_REASONS[3].includes('No call, no show'));
});
test('morning check: the discharges list is a read in practice mode', () => {
  assert.strictEqual(T.isWrite('POST', '/dbadmission/findDischarges'), false);
  assert.strictEqual(T.isWrite('POST', '/groupsession/markattendii'), true);
  assert.strictEqual(T.isWrite('GET', '/groupnote/5/edit'), false);
});

test('Morning check 0.6.2 (review): who fixes what, unread notes, closed days, typed reasons', () => {
  const day = '2026-12-16', abs = (k, r) => 'Client was absent from group today (' + k + ').' + (r ? ' Reason: ' + r + '.' : '');
  const S = (row, note) => T.mcStatus(Object.assign({ key: 'k', mark: 0 }, row), note, null, 0, day);
  // here, but the note still says absent
  let s = S({ mark: 1 }, { signed: false, empty: false, text: abs('excused', 'Hospital') }); assert.strictEqual(s.who, 'Christy'); assert.strictEqual(s.level, 'others');
  s = S({ mark: 1 }, { signed: true, empty: false, text: abs('excused') }); assert.strictEqual(s.who, 'Mendy');
  // a note that couldn't be read is not "no note"
  s = S({ mark: 2, noteId: 5 }, { error: 'LightningStep didn\'t show note 5.' }); assert.strictEqual(s.level, 'you'); assert.ok(/Couldn't read/.test(s.text)); assert.strictEqual(s.canReason, false);
  // absent, but the note still holds the group note: Christy's step 2 rewrites it
  s = S({ mark: 2 }, { signed: false, empty: false, text: 'The group practiced two coping skills.\n\nIndividual participation and response: Shared one.' }); assert.strictEqual(s.who, 'Christy'); assert.strictEqual(s.canReason, false);
  // the note says the other kind of absence: no pick here
  s = S({ mark: 3 }, { signed: false, empty: false, text: abs('excused', 'Hospital') }); assert.strictEqual(s.who, 'Christy'); assert.strictEqual(s.canReason, false);
  s = S({ mark: 3 }, { signed: false, empty: false, text: abs('unexcused') }); assert.strictEqual(s.canReason, true); assert.strictEqual(s.level, 'you');
  // closed days
  assert.strictEqual(T.mcHoliday('2026-11-26'), 'Thanksgiving'); assert.strictEqual(T.mcHoliday('2026-07-03'), 'Independence Day'); assert.strictEqual(T.mcHoliday('2026-12-16'), '');
  assert.strictEqual(T.mcPrevWeekday('2026-11-30'), '2026-11-27'); // Monday after Thanksgiving: the Friday after is open
  assert.strictEqual(T.mcHoliday('2026-11-27'), ''); assert.strictEqual(T.mcHoliday('2027-01-01'), 'New Year\'s Day');
  assert.strictEqual(T.mcPrevWeekday('2026-12-28'), '2026-12-23'); // Christmas Eve and Christmas skipped
  assert.strictEqual(T.mcHoliday('2027-12-23'), 'Christmas Eve'); assert.strictEqual(T.mcHoliday('2027-12-24'), 'Christmas'); // Christmas on a Saturday
  assert.strictEqual(T.mcPrevWeekday('2027-12-27'), '2027-12-22');
  // < > never reach the note (LightningStep's page drops them)
  assert.strictEqual(T.mcCleanReason('<3 hrs late>.'), '3 hrs late');
});

test('Morning check 0.6.3: three more excused reasons, same order as C.A. Tools and the CEO dashboard', () => {
  assert.deepStrictEqual(T.MC_REASONS[2], ['Sick or medical', 'Hospital', 'Court or legal', 'Family emergency', 'Transportation', 'Work', 'Psychiatric or detox stay', 'Jail or lockup', 'Out of town (family visit)']);
  assert.deepStrictEqual(T.MC_REASONS[3], ['No call, no show', 'Left early', 'Refused group']);
  const day = '2026-12-16', S = (row, note) => T.mcStatus(Object.assign({ key: 'k', mark: 0 }, row), note, null, 0, day);
  // a reason with brackets in it comes back whole from the note, and is written the same way
  const txt = T.mcAbsenceText(2, 'Out of town (family visit)');
  assert.strictEqual(txt, 'Client was absent from group today (excused). Reason: Out of town (family visit).');
  assert.strictEqual(S({ mark: 2, noteId: 7 }, { signed: false, empty: false, text: txt }).reason, 'Out of town (family visit)');
  assert.strictEqual(S({ mark: 2, noteId: 7 }, { signed: false, empty: false, text: T.mcAbsenceText(2, 'Jail or lockup') }).reason, 'Jail or lockup');
});

// ---------- End of day report (0.7.0) ----------
test('drBucket puts LightningStep payor names in the template rows', () => {
  assert.strictEqual(T.drBucket('Ambetter of Arkansas', 'PHP'), 'Ambetter');
  assert.strictEqual(T.drBucket('Ambetter Health of Alabama', 'PHP'), 'Ambetter');
  assert.strictEqual(T.drBucket('Arkansas Total Care', 'PHP'), 'AR Total Care');
  assert.strictEqual(T.drBucket('Medicaid Arkansas', 'IOP'), 'Arkansas Medicaid');
  assert.strictEqual(T.drBucket('Medicaid Arkansas', 'PHP'), 'Other / self-pay', 'the PHP list has no Medicaid row');
  assert.strictEqual(T.drBucket('Anthem Blue Cross Blue Shield', 'PHP'), 'BCBS');
  assert.strictEqual(T.drBucket('BCBS Arkansas', 'IOP'), 'BCBS');
  assert.strictEqual(T.drBucket('Caresource Arkansas', 'PHP'), 'CareSource');
  assert.strictEqual(T.drBucket('UnitedHealthcare Community Plan', 'PHP'), 'UnitedHealthcare');
  assert.strictEqual(T.drBucket('', 'PHP'), 'Other / self-pay');
  assert.strictEqual(T.drBucket('Some New Plan', 'IOP'), 'Other / self-pay');
});

test('names, staff and services for the report', () => {
  assert.strictEqual(T.drFirstLast('Testperson, Demo'), 'Demo Testperson');
  assert.strictEqual(T.drFirstLast('Demo Testperson'), 'Demo Testperson');
  assert.strictEqual(T.drStaffFirst('Sullivan, Edison'), 'Edison');
  assert.strictEqual(T.drStaffFirst('Blair, Trisha'), 'Trish');
  assert.strictEqual(T.drService('Individual Note', 'Sullivan, Edison'), 'Individual therapy');
  assert.strictEqual(T.drService('Custom Physician Note', 'Blair, Trisha'), 'Prescriber visit');
  assert.strictEqual(T.drService('Biopsychosocial Assessment AR', 'Taute, Connie'), 'Biopsychosocial assessment');
  assert.ok(T.drSkipDoc('PHP (Cross Hope By Restaura)', 'groupnotes'));
  assert.ok(T.drSkipDoc('GABA Individual Note', 'formdata'));
  assert.ok(!T.drSkipDoc('Individual Note', 'prognotes'));
  assert.ok(T.drIsTest('Demo Wizardtest') && !T.drIsTest('Jane Sample'));
});

test('Assessed?, absence reasons and discharge types', () => {
  assert.strictEqual(T.drAssessed(true, true), 'Both');
  assert.strictEqual(T.drAssessed(true, false), 'Biopsych');
  assert.strictEqual(T.drAssessed(false, true), 'Trish');
  assert.strictEqual(T.drAssessed(false, false), 'No');
  assert.strictEqual(T.drAbsReason(2, 'Client was absent from group today (excused). Reason: Hospital.'), 'Hospital');
  assert.strictEqual(T.drAbsReason(3, 'Client was absent from group today (unexcused).'), 'Not given (unexcused)');
  assert.strictEqual(T.drAbsReason(2, 'Client was absent from group today (unexcused). Reason: No call, no show.'), 'Not given (excused)', 'a line that disagrees with the mark gives no reason');
  assert.strictEqual(T.drAbsReason(0, ''), 'Not marked in LightningStep yet');
  assert.strictEqual(T.drDcReason('Discharge Against Staff Advice'), 'Against Staff Advice');
  assert.strictEqual(T.drDcReason('Transfer to Different Level of Care'), 'Transfer to Different Level of Care');
});

test('file name, subject, date number and the email address lines', () => {
  assert.strictEqual(T.drSerial('2026-12-23'), 46379, 'the template\'s 12/23/2026');
  assert.strictEqual(T.drFileName('2026-12-28'), 'Crosshope_Daily_Census_Template 12 28 26.xlsx');
  assert.strictEqual(T.drSubject('2026-12-28'), 'Daily Report 12/28/26');
  const u = T.drComposeUrl('Daily Report 12/28/26', 'Hi\n\nThanks');
  // 0.7.1: Outlook on the web ignores cc= on its compose link, so the whole email goes in as one mailto link.
  const pre = 'https://outlook.office.com/mail/deeplink/compose?mailtouri=';
  assert.ok(u.startsWith(pre), u);
  assert.ok(!/[?&]cc=/.test(u), 'no bare cc= (Outlook drops it)');
  const m = decodeURIComponent(u.slice(pre.length));
  assert.strictEqual(m, T.drMailto('Daily Report 12/28/26', 'Hi\n\nThanks'));
  assert.ok(m.startsWith('mailto:astoll@restaurabh.com?cc=mkrel%40restaurabh.com,esther%40wellstonegp.com,mteitlebaum%40restaurabh.com&'));
  assert.ok(m.includes('body=Hi%0A%0AThanks'));
  assert.ok(T.drMailto('S', 'B').startsWith('mailto:astoll@restaurabh.com?cc='));
});

function rep(n) {
  return { day: '2026-12-23', payors: { PHP: { Ambetter: 2, BCBS: 1 }, IOP: { 'Arkansas Medicaid': 3 } }, totals: { PHP: 3, IOP: 3 }, inGroup: { PHP: 2, IOP: 2 },
    attendance: Array.from({ length: n }, (_, i) => ['Mock' + i + ' Person', i % 2 ? 'IOP' : 'PHP']).concat([['Demo Testperson/Edison', 'Individual therapy']]),
    admissions: [['Demo Newperson', 'Both']], absences: Array.from({ length: Math.max(1, n - 40) }, (_, i) => ['Away' + i + ' Person', 'Hospital']),
    discharges: [], changes: [['Demo Mover', 'PHP to IOP']] };
}
test('the layout is the template\'s when it fits, and grows when it doesn\'t', () => {
  const a = T.drLayout(rep(4));
  assert.deepStrictEqual(a.secs.map(s => [s.head, s.first, s.last]), [[22, 24, 32], [34, 36, 44], [46, 48, 56], [58, 60, 68]]);
  assert.strictEqual(a.end, 69);
  const b = T.drLayout(rep(55));
  assert.deepStrictEqual(b.secs[1].last - b.secs[1].first + 1, 15, '15 absences make that section 15 rows');
  assert.ok(b.end >= 24 + 56, 'the attendance list fits');
  const x = T.drSheet1(rep(55));
  assert.ok(x.includes('COUNTIF(C24:C' + (b.end - 1) + ',&quot;PHP&quot;)'), 'the attendance count covers every row');
  assert.ok(x.includes('<xm:sqref>F' + b.secs[1].first + ':F' + b.secs[1].last + '</xm:sqref>'), 'the reason dropdown covers the grown section');
});

test('the workbook is a zip Excel can open: every file listed, sizes and checksums right', () => {
  const z = T.drWorkbook(rep(4));
  const dv = new DataView(z.buffer, z.byteOffset, z.byteLength);
  const eocd = z.length - 22;
  assert.strictEqual(dv.getUint32(eocd, true), 0x06054b50);
  const n = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
  const names = [];
  for (let i = 0; i < n; i++) {
    assert.strictEqual(dv.getUint32(p, true), 0x02014b50);
    const crc = dv.getUint32(p + 16, true), size = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), off = dv.getUint32(p + 42, true);
    const name = Buffer.from(z.subarray(p + 46, p + 46 + nl)).toString(); names.push(name);
    const lnl = dv.getUint16(off + 26, true), data = z.subarray(off + 30 + lnl, off + 30 + lnl + size);
    assert.strictEqual(T.drCrc(data), crc, name + ' checksum');
    if (name === 'xl/worksheets/sheet1.xml') { const s = Buffer.from(data).toString(); assert.ok(s.includes('>Demo Testperson/Edison<') && s.includes('<v>46379</v>')); }
    p += 46 + nl;
  }
  assert.deepStrictEqual(names.sort(), ['[Content_Types].xml', '_rels/.rels', 'docProps/app.xml', 'docProps/core.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/theme/theme1.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']);
});

test('review fixes: visits leave out paperwork and stray drafts; named plans before Medicaid; the email splits Not marked', () => {
  assert.ok(T.drIsVisit('Individual Note', false), 'an unsigned therapy note written that day is a visit');
  assert.ok(T.drIsVisit('Custom Physician Note', true));
  assert.ok(!T.drIsVisit('Master Treatment Plan', true));
  assert.ok(!T.drIsVisit('Pre Admission Screening', true));
  assert.ok(!T.drIsVisit('Discharge Summary', true));
  assert.ok(!T.drIsVisit('Some Form', false), 'an unsigned draft of anything else is not');
  assert.ok(!T.drIsVisit('Biopsychosocial Assessment AR', false), 'an unsigned biopsych is an intake draft, not a visit');
  assert.ok(T.drIsVisit('Biopsychosocial Assessment AR', true));
  assert.ok(T.drPayorChanged('Ambetter of Arkansas', 'BCBS Arkansas', 'PHP'));
  assert.ok(!T.drPayorChanged('BCBS Arkansas', 'Anthem Blue Cross Blue Shield', 'PHP'), 'the same row is no change');
  assert.ok(T.drPayorChanged('Self Pay', 'Medicare Part B', 'PHP'), 'two different payors in Other / self-pay is a change');
  assert.ok(!T.drPayorChanged('Self-Pay', 'self pay', 'PHP'));
  assert.strictEqual(T.drBucket('UnitedHealthcare Community Plan Medicaid', 'IOP'), 'UnitedHealthcare');
  assert.strictEqual(T.drBucket('CareSource Arkansas Medicaid PASSE', 'IOP'), 'CareSource');
  const b = T.drMailBody({ totals: { PHP: 1, IOP: 1 }, inGroup: { PHP: 1, IOP: 0 }, admissions: [], discharges: [], absences: [['A', 'x'], ['B', 'y'], ['C', 'Not marked in LightningStep yet']], notMarked: 1, changes: [] }, 'Monday 12/28/26');
  assert.ok(b.includes('Absences: 2 (and 1 not marked in LightningStep yet).'));
});

// ---------- 0.9.0 address guard (made-up pages, shaped like LightningStep's on 30 Dec 2026) ----------
const PAYER_PAGE = (addr) => '<input id="memberidnumber" value="X1"><input type="hidden" id="isverified" value="1">' +
  '<select id="planpriority"><option value="1" selected>Primary</option></select>' +
  '<input type="text" id="insaddress" name="insaddress" value="' + (addr ? '100 Main St' : '') + '"><input type="text" id="inscity" value="' + (addr ? 'Pine Bluff' : '') + '">' +
  '<select id="insusstate"><option value=""></option><option value="AR"' + (addr ? ' selected' : '') + '>AR</option></select><input type="text" id="inszip" value="' + (addr ? '71601' : '') + '">';
const DEMO_PAGE = (addr, active) => '<input type="text" id="address" name="address" value="' + (addr ? '100 Main St' : '') + '"><input id="city" value="' + (addr ? 'Pine Bluff' : '') + '">' +
  '<select id="usstate"><option value=""></option><option value="AR"' + (addr ? ' selected' : '') + '>AR</option></select><input id="zip" value="' + (addr ? '71601' : '') + '">' +
  '<input type="checkbox" id="isactive" value="1"' + (active ? ' checked' : '') + '>';

test('parsePayerView: subscriber address filled or blank', () => {
  assert.strictEqual(T.parsePayerView(PAYER_PAGE(true)).subscriberAddress, true);
  assert.strictEqual(T.parsePayerView(PAYER_PAGE(false)).subscriberAddress, false);
  assert.strictEqual(T.parsePayerView('<input id="memberidnumber" value="">').subscriberAddress, null);
});

test('parseDemographicAddress: active record, filled or what is blank', () => {
  assert.deepStrictEqual(T.parseDemographicAddress(DEMO_PAGE(true, true)), { active: true, filled: true, missing: [] });
  assert.deepStrictEqual(T.parseDemographicAddress(DEMO_PAGE(false, true)), { active: true, filled: false, missing: ['street', 'city', 'state', 'ZIP'] });
  assert.strictEqual(T.parseDemographicAddress(DEMO_PAGE(true, false)).active, false);
  assert.strictEqual(T.parseDemographicAddress('<p>sign in</p>').unknown, true);
});

test('evaluateChart: blank chart and subscriber address are missing; left out means not checked', () => {
  const base = {
    ids: { clientId: '1', inquiryId: '2' },
    admission: { admitted: true, program: 'IOP', payerName: 'Medicaid Arkansas', openAdmission: true },
    contacts: { list: [] }, allergies: { unknown: true }, diagnosis: { unknown: true }, consents: { list: [] }, appointments: { unknown: true }
  };
  const blank = T.evaluateChart(Object.assign({}, base, { address: { filled: false, missing: ['street', 'city', 'state', 'ZIP'] },
    payers: { count: 1, list: [{ name: 'Medicaid Arkansas', primary: true, verified: true, hasMemberId: true, subscriberAddress: false }] } }));
  const by = Object.fromEntries(blank.map(i => [i.id, i]));
  assert.strictEqual(by.address.status, 'missing');
  assert.match(by.address.detail, /Unity Living/);
  assert.strictEqual(by.address.fixUrl, '/inquiry/show/2?section=demographics');
  assert.strictEqual(by['subscriber-address'].status, 'missing');
  const ok = T.evaluateChart(Object.assign({}, base, { address: { filled: true, missing: [] },
    payers: { count: 1, list: [{ name: 'Medicaid Arkansas', primary: true, verified: true, hasMemberId: true, subscriberAddress: true }] } }));
  const by2 = Object.fromEntries(ok.map(i => [i.id, i.status]));
  assert.strictEqual(by2.address, 'ok'); assert.strictEqual(by2['subscriber-address'], 'ok');
  const old = T.evaluateChart(Object.assign({}, base, { payers: { count: 1, list: [{ name: 'Medicaid Arkansas', primary: true, verified: true, hasMemberId: true }] } }));
  assert.ok(!old.some(i => i.id === 'address' || i.id === 'subscriber-address'));
});

test('0.9.0 review fixes: hidden Active box and a state option with no value', () => {
  const page = '<input id="address" value="1 A St"><input id="city" value="X"><select id="usstate"><option></option><option selected>AR</option></select><input id="zip" value="71601"><input type="hidden" id="isactive" value="1">';
  assert.deepStrictEqual(T.parseDemographicAddress(page), { active: true, filled: true, missing: [] });
});
