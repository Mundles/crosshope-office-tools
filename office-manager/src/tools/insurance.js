// ---------- Insurance changed (0.2.0) ----------
// For an admitted patient whose insurance changed. She pastes the newest VOB message from the VOB chat in Teams,
// checks one screen, and the tool (a) adds the new insurance as Primary with New patient's own payer step,
// (b) when the old one ended, gives it its last day and makes it not active on its edit page, then (c) reads the
// chart's payer table again. That last read decides what the box says, the way the admissions list does for
// Discharge. It ends with a message for the VOB chat.
// Run live on a demo chart (night of 5 to 6 Dec 2026): steps (a), (b) and (c) with the old insurance ended.
// Seen live (6 Dec 2026): the payer edit page /payor/<id>/edit has planpriority (1 = Primary, 2 = Secondary),
// dateeffective, dateterm, isactive, updateverified, verifyresult, iseie and eiereason, and its Save is
// button#saveButton. The fields sit in collapsed panels, so they are set with jQuery val() and change, never by
// typing into the page.
var INS = (function () {
  var $id = function (id) { return document.getElementById(id); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var strip = DCH.strip;
  var btnCss = 'padding:9px 16px;border-radius:8px;border:0;background:#0e7490;color:#fff;font-weight:600;cursor:pointer;font-size:15px';
  var RED = 'background:#fef2f2;border:2px solid #b91c1c;border-radius:8px;padding:10px;margin:8px 0;color:#111';
  var AMBER = 'background:#fffbeb;border:2px solid #d97706;border-radius:8px;padding:10px;margin:8px 0;color:#111';
  var GREEN = 'background:#f0fdf4;border:2px solid #166534;border-radius:8px;padding:12px;color:#111';
  var state = { running: false };
  // An error whose words are meant for the screen.
  var plain = function (msg) { var e = new Error(msg); e.plain = true; return e; };

  function box(html) {
    var b = $id('chot-ins');
    if (!b) {
      b = document.createElement('div'); b.id = 'chot-ins';
      b.style.cssText = 'position:fixed;top:40px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;border:3px solid #0e7490;border-radius:12px;padding:16px;width:min(720px,96vw);max-height:88vh;overflow:auto;font:15px system-ui,"Segoe UI",sans-serif;color:#111;box-shadow:0 8px 30px rgba(0,0,0,.3)';
      document.body.appendChild(b);
    }
    b.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">Insurance changed</b><button type="button" id="chot-ins-x" style="font-size:22px;border:0;background:none;cursor:pointer" title="Close">&times;</button></div>' + html;
    $id('chot-ins-x').onclick = function () { if (state.running) { alert('Still working. Please wait until it finishes.'); return; } b.remove(); };
    return b;
  }

  // The insurance rows as a small table: name, priority, active, verified. "Verified" is the yes or no from the
  // chart's payer table. The status note in that cell, the policy number and the member ID are never read.
  function rowsHtml(rows) {
    if (!rows.length) return '<p style="margin:4px 0;color:#555">No insurance is on this chart yet.</p>';
    var yn = function (x) { return x === true ? 'Yes' : x === false ? 'No' : '?'; };
    return '<table data-rows="1" style="border-collapse:collapse;font-size:14px;width:100%"><tr>' +
      ['Insurance', 'Priority', 'Active', 'Verified'].map(function (h) { return '<th style="text-align:left;padding:4px 10px 4px 0;color:#555;font-weight:600">' + h + '</th>'; }).join('') + '</tr>' +
      rows.map(function (r) { return '<tr>' + [r.name || '(no name)', r.priority || '?', yn(r.active), yn(r.listVerified)].map(function (c) { return '<td style="padding:4px 10px 4px 0;border-top:1px solid #e5e7eb">' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>';
  }

  // Who is this chart, and what insurance is on it now. Reads only: the census and the admissions list (the two
  // reads Chart check starts with), then the payer table on the chart page.
  // Seen live (6 Dec 2026, evening, a Demo patient): the census row carries the name (lnamefname) and the date
  // of birth as `dob` (YYYY-MM-DD). A VOB whose DOB was one day off stopped on the first screen, "This VOB is
  // for a different person", with nothing saved. The New Payer page check stays as a second guard.
  async function load() {
    var ctx = { clientId: (location.pathname.match(/\/client\/index\/(\d+)/) || [])[1] || '', inquiryId: (location.pathname.match(/\/inquiry\/show\/(\d+)/) || [])[1] || '' };
    var adm = await CK.readAdmission(ctx);
    if (!adm || adm.unknown) throw plain('The census could not be read. Make sure you are signed in to LightningStep, then click Insurance again.');
    if (!adm.admitted || !ctx.clientId || !ctx.inquiryId) throw plain('This patient is not on today\'s census. The Insurance button is for an admitted patient. For anyone else, ask Mendy.');
    var rows = await CK.readPayerRows(ctx);
    if (!rows || rows.some(function (r) { return r.active === null; })) throw plain('The insurance list on this chart could not be read. Nothing was changed. Tell Mendy.');
    var nm = String(ctx.censusName || '').split('|');
    var asTyped = function (x) { x = strip(x); return /[a-z]/.test(x) && /[A-Z]/.test(x) ? x : tc(x); };
    var first = asTyped(nm[1]), last = asTyped(nm[0]);
    if (!last) throw plain('The name on the census could not be read, so a VOB can\'t be matched to this chart. Nothing was changed. Tell Mendy.');
    return { ctx: ctx, adm: adm, rows: rows, name: (first + ' ' + last).trim(), dob: ctx.censusDob || '', program: isOutpatient(adm.program) ? OP_LABEL : adm.program };
  }

  async function open() {
    if (state.running) { alert('Still working. Please wait until it finishes.'); return; }
    box('<p style="margin:8px 0">Reading the chart...</p>');
    var P;
    try { P = await load(); }
    catch (e) { if ($id('chot-ins')) box('<p style="margin:8px 0;color:#b91c1c">' + esc(e && e.plain ? e.message : 'The chart could not be read. Make sure you are signed in to LightningStep, then click Insurance again.') + '</p>'); return; }
    if ($id('chot-ins') && !state.running) first(P);
  }

  // Screen 1: what is on the chart now, and the box for the VOB.
  function first(P) {
    box('<p style="margin:6px 0">' + esc(P.name) + ' is in <b>' + esc(P.program) + '</b>.</p>' +
      '<p style="margin:10px 0 4px"><b>Insurance on the chart now</b></p>' + rowsHtml(P.rows) +
      '<p style="margin:12px 0 6px">1. Paste the newest VOB message from the VOB chat in Teams. ' + vobChatLink() + '</p>' +
      '<textarea id="chot-ins-v" rows="6" style="width:100%;box-sizing:border-box;border:2px solid #a5f3fc;border-radius:8px;padding:8px" placeholder="Paste the VOB here (Ctrl+V)"></textarea>' +
      '<div id="chot-ins-m" style="margin:10px 0;color:#555;font-size:14px">The VOB must be for this patient. Nothing is saved until you have checked the next screen.</div>' +
      '<button type="button" id="chot-ins-go" style="' + btnCss + '">Check and review</button>');
    $id('chot-ins-go').onclick = function () { check(P); };
    // 0.5.0: the VOB paste is kept for this tab (per patient) until the change is saved.
    var key = 'ins|' + P.ctx.clientId, b = $id('chot-ins');
    DRAFT.attach(b, key);
    var kx = DRAFT.extra(key);
    if (DRAFT.restore(b, key, function (k) { return k === 'chot-ins-v'; }) || kx.saving) {
      DRAFT.note(b, key, function () { first(P); }, kx.saving ? 'This insurance change was being saved when the box closed or the page changed. Look at the insurance list above first: it may be done already.' : null);
      DRAFT.extra(key, { saving: false });
    }
  }

  // "Check and review": the VOB must be for the person on this chart (samePerson, New patient's own compare).
  function check(P) {
    var raw = $id('chot-ins-v').value, v = parseVob(raw), m = $id('chot-ins-m');
    if (!v.name || !v.dob) { m.innerHTML = '<span style="color:#b91c1c">The VOB paste needs at least NAME and DOB lines. Copy the whole VOB message from Teams.</span>'; return; }
    var same = samePerson(v, { name: P.name, dob: P.dob });
    if (same.name !== true || same.dob === false) {
      m.innerHTML = '<div style="' + RED + '"><b>This VOB is for a different person.</b> ' + (same.name !== true ? 'The VOB is for ' + esc(v.name) + '. This chart is ' + esc(P.name) + '.' : 'The date of birth in the VOB is not the one on this chart.') + ' Nothing was saved.</div>';
      return;
    }
    review(P, v, pickContract(v, false), raw, same.dob === true);
  }

  // Screen 2: the review. Nothing is saved until Save is clicked here.
  function review(P, v, c, raw, dobSeen) {
    var prims = P.rows.filter(function (r) { return r.active === true && r.primary; });
    var old = prims[0] || null;
    var stop = c.stop || (prims.length > 1 ? 'Two insurances on this chart are marked Primary. Ask Mendy to fix that first.' : '');
    var warn = [];
    if (/yes/i.test(v.authReq)) warn.push('The VOB says authorization is required. Get it before services.');
    c.flags.forEach(function (x) { warn.push(x.replace('the payer and program change (PHP)', 'the payer changes')); });
    if (!v.verified) warn.push('The VOB has no DATE VERIFIED line with a date. Fill in the verified date below, or leave it empty and the insurance is saved as NOT verified.');
    if (old && c.name && strip(old.name).toLowerCase() === c.name.toLowerCase()) warn.push('The chart already has ' + c.name + ' as its Primary insurance. Go on only if this is a new policy.');
    if (/^\s*(?:ADDED TO|INSURANCE UPDATED IN) LIGHTNINGSTEP/i.test(raw)) warn.push('This is a message Office Tools wrote after an earlier entry, not a new VOB. Go on only if you mean to.');
    var medicaid = c.id === '43';
    var member = medicaid ? (v.medicaidId || v.memberId) : (v.memberId || v.medicaidId);
    var effIso = isoDate(v.effective), verIso = v.verified ? isoDate(v.verified) : '';
    var result = 'Teams VOB' + (v.verified ? ' verified ' + v.verified : '') + (v.rep ? ' by ' + v.rep : '') + (v.callRef ? ', call ref ' + v.callRef : '') + '. Entered with ' + TOOL + '.';
    var row = function (label, html) { return '<tr><td style="padding:4px 8px 4px 0;color:#555;white-space:nowrap;vertical-align:top">' + label + '</td><td style="padding:4px 0">' + html + '</td></tr>'; };
    var css = 'box-sizing:border-box;padding:5px;border:1px solid #bbb;border-radius:6px';
    var lab = 'display:block;margin:6px 0;color:#111;font-weight:400;opacity:1';
    var question = !old ? '<p style="margin:10px 0 4px;color:#555">There is no active primary insurance on the chart now, so there is no old one to end.</p>'
      : '<p style="margin:12px 0 4px"><b>Did the old insurance end?</b> <span style="color:#555">The old one is ' + esc(old.name) + '.</span></p>' +
        '<label style="' + lab + '"><input type="radio" name="chot-ins-old" value="ended"> Yes. Its last day was <input id="chot-insf-last" type="date" value="' + esc(dayBefore(effIso)) + '" style="padding:4px"></label>' +
        '<label style="' + lab + '"><input type="radio" name="chot-ins-old" value="both"> No, the patient has both. ' + esc(old.name) + ' stays as secondary.</label>';
    box((stop ? '<div style="' + RED + '"><b>Stopped:</b> ' + esc(stop) + '</div>' : '') +
      (warn.length ? '<div style="background:#fffbeb;border:1px solid #d97706;border-radius:8px;padding:8px 10px;margin:8px 0;font-size:14px">' + warn.map(function (w) { return '&bull; ' + esc(w); }).join('<br>') + '</div>' : '') +
      '<p style="margin:6px 0;font-size:14px;color:#555">Check everything. Fix anything here. ' + (practiceOn() ? 'Practice mode is on, so nothing will be saved.' : 'Nothing is saved until you click <b>Save to LightningStep</b>.') + '</p>' +
      '<table style="width:100%;border-collapse:collapse;font-size:14px">' +
      row('Patient', '<b>' + esc(P.name) + '</b> <span style="color:#555">' + (dobSeen ? 'The VOB name and date of birth agree with the chart.' : 'The VOB name agrees with the chart. The date of birth is checked against LightningStep before anything is saved.') + '</span>') +
      row('New insurance', c.stop ? '<b style="color:#b91c1c">Not set</b>' : '<b>' + esc(c.name) + '</b> (contract ' + c.id + ') <span style="color:#555">from the VOB: ' + esc(v.insurance) + (v.plan ? ', ' + esc(v.plan) : '') + '. It becomes the Primary insurance.</span>') +
      row(medicaid ? 'Medicaid ID' : 'Member ID', '<input id="chot-insf-member" value="' + esc(member) + '" style="width:220px;' + css + '">') +
      row('Group number', '<input id="chot-insf-group" value="' + esc(v.group || '') + '" style="width:220px;' + css + '">') +
      row('Effective date', '<input id="chot-insf-eff" type="date" value="' + esc(effIso) + '" style="padding:5px">') +
      row('Authorization needed', '<select id="chot-insf-auth" style="padding:5px"><option' + (/yes/i.test(v.authReq) ? ' selected' : '') + '>Yes</option><option' + (/yes/i.test(v.authReq) ? '' : ' selected') + '>No</option></select>') +
      row('Date verified', '<input id="chot-insf-ver" type="date" value="' + esc(verIso) + '" style="padding:5px"> <span style="color:#555">Leave it empty if the insurance is not verified yet.</span>') +
      row('Verification result', '<input id="chot-insf-result" value="' + esc(result) + '" style="width:100%;' + css + '"><div style="color:#555;font-size:12px">One line. It is saved in Additional Information on the insurance.</div>') +
      '</table>' + question +
      '<div id="chot-ins-m" style="margin:10px 0;font-size:14px"></div>' +
      '<button type="button" id="chot-ins-back" style="padding:9px 14px;border-radius:8px;border:1px solid #999;background:#fff;cursor:pointer">Back</button> ' +
      (stop ? '' : '<button type="button" id="chot-ins-run" style="' + btnCss + '">' + (practiceOn() ? 'Practice run (saves nothing)' : 'Save to LightningStep') + '</button>'));
    $id('chot-ins-back').onclick = function () { if (!state.running) first(P); };
    // The last day follows the effective date (the day before it) until she types a last day of her own.
    var lastTyped = false;
    if ($id('chot-insf-last')) {
      $id('chot-insf-last').oninput = function () { lastTyped = true; };
      $id('chot-insf-eff').oninput = function () { if (!lastTyped) $id('chot-insf-last').value = dayBefore($id('chot-insf-eff').value); };
    }
    // 0.5.0: her changes on this screen come back for the same VOB paste only.
    var key = 'ins|' + P.ctx.clientId, sig = String(raw || '').replace(/\s+/g, ' ').trim(), kx = DRAFT.extra(key);
    var mine = function (k) { return k.indexOf('chot-insf-') === 0 || k === 'name:chot-ins-old'; };
    if (kx.sig === sig) { if (DRAFT.restore($id('chot-ins'), key, mine) && $id('chot-insf-last') && DRAFT.read(key).v['chot-insf-last']) lastTyped = true; }
    else { DRAFT.forget(key, mine); DRAFT.extra(key, { sig: sig }); }
    if ($id('chot-ins-run')) $id('chot-ins-run').onclick = function () { run(P, v, c, old); };
  }

  // ----- the run -----
  async function run(P, v, c, old) {
    if (state.running) return; // one run per click: a second click while it works does nothing
    var g = function (id) { var el = $id(id); return el ? String(el.value || '').trim() : ''; };
    var f = { member: g('chot-insf-member').replace(/[\s-]/g, '').toUpperCase(), group: g('chot-insf-group'), eff: g('chot-insf-eff'), auth: g('chot-insf-auth'), ver: g('chot-insf-ver'), result: g('chot-insf-result'), last: g('chot-insf-last') };
    var choice = old ? ((document.querySelector('input[name="chot-ins-old"]:checked') || {}).value || '') : '';
    var ended = choice === 'ended';
    var say = function (msg) { $id('chot-ins-m').innerHTML = '<span style="color:#b91c1c">' + esc(msg) + '</span>'; };
    if (!f.member || !f.eff) { say('Fill in: ' + [f.member ? '' : 'member ID', f.eff ? '' : 'effective date'].filter(Boolean).join(', ')); return; }
    if (old && !choice) { say('Answer the question first: did the old insurance end?'); return; }
    if (ended && !/^\d{4}-\d{2}-\d{2}$/.test(f.last)) { say('Fill in the last day of the old insurance.'); return; }
    if (f.ver && !f.result) { say('Write one line in "Verification result".'); return; }
    state.running = true; $id('chot-ins-run').disabled = true;
    if (!practiceOn()) DRAFT.extra('ins|' + P.ctx.clientId, { saving: true }); // 0.5.0: set only once the checks above passed
    var verUs = f.ver ? usDate(f.ver) : '';
    var steps = ['New insurance: ' + c.name + ', Primary, ' + (f.ver ? 'verified ' + verUs : 'not verified')];
    if (ended) steps.push('Old insurance: ' + old.name + ', last day ' + usDate(f.last) + ', not active');
    steps.push('Read the insurance list on the chart again');
    var lastStep = steps.length - 1;
    box('<p id="chot-ins-top" style="margin:6px 0">' + (practiceOn() ? 'Practice run. Nothing is being saved.' : 'Saving. Don\'t close this box or leave the page.') + '</p><ol id="chot-ins-s" style="margin:8px 0 8px 18px;padding:0;line-height:1.8">' + steps.map(function (s, i) { return '<li id="chot-ins-s' + i + '">' + esc(s) + ' <span></span></li>'; }).join('') + '</ol><div id="chot-ins-done" style="margin:10px 0"></div>');
    // ok: true (green tick), false (red cross), 'practice' (amber) or null (working).
    var mark = function (i, ok, note) { var li = $id('chot-ins-s' + i); if (!li) return; li.style.color = ok === true ? '#166534' : ok === false ? '#b91c1c' : ok === 'practice' ? '#b45309' : '#111'; li.querySelector('span').textContent = ok === true ? '✓ ' + (note || '') : ok === false ? '✗ ' + (note || '') : ok === 'practice' ? (note || '') : '… ' + (note || ''); };
    var done = function (html) { var el = $id('chot-ins-done'), top = $id('chot-ins-top'); if (el) el.innerHTML = html; if (top) top.textContent = 'Finished.'; };
    // What the IOP and PHP rule says about the new primary insurance, when the patient is in IOP or PHP.
    var have = programType(P.adm.program), wantProg = ruleProgram(c.id);
    var rule = have && have !== wantProg ? '<div style="' + AMBER + '">The program rule now says ' + wantProg + '. Do not change the program. Tell Mendy.</div>' : '';
    var inq = P.ctx.inquiryId, payersUrl = '/inquiry/show/' + inq + '?section=payors';
    var before = P.rows.map(function (r) { return String(r.id); });
    // hold.pressed turns true once a LightningStep button has really been clicked in step (a). From then on
    // the change may have gone through whatever happens next, so nothing is said until the chart has been read.
    var hold = { pressed: false }, newId = '', trouble = null, practice = false, fr = null, oldPressed = false, epi = '';

    // (a) the new insurance, as Primary: New patient's own payer step.
    mark(0, null, 'working');
    try {
      // The episode comes from the Add Payer link on this patient's own inquiry page, as in New patient.
      var res = await chotFetch(payersUrl, { credentials: 'same-origin' });
      var pc = (await res.text()).match(new RegExp('/payor/create/' + inq + '/(\\d+)'));
      if (!pc) throw new Error('Couldn\'t find the Add Payer link on the inquiry page.');
      epi = pc[1];
      newId = await NP.payerStep('Insurance 1', { inquiry: inq, episode: pc[1], contractId: c.id, member: f.member, eff: f.eff, group: f.group, auth: f.auth, verified: verUs, result: f.result, rep: v.rep || '', callRef: v.callRef || '', person: { name: v.name, dob: v.dob } }, hold);
      mark(0, true, 'saved');
    } catch (e) {
      if (e && e.practice) { practice = true; mark(0, 'practice', '(practice: not saved)'); }
      else if (!hold.pressed) {
        // Before any LightningStep button was clicked: nothing was sent.
        state.running = false; mark(0, false, e && e.otherPerson ? 'stopped' : String((e && e.message) || e));
        DRAFT.extra('ins|' + P.ctx.clientId, { saving: false }); // 0.5.0: nothing was sent, so the kept typing is still good
        done('<div style="' + RED + '">' + (e && e.otherPerson ? '<b>This VOB is for a different person.</b> LightningStep\'s own record of this patient does not agree with the name or the date of birth in the VOB.' : '<b>Stopped.</b> ' + esc(String((e && e.message) || e))) + ' Nothing was saved.</div>');
        return;
      } else { trouble = e; mark(0, false, 'not confirmed yet'); }
    }

    // Run live (6 Dec 2026, evening, a Demo patient): the answer "No, the patient has both". LightningStep
    // itself moved the old Primary (Medicaid Arkansas) to Secondary and left it active, and the box ended green.

    // (b) the old insurance ended: its last day, and not active. Only when (a) went through (or in practice).
    if (ended && !trouble && !(practice && !practiceOn())) {
      mark(1, null, 'working');
      var path = '/payor/' + old.id + '/edit';
      try {
        fr = await NP.frame(path);
        var w = fr.contentWindow; await NP.idle(w);
        var d = w.document, $ = w.jQuery;
        if (String(w.location.pathname).replace(/\/+$/, '') !== path) throw new Error('LightningStep opened another page in place of the old insurance.');
        // Run live (night of 5 to 6 Dec 2026, a demo chart): dateterm, isactive and planpriority were found here,
        // dateterm kept its YYYY-MM-DD value, and the untick of isactive inside its closed panel was taken by
        // Save (POST /payor/<id>). Stored afterwards: priority 2, not active, the term date. What the page does
        // after Save (stays, or moves on) was not noted. It does not matter: the read of the chart below is
        // what decides.
        var btn = d.querySelector('button#saveButton'), form = btn ? (btn.form || btn.closest('form')) : null, scope = form || d;
        var term = scope.querySelector('#dateterm, [name="dateterm"]');
        var act = scope.querySelector('input[type="checkbox"]#isactive, input[type="checkbox"][name="isactive"]');
        var pri = scope.querySelector('#planpriority, [name="planpriority"]');
        var gone = [btn ? '' : 'the Save button', term ? '' : 'the term date', act ? '' : 'the Active box', pri ? '' : 'the priority'].filter(Boolean);
        if (gone.length) throw new Error('The old insurance\'s edit page is not as expected (missing: ' + gone.join(', ') + ').');
        $(term).val(f.last).trigger('input').trigger('change');
        if (act.checked) { act.click(); if (act.checked) { act.checked = false; $(act).trigger('change'); } }
        await sleep(400);
        var took = String(term.value || '').trim();
        if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(took)) took = isoDate(took);
        if (took !== f.last || act.checked) throw new Error('The old insurance\'s form didn\'t take the values.');
        press(btn, 'Insurance 2: save the old insurance', form);
        oldPressed = true;
        // Wait for the save. LightningStep may move the frame on, or stay on the page.
        for (var k = 0; k < 10 && !leftPage(w, path); k++) await sleep(500);
        mark(1, null, 'sent');
      } catch (e2) {
        if (e2 && e2.practice) { practice = true; mark(1, 'practice', '(practice: filled in and checked, not saved)'); }
        else { trouble = e2; mark(1, false, oldPressed ? 'not confirmed yet' : String((e2 && e2.message) || e2)); }
      }
    }

    if (practice) {
      // Practice mode: the old insurance's form was filled in and checked in a hidden frame, then thrown away.
      // The New Payer page is not opened at all in practice mode (a page whose address ends in /create may make
      // a row just by opening).
      // TODO(live): confirm that opening /payor/<id>/edit and filling the term date WITHOUT clicking Save
      // changes nothing in LightningStep. Until that is checked, practise Insurance on a Demo patient only.
      try { if (fr) fr.remove(); } catch (x) {}
      state.running = false;
      mark(lastStep, 'practice', '(practice: not run)');
      done('<div style="' + AMBER + '"><b>Practice run finished. Nothing was saved.</b><br>A real run does this, in this order:<ul style="margin:6px 0 6px 18px;padding:0">' +
        '<li>Adds ' + esc(c.name) + ' as the Primary insurance (' + (f.ver ? 'verified ' + esc(verUs) : 'not verified') + ').</li>' +
        (old ? (ended ? '<li>Gives ' + esc(old.name) + ' its last day, ' + esc(usDate(f.last)) + ', and makes it not active.</li>' : '<li>Leaves ' + esc(old.name) + ' on the chart as secondary.</li>') : '') +
        '<li>Reads the insurance list on the chart again, and only then says Done.</li></ul>Then it gives you a message to paste in the VOB chat in Teams.</div>' + rule);
      return;
    }

    // (c) What decides is the chart's own payer table, not what the frames did: up to 10 reads, 1.5 seconds
    // apart, until the new insurance is Primary and the old one is not active (ended) or Secondary (kept).
    // The frame stays until then, so a save that is still on its way is not cut off.
    mark(lastStep, null, 'checking');
    var want = { newId: newId, before: before, oldId: old ? old.id : '', ended: ended };
    var seen = null, got = checkInsuranceChange(null, want);
    for (var n = 0; n < 10 && !got.ok; n++) {
      if (n) await sleep(1500);
      try {
        var rows = await CK.readPayerRows({ clientId: P.ctx.clientId });
        if (rows) { seen = rows; got = checkInsuranceChange(rows, want); }
      } catch (x) {}
      // The old insurance's Save was never clicked, so waiting longer cannot change what the chart says about it.
      if (got.newOk && ended && !oldPressed) break;
    }
    try { if (fr) fr.remove(); } catch (x) {}
    state.running = false;
    mark(0, got.newOk, got.newOk ? 'on the chart as Primary' : 'not on the chart as Primary');
    if (ended) mark(1, got.oldOk, got.oldOk ? 'not active' : 'still active');
    mark(lastStep, got.ok, got.ok ? 'it matches' : 'it does not match');
    if (!got.ok) {
      var what = [];
      if (seen) {
        what.push(got.newOk ? esc(c.name) + ' is on the chart as the Primary insurance.' : 'The new insurance (' + esc(c.name) + ') does not show as an active Primary insurance.');
        if (old && !got.oldOk) what.push(ended ? esc(old.name) + ' still shows as active. Its last day was not saved.' : esc(old.name) + ' does not show as an active Secondary insurance.');
      }
      done('<div style="' + RED + '"><b>LightningStep didn\'t confirm the insurance change.</b> Open the insurance page and look before you try again.' +
        (what.length ? '<ul style="margin:6px 0 6px 18px;padding:0">' + what.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>' : '') +
        (seen ? '<div style="margin-top:6px">The chart shows this now:</div>' + rowsHtml(seen) : '<div style="margin-top:6px">The insurance list on the chart could not be read.</div>') +
        (trouble && trouble.message ? '<div style="margin-top:6px;font-size:13px;color:#555">What the tool saw: ' + esc(trouble.message) + '</div>' : '') +
        '<div style="margin-top:8px"><a href="' + payersUrl + '">Open the insurance page</a></div></div>');
      return;
    }
    // The message for the VOB chat. It holds what she just typed or pasted, for her to copy. It is not stored.
    var msg = chatMessage('insurance', { name: P.name, dob: v.dob, insurance: c.name, contractId: c.id, member: f.member, group: f.group, eff: f.eff, verified: f.ver, old: old ? { name: old.name, ended: ended ? f.last : '' } : null });
    var lines = [esc(c.name) + ' is the Primary insurance, ' + (f.ver ? 'verified ' + esc(verUs) : 'NOT verified yet') + '.'];
    if (old) lines.push(ended ? esc(old.name) + ' ended on ' + esc(usDate(f.last)) + ' and is not active.' : esc(old.name) + ' stays on the chart as Secondary.');
    DRAFT.clear('ins|' + P.ctx.clientId); // 0.5.0: saved and checked: nothing kept
    done('<div style="' + GREEN + '"><b>Done. The insurance is updated for ' + esc(P.name) + '.</b>' +
      '<ul style="margin:6px 0 6px 18px;padding:0">' + lines.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>' + rule +
      (f.ver ? '' : '<div style="margin-top:4px">The insurance is not verified yet. When the VOB is done, click <b>Verify insurance</b> on the chart.</div>') +
      // 0.2.1: the chart's Scanned Documents page (External Documents), /exdoc/index/<inquiry>/0/<episode>.
      // Seen 6 Dec 2026: it opens with Single Upload and the category Insurance. Opening it saves nothing.
      // Run live 6 Dec 2026 (Demo Tamaracheck, inquiry 1334): the link opened /exdoc/index/1334/0/1012 in a new tab.
      // LightningStep's own styles made a plain link look like text, so it has its own colour and underline.
      '<div style="margin-top:8px">Upload the new card: Scanned Documents, category Insurance.' + (epi ? ' <a href="/exdoc/index/' + esc(String(inq)) + '/0/' + esc(String(epi)) + '" target="_blank" rel="noopener" style="color:#0e7490;text-decoration:underline;font-weight:600">Open Scanned Documents</a>' : '') + '</div>' +
      '<div style="margin-top:10px;padding-top:8px;border-top:1px solid #86efac"><b>Message for the VOB chat</b> <button type="button" id="chot-ins-copy" style="margin-left:8px;padding:4px 14px;border-radius:6px;border:0;background:#0e7490;color:#fff;font-weight:600;cursor:pointer">Copy</button>' +
      '<textarea id="chot-ins-msg" readonly rows="9" style="display:block;width:100%;box-sizing:border-box;margin-top:6px;font:13px ui-monospace,Consolas,monospace;border:1px solid #bbb;border-radius:6px;padding:6px;background:#fff;color:#111">' + esc(msg) + '</textarea>' +
      '<div style="color:#555;font-size:13px;margin-top:4px">Click Copy, then paste it in the VOB chat in Teams. ' + vobChatLink() + '</div></div></div>');
    wireCopy($id('chot-ins-copy'), $id('chot-ins-msg'));
  }

  return { open: open, busy: function () { return !!state.running; } };
})();

