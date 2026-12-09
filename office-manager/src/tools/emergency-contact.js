// ---------- Emergency contact (0.3.0) ----------
// Adds one emergency contact to a chart: the same New Contact page and fields New patient's step 5 uses
// (/contact/create/<inquiry>, form action /contact: fname, lname, reltoclient (free text), hphone, cphone, usstate,
// isemergencycontact). Both phone boxes get the number: the chart's emergency box shows the home and work lines.
// Seen 6 Dec 2026: opening /contact/create/<inquiry> does not make a contact row by itself (a demo inquiry still had
// none afterwards). Practice mode still treats it as a save, like every other /create page.
// The read-back: the chart page lists each contact as /contact/<id>/edit. A new id must show up, and that contact's
// page must have "Use as Emergency Contact" ticked and the first name she typed.
var ECN = (function () {
  var $id = function (id) { return document.getElementById(id); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var COLOR = '#c2410c';
  var btnCss = 'padding:9px 16px;border-radius:8px;border:0;background:' + COLOR + ';color:#fff;font-weight:600;cursor:pointer;font-size:15px';
  var RED = 'background:#fef2f2;border:2px solid #b91c1c;border-radius:8px;padding:10px;margin:8px 0;color:#111';
  var AMBER = 'background:#fffbeb;border:2px solid #d97706;border-radius:8px;padding:10px;margin:8px 0;color:#111';
  var GREEN = 'background:#f0fdf4;border:2px solid #166534;border-radius:8px;padding:12px;color:#111';
  var RELS = ['Mother', 'Father', 'Wife', 'Husband', 'Partner', 'Sister', 'Brother', 'Daughter', 'Son', 'Grandmother', 'Grandfather', 'Aunt', 'Uncle', 'Cousin', 'Friend', 'Sponsor', 'Case Manager'];
  var state = { running: false };
  var plain = function (msg) { var e = new Error(msg); e.plain = true; return e; };
  var inp = function (id, ph, w, extra) { return '<input id="' + id + '" placeholder="' + esc(ph || '') + '"' + (extra || '') + ' style="width:' + (w || '100%') + ';box-sizing:border-box;padding:5px;border:1px solid #bbb;border-radius:6px">'; };

  function box(html) {
    var b = $id('chot-ecn');
    if (!b) {
      b = document.createElement('div'); b.id = 'chot-ecn';
      b.style.cssText = 'position:fixed;top:40px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;border:3px solid ' + COLOR + ';border-radius:12px;padding:16px;width:min(600px,96vw);max-height:88vh;overflow:auto;font:15px system-ui,"Segoe UI",sans-serif;color:#111;box-shadow:0 8px 30px rgba(0,0,0,.3)';
      document.body.appendChild(b);
    }
    b.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">Emergency contact</b><button type="button" id="chot-ecn-x" style="font-size:22px;border:0;background:none;cursor:pointer" title="Close">&times;</button></div>' + html;
    $id('chot-ecn-x').onclick = function () { if (state.running) { alert('Still working. Please wait until it finishes.'); return; } b.remove(); };
    return b;
  }

  // The chart page (read once): the inquiry id, the contact ids, and whether an emergency contact shows.
  async function chart(clientId) {
    var res = await chotFetch('/client/index/' + encodeURIComponent(clientId) + '?section=finance', { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    if (!res.ok || String(res.url || '').indexOf('/client/index/' + clientId) < 0) return null;
    var html = await res.text();
    return { html: html, inquiryId: (html.match(/\/contact\/create\/(\d+)/) || html.match(/\/inquiry\/show\/(\d+)/) || [])[1] || '', ids: uniq((html.match(/\/contact\/(\d+)\/edit/g) || []).map(function (x) { return x.match(/\d+/)[0]; })), emergency: parseEmergency(html) };
  }

  async function open() {
    if (state.running) { alert('Still working. Please wait until it finishes.'); return; }
    if ($id('chot-ecn')) { $id('chot-ecn').remove(); return; }
    box('<p style="margin:8px 0">Reading the chart...</p>');
    var ctx = { clientId: (location.pathname.match(/\/client\/index\/(\d+)/) || [])[1] || '', inquiryId: (location.pathname.match(/\/inquiry\/show\/(\d+)/) || [])[1] || '' };
    var C = null;
    try {
      if (!ctx.clientId) { try { await CK.readAdmission(ctx); } catch (e) {} }
      if (!ctx.clientId) throw plain('Open the patient\'s chart first, then click Emergency contact.');
      C = await chart(ctx.clientId);
      if (!C) throw plain('The chart could not be read. Make sure you are signed in to LightningStep, then click Emergency contact again.');
      ctx.inquiryId = ctx.inquiryId || C.inquiryId;
      if (!ctx.inquiryId) throw plain('The chart\'s inquiry could not be found. Nothing was changed. Tell Mendy.');
    } catch (e) { if ($id('chot-ecn')) box('<p style="margin:8px 0;color:#b91c1c">' + esc(e && e.plain ? e.message : 'The chart could not be read.') + '</p>'); return; }
    if (!$id('chot-ecn')) return;
    form(ctx, C);
  }

  function form(ctx, C) {
    var has = C.emergency && Array.isArray(C.emergency.list) && C.emergency.list.length > 0;
    box((has ? '<div style="' + AMBER + '">This chart already has an emergency contact. Add another only if the patient gives you a second one.</div>' : '<p style="margin:6px 0">No emergency contact is on this chart yet.</p>') +
      '<table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:6px">' +
      '<tr><td style="padding:4px 8px 4px 0;color:#555;white-space:nowrap">First name</td><td>' + inp('chot-ecn-first', '', '70%') + '</td></tr>' +
      '<tr><td style="padding:4px 8px 4px 0;color:#555;white-space:nowrap">Last name</td><td>' + inp('chot-ecn-last', '', '70%') + '</td></tr>' +
      // 0.3.3: Phone comes before Relationship. On her PC the Relationship suggestion list covered the Phone box.
      '<tr><td style="padding:4px 8px 4px 0;color:#555;white-space:nowrap">Phone</td><td>' + inp('chot-ecn-phone', '10 numbers', '40%', ' inputmode="tel"') + '</td></tr>' +
      '<tr><td style="padding:4px 8px 4px 0;color:#555;white-space:nowrap">Relationship</td><td>' + inp('chot-ecn-rel', 'Pick or type: Mother, Friend...', '70%', ' list="chot-ecn-rels"') + '<datalist id="chot-ecn-rels">' + RELS.map(function (r) { return '<option value="' + r + '">'; }).join('') + '</datalist></td></tr>' +
      '</table>' +
      '<div style="color:#555;font-size:12px;margin-top:4px">The patient gives you this person. An emergency contact is not a release of information: for that, use the ROI button.</div>' +
      '<div id="chot-ecn-m" style="margin:10px 0;font-size:14px;color:#555">' + (practiceOn() ? 'Practice mode is on, so nothing will be saved.' : 'Nothing is saved until you click <b>Add emergency contact</b>.') + '</div>' +
      '<button type="button" id="chot-ecn-go" style="' + btnCss + '">' + (practiceOn() ? 'Practice run (saves nothing)' : 'Add emergency contact') + '</button>');
    // 0.5.0 drafts: what she types here is kept in this tab until it is saved (key: this chart).
    var key = 'ecn|' + ctx.clientId, b = $id('chot-ecn'), kx = DRAFT.extra(key);
    DRAFT.attach(b, key);
    if (DRAFT.restore(b, key) || kx.saving) {
      DRAFT.note(b, key, function () { form(ctx, C); }, kx.saving ? 'This emergency contact was being saved when the box closed or the page changed. Open Contacts on the chart first: it may be there already.' : null);
      DRAFT.extra(key, { saving: false });
    }
    $id('chot-ecn-go').onclick = function () {
      var f = { first: tc($id('chot-ecn-first').value.trim()), last: tc($id('chot-ecn-last').value.trim()), rel: tc($id('chot-ecn-rel').value.trim()), phone: $id('chot-ecn-phone').value.replace(/\D/g, '') };
      if (f.phone.length === 11 && f.phone.charAt(0) === '1') f.phone = f.phone.slice(1);
      var miss = [];
      if (!f.first) miss.push('first name'); if (!f.last) miss.push('last name'); if (!f.rel) miss.push('relationship');
      if (f.phone.length !== 10) miss.push('a phone number with 10 numbers');
      if (miss.length) { $id('chot-ecn-m').innerHTML = '<span style="color:#b91c1c">Fill in: ' + miss.join(', ') + '.</span>'; return; }
      if (!practiceOn()) DRAFT.extra(key, { saving: true });
      run(ctx, C, f);
    };
  }

  async function run(ctx, C, f) {
    state.running = true;
    var steps = ['Fill in the New Contact page', 'Save', 'Read the chart back'];
    box('<p style="margin:6px 0">' + (practiceOn() ? 'Practice run. Nothing is being saved.' : 'Saving. Don\'t close this box or leave the page.') + '</p><ol style="margin:8px 0 8px 18px;padding:0;line-height:1.8">' + steps.map(function (s, i) { return '<li id="chot-ecn-s' + i + '">' + esc(s) + ' <span></span></li>'; }).join('') + '</ol><div id="chot-ecn-m" style="margin:10px 0"></div>');
    var mark = function (i, ok, note) { var li = $id('chot-ecn-s' + i); if (!li) return; li.style.color = ok === true ? '#166534' : ok === false ? '#b91c1c' : ok === 'practice' ? '#b45309' : '#111'; li.querySelector('span').textContent = (ok === true ? '✓ ' : ok === false ? '✗ ' : ok === 'practice' ? '' : '… ') + (note || ''); };
    var done = function (html) { state.running = false; var m = $id('chot-ecn-m'); if (m) m.innerHTML = html; };
    var who = f.first + ' ' + f.last + ' (' + f.rel + ')';
    var fr = null, pressed = false, i = 0;
    try {
      mark(0, null, 'working');
      fr = await NP.frame('/contact/create/' + ctx.inquiryId, 'Emergency contact: open the New Contact page and save the contact', ['fname', 'lname', 'reltoclient', 'hphone', 'cphone', 'usstate', 'isemergencycontact']);
      var w = fr.contentWindow; await NP.idle(w);
      var $ = w.jQuery;
      var cf = [].find.call(w.document.forms, function (x) { return /\/contact$/.test(x.getAttribute('action') || ''); });
      if (!cf) throw plain('The New Contact page did not open. Nothing was saved.');
      var hid = cf.querySelector('[name="inquiry_id"]');
      if (!hid || String(hid.value) !== String(ctx.inquiryId)) throw plain('The New Contact page is for another inquiry. Nothing was saved. Tell Mendy.');
      var sv = function (n, val) { var el = cf.querySelector('[name="' + n + '"]'); if (!el) throw plain('The New Contact page has no "' + n + '" box. Nothing was saved. Tell Mendy.'); $(el).val(val).trigger('input').trigger('change'); };
      sv('fname', f.first); sv('lname', f.last); sv('reltoclient', f.rel);
      sv('hphone', f.phone); sv('cphone', f.phone);
      if (cf.querySelector('[name="usstate"]')) sv('usstate', 'AR');
      var ec = cf.querySelector('[name="isemergencycontact"]');
      if (!ec) throw plain('The New Contact page has no "Use as Emergency Contact" box. Nothing was saved. Tell Mendy.');
      if (!ec.checked) ec.click();
      await sleep(400);
      var fd = new FormData(cf), g = function (k) { return String(fd.get(k) || '').trim(); };
      var bad = [];
      if (g('fname') !== f.first) bad.push('first name'); if (g('lname') !== f.last) bad.push('last name');
      if (g('reltoclient') !== f.rel) bad.push('relationship'); if (g('hphone').replace(/\D/g, '') !== f.phone && g('cphone').replace(/\D/g, '') !== f.phone) bad.push('phone');
      if (!fd.has('isemergencycontact')) bad.push('emergency contact box');
      if (bad.length) throw plain('The New Contact page did not take: ' + bad.join(', ') + '. Nothing was saved. Tell Mendy.');
      var sb = [].find.call(cf.querySelectorAll('button,input[type=submit]'), function (b) { return /save/i.test(b.textContent || b.value); });
      if (!sb) throw plain('The New Contact page has no Save button. Nothing was saved. Tell Mendy.');
      mark(0, true, 'checked'); i = 1; mark(1, null, 'working');
      press(sb, 'Emergency contact: save the contact', cf);
      pressed = true;
      for (var k = 0; k < 40; k++) { await sleep(500); var u = ''; try { u = w.location.pathname; } catch (x) {} if (u && !/\/contact\/create\//.test(u)) break; }
      mark(1, true, 'sent'); i = 2;
    } catch (e) {
      try { if (fr) fr.remove(); } catch (x) {}
      if (e && e.practice) {
        mark(i, 'practice', '(practice: not saved)'); for (var q = i + 1; q < steps.length; q++) mark(q, 'practice', '(practice: not run)');
        done('<div style="' + AMBER + '"><b>Practice run finished. Nothing was saved.</b><br>A real run adds ' + esc(who) + ', phone ' + esc(f.phone) + ', as the emergency contact on this chart, then reads the chart back.</div>');
        return;
      }
      if (!pressed) {
        DRAFT.extra('ecn|' + ctx.clientId, { saving: false }); // 0.5.0: nothing was sent, so what she typed is still good
        mark(i, false, 'stopped'); done('<div style="' + RED + '"><b>Stopped.</b> ' + esc(e && e.plain ? e.message : String((e && e.message) || e) + ' Nothing was saved.') + '</div><button type="button" id="chot-ecn-back" style="margin-top:6px;padding:5px 12px;border-radius:6px;border:1px solid #555;background:#fff;cursor:pointer">Back to the form (what you typed is kept)</button>');
        if ($id('chot-ecn-back')) $id('chot-ecn-back').onclick = function () { form(ctx, C); };
        return;
      }
    }
    // What decides: a new contact id on the chart page whose own page says emergency contact, with this first name.
    mark(2, null, 'checking');
    var okId = '';
    for (var n = 0; n < 10 && !okId; n++) {
      if (n) await sleep(1500);
      try {
        var C2 = await chart(ctx.clientId);
        var fresh = C2 ? C2.ids.filter(function (x) { return C.ids.indexOf(x) < 0; }) : [];
        for (var j = 0; j < fresh.length && !okId; j++) {
          var r = await chotFetch('/contact/' + fresh[j] + '/edit', { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
          if (!r.ok) continue;
          var doc = new DOMParser().parseFromString(await r.text(), 'text/html');
          var e1 = doc.querySelector('[name="isemergencycontact"]'), fn = doc.querySelector('[name="fname"]');
          if (e1 && e1.hasAttribute('checked') && fn && String(fn.getAttribute('value') || '').trim().toLowerCase() === f.first.toLowerCase()) okId = fresh[j];
        }
      } catch (x) {}
    }
    try { if (fr) fr.remove(); } catch (x) {}
    mark(2, !!okId, okId ? 'on the chart' : 'not seen yet');
    if (!okId) { done('<div style="' + RED + '"><b>LightningStep didn\'t confirm it.</b> The new emergency contact does not show on the chart. Open Contacts on the chart and look before you try again.</div>'); return; }
    DRAFT.clear('ecn|' + ctx.clientId); // 0.5.0: saved and checked: nothing kept
    done('<div style="' + GREEN + '"><b>Done. ' + esc(who) + ' is the emergency contact.</b><div style="margin-top:6px">Phone: ' + esc(f.phone) + '.</div><div style="margin-top:8px">Click <b>Chart check</b> to see what is still missing.</div></div>');
  }

  return { open: open, busy: function () { return !!state.running; } };
})();

