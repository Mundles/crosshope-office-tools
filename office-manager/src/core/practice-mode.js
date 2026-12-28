  // ---------- Practice mode ----------
  // When localStorage['chot-practice'] is '1', these buttons save nothing to
  // LightningStep. Every Save, Confirm and Approve click, every request that is
  // not a plain read, and every page that saves a row just by opening goes
  // through guard() below. In practice mode guard() writes down what would have
  // been sent (the step, the address and the field NAMES, never the values) in
  // window.__chotPractice, and does not run the real action.
  var PRACTICE_KEY = 'chot-practice';
  var ROOT = typeof window !== 'undefined' ? window : globalThis;
  var PRACTICE = { practice: true }; // what guard() hands back instead of saving

  // POST addresses that only read a list. Every other non-GET request counts as a save.
  var READ_ONLY_POST = [
    /^\/home\/census(?:[?#]|$)/,
    /^\/home\/inquirys(?:[?#]|$)/,
    /^\/admission\/getadmissionsdatatable(?:[?#]|$)/,
    /^\/attendance\/attendeddatatable(?:[?#]|$)/,
    // 0.4.0, Attendance (recorded 7 Dec 2026): the Attendance page's list of people not yet checked in, and the day's group sessions. Both only read.
    /^\/attendance\/enrolleddatatable(?:[?#]|$)/,
    /^\/groupsession\/listsupervisor(?:[?#]|$)/,
    /^\/listconsent\/getconsents(?:[?#]|$)/, // Chart check: the list of consents on a chart (seen live 5 Dec 2026)
    // 0.3.0, New patient's referral source (seen on /ice/create 6 Dec 2026): the page's own search of saved referral
    // sources, and the read that fills the referral boxes when one is picked. Both only read.
    /^\/cm\/searchcmperson(?:[?#]|$)/,
    /^\/refsrc\/getrefsrc(?:[?#]|$)/,
    // 0.5.0, Discharge: the Staff Documentation lists (notes and assessments dated after the discharge date for one
    // client). Read live on Demo W. 9 Dec 2026: they only list documents.
    /^\/dbstaffdoc\/getnotes(?:[?#]|$)/,
    /^\/dbstaffdoc\/getassessments(?:[?#]|$)/,
    // 0.6.0, Morning check: the discharges list (findDischarges, read live 17 Dec 2026: it only lists discharges).
    /^\/dbadmission\/findDischarges(?:[?#]|$)/,
    // 0.7.0, End of day report (read live 28 Dec 2026: they only list): the day's admissions and the census by payor.
    /^\/dbadmission\/findAdmissions(?:[?#]|$)/,
    /^\/dbkeymetrics\/censusbydaterange(?:[?#]|$)/
  ];
  // GET addresses that make a record just by being opened.
  //   /ice/create        makes a blank "Pre-Inquiry" row every time the page opens.
  //   /consent/create/.. makes the unsigned consent draft.
  //   any other /create  not known either way, so practice mode treats it as a save too.
  var GET_THAT_SAVES = [
    /^\/ice\/create(?:[/?#]|$)/,
    /^\/consent\/create\//,
    /^\/[a-z]+\/create(?:[/?#]|$)/
  ];

  function practiceOn() {
    // The New letter tab is on SharePoint, which can't see LightningStep's storage, so the flag rides on the link.
    try { if (typeof location !== 'undefined' && location.hostname === 'restaurabh.sharepoint.com' && /[?&]chotpractice=1(?:&|#|$)/.test(String(location.search || ''))) return true; } catch (e) {}
    try { return ROOT.localStorage.getItem(PRACTICE_KEY) === '1'; } catch (e) { return false; }
  }
  function pathOf(url) { return String(url == null ? '' : url).replace(/^[a-z]+:\/\/[^/]+/i, ''); }
  function savesWhenOpened(url) { var p = pathOf(url); return GET_THAT_SAVES.some(function (re) { return re.test(p); }); }
  function isWrite(method, url) {
    var p = pathOf(url);
    if (String(method || 'GET').toUpperCase() === 'GET') return savesWhenOpened(p);
    return !READ_ONLY_POST.some(function (re) { return re.test(p); });
  }
  function uniq(list) { var seen = {}, out = []; (list || []).forEach(function (n) { n = String(n); if (n && !seen[n]) { seen[n] = 1; out.push(n); } }); return out; }
  // The field NAMES in a form, a pop-up or a request body. Never the values.
  function fieldNames(src) {
    var out = [];
    try {
      if (!src) return out;
      if (Array.isArray(src)) out = src;
      else if (typeof src === 'string') {
        var s = src.trim();
        if (s.charAt(0) === '{') out = Object.keys(JSON.parse(s));
        else s.split('&').forEach(function (kv) { var k = kv.split('=')[0]; if (k) out.push(decodeURIComponent(k.replace(/\+/g, ' '))); });
      } else if (typeof src.querySelectorAll === 'function') {
        [].forEach.call(src.querySelectorAll('input,select,textarea'), function (el) { var n = el.getAttribute('name') || (el.id ? '#' + el.id : ''); if (n) out.push(n); });
      } else if (typeof src.forEach === 'function') {
        src.forEach(function (v, k) { out.push(k); }); // URLSearchParams, FormData
      }
    } catch (e) {}
    return uniq(out);
  }

  // The one guard. `real` is the thing that saves.
  function guard(step, where, names, real) {
    if (!practiceOn()) return real();
    var log = ROOT.__chotPractice = ROOT.__chotPractice || [];
    log.push({ step: String(step || ''), url: String(where || ''), fields: fieldNames(names), at: new Date().toISOString() });
    return PRACTICE;
  }
  function practiceStop(step) { var e = new Error('Practice mode: this step was not saved (' + step + ').'); e.practice = true; e.step = step; return e; }

  // Every request this script sends goes through here. Reads pass straight to fetch().
  function chotFetch(url, opts, step) {
    var method = String((opts && opts.method) || 'GET').toUpperCase();
    if (!isWrite(method, url)) return fetch(url, opts);
    var r = guard(step || (method + ' request'), method + ' ' + pathOf(url), opts && opts.body, function () { return fetch(url, opts); });
    if (r !== PRACTICE) return r;
    return Promise.resolve({ practice: true, ok: true, status: 200, url: '', json: function () { return Promise.resolve({ practice: true, data: [] }); }, text: function () { return Promise.resolve(''); } });
  }
  // Every real click on a LightningStep Save, Confirm or Approve button goes through here.
  // `scope` is the form or pop-up the button belongs to (found from the button when left out).
  function press(el, step, scope) {
    var form = scope || (el && (el.form || (el.closest && el.closest('form')))) || null;
    var action = form && form.getAttribute ? form.getAttribute('action') : '';
    var where = action ? String(form.getAttribute('method') || 'get').toUpperCase() + ' ' + pathOf(action) : 'button' + (el && el.id ? ' #' + el.id : '') + ' (no form address)';
    if (guard(step, where, form, function () { el.click(); return true; }) === PRACTICE) throw practiceStop(step);
  }
  // Before a LightningStep page is opened in a hidden frame.
  function guardOpen(url, step, names) {
    if (!savesWhenOpened(url)) return;
    if (guard(step || 'Open a page that saves a row when it opens', 'GET ' + pathOf(url), names || [], function () { return true; }) === PRACTICE) throw practiceStop(step || 'open ' + pathOf(url));
  }
  function practiceBanner() {
    var d = document.getElementById('chot-practice-banner');
    if (!practiceOn()) { if (d) d.remove(); return; }
    if (d) return;
    d = document.createElement('div'); d.id = 'chot-practice-banner';
    d.style.cssText = 'position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:2147483647;background:#f59e0b;color:#111;font:700 14px system-ui,"Segoe UI",sans-serif;padding:6px 16px;border-radius:0 0 10px 10px;box-shadow:0 2px 10px rgba(0,0,0,.3);pointer-events:none;text-align:center;max-width:96vw';
    d.innerHTML = 'PRACTICE MODE: nothing is saved <span style="font-weight:400">by the Office Tools buttons. LightningStep\'s own Save buttons still save.</span>';
    (document.body || document.documentElement).appendChild(d);
  }

