// Lucet delegate form (0.10.0): fills the real blank Lucet form (office-manager/assets/) with made-up data.
// Needs pdf-lib (npm i pdf-lib@1.17.1) for the fill tests; they skip without it. Run: node --test office-manager/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('../../office-manager.user.js');
let PDFLib = null;
try { PDFLib = require('pdf-lib'); } catch (e) {}
const blank = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'assets', 'lucet-authorized-delegate-form-v022023.pdf')));
// A 40 x 12 dark PNG standing in for a signature.
const SIG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAMCAYAAAAK/x/DAAAAFklEQVR42mNgGAWjYBSMglEwCkbBKAAACKQAAd4CaX4AAAAASUVORK5CYII=', 'base64'));
const D = () => ({ memberName: 'Demo Testperson', memberDob: '1990-01-15', address: '100 Main St', cityStateZip: 'Pine Bluff, AR 71601', memberId: 'XYZ123456789',
  org: { name: 'Absolute Authorizations LLC', address: '', cityStateZip: 'Orangeburg, NY', phone: '929-605-5801' }, share: 'including', signer: 'member', sig: { kind: 'typed', typedName: 'Demo Testperson', png: SIG } });

test('the blank form in the repo is Lucet v. 022023', async () => {
  assert.strictEqual(await T.ldSha256(blank), T.LD_BLANK_SHA256);
});
test('ldDate takes ISO and US dates', () => {
  assert.strictEqual(T.ldDate('1990-01-15'), '01/15/1990');
  assert.strictEqual(T.ldDate('1/5/90'), '01/05/1990');
  assert.strictEqual(T.ldDate('1/5/24'), '01/05/2024');
  assert.strictEqual(T.ldDate('nope'), '');
  assert.strictEqual(T.ldDate('13/45/2020'), '');
  assert.strictEqual(T.ldDate('2020-02-30').length, 10);
  assert.strictEqual(T.ldDate('1/5/29'), '01/05/1929');
});
test('ldMissing: staff stage and sign stage', () => {
  assert.deepStrictEqual(T.ldMissing(D(), 'staff'), []);
  assert.deepStrictEqual(T.ldMissing(D(), 'sign'), []);
  const a = D(); a.memberId = ' '; a.memberDob = ''; assert.deepStrictEqual(T.ldMissing(a, 'staff'), ['the date of birth', 'the member ID']);
  const b = D(); b.share = ''; b.sig = { kind: 'drawn', png: null }; assert.deepStrictEqual(T.ldMissing(b, 'sign'), ['what to share (Part 3)', 'a signature']);
  const t = D(); t.sig = { kind: 'typed', typedName: '', png: null }; assert.deepStrictEqual(T.ldMissing(t, 'sign'), ['your typed name']);
  const c = D(); c.share = 'specific'; c.specificText = ''; assert.ok(T.ldMissing(c, 'sign').includes('what to share, written in'));
  const r = D(); r.signer = 'rep'; assert.ok(T.ldMissing(r, 'sign').includes('the representative\'s name and relationship'));
});
test('ldFieldValues: one Part 3 box, the date on the right signer line', () => {
  let v = T.ldFieldValues(D(), '01/01/2027');
  assert.strictEqual(v.check, T.LD_F.shareIncluding);
  assert.strictEqual(v.text[T.LD_F.memberDate], '01/01/2027');
  assert.strictEqual(v.text[T.LD_F.repDate], undefined);
  assert.strictEqual(v.text[T.LD_F.memberDob], '01/15/1990');
  const r = D(); r.signer = 'rep'; r.repName = 'Pat Demo'; r.repRelation = 'Parent'; r.share = 'excluding';
  v = T.ldFieldValues(r, '01/01/2027');
  assert.strictEqual(v.check, T.LD_F.shareExcluding);
  assert.strictEqual(v.text[T.LD_F.repDate], '01/01/2027');
  assert.strictEqual(v.text[T.LD_F.memberDate], undefined);
});
test('ldCardName turns Last, First into First Last', () => {
  assert.strictEqual(T.ldCardName('Testperson, Demo'), 'Demo Testperson');
  assert.strictEqual(T.ldCardName('Demo Testperson'), 'Demo Testperson');
  assert.strictEqual(T.ldCardName(' Smith Jr,  Mary Ann '), 'Mary Ann Smith Jr');
});
test('ldBlueKind: Arkansas Blue is Lucet, other Blues are not, others are neither', () => {
  ['BCBS Arkansas', 'Health Advantage', 'Arkansas Blue Cross and Blue Shield', 'ARHOME BCBS', 'BlueAdvantage Administrators'].forEach(n => assert.strictEqual(T.ldBlueKind(n), 'arkansas', n));
  ['BCBS Michigan', 'Blue Cross Blue Shield of Texas', 'Anthem'].forEach(n => assert.strictEqual(T.ldBlueKind(n), 'other', n));
  ['Ambetter of Arkansas', 'ARHOME Ambetter', 'Medicaid Arkansas'].forEach(n => assert.strictEqual(T.ldBlueKind(n), '', n));
});
test('ldPlain keeps the PDF font happy', () => {
  assert.strictEqual(T.ldPlain('Jos\u00e9 O\u2019Neil \u2013 \u4e2d'), "Jose O'Neil - ?");
});
test('ldFileName uses first name and last initial', () => {
  assert.strictEqual(T.ldFileName('Demo Testperson', '01/01/2027'), 'Lucet Authorized Delegate Form - Demo T - 01-01-2027.pdf');
  assert.strictEqual(T.ldFileName('Mary Ann O\'Neil', '12/31/2026'), 'Lucet Authorized Delegate Form - Mary O - 12-31-2026.pdf');
  assert.strictEqual(T.ldFileName('John Smith Jr.', '12/31/2026'), 'Lucet Authorized Delegate Form - John S - 12-31-2026.pdf');
  assert.strictEqual(T.ldFileName('Jos\u00e9 Diaz', '12/31/2026'), 'Lucet Authorized Delegate Form - Jose D - 12-31-2026.pdf');
});
test('ldFill fills, signs and locks Lucet\'s form', { skip: !PDFLib && 'pdf-lib not installed' }, async () => {
  const out = await T.ldFill(PDFLib, blank, D(), '01/01/2027', 'Signed on screen (test).');
  const doc = await PDFLib.PDFDocument.load(out);
  assert.strictEqual(doc.getPageCount(), 3);
  assert.strictEqual(doc.getForm().getFields().length, 0, 'flattened: no fields left to change');
  assert.ok(out.length > blank.length, 'the filled copy is bigger than the blank');
});
test('ldFill: field names all exist in the blank form', { skip: !PDFLib && 'pdf-lib not installed' }, async () => {
  const doc = await PDFLib.PDFDocument.load(blank), names = doc.getForm().getFields().map(f => f.getName());
  Object.values(T.LD_F).forEach(n => assert.ok(names.includes(n), 'missing field ' + n));
});
