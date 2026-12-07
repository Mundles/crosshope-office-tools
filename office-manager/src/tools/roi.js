  // ROI picker: type a patient's name, pick them, click Create ROI. That makes
  // LightningStep's own unsigned Release of Information for the patient (the
  // same form the built-in "Release of Information" link makes) and opens it
  // for staff to fill in and sign. Nothing is filled in or signed by this script.
  function openRoi() {
    var old = document.getElementById('chot-roi');
    if (old) { old.remove(); return; }
    var box = document.createElement('div');
    box.id = 'chot-roi';
    box.style.cssText = 'position:fixed;top:60px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;border:3px solid #4338ca;border-radius:12px;padding:16px;width:min(560px,94vw);max-height:80vh;overflow:auto;font:16px system-ui,"Segoe UI",sans-serif;color:#111;box-shadow:0 8px 30px rgba(0,0,0,.3)';
    box.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">Create a Release of Information</b><button id="chot-roi-x" type="button" style="font-size:22px;border:0;background:none;cursor:pointer" title="Close">&times;</button></div>' +
      '<div style="margin:8px 0 6px;color:#333;font-size:14px">Type the patient\'s name, pick them, then click Create ROI. The form opens so you can fill in who it goes to and sign it.</div>' +
      '<div style="display:flex;gap:8px"><input id="chot-roi-q" placeholder="Patient name" autocomplete="off" style="flex:1;box-sizing:border-box;font-size:17px;padding:10px;border:2px solid #999;border-radius:8px">' +
      '<button id="chot-roi-go" type="button" disabled style="padding:10px 16px;border-radius:8px;border:0;background:#4338ca;color:#fff;font-weight:700;font-size:15px;cursor:pointer">Create ROI</button></div>' +
      '<div id="chot-roi-m" style="margin:8px 0;color:#555;font-size:14px">Loading the census...</div><div id="chot-roi-r"></div><div id="chot-roi-err" style="color:#b91c1c;font-size:14px;margin-top:6px"></div>';
    document.body.appendChild(box);
    var $ = function (id) { return document.getElementById(id); };
    var strip = function (s) { return String(s == null ? '' : s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); };
    var rows = [], pick = null, busy = false;
    var tok = document.querySelector('meta[name="csrf-token"]').content;
    $('chot-roi-x').onclick = function () { if (busy) return; box.remove(); };

    chotFetch('/home/census', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'X-CSRF-TOKEN': tok, 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
      body: '_token=' + encodeURIComponent(tok) + '&draw=1&start=0&length=2000&programfilter%5B%5D=0&locationfilter%5B%5D=21'
    }).then(function (r) { return r.json(); }).then(function (j) {
      var seen = {};
      rows = (j.data || []).map(function (r) {
        var a = String(r.name || '').match(/<a\b[^>]*>([\s\S]*?)<\/a>/i);
        return { c: String(r.client_id || ''), i: String(r.inquiry_id || ''), n: strip(a ? a[1] : r.lnamefname), m: strip(r.mrn), p: strip(r.pgmname) };
      }).filter(function (r) { if (!r.c || !r.i || seen[r.c]) return false; seen[r.c] = 1; return true; });
      // On a patient's chart, start with that patient picked.
      var here = (location.pathname.match(/\/client\/index\/(\d+)/) || [])[1];
      var hereInq = (location.pathname.match(/\/inquiry\/show\/(\d+)/) || [])[1];
      var cur = rows.filter(function (r) { return (here && r.c === here) || (hereInq && r.i === hereInq); })[0];
      if (cur) { $('chot-roi-q').value = cur.n; draw(); }
      else $('chot-roi-m').textContent = 'Type a name, then pick the patient from the list.';
      $('chot-roi-q').focus();
    }).catch(function () { $('chot-roi-m').textContent = 'Could not load the census. Make sure you are signed in to LightningStep.'; });

    function words() { return $('chot-roi-q').value.toLowerCase().replace(/,/g, ' ').trim().split(/\s+/).filter(Boolean); }
    function matches() {
      var w = words();
      if (!w.length || w.join('').length < 2) return { exact: [], close: [] };
      var exact = rows.filter(function (r) { var s = (r.n + ' ' + r.m).toLowerCase(); return w.every(function (x) { return s.indexOf(x) > -1; }); }).slice(0, 15);
      var close = [];
      if (!exact.length) {
        // Spellings drift (Jon / John): suggest names sharing any word of 3+ letters, or its first 4 letters.
        close = rows.filter(function (r) {
          var s = r.n.toLowerCase();
          return w.some(function (x) { return x.length >= 3 && (s.indexOf(x) > -1 || (x.length >= 4 && s.indexOf(x.slice(0, 4)) > -1)); });
        }).slice(0, 10);
      }
      return { exact: exact, close: close };
    }
    function setPick(r, el) {
      pick = r;
      $('chot-roi-go').disabled = !r || busy;
      [].forEach.call($('chot-roi-r').children, function (d) { d.style.borderColor = '#ccc'; d.style.background = ''; });
      if (el) { el.style.borderColor = '#4338ca'; el.style.background = '#eef2ff'; }
      $('chot-roi-m').textContent = r ? 'Selected: ' + r.n + (r.p ? ' (' + r.p + ')' : '') + '. Click Create ROI.' : '';
    }
    function draw() {
      var out = $('chot-roi-r'); out.innerHTML = ''; $('chot-roi-err').textContent = '';
      var mm = matches(), list = mm.exact.length ? mm.exact : mm.close;
      pick = null; $('chot-roi-go').disabled = true;
      list.forEach(function (r) {
        var d = document.createElement('div');
        d.style.cssText = 'padding:10px;border:2px solid #ccc;border-radius:8px;margin:5px 0;cursor:pointer';
        d.innerHTML = '<b></b> <span style="color:#555"></span>';
        d.querySelector('b').textContent = r.n;
        d.querySelector('span').textContent = 'MRN ' + r.m + ' · ' + r.p;
        d.onclick = function () { setPick(r, d); };
        out.appendChild(d);
      });
      if (!words().length) $('chot-roi-m').textContent = 'Type a name, then pick the patient from the list.';
      else if (mm.exact.length === 1) setPick(mm.exact[0], out.firstChild);
      else if (mm.exact.length > 1) $('chot-roi-m').textContent = mm.exact.length + ' matches. Click the right patient.';
      else if (mm.close.length) $('chot-roi-m').textContent = 'No exact match. Did you mean one of these? Click the right patient.';
      else $('chot-roi-m').textContent = 'No patient on the census matches that name.';
    }
    $('chot-roi-q').oninput = draw;
    $('chot-roi-q').onkeydown = function (e) {
      if (e.key === 'Enter' && pick) createRoi(pick);
      if (e.key === 'Escape' && !busy) box.remove();
    };
    $('chot-roi-go').onclick = function () { if (pick) createRoi(pick); };

    function fail(msg) { busy = false; $('chot-roi-m').textContent = ''; $('chot-roi-err').textContent = msg; $('chot-roi-go').disabled = !pick; }

    function roiLink(c) {
      return new Promise(function (res) {
        var f = document.createElement('iframe');
        // On screen but invisible: LightningStep's Livewire menu only builds when the frame is in view.
        f.style.cssText = 'position:fixed;left:0;top:0;width:1200px;height:900px;border:0;opacity:0;pointer-events:none;z-index:-1';
        var done = false, t0 = Date.now();
        var finish = function (v) { if (done) return; done = true; try { f.remove(); } catch (e) {} res(v); };
        f.onload = function () {
          (function poll() {
            if (done) return;
            try {
              var d = f.contentDocument;
              var a = [].filter.call(d.querySelectorAll('#consentselect a[href*="/consent/create/"], a[href*="/consent/create/"]'), function (x) { return strip(x.textContent) === 'Release of Information'; })[0];
              if (a) return finish(a.getAttribute('href').replace(location.origin, ''));
              // The menu is there but has no ROI link: stop.
              var menu = d.getElementById('consentselect');
              if (menu && menu.querySelector('li a') && Date.now() - t0 > 3000) return finish(null);
              // LightningStep shows this (visible) when the patient has no active episode.
              var noEp = [].some.call(d.querySelectorAll('span,b,div,p'), function (x) { return x.offsetParent !== null && /Creation of New Consents is not Allowed without an Active Episode/i.test(x.textContent) && x.children.length < 3; });
              if (noEp && d.readyState === 'complete' && Date.now() - t0 > 1500) return finish('NOEPISODE');
            } catch (e) {}
            if (Date.now() - t0 > 20000) return finish(null);
            setTimeout(poll, 300);
          })();
        };
        f.src = '/client/index/' + encodeURIComponent(c) + '?section=consents';
        document.body.appendChild(f);
      });
    }

    async function createRoi(r) {
      if (busy) return;
      busy = true; $('chot-roi-go').disabled = true; $('chot-roi-err').textContent = '';
      $('chot-roi-m').textContent = 'Finding the Release of Information link on ' + r.n + '\'s chart...';
      try {
        // Use the patient's own "Release of Information" link from Consents > Consent to Add,
        // so LightningStep's own rules apply (no link without an active episode).
        // That menu is a Livewire part built after the page loads, so load the page in a
        // hidden frame and wait for it.
        var a = await roiLink(r.c);
        if (a === 'NOEPISODE') return fail(r.n + ' has no active episode, so LightningStep won\'t allow a new consent. Ask Mendy to check the admission.');
        if (!a) return fail('There\'s no Release of Information option on ' + r.n + '\'s chart. Usually that means the patient has no active episode. Open the chart, go to Consents, and check Consent to Add, or ask Mendy.');
        var href = a;
        var mi = href.match(/\/consent\/create\/(\d+)\//);
        if (!mi || mi[1] !== r.i || href.indexOf('clientId=' + r.c) < 0) return fail('The chart\'s link points to a different record. Nothing was created. Tell Mendy.');
        $('chot-roi-m').textContent = 'Creating the Release of Information for ' + r.n + '...';
        // Opening this link makes LightningStep's unsigned ROI draft and goes to its edit page.
        var res = await chotFetch(href, { credentials: 'same-origin' }, 'ROI: make the unsigned Release of Information');
        if (res.practice) return fail('Practice mode: no Release of Information was made. In a real run, the form opens here for you to fill in.');
        var html = await res.text();
        var m = String(res.url).match(/\/consent\/consentroi2edit\/(\d+)/);
        if (!m) return fail('LightningStep didn\'t open its ROI form. Nothing was signed. Open the chart, go to Consents, and use Consent to Add.');
        var fd = new DOMParser().parseFromString(html, 'text/html');
        var inqField = fd.querySelector('[name="inquiry_id"]');
        if (!inqField || String(inqField.value) !== r.i) return fail('The new form doesn\'t show ' + r.n + '\'s record. Don\'t use it. Tell Mendy (draft ' + m[1] + ').');
        $('chot-roi-m').textContent = 'Opening the form...';
        location.href = '/consent/consentroi2edit/' + m[1] + '?clientId=' + encodeURIComponent(r.c);
      } catch (e) {
        fail('The ROI could not be created. Check that you\'re still signed in, then try again.');
      }
    }
  }

