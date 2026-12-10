  // ----- parse the Teams VOB -----
  function parseVob(raw) {
    var t = String(raw || '').replace(/\r/g, '').replace(/ /g, ' ');
    var line = function (re) { var m = t.match(re); return m ? m[1].replace(/\s+/g, ' ').trim() : ''; };
    var v = {};
    v.name = line(/^[ \t]*(?:CLIENT[ \t]+)?NAME[ \t]*:[ \t]*(.+)$/im);
    v.dob = line(/^[ \t]*DOB[ \t]*:?[ \t]*(\d{1,2}\/\d{1,2}\/\d{2,4})/im) || line(/DOB[ \t]*:?[ \t]*(\d{1,2}\/\d{1,2}\/\d{2,4})/i);
    v.phone = line(/^[ \t]*(?:PHONE|CELL|PHONE[ \t]*NUMBER)[ \t]*#?[ \t]*:[ \t]*(.+)$/im);
    v.address = line(/^[ \t]*ADDRESS[ \t]*:[ \t]*(.+)$/im);
    v.insurance = line(/^[ \t]*INSURANCE[ \t]+PROVIDER[ \t]*:[ \t]*(.+)$/im) || line(/^[ \t]*Primary[ \t]+Insurance[ \t]*:[ \t]*(.+)$/im) || line(/^[ \t]*INSURANCE[ \t]*:[ \t]*(.+)$/im);
    v.plan = line(/^[ \t]*PLAN[ \t]+NAME[ \t]*:[ \t]*(.+)$/im);
    v.planType = line(/^[ \t]*PLAN[ \t]+TYPE[ \t]*:[ \t]*(.+)$/im);
    v.medicaidId = line(/Medicaid[ \t]*(?:ID|#)[ \t]*#?[ \t]*:?[ \t]*(\d{10})\b/i);
    v.memberId = line(/MEMBER[ \t]*ID[ \t]*#?[ \t]*:?[ \t]*([A-Za-z0-9-]{5,})/i).replace(/-/g, '').toUpperCase();
    v.group = line(/^[ \t]*GROUP[ \t]*(?:#|NUMBER|NO\.?)[ \t]*:[ \t]*(.+)$/im);
    v.effective = line(/EFFECTIVE[ \t]+DATE[ \t]*:?[ \t]*(\d{1,2}\/\d{1,2}\/\d{4})/i);
    v.authReq = line(/AUTH(?:ORIZATION)?[ \t]+REQUIRED[ \t]*:?[ \t]*(Yes|No)/i);
    // The year may be written with two digits or four. This line now decides whether the insurance is saved as
    // Verified (0.2.0), so a short year must not read as "no date".
    v.verified = line(/DATE[ \t]+VERIFIED[ \t]*:?[ \t]*(\d{1,2}\/\d{1,2}\/(?:\d{4}|\d{2}))(?!\d)/i);
    v.callRef = line(/CALL[ \t]+REF(?:ERENCE)?[ \t]*#?[ \t]*:?[ \t]*([A-Za-z0-9-]+)/i);
    v.rep = line(/INSURANCE[ \t]+REP[ \t]*:?[ \t]*(.+)/i);
    // Added for Office Tools: the program the VOB asks for, when it has such a line (used by programRule).
    // TODO(live): no sample VOB in the project notes has a program line. Check a few real VOB replies in Teams:
    // if they name a program, note the exact label (PROGRAM:, LEVEL OF CARE:, LOC: are read today) and add it here.
    // 0.5.1: the policy's status. A VOB reply can say the plan is inactive in a note line ("Policy is showing as
    // currently Inactive"), on its ACTIVE line ("ACTIVE: No") or with a termination date that has already passed.
    v.active = line(/^[ \t]*ACTIVE[ \t]*:[ \t]*(.+)$/im);
    v.termDate = line(/TERMINATION[ \t]+DATE[ \t]*:?[ \t]*(\d{1,2}\/\d{1,2}\/\d{4})/i);
    v.inactive = /\b(?:in-?active|terminated|termed|not[ \t]+active|no[ \t]+active[ \t]+coverage)\b/i.test(t) || /^(?:no|n|inactive|termed|terminated)\b/i.test(v.active);
    v.text = t; // the whole paste, for the checks that look past the labelled lines (Medicare words, no insurance line)
    v.program = line(/^[ \t]*(?:PROGRAM|LEVEL[ \t]+OF[ \t]+CARE|LOC)(?:[ \t]+(?:WANTED|REQUESTED|NEEDED))?[ \t]*:[ \t]*(.+)$/im);
    if (/^n\/?a$/i.test(v.phone)) v.phone = '';
    if (/^n\/?a$/i.test(v.group)) v.group = '';
    if (/^n\/?a$/i.test(v.address)) v.address = '';
    var am = v.address.match(/^(.*?)[ ,]+([A-Za-z .'-]+?)[ ,]+([A-Z]{2})[ ,]+(\d{5})(?:-\d{4})?$/);
    if (am) { v.street = tc(am[1].replace(/\s*,\s*$/, '')); v.city = tc(am[2]); v.state = am[3]; v.zip = am[4]; }
    else if (v.address) { v.street = v.address; }
    return v;
  }

  // ----- parse the prescreen (PDF lines or pasted text) -----
  function parsePrescreen(lines) {
    // lines: array of column arrays
    var norm = function (s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
    var get = function (label) {
      var k = norm(label);
      for (var i = 0; i < lines.length; i++) { var L = lines[i]; if (L.length > 1 && norm(L[0]).indexOf(k) === 0) return L.slice(1).join(' ').replace(/\s+/g, ' ').trim(); }
      return '';
    };
    var p = {};
    p.name = get('Client name'); p.dob = get('Date of birth'); p.insurance = get('Insurance');
    p.referral = get('Referral source'); p.screenedBy = get('Screened by'); p.housing = get('Housing'); p.bed = get('Confirm bed availability');
    p.program = get('Program wanted'); p.allergiesYN = get('Any allergies'); p.allergies = get('Which allergies') || get('Allergies');
    p.substances = get('Used in the last'); p.lastUse = get('Date of last use'); p.symptoms = get('Symptoms affecting daily life');
    p.pregnant = get('Pregnant or possibly'); p.phone = get('Client phone') || get('Phone');
    var g = (p.housing + ' ' + p.bed).toLowerCase();
    p.gender = /\bfemale\b/.test(g) ? 'F' : /\bmale\b/.test(g) ? 'M' : '';
    return p;
  }
  function textToLines(txt) {
    return String(txt || '').replace(/\r/g, '').split('\n').map(function (l) {
      var parts = l.split(/\t| {2,}| \| /).map(function (x) { return x.trim(); }).filter(Boolean);
      return parts;
    }).filter(function (x) { return x.length; });
  }

