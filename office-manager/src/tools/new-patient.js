// ---------- New patient wizard ----------
var NP = (function () {
  var $id = function (id) { return document.getElementById(id); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var STAFF = { mikaila: '133', james: '167', jimmy: '167', connie: '218', mendy: '92', tamara: '153' };
  var CT = function () {
    var p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
    var g = function (t) { return (p.find(function (x) { return x.type === t; }) || {}).value; };
    return { date: g('year') + '-' + g('month') + '-' + g('day'), time: (g('hour') === '24' ? '00' : g('hour')) + ':' + g('minute') };
  };
  var PROGRAMS = { IOP: '2', PHP: '7' };
  // 0.3.0: the choices in "How did you hear about us?" (select#howhear) on /ice/create, as seen 6 Dec 2026. The run
  // checks that the picked one is still offered there before it sets it.
  var HOWHEAR = ['Advertisement', 'Attorney', 'Counselor', 'Family Member', 'Former or Current Client', 'Internet Search', 'Organization Employee', 'Physician/Psychiatrist', 'Probation/Parole Officer', 'Staff Member', 'Treatment Facility'];

  // ----- UI -----
  var state = null;
  function box(html) {
    var b = $id('chot-np');
    if (!b) {
      b = document.createElement('div'); b.id = 'chot-np';
      DRAFT.attach(b, 'np'); // 0.5.0: what she pastes and types is kept for this tab until the save finishes
      b.style.cssText = 'position:fixed;top:40px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;border:3px solid #0f766e;border-radius:12px;padding:16px;width:min(720px,96vw);max-height:88vh;overflow:auto;font:15px system-ui,"Segoe UI",sans-serif;color:#111;box-shadow:0 8px 30px rgba(0,0,0,.3)';
      document.body.appendChild(b);
    }
    b.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">New patient</b><button type="button" id="chot-np-x" style="font-size:22px;border:0;background:none;cursor:pointer" title="Close">&times;</button></div>' + html;
    $id('chot-np-x').onclick = function () { if (state && state.running) { alert('Still working. Please wait until it finishes.'); return; } b.remove(); };
    return b;
  }
  var btnCss = 'padding:9px 16px;border-radius:8px;border:0;background:#0f766e;color:#fff;font-weight:600;cursor:pointer;font-size:15px';

  var linkCss = 'background:none;border:0;padding:0;color:#0f766e;text-decoration:underline;cursor:pointer;font-size:14px';

  // The first screen (0.2.0): PHP or IOP (the VOB and the prescreen, as before), or Outpatient (the VOB only).
  function openWizard() {
    if (state && state.running) { alert('Still working. Please wait until it finishes.'); return; }
    state = { vob: null, pre: null, running: false, mode: '' };
    box('<p style="margin:10px 0 8px">Which program is this person coming in to?</p>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap">' +
      '<button type="button" id="chot-np-pick-php" style="' + btnCss + ';flex:1;padding:16px;font-size:17px">PHP or IOP</button>' +
      '<button type="button" id="chot-np-pick-op" style="' + btnCss + ';flex:1;padding:16px;font-size:17px;background:#155e75">Outpatient</button></div>' +
      '<div style="margin:10px 0 0;color:#555;font-size:14px">PHP or IOP: have the VOB message and the prescreen PDF ready. Outpatient: the VOB message only. Outpatient has no prescreen.</div>');
    // A program button starts a new one: anything kept from before is dropped.
    $id('chot-np-pick-php').onclick = function () { DRAFT.clear('np'); paste('PHPIOP'); };
    $id('chot-np-pick-op').onclick = function () { DRAFT.clear('np'); paste('OP'); };
    // 0.5.0: an unfinished New patient in this tab (box closed, page changed or reloaded): offer to pick it up.
    if (DRAFT.has('np')) {
      var x0 = DRAFT.extra('np');
      var d0 = document.createElement('div');
      d0.id = 'chot-np-resume';
      d0.style.cssText = 'margin:10px 0 0;padding:10px;border-radius:8px;background:#fef9c3;border:1px solid #ca8a04;color:#713f12;font-size:14px';
      d0.innerHTML = '<b>You have an unfinished New patient</b> (' + (x0.mode === 'OP' ? 'Outpatient' : 'PHP or IOP') + ', kept in this tab at ' + esc(DRAFT.when('np')) + ').' +
        (x0.saving ? ' <b>It was being saved when the box closed or the page changed.</b> Search LightningStep for this person before you pick it up: it may be saved already.' : '') +
        '<div style="margin-top:8px"><button type="button" id="chot-np-resume-go" style="' + btnCss + '">Pick up where I left off</button> <button type="button" id="chot-np-resume-new" style="padding:9px 14px;border-radius:8px;border:1px solid #999;background:#fff;cursor:pointer">Start over</button></div>';
      $id('chot-np').appendChild(d0);
      $id('chot-np-resume-go').onclick = function () { paste(x0.mode === 'OP' ? 'OP' : 'PHPIOP', true); };
      $id('chot-np-resume-new').onclick = function () { DRAFT.clear('np'); openWizard(); };
    }
  }
  // The paste screen. mode 'PHPIOP' is the screen 0.1 opened with. mode 'OP' is Outpatient: one box, no prescreen.
  function paste(mode, resume) {
    state = { vob: null, pre: null, running: false, mode: mode };
    if (!resume) DRAFT.extra('np', { mode: mode, saving: false });
    if (mode === 'OP') {
      box('<p style="margin:8px 0">1. Paste the newest VOB message from the VOB chat in Teams. ' + vobChatLink() + '</p>' +
        '<textarea id="chot-np-v" rows="6" style="width:100%;box-sizing:border-box;border:2px solid #99f6e4;border-radius:8px;padding:8px" placeholder="Paste the VOB here (Ctrl+V)"></textarea>' +
        '<div id="chot-np-m" style="margin:10px 0;color:#555;font-size:14px">Outpatient has no prescreen. The VOB is used for name, date of birth, address and insurance. You fill in the rest on the next screen.</div>' +
        '<button type="button" id="chot-np-go" style="' + btnCss + '">Check and review</button>' +
        '<button type="button" id="chot-np-novob" style="' + linkCss + ';margin-left:14px">I have no VOB message yet</button>' +
        '<div style="margin-top:12px"><button type="button" id="chot-np-home" style="' + linkCss + ';color:#555">Back to the first screen</button></div>');
      $id('chot-np-go').onclick = function () { review(false); };
      $id('chot-np-novob').onclick = function () { review(true); };
      $id('chot-np-home').onclick = openWizard;
      if (resume) pickUp(resume === 'back');
      return;
    }
    box('<p style="margin:8px 0">1. In Teams, open the VOB reply in <b>Crosshope VOB-Insurance-Billing</b>, select the whole message, copy it, and paste it here. ' + vobChatLink() + '</p>' +
      '<textarea id="chot-np-v" rows="5" style="width:100%;box-sizing:border-box;border:2px solid #99f6e4;border-radius:8px;padding:8px" placeholder="Paste the VOB here (Ctrl+V)"></textarea>' +
      '<p style="margin:12px 0 6px">2. Drop the prescreen PDF here (from the Outlook email or OneDrive).</p>' +
      '<div id="chot-np-d" style="border:2px dashed #0f766e;border-radius:8px;padding:18px;text-align:center;color:#0f766e;cursor:pointer">Drop the prescreen PDF here, or click to pick it</div>' +
      '<input type="file" id="chot-np-f" accept="application/pdf" style="display:none">' +
      '<div id="chot-np-m" style="margin:10px 0;color:#555;font-size:14px">The VOB is used for name, date of birth, address and insurance. The prescreen is used for everything else.</div>' +
      '<button type="button" id="chot-np-go" style="' + btnCss + '">Check and review</button>');
    var drop = $id('chot-np-d'), file = $id('chot-np-f');
    drop.onclick = function () { file.click(); };
    drop.ondragover = function (e) { e.preventDefault(); drop.style.background = '#f0fdfa'; };
    drop.ondragleave = function () { drop.style.background = ''; };
    drop.ondrop = function (e) { e.preventDefault(); drop.style.background = ''; if (e.dataTransfer.files[0]) readPdf(e.dataTransfer.files[0]); };
    file.onchange = function () { if (file.files[0]) readPdf(file.files[0]); };
    $id('chot-np-go').onclick = function () { review(false); };
    if (resume) pickUp(resume === 'back');
  }
  // 0.5.0: puts back what was kept: the VOB paste, the prescreen (read from the PDF before, or pasted), the screen.
  function pickUp(quiet) {
    var b = $id('chot-np'), x = DRAFT.extra('np');
    DRAFT.extra('np', { saving: false });
    DRAFT.restore(b, 'np', function (k) { return k === 'chot-np-v'; });
    var drop = $id('chot-np-d');
    if (drop && x.pre) {
      state.pre = x.pre;
      drop.textContent = 'Prescreen kept from before: ' + (x.pre.name || '(no name)') + ', screened by ' + (x.pre.screenedBy || '?') + '. Drop the PDF again only if this is the wrong one.';
      drop.style.borderStyle = 'solid';
    } else if (drop && (DRAFT.read('np') || { v: {} }).v['chot-np-t']) {
      pdfFallback();
      DRAFT.restore(b, 'np', function (k) { return k === 'chot-np-t'; });
      state.pre = parsePrescreen(textToLines($id('chot-np-t').value));
    }
    if (quiet) return; // Back from the review screen: the paste is simply still there
    var n = document.createElement('div');
    n.style.cssText = 'margin:8px 0;padding:8px 10px;border-radius:8px;background:#fef9c3;border:1px solid #ca8a04;color:#713f12;font-size:14px';
    n.textContent = 'Your unfinished New patient came back. Check it, then click Check and review. Your changes on the next screen come back too.';
    var go = $id('chot-np-go'); if (go) go.parentNode.insertBefore(n, go);
  }
  function pdfFallback() {
    var drop = $id('chot-np-d'); if (!drop) return;
    drop.innerHTML = 'Couldn\'t read that file as a prescreen. Open the PDF in Chrome, press Ctrl+A then Ctrl+C, and paste it here instead:<textarea id="chot-np-t" rows="3" style="width:100%;margin-top:8px"></textarea>';
    $id('chot-np-t').oninput = function () { state.pre = parsePrescreen(textToLines($id('chot-np-t').value)); };
  }
  async function readPdf(f) {
    var drop = $id('chot-np-d');
    drop.textContent = 'Reading ' + f.name + '...';
    try {
      var buf = new Uint8Array(await f.arrayBuffer());
      var inflate = async function (u) { var ds = new DecompressionStream('deflate'); var out = new Response(new Blob([u]).stream().pipeThrough(ds)); return new Uint8Array(await out.arrayBuffer()); };
      var lines = await pdfText(buf, inflate);
      state.pre = parsePrescreen(lines);
      if (!state.pre.name && !state.pre.screenedBy) throw new Error('not a prescreen');
      drop.textContent = 'Prescreen read: ' + (state.pre.name || '(no name)') + ', screened by ' + (state.pre.screenedBy || '?') + '.';
      drop.style.borderStyle = 'solid';
      DRAFT.extra('np', { pre: state.pre }); // 0.5.0: kept for this tab, so a closed box doesn't need the PDF again
    } catch (e) {
      state.pre = null;
      DRAFT.extra('np', { pre: null });
      pdfFallback();
    }
  }

  // Looks for someone with this name on the census and among the open inquiries. Reads only.
  async function findDups(first, last) {
    var dups = [];
    var t = document.querySelector('meta[name="csrf-token"]').content;
    var post = async function (u, o) { var b = new URLSearchParams(Object.assign({ _token: t }, o)); var r = await chotFetch(u, { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-TOKEN': t, 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json' }, body: b }); return r.json(); };
    var strip = function (s) { return String(s == null ? '' : s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); };
    var cen = await post('/home/census', { draw: 1, start: 0, length: 2000, 'programfilter[]': 0 });
    var inq = await post('/home/inquirys', { draw: 1, start: 0, length: 1000 });
    var L = last.toLowerCase(), F = first.toLowerCase();
    (cen.data || []).forEach(function (r) { var s = strip(r.lnamefname || r.name).toLowerCase(); if (s.indexOf(L) > -1 && s.indexOf(F.slice(0, 3)) > -1) dups.push('On the census: ' + strip(r.lnamefname || r.name) + ' (MRN ' + strip(r.mrn) + ', ' + strip(r.pgmname) + ')'); });
    (inq.data || []).forEach(function (r) { var s = strip(r.fnamelname || r.name).toLowerCase(); if (s.indexOf(L) > -1 && s.indexOf(F.slice(0, 3)) > -1) dups.push('Open inquiry: ' + strip(r.fnamelname || r.name) + ' (inquiry ' + r.id + ')'); });
    return dups;
  }
  var dupBox = function (dups) { return '<div style="background:#fef2f2;border:2px solid #b91c1c;border-radius:8px;padding:10px;margin:8px 0"><b>This person may already be in LightningStep:</b><br>' + dups.map(esc).join('<br>') + '<br><label><input type="checkbox" id="chot-np-dupok"> I checked. This is a different person.</label></div>'; };

  // blank: true only from "I have no VOB message yet" on the Outpatient screen (an empty form).
  async function review(blank) {
    var op = state.mode === 'OP';
    blank = op && blank === true;
    var v = parseVob(blank ? '' : $id('chot-np-v').value);
    state.vobText = blank ? '' : $id('chot-np-v').value; // 0.5.0: which paste this review screen is for (DRAFT)
    var m = $id('chot-np-m');
    if (!blank && (!v.name || !v.dob)) { m.innerHTML = '<span style="color:#b91c1c">The VOB paste needs at least NAME and DOB lines. Copy the whole VOB ' + (op ? 'message from Teams. If there is no VOB yet, click "I have no VOB message yet".' : 'reply from Teams.') + '</span>'; return; }
    // Outpatient has no prescreen: nothing is taken from one, even if one was read before she picked Outpatient.
    var pre = op ? {} : (state.pre || {});
    var nm = v.name.split(/\s+/);
    var first = tc(nm[0]), last = tc(nm[nm.length - 1]);
    var demo = /^demo$/i.test(first);
    // Outpatient with no insurance line to go by (no VOB yet, or a VOB without one): she picks the insurance from
    // the contract list on the review screen. A VOB that names a plan still goes through the contract map.
    var pickIns = op && !(v.insurance || v.plan || v.planType);
    var c = pickIns ? { id: '', name: '', program: '', flags: [] } : pickContract(v, demo);
    // Program by insurance: Medicaid Arkansas goes to IOP, every other payer to PHP.
    // A VOB or prescreen that asks for anything other than IOP or PHP stops here.
    // Outpatient: the program is fixed, so neither "Program wanted" nor the rule is looked at.
    var pr = op ? { program: 'OP', reason: '', stop: '', note: '' } : programRule(c, v, pre);
    var stop = [c.stop, pr.stop].filter(Boolean).join(' ');
    if (!op && pr.stop && /out[\s-]*patient|\bop\b/i.test(String(v.program || '') + ' ' + String(pre.program || ''))) stop += ' If this person is coming to Outpatient, click New patient again and pick Outpatient.';
    // The Medicaid note talks about the IOP and PHP rule. For Outpatient only the payer part of it applies.
    if (op) c.flags = c.flags.map(function (x) { return x.replace('the payer and program change (PHP)', 'the payer changes'); });
    var warn = [];
    if (!op) {
      if (!state.pre) warn.push('No prescreen was read. Gender, allergies and referral source must be filled in below.');
      if (pre.name && pre.name.toLowerCase().replace(/[^a-z]/g, '').indexOf(last.toLowerCase().replace(/[^a-z]/g, '')) < 0) warn.push('The prescreen name (' + pre.name + ') doesn\'t match the VOB. The VOB spelling is used.');
      if (pre.dob && isoDate(pre.dob) && isoDate(pre.dob) !== isoDate(v.dob)) warn.push('The prescreen date of birth doesn\'t match the VOB. The VOB date is used.');
    }
    if (/yes/i.test(v.authReq)) warn.push('The VOB says authorization is required. Get it before services.');
    c.flags.forEach(function (f) { warn.push(f); });
    if (pr.note) warn.push(pr.note);
    // The insurance is saved as Verified only when the VOB has a DATE VERIFIED line with a date (0.2.0).
    if (blank) warn.push('No VOB message yet: every box starts empty, and the insurance will be saved as NOT verified. When the VOB is done, click Verify insurance on the chart.');
    else if (!v.verified) warn.push('The VOB has no DATE VERIFIED line with a date (like DATE VERIFIED: 12/01/2026). The insurance will be saved as NOT verified.');
    // duplicate check (census and open inquiries, by name)
    m.textContent = 'Checking for an existing record...';
    var dups = [];
    if (first && last) {
      try { dups = await findDups(first, last); }
      catch (e) { warn.push('Couldn\'t check the census for a duplicate. LightningStep will still check on save.'); }
    }
    var now = CT();
    var gender = pre.gender || '';
    // Outpatient starts at NKDA (there is no prescreen to say). She asks the patient and changes it if needed.
    var allergies = op ? 'NKDA' : (/^\s*no\b/i.test(pre.allergiesYN || '') ? 'NKDA' : (pre.allergies || ''));
    state.data = { first: first, last: last, demo: demo, v: v, pre: pre, contract: c, op: op, blank: blank, pickIns: pickIns };
    state.ref = null; // 0.3.0: the saved referral source she picks below, { id, org, label }
    var row = function (label, html) { return '<tr><td style="padding:4px 8px 4px 0;color:#555;white-space:nowrap;vertical-align:top">' + label + '</td><td style="padding:4px 0">' + html + '</td></tr>'; };
    var inp = function (id, val, w) { return '<input id="' + id + '" value="' + esc(val) + '" style="width:' + (w || '100%') + ';box-sizing:border-box;padding:5px;border:1px solid #bbb;border-radius:6px">'; };
    var dupHtml = dups.length ? dupBox(dups) : '';
    var stopHtml = stop ? '<div style="background:#fef2f2;border:2px solid #b91c1c;border-radius:8px;padding:10px;margin:8px 0"><b>Stopped:</b> ' + esc(stop) + '</div>' : '';
    var verLine = '<div style="color:#555;font-size:12px">' + (v.verified ? 'Verified ' + esc(v.verified) + ' (from the VOB). It will be saved as Verified.' : 'No verified date. It will be saved as NOT verified.') + '</div>';
    var insRow = pickIns
      ? '<select id="chot-npf-ins" style="padding:5px"><option value="">Pick one</option>' + CONTRACTS.map(function (x) { return '<option value="' + x[0] + '">' + esc(x[1]) + '</option>'; }).join('') + '</select> <span style="color:#555">No insurance was read from a VOB. Pick the one on the card. If it is not in this list, ask Mendy.</span>' + verLine
      : (c.stop ? '<b style="color:#b91c1c">Not set</b>' : '<b>' + esc(c.name) + '</b> (contract ' + c.id + ') <span style="color:#555">from the VOB: ' + esc(v.insurance) + (v.plan ? ', ' + esc(v.plan) : '') + '</span>' + verLine);
    var demoNote = demo ? ' <b style="color:#0f766e">(test patient: it stops before the admission)</b>' : '';
    var progRow = op
      ? '<b>' + OP_LABEL + '</b><input type="hidden" id="chot-npf-prog" value="OP">' + demoNote + '<div style="color:#555">Outpatient goes to the OP program. The insurance rule for IOP and PHP does not apply.</div>'
      : '<select id="chot-npf-prog" style="padding:5px"><option value="IOP"' + (pr.program === 'IOP' ? ' selected' : '') + '>IOP</option><option value="PHP"' + (pr.program === 'PHP' ? ' selected' : '') + '>PHP</option></select> <span style="color:#555">' + esc(pr.reason) + (pre.program ? ' The prescreen asked for: ' + esc(pre.program) + '.' : '') + (v.program ? ' The VOB asked for: ' + esc(v.program) + '.' : '') + '</span>' + demoNote;
    box('<div id="chot-np-dup">' + dupHtml + '</div>' + stopHtml +
      (warn.length ? '<div style="background:#fffbeb;border:1px solid #d97706;border-radius:8px;padding:8px 10px;margin:8px 0;font-size:14px">' + warn.map(function (w) { return '&bull; ' + esc(w); }).join('<br>') + '</div>' : '') +
      '<p style="margin:6px 0;font-size:14px;color:#555">Check everything. Fix anything here. ' + (practiceOn() ? 'Practice mode is on, so nothing will be saved.' : 'Nothing is saved until you click <b>Save to LightningStep</b>.') + '</p>' +
      '<table style="width:100%;border-collapse:collapse;font-size:14px">' +
      row('First name', inp('chot-npf-first', first)) + row('Last name', inp('chot-npf-last', last)) +
      row('Date of birth', '<input id="chot-npf-dob" type="date" value="' + esc(isoDate(v.dob)) + '" style="padding:5px">') +
      row('Gender', '<select id="chot-npf-gender" style="padding:5px"><option value="">Pick one</option><option value="F"' + (gender === 'F' ? ' selected' : '') + '>Female</option><option value="M"' + (gender === 'M' ? ' selected' : '') + '>Male</option></select>' + (gender ? ' <span style="color:#555">(from the prescreen housing answer)</span>' : '')) +
      row('Phone', inp('chot-npf-phone', (v.phone || pre.phone || '').replace(/[^\d]/g, ''), '160px')) +
      row('Street', inp('chot-npf-street', v.street || '') +
        '<div style="margin-top:4px;font-size:12px;color:#555"><button type="button" id="chot-npf-unity" style="padding:3px 10px;border-radius:6px;border:1px solid #0f766e;background:#fff;color:#0f766e;font-weight:600;cursor:pointer">Unity Living</button> ' +
        (v.street ? '' : '<b id="chot-npf-noaddr" style="color:#b45309">' + (v.address ? 'Couldn\'t read the VOB address. Type it in: ' + esc(v.address) + '.' : 'No address on the VOB.') + '</b> ') + 'Claims can\'t go out without an address. No home and moving into Unity Living? Click Unity Living. Otherwise ask the patient.' +
        (/\b(yes|male|female)\b/i.test(String(pre.housing || '')) && !v.street ? ' The prescreen says Unity Living housing.' : '') + '</div>') +
      row('City, state, ZIP', inp('chot-npf-city', v.city || '', '45%') + ' ' + inp('chot-npf-state', v.state || 'AR', '60px') + ' ' + inp('chot-npf-zip', v.zip || '', '90px')) +
      row('Insurance', insRow) +
      row(c.id === '43' ? 'Medicaid ID' : 'Member ID', inp('chot-npf-member', c.id === '43' ? (v.medicaidId || v.memberId) : (v.memberId || v.medicaidId), '220px')) +
      row('Group number', inp('chot-npf-group', v.group || '', '220px')) +
      row('Effective date', '<input id="chot-npf-eff" type="date" value="' + esc(isoDate(v.effective)) + '" style="padding:5px">') +
      row('Authorization needed', '<select id="chot-npf-auth" style="padding:5px"><option' + (/yes/i.test(v.authReq) ? ' selected' : '') + '>Yes</option><option' + (/yes/i.test(v.authReq) ? '' : ' selected') + '>No</option></select>') +
      row('Program', progRow + (op ? '' : '<div id="chot-npf-progwarn" style="display:none;background:#fef2f2;border:2px solid #b91c1c;border-radius:8px;padding:8px;margin-top:6px"></div>')) +
      row('Admission', '<input id="chot-npf-adate" type="date" value="' + now.date + '" style="padding:5px"> <input id="chot-npf-atime" type="time" value="' + now.time + '" style="padding:5px"> <span style="color:#555">Can\'t be changed after saving.</span>') +
      row('Allergies', inp('chot-npf-allergy', allergies) + '<div style="color:#555;font-size:12px">Type NKDA for no known allergies, or list them with commas between. Each one is saved as a medication allergy with reaction "Unknown". Fix the type and reaction on the chart if you know them.' + (op ? ' NKDA is filled in to start: ask the patient, and change it if there are allergies.' : '') + '</div>') +
      row('How they heard about us', '<select id="chot-npf-howhear" style="padding:5px"><option value="">Pick one</option>' + HOWHEAR.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '</select>') +
      row('Referral source', inp('chot-npf-ref', pre.referral || '') +
        '<div style="color:#555;font-size:12px">' + (op ? 'Who sent this person to us, in your words.' : 'From the prescreen.') + ' It goes in the inquiry note.</div>' +
        '<div style="display:flex;gap:6px;margin-top:6px"><input id="chot-npf-rsq" value="' + esc(String(pre.referral || '').slice(0, 40)) + '" placeholder="Find it in LightningStep: a name or a place" style="flex:1;box-sizing:border-box;padding:5px;border:1px solid #bbb;border-radius:6px">' +
        '<button type="button" id="chot-npf-rsgo" style="padding:5px 12px;border-radius:6px;border:1px solid #0f766e;background:#fff;color:#0f766e;font-weight:600;cursor:pointer">Find</button></div>' +
        '<div id="chot-npf-rspick" style="margin-top:6px;font-size:13px"></div><div id="chot-npf-rslist" style="margin-top:4px;font-size:13px"></div>' +
        '<div style="color:#555;font-size:12px">Pick one, and LightningStep links this patient to that referral source (person or place). If it is not in the list, leave it. The words above still go in the note.</div>') +
      row(op ? 'Entered by' : 'Screened by', inp('chot-npf-screen', pre.screenedBy || '') + (op ? '<div style="color:#555;font-size:12px">Your own first and last name. It goes on the inquiry as the caller.</div>' : '')) +
      row('Emergency contact', inp('chot-npf-ecname', '', '45%') + ' ' + inp('chot-npf-ecrel', '', '25%') + ' ' + inp('chot-npf-ecphone', '', '25%') + '<div style="color:#555;font-size:12px">Name, relationship, phone. Leave blank if you don\'t have one yet.</div>') +
      '</table>' +
      '<div id="chot-np-m" style="margin:10px 0;font-size:14px"></div>' +
      '<button type="button" id="chot-np-back" style="padding:9px 14px;border-radius:8px;border:1px solid #999;background:#fff;cursor:pointer">Back</button> ' +
      (stop ? '' : '<button type="button" id="chot-np-run" style="' + btnCss + '">' + (practiceOn() ? 'Practice run (saves nothing)' : 'Save to LightningStep') + '</button>'));
    $id('chot-np-back').onclick = function () { paste(state.mode, 'back'); };
    // 0.5.1: picking the other program than CrossHope's insurance rule needs a red warning and a tick.
    state.data.ruleProg = op ? '' : pr.program;
    var progWarn = function () {
      var sel = $id('chot-npf-prog'), wb = $id('chot-npf-progwarn');
      if (!sel || !wb || op) return;
      var want = state.data.ruleProg, off = want && sel.value !== want;
      wb.style.display = off ? 'block' : 'none';
      if (off && !$id('chot-npf-progok')) wb.innerHTML = '<b>' + esc(c.name || 'This insurance') + ' goes to ' + want + '. You picked ' + esc(sel.value) + '.</b> Only do this if Mendy said so.<br><label><input type="checkbox" id="chot-npf-progok"> Mendy OK\'d ' + esc(sel.value) + ' for this patient.</label>';
      if (!off) wb.innerHTML = '';
    };
    if ($id('chot-npf-prog') && !op) { $id('chot-npf-prog').addEventListener('change', progWarn); }
    wireReferral();
    // 0.9.0: Unity Living fills the house address (Mendy, 30 Dec 2026).
    var uni = $id('chot-npf-unity');
    if (uni) uni.addEventListener('click', function () {
      var set = function (id, val) { var el = $id(id); if (el) { el.value = val; el.dispatchEvent(new Event('input', { bubbles: true })); } };
      var na = $id('chot-npf-noaddr'); if (na) na.style.display = 'none';
      set('chot-npf-street', UNITY_ADDR.street); set('chot-npf-city', UNITY_ADDR.city); set('chot-npf-state', UNITY_ADDR.state); set('chot-npf-zip', UNITY_ADDR.zip);
    });
    // 0.5.0: her changes on this screen are kept. They come back here only for the same VOB paste: a different
    // paste drops them, so one person's changes never land on another person.
    var sig = (blank ? 'blank|' : '') + String(state.vobText || '').replace(/\s+/g, ' ').trim();
    var kx = DRAFT.extra('np');
    if (kx.sig === sig) {
      if (kx.ref && !state.ref) { state.ref = kx.ref; wireReferral(); }
      DRAFT.restore($id('chot-np'), 'np', function (k) { return k.indexOf('chot-npf-') === 0; });
    } else { DRAFT.forget('np', function (k) { return k.indexOf('chot-npf-') === 0; }); DRAFT.extra('np', { sig: sig, ref: null }); }
    progWarn(); // 0.5.1: a kept program choice that goes against the rule shows its warning again
    if ($id('chot-np-run')) $id('chot-np-run').onclick = async function () {
      if (state.running || state.checking) return;
      // No VOB: the name is typed on this screen, so the look for an existing record happens now, and again
      // when the name has been changed since the last look.
      if (blank) {
        var f1 = tc(($id('chot-npf-first').value || '').trim()), l1 = tc(($id('chot-npf-last').value || '').trim());
        if (f1 && l1 && state.dupFor !== f1 + '|' + l1) {
          state.checking = true; $id('chot-np-m').textContent = 'Checking for an existing record...';
          try { dups = await findDups(f1, l1); } catch (e) { dups = []; }
          state.checking = false;
          if (!$id('chot-np-m') || !$id('chot-np-dup')) return; // the box was closed while it looked
          state.dupFor = f1 + '|' + l1; $id('chot-np-m').textContent = '';
          $id('chot-np-dup').innerHTML = dups.length ? dupBox(dups) : '';
        }
      }
      if (dups.length && !($id('chot-np-dupok') && $id('chot-np-dupok').checked)) { $id('chot-np-m').innerHTML = '<span style="color:#b91c1c">Tick the box in the red section first, or close this and open the existing record.</span>'; return; }
      run();
    };
  }

  // ----- 0.3.0: the referral source search on the review screen -----
  // The same read the New Inquiry page makes when you type in its referral search (POST /cm/searchcmperson,
  // src icereferralsearch; seen 6 Dec 2026). Each answer is a saved person (id, fname, lname, org_id, orgname) or a
  // place with no person (fname and lname empty; its id is the place's id). The New Inquiry page turns each answer
  // into a button: value = the person's id (0 for a place), data-org_id = the place's id. The run presses that same
  // button inside the hidden frame (see refSource below), so LightningStep fills its own referral boxes.
  function refPick(item) {
    var person = !!(String(item.fname || '').trim() || String(item.lname || '').trim());
    var orgId = person ? String(item.org_idd || item.org_id || '') : String(item.id || '');
    var nm = person ? (String(item.fname || '') + ' ' + String(item.lname || '')).replace(/\s+/g, ' ').trim() : '';
    var org = String(item.orgname || '').trim();
    return { id: person ? String(item.id) : '0', org: orgId && orgId !== '0' ? orgId : '', label: person ? nm + (org ? ', ' + org : '') : (org || 'a place') + ' (the place, no person)' };
  }
  async function refSearch(q) {
    var t = document.querySelector('meta[name="csrf-token"]').content;
    var r = await chotFetch('/cm/searchcmperson', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-TOKEN': t, 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json' }, body: new URLSearchParams({ src: 'icereferralsearch', query: q, _token: t }) });
    var j = await r.json();
    return Array.isArray(j) ? j : [];
  }
  function wireReferral() {
    var go = $id('chot-npf-rsgo'), q = $id('chot-npf-rsq'), list = $id('chot-npf-rslist'), pick = $id('chot-npf-rspick');
    if (!go || !q) return;
    var showPick = function () {
      if (!state.ref) { pick.innerHTML = ''; return; }
      pick.innerHTML = '<span style="background:#f0fdfa;border:1px solid #0f766e;border-radius:6px;padding:3px 8px">Picked: <b>' + esc(state.ref.label) + '</b></span> <button type="button" id="chot-npf-rsclear" style="' + linkCss + ';font-size:13px">Remove</button>';
      $id('chot-npf-rsclear').onclick = function () { state.ref = null; DRAFT.extra('np', { ref: null }); showPick(); };
    };
    var find = async function () {
      var text = q.value.trim();
      if (text.length < 2) { list.innerHTML = '<span style="color:#b91c1c">Type at least 2 letters.</span>'; return; }
      list.textContent = 'Looking...';
      var items;
      try { items = await refSearch(text); } catch (e) { list.innerHTML = '<span style="color:#b91c1c">The search did not work. Try again, or leave the referral source empty.</span>'; return; }
      if (!$id('chot-npf-rslist')) return; // the box was closed
      if (!items.length) { list.innerHTML = 'Nothing found for "' + esc(text) + '". Try a shorter word, or leave it empty.'; return; }
      var picks = items.slice(0, 15).map(refPick);
      list.innerHTML = (items.length > 15 ? '<div style="color:#555">The first 15 of ' + items.length + '. Type more to narrow it.</div>' : '') +
        picks.map(function (x, n) { return '<button type="button" data-n="' + n + '" style="display:block;width:100%;text-align:left;margin:2px 0;padding:4px 8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;cursor:pointer">' + esc(x.label) + '</button>'; }).join('');
      [].forEach.call(list.querySelectorAll('button[data-n]'), function (b) { b.onclick = function () { state.ref = picks[+b.getAttribute('data-n')]; DRAFT.extra('np', { ref: state.ref }); list.innerHTML = ''; showPick(); }; });
    };
    go.onclick = find;
    q.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); find(); } };
    showPick();
  }

  // ----- the run -----
  function frame(url, step, names) {
    return new Promise(function (res, rej) {
      try { guardOpen(url, step, names); } catch (e) { rej(e); return; }
      var f = document.createElement('iframe');
      f.style.cssText = 'position:fixed;left:-4000px;top:0;width:1280px;height:1000px;border:0';
      var t = setTimeout(function () { rej(new Error('LightningStep didn\'t load ' + url)); }, 60000);
      f.onload = function () { clearTimeout(t); res(f); };
      f.src = url; document.body.appendChild(f);
    });
  }
  function waitUrl(f, re, ms) {
    return new Promise(function (res, rej) {
      var end = Date.now() + (ms || 60000);
      (function poll() {
        var u = ''; try { u = f.contentWindow.location.pathname + f.contentWindow.location.search; } catch (e) {}
        var mm = u.match(re); if (mm) { setTimeout(function () { res(mm); }, 800); return; }
        if (Date.now() > end) { rej(new Error('Save didn\'t finish (page: ' + u + ')')); return; }
        setTimeout(poll, 400);
      })();
    });
  }
  async function idle(w, ms) { var end = Date.now() + (ms || 15000); await sleep(300); while (Date.now() < end && w.jQuery && w.jQuery.active > 0) await sleep(250); await sleep(300); }
  function setv(w, sel, val, root) {
    var $ = w.jQuery; var el = root ? $(root).find(sel) : $(sel);
    if (!el.length) throw new Error('missing field ' + sel);
    el.val(val).trigger('input').trigger('change').trigger('blur');
    return el.val();
  }
  // 0.3.0: the referral source on the New Inquiry page, filled by the page's own code. It presses the same kind of
  // button the page's referral search makes (class getrefsrc, value = person id or 0, data-org_id = the place), so
  // the page's own click code reads the source (POST /refsrc/getrefsrc, a read) and fills its referral boxes, and
  // sets #refsrcset to "yes" when it is done (seen in the page's code 6 Dec 2026).
  async function refSource(w, rs) {
    var d = w.document, $ = w.jQuery;
    if (!d.querySelector('#rsperson_id') || !d.querySelector('#refsrcset')) throw new Error('The New Inquiry page has no referral source boxes. Nothing was saved. Tell Mendy.');
    var b = d.createElement('button'); b.type = 'button'; b.className = 'getrefsrc'; b.style.display = 'none';
    b.value = rs.id; b.setAttribute('data-org_id', rs.org || '0');
    d.body.appendChild(b);
    try {
      $(b).trigger('click');
      for (var k = 0; k < 40 && String($('#refsrcset').val()) !== 'yes'; k++) await sleep(300);
    } finally { b.remove(); }
    if (String($('#refsrcset').val()) !== 'yes') throw new Error('The referral source did not load on the New Inquiry page. Nothing was saved. Try again, or remove the referral source.');
    await idle(w);
  }
  // Seen live (6 Dec 2026): when Primary is picked on the payer page and the chart already has a Primary, LightningStep
  // shows an information pop-up, "Warning: This priority already exists with a different payor.", with one button, OK.
  // It comes after its own lookup (POST /payor/preparepriorityplan), so it can show a second or two late. Until OK is
  // clicked, Save does nothing. OK saves nothing by itself.
  function popupNo(w) {
    var d = w.document; var p = d.querySelector('.swal2-popup');
    if (p && getComputedStyle(p).display !== 'none') { var b = p.querySelector('.swal2-cancel') || p.querySelector('.swal2-deny'); if (b && getComputedStyle(b).display !== 'none') { b.click(); return true; } }
    return false;
  }

  // ----- the payer step (New patient step 2, and the Insurance button's step 1) -----
  // Opens LightningStep's New Payer page for this inquiry and episode in a hidden frame, fills it, checks the
  // form, saves it, and waits until the new payer shows in the inquiry's payer list. Gives back the new payer's id.
  // These are the same lines New patient ran in 0.1, moved into one function so Insurance runs the same step.
  // who: the step's name for the practice guard ("New patient 2", "Insurance 1").
  // p: { inquiry, episode, contractId, member, eff, group, auth, verified, result, rep, callRef, person }
  //   verified: the DATE VERIFIED as it stands in the VOB, or '' when there is none. With a date the payer is
  //             saved as Verified. With none it is saved as NOT verified (Status "Pending").
  //   result:   the one-line verification result. 0.2.1: it goes in full in Additional Information (`note`),
  //             with "NOT VERIFIED YET." in front when there is no date. LightningStep keeps only 50 characters
  //             of the Status Note (seen live 6 Dec 2026: "...by Test only, call r"), so a verified payer's
  //             Status Note is a short line that points to Additional Information.
  //   rep, callRef: the VOB's INSURANCE REP and CALL REF #, written to Representative Name and Reference Number.
  //   person:   Insurance only: { name, dob } from the VOB. LightningStep copies the patient's own name and date
  //             of birth into the insured boxes when "Self" is picked. They must agree with the VOB, or it stops
  //             before anything is clicked.
  // hold: when given, hold.pressed turns true once a LightningStep button has really been clicked (the priority
  //       pop-up's OK, or Save). From then on the caller must look at the chart before it says anything.
  // PAYER_FIELDS is what practice mode writes down: the fields the lines below set.
  var PAYER_FIELDS = ['#insreltoclient', '#fundingsrc', '#mccontract_id', '#planpriority', '#policyhomestate', '#memberidnumber', '#dateeffective', '#groupnumber', '#contractyn', '#eligibleyn', '#preauthyn', '#groupnumreq', '#labyn', '#otherpayoryn', '#vstatus', 'isverified', '#verifyresult', 'note', 'repname', 'refnumber'];
  // The Status Note for a verified payer (0.2.1). LightningStep keeps 50 characters of it.
  function statusLine(d) { var s1 = 'Verified ' + d + '; see Additional Information'; return s1.length <= 50 ? s1 : ('Verified ' + d + '; see note').slice(0, 50); }
  async function payerStep(who, p, hold) {
    var fr = await frame('/payor/create/' + p.inquiry + '/' + p.episode, who + ': open the New Payer page and save the insurance', PAYER_FIELDS);
    try {
      var w = fr.contentWindow; await idle(w);
      var $ = w.jQuery;
      var frm = [].find.call(w.document.forms, function (x) { return /\/payor$/.test(x.getAttribute('action') || ''); });
      if (!frm) throw new Error('No payer form');
      $('#collapseOne,#collapseThree,#bvf').collapse('show');
      setv(w, '#insreltoclient', 'Self', frm); for (var k4 = 0; k4 < 25 && !$('#insfname').val(); k4++) await sleep(300);
      if (p.person) {
        // TODO(live): `insdob` is known to be filled (New patient checks that it is not empty), but how its date
        // is written (YYYY-MM-DD or MM/DD/YYYY) was not seen, and neither was the last name box (taken to be
        // `inslname`). A date in another shape, or no `inslname`, means "can't compare", not "different person".
        // On a demo chart, run Insurance with a VOB whose DOB is one day off: it must stop here in red.
        var pf0 = new FormData(frm), g0 = function (k0) { return String(pf0.get(k0) || '').trim(); };
        var same = samePerson(p.person, { name: g0('inslname') ? g0('insfname') + ' ' + g0('inslname') : '', dob: g0('insdob') });
        if (same.name === false || same.dob === false) { var other = new Error('This VOB is for a different person.'); other.otherPerson = true; throw other; }
      }
      setv(w, '#fundingsrc', 'Insurance', frm); await sleep(900);
      setv(w, '#mccontract_id', p.contractId, frm); for (var k5 = 0; k5 < 30 && !($('#payorname').val() && $.active === 0); k5++) await sleep(300); await sleep(600);
      setv(w, '#planpriority', '1', frm); await sleep(500);
      // Seen live (night of 5 to 6 Dec 2026, a chart that already had a Primary payer): the pop-up described above
      // popupNo() shows, and OK is the right answer. When the new Primary is then saved, LightningStep itself
      // moves the old Primary to Secondary (stored afterwards: priority 2). prioOk() clicks OK when that pop-up
      // is open. It can show late, so it is waited for here and looked for again while the save is awaited.
      var prioOk = function () { var sw = w.document.querySelector('.swal2-popup'); if (sw && getComputedStyle(sw).display !== 'none' && /priority already exists/i.test(sw.textContent || '')) { var cf = sw.querySelector('.swal2-confirm'); if (cf) { press(cf, who + ': confirm the priority pop-up', frm); if (hold) hold.pressed = true; return true; } } return false; };
      for (var k8 = 0; k8 < 24; k8++) { await sleep(300); if (prioOk()) { await sleep(700); break; } if (k8 > 7 && $.active === 0 && !w.document.querySelector('.swal2-popup')) break; }
      setv(w, '#policyhomestate', 'AR', frm);
      $('#memberidnumber').val(p.member).trigger('input').trigger('change').trigger('blur');
      setv(w, '#dateeffective', p.eff, frm);
      if (p.group && frm.querySelector('#groupnumber')) $(frm).find('#groupnumber').val(p.group).trigger('change');
      var o = function (n, val) { var el = frm.querySelector('#' + n); if (el) $(el).val(val).trigger('change'); };
      o('contractyn', 'Yes'); o('eligibleyn', 'Yes'); o('preauthyn', p.auth); o('groupnumreq', p.group ? 'Yes' : 'No'); o('labyn', 'Yes'); o('otherpayoryn', 'No');
      var iv = frm.querySelector('[name=isverified][type=checkbox]');
      // 0.2.1: Additional Information (seen on the payer page 6 Dec 2026: textarea name="note", and
      // Representative Name "repname" and Reference Number "refnumber" in the same form).
      var nt = frm.querySelector('textarea[name="note"]');
      var fullNote = p.result ? (p.verified ? '' : 'NOT VERIFIED YET. ') + p.result : '';
      if (p.verified) {
        $(frm.querySelector('select#vstatus')).val('Verified').trigger('change');
        if (iv && !iv.checked) iv.click();
        // Without the Additional Information box the whole line goes in the Status Note, as in 0.2.0.
        setv(w, '#verifyresult', nt && fullNote ? statusLine(p.verified) : p.result, frm);
      } else {
        // Not verified: the "verified" box is left unticked and no status note is written. The status
        // pick-list is set to "Pending".
        // Run live (6 Dec 2026, evening, a Demo patient, Insurance with no DATE VERIFIED): "Pending" is a
        // choice in select#vstatus, and the payer was stored with Status Pending, Verified unticked and the
        // Status Note blank. Chart check then said "is not marked Verified".
        var vs = frm.querySelector('select#vstatus');
        var pend = vs ? [].filter.call(vs.options, function (x) { return /^pending$/i.test(String(x.value).trim()) || /^pending$/i.test(String(x.text).trim()); })[0] : null;
        if (pend) $(vs).val(pend.value).trigger('change');
      }
      if (nt && fullNote) $(nt).val(fullNote).trigger('input').trigger('change');
      var rn = frm.querySelector('[name="repname"]'); if (rn && p.rep) $(rn).val(p.rep).trigger('change');
      var rf = frm.querySelector('[name="refnumber"]'); if (rf && p.callRef) $(rf).val(p.callRef).trigger('change');
      var sober = frm.querySelector('[name=issoberliving]'); if (sober && sober.checked) sober.click();
      await sleep(600);
      var pfd = new FormData(frm), pg = function (k6) { return (pfd.get(k6) || '').trim(); };
      var pbad = [];
      if (pg('mccontract_id') !== p.contractId) pbad.push('contract'); if (pg('planpriority') !== '1') pbad.push('priority');
      if (pg('memberidnumber') !== p.member) pbad.push('member id'); if (pg('insreltoclient') !== 'Self') pbad.push('relationship');
      if (!pg('insdob')) pbad.push('insured date of birth'); if (pfd.has('issoberliving')) pbad.push('sober living');
      if (!p.verified && iv && iv.checked) pbad.push('verified box is ticked');
      if (nt && fullNote && pg('note') !== fullNote.trim()) pbad.push('additional information');
      if (pbad.length) throw new Error('Payer form check failed: ' + pbad.join(', '));
      var payList = async function () { var ph = await (await chotFetch('/inquiry/show/' + p.inquiry + '?section=payors', { credentials: 'same-origin' })).text(); return (ph.match(/\/payor\/(\d+)\/edit/g) || []).map(function (x) { return x.match(/\d+/)[0]; }); };
      var p0 = await payList();
      press(frm.querySelector('.SavePayor'), who + ': save the insurance', frm);
      if (hold) hold.pressed = true;
      var newPayer = null;
      for (var k7 = 0; k7 < 60 && !newPayer; k7++) { await sleep(700); prioOk(); popupNo(w); var p1 = await payList(); newPayer = p1.filter(function (x) { return p0.indexOf(x) < 0; })[0] || null; }
      if (!newPayer) throw new Error('The insurance didn\'t save. Check the Payers tab before trying again.');
      return newPayer;
    } finally { try { fr.remove(); } catch (x) {} }
  }

  // Unity Living, the recovery house most CrossHope clients with no home move into. One address, no unit.
  var UNITY_ADDR = { street: '901 E 29th Ave', city: 'Pine Bluff', state: 'AR', zip: '71601' };

  async function run() {
    var D = state.data, op = !!D.op, g = function (id) { return ($id(id).value || '').trim(); };
    var f = {
      first: tc(g('chot-npf-first')), last: tc(g('chot-npf-last')), dob: g('chot-npf-dob'), gender: g('chot-npf-gender'), phone: g('chot-npf-phone').replace(/\D/g, ''),
      street: g('chot-npf-street'), city: g('chot-npf-city'), state: g('chot-npf-state').toUpperCase(), zip: g('chot-npf-zip'),
      member: g('chot-npf-member').replace(/[\s-]/g, '').toUpperCase(), group: g('chot-npf-group'), eff: g('chot-npf-eff'), auth: g('chot-npf-auth'), prog: op ? 'OP' : g('chot-npf-prog'),
      adate: g('chot-npf-adate'), atime: g('chot-npf-atime'), allergy: g('chot-npf-allergy'), ref: g('chot-npf-ref'), screen: g('chot-npf-screen'),
      ecname: g('chot-npf-ecname'), ecrel: g('chot-npf-ecrel'), ecphone: g('chot-npf-ecphone').replace(/\D/g, ''),
      howhear: g('chot-npf-howhear'), rs: state.ref || null
    };
    // Outpatient with no insurance read from a VOB: the contract is the one picked on the review screen.
    if (D.pickIns) {
      var picked = CONTRACTS.filter(function (x) { return x[0] === g('chot-npf-ins'); })[0];
      if (!picked) { $id('chot-np-m').innerHTML = '<span style="color:#b91c1c">Pick the insurance. If it is not in the list, ask Mendy.</span>'; return; }
      D.contract = { id: picked[0], name: picked[1], program: '', flags: [] };
    }
    var miss = [];
    // 0.9.0: the address too. A chart saved without one fails every claim ("Client Address ... is missing!").
    ['first', 'last', 'dob', 'gender', 'street', 'city', 'state', 'zip', 'member', 'eff', 'adate', 'atime'].forEach(function (k) { if (!f[k]) miss.push(k); });
    f.zip = f.zip.replace(/^(\d{5})-?\d{4}$/, '$1'); // ZIP+4: keep the first 5
    if (f.zip && !/^\d{5}$/.test(f.zip)) miss.push('zip5');
    if (f.state && !/^[A-Z]{2}$/.test(f.state)) miss.push('state2');
    var plain = { first: 'first name', last: 'last name', dob: 'date of birth', gender: 'gender', street: 'street (or click Unity Living)', city: 'city', state: 'state', zip: 'ZIP', zip5: 'a 5-digit ZIP', state2: 'a 2-letter state', member: 'member ID', eff: 'effective date', adate: 'admission date', atime: 'admission time' };
    if (miss.length) { $id('chot-np-m').innerHTML = '<span style="color:#b91c1c">Fill in: ' + miss.map(function (k) { return plain[k] || k; }).join(', ') + '</span>'; return; }
    var demo = /^demo$/i.test(f.first);
    // Outpatient goes to LightningStep's OP program (subprogram 3). PHP and IOP as before.
    var sub = op ? OP_SUB : PROGRAMS[f.prog], progName = op ? OP_LABEL : f.prog;
    // LightningStep's own name for program `sub` must look like Outpatient before anything is saved under it.
    var looksOp = function (t) { return /(^|[^A-Za-z])OP([^A-Za-z]|$)|out[\s-]*patient/i.test(String(t || '')); };
    if (!sub) { $id('chot-np-m').innerHTML = '<span style="color:#b91c1c">Pick IOP or PHP. For any other program, ask Mendy.</span>'; return; }
    // 0.5.1: the other program than the insurance rule only with the tick.
    if (!op && D.ruleProg && f.prog !== D.ruleProg && !($id('chot-npf-progok') && $id('chot-npf-progok').checked)) { $id('chot-np-m').innerHTML = '<span style="color:#b91c1c">' + esc(D.contract.name) + ' goes to ' + D.ruleProg + '. To save as ' + esc(f.prog) + ', tick the box under Program (only if Mendy OK\'d it).</span>'; return; }
    var daysBack = (new Date(CT().date) - new Date(f.adate)) / 864e5;
    if (daysBack < 0 || daysBack > 14) { $id('chot-np-m').innerHTML = '<span style="color:#b91c1c">The admission date must be today or within the last 14 days.</span>'; return; }
    state.running = true;
    if (!practiceOn()) DRAFT.extra('np', { saving: true }); // 0.5.0: set once the checks above passed; if the page goes now, she is told to look before picking it up
    var steps = ['Inquiry with name, date of birth, gender, phone and address', 'Insurance (' + D.contract.name + ')', 'Admission to ' + progName, 'Allergies'];
    if (f.ecname) steps.push('Emergency contact');
    steps.push('Check that the chart opens');
    // The allergy list, worked out here so the last screen can show it (same rule as step 4 uses).
    var items = /^(nkda|none|no)$/i.test(f.allergy) || !f.allergy ? ['NKDA'] : f.allergy.split(/\s*[,;]\s*/).filter(Boolean);
    var made = {};
    box('<p style="margin:6px 0">' + (practiceOn() ? 'Practice run. Nothing is being saved.' : 'Saving. Don\'t close this box or leave the page.') + '</p><ol id="chot-np-s" style="margin:8px 0 8px 18px;padding:0;line-height:1.8">' + steps.map(function (s, i) { return '<li id="chot-np-s' + i + '">' + esc(s) + ' <span></span></li>'; }).join('') + '</ol><div id="chot-np-m" style="margin:10px 0"></div>');
    var mark = function (i, ok, note) { var li = $id('chot-np-s' + i); if (!li) return; li.style.color = ok === true ? '#166534' : ok === false ? '#b91c1c' : '#111'; li.querySelector('span').textContent = ok === true ? '✓ ' + (note || '') : ok === false ? '✗ ' + (note || '') : '… ' + (note || ''); };
    var note = 'Entered with ' + TOOL + (D.blank ? ' with no VOB message yet' : ' from the Teams VOB' + (D.v.verified ? ' (verified ' + D.v.verified + ')' : '')) +
      (op ? '. Outpatient: no prescreen' + (f.screen ? ', entered by ' + f.screen : '') : ' and the prescreen' + (f.screen ? ' by ' + f.screen : '')) + '. Referral: ' + (f.ref || 'not given') + '.' + (!op && D.ruleProg && f.prog !== D.ruleProg ? ' Program ' + f.prog + ' picked over the insurance rule (' + D.ruleProg + '), marked as OK\'d by Mendy.' : '') + (D.contract.flags.length ? ' ' + D.contract.flags.join(' ') : '');
    var i = 0, fr;
    try {
      // 1. inquiry
      mark(i, null, 'working');
      // LightningStep makes a blank Pre-Inquiry row when /ice/create opens, so practice mode stops here.
      // INQ_FIELDS is what practice mode writes down: the fields the lines below set (by id).
      // TODO(live): the form check below proves only six names (fname, lname, dob, legal_sex, location_id,
      // potentialpgm_id). For the other fields, check on /ice/create that each id has a name attribute and that
      // LightningStep stores it (caller name, relationship, staff referral, gender_id, cphone, compref, address,
      // city, usstate, zip, projdtadmission, additionalnote).
      var INQ_FIELDS = ['#callerfname', '#callerlname', '#reltoclient', '#reltoclientother', '#staffreferral_id', '#fname', '#lname', '#dob', '#gender_id', '#legal_sex', '#cphone', '#compref', '#address', '#city', '#usstate', '#zip', '#location_id', '#potentialpgm_id', '#projdtadmission', '#additionalnote', '#howhear', '#rsperson_id', '#rsorg_id'];
      fr = await frame('/ice/create', 'New patient 1: open the New Inquiry page and save the inquiry', INQ_FIELDS);
      var w = fr.contentWindow; await idle(w);
      var sc = (f.screen || 'CrossHope Staff').split(/\s+/);
      setv(w, '#callerfname', tc(sc[0])); setv(w, '#callerlname', tc(sc.slice(1).join(' ') || 'Staff'));
      setv(w, '#reltoclient', 'Other'); await sleep(300); setv(w, '#reltoclientother', op ? 'CrossHope staff (outpatient intake)' : 'CrossHope staff (prescreen)');
      setv(w, '#staffreferral_id', STAFF[(sc[0] || '').toLowerCase()] || '0');
      setv(w, '#fname', f.first); setv(w, '#lname', f.last); setv(w, '#dob', f.dob);
      setv(w, '#gender_id', f.gender === 'F' ? '93' : '92'); setv(w, '#legal_sex', f.gender);
      if (f.phone) { w.jQuery('#cphone').val(f.phone).trigger('input').trigger('change').trigger('blur'); setv(w, '#compref', 'Cell Phone'); }
      if (f.street) { setv(w, '#address', f.street); setv(w, '#city', f.city); setv(w, '#usstate', f.state || 'AR'); setv(w, '#zip', f.zip); }
      setv(w, '#location_id', '21'); await sleep(1200);
      for (var k = 0; k < 30 && !w.document.querySelector('#potentialpgm_id option[value="' + sub + '"]'); k++) await sleep(300);
      if (op) {
        // Run live (night of 5 to 6 Dec 2026, a Demo patient): this check passed on /ice/create, so the choice
        // with value 3 in "Potential program" (#potentialpgm_id) reads OP or Outpatient there, and the inquiry
        // was saved with it. If that choice ever reads anything else this stops, and nothing is saved under a
        // wrong program.
        var opOpt = w.document.querySelector('#potentialpgm_id option[value="' + sub + '"]');
        if (!opOpt || !looksOp(opOpt.textContent)) throw new Error('The New Inquiry page does not offer Outpatient (OP) as program ' + sub + (opOpt ? ' (it reads "' + opOpt.textContent.replace(/\s+/g, ' ').trim().slice(0, 40) + '")' : '') + '. Tell Mendy.');
      }
      setv(w, '#potentialpgm_id', sub); setv(w, '#projdtadmission', f.adate); setv(w, '#additionalnote', note);
      // 0.3.0: "How did you hear about us?" and the saved referral source.
      if (f.howhear) {
        var hhOk = [].some.call(w.document.querySelectorAll('#howhear option'), function (o) { return o.value === f.howhear; });
        if (!hhOk) throw new Error('The New Inquiry page no longer offers "' + f.howhear + '" in How did you hear about us. Nothing was saved. Tell Mendy.');
        setv(w, '#howhear', f.howhear);
      }
      if (f.rs) await refSource(w, f.rs);
      await sleep(2000); await idle(w);
      var fd = new FormData(w.document.querySelector('#frmice'));
      var want = { fname: f.first, lname: f.last, dob: f.dob, legal_sex: f.gender, location_id: '21', potentialpgm_id: sub };
      var bad = Object.keys(want).filter(function (k2) { return (fd.get(k2) || '').trim() !== want[k2]; });
      if (fd.get('fundingsrc')) bad.push('funding source set');
      if (f.howhear && (fd.get('howhear') || '') !== f.howhear) bad.push('how they heard about us');
      if (f.rs && f.rs.id !== '0' && String(fd.get('rsperson_id') || '') !== f.rs.id) bad.push('referral source person');
      if (f.rs && f.rs.org && String(fd.get('rsorg_id') || '') !== f.rs.org) bad.push('referral source place');
      if (bad.length) throw new Error('Inquiry form check failed: ' + bad.join(', '));
      var dupRows = [].filter.call(w.document.querySelectorAll('#tbldups tbody tr'), function (tr) { return tr.cells.length > 1 && !/no data|no matching/i.test(tr.textContent); }).length;
      if (dupRows && !($id('chot-np-dupok') || {}).checked) throw new Error('LightningStep found a possible duplicate. Nothing was saved.');
      if (w.document.getElementById('btnsave').disabled) throw new Error('LightningStep blocked the save (possible duplicate). Nothing was saved.');
      press(w.document.getElementById('btnsave'), 'New patient 1: save the inquiry', w.document.querySelector('#frmice'));
      for (var k3 = 0; k3 < 20; k3++) { await sleep(500); if (popupNo(w)) break; if (!w.document.getElementById('btnsave')) break; }
      var mInq = await waitUrl(fr, /\/inquiry\/show\/(\d+)/);
      made.inquiry = mInq[1];
      var html = w.document.documentElement.innerHTML;
      var pc = html.match(/\/payor\/create\/(\d+)\/(\d+)/);
      made.episode = pc ? pc[2] : '';
      fr.remove(); mark(i, true, 'inquiry ' + made.inquiry); i++;
      if (!made.episode) throw new Error('Couldn\'t find the new episode for the payer.');

      // 2. payer
      mark(i, null, 'working');
      made.payer = await payerStep('New patient 2', { inquiry: made.inquiry, episode: made.episode, contractId: D.contract.id, member: f.member, eff: f.eff, group: f.group, auth: f.auth, verified: D.v.verified || '',
        result: 'Teams VOB' + (D.v.verified ? ' verified ' + D.v.verified : '') + (D.v.rep ? ' by ' + D.v.rep : '') + (D.v.callRef ? ', call ref ' + D.v.callRef : '') + '. Entered with ' + TOOL + '.',
        rep: D.v.rep || '', callRef: D.v.callRef || '' });
      mark(i, true, 'payer ' + made.payer); i++;

      // 3. admission
      mark(i, null, 'working');
      fr = await frame('/admission/create/' + made.inquiry);
      w = fr.contentWindow; await idle(w);
      var af = [].find.call(w.document.forms, function (x) { return /\/admission\/store$/.test(x.getAttribute('action') || ''); });
      if (!af) { var bodyTxt = w.document.body.innerText.slice(0, 200); throw new Error('Admission page didn\'t open: ' + bodyTxt); }
      var subSel = af.querySelector('[name=subprogram_id]');
      if (!subSel || subSel.value !== sub) throw new Error('The admission page shows a different program (' + (subSel ? subSel.value : 'none') + '). Nothing was admitted.');
      // Run live (night of 5 to 6 Dec 2026, a Demo patient, then the test-only resume copy): on
      // /admission/create/<inquiry> the program box ([name=subprogram_id]) held 3 and this check passed. The
      // admission was saved, and the stored row reads program "OP", subprogram_id 3, isoutpatient 1.
      if (op && subSel.options && subSel.selectedIndex > -1 && !looksOp(subSel.options[subSel.selectedIndex].text)) throw new Error('The admission page shows program ' + sub + ' as "' + String(subSel.options[subSel.selectedIndex].text).replace(/\s+/g, ' ').trim().slice(0, 40) + '", not Outpatient (OP). Nothing was admitted. Tell Mendy.');
      if (demo) throw new Error('Test patient: stopped before the admission. Ask Mendy to admit test patients.');
      var dEl = af.querySelector('[name=dateadmission]'), tEl = af.querySelector('[name=timeadmission]');
      if (dEl) w.jQuery(dEl).val(f.adate).trigger('change');
      if (tEl) w.jQuery(tEl).val(f.atime).trigger('change');
      await idle(w);
      var afd = new FormData(af);
      var pgmVal = afd.get('subprogram_id') || afd.get('potentialpgm_id') || afd.get('program_id');
      made.admitProgram = pgmVal;
      var saveBtn = [].find.call(af.querySelectorAll('button,input[type=submit]'), function (b) { return /save/i.test(b.textContent || b.value); });
      if (!saveBtn) throw new Error('No Save button on the admission page');
      press(saveBtn, 'New patient 3: save the admission', af);
      for (var k8 = 0; k8 < 40; k8++) {
        await sleep(500);
        var u8 = ''; try { u8 = w.location.pathname; } catch (e) {}
        if (/\/client\/index\//.test(u8)) break;
        var ap = [].find.call(w.document.querySelectorAll('button,a'), function (b) { return /approve change/i.test(b.textContent) && b.offsetParent; });
        if (ap) press(ap, 'New patient 3: approve the admission', af);
        var err = w.document.querySelector('.alert-danger:not(.hidden), .help-block.with-errors li');
        if (err && err.offsetParent && /required/i.test(err.textContent)) throw new Error('Admission refused: ' + err.textContent.trim().slice(0, 160));
      }
      var mCl = await waitUrl(fr, /\/client\/index\/(\d+)/);
      made.client = mCl[1];
      fr.remove(); mark(i, true, 'chart ' + made.client); i++;

      // 4. allergies
      mark(i, null, 'working');
      fr = await frame('/client/index/' + made.client + '?section=medicalassess');
      w = fr.contentWindow; await idle(w); $ = w.jQuery;
      var rows = function () { return [].filter.call(w.document.querySelectorAll('#taballergies table tbody tr'), function (tr) { return !/No allergies to display/i.test(tr.textContent); }).map(function (tr) { return tr.textContent.replace(/\s+/g, ' ').trim(); }); };
      for (var a = 0; a < items.length; a++) {
        w.document.querySelector('#btnaddallergy').click();
        var shown = function () { var mo = w.document.querySelector('#mdl_allergy_add'); return mo && $(mo).is(':visible') && /\b(in|show)\b/.test(mo.className) && w.getComputedStyle(mo).opacity === '1'; };
        for (var k9 = 0; k9 < 40 && !shown(); k9++) await sleep(250); await sleep(800);
        var n0 = rows().length;
        if (items[a] === 'NKDA') { $('#mdl_allergy_add_allergytype').val('NKDA').trigger('change'); }
        else {
          $('#mdl_allergy_add_allergytype').val('Medication').trigger('change'); await sleep(300);
          $('#mdl_allergy_add_substance').val(items[a]).trigger('input').trigger('change');
          $('#mdl_allergy_add_reaction').val(op ? 'Unknown (from intake)' : 'Unknown (from prescreen)').trigger('input').trigger('change');
          $('#mdl_allergy_add_howaddress').val('Ask the patient at intake').trigger('input').trigger('change');
        }
        await sleep(300);
        press(w.document.querySelector('#btn_mdl_allergy_add_save'), 'New patient 4: save an allergy', w.document.querySelector('#mdl_allergy_add'));
        for (var k10 = 0; k10 < 50 && rows().length <= n0; k10++) await sleep(300);
        if (rows().length <= n0) throw new Error('Allergy "' + items[a] + '" didn\'t save. Add it on the chart.');
      }
      fr.remove(); mark(i, true, items.join(', ')); i++;

      // 5. emergency contact (optional)
      if (f.ecname) {
        mark(i, null, 'working');
        fr = await frame('/contact/create/' + made.inquiry);
        w = fr.contentWindow; await idle(w); $ = w.jQuery;
        var cf2 = [].find.call(w.document.forms, function (x) { return /\/contact$/.test(x.getAttribute('action') || ''); });
        if (!cf2) throw new Error('No contact form');
        var en = f.ecname.split(/\s+/);
        var sv = function (n, val) { var el = cf2.querySelector('[name="' + n + '"]'); if (el) $(el).val(val).trigger('input').trigger('change'); return !!el; };
        sv('fname', tc(en[0])); sv('lname', tc(en.slice(1).join(' ')));
        sv('hphone', f.ecphone); sv('cphone', f.ecphone); sv('usstate', 'AR');
        sv('reltoclient', tc(f.ecrel || 'Emergency contact'));
        var ec = cf2.querySelector('[name=isemergencycontact]'); if (ec && !ec.checked) ec.click();
        var csb = [].find.call(cf2.querySelectorAll('button,input[type=submit]'), function (b) { return /save/i.test(b.textContent || b.value); });
        press(csb, 'New patient 5: save the emergency contact', cf2);
        await waitUrl(fr, /\/client\/index\/\d+|\/inquiry\/show\/\d+/);
        fr.remove(); mark(i, true); i++;
      }

      // 6. check that the chart opens
      mark(i, null, 'working');
      var ch = await (await chotFetch('/client/index/' + made.client, { credentials: 'same-origin' })).text();
      var okName = ch.indexOf(f.last) > -1;
      mark(i, okName, okName ? 'chart opens' : 'check the chart');
      state.running = false;
      sessionStorage.setItem('chot-np-last', JSON.stringify(made));
      DRAFT.clear('np'); // 0.5.0: done: nothing kept
      $id('chot-np-m').innerHTML = summary(f, D, items, made, false);
      wireCopy($id('chot-np-copy'), $id('chot-np-msg'));
    } catch (e) {
      state.running = false;
      try { if (fr) fr.remove(); } catch (x) {}
      var list = Object.keys(made).map(function (k11) { return k11 + ' ' + made[k11]; }).join(', ');
      if (!list) DRAFT.extra('np', { saving: false }); // 0.5.0: nothing was made, so the kept typing is still good to use
      if (e && e.practice && !list) {
        // Practice mode: nothing was saved. Show what a real run does next.
        for (var q = i; q < steps.length; q++) { var li = $id('chot-np-s' + q); if (li) { li.style.color = '#b45309'; li.querySelector('span').textContent = q === i ? '(practice: not saved)' : '(practice: not run)'; } }
        $id('chot-np-m').innerHTML = summary(f, D, items, made, true);
        return;
      }
      mark(i, false, e.message);
      $id('chot-np-m').innerHTML = '<div style="background:#fef2f2;border:2px solid #b91c1c;border-radius:8px;padding:12px"><b>Stopped.</b> ' + esc(e.message) + '<br>' + (list ? 'Already saved: ' + esc(list) + '. <b>Don\'t run New patient again for this person.</b> Finish the rest on the chart or ask Mendy.' : 'Nothing was saved.') + '</div>';
    }
  }

  // The last screen. Real run: what was saved, and the message for the VOB chat. Practice run: what a real run would save.
  function summary(f, D, items, made, practice) {
    var short = f.first + ' ' + f.last.slice(0, 1).toUpperCase() + '.';
    var prog = D.op ? OP_LABEL : f.prog, verified = D.v.verified || '';
    var lines = [
      'The inquiry: name, date of birth, gender, phone and address',
      'Insurance: ' + D.contract.name + (verified ? ', marked Primary and Verified' : ', marked Primary and NOT verified'),
      'Admission to ' + prog + ' on ' + usDate(f.adate) + ' at ' + t12(f.atime),
      'Allergies: ' + items.join(', ')
    ];
    if (f.ecname) lines.push('Emergency contact: ' + f.ecname + (f.ecrel ? ' (' + f.ecrel + ')' : ''));
    if (f.rs) lines.push('Referral source: ' + f.rs.label);
    if (f.howhear) lines.push('How they heard about us: ' + f.howhear);
    var list = '<ul style="margin:6px 0 6px 18px;padding:0">' + lines.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    var later = (f.ecname ? '' : '<div style="margin-top:4px">No emergency contact was given. Add one on the chart when you have it.</div>') +
      (verified ? '' : '<div style="margin-top:4px">The insurance is not verified yet. When the VOB is done, open the chart and click <b>Verify insurance</b>.</div>');
    var tell = '<div style="margin-top:8px"><b>Tell the clinical team:</b> ' + esc(short) + ' is admitted to ' + esc(prog) + ' and needs a primary diagnosis and the assessment.</div>';
    if (practice) return '<div style="background:#fffbeb;border:2px solid #d97706;border-radius:8px;padding:12px"><b>Practice run finished. Nothing was saved.</b><br>A real run saves these, in this order:' + list + later +
      '<div style="margin-top:8px">Then it ends like this:</div>' + tell + '<div style="margin-top:8px">A real run also gives you a message to paste in the VOB chat in Teams.</div></div>';
    // The message for the VOB chat (0.2.0). It holds what she just typed or pasted, for her to copy. It is not stored.
    var msg = chatMessage('added', { name: f.first + ' ' + f.last, dob: f.dob, insurance: D.contract.name, contractId: D.contract.id, member: f.member, group: f.group, eff: f.eff, verified: verified, program: prog, adate: f.adate, atime: f.atime });
    return '<div style="background:#f0fdf4;border:2px solid #166534;border-radius:8px;padding:12px"><b>Done. ' + esc(f.first + ' ' + f.last) + ' is admitted to ' + esc(prog) + '.</b><br>Saved:' + list + later + tell +
      '<div style="margin-top:8px"><a href="/client/index/' + made.client + '">Open the chart</a>, then click <b>Chart check</b> to see what is still missing.</div>' +
      '<div style="margin-top:10px;padding-top:8px;border-top:1px solid #86efac"><b>Message for the VOB chat</b> <button type="button" id="chot-np-copy" style="margin-left:8px;padding:4px 14px;border-radius:6px;border:0;background:#0f766e;color:#fff;font-weight:600;cursor:pointer">Copy</button>' +
      '<textarea id="chot-np-msg" readonly rows="10" style="display:block;width:100%;box-sizing:border-box;margin-top:6px;font:13px ui-monospace,Consolas,monospace;border:1px solid #bbb;border-radius:6px;padding:6px;background:#fff;color:#111">' + esc(msg) + '</textarea>' +
      '<div style="color:#555;font-size:13px;margin-top:4px">Click Copy, then paste it in the VOB chat in Teams. ' + vobChatLink() + '</div></div></div>';
  }

  return { openWizard: openWizard, frame: frame, idle: idle, payerStep: payerStep, statusLine: statusLine, popupNo: popupNo, CT: CT, busy: function () { return !!(state && state.running); } };
})();


