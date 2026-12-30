  // ----- Chart check: the rules (no page needed) -----
  // data = { ids: { clientId, inquiryId },
  //   admission:    { admitted, program, since, payerName, openAdmission } or { unknown: true },
  //   payers:       { count, censusPayerName, list: [{ name, primary, verified, hasMemberId }] or null } or { unknown: true },
  //   contacts:     { list: [{ emergency }] } or { unknown: true },
  //   allergies:    { count, nkda } or { unknown: true },
  //   diagnosis:    { primary } or { unknown: true },
  //   consents:     { list: [{ name, signed, expired }] } or { unknown: true },
  //   address:      { filled, missing: ['street', 'city', 'state', 'ZIP'] } or { unknown: true } (0.9.0; left out = not checked)
  //   appointments: { next: '2026-12-08T09:00' or null, nextGroup: the same for group sessions (may be left out) }
  //                 or { unknown: true } }
  // payers.list holds the ACTIVE payers only; payers.count is every payer row on the chart.
  // A member ID is never passed in: only hasMemberId (true or false). A consent name is only matched, never shown.
  // Returns [{ id, label, status: 'ok' | 'missing' | 'warn', detail, fixUrl }].
  function evaluateChart(data) {
    data = data || {};
    var ids = data.ids || {}, cid = ids.clientId ? String(ids.clientId) : '', inq = ids.inquiryId ? String(ids.inquiryId) : '';
    var chart = function (section) { return cid ? '/client/index/' + cid + (section ? '?section=' + section : '') : (inq ? '/inquiry/show/' + inq : ''); };
    var payersUrl = inq ? '/inquiry/show/' + inq + '?section=payors' : chart('');
    var unk = function (x) { return !x || x.unknown === true; };
    var out = [];
    var add = function (id, label, status, detail, fixUrl) { out.push({ id: id, label: label, status: status, detail: detail, fixUrl: fixUrl || '' }); };
    var cant = function (id, label, hint, fixUrl) { add(id, label, 'warn', 'Couldn\'t check. ' + hint, fixUrl); };

    // 1. admitted and in a program
    var A = data.admission, L1 = 'Admitted and in a program';
    if (unk(A)) cant('admitted', L1, 'Open the chart and look.', chart(''));
    else if (!A.admitted) add('admitted', L1, 'missing', 'Not on today\'s census. This person is not admitted yet, or was already discharged.', inq ? '/inquiry/show/' + inq : chart(''));
    else if (!String(A.program || '').trim()) add('admitted', L1, 'missing', 'Admitted, but no program shows.', chart(''));
    else if (A.openAdmission === false) add('admitted', L1, 'warn', 'On the census in ' + (isOutpatient(A.program) ? OP_LABEL : A.program) + ', but the admissions list shows no open admission. Ask Mendy.', chart(''));
    else add('admitted', L1, 'ok', 'In ' + (isOutpatient(A.program) ? OP_LABEL : A.program) + (A.since ? ' since ' + A.since : '') + '.', '');

    // 2. program fits the insurance (a warning only, never an error)
    var L2 = 'Program fits the insurance';
    var P = data.payers;
    // The primary payer's own name, when the chart's payer table was read. Else the name on the census row.
    var prim = !unk(P) && Array.isArray(P.list) ? P.list.filter(function (p) { return p && p.primary === true; })[0] : null;
    var payerName = (prim && String(prim.name || '').trim()) || (!unk(A) && A.payerName) || (!unk(P) && P.censusPayerName) || '';
    if (unk(A)) cant('program-rule', L2, 'Open the chart and look.', '');
    else if (!A.admitted || !String(A.program || '').trim()) add('program-rule', L2, 'warn', 'Nothing to check until the patient is admitted.', '');
    // Outpatient is a program of its own (0.2.0): correct as it stands, and the IOP and PHP rule is not applied.
    else if (isOutpatient(A.program)) add('program-rule', L2, 'ok', OP_LABEL + ' is the right program for an outpatient. The insurance rule for IOP and PHP does not apply.', '');
    else if (!programType(A.program)) add('program-rule', L2, 'ok', 'In ' + A.program + '. The IOP and PHP rule does not cover this program.', '');
    else if (!payerName) cant('program-rule', L2, 'No insurance name shows on the chart or the census.', '');
    else {
      var want = isStraightMedicaid(payerName) ? 'IOP' : 'PHP', have = programType(A.program);
      var why = want === 'IOP' ? 'Medicaid Arkansas goes to IOP.' : 'Every payer except Medicaid Arkansas goes to PHP.';
      if (have === want) add('program-rule', L2, 'ok', why, '');
      else add('program-rule', L2, 'warn', 'This patient is in ' + have + ' with ' + payerName + '. ' + why + ' Don\'t change it yourself. Ask Mendy.', '');
    }

    // 3 and 4. primary insurance, verified, member ID
    var L3 = 'Primary insurance is on the chart and verified', L4 = 'Member ID is on the primary insurance';
    if (unk(P)) { cant('payer', L3, 'Open the insurance page and look.', payersUrl); cant('member-id', L4, 'Open the insurance page and look.', payersUrl); }
    else if (!Array.isArray(P.list)) {
      if (P.count === 0 && !payerName) { add('payer', L3, 'missing', 'No insurance is on the chart.', payersUrl); add('member-id', L4, 'missing', 'No insurance is on the chart.', payersUrl); }
      else { cant('payer', L3, 'Open the insurance page. Check that one says Primary and Verified.', payersUrl); cant('member-id', L4, 'Open the primary insurance and check that the member ID is filled in.', payersUrl); }
    } else {
      if (!P.list.length) add('payer', L3, 'missing', P.count > 0 ? 'No active insurance is on the chart.' : 'No insurance is on the chart.', payersUrl);
      else if (!prim) add('payer', L3, 'missing', 'No insurance is marked Primary.', payersUrl);
      else if (prim.verified === false) add('payer', L3, 'missing', (prim.name || 'The primary insurance') + ' is not marked Verified.', payersUrl);
      else if (prim.verified !== true) cant('payer', L3, 'Open the primary insurance and check that it says Verified.', payersUrl);
      else add('payer', L3, 'ok', (prim.name || 'The primary insurance') + ' is Primary and Verified.', '');
      if (!prim) add('member-id', L4, 'missing', 'There is no primary insurance to hold a member ID.', payersUrl);
      else if (prim.hasMemberId === true) add('member-id', L4, 'ok', 'A member ID is filled in.', '');
      else if (prim.hasMemberId === false) add('member-id', L4, 'missing', 'The member ID is blank.', payersUrl);
      else cant('member-id', L4, 'Open the primary insurance and check that the member ID is filled in.', payersUrl);
    }

    // 4a and 4b (0.9.0). Addresses a claim needs. A claim copies the client address from the chart's demographics
    // and the subscriber address from the primary insurance. Either blank and every claim stops with "Client
    // Address ... is missing!" or "Primary Subscriber Address ... is missing!" (Michael H., 30 Dec 2026).
    // Only checked when the caller read them (Today's list doesn't), so other callers see no change.
    var demoUrl = inq ? '/inquiry/show/' + inq + '?section=demographics' : chart('');
    if (Object.prototype.hasOwnProperty.call(data, 'address')) {
      var AD = data.address, LA = 'Address is on the chart';
      if (unk(AD) || typeof AD.filled !== 'boolean') cant('address', LA, 'Open Demographics on the chart and look.', demoUrl);
      else if (AD.filled) add('address', LA, 'ok', 'Street, city, state and ZIP are filled in.', '');
      else add('address', LA, 'missing', 'Blank: ' + (AD.missing && AD.missing.length ? AD.missing.join(', ') : 'the address') + '. Claims can\'t go out without it. No home? Use Unity Living if they live there (901 E 29th Ave, Pine Bluff, AR 71601), or ask Mendy.', demoUrl);
    }
    if (prim && prim.subscriberAddress !== undefined) {
      var LS = 'Primary insurance has the subscriber address';
      if (prim.subscriberAddress === true) add('subscriber-address', LS, 'ok', 'The Primary Subscriber address is filled in.', '');
      else if (prim.subscriberAddress === false) add('subscriber-address', LS, 'missing', 'The Primary Subscriber address on ' + (prim.name || 'the primary insurance') + ' is blank. Claims can\'t go out without it. Ask Mendy to fill it from the chart.', payersUrl);
      else cant('subscriber-address', LS, 'Open the primary insurance and check the Primary Subscriber address.', payersUrl);
    }

    // 5. emergency contact
    var C = data.contacts, L5 = 'Emergency contact';
    if (unk(C) || !Array.isArray(C.list)) cant('emergency-contact', L5, 'Open Contacts on the chart and look.', chart('contacts'));
    else {
      var ec = C.list.filter(function (c) { return c && c.emergency === true; }).length;
      if (ec) add('emergency-contact', L5, 'ok', ec === 1 ? 'An emergency contact is on the chart.' : ec + ' emergency contacts are on the chart.', '');
      else add('emergency-contact', L5, 'missing', 'No emergency contact yet.', chart('contacts'));
    }

    // 6. allergies (NKDA counts)
    var G = data.allergies, L6 = 'Allergies are recorded';
    if (unk(G) || typeof G.count !== 'number') cant('allergies', L6, 'Open the Medical section on the chart and look.', chart('medicalassess'));
    else if (G.count > 0) add('allergies', L6, 'ok', G.nkda ? '"No known allergies" (NKDA) is recorded.' : (G.count === 1 ? 'One allergy is recorded.' : G.count + ' allergies are recorded.'), '');
    else add('allergies', L6, 'missing', 'Nothing is recorded. Add the allergies, or NKDA if there are none.', chart('medicalassess'));

    // 7. primary diagnosis (a warning only: the clinician adds it)
    var X = data.diagnosis, L7 = 'Primary diagnosis';
    if (unk(X) || typeof X.primary !== 'boolean') cant('diagnosis', L7, 'The clinician adds this.', '');
    else if (X.primary) add('diagnosis', L7, 'ok', 'A primary diagnosis is on the chart.', '');
    else add('diagnosis', L7, 'warn', 'No primary diagnosis yet. The clinician adds this.', '');

    // 8. consents
    var S = data.consents, consentsUrl = chart('consents');
    // Each: id, label, what a matching name looks like, the plain name, and (ROI only) what does NOT count.
    // "Custom Consent for Emergency Treatment Emergency ROI" is the emergency treatment consent, not a release.
    var wantConsents = [
      ['consent-roi', 'Release of Information is signed', /release\s+of\s+information|\broi\b/i, 'Release of Information', /emergency\s+treatment/i],
      ['consent-financial', 'Financial agreement is signed (in or out of network)', /financial\s+agreement/i, 'financial agreement'],
      ['consent-telehealth', 'Telehealth Consent is signed', /tele\s*-?\s*health/i, 'Telehealth Consent']
    ];
    wantConsents.forEach(function (w) {
      if (unk(S) || !Array.isArray(S.list)) { cant(w[0], w[1], 'Open Consents on the chart and look.', consentsUrl); return; }
      var hits = S.list.filter(function (c) { var n = String((c && c.name) || ''); return !!c && w[2].test(n) && !(w[4] && w[4].test(n)); });
      if (hits.some(function (c) { return c.signed === true; })) add(w[0], w[1], 'ok', 'Signed.', '');
      else if (hits.length && hits.every(function (c) { return c.signed === false; })) add(w[0], w[1], 'missing', hits.some(function (c) { return c.expired === true; }) ? 'It is on the chart but it is expired or not signed.' : 'It was started but is not signed yet.', consentsUrl);
      else if (hits.length) cant(w[0], w[1], 'A ' + w[3] + ' is on the chart. Open Consents and check that it is signed.', consentsUrl);
      else add(w[0], w[1], 'missing', 'Not on the chart yet.', consentsUrl);
    });

    // 9. next appointment
    // The Fix link is LightningStep's calendar (the chart's own list is /client/index/<client>?section=scheduling).
    var T = data.appointments, L9 = 'Next appointment is booked', calUrl = '/calendar';
    // "2026-12-08T14:30" -> "12/08/2026 at 2:30 PM"
    var dayTime = function (v) { var m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}:\d{2}))?/); return m ? m[2] + '/' + m[3] + '/' + m[1] + (m[4] ? ' at ' + t12(m[4]) : '') : String(v); };
    if (unk(T) || T.next === undefined) cant('appointment', L9, 'Open the calendar and look.', calUrl);
    else if (T.next) add('appointment', L9, 'ok', 'Next appointment: ' + dayTime(T.next) + '.', '');
    // Program group sessions are on the calendar, but nobody has booked this patient a visit of their own.
    else if (T.nextGroup) add('appointment', L9, 'warn', 'Group sessions are on the calendar (next: ' + dayTime(T.nextGroup) + '). No one-to-one appointment is booked.', calUrl);
    else add('appointment', L9, 'missing', 'No appointment is booked. Book it on the calendar.', calUrl);

    return out;
  }

