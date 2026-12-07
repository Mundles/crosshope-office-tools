// ---------- Discharge ----------
var DCH = (function () {
  var $id = function (id) { return document.getElementById(id); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var strip = function (s) { return String(s == null ? '' : s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); };
  var tok = function () { return document.querySelector('meta[name="csrf-token"]').content; };
  var H = { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json' };
  var post = async function (u, o) { var t = tok(); var r = await chotFetch(u, { method: 'POST', credentials: 'same-origin', headers: Object.assign({ 'X-CSRF-TOKEN': t }, H), body: new URLSearchParams(Object.assign({ _token: t }, o)) }); return r.json(); };
  var CT = function (addDays) {
    var d = new Date(Date.now() + (addDays || 0) * 864e5);
    var p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
    var g = function (t) { return (p.find(function (x) { return x.type === t; }) || {}).value; };
    return { date: g('year') + '-' + g('month') + '-' + g('day'), time: (g('hour') === '24' ? '00' : g('hour')) + ':' + g('minute') };
  };
  var mdy = function (iso) { var p = String(iso).split('-'); return p[1] + '/' + p[2] + '/' + p[0]; };
  var btnCss = 'padding:9px 16px;border-radius:8px;border:0;background:#0f766e;color:#fff;font-weight:600;cursor:pointer;font-size:15px';
  var state = { running: false };

  function box(title, html, color) {
    var b = $id('chot-dc');
    if (!b) {
      b = document.createElement('div'); b.id = 'chot-dc';
      b.style.cssText = 'position:fixed;top:40px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;border:3px solid ' + (color || '#b45309') + ';border-radius:12px;padding:16px;width:min(680px,96vw);max-height:88vh;overflow:auto;font:15px system-ui,"Segoe UI",sans-serif;color:#111;box-shadow:0 8px 30px rgba(0,0,0,.3)';
      document.body.appendChild(b);
    }
    b.style.borderColor = color || '#b45309';
    b.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">' + esc(title) + '</b><button type="button" id="chot-dc-x" style="font-size:22px;border:0;background:none;cursor:pointer" title="Close">&times;</button></div>' + html;
    $id('chot-dc-x').onclick = function () { if (state.running) { alert('Still working. Please wait until it finishes.'); return; } b.remove(); };
    return b;
  }
  function frame(url, step, names) {
    return new Promise(function (res, rej) {
      try { guardOpen(url, step, names); } catch (e) { rej(e); return; }
      var f = document.createElement('iframe');
      f.style.cssText = 'position:fixed;left:-4000px;top:0;width:1440px;height:1000px;border:0';
      var t = setTimeout(function () { rej(new Error('LightningStep didn\'t load ' + url)); }, 60000);
      f.onload = function () { clearTimeout(t); res(f); };
      f.src = url; document.body.appendChild(f);
    });
  }
  async function idle(w, ms) { var end = Date.now() + (ms || 15000); await sleep(400); while (Date.now() < end && w.jQuery && w.jQuery.active > 0) await sleep(250); await sleep(300); }
  var vis = function (w, el) { return el && w.getComputedStyle(el).display !== 'none' && w.getComputedStyle(el).visibility !== 'hidden' && (el.offsetWidth || el.offsetHeight || el.getClientRects().length); };
  var href = function (w) { try { return w.location.pathname + w.location.search; } catch (e) { return ''; } };

  // The LightningStep review and approval steps after Save on an admission.
  // Seen live (6 Dec 2026, signed in as Director of Operations): Save, "Approve change", the approval box and
  // CONFIRM all went through, and the discharge was saved.
  // Returns 'left' when the frame has left the edit page (LightningStep took the save and moved on), and
  // 'unsure' when it is still on the edit page after all the waiting. Neither is proof: the caller looks at
  // the admissions list, and that decides. It never says "the save failed" by itself.
  // TODO(live): LS Forms was built for the clinician's sign-in. Check under the office manager's sign-in that
  // the approval box opens for her own discharge. If LightningStep sends the change to someone else to approve
  // instead, the approval box does not open here. The panel then looks at the admissions list before it says
  // anything, and ends on "LightningStep didn't confirm the discharge".
  async function approveFlow(w, reason, log, editPath) {
    // Everything is looked up afresh in the frame's CURRENT page, every time. A document or a jQuery kept from
    // before the frame moved on is stale: it is never read, and nothing in it is trusted. None of these throws.
    var gone = function () { return leftPage(w, editPath); };
    var one = function (sel) { try { return w.document.querySelector(sel); } catch (e) { return null; } };
    var all = function (sel) { try { return [].slice.call(w.document.querySelectorAll(sel)); } catch (e) { return []; } };
    var shown = function (el) { try { return !!(el && vis(w, el)); } catch (e) { return false; } };
    for (var k = 0; k < 60; k++) {
      await sleep(500);
      if (gone()) return 'left';
      var ap = all('button,a').filter(function (b) { return /approve change/i.test(b.textContent) && shown(b); })[0];
      if (ap) { log('Approving the change'); press(ap, 'Discharge: approve the change'); break; }
      if (shown(one('#approvalReason'))) break;
      var err = all('.alert-danger,.help-block').filter(function (e) { return shown(e) && strip(e.textContent).length > 3; })[0];
      if (err && k > 6) throw new Error('LightningStep said: ' + strip(err.textContent).slice(0, 200));
    }
    if (gone()) return 'left';
    // approval modal
    for (var k2 = 0; k2 < 30 && !gone() && !shown(one('#approvalReason')); k2++) await sleep(300);
    await sleep(800);
    if (gone()) return 'left';
    var yes = one('#approvalYes'), jq = w.jQuery, okBtn = one('#approvalButton');
    if (!yes || !okBtn) throw new Error('The approval box didn\'t open.');
    if (!yes.checked) { var lab = one('label[for="approvalYes"]'); if (lab) lab.click(); if (!yes.checked) { yes.checked = true; jq(yes).trigger('change'); } }
    if (!yes.checked) throw new Error('Couldn\'t tick "update the affected items".');
    jq('#approvalReason').val(reason).trigger('input').trigger('change');
    press(okBtn, 'Discharge: confirm the approval box');
    // SweetAlert: type CONFIRM
    for (var k3 = 0; k3 < 30; k3++) {
      await sleep(400);
      if (gone()) return 'left';
      var inp = one('.swal2-input');
      if (inp && shown(inp)) {
        inp.value = 'CONFIRM'; inp.dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(300);
        if (gone()) return 'left';
        var sure = one('.swal2-confirm');
        if (!sure) throw new Error('The CONFIRM box closed before it could be confirmed.');
        press(sure, 'Discharge: type CONFIRM and save'); break;
      }
    }
    for (var k4 = 0; k4 < 60; k4++) { await sleep(500); if (gone()) return 'left'; }
    // Still on the edit page. The save may have gone through all the same: the admissions list will tell.
    return 'unsure';
  }

  // Who is this chart?
  // TODO(live): on an inquiry page this takes the FIRST /client/index/<number> link in the page as this person's
  // chart. Check that the inquiry page of a not-admitted person has no such link to anyone else (a recent
  // patients menu, a duplicate list). Chart check does not use this: it matches the census row by inquiry id.
  async function patient() {
    var cid = (location.pathname.match(/\/client\/index\/(\d+)/) || [])[1];
    var inq = (location.pathname.match(/\/inquiry\/show\/(\d+)/) || [])[1];
    if (!cid && inq) { var ih = await (await chotFetch('/inquiry/show/' + inq, { credentials: 'same-origin' })).text(); cid = (ih.match(/\/client\/index\/(\d+)/) || [])[1]; }
    if (!cid) throw new Error('Open the patient\'s chart first.');
    var cen = await post('/home/census', { draw: 1, start: 0, length: 2000, 'programfilter[]': 0 });
    var row = (cen.data || []).find(function (r) { return String(r.client_id) === String(cid) && /Cross Hope/i.test(strip(r.location)); });
    if (!row) throw new Error('This patient isn\'t on today\'s CrossHope census, so there\'s no active admission to change.');
    inq = inq || String(row.inquiry_id);
    var adm = await post('/admission/getadmissionsdatatable', { inquiry_id: inq, client_id: cid, profile: 'client', draw: 1 });
    var cur = (adm.data || []).find(function (a) { return /admitted/i.test(strip(a.status)); });
    if (!cur) throw new Error('Couldn\'t find an open admission for this patient.');
    var nm = String(row.lnamefname || '').split('|');
    // The census can hand the name over all in lower case (seen live, 6 Dec 2026). For the screen it is
    // put in title case. A name that already has both capitals and small letters is left as it was typed.
    var asTyped = function (x) { x = strip(x); return /[a-z]/.test(x) && /[A-Z]/.test(x) ? x : tc(x); };
    var first = asTyped(nm[1]), last = asTyped(nm[0]);
    return { cid: cid, inq: inq, adm: String(cur.id), program: strip(row.pgmname), payer: strip(row.payor), name: (first + ' ' + last).trim(), short: first + ' ' + last.slice(0, 1).toUpperCase() + '.', since: row.datepgmadmission || '', admDate: String(cur.datetimeadmission || '') };
  }

  // ---------------- Discharge ----------------
  var DC = {
    done: { label: 'Completed the program', type: '1', code: '01' },
    left: { label: 'Left on their own / against advice', type: '3', code: '07' },
    staff: { label: 'Staff discharged them', type: '2', code: '01' },
    hosp: { label: 'Went to a medical hospital', type: '5', code: '02' },
    psych: { label: 'Went to a psychiatric hospital', type: '5', code: '65' }
  };
  async function openDischarge() {
    var P;
    box('Discharge', '<p>Loading...</p>');
    try { P = await patient(); } catch (e) { box('Discharge', '<p style="color:#b91c1c">' + esc(e.message) + '</p>'); return; }
    var now = CT();
    // 0.3.0: the payer shown is the chart's own active Primary. The census row's payer can lag behind an insurance
    // change made the same day (seen live 6 Dec 2026: the box said Medicaid Arkansas after BCBS became Primary).
    try { var prRows = await CK.readPayerRows({ clientId: P.cid }); var prim0 = prRows && prRows.filter(function (r) { return r.active === true && r.primary; })[0]; if (prim0 && prim0.name) P.payer = prim0.name; } catch (e) {}
    box('Discharge ' + P.short, '<p style="margin:6px 0">' + esc(P.name) + ' is in <b>' + esc(P.program) + '</b>' + (P.payer ? ' (' + esc(P.payer) + ')' : '') + '.</p>' +
      '<p style="margin:10px 0 4px"><b>Why are they leaving?</b></p>' +
      Object.keys(DC).map(function (k) { return '<label style="display:block;margin:4px 0;color:#111;font-weight:400;opacity:1"><input type="radio" name="chot-dc-why" value="' + k + '"> ' + esc(DC[k].label) + '</label>'; }).join('') +
      '<p style="margin:10px 0 4px"><b>When did they leave?</b> <input id="chot-dc-d" type="date" value="' + now.date + '"> <input id="chot-dc-t" type="time" value="' + now.time + '"></p>' +
      '<div style="font-size:13px;color:#555">"Last night" means 8:00 PM, "this morning" 9:00 AM. Use the last day they were here.</div>' +
      '<p style="margin:10px 0 4px"><b>What happened</b> (one line, it goes in the discharge reason)</p><input id="chot-dc-r" style="width:100%;box-sizing:border-box;padding:6px" placeholder="e.g. Left after group, told staff she was going home">' +
      '<div id="chot-dc-log" style="margin:10px 0;font-size:14px"></div><button type="button" id="chot-dc-go" style="' + btnCss + '">Check and discharge</button>', '#b91c1c');
    $id('chot-dc-go').onclick = async function () {
      var why = (document.querySelector('input[name=chot-dc-why]:checked') || {}).value;
      var dd = $id('chot-dc-d').value, tt = $id('chot-dc-t').value, rr = $id('chot-dc-r').value.trim();
      var lg = $id('chot-dc-log');
      if (!why || !dd || !tt || rr.length < 5) { lg.innerHTML = '<span style="color:#b91c1c">Pick a reason, the date and time, and write what happened.</span>'; return; }
      if (dd > CT().date) { lg.innerHTML = '<span style="color:#b91c1c">The date can\'t be in the future.</span>'; return; }
      // look for attendance after the discharge date
      lg.textContent = 'Checking attendance after ' + mdy(dd) + '...';
      var later = [];
      var dt = new Date(dd + 'T12:00:00');
      for (var i = 1; i <= 7; i++) {
        var x = new Date(dt.getTime() + i * 864e5); var iso = x.toISOString().slice(0, 10); if (iso > CT().date) break;
        try { var a = await post('/attendance/attendeddatatable', { location_id: 21, datechosen: iso, service_id: 0, draw: 1, start: 0, length: 1000 }); if ((a.data || []).some(function (r) { return strip(r.name).toLowerCase().indexOf(P.name.split(' ').slice(-1)[0].toLowerCase()) > -1 && strip(r.name).toLowerCase().indexOf(P.name.split(' ')[0].toLowerCase()) > -1; })) later.push(mdy(iso)); } catch (e) {}
      }
      if (later.length) { lg.innerHTML = '<span style="color:#b91c1c">Stopped. ' + esc(P.short) + ' has attendance marked after the discharge date (' + later.join(', ') + '). Check the date, or ask Mendy.</span>'; return; }
      if (!confirm((practiceOn() ? 'PRACTICE RUN. Nothing will be saved.\n\n' : '') + 'Discharge ' + P.name + ' on ' + mdy(dd) + ' at ' + t12(tt) + ' (' + DC[why].label + ')? This can\'t be undone here.')) return;
      state.running = true; $id('chot-dc-go').disabled = true;
      // `pressed` turns true the moment LightningStep's Save has really been clicked. From then on the discharge
      // may have gone through whatever happens next, so nothing is said until the admissions list has been read.
      var fr, pressed = false, trouble = null;
      try {
        lg.textContent = 'Opening the admission...';
        fr = await frame('/admission/' + P.adm + '/edit');
        var w = fr.contentWindow, $ = w.jQuery, d = w.document; await idle(w);
        var radio = d.querySelector('input[name=status][value=Discharged]');
        if (!radio) throw new Error('No Discharged option on the admission page.');
        radio.click(); $(radio).trigger('change'); await sleep(600);
        var S = function (n, v) { var el = d.querySelector('[name="' + n + '"]'); if (!el) throw new Error('missing ' + n); $(el).val(v).trigger('input').trigger('change'); };
        S('datedischarge', dd); S('timedischarge', tt); S('dctype_id', DC[why].type); await sleep(300); S('dcstatuscode', DC[why].code); S('dcreason', rr + ' (entered with ' + TOOL + ')');
        var fu = d.getElementById('isfollowup'); if (fu && fu.checked) { var fl = d.querySelector('label[for="isfollowup"]'); if (fl) fl.click(); if (fu.checked) { fu.checked = false; $(fu).trigger('change'); } }
        await sleep(400);
        var chk = { date: d.querySelector('[name=datedischarge]').value, time: d.querySelector('[name=timedischarge]').value, type: d.querySelector('[name=dctype_id]').value, code: d.querySelector('[name=dcstatuscode]').value, follow: fu ? fu.checked : false };
        if (chk.date !== dd || chk.time.slice(0, 5) !== tt || chk.type !== DC[why].type || chk.code !== DC[why].code || chk.follow) throw new Error('The form didn\'t take the values (' + JSON.stringify(chk) + '). Nothing was saved.');
        lg.textContent = 'Saving the discharge...';
        press(d.getElementById('btnsubmit'), 'Discharge: save the discharge');
        pressed = true;
        await approveFlow(w, 'Discharge entered with ' + TOOL + ': ' + rr, function (m) { lg.textContent = m + '...'; }, '/admission/' + P.adm + '/edit');
      } catch (e) {
        if (!pressed) {
          // Before Save: nothing was sent.
          state.running = false; try { if (fr) fr.remove(); } catch (x) {}
          if (e && e.practice) {
            // Practice mode: the form was filled in and checked in a hidden frame, then thrown away.
            // TODO(live): confirm that opening /admission/<id>/edit, picking Discharged and filling the fields
            // WITHOUT clicking Save changes nothing in LightningStep (no row in the admission's Activity History).
            // Until that is checked, practise Discharge on a Demo patient only.
            $id('chot-dc-go').disabled = false;
            lg.innerHTML = '<div style="background:#fffbeb;border:2px solid #d97706;border-radius:8px;padding:10px"><b>Practice run finished. Nothing was saved.</b> ' + esc(P.short) + ' is still admitted.<br>A real run saves the discharge for ' + mdy(dd) + ' at ' + esc(t12(tt)) + ' (' + esc(DC[why].label) + ').</div>';
            return;
          }
          lg.innerHTML = '<div style="background:#fef2f2;border:2px solid #b91c1c;border-radius:8px;padding:10px"><b>Stopped.</b> ' + esc(e.message) + '<br>Check the Admissions tab before trying again.</div>';
          return;
        }
        // After Save: the save may have worked all the same. Keep what went wrong, and look before saying anything.
        trouble = e;
      }
      // What decides is LightningStep's own admissions list, not where the frame ended up: up to 10 reads,
      // 1.5 seconds apart, until this admission says Discharged. The frame stays until then, so a save that is
      // still on its way is not cut off.
      lg.textContent = 'Checking that LightningStep shows the discharge...';
      var ok = false;
      for (var n = 0; n < 10 && !ok; n++) {
        if (n) await sleep(1500);
        try {
          var adm = await post('/admission/getadmissionsdatatable', { inquiry_id: P.inq, client_id: P.cid, profile: 'client', draw: 1 });
          var row = (adm.data || []).find(function (a) { return String(a.id) === P.adm; });
          ok = !!(row && /discharg/i.test(strip(row.status)));
        } catch (x) {}
      }
      try { if (fr) fr.remove(); } catch (x) {}
      state.running = false;
      lg.innerHTML = ok ? '<div style="background:#f0fdf4;border:2px solid #166534;border-radius:8px;padding:10px"><b>Done.</b> ' + esc(P.short) + ' is discharged as of ' + mdy(dd) + ' at ' + esc(t12(tt)) + ' (' + esc(DC[why].label) + ').<br>Unity Living: tell Jason the discharge date if they live there.</div>'
        : '<div style="background:#fef2f2;border:2px solid #b91c1c;border-radius:8px;padding:10px"><b>LightningStep didn\'t confirm the discharge.</b> Open the Admissions tab and look before you try again.' +
          (trouble && trouble.message ? '<div style="margin-top:6px;font-size:13px;color:#555">What the tool saw: ' + esc(trouble.message) + '</div>' : '') + '</div>';
    };
  }

  return { openDischarge: openDischarge, post: post, strip: strip, busy: function () { return !!state.running; } };
})();

