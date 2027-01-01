  // ---------- Lucet Authorized Delegate Form: the rules (0.10.0, 1 Jan 2027) ----------
  // Mendy, 1 Jan 2027: build Lucet's delegate form into Tamara's buttons so a patient in front of her can sign it
  // fast, by typing or drawing a signature. Lucet's form (v. 022023) is a fillable PDF; the blank copy is kept in
  // this repo (office-manager/assets/) and checked against LD_BLANK_SHA256 before it is used, so the file that
  // gets filled is always Lucet's own, unchanged. Field names were read from the PDF with pdf-lib on 1 Jan 2027.
  // Nothing here needs a page: the node tests fill a real copy of the form with made-up data.
  var LD_VERSION = '022023';
  var LD_BLANK_PATH = 'office-manager/assets/lucet-authorized-delegate-form-v022023.pdf';
  var LD_BLANK_SHA256 = 'cdc2bdfd990f84238c70d5c1ea069815ee22da68b3f8ab534d6468edb75e58d4';
  // pdf-lib 1.17.1 from jsDelivr, pinned by its sha384 (checked 1 Jan 2027 against the npm package).
  var LD_PDFLIB_URL = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
  var LD_PDFLIB_SRI = 'sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI';
  // Part 2, the organization: Absolute Authorizations, who handle CrossHope's authorizations from 1 Jan 2027.
  // Phone from Brian Neumann's email signature. Their street address wasn't published (1 Jan 2027): Tamara can type
  // it in the box; ask Absolute for it and put it here.
  var LD_DELEGATE = { name: 'Absolute Authorizations LLC', address: '', cityStateZip: 'Orangeburg, NY', phone: '929-605-5801' };
  // The PDF's own field names (pdf-lib, 1 Jan 2027). Part 3's first two boxes share one long name.
  var LD_F = {
    memberName: 'Name of Member as shown on ID card', memberDob: 'Member Date of Birth', address: 'Address', cityStateZip: 'City State Zip', memberId: 'Member ID number as shown on ID card',
    orgName: 'Organizations Name', orgAddress: 'Address_4', orgCity: 'City State Zip_4', orgPhone: 'Phone Number_3',
    shareIncluding: 'All information about eligibility enrollment plan benefits claims correspondence to or from Lucet and prior',
    shareExcluding: 'All information about eligibility enrollment plan benefits claims correspondence to or from Lucet and prior_2',
    shareSpecific: 'Only specific information', specificText: 'undefined',
    memberSig: 'Member Signature', memberDate: 'Todays Date MMDDYYYY',
    repName: 'Print Name of Personal Representative', repSig: 'Personal Representative Signature', repDate: 'Todays Date MMDDYYYY_2', repRelation: 'Relationship to Member'
  };
  // Part 3, in Lucet's words (shown to the patient before they pick). Only one may be picked.
  var LD_SHARE = [
    { key: 'including', label: 'Share everything, INCLUDING alcohol and drug use information', text: 'All information about eligibility, enrollment, plan benefits, claims, correspondence to or from Lucet and prior authorization or determinations for services provided by any physician or hospital, INCLUDING alcohol and substance use information.' },
    { key: 'excluding', label: 'Share everything, but NOT alcohol and drug use information', text: 'All information about eligibility, enrollment, plan benefits, claims, correspondence to or from Lucet and prior authorization or determinations for services provided by any physician or hospital, EXCLUDING alcohol and substance use information.' },
    { key: 'specific', label: 'Share only what I write here', text: 'Only specific information (written in by the member).' }
  ];
  // Part 4 in Lucet's words: the patient reads this above the signature.
  var LD_SIGN_TEXT = 'By signing here, you give Lucet permission to share any of your personal information that is protected by federal or state law with the authorized delegate(s) named in Part 2 of this form. You understand that this personal information may include detailed medical information about you, including information about substance abuse and mental health conditions if you have approved it in Part 3 of this form. That information does not include psychotherapy notes, HIV information, or genetic information. This authorization is valid for one year unless otherwise specified or revoked. You may change your decision about sharing your information at any time.';

  // MM/DD/YYYY from YYYY-MM-DD, MM/DD/YYYY or M/D/YY. '' when it isn't a date.
  function ldDate(s) {
    s = String(s == null ? '' : s).trim();
    var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    var ok = function (mo, d, y) { mo = Number(mo); d = Number(d); return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? ('0' + mo).slice(-2) + '/' + ('0' + d).slice(-2) + '/' + y : ''; };
    if (m) return ok(m[2], m[3], m[1]);
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
    // A two-digit year later than this year's is in the 1900s (a birth date is never in the future).
    if (m) { var yy = new Date().getFullYear() % 100, y = m[3].length === 2 ? (Number(m[3]) > yy ? '19' : '20') + m[3] : m[3]; return ok(m[1], m[2], y); }
    return '';
  }
  // LightningStep lists people as "Last, First" (the census). The card and Lucet's form want "First Last".
  function ldCardName(s) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    var m = s.match(/^([^,]+),\s*(.+)$/);
    return m ? (m[2] + ' ' + m[1]).trim() : s;
  }
  // Text pdf-lib's Helvetica can write (WinAnsi): accents dropped (Jose for José), anything else outside Latin-1 as '?'.
  function ldPlain(v) {
    var t = String(v == null ? '' : v).trim();
    try { t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
    return t.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
  }
  // Lucet handles Blue Cross ARKANSAS members (and Health Advantage, BlueAdvantage). The payer names are LightningStep's
  // contract names (BCBS Arkansas is contract 3; the same words as pickContract's BCBS Arkansas line). Another state's
  // Blue plan (BCBS Michigan, contract 77) is not Lucet: ldBlueKind tells them apart.
  function ldBlueKind(name) {
    var t = String(name || '').toLowerCase();
    if (/health\s*advantage|blue\s*advantage|arkansas\s*blue|blue\s*cross.*arkansas|arkansas.*blue\s*cross|bcbs\s*(of\s*)?(ar|arkansas)\b|arhome.*(bcbs|blue)/.test(t)) return 'arkansas';
    if (/blue\s*cross|blue\s*shield|\bbcbs\b|anthem|wellmark|highmark|premera|regence|carefirst|florida blue/.test(t)) return 'other';
    return '';
  }
  // What must be filled in before the patient signs (staff side), and before saving (patient side).
  // d: { memberName, memberDob, address, cityStateZip, memberId, org:{name,address,cityStateZip,phone},
  //      share:'including'|'excluding'|'specific', specificText, signer:'member'|'rep', repName, repRelation,
  //      sig:{ kind:'typed'|'drawn', typedName, png } }
  function ldMissing(d, stage) {
    var miss = [], has = function (v) { return /\S/.test(String(v == null ? '' : v)); };
    d = d || {};
    if (!has(d.memberName)) miss.push('the member\'s name');
    if (!ldDate(d.memberDob)) miss.push('the date of birth');
    if (!has(d.memberId)) miss.push('the member ID');
    var o = d.org || {};
    if (!has(o.name)) miss.push('the delegate\'s name (Part 2)');
    if (stage === 'sign') {
      if (['including', 'excluding', 'specific'].indexOf(d.share) < 0) miss.push('what to share (Part 3)');
      if (d.share === 'specific' && !has(d.specificText)) miss.push('what to share, written in');
      if (d.signer === 'rep' && (!has(d.repName) || !has(d.repRelation))) miss.push('the representative\'s name and relationship');
      var s = d.sig || {};
      if (s.kind === 'typed' && !has(s.typedName)) miss.push('your typed name');
      else if (!(s.png && s.png.length)) miss.push('a signature');
    }
    return miss;
  }
  // The text fields and the one checkbox to fill, by the PDF's own names.
  function ldFieldValues(d, todayUs) {
    var o = d.org || {}, t = {};
    t[LD_F.memberName] = String(d.memberName || '').trim();
    t[LD_F.memberDob] = ldDate(d.memberDob);
    t[LD_F.address] = String(d.address || '').trim();
    t[LD_F.cityStateZip] = String(d.cityStateZip || '').trim();
    t[LD_F.memberId] = String(d.memberId || '').trim();
    t[LD_F.orgName] = String(o.name || '').trim();
    t[LD_F.orgAddress] = String(o.address || '').trim();
    t[LD_F.orgCity] = String(o.cityStateZip || '').trim();
    t[LD_F.orgPhone] = String(o.phone || '').trim();
    if (d.share === 'specific') t[LD_F.specificText] = String(d.specificText || '').trim();
    if (d.signer === 'rep') { t[LD_F.repName] = String(d.repName || '').trim(); t[LD_F.repRelation] = String(d.repRelation || '').trim(); t[LD_F.repDate] = todayUs; }
    else t[LD_F.memberDate] = todayUs;
    var box = d.share === 'including' ? LD_F.shareIncluding : d.share === 'excluding' ? LD_F.shareExcluding : d.share === 'specific' ? LD_F.shareSpecific : '';
    return { text: t, check: box };
  }
  // The file name in the chart: "Lucet Authorized Delegate Form - First L - MM-DD-YYYY.pdf" (first name and last
  // initial only, so the name in the Scanned Documents list doesn't spell out the whole name).
  function ldFileName(memberName, todayUs) {
    var parts = ldPlain(memberName).replace(/,/g, ' ').trim().split(/\s+/).filter(Boolean);
    // "John Smith Jr." is John S, not John J.
    while (parts.length > 2 && /^(jr|sr|ii|iii|iv)\.?$/i.test(parts[parts.length - 1])) parts.pop();
    var first = parts[0] || 'Patient', lastI = parts.length > 1 ? parts[parts.length - 1].charAt(0).toUpperCase() : '';
    return ('Lucet Authorized Delegate Form - ' + first + (lastI ? ' ' + lastI : '') + ' - ' + String(todayUs || '').replace(/\//g, '-') + '.pdf').replace(/[^A-Za-z0-9 ._-]/g, '');
  }
  // Fills Lucet's PDF. PDFLib: the pdf-lib module. blank: the blank form's bytes (Uint8Array). d: as in ldMissing.
  // stamp: one line of signing details printed small at the foot of page 3 (who, when, how).
  // Signature fields can't hold a picture in pdf-lib, so the picture is drawn on the page where the field sits
  // and both signature fields are removed; then the form is flattened so the filled copy can't be changed.
  async function ldFill(PDFLib, blank, d, todayUs, stamp) {
    var doc = await PDFLib.PDFDocument.load(blank);
    var form = doc.getForm(), v = ldFieldValues(d, todayUs);
    Object.keys(v.text).forEach(function (k) { if (v.text[k]) form.getTextField(k).setText(ldPlain(v.text[k])); });
    if (v.check) form.getCheckBox(v.check).check();
    var pages = doc.getPages(), p3 = pages[2];
    var sigField = form.getField(d.signer === 'rep' ? LD_F.repSig : LD_F.memberSig);
    var rect = sigField.acroField.getWidgets()[0].getRectangle();
    var img = await doc.embedPng(d.sig.png);
    // Fit the signature inside the signature box (Lucet's printed words sit just above and below it; seen in the
    // first live test, 1 Jan 2027, a taller picture covered them): at most the box's height less 1 point each side.
    var h = rect.height - 2, w = img.width * (h / img.height);
    if (w > rect.width - 6) { w = rect.width - 6; h = img.height * (w / img.width); }
    p3.drawImage(img, { x: rect.x + 3, y: rect.y + (rect.height - h) / 2, width: w, height: h });
    [LD_F.memberSig, LD_F.repSig].forEach(function (n) { try { form.removeField(form.getField(n)); } catch (e) {} });
    if (stamp) {
      var font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
      p3.drawText(String(stamp).replace(/[^\x20-\x7E]/g, ' ').slice(0, 160), { x: 33, y: 12, size: 7, font: font, color: PDFLib.rgb(0.25, 0.25, 0.25) });
    }
    form.updateFieldAppearances();
    form.flatten();
    return await doc.save();
  }
  // Hex SHA-256 of bytes, with the page's own crypto (node 18+ has it too).
  async function ldSha256(bytes) {
    var c = (typeof crypto !== 'undefined' && crypto.subtle) ? crypto : require('crypto').webcrypto;
    var h = await c.subtle.digest('SHA-256', bytes);
    return Array.prototype.map.call(new Uint8Array(h), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
