// ---------- Lucet delegate form (0.10.0, 1 Jan 2027) ----------
// For a BCBS Arkansas (Lucet) patient in front of Tamara. Three screens in one box:
//   1. Tamara: pick the patient (on a chart, that patient). The member's name, date of birth, address and the
//      Blue Cross member ID come from LightningStep; Part 2 is Absolute Authorizations. She checks them.
//   2. The patient (the screen covers everything else): reads what it does, picks what Lucet may share (Part 3),
//      then types their name or draws a signature. A representative can sign instead (Part 5).
//   3. Tamara: Save to the chart. Lucet's own PDF is filled, signed and locked, then uploaded to the chart's
//      Scanned Documents (category Consent, EMR only) and read back. She can download a copy for Lucet or Absolute.
// The signature lives only in this box until the save; closing the box or the page throws it away.
// Saves: POST /exdoc/storemultiple (the Scanned Documents page's own "multiple upload" form). Reads: the census,
// the admissions list, the chart page, the active demographics record, the Blue Cross payer's page, the Scanned
// Documents page. Every save goes through chotFetch (practice mode).
var LDF = (function () {
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var strip = function (s) { return String(s == null ? '' : s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); };
  var state = { running: false, dirty: false, posted: false, seq: 0 };
  // While the patient has the screen, everything else on the page is inert (no Tab or click can reach LightningStep).
  var inerted = [];
  function cover(pt) { inerted = [].filter.call(document.body.children, function (e) { return e !== pt && !e.inert; }); inerted.forEach(function (e) { e.inert = true; }); }
  function uncover() { inerted.forEach(function (e) { e.inert = false; }); inerted = []; }
  var later = function (u) { setTimeout(function () { try { URL.revokeObjectURL(u); } catch (e) {} }, 120000); return u; };
  // Where the blank form comes from: GitHub main (tests can point this at a branch commit).
  var assetBase = function () { return window.__chotAssetBase || 'https://raw.githubusercontent.com/Mundles/crosshope-office-tools/main/'; };
  var tok = function () { return (document.querySelector('meta[name="csrf-token"]') || {}).content || ''; };

  function nowCentral() {
    var p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(new Date());
    var g = function (t) { return (p.find(function (x) { return x.type === t; }) || {}).value || ''; };
    return { us: g('month') + '/' + g('day') + '/' + g('year'), time: g('hour') + ':' + g('minute') + ' ' + g('dayPeriod').toUpperCase() + ' CT' };
  }
  // The signed-in person's name, from LightningStep itself (seen live 1 Jan 2027): window.current_user_name, or the
  // name in the top-right user menu (#header-right-side #user #name). Never guessed from the page: the chart's header
  // shows the PATIENT's name, and 0.10.0's first try picked that up by mistake. '' when neither is there.
  function staffName() {
    var ok = function (t) { t = strip(t); return t && t.length < 60 && /^[A-Za-z .'-]+$/.test(t) ? t : ''; };
    try { var g = ok(window.current_user_name); if (g) return g; } catch (e) {}
    var el = document.querySelector('#header-right-side #user #name');
    return el ? ok(el.textContent) : '';
  }

  // ---- reads ----
  async function getText(url) {
    var res = await chotFetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    if (!res.ok) throw new Error('read ' + res.status);
    return { url: String(res.url || ''), html: await res.text() };
  }
  // The values on the chart's ACTIVE demographics record (street, city, state, ZIP). Same pages as Chart check.
  async function readAddressValues(clientId, chartHtml) {
    var ids = uniq((chartHtml.match(/\/demographic\/(\d+)\/edit/g) || []).map(function (x) { return x.match(/\d+/)[0]; })).sort(function (a, b) { return b - a; }).slice(0, 8);
    var first = null;
    for (var i = 0; i < ids.length; i++) {
      try {
        var r = await getText('/demographic/' + ids[i] + '/edit');
        if (r.url.indexOf('/demographic/' + ids[i]) < 0) continue;
        var html = pageHtml(r.html), a = tagById(html, 'input', 'address');
        if (!a) continue;
        var c = tagById(html, 'input', 'city'), z = tagById(html, 'input', 'zip'), st = tagById(html, 'select', 'usstate'), act = tagById(html, 'input', 'isactive', 'checkbox');
        var v = { street: String(a.attrs.value || '').trim(), city: c ? String(c.attrs.value || '').trim() : '', state: st ? selectedValue(html, st) : '', zip: z ? String(z.attrs.value || '').trim() : '' };
        if (act && 'checked' in act.attrs) return v;
        if (!first) first = v;
      } catch (e) {}
    }
    return ids.length === 1 ? first : (first || null);
  }
  // The Blue Cross ARKANSAS (Lucet) member ID: that active payer on the chart, Primary first, from its own page.
  // Another state's Blue plan isn't Lucet: it's named back (otherBlue) so the box can warn, and its ID isn't used.
  async function readMemberId(chartHtml) {
    var rows = (parsePayerRows(chartHtml) || []).filter(function (r) { return r.active !== false; });
    var byPri = function (a, b) { return (b.primary ? 1 : 0) - (a.primary ? 1 : 0); };
    var blue = rows.filter(function (r) { return ldBlueKind(r.name) === 'arkansas'; }).sort(byPri)[0];
    var other = rows.filter(function (r) { return ldBlueKind(r.name) === 'other'; })[0];
    if (!blue) return { id: '', payer: '', otherBlue: other ? other.name : '' };
    try {
      var r = await getText('/payor/' + encodeURIComponent(blue.id));
      var m = r.url.indexOf('/payor/' + blue.id) > -1 ? tagById(pageHtml(r.html), 'input', 'memberidnumber') : null;
      return { id: m ? String(m.attrs.value || '').trim() : '', payer: blue.name };
    } catch (e) { return { id: '', payer: blue.name }; }
  }
  async function loadPatient(row) {
    var d = { clientId: row.c, inquiryId: row.i, memberName: row.card || ldCardName(row.n), memberDob: row.dob || '', address: '', cityStateZip: '', memberId: '', payer: '', episodeId: '' };
    try {
      var adm = await DCH.post('/admission/getadmissionsdatatable', { inquiry_id: row.i, client_id: row.c, profile: 'client', draw: 1 });
      var open = adm && Array.isArray(adm.data) ? adm.data.filter(function (a) { return /admitted/i.test(strip(a.status)); })[0] : null;
      var ep = open ? strip(open.episode_id) : '';
      d.episodeId = /^\d+$/.test(ep) ? ep : '';
    } catch (e) {}
    var chart = await getText('/client/index/' + encodeURIComponent(row.c) + '?section=finance');
    if (chart.url.indexOf('/client/index/' + row.c) < 0) throw new Error('chart');
    var addr = await readAddressValues(row.c, chart.html);
    if (addr) { d.address = addr.street; d.cityStateZip = [addr.city, [addr.state, addr.zip].filter(Boolean).join(' ')].filter(Boolean).join(', '); }
    var mid = await readMemberId(chart.html);
    d.memberId = mid.id; d.payer = mid.payer; d.otherBlue = mid.otherBlue || '';
    return d;
  }

  // ---- the box ----
  var CSS_BOX = 'position:fixed;top:40px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;border:3px solid #be185d;border-radius:12px;padding:16px;width:min(640px,94vw);max-height:88vh;overflow:auto;font:16px system-ui,"Segoe UI",sans-serif;color:#111;box-shadow:0 8px 30px rgba(0,0,0,.3)';
  var BTN = 'padding:11px 18px;border-radius:9px;border:0;color:#fff;font-weight:700;font-size:16px;cursor:pointer;';
  var INP = 'width:100%;box-sizing:border-box;font-size:16px;padding:9px;border:2px solid #999;border-radius:8px';

  function guardLeave(e) { if (state.dirty || state.running) { e.preventDefault(); e.returnValue = ''; } }

  function open() {
    var old = document.getElementById('chot-ldf');
    if (old) { if (!state.running && (!state.dirty || confirm('Close the Lucet form? The signature hasn\'t been saved and will be thrown away.'))) close(); return; }
    var box = document.createElement('div');
    box.id = 'chot-ldf';
    box.style.cssText = CSS_BOX;
    document.body.appendChild(box);
    window.addEventListener('beforeunload', guardLeave);
    pickScreen(box);
  }
  function close() {
    state.dirty = false; state.running = false; state.posted = false; state.seq++;
    uncover();
    window.removeEventListener('beforeunload', guardLeave);
    ['chot-ldf', 'chot-ldf-pt'].forEach(function (id) { var e = document.getElementById(id); if (e) e.remove(); });
  }
  function head(title) {
    return '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:19px">' + title + '</b><button id="chot-ldf-x" type="button" style="font-size:24px;border:0;background:none;cursor:pointer" title="Close">&times;</button></div>';
  }
  function wireClose() { var x = document.getElementById('chot-ldf-x'); if (x) x.onclick = function () { open(); }; }

  // Screen 1a: pick the patient (same picker as ROI).
  function pickScreen(box, opts) {
    var auto = !(opts && opts.auto === false), mySeq = ++state.seq;
    box.innerHTML = head('Lucet delegate form') +
      '<div style="margin:8px 0;color:#333;font-size:14px">For a Blue Cross (Lucet) patient who is here now. It fills Lucet\'s Authorized Delegate Form so Lucet can share their information with Absolute Authorizations. The patient signs on this screen.</div>' +
      '<input id="chot-ldf-q" placeholder="Patient name" autocomplete="off" style="' + INP + '">' +
      '<div id="chot-ldf-m" style="margin:8px 0;color:#555;font-size:14px">Loading the census...</div><div id="chot-ldf-r"></div><div id="chot-ldf-err" style="color:#b91c1c;font-size:14px;margin-top:6px"></div>';
    wireClose();
    var $ = function (id) { return document.getElementById(id); }, rows = [];
    var t = tok();
    chotFetch('/home/census', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-TOKEN': t, 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' }, body: '_token=' + encodeURIComponent(t) + '&draw=1&start=0&length=2000&programfilter%5B%5D=0&locationfilter%5B%5D=21' })
      .then(function (r) { return r.json(); }).then(function (j) {
        if (mySeq !== state.seq || !$('chot-ldf-q')) return; // the box moved on or closed
        var seen = {};
        rows = (j.data || []).map(function (r) {
          var a = String(r.name || '').match(/<a\b[^>]*>([\s\S]*?)<\/a>/i);
          return { c: String(r.client_id || ''), i: String(r.inquiry_id || ''), n: strip(a ? a[1] : r.lnamefname), card: ldCardName(strip(a ? a[1] : r.lnamefname)), m: strip(r.mrn), p: strip(r.pgmname), payor: strip(r.payor), dob: strip(r.dob || r.dateofbirth || r.birthdate || '') };
        }).filter(function (r) { if (!r.c || !r.i || seen[r.c]) return false; seen[r.c] = 1; return true; });
        var here = (location.pathname.match(/\/client\/index\/(\d+)/) || [])[1], hereInq = (location.pathname.match(/\/inquiry\/show\/(\d+)/) || [])[1];
        var cur = rows.filter(function (r) { return (here && r.c === here) || (hereInq && r.i === hereInq); })[0];
        if (cur && auto) { $('chot-ldf-q').value = cur.n; choose(cur); return; } else $('chot-ldf-m').textContent = 'Type a name, then pick the patient.';
        $('chot-ldf-q').focus();
      }).catch(function () { if (mySeq === state.seq && $('chot-ldf-m')) $('chot-ldf-m').textContent = 'Could not load the census. Make sure you are signed in to LightningStep.'; });
    function draw() {
      var w = $('chot-ldf-q').value.toLowerCase().replace(/,/g, ' ').trim().split(/\s+/).filter(Boolean), out = $('chot-ldf-r');
      out.innerHTML = '';
      if (!w.length || w.join('').length < 2) { $('chot-ldf-m').textContent = 'Type a name, then pick the patient.'; return; }
      var list = rows.filter(function (r) { var s = (r.n + ' ' + r.m).toLowerCase(); return w.every(function (x) { return s.indexOf(x) > -1; }); }).slice(0, 12);
      $('chot-ldf-m').textContent = list.length ? 'Click the patient.' : 'No patient on the census matches that name.';
      list.forEach(function (r) {
        var d = document.createElement('div');
        d.id = 'chot-ldf-row-' + r.c;
        d.style.cssText = 'padding:10px;border:2px solid #ccc;border-radius:8px;margin:5px 0;cursor:pointer';
        d.innerHTML = '<b></b> <span style="color:#555"></span>';
        d.querySelector('b').textContent = r.n;
        d.querySelector('span').textContent = 'MRN ' + r.m + ' · ' + r.p + (r.payor ? ' · ' + r.payor : '');
        d.onclick = function () { choose(r); };
        out.appendChild(d);
      });
    }
    $('chot-ldf-q').oninput = draw;
    // Each pick gets its own number: a slower earlier read that finishes late is thrown away, so the screen always
    // shows the patient clicked last. The search box is locked while a chart is read.
    async function choose(r) {
      var my = ++state.seq;
      $('chot-ldf-m').textContent = 'Reading ' + r.n + '\'s chart...'; $('chot-ldf-r').innerHTML = ''; $('chot-ldf-q').disabled = true;
      try { var d = await loadPatient(r); if (my === state.seq && document.getElementById('chot-ldf')) staffScreen(box, d); }
      catch (e) { if (my === state.seq && $('chot-ldf-err')) { $('chot-ldf-err').textContent = 'Could not read the chart. Check that you\'re signed in, then try again.'; $('chot-ldf-q').disabled = false; } }
    }
  }

  // Screen 1b: Tamara checks what goes on the form.
  function staffScreen(box, d) {
    d.org = d.org || { name: LD_DELEGATE.name, address: LD_DELEGATE.address, cityStateZip: LD_DELEGATE.cityStateZip, phone: LD_DELEGATE.phone };
    d.signer = d.signer || 'member';
    var f = function (id, label, val, note) { return '<label style="display:block;margin:8px 0 2px;font-weight:600">' + label + '</label><input id="' + id + '" value="' + esc(val) + '" style="' + INP + '">' + (note ? '<div style="font-size:13px;color:#b45309">' + note + '</div>' : ''); };
    box.innerHTML = head('Lucet delegate form: check the details') +
      (d.payer ? '' : '<div style="margin:8px 0;padding:8px;border-radius:8px;background:#fef3c7;font-size:14px">' + (d.otherBlue ? 'This chart\'s Blue plan is <b>' + esc(d.otherBlue) + '</b>. Lucet only handles Blue Cross <b>Arkansas</b> members, so this form is probably not needed. Ask Mendy before using it.' : 'No active Blue Cross Arkansas insurance on this chart. Lucet handles Blue Cross Arkansas members. Check the insurance before using this form.') + '</div>') +
      '<div style="font-size:14px;color:#333;margin-top:6px"><b>Part 1, the member.</b> Filled from LightningStep. Fix anything that doesn\'t match the insurance card.</div>' +
      f('chot-ldf-name', 'Name, as on the insurance card', d.memberName) +
      f('chot-ldf-dob', 'Date of birth (MM/DD/YYYY)', ldDate(d.memberDob), ldDate(d.memberDob) ? '' : 'Not found on the census. Type it from the card.') +
      f('chot-ldf-addr', 'Street address', d.address, d.address ? '' : 'No address on the chart. Type it in.') +
      f('chot-ldf-csz', 'City, State ZIP', d.cityStateZip) +
      f('chot-ldf-mid', 'Member ID, as on the card' + (d.payer ? ' (' + esc(d.payer) + ')' : ''), d.memberId, d.memberId ? '' : 'No member ID found. Type it from the card.') +
      '<div style="font-size:14px;color:#333;margin-top:12px"><b>Part 2, who Lucet may share with.</b></div>' +
      f('chot-ldf-org', 'Organization', d.org.name) + f('chot-ldf-orga', 'Address', d.org.address, d.org.address ? '' : 'Absolute\'s street address isn\'t on file yet. Type it if you have it.') +
      f('chot-ldf-orgc', 'City, State ZIP', d.org.cityStateZip) + f('chot-ldf-orgp', 'Phone', d.org.phone) +
      '<div style="margin-top:12px"><label style="display:block;font-weight:600">Who is signing?</label>' +
      '<label style="display:block;margin:4px 0"><input type="radio" name="chot-ldf-signer" value="member"' + (d.signer === 'member' ? ' checked' : '') + '> The patient (the member)</label>' +
      '<label style="display:block;margin:4px 0"><input type="radio" name="chot-ldf-signer" value="rep"' + (d.signer === 'rep' ? ' checked' : '') + '> A parent, guardian or power of attorney (Lucet also needs a copy of their legal papers)</label></div>' +
      '<div id="chot-ldf-err" style="color:#b91c1c;font-size:14px;margin-top:8px"></div>' +
      '<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap"><button id="chot-ldf-hand" type="button" style="' + BTN + 'background:#be185d">Hand the screen to the patient</button>' +
      '<button id="chot-ldf-back" type="button" style="' + BTN + 'background:#64748b">Pick someone else</button></div>';
    wireClose();
    var $ = function (id) { return document.getElementById(id); };
    $('chot-ldf-back').onclick = function () { pickScreen(box, { auto: false }); };
    $('chot-ldf-hand').onclick = function () {
      d.memberName = $('chot-ldf-name').value; d.memberDob = $('chot-ldf-dob').value; d.address = $('chot-ldf-addr').value; d.cityStateZip = $('chot-ldf-csz').value; d.memberId = $('chot-ldf-mid').value;
      d.org = { name: $('chot-ldf-org').value, address: $('chot-ldf-orga').value, cityStateZip: $('chot-ldf-orgc').value, phone: $('chot-ldf-orgp').value };
      d.signer = (document.querySelector('input[name="chot-ldf-signer"]:checked') || {}).value || 'member';
      var miss = ldMissing(d, 'staff');
      if (miss.length) { $('chot-ldf-err').textContent = 'Fill in ' + miss.join(', ') + ' first.'; return; }
      patientScreen(box, d);
    };
  }

  // A picture of the typed name, in a handwriting font, as PNG bytes.
  function typedPng(name) {
    var c = document.createElement('canvas'); c.width = 1000; c.height = 220;
    var x = c.getContext('2d');
    x.fillStyle = '#0b1f4d'; x.textBaseline = 'middle';
    var size = 96; x.font = 'italic ' + size + 'px "Segoe Script","Brush Script MT","Lucida Handwriting","Apple Chancery",cursive';
    while (x.measureText(name).width > 960 && size > 30) { size -= 6; x.font = 'italic ' + size + 'px "Segoe Script","Brush Script MT","Lucida Handwriting","Apple Chancery",cursive'; }
    x.fillText(name, 20, 115);
    return cropPng(c);
  }
  // The drawn part of a canvas, cropped with a small margin, as PNG bytes (null when nothing is drawn).
  function cropPng(c) {
    var x = c.getContext('2d'), data = x.getImageData(0, 0, c.width, c.height).data, minX = c.width, minY = c.height, maxX = -1, maxY = -1;
    for (var y = 0; y < c.height; y++) for (var i = 0; i < c.width; i++) if (data[(y * c.width + i) * 4 + 3] > 10) { if (i < minX) minX = i; if (i > maxX) maxX = i; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    if (maxX < 0) return null;
    var pad = 6; minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad); maxX = Math.min(c.width - 1, maxX + pad); maxY = Math.min(c.height - 1, maxY + pad);
    var o = document.createElement('canvas'); o.width = maxX - minX + 1; o.height = maxY - minY + 1;
    o.getContext('2d').drawImage(c, minX, minY, o.width, o.height, 0, 0, o.width, o.height);
    var b64 = o.toDataURL('image/png').split(',')[1], bin = atob(b64), u = new Uint8Array(bin.length);
    for (var k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k);
    return { png: u, url: o.toDataURL('image/png') };
  }

  // Screen 2: the patient's screen. It covers the whole page so nothing else in LightningStep shows.
  function patientScreen(box, d) {
    box.style.display = 'none';
    var pt = document.createElement('div');
    pt.id = 'chot-ldf-pt';
    pt.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#fff;overflow:auto;font:20px system-ui,"Segoe UI",sans-serif;color:#111';
    var rep = d.signer === 'rep';
    pt.innerHTML = '<div style="max-width:820px;margin:0 auto;padding:24px 20px 60px">' +
      '<div style="font-size:30px;font-weight:800;margin-bottom:6px">Lucet: who can get your information</div>' +
      '<div style="line-height:1.45">This form lets <b>Lucet</b> (the company that handles behavioral health for your Blue Cross insurance) share your insurance and authorization information with <b id="chot-ldf-pt-org"></b>, the company that gets authorizations for Cross Hope. They can only receive information. They can\'t change your insurance. It lasts one year, and you can cancel it any time by calling the number on the back of your insurance card. You don\'t have to sign it to get care.</div>' +
      '<div style="margin:6px 0 0;font-size:16px;color:#444">Member: <b id="chot-ldf-pt-name"></b></div>' +
      '<div style="margin-top:22px;font-size:24px;font-weight:800">1. What can Lucet share? Pick one.</div><div id="chot-ldf-share"></div>' +
      '<textarea id="chot-ldf-spec" placeholder="Write what Lucet may share" style="display:none;width:100%;box-sizing:border-box;font-size:20px;padding:10px;border:2px solid #999;border-radius:10px;min-height:70px;margin-top:6px"></textarea>' +
      (rep ? '<div style="margin-top:22px;font-size:24px;font-weight:800">2. About you (the representative)</div>' +
        '<input id="chot-ldf-repn" placeholder="Your full name" style="width:100%;box-sizing:border-box;font-size:20px;padding:10px;border:2px solid #999;border-radius:10px;margin-top:6px">' +
        '<input id="chot-ldf-repr" placeholder="Relationship to the member (parent, guardian, power of attorney)" style="width:100%;box-sizing:border-box;font-size:20px;padding:10px;border:2px solid #999;border-radius:10px;margin-top:8px">' : '') +
      '<div style="margin-top:22px;font-size:24px;font-weight:800">' + (rep ? '3' : '2') + '. Sign</div>' +
      '<div style="font-size:15px;line-height:1.4;color:#333;margin:6px 0 10px;padding:10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px" id="chot-ldf-legal"></div>' +
      '<div style="display:flex;gap:8px;margin-bottom:8px"><button id="chot-ldf-tab-type" type="button" style="' + BTN + 'font-size:18px">Type my name</button><button id="chot-ldf-tab-draw" type="button" style="' + BTN + 'font-size:18px">Draw my signature</button></div>' +
      '<div id="chot-ldf-type"><input id="chot-ldf-typed" placeholder="Type your full name" autocomplete="off" style="width:100%;box-sizing:border-box;font-size:22px;padding:12px;border:2px solid #999;border-radius:10px">' +
      '<div id="chot-ldf-prev" style="min-height:70px;margin-top:8px;font:italic 44px \'Segoe Script\',\'Brush Script MT\',\'Lucida Handwriting\',\'Apple Chancery\',cursive;color:#0b1f4d;border-bottom:2px solid #111;padding:4px 8px"></div></div>' +
      '<div id="chot-ldf-draw" style="display:none"><canvas id="chot-ldf-pad" width="800" height="220" style="width:100%;max-width:800px;height:auto;aspect-ratio:800/220;border:2px dashed #64748b;border-radius:10px;touch-action:none;background:#fff;cursor:crosshair"></canvas>' +
      '<div><button id="chot-ldf-clear" type="button" style="' + BTN + 'background:#64748b;font-size:16px;margin-top:6px">Clear</button> <span style="font-size:15px;color:#555">Sign with your finger, a pen or the mouse.</span></div></div>' +
      '<div style="margin-top:8px;font-size:16px;color:#444">Date: <b id="chot-ldf-date"></b></div>' +
      '<div id="chot-ldf-pterr" style="color:#b91c1c;font-size:17px;margin-top:10px"></div>' +
      '<div style="margin-top:18px;display:flex;gap:10px;flex-wrap:wrap"><button id="chot-ldf-sign" type="button" style="' + BTN + 'background:#15803d;font-size:20px;padding:14px 26px">I agree and sign</button>' +
      '<button id="chot-ldf-cancel" type="button" style="' + BTN + 'background:#64748b;font-size:18px">Don\'t sign, give the screen back</button></div>' +
      '<div style="margin-top:14px"><a id="chot-ldf-full" href="#" style="font-size:16px;color:#1d4ed8">Read Lucet\'s whole form</a></div></div>';
    document.body.appendChild(pt);
    cover(pt);
    var $ = function (id) { return document.getElementById(id); };
    $('chot-ldf-pt-org').textContent = d.org.name;
    $('chot-ldf-pt-name').textContent = d.memberName;
    $('chot-ldf-legal').textContent = LD_SIGN_TEXT;
    $('chot-ldf-date').textContent = nowCentral().us;
    var share = d.share || '';
    LD_SHARE.forEach(function (o) {
      var c = document.createElement('div');
      c.id = 'chot-ldf-share-' + o.key;
      c.setAttribute('role', 'radio');
      c.style.cssText = 'border:3px solid #cbd5e1;border-radius:12px;padding:12px 14px;margin:8px 0;cursor:pointer';
      c.innerHTML = '<div style="font-weight:700"></div><div style="font-size:14px;color:#555;margin-top:3px"></div>';
      c.firstChild.textContent = o.label; c.lastChild.textContent = o.text;
      c.onclick = function () { share = o.key; paintShare(); state.dirty = true; };
      $('chot-ldf-share').appendChild(c);
    });
    function paintShare() {
      LD_SHARE.forEach(function (o) { var c = $('chot-ldf-share-' + o.key); c.style.borderColor = o.key === share ? '#15803d' : '#cbd5e1'; c.style.background = o.key === share ? '#f0fdf4' : ''; c.setAttribute('aria-checked', o.key === share ? 'true' : 'false'); });
      $('chot-ldf-spec').style.display = share === 'specific' ? 'block' : 'none';
    }
    paintShare();
    // Type or draw.
    var mode = 'type', strokes = 0;
    function paintTabs() {
      $('chot-ldf-tab-type').style.background = mode === 'type' ? '#1d4ed8' : '#cbd5e1'; $('chot-ldf-tab-type').style.color = mode === 'type' ? '#fff' : '#111';
      $('chot-ldf-tab-draw').style.background = mode === 'draw' ? '#1d4ed8' : '#cbd5e1'; $('chot-ldf-tab-draw').style.color = mode === 'draw' ? '#fff' : '#111';
      $('chot-ldf-type').style.display = mode === 'type' ? '' : 'none'; $('chot-ldf-draw').style.display = mode === 'draw' ? '' : 'none';
    }
    $('chot-ldf-tab-type').onclick = function () { mode = 'type'; paintTabs(); $('chot-ldf-typed').focus(); };
    $('chot-ldf-tab-draw').onclick = function () { mode = 'draw'; paintTabs(); };
    paintTabs();
    $('chot-ldf-typed').oninput = function () { $('chot-ldf-prev').textContent = this.value; state.dirty = true; };
    var pad = $('chot-ldf-pad'), ctx = pad.getContext('2d'), down = false, last = null;
    ctx.lineWidth = 3.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0b1f4d';
    var at = function (e) { var r = pad.getBoundingClientRect(); return { x: (e.clientX - r.left) * pad.width / r.width, y: (e.clientY - r.top) * pad.height / r.height }; };
    pad.addEventListener('pointerdown', function (e) { down = true; last = at(e); try { pad.setPointerCapture(e.pointerId); } catch (x) {} ctx.beginPath(); ctx.arc(last.x, last.y, 1.4, 0, 7); ctx.fillStyle = '#0b1f4d'; ctx.fill(); strokes++; state.dirty = true; e.preventDefault(); });
    pad.addEventListener('pointermove', function (e) { if (!down) return; var p = at(e); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p; e.preventDefault(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (t) { pad.addEventListener(t, function () { down = false; }); });
    $('chot-ldf-clear').onclick = function () { ctx.clearRect(0, 0, pad.width, pad.height); strokes = 0; };
    $('chot-ldf-full').onclick = async function (e) {
      e.preventDefault();
      // Shown inside the patient's screen (a new tab would let them reach LightningStep's other tabs).
      try {
        var b = await blankForm(), old = $('chot-ldf-pdf'); if (old) { old.remove(); return; }
        var f = document.createElement('iframe'); f.id = 'chot-ldf-pdf'; f.title = 'Lucet Authorized Delegate Form';
        f.style.cssText = 'width:100%;height:80vh;border:2px solid #cbd5e1;border-radius:8px;margin-top:8px';
        f.src = later(URL.createObjectURL(new Blob([b], { type: 'application/pdf' })));
        this.parentNode.appendChild(f); this.textContent = 'Hide Lucet\'s form';
      }
      catch (x) { $('chot-ldf-pterr').textContent = 'The form could not be opened. Ask the staff member.'; }
    };
    $('chot-ldf-cancel').onclick = function () { if (!confirm('Give the screen back without signing?')) return; pt.remove(); uncover(); box.style.display = ''; d.sig = null; state.dirty = false; staffScreen(box, d); };
    $('chot-ldf-sign').onclick = function () {
      d.share = share; d.specificText = $('chot-ldf-spec').value;
      if (rep) { d.repName = $('chot-ldf-repn').value; d.repRelation = $('chot-ldf-repr').value; }
      var sig = null;
      if (mode === 'type') { var n = $('chot-ldf-typed').value.trim(); sig = n ? typedPng(n) : null; d.sig = { kind: 'typed', typedName: n, png: sig && sig.png, url: sig && sig.url }; }
      else { sig = strokes ? cropPng(pad) : null; d.sig = { kind: 'drawn', png: sig && sig.png, url: sig && sig.url }; }
      var miss = ldMissing(d, 'sign');
      if (miss.length) { $('chot-ldf-pterr').textContent = 'Please add ' + miss.join(', ') + '.'; return; }
      d.signedAt = nowCentral();
      pt.remove(); uncover(); box.style.display = '';
      state.dirty = true;
      reviewScreen(box, d);
    };
  }

  // The blank form from GitHub, checked against its SHA-256 so only Lucet's own file is used.
  var blankCache = null;
  async function blankForm() {
    if (blankCache) return blankCache;
    var res = await fetch(assetBase() + LD_BLANK_PATH, { cache: 'no-store' });
    if (!res.ok) throw new Error('blank ' + res.status);
    var b = new Uint8Array(await res.arrayBuffer());
    if ((await ldSha256(b)) !== LD_BLANK_SHA256) throw new Error('The blank form on GitHub isn\'t Lucet\'s v. ' + LD_VERSION + ' file.');
    blankCache = b;
    return b;
  }
  function pdfLib() {
    if (window.PDFLib && window.PDFLib.PDFDocument) return Promise.resolve(window.PDFLib);
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = LD_PDFLIB_URL; s.integrity = LD_PDFLIB_SRI; s.crossOrigin = 'anonymous';
      s.onload = function () { window.PDFLib ? res(window.PDFLib) : rej(new Error('pdf-lib')); };
      s.onerror = function () { rej(new Error('pdf-lib could not load')); };
      document.head.appendChild(s);
    });
  }

  // Screen 3: Tamara saves it to the chart.
  function reviewScreen(box, d) {
    var share = LD_SHARE.filter(function (o) { return o.key === d.share; })[0];
    box.innerHTML = head('Lucet delegate form: signed') +
      '<div style="margin:8px 0;padding:10px;border-radius:8px;background:#f0fdf4;border:1px solid #86efac">Signed by ' + (d.signer === 'rep' ? esc(d.repName) + ' (' + esc(d.repRelation) + ') for ' : '') + '<b>' + esc(d.memberName) + '</b> on ' + esc(d.signedAt.us + ' ' + d.signedAt.time) + ' (' + (d.sig.kind === 'typed' ? 'typed name' : 'drawn signature') + ').</div>' +
      '<div style="font-size:14px;color:#333">Shares with: <b>' + esc(d.org.name) + '</b><br>What: ' + esc(share ? share.label : '') + (d.share === 'specific' ? ': ' + esc(d.specificText) : '') + '</div>' +
      '<img alt="Signature" src="' + d.sig.url + '" style="max-width:100%;max-height:90px;margin:10px 0;border-bottom:2px solid #111">' +
      '<div id="chot-ldf-m" style="margin:8px 0;color:#333;font-size:14px">Save puts Lucet\'s form, filled in and signed, in the chart\'s Scanned Documents (Consent).</div>' +
      '<div id="chot-ldf-err" style="color:#b91c1c;font-size:14px;margin-top:6px"></div>' +
      '<div id="chot-ldf-btns" style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button id="chot-ldf-save" type="button" style="' + BTN + 'background:#be185d">Save to the chart</button>' +
      '<button id="chot-ldf-redo" type="button" style="' + BTN + 'background:#64748b">Sign again</button></div>';
    wireClose();
    var $ = function (id) { return document.getElementById(id); };
    $('chot-ldf-redo').onclick = function () { d.sig = null; patientScreen(box, d); };
    $('chot-ldf-save').onclick = function () { save(box, d); };
  }

  async function save(box, d) {
    if (state.running) return;
    var $ = function (id) { return document.getElementById(id); };
    // Once the upload has been sent, Save never turns back on: if LightningStep took the file but the check failed,
    // a second Save would put it in the chart twice. Then only Download and Close are left.
    var say = function (t) { $('chot-ldf-m').textContent = t; }, fail = function (t) {
      state.running = false; $('chot-ldf-err').textContent = t;
      if (state.posted) { var sb = $('chot-ldf-save'), rb = $('chot-ldf-redo'); if (sb) sb.remove(); if (rb) rb.remove(); }
      else { $('chot-ldf-save').disabled = false; $('chot-ldf-redo').disabled = false; }
    };
    var count = function (html, n) { return String(html).split(n).length - 1; };
    state.running = true; $('chot-ldf-save').disabled = true; $('chot-ldf-redo').disabled = true; $('chot-ldf-err').textContent = '';
    var bytes, name = ldFileName(d.memberName, d.signedAt.us);
    try {
      say('Filling in Lucet\'s form...');
      var lib = await pdfLib(), blank = await blankForm();
      var who = staffName();
      var stamp = 'Signed on screen at Cross Hope by Restaura, ' + d.signedAt.us + ' ' + d.signedAt.time + ', ' + (d.sig.kind === 'typed' ? 'typed name' : 'drawn signature') + ', by ' + (d.signer === 'rep' ? 'the representative' : 'the member') + (who ? '. With ' + who : '') + '. ' + TOOL + ' ' + VERSION + '.';
      bytes = await ldFill(lib, blank, d, d.signedAt.us, stamp);
    } catch (e) { return fail('The form could not be filled in (' + (e && e.message ? e.message : 'error') + '). Nothing was saved. Tell Mendy.'); }
    var dl = function () {
      var a = document.createElement('a'); a.href = later(URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    };
    if (!d.episodeId) return fail('This patient has no open admission, so Scanned Documents can\'t take the file. Download a copy instead and ask Mendy.') || addDownload(dl);
    try {
      say('Opening the chart\'s Scanned Documents...');
      var page = '/exdoc/index/' + encodeURIComponent(d.inquiryId) + '/' + encodeURIComponent(d.clientId) + '/' + encodeURIComponent(d.episodeId);
      var pg = await getText(page), before = count(pg.html, name);
      var doc = new DOMParser().parseFromString(pg.html, 'text/html');
      var form = [].filter.call(doc.querySelectorAll('form'), function (f) { return /\/exdoc\/storemultiple/.test(f.getAttribute('action') || ''); })[0];
      if (!form) return fail('LightningStep\'s upload form wasn\'t on the Scanned Documents page. Nothing was saved. Download a copy and tell Mendy.') || addDownload(dl);
      var inq = form.querySelector('[name="inquiry_id"]');
      if (!inq || String(inq.value) !== String(d.inquiryId)) return fail('The upload form is for a different record. Nothing was saved. Tell Mendy.');
      var fd = new FormData();
      [].forEach.call(form.querySelectorAll('input[type="hidden"]'), function (h) { if (h.name) fd.append(h.name, h.value); });
      var catSel = form.querySelector('select[name="category"]'), cat = catSel ? [].filter.call(catSel.options, function (o) { return /^consent$/i.test(strip(o.textContent)); })[0] : null;
      fd.set('category', cat ? cat.value : 'Consent');
      fd.set('accesstype_allowed', 'emr');
      fd.set('note', 'Lucet Authorized Delegate Form (v. ' + LD_VERSION + '), signed on screen ' + d.signedAt.us + ' ' + d.signedAt.time + ', names ' + d.org.name + '. Made with ' + TOOL + ' ' + VERSION + '.');
      if (!fd.has('_token')) fd.set('_token', tok());
      fd.append('myfiles[]', new File([bytes], name, { type: 'application/pdf' }));
      say('Saving to the chart...');
      state.posted = true;
      var res = await chotFetch('/exdoc/storemultiple', { method: 'POST', credentials: 'same-origin', body: fd }, 'Lucet delegate form: upload to Scanned Documents');
      if (res && res.practice) { state.posted = false; state.running = false; state.dirty = false; say('Practice mode: nothing was saved to the chart. You can still download the filled form to see it.'); return addDownload(dl); }
      if (!res.ok && res.type !== 'opaqueredirect') return fail('LightningStep didn\'t take the file (' + res.status + '). Nothing was saved. Download a copy and tell Mendy.') || addDownload(dl);
      say('Checking the chart...');
      var back = await getText(page);
      if (count(back.html, name) <= before) return fail('The file didn\'t show up in Scanned Documents. Check the chart before doing anything else, and tell Mendy.') || addDownload(dl);
      state.running = false; state.dirty = false;
      $('chot-ldf-m').innerHTML = '<b style="color:#15803d">Saved.</b> It\'s in Scanned Documents under Consent as "' + esc(name) + '". <a href="' + esc(page) + '" target="_blank" rel="noopener" style="color:#be185d;font-weight:600">Open Scanned Documents</a>';
      $('chot-ldf-btns').innerHTML = '';
      addDownload(dl);
      var done = document.createElement('button'); done.type = 'button'; done.id = 'chot-ldf-done'; done.textContent = 'Done'; done.style.cssText = BTN + 'background:#15803d'; done.onclick = close;
      $('chot-ldf-btns').appendChild(done);
    } catch (e) { fail(state.posted ? 'The save may or may not have gone through. Check the chart\'s Scanned Documents before doing anything else, and tell Mendy.' : 'The save could not finish. Nothing was sent. Try again, or tell Mendy.'); addDownload(dl); }
  }
  function addDownload(dl) {
    var b = document.getElementById('chot-ldf-btns');
    if (!b || document.getElementById('chot-ldf-dl')) return;
    var x = document.createElement('button'); x.type = 'button'; x.id = 'chot-ldf-dl'; x.textContent = 'Download a copy';
    x.style.cssText = BTN + 'background:#1d4ed8'; x.onclick = dl;
    b.appendChild(x);
  }

  return { open: open, busy: function () { return !!state.running; } };
})();
