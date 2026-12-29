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
    $id('chot-dc-x').onclick = function () { if (state.running || state.checking) { alert('Still working. Please wait until it finishes.'); return; } b.remove(); };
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
  async function approveFlow(w, reason, log, editPath, seen) {
    seen = seen || {};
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
    press(okBtn, 'Discharge: confirm the approval box'); seen.approval = true;
    // SweetAlert: type CONFIRM
    var typed = false;
    for (var k3 = 0; k3 < 30; k3++) {
      await sleep(400);
      if (gone()) return 'left';
      // Seen live 9 Dec 2026: the box to type CONFIRM in is LightningStep's own #finalConfirm inside the pop-up; the
      // pop-up's standard .swal2-input is there but hidden. (Before this fix the tool waited for .swal2-input, never
      // typed CONFIRM, and ended on "didn't confirm" with nothing saved.)
      var inp = [one('#finalConfirm'), one('.swal2-input')].concat(all('.swal2-popup input[type="text"]')).filter(function (x) { return x && shown(x); })[0];
      if (inp) {
        inp.value = 'CONFIRM';
        ['input', 'keyup', 'change'].forEach(function (ev) { inp.dispatchEvent(new w.Event(ev, { bubbles: true })); });
        await sleep(300);
        if (gone()) return 'left';
        var sure = one('.swal2-confirm');
        if (!sure) throw new Error('The CONFIRM box closed before it could be confirmed.');
        press(sure, 'Discharge: type CONFIRM and save'); typed = true; break;
      }
    }
    if (!typed && !gone()) throw new Error('The box to type CONFIRM in didn\'t show.');
    for (var k4 = 0; k4 < 60; k4++) { await sleep(500); if (gone()) return 'left'; }
    // Still on the edit page. The save may have gone through all the same: the admissions list will tell.
    return 'unsure';
  }

  // Who is this chart?
  // TODO(live): on an inquiry page this takes the FIRST /client/index/<number> link in the page as this person's
  // chart. Check that the inquiry page of a not-admitted person has no such link to anyone else (a recent
  // patients menu, a duplicate list). Chart check does not use this: it matches the census row by inquiry id.
  // 0.5.0: `pick` is the patient picked in "Discharge a patient" ({ cid, inq }); without it, the open chart.
  async function patient(pick) {
    var cid = pick && pick.cid ? String(pick.cid) : (location.pathname.match(/\/client\/index\/(\d+)/) || [])[1];
    var inq = pick && pick.cid ? (pick.inq ? String(pick.inq) : '') : (location.pathname.match(/\/inquiry\/show\/(\d+)/) || [])[1];
    if (!cid && inq) { var ih = await (await chotFetch('/inquiry/show/' + inq, { credentials: 'same-origin' })).text(); cid = (ih.match(/\/client\/index\/(\d+)/) || [])[1]; }
    if (!cid) throw new Error('Open the patient\'s chart first.');
    var cen = await post('/home/census', { draw: 1, start: 0, length: 2000, 'programfilter[]': 0 });
    var row = (cen.data || []).find(function (r) { return String(r.client_id) === String(cid) && /Cross Hope/i.test(strip(r.location)); });
    if (!row) throw new Error('This patient isn\'t on today\'s CrossHope census, so there\'s no active admission to change.');
    inq = inq || String(row.inquiry_id);
    var adm = await post('/admission/getadmissionsdatatable', { inquiry_id: inq, client_id: cid, profile: 'client', draw: 1 });
    var open = (adm.data || []).filter(function (a) { return /admitted/i.test(strip(a.status)); }), cur = open[0];
    if (!cur) throw new Error('Couldn\'t find an open admission for this patient.');
    if (open.length > 1) throw new Error('This patient has ' + open.length + ' open admissions in LightningStep. Tell Mendy: he picks which one ends.');
    var nm = String(row.lnamefname || '').split('|');
    // The census can hand the name over all in lower case (seen live, 6 Dec 2026). For the screen it is
    // put in title case. A name that already has both capitals and small letters is left as it was typed.
    var asTyped = function (x) { x = strip(x); return /[a-z]/.test(x) && /[A-Z]/.test(x) ? x : tc(x); };
    var first = asTyped(nm[1]), last = asTyped(nm[0]);
    var ad = String(cur.datetimeadmission || ''), m1 = ad.match(/(\d{4})-(\d{2})-(\d{2})/), m2 = ad.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    var admIso = m1 ? m1[1] + '-' + m1[2] + '-' + m1[3] : m2 ? m2[3] + '-' + ('0' + m2[1]).slice(-2) + '-' + ('0' + m2[2]).slice(-2) : '';
    return { cid: cid, inq: inq, adm: String(cur.id), admIso: admIso, first: strip(nm[1]).toLowerCase(), last: strip(nm[0]).toLowerCase(), program: strip(row.pgmname), payer: strip(row.payor), name: (first + ' ' + last).trim(), short: first + ' ' + last.slice(0, 1).toUpperCase() + '.', since: row.datepgmadmission || '', admDate: String(cur.datetimeadmission || '') };
  }

  // 0.5.0: after the discharge, is the patient off the census? A discharge for an earlier day drops the days after
  // it, so today's census should no longer list them. A discharge for today keeps today as their last census day.
  async function censusStep(P, dd) {
    var today = CT().date, tries = 5;
    for (var n = 0; n < tries; n++) {
      if (n) await sleep(3000);
      try {
        var cen = await post('/home/census', { draw: 1, start: 0, length: 2000, 'programfilter[]': 0 });
        var mine = (cen.data || []).filter(function (r) { return String(r.client_id) === String(P.cid) && /Cross Hope/i.test(strip(r.location)); });
        // Same-day discharge: today stays as the last census day, marked discharged (isdc 1).
        if (dd >= today) { if (!mine.length || mine.some(function (r) { return String(r.isdc) === '1'; })) return ['ok', 'Census: today (' + mdy(today) + ') is their last day, marked discharged.']; continue; }
        if (!mine.length) return ['ok', 'Census: off the census after ' + mdy(dd) + '.'];
      } catch (e) { if (n === tries - 1) return ['warn', 'Census: couldn\'t read it. Look at the census to make sure they are off it.']; }
    }
    return ['warn', dd >= today ? 'Census: today\'s census doesn\'t show them as discharged yet. Look again in a few minutes, then tell Mendy.' : 'Census: still on today\'s census. Tell Mendy.'];
  }
  // 0.5.0: the admission's own history (Activity History). After a discharge with the review step, LightningStep runs
  // a job that drops the census days after the date, takes them off future group events and turns auto-charge off
  // (seen live 26 Oct and 17 Nov 2026: "Starting/Finished job for admission changes", "Is Auto Charge updated from:
  // 1 to: 0"). Only counts are read here, before and after the save, so an older job on the same admission can't count.
  // Every row: the list pages when asked (seen 9 Dec 2026), so the read asks for all of them.
  async function history(adm) {
    try {
      var r = await chotFetch('/activity/datatable/admissions/' + encodeURIComponent(adm) + '?start=0&length=5000', { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json' } });
      if (!r.ok) return null;
      // Seen live 9 Dec 2026: JSON { data: [{ id, description, ... }] }, descriptions with <b> tags around the values.
      var raw = await r.text(), t = raw;
      try { var j = JSON.parse(raw); if (j && Array.isArray(j.data)) t = j.data.map(function (x) { return x && typeof x === 'object' ? Object.keys(x).map(function (k) { return String(x[k] == null ? '' : x[k]); }).join(' ') : String(x); }).join('\n'); } catch (e) {}
      t = t.replace(/<[^>]*>/g, ' ').replace(/[ \t]+/g, ' ');
      var c = function (re) { return (t.match(re) || []).length; };
      return { finished: c(/Finished job for admission changes/gi), started: c(/Starting job for admission changes/gi), autocharge: c(/Is Auto Charge updated from:?\s*1 to:?\s*0/gi) };
    } catch (e) { return null; }
  }
  async function jobStep(P, before, expect, log) {
    if (!before) return [expect ? 'warn' : 'info', 'Activity History: couldn\'t be read before the save, so the update job wasn\'t checked. Look at the admission\'s Activity History.'];
    var h = null;
    // Seen live 9 Dec 2026: the job can finish 30 seconds or more after CONFIRM, so this waits up to 2 minutes.
    for (var n = 0; n < (expect ? 40 : 1); n++) { // a discharge for today has no job to wait for
      if (n) { await sleep(3000); if (log) log('Waiting for LightningStep to finish updating (' + (n * 3) + ' seconds)'); }
      h = await history(P.adm);
      if (h && h.finished > before.finished) break;
    }
    var off = h && h.autocharge > before.autocharge ? ' Auto-charge was turned off.' : '';
    if (h && h.finished > before.finished) return ['ok', 'Activity History: LightningStep finished its update job (census days, charges, group events).' + off];
    if (!expect) return ['info', 'Activity History: no update job was needed (a discharge for today has no later days to drop).' + off];
    if (h && h.started > before.started) return ['warn', 'Activity History: LightningStep started its update job but it hasn\'t finished yet. Look again in a few minutes. If it never finishes, tell Mendy.'];
    return ['warn', 'Activity History: the update job for the change doesn\'t show yet. Look at the admission\'s Activity History in a few minutes. If it isn\'t there, tell Mendy.'];
  }
  // 0.5.0: what the admissions list now says for this admission: the date and the type she picked.
  var TYPES = { '1': 'Successful', '2': 'Other Than Successful', '3': 'Against Staff Advice', '4': 'At Staff Request', '5': 'Transfer to Different Level of Care' };
  function rowStep(row, dd, why) {
    // Seen live 9 Dec 2026: dctype reads "Discharge Other Than Successful" (with "Discharge " in front).
    var dt = strip(row && row.datedischargetransfer), ty = strip(row && row.dctype).replace(/^discharge\s+/i, ''), want = DC[why].type;
    var dateOk = dt.indexOf(dd) > -1 || dt.indexOf(mdy(dd)) > -1;
    var typeOk = ty === want || ty.toLowerCase() === String(TYPES[want] || '').toLowerCase();
    if (dateOk && typeOk) return ['ok', 'Admissions list: discharge date ' + mdy(dd) + ', type ' + TYPES[want] + '.'];
    return ['warn', 'Admissions list shows ' + (dt ? 'date "' + dt + '"' : 'no date') + ' and ' + (ty ? 'type "' + ty + '"' : 'no type') + '. She picked ' + mdy(dd) + ', ' + TYPES[want] + '. Open the admission and check it. If it\'s wrong, tell Mendy.'];
  }
  // 0.5.0: notes and assessments dated after the discharge date (Staff Documentation, any staff). They must be
  // retired first (Connie: Entered in Error), or the date is wrong. Retired ones don't come back from this list.
  async function docsAfter(P, dd) {
    var from = new Date(dd + 'T12:00:00'); from = new Date(from.getTime() + 864e5).toISOString().slice(0, 10);
    var today = CT().date, out = [];
    if (from > today) return out;
    var q = { datestart: from, dateend: today, location_id: 0, staff_id: 0, client_id: P.cid, signed: '', episode_type: '', draw: 1, start: 0, length: 500 };
    var a = await post('/dbstaffdoc/getnotes', q), b = await post('/dbstaffdoc/getassessments', q);
    if (!a || !Array.isArray(a.data) || !b || !Array.isArray(b.data)) throw new Error('The documents list couldn\'t be read.');
    a.data.concat(b.data).forEach(function (r) {
      if (r.client_id == null || String(r.client_id) === '') throw new Error('The documents list didn\'t say whose notes they are.');
      if (String(r.client_id) !== String(P.cid)) return;
      if (/discharg|aftercare|after-care|d\/c\b/i.test(strip(r.notename || r.assessname))) return; // written after they leave, on purpose
      out.push(strip(r.notename || r.assessname || 'A document') + ' (' + strip(r.datedoc) + (strip(r.dss) === 'No' ? ', not signed' : '') + (r.staffname ? ', ' + strip(r.staffname) : '') + ')');
    });
    return out;
  }
  // 0.5.0: what is still on the calendar for them after today (read only). Group sessions and one-to-one visits
  // are counted apart. Rows that are cancelled, no-shows, deleted or completed don't count.
  async function calendarStep(P) {
    var now = CT(), nowIso = now.date + 'T' + now.time, groups = 0, visits = 0, other = 0, rows = [], total = 0, ok = false;
    try {
      for (var page = 1; page <= 5; page++) {
        var res = await chotFetch('/api/v1/inquiries/' + encodeURIComponent(P.inq) + '/appointments?timeframe=upcoming&page=' + page + '&per_page=10', { credentials: 'same-origin', headers: { 'Accept': 'application/json', 'X-Requested-With': 'XMLHttpRequest' } });
        if (!res.ok) break;
        var j = await res.json(); if (!j || !Array.isArray(j.data)) break;
        ok = true; rows = rows.concat(j.data); total = j.meta ? Number(j.meta.total) || 0 : 0;
        if (!j.data.length || rows.length >= total) break;
      }
    } catch (e) {}
    if (!ok) return ['warn', 'Calendar: couldn\'t read it. Look at their appointments.'];
    var gone = /^(deleted|noshow|client_cancelled|office_cancelled|completed)$/;
    rows.forEach(function (a) {
      if (!a || gone.test(String(a.status || '').trim().toLowerCase())) return;
      var d = String(a.start_date || '').slice(0, 10), t = String(a.start_time || '').match(/^(\d{1,2}):(\d{2})/);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      var when = d + 'T' + (t ? ('0' + t[1]).slice(-2) + ':' + t[2] : '23:59');
      if (when <= nowIso) return;
      var type = String(a.type || '').trim().toLowerCase();
      if (type === 'group') groups++; else if (type === 'appointment') visits++; else other++;
    });
    var more = total > rows.length ? ' (the list has more rows than were read)' : '';
    if (!groups && !visits && !other) return ['ok', 'Calendar: nothing left on it after today' + more + '.'];
    var parts = [];
    if (visits) parts.push(visits + ' appointment' + (visits > 1 ? 's' : ''));
    if (groups) parts.push(groups + ' group session' + (groups > 1 ? 's' : ''));
    if (other) parts.push(other + ' other calendar entr' + (other > 1 ? 'ies' : 'y'));
    return ['warn', 'Calendar: ' + parts.join(' and ') + ' still on the calendar after today' + more + '. Tell Mendy so they come off.'];
  }

  // 0.5.0: "Discharge a patient" in the main row. Type the name and pick the patient from today's CrossHope census
  // (PHP, IOP and Outpatient), then the same discharge as before. On a chart, that chart's patient is picked first.
  var fromPicker = false;
  function backLink() { return fromPicker ? '<div style="margin-top:12px"><button type="button" id="chot-dc-back" style="background:none;border:0;padding:0;color:#b91c1c;text-decoration:underline;cursor:pointer;font-size:14px">Pick a different patient</button></div>' : ''; }
  function wireBack() { var b = $id('chot-dc-back'); if (b) b.onclick = function () { if (!state.running && !state.checking) openPicker(true); }; }
  async function openPicker(again) {
    if (state.running || state.checking) { alert('Still working. Please wait until it finishes.'); return; }
    if ($id('chot-dc')) $id('chot-dc').__chotDraftKey = ''; // the picker keeps nothing, so leaving the page doesn't ask
    fromPicker = true;
    box('Discharge a patient', '<div style="margin:8px 0 6px;color:#333;font-size:14px">Type the patient\'s name, then click the right patient. The next screen asks why and when they left. Nothing is saved until you check it and click Check and discharge.</div>' +
      '<input id="chot-dc-q" placeholder="Patient name" autocomplete="off" data-nodraft style="width:100%;box-sizing:border-box;font-size:17px;padding:10px;border:2px solid #999;border-radius:8px">' +
      '<div id="chot-dc-pm" style="margin:8px 0;color:#555;font-size:14px">Loading the census...</div><div id="chot-dc-pr"></div>', '#b91c1c');
    var rows = [];
    try {
      var j = await post('/home/census', { draw: 1, start: 0, length: 2000, 'programfilter[]': 0 });
      var seen = {};
      rows = (j.data || []).filter(function (r) { return /Cross Hope/i.test(strip(r.location)); }).map(function (r) {
        var a = String(r.name || '').match(/<a\b[^>]*>([\s\S]*?)<\/a>/i), nm = String(r.lnamefname || '').split('|');
        var full = a ? strip(a[1]) : (tc(strip(nm[1] || '')) + ' ' + tc(strip(nm[0] || ''))).trim();
        return { cid: String(r.client_id || ''), inq: String(r.inquiry_id || ''), n: full, m: strip(r.mrn), p: strip(r.pgmname) };
      }).filter(function (r) { if (!r.cid || seen[r.cid]) return false; seen[r.cid] = 1; return true; });
    } catch (e) { var pm0 = $id('chot-dc-pm'); if (pm0) pm0.innerHTML = '<span style="color:#b91c1c">Couldn\'t load the census. Make sure you are signed in to LightningStep.</span>'; return; }
    var q = $id('chot-dc-q'), pm = $id('chot-dc-pm'), pr = $id('chot-dc-pr');
    if (!q) return; // closed meanwhile
    var row = function (r) {
      var d = document.createElement('div');
      d.style.cssText = 'padding:10px;border:2px solid #ccc;border-radius:8px;margin:5px 0;cursor:pointer';
      d.innerHTML = '<b></b> <span style="color:#555"></span>';
      d.querySelector('b').textContent = r.n;
      d.querySelector('span').textContent = (r.m ? 'MRN ' + r.m + ' \u00b7 ' : '') + r.p;
      d.onclick = function () { openDischarge({ cid: r.cid, inq: r.inq }); };
      return d;
    };
    var draw = function () {
      pr.innerHTML = '';
      var w = q.value.toLowerCase().replace(/,/g, ' ').trim().split(/\s+/).filter(Boolean);
      if (!w.length || w.join('').length < 2) { pm.textContent = 'Type at least two letters of the name.'; return; }
      var list = rows.filter(function (r) { var s2 = (r.n + ' ' + r.m).toLowerCase(); return w.every(function (x) { return s2.indexOf(x) > -1; }); }).slice(0, 15);
      var close = false;
      if (!list.length) { close = true; list = rows.filter(function (r) { var s2 = r.n.toLowerCase(); return w.some(function (x) { return x.length >= 3 && (s2.indexOf(x) > -1 || (x.length >= 4 && s2.indexOf(x.slice(0, 4)) > -1)); }); }).slice(0, 10); }
      list.forEach(function (r) { pr.appendChild(row(r)); });
      pm.textContent = !list.length ? 'No one on today\'s CrossHope census matches. Only admitted patients can be discharged.' : close ? 'No exact match. Did you mean one of these? Click the right patient.' : 'Click the right patient.';
    };
    q.oninput = draw;
    // On a chart: that patient first.
    var here = (location.pathname.match(/\/client\/index\/(\d+)/) || [])[1], hereInq = (location.pathname.match(/\/inquiry\/show\/(\d+)/) || [])[1];
    var cur = rows.filter(function (r) { return (here && r.cid === here) || (hereInq && r.inq === hereInq); })[0];
    if (cur && !again) { pm.textContent = 'This chart\'s patient. Click to go on, or type another name.'; pr.appendChild(row(cur)); }
    else pm.textContent = rows.length ? 'Type at least two letters of the name.' : 'No one is on today\'s CrossHope census.';
    q.focus();
  }

  // ---------------- Discharge ----------------
  var DC = {
    done: { label: 'Completed the program', type: '1', code: '01' },
    left: { label: 'Left on their own / against advice', type: '3', code: '07' },
    staff: { label: 'Staff discharged them', type: '2', code: '01' },
    hosp: { label: 'Went to a medical hospital', type: '5', code: '02' },
    psych: { label: 'Went to a psychiatric hospital', type: '5', code: '65' }
  };
  async function openDischarge(pick) {
    if (state.running || state.checking) { alert('Still working. Please wait until it finishes.'); return; }
    var P;
    box('Discharge', '<p>Loading...</p>', '#b91c1c');
    try { P = await patient(pick); } catch (e) { box('Discharge', '<p style="color:#b91c1c">' + esc(e.message) + '</p>' + backLink(), '#b91c1c'); wireBack(); return; }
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
      '<div id="chot-dc-log" style="margin:10px 0;font-size:14px"></div><button type="button" id="chot-dc-go" style="' + btnCss + '">Check and discharge</button>' + backLink(), '#b91c1c');
    wireBack();
    // 0.5.0: what she picks and types here is kept for this tab until the discharge is done (DRAFT).
    var dkey = 'dc|' + P.cid, bx = $id('chot-dc');
    DRAFT.attach(bx, dkey);
    var was = DRAFT.extra(dkey);
    if (DRAFT.restore(bx, dkey) || was.saving) {
      DRAFT.note(bx, dkey, function () { openDischarge({ cid: P.cid, inq: P.inq }); },
        was.saving ? 'This discharge was being saved when the box closed or the page changed. Look at the Admissions tab first: it may be done already. What you typed is below.' : null,
        function () { return !state.running && !state.checking; });
      DRAFT.extra(dkey, { saving: false });
    }
    var go = $id('chot-dc-go'), lg = $id('chot-dc-log');
    go.onclick = async function () {
      // 0.5.0 review: one run at a time, and a run belongs to this box. A second click does nothing; closing the box,
      // "Pick a different patient" and "Clear it" wait while the checks run; a run whose box is gone stops.
      if (state.running || state.checking) return;
      var why = (document.querySelector('input[name=chot-dc-why]:checked') || {}).value;
      var dd = $id('chot-dc-d').value, tt = $id('chot-dc-t').value, rr = $id('chot-dc-r').value.trim();
      if (!why || !dd || !tt || rr.length < 5) { lg.innerHTML = '<span style="color:#b91c1c">Pick a reason, the date and time, and write what happened.</span>'; return; }
      if (dd > CT().date) { lg.innerHTML = '<span style="color:#b91c1c">The date can\'t be in the future.</span>'; return; }
      if (P.admIso && dd < P.admIso) { lg.innerHTML = '<span style="color:#b91c1c">That date is before the admission (' + esc(mdy(P.admIso)) + '). Check the date.</span>'; return; }
      var dt = new Date(dd + 'T12:00:00');
      if ((new Date(CT().date + 'T12:00:00') - dt) / 864e5 > 31) { lg.innerHTML = '<span style="color:#b91c1c">That date is more than a month ago. Ask Mendy before discharging this far back.</span>'; return; }
      var token = state.token = (state.token || 0) + 1;
      var alive = function () { return state.token === token && document.body.contains(go); };
      var stop = function (html) { state.checking = false; if (alive()) { go.disabled = false; lg.innerHTML = html; } };
      state.checking = true; go.disabled = true;
      // attendance on any day after the discharge date (the Attendance page's list: "Last, First")
      lg.textContent = 'Checking attendance after ' + mdy(dd) + '...';
      var later = [];
      var same = function (r) {
        var parts = strip(r.name).toLowerCase().split(','), last = (parts[0] || '').trim(), first = (parts[1] || '').trim().split(/\s+/)[0] || '';
        return !!last && last === P.last && !!first && first === P.first.split(/\s+/)[0];
      };
      for (var i = 1; i <= 31; i++) {
        var x = new Date(dt.getTime() + i * 864e5); var iso = x.toISOString().slice(0, 10); if (iso > CT().date) break;
        var a = null;
        try { a = await post('/attendance/attendeddatatable', { location_id: 21, datechosen: iso, service_id: 0, draw: 1, start: 0, length: 1000 }); } catch (e) {}
        if (!alive()) { state.checking = false; return; }
        if (!a || !Array.isArray(a.data)) { stop('<span style="color:#b91c1c">Stopped. Nothing was saved. The attendance for ' + mdy(iso) + ' couldn\'t be read. Try again, or tell Mendy.</span>'); return; }
        if (a.data.some(same)) later.push(mdy(iso));
      }
      if (later.length) { stop('<span style="color:#b91c1c">Stopped. Nothing was saved. ' + esc(P.short) + ' has attendance marked after the discharge date (' + later.join(', ') + '). Check the date. If they weren\'t here that day, open Attendance, pick that day and click Not here next to their name, then try Discharge again. Or ask Mendy.</span>'); return; }
      lg.textContent = 'Checking notes after ' + mdy(dd) + '...';
      var docs;
      try { docs = await docsAfter(P, dd); } catch (e) { stop('<span style="color:#b91c1c">Stopped. Nothing was saved. ' + esc(e.message) + ' Try again, or tell Mendy.</span>'); return; }
      if (!alive()) { state.checking = false; return; }
      if (docs.length) { stop('<div style="background:#fef2f2;border:2px solid #b91c1c;border-radius:8px;padding:10px"><b>Stopped. Nothing was saved.</b> ' + esc(P.short) + ' has ' + docs.length + ' note' + (docs.length > 1 ? 's' : '') + ' dated after ' + mdy(dd) + ':<ul style="margin:6px 0 6px 18px;padding:0">' + docs.slice(0, 8).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>Check the date. If the date is right, tell Mendy: those notes may need to be retired first (Connie marks them Entered in Error).</div>'); return; }
      var yes = confirm((practiceOn() ? 'PRACTICE RUN. Nothing will be saved.\n\n' : '') + 'Discharge ' + P.name + ' on ' + mdy(dd) + ' at ' + t12(tt) + ' (' + DC[why].label + ')? This can\'t be undone here.');
      if (!alive()) { state.checking = false; return; } // the box changed while the question was up: nothing is saved
      if (!yes) { stop(''); return; }
      state.running = true; state.checking = false; go.disabled = true;
      // `pressed` turns true the moment LightningStep's Save has really been clicked. From then on the discharge
      // may have gone through whatever happens next, so nothing is said until the admissions list has been read.
      var fr, pressed = false, trouble = null, seen = { approval: false }, hist0 = null;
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
        hist0 = practiceOn() ? null : await history(P.adm);
        lg.textContent = 'Saving the discharge...';
        if (!practiceOn()) DRAFT.extra(dkey, { saving: true });
        press(d.getElementById('btnsubmit'), 'Discharge: save the discharge');
        pressed = true;
        var how = await approveFlow(w, 'Discharge entered with ' + TOOL + ': ' + rr, function (m) { lg.textContent = m + '...'; }, '/admission/' + P.adm + '/edit', seen);
        if (how === 'unsure') trouble = new Error('LightningStep\'s page was still open after its last step.');
      } catch (e) {
        if (!pressed) {
          // Before Save: nothing was sent.
          state.running = false; try { if (fr) fr.remove(); } catch (x) {}
          if (e && e.practice) {
            // Practice mode: the form was filled in and checked in a hidden frame, then thrown away.
            // TODO(live): confirm that opening /admission/<id>/edit, picking Discharged and filling the fields
            // WITHOUT clicking Save changes nothing in LightningStep (no row in the admission's Activity History).
            // Until that is checked, practise Discharge on a Demo patient only.
            go.disabled = false;
            lg.innerHTML = '<div style="background:#fffbeb;border:2px solid #d97706;border-radius:8px;padding:10px"><b>Practice run finished. Nothing was saved.</b> ' + esc(P.short) + ' is still admitted.<br>A real run saves the discharge for ' + mdy(dd) + ' at ' + esc(t12(tt)) + ' (' + esc(DC[why].label) + ').</div>';
            return;
          }
          DRAFT.extra(dkey, { saving: false }); go.disabled = false;
          lg.innerHTML = '<div style="background:#fef2f2;border:2px solid #b91c1c;border-radius:8px;padding:10px"><b>Stopped. Nothing was saved.</b> ' + esc(e.message) + '<br>What you typed is kept. Check the Admissions tab before trying again.</div>';
          return;
        }
        // After Save: the save may have worked all the same. Keep what went wrong, and look before saying anything.
        trouble = e;
      }
      // What decides is LightningStep's own admissions list, not where the frame ended up: up to 10 reads,
      // 1.5 seconds apart, until this admission says Discharged. The frame stays until then, so a save that is
      // still on its way is not cut off.
      lg.textContent = 'Checking that LightningStep shows the discharge...';
      var ok = false, arow = null;
      for (var n = 0; n < 10 && !ok; n++) {
        if (n) await sleep(1500);
        try {
          var adm = await post('/admission/getadmissionsdatatable', { inquiry_id: P.inq, client_id: P.cid, profile: 'client', draw: 1 });
          var row = (adm.data || []).find(function (a) { return String(a.id) === P.adm; });
          ok = !!(row && /discharg/i.test(strip(row.status))); if (ok) arow = row;
        } catch (x) {}
      }
      try { if (fr) fr.remove(); } catch (x) {}
      if (!ok) {
        state.running = false;
        lg.innerHTML = '<div style="background:#fef2f2;border:2px solid #b91c1c;border-radius:8px;padding:10px"><b>LightningStep didn\'t confirm the discharge.</b> Open the Admissions tab and look before you try again.' +
          (trouble && trouble.message ? '<div style="margin-top:6px;font-size:13px;color:#555">What the tool saw: ' + esc(trouble.message) + '</div>' : '') + '</div>';
        return;
      }
      // 0.5.0: the discharge is saved. Every step after it is checked and shown, so nothing is left half done.
      DRAFT.clear(dkey);
      lg.textContent = 'Discharged. Checking every step after it (this can take up to 2 minutes)...';
      var steps = [['ok', 'Admission ' + P.adm + ' saved as Discharged: ' + mdy(dd) + ' at ' + t12(tt) + ' (' + DC[why].label + ').']];
      steps.push(pressed && trouble ? ['warn', 'LightningStep\'s own steps ended with a hiccup (' + String(trouble.message || trouble).slice(0, 120) + '), but its admissions list shows the discharge. Open the admission and look.'] : seen.approval ? ['ok', 'LightningStep\'s steps went through: Save, Approve change, the approval box and CONFIRM.'] : ['ok', 'LightningStep took the Save (no review step was needed).']);
      steps.push(rowStep(arow, dd, why));
      steps.push(await jobStep(P, hist0, dd < CT().date, function (m) { lg.textContent = m + '...'; }));
      steps.push(await censusStep(P, dd));
      steps.push(await calendarStep(P));
      steps.push(['info', 'If ' + P.short + ' lives at Unity Living, tell Jason the discharge date.']);
      state.running = false;
      var mark = { ok: ['#166534', '\u2713'], warn: ['#b45309', '!'], info: ['#1d4ed8', 'i'] };
      var look = steps.some(function (x) { return x[0] === 'warn'; });
      lg.innerHTML = '<div style="background:' + (look ? '#fffbeb' : '#f0fdf4') + ';border:2px solid ' + (look ? '#d97706' : '#166534') + ';border-radius:8px;padding:10px"><b>' + (look ? esc(P.short) + ' is discharged. Some steps need a look (marked !).' : 'Done. ' + esc(P.short) + ' is fully discharged. Every step checked.') + '</b>' +
        '<ol style="margin:8px 0 0 18px;padding:0">' + steps.map(function (x) { var m = mark[x[0]] || mark.info; return '<li style="margin:3px 0"><b style="color:' + m[0] + '">' + m[1] + '</b> ' + esc(x[1]) + '</li>'; }).join('') + '</ol></div>';
    };
  }

  return { openDischarge: openDischarge, openPicker: openPicker, post: post, strip: strip, busy: function () { return !!state.running; } };
})();

