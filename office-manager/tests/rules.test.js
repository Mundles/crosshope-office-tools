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
