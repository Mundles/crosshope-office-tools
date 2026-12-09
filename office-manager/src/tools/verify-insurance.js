// ---------- Verify insurance (0.3.0) ----------
// For an insurance that was saved NOT verified (New patient or Insurance with no DATE VERIFIED line: status Pending).
// When the VOB is done she picks the insurance, types or pastes the date verified, the rep, the call reference and a
// one-line result, and the tool marks it Verified on the insurance's own edit page in a hidden frame, with the same
// fields New patient's payer step fills for a verified insurance. Then it reads the insurance back.
// Seen live (6 Dec 2026) on /payor/<id>/edit of a Pending insurance: select#vstatus (has "Verified"), input#isverified
// as a checkbox "I have verified this benefit" (its value turns 1 when ticked), input#verifyresult "Status Note" (50
// characters), textarea#note "Additional Information", #repname, #refnumber, all in the #bvf panel. Save is
// button#saveButton. A verified insurance has a hidden isverified (value 1) and an "updateverified" box instead.
// Only the five insurances in CONTRACTS are changed here: the edit page shows the contract's claim code, and for
// other payers (Medicare Advantage, say) a save from that page may write the wrong code (see the navigation notes).
var VER = (function () {
  var $id = function (id) { return document.getElementById(id); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var strip = DCH.strip;
  var COLOR = '#0369a1';
  var btnCss = 'padding:9px 16px;border-radius:8px;border:0;background:' + COLOR + ';color:#fff;font-weight:600;cursor:pointer;font-size:15px';
  var RED = 'background:#fef2f2;border:2px solid #b91c1c;border-radius:8px;padding:10px;margin:8px 0;color:#111';
  var AMBER = 'background:#fffbeb;border:2px solid #d97706;border-radius:8px;padding:10px;margin:8px 0;color:#111';
  var GREEN = 'background:#f0fdf4;border:2px solid #166534;border-radius:8px;padding:12px;color:#111';
  var KNOWN = {}; CONTRACTS.forEach(function (c) { KNOWN[c[0]] = c[1]; });
  var state = { running: false };
  var plain = function (msg) { var e = new Error(msg); e.plain = true; return e; };
  var inp = function (id, val, ph, w) { return '<input id="' + id + '" value="' + esc(val || '') + '" placeholder="' + esc(ph || '') + '" style="width:' + (w || '100%') + ';box-sizing:border-box;padding:5px;border:1px solid #bbb;border-radius:6px">'; };

  function box(html) {
    var b = $id('chot-ver');
    if (!b) {
      b = document.createElement('div'); b.id = 'chot-ver';
      b.style.cssText = 'position:fixed;top:40px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;border:3px solid ' + COLOR + ';border-radius:12px;padding:16px;width:min(680px,96vw);max-height:88vh;overflow:auto;font:15px system-ui,"Segoe UI",sans-serif;color:#111;box-shadow:0 8px 30px rgba(0,0,0,.3)';
      document.body.appendChild(b);
    }
    b.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">Verify insurance</b><button type="button" id="chot-ver-x" style="font-size:22px;border:0;background:none;cursor:pointer" title="Close">&times;</button></div>' + html;
    $id('chot-ver-x').onclick = function () { if (state.running) { alert('Still working. Please wait until it finishes.'); return; } b.remove(); };
    return b;
  }

  // The chart's ids, the name on the census (when the patient is on it), and the insurance rows. Reads only.
  async function load() {
    var ctx = { clientId: (location.pathname.match(/\/client\/index\/(\d+)/) || [])[1] || '', inquiryId: (location.pathname.match(/\/inquiry\/show\/(\d+)/) || [])[1] || '' };
    var adm = null;
    try { adm = await CK.readAdmission(ctx); } catch (e) {}
    if (!ctx.clientId) throw plain('Open the patient\'s chart first, then click Verify insurance. (A person who was never admitted has no chart yet. Ask Mendy.)');
    var rows = await CK.readPayerRows(ctx);
    if (!rows || rows.some(function (r) { return r.active === null; })) throw plain('The insurance list on this chart could not be read. Nothing was changed. Tell Mendy.');
    var nm = String(ctx.censusName || '').split('|');
    var asTyped = function (x) { x = strip(x); return /[a-z]/.test(x) && /[A-Z]/.test(x) ? x : tc(x); };
    var name = adm && adm.admitted && nm.length > 1 ? (asTyped(nm[1]) + ' ' + asTyped(nm[0])).trim() : '';
    return { ctx: ctx, rows: rows, name: name, dob: ctx.censusDob || '' };
  }

  async function open() {
    if (state.running) { alert('Still working. Please wait until it finishes.'); return; }
    if ($id('chot-ver')) { $id('chot-ver').remove(); return; }
    box('<p style="margin:8px 0">Reading the chart...</p>');
    var P;
    try { P = await load(); }
    catch (e) { if ($id('chot-ver')) box('<p style="margin:8px 0;color:#b91c1c">' + esc(e && e.plain ? e.message : 'The chart could not be read. Make sure you are signed in to LightningStep, then click Verify insurance again.') + '</p>'); return; }
    if ($id('chot-ver') && !state.running) form(P);
  }

  function form(P) {
    var active = P.rows.filter(function (r) { return r.active === true; });
    if (!active.length) { box('<p style="margin:8px 0">No active insurance is on this chart. To add one, use <b>New patient</b> (a new person) or <b>Insurance</b> (a changed insurance).</p>'); return; }
    var pre = active.filter(function (r) { return r.primary && r.listVerified !== true; })[0] || active.filter(function (r) { return r.listVerified !== true; })[0] || null;
    var allDone = !active.some(function (r) { return r.listVerified !== true; });
    var today = NP.CT().date;
    box('<p style="margin:6px 0">' + (P.name ? esc(P.name) + ': p' : 'P') + 'ick the insurance to mark Verified.</p>' +
      (allDone ? '<div style="' + AMBER + '">Every active insurance on this chart is already Verified. Pick one only to verify it again.</div>' : '') +
      '<table style="border-collapse:collapse;font-size:14px;width:100%"><tr>' + ['', 'Insurance', 'Priority', 'Verified now'].map(function (h) { return '<th style="text-align:left;padding:4px 10px 4px 0;color:#555;font-weight:600">' + h + '</th>'; }).join('') + '</tr>' +
      active.map(function (r) { return '<tr><td style="padding:4px 8px 4px 0;border-top:1px solid #e5e7eb"><input type="radio" name="chot-ver-pick" value="' + esc(r.id) + '"' + (pre && pre.id === r.id ? ' checked' : '') + '></td>' + [r.name || '(no name)', r.priority || '?', r.listVerified === true ? 'Yes' : r.listVerified === false ? 'No' : '?'].map(function (c) { return '<td style="padding:4px 10px 4px 0;border-top:1px solid #e5e7eb">' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>' +
      '<p style="margin:12px 0 4px">Paste the VOB message from Teams (if you have it). It fills in the boxes below. ' + vobChatLink() + '</p>' +
      '<textarea id="chot-ver-v" rows="3" style="width:100%;box-sizing:border-box;border:2px solid #bae6fd;border-radius:8px;padding:8px" placeholder="Paste the VOB here (Ctrl+V), then click Fill in"></textarea>' +
      '<button type="button" id="chot-ver-fill" style="margin-top:4px;padding:5px 12px;border-radius:6px;border:1px solid ' + COLOR + ';background:#fff;color:' + COLOR + ';font-weight:600;cursor:pointer">Fill in from the VOB</button>' +
      '<table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:10px">' +
      '<tr><td style="padding:4px 8px 4px 0;color:#555;white-space:nowrap">Date verified</td><td><input id="chot-ver-date" type="date" value="' + today + '" style="padding:5px"></td></tr>' +
      '<tr><td style="padding:4px 8px 4px 0;color:#555;white-space:nowrap">Insurance rep</td><td>' + inp('chot-ver-rep', '', 'The name of the person at the insurance', '70%') + '</td></tr>' +
      '<tr><td style="padding:4px 8px 4px 0;color:#555;white-space:nowrap">Call reference</td><td>' + inp('chot-ver-ref', '', 'The reference number for the call', '50%') + '</td></tr>' +
      '<tr><td style="padding:4px 8px 4px 0;color:#555;white-space:nowrap;vertical-align:top">Result</td><td>' + inp('chot-ver-res', '', 'Example: Active. PHP and IOP covered. No auth needed.') + '<div style="color:#555;font-size:12px">One line. It is saved in Additional Information on the insurance.</div></td></tr>' +
      '</table>' +
      '<div id="chot-ver-m" style="margin:10px 0;font-size:14px;color:#555">' + (practiceOn() ? 'Practice mode is on, so nothing will be saved.' : 'Nothing is saved until you click <b>Mark Verified</b>.') + '</div>' +
      '<button type="button" id="chot-ver-go" style="' + btnCss + '">' + (practiceOn() ? 'Practice run (saves nothing)' : 'Mark Verified') + '</button>');
    // 0.5.0 drafts: what she types or pastes here is kept in this tab until it is saved (key: this chart).
    var key = 'ver|' + P.ctx.clientId, b = $id('chot-ver'), kx = DRAFT.extra(key);
    DRAFT.attach(b, key);
    if (DRAFT.restore(b, key) || kx.saving) {
      DRAFT.note(b, key, function () { form(P); }, kx.saving ? 'This insurance was being marked Verified when the box closed or the page changed. Look at the "Verified now" column first: it may be done already.' : null);
      DRAFT.extra(key, { saving: false });
    }
    var vobContract = kx.vobContract || '';
    $id('chot-ver-fill').onclick = function () {
      var v = parseVob($id('chot-ver-v').value), m = $id('chot-ver-m');
      if (!v.name || !v.dob) { m.innerHTML = '<span style="color:#b91c1c">The VOB paste needs at least NAME and DOB lines. Copy the whole VOB message from Teams.</span>'; return; }
      if (P.name) {
        var same = samePerson(v, { name: P.name, dob: P.dob });
        if (same.name !== true || same.dob === false) { m.innerHTML = '<div style="' + RED + '"><b>This VOB is for a different person.</b> The VOB is for ' + esc(v.name) + '. This chart is ' + esc(P.name) + '. Nothing was filled in.</div>'; return; }
      }
      var c = pickContract(v, false); vobContract = c && c.id && !c.stop ? c.id : ''; DRAFT.extra(key, { vobContract: vobContract });
      if (v.verified && isoDate(v.verified)) $id('chot-ver-date').value = isoDate(v.verified);
      if (v.rep) $id('chot-ver-rep').value = v.rep;
      if (v.callRef) $id('chot-ver-ref').value = v.callRef;
      if (!$id('chot-ver-res').value.trim()) $id('chot-ver-res').value = 'Verified in the Teams VOB' + (v.authReq ? '. Auth required: ' + v.authReq : '') + '. ';
      DRAFT.snap(b); // 0.5.0: what Fill in put in the boxes is kept too
      m.innerHTML = (P.name ? '' : '<div style="' + AMBER + '">This patient is not on today\'s census, so the VOB name could not be checked. Check it yourself: the VOB is for ' + esc(v.name) + '.</div>') +
        (v.verified ? 'Filled in from the VOB. Check the boxes.' : '<span style="color:#b91c1c">The VOB has no DATE VERIFIED line with a date. Type the date yourself, or wait for the VOB to be done.</span>');
    };
    $id('chot-ver-go').onclick = function () {
      var picked = document.querySelector('input[name="chot-ver-pick"]:checked'), m = $id('chot-ver-m');
      var f = { date: $id('chot-ver-date').value, rep: $id('chot-ver-rep').value.trim(), ref: $id('chot-ver-ref').value.trim(), result: $id('chot-ver-res').value.trim().replace(/\s+/g, ' '), vobContract: vobContract };
      var miss = [];
      if (!picked) miss.push('the insurance');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) miss.push('the date verified');
      if (!f.result) miss.push('the result');
      if (miss.length) { m.innerHTML = '<span style="color:#b91c1c">Fill in: ' + miss.join(', ') + '.</span>'; return; }
      if (f.date > NP.CT().date) { m.innerHTML = '<span style="color:#b91c1c">The date verified can\'t be in the future.</span>'; return; }
      var row = active.filter(function (r) { return r.id === picked.value; })[0];
      if (!practiceOn()) DRAFT.extra(key, { saving: true });
      run(P, row, f);
    };
  }

  async function run(P, row, f) {
    state.running = true;
    var steps = ['Fill in the insurance page', 'Save', 'Read the insurance back'];
    box('<p style="margin:6px 0">' + (practiceOn() ? 'Practice run. Nothing is being saved.' : 'Saving. Don\'t close this box or leave the page.') + '</p><ol style="margin:8px 0 8px 18px;padding:0;line-height:1.8">' + steps.map(function (s, i) { return '<li id="chot-ver-s' + i + '">' + esc(s) + ' <span></span></li>'; }).join('') + '</ol><div id="chot-ver-m" style="margin:10px 0"></div>');
    var mark = function (i, ok, note) { var li = $id('chot-ver-s' + i); if (!li) return; li.style.color = ok === true ? '#166534' : ok === false ? '#b91c1c' : ok === 'practice' ? '#b45309' : '#111'; li.querySelector('span').textContent = (ok === true ? '✓ ' : ok === false ? '✗ ' : ok === 'practice' ? '' : '… ') + (note || ''); };
    var done = function (html) { state.running = false; var m = $id('chot-ver-m'); if (m) m.innerHTML = html; };
    var us = usDate(f.date);
    var path = '/payor/' + row.id + '/edit', fr = null, pressed = false, i = 0;
    var line = 'Verified ' + us + (f.rep ? ' by ' + f.rep : '') + (f.ref ? ', call ref ' + f.ref : '') + '. ' + f.result.replace(/\.?$/, '.') + ' Marked Verified with ' + TOOL + '.';
    try {
      mark(0, null, 'working');
      fr = await NP.frame(path);
      var w = fr.contentWindow; await NP.idle(w);
      var d = w.document, $ = w.jQuery;
      if (String(w.location.pathname).replace(/\/+$/, '') !== path) throw plain('LightningStep opened another page in place of the insurance. Nothing was saved.');
      var btn = d.querySelector('button#saveButton'), form = btn ? (btn.form || btn.closest('form')) : null;
      if (!btn || !form || !/\/payor\/\d+$/.test(form.getAttribute('action') || '')) throw plain('The insurance page is not as expected. Nothing was saved. Tell Mendy.');
      var cSel = form.querySelector('select[name="mccontract_id"]'), cid = cSel ? String(cSel.value) : '';
      if (!KNOWN[cid]) throw plain('This insurance (' + (row.name || 'no name') + ') is not one of the five that Office Tools changes. Nothing was saved. Mark it Verified on the insurance page yourself, or ask Mendy.');
      if (f.vobContract && f.vobContract !== cid) throw plain('The VOB is for ' + (KNOWN[f.vobContract] || 'another insurance') + ', but you picked ' + KNOWN[cid] + '. Nothing was saved. Pick the right insurance, or use the Insurance button if the insurance changed.');
      try { $('#bvf').collapse('show'); } catch (e) {}
      var vs = form.querySelector('select#vstatus'), iv = form.querySelector('input#isverified[type="checkbox"]'), ivh = form.querySelector('input#isverified[type="hidden"]');
      var vr = form.querySelector('#verifyresult'), nt = form.querySelector('textarea[name="note"]'), rn = form.querySelector('[name="repname"]'), rf = form.querySelector('[name="refnumber"]');
      var gone = [vs ? '' : 'the status list', iv || ivh ? '' : 'the verified box', vr ? '' : 'the status note', nt ? '' : 'Additional Information'].filter(Boolean);
      if (gone.length) throw plain('The insurance page is not as expected (missing: ' + gone.join(', ') + '). Nothing was saved. Tell Mendy.');
      if (![].some.call(vs.options, function (o) { return o.value === 'Verified'; })) throw plain('The insurance page has no "Verified" status. Nothing was saved. Tell Mendy.');
      // Keep what was in Additional Information before, under the new line (without the old "NOT VERIFIED YET." start).
      var old = String(nt.value || '').replace(/^\s*NOT VERIFIED YET\.\s*/i, '').trim();
      var full = line + (old && old !== line ? '\n\nEarlier note: ' + old : '');
      $(vs).val('Verified').trigger('change');
      if (iv && !iv.checked) iv.click();
      await sleep(300);
      // The page's own change code turns the box's value to 1 when it is ticked.
      if (iv && iv.checked && iv.value !== '1') iv.value = '1';
      var status = NP.statusLine(us);
      $(vr).val(status).trigger('input').trigger('change');
      $(nt).val(full).trigger('input').trigger('change');
      if (rn && f.rep) $(rn).val(f.rep).trigger('change');
      if (rf && f.ref) $(rf).val(f.ref).trigger('change');
      await sleep(500);
      var fd = new FormData(form), g = function (k) { return String(fd.get(k) || '').trim(); };
      var bad = [];
      if (g('vstatus') !== 'Verified') bad.push('status');
      if (g('isverified') !== '1') bad.push('the verified box');
      if (g('verifyresult') !== status) bad.push('status note');
      if (g('note') !== full.trim()) bad.push('additional information');
      if (g('mccontract_id') !== cid) bad.push('contract');
      if (bad.length) throw plain('The insurance page did not take: ' + bad.join(', ') + '. Nothing was saved. Tell Mendy.');
      mark(0, true, 'checked'); i = 1; mark(1, null, 'working');
      press(btn, 'Verify insurance: save', form);
      pressed = true;
      for (var k = 0; k < 20 && !leftPage(w, path); k++) await sleep(500);
      mark(1, true, 'sent'); i = 2;
    } catch (e) {
      try { if (fr) fr.remove(); } catch (x) {}
      if (e && e.practice) {
        mark(i, 'practice', '(practice: filled in and checked, not saved)'); mark(2, 'practice', '(practice: not run)');
        done('<div style="' + AMBER + '"><b>Practice run finished. Nothing was saved.</b><br>A real run marks ' + esc(row.name) + ' Verified (' + esc(us) + '), saves the line below in Additional Information, then reads the insurance back.<div style="margin-top:6px;font-size:13px;color:#333">' + esc(line) + '</div></div>');
        return;
      }
      if (!pressed) {
        DRAFT.extra('ver|' + P.ctx.clientId, { saving: false }); // 0.5.0: nothing was sent, so what she typed is still good
        mark(i, false, 'stopped'); done('<div style="' + RED + '"><b>Stopped.</b> ' + esc(e && e.plain ? e.message : String((e && e.message) || e) + ' Nothing was saved.') + '</div><button type="button" id="chot-ver-back" style="margin-top:6px;padding:5px 12px;border-radius:6px;border:1px solid #555;background:#fff;cursor:pointer">Back to the form (what you typed is kept)</button>');
        if ($id('chot-ver-back')) $id('chot-ver-back').onclick = function () { form(P); };
        return;
      }
    }
    // What decides is the insurance's own page: up to 10 reads, 1.5 seconds apart.
    mark(2, null, 'checking');
    var ok = false;
    for (var n = 0; n < 10 && !ok; n++) {
      if (n) await sleep(1500);
      try {
        var res = await chotFetch('/payor/' + encodeURIComponent(row.id), { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
        if (res.ok && String(res.url || '').indexOf('/payor/' + row.id) > -1) { var view = parsePayerView(await res.text()); ok = view && view.verified === true; }
      } catch (x) {}
    }
    try { if (fr) fr.remove(); } catch (x) {}
    mark(2, ok, ok ? 'Verified' : 'not Verified yet');
    var link = '<a href="/payor/' + esc(row.id) + '/edit" target="_blank" rel="noopener">Open the insurance</a>';
    if (!ok) { done('<div style="' + RED + '"><b>LightningStep didn\'t confirm it.</b> ' + esc(row.name) + ' does not show as Verified. ' + link + ' and look before you try again.</div>'); return; }
    DRAFT.clear('ver|' + P.ctx.clientId); // 0.5.0: saved and checked: nothing kept
    done('<div style="' + GREEN + '"><b>Done. ' + esc(row.name) + ' is marked Verified (' + esc(us) + ').</b><div style="margin-top:6px;font-size:14px">Saved in Additional Information: ' + esc(line) + '</div><div style="margin-top:8px">' + link + '. Click <b>Chart check</b> to see what is still missing.</div></div>');
  }

  return { open: open, busy: function () { return !!state.running; } };
})();

