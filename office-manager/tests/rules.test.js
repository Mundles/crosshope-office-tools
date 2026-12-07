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
