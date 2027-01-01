// ==UserScript==
// @name         CrossHope Office Tools
// @namespace    https://crosshopetreatment.com/office-tools
// @version      0.10.0
// @description  CrossHope office helpers for LightningStep: New patient (PHP, IOP or Outpatient, from the Teams VOB), Chart check, Insurance (a changed insurance), Verify insurance, Emergency contact, Today's list, Attendance (check in), Morning check (the last weekday's PHP and IOP list: absences and their reasons, notes, discharges), End of day report (the daily report for Abigail from LightningStep, in the Excel template, with the email ready), Discharge, ROI, Lucet delegate form, New letter (CrossHope letterhead in Word) and Help. 0.6.3: three more excused reasons (Psychiatric or detox stay, Jail or lockup, Out of town (family visit)). 0.7.0: End of day report. 0.7.1: the report's email opens with the Cc line filled in. 0.8.0: Attendance's Not here clears a day someone was marked Present in group by mistake (unsigned note, not billed). 0.9.0: New patient needs an address (Unity Living button for clients moving into the house); Chart check flags a chart or primary insurance with no address. 0.10.0: Lucet delegate form (the patient types or draws a signature on screen; Lucet's own PDF is filled and saved to Scanned Documents).
// @author       CrossHope
// @match        https://chtc.lightningstep.com/*
// @match        https://restaurabh.sharepoint.com/sites/RestauraBH/*
// @noframes
// @grant        none
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/Mundles/crosshope-office-tools/main/office-manager.user.js
// @downloadURL  https://raw.githubusercontent.com/Mundles/crosshope-office-tools/main/office-manager.user.js
// ==/UserScript==

// CrossHope Office Tools. No patient data is stored in this file or sent anywhere
// except LightningStep itself. It reads the census and the chart from
// LightningStep with the user's own sign-in.
//
// Built from CrossHope LS Forms 2.3.6 (the clinician's script). New patient,
// Discharge, ROI and New letter talk to LightningStep exactly as they do there.
// Every id, storage key and global here starts with "chot-" (or "__chot"), so
// this script and LS Forms can both be installed in the same browser.
//
// THIS FILE IS BUILT. Edit the parts in office-manager/src/ (one part per button), then run
// "node office-manager/build.js". See office-manager/README.md for the map.

(function () {
  'use strict';

  var VERSION = '0.10.0';
  // Written into LightningStep notes so the record shows which tool made the entry.
  var TOOL = 'Office Tools';

  // 0.3.2: the VOB chat in Teams ("Crosshope VOB-Insurance-Billing"). A Teams deep link to the chat by its id
  // (Graph chat id, read 6 Dec 2026). It opens the chat in the Teams app or Teams on the web, only for a member of the chat.
  var VOB_CHAT_URL = 'https://teams.microsoft.com/l/chat/19:b36af377887d40d4b00855c88b302315@thread.v2/conversations';
  function vobChatLink(text) {
    return '<a href="' + VOB_CHAT_URL + '" target="_blank" rel="noopener" class="chot-vob-link" style="color:#4f46e5;text-decoration:underline;font-weight:600">' + (text || 'Open the VOB chat in Teams') + '</a>';
  }

  // Training clips. Paste each clip's link between the quotes when it is ready.
  const CLIPS = {
    newPatient: '',
    chartCheck: '',
    insurance: '',
    discharge: '',
    roi: '',
    newLetter: '',
    practice: ''
  };
  // 0.2.1: where each button's training is on the office manager's computer (Desktop > LightningStep Training).
  // Shown in Help when the button has no clip link above. Folder and clip names as copied from OneDrive on 6 Dec 2026.
  const CLIP_WHERE = {
    newPatient: '2 - New patients: Clip 06 (PHP or IOP) and Clip 20 (Outpatient)',
    chartCheck: '2 - New patients: Clip 09',
    insurance: '4 - Special cases: Clip 14',
    discharge: '3 - Changes and discharge: Clip 11',
    roi: '2 - New patients: Clip 07',
    newLetter: '6 - Office Tools buttons: Clip 21 and the buttons guide (PDF)',
    practice: '6 - Office Tools buttons: Clip 21 and the buttons guide (PDF)',
    today: '6 - Office Tools buttons: Clip 21',
    verify: '6 - Office Tools buttons: Clip 21',
    contact: '6 - Office Tools buttons: Clip 21'
  };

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

  // ---------- Parts that need no page (tested with node, see office-manager/tests/) ----------
  var tc = function (s) { return String(s || '').toLowerCase().replace(/(^|[\s'-])([a-z])/g, function (a, b, c) { return b + c.toUpperCase(); }); };
  var isoDate = function (s) {
    s = String(s || '').trim();
    var m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (m) { var y = +m[3]; if (y < 100) y += y > 30 ? 1900 : 2000; return y + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2); }
    var d = new Date(s.replace(/\s+\d{1,2}:\d{2}.*$/, ''));
    if (!isNaN(d)) return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    return '';
  };
  // "14:30" -> "2:30 PM"
  var t12 = function (hm) { var m = String(hm || '').match(/^(\d{1,2}):(\d{2})/); if (!m) return String(hm || ''); var h = +m[1] % 24; return (h % 12 || 12) + ':' + m[2] + ' ' + (h < 12 ? 'AM' : 'PM'); };
  // "2026-12-05" -> "12/05/2026"
  var usDate = function (iso) { var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[2] + '/' + m[3] + '/' + m[1] : String(iso || ''); };

  // ----- Discharge: has the hidden frame LEFT the admission's edit page? (no page needed) -----
  // editPath is that page's address, "/admission/<id>/edit". After a save LightningStep sends the frame on to the last
  // full page this sign-in loaded. That can be any LightningStep page: on the first real run (6 Dec 2026) it
  // was the chart, not the inquiry, and the old wait for "/inquiry/show/" ran out and called a good save a
  // failure. So only "it left" is read from the address. Where it went means nothing.
  // A frame with no page in it yet (blank), or one whose address can't be read, has not left.
  var leftPage = function (w, editPath) {
    try {
      if (!/^https?:$/.test(String(w.location.protocol))) return false;
      var p = String(w.location.pathname || '').replace(/\/+$/, ''), edit = String(editPath || '').replace(/\/+$/, '');
      return !!p && (edit ? p !== edit : !/\/admission\/\d+\/edit$/.test(p));
    } catch (e) { return false; }
  };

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

  // ----- member ID shapes (0.5.1) -----
  // Read from every BCBS, Ambetter, Arkansas Total Care and CareSource payer in LightningStep (10 Dec 2026):
  //   Medicaid Arkansas: 10 digits.  CareSource: 11 digits (113...).
  //   BCBS Arkansas: 3 or 4 letters, then a digit (EXX6..., XCM92..., SXA86..., OOS16..., SIMM6..., PXGY0...).
  //   Ambetter and Arkansas Total Care (both Centene): U then digits, or UZ then digits. The ID can't tell them apart.
  //   Medicare (MBI): 11 characters, digit-letter pattern (1EG4-TE5-MK73).
  // Returns 'medicaid', 'caresource', 'bcbs', 'centene', 'medicare' or '' (unknown shape: no conclusion).
  function idKind(id) {
    var s = String(id || '').replace(/[\s-]/g, '').toUpperCase();
    if (!s) return '';
    if (/^\d{10}$/.test(s)) return 'medicaid';
    if (/^\d{11}$/.test(s)) return 'caresource';
    if (/^\d[AC-HJKMNP-RT-Y][AC-HJKMNP-RT-Y0-9]\d[AC-HJKMNP-RT-Y][AC-HJKMNP-RT-Y0-9]\d[AC-HJKMNP-RT-Y]{2}\d{2}$/.test(s)) return 'medicare';
    if (/^UZ?\d{8,10}$/.test(s)) return 'centene';
    if (/^[A-Z]{3,4}\d[A-Z0-9]{5,12}$/.test(s)) return 'bcbs';
    return '';
  }
  var KIND_OF = { '43': 'medicaid', '70': 'caresource', '3': 'bcbs', '27': 'centene', '60': 'centene' };
  var KIND_NAME = { medicaid: 'an Arkansas Medicaid ID (10 digits)', caresource: 'a CareSource ID (11 digits)', bcbs: 'a BCBS Arkansas ID (letters, then numbers)', centene: 'an Ambetter or Arkansas Total Care ID (starts with U)', medicare: 'a Medicare ID' };
  var MEDICARE_WORDS = /medicare|\bd-?snp\b|wellcare|allwell|humana|\bqmb\b/i;

  // ----- contract map (Mendy's table, tenant findings 23 Nov 2026) -----
  function pickContract(v, demo) {
    v = v || {};
    var t = ((v.insurance || '') + ' ' + (v.plan || '') + ' ' + (v.planType || '')).toLowerCase();
    var res = { id: '', name: '', program: '', flags: [] };
    var ids = { medicaid: v.medicaidId || '', member: v.memberId || '' };
    // 0.5.1: an inactive or ended policy stops before anything else.
    if (v.inactive) { res.stop = 'The VOB says this policy is inactive or terminated' + (v.active ? ' (ACTIVE: ' + v.active + ')' : '') + '. Don\'t admit on it. Ask Mendy.'; return res; }
    if (v.termDate && isoDate(v.termDate) && isoDate(v.termDate) < new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })) { res.stop = 'The VOB says this policy ended on ' + v.termDate + '. Don\'t admit on it. Ask Mendy.'; return res; }
    var named = t.replace(/\s+/g, ' ').trim();
    if (!named) {
      // 0.5.1: no insurance line (James's short Medicaid reply has only Name, DOB, Medicaid ID # and Effective Date).
      if (MEDICARE_WORDS.test(v.text || '')) { res.stop = 'The VOB talks about a Medicare plan and has no insurance line. Medicare plans aren\'t in the contract table. Ask Mendy.'; return res; }
      var k = idKind(ids.medicaid) || idKind(ids.member), why = ' (no insurance line in the VOB, so it was picked from the member ID: ' + (KIND_NAME[k] || '') + '). Check it against the card or MMIS.';
      if (k === 'medicaid') { res.id = '43'; res.name = 'Medicaid Arkansas'; res.program = 'IOP'; res.flags.push('Medicaid Arkansas' + why); res.flags.push('A PASSE or ARHOME carrier would show in MMIS, not the VOB. If one shows up, the payer and program change (PHP).'); return res; }
      if (k === 'bcbs') { res.id = '3'; res.name = 'BCBS Arkansas'; res.program = 'PHP'; res.flags.push('BCBS Arkansas' + why); return res; }
      if (k === 'caresource') { res.id = '70'; res.name = 'Caresource Arkansas'; res.program = 'PHP'; res.flags.push('CareSource' + why); return res; }
      if (k === 'centene') { res.stop = 'The VOB has no insurance line, and the member ID starts with U. Ambetter and Arkansas Total Care IDs both look like that. Ask Mendy which one it is.'; return res; }
      if (k === 'medicare') { res.stop = 'The member ID looks like a Medicare ID, and the VOB has no insurance line. Medicare plans aren\'t in the contract table. Ask Mendy.'; return res; }
      res.stop = 'The VOB has no insurance line (INSURANCE:, INSURANCE PROVIDER: or Primary Insurance:), and the member ID doesn\'t show which plan it is. Ask Mendy which contract to use.'; return res;
    }
    if (MEDICARE_WORDS.test(t) || /empower|summit|\buhc\b|united|optum|\bumr\b|aetna|cigna|anthem/.test(t)) { res.stop = 'This plan (' + (v.insurance || v.plan) + ') isn\'t in the contract table yet. Ask Mendy which contract to use.'; return res; }
    if (/caresource/.test(t)) { res.id = '70'; res.name = 'Caresource Arkansas'; res.program = 'PHP'; }
    else if (/total\s*care|\batc\b/.test(t)) { res.id = '60'; res.name = 'Arkansas Total Care'; res.program = 'PHP'; }
    else if (/ambetter|celtic|qualchoice/.test(t)) { res.id = '27'; res.name = 'Ambetter of Arkansas'; res.program = 'PHP'; }
    else if (/health\s*advantage|arkansas\s*blue|blue\s*cross.*arkansas|arkansas.*blue\s*cross|bcbs\s*(of\s*)?(ar|arkansas)\b|arhome.*(bcbs|blue)|^bcbs\b|\bbcbs$|blue\s*cross/.test(named)) { res.id = '3'; res.name = 'BCBS Arkansas'; res.program = 'PHP'; }
    else if (/medicaid|fee.for.service|\barkids\b/.test(t)) { res.id = '43'; res.name = 'Medicaid Arkansas'; res.program = 'IOP'; res.flags.push('The VOB says Medicaid only. A PASSE or ARHOME carrier would show in MMIS, not the VOB. If one shows up, the payer and program change (PHP).'); }
    else { res.stop = 'The VOB insurance (' + v.insurance + ') doesn\'t match the contract table. Ask Mendy which contract to use.'; return res; }
    // 0.5.1: the member ID's shape must agree with the plan named.
    var want = KIND_OF[res.id], idUsed = res.id === '43' ? (ids.medicaid || ids.member) : (ids.member || ids.medicaid), got = idKind(idUsed);
    if (want && got && got !== want) { res.stop = 'The VOB names ' + res.name + ', but the member ID looks like ' + KIND_NAME[got] + '. One of them is wrong. Check the VOB, the card or MMIS, then ask Mendy.'; return res; }
    if (res.id !== '43' && ids.medicaid && ids.member && ids.medicaid !== ids.member) res.flags.push('The VOB also has a Medicaid ID. If Medicaid is a second insurance, add it with the Insurance button after the admission.');
    return res;
  }

  // The contracts pickContract() can hand back, as [contract id, name]. New patient's Outpatient screen offers
  // this list when there is no insurance line to go by (0.2.0).
  var CONTRACTS = [['70', 'Caresource Arkansas'], ['60', 'Arkansas Total Care'], ['27', 'Ambetter of Arkansas'], ['3', 'BCBS Arkansas'], ['43', 'Medicaid Arkansas']];

  // ----- program by insurance (CrossHope's rule) -----
  // Medicaid Arkansas (straight Medicaid, contract 43: not a PASSE, Ambetter,
  // CareSource or Blue plan) goes to IOP. Every other payer goes to PHP.
  var RULE_IOP_CONTRACT = '43';

  // The same name test LS Forms uses on the census payer name.
  function isStraightMedicaid(payerName) {
    var n = String(payerName || '');
    return /medicaid/i.test(n) && !/passe|caresource|total care|ambetter|blue/i.test(n);
  }
  // What the rule gives for a contract: 'IOP' for Medicaid Arkansas, 'PHP' for every other payer.
  function ruleProgram(contractId) { return String(contractId) === RULE_IOP_CONTRACT ? 'IOP' : 'PHP'; }

  // ----- Outpatient (0.2.0) -----
  // LightningStep's outpatient program at Cross Hope: name "OP", program_id 21, subprogram_id 3 (seen live
  // 6 Dec 2026: 22 admissions since June). The IOP and PHP insurance rule does not cover it.
  var OP_SUB = '3', OP_LABEL = 'Outpatient (OP)';
  // Is this LightningStep program name the outpatient one? "OP" (and "OP.", "Outpatient") yes; "IOP", "OBOT" no.
  // Seen live (night of 5 to 6 Dec 2026, a demo patient admitted to OP with this tool): Chart check read "In
  // Outpatient (OP) since ..." and its rule row was green, so the census names the program in a way this takes.
  // If a chart ever reads "In <something else>", the census calls the program by another name: add it here.
  function isOutpatient(programName) { return /^(?:OP|outpatient)(?![A-Za-z0-9])/i.test(String(programName || '').trim()); }

  // 'IOP' or 'PHP' for a LightningStep program name ("IOP", "PHP", "IOP. 1", "PHP."), '' for anything else.
  function programType(programName) {
    var p = String(programName || '').trim();
    return /^IOP\b/i.test(p) ? 'IOP' : /^PHP\b/i.test(p) ? 'PHP' : '';
  }
  // What a VOB or prescreen asked for: '' (nothing), 'IOP', 'PHP', 'EITHER' (both named) or 'OTHER'.
  // TODO(live): check the real answer choices of "Program wanted" on the CrossHope Phone Prescreen (Jotform)
  // against this list, so a normal PHP or IOP answer never reads as OTHER and "Ask Mendy" stops only when it should.
  // OTHER means it names another kind of care (outpatient, OBOT and so on), or names neither IOP nor PHP.
  function requestedProgram(text) {
    var s = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!s || /^(n\/?a|none|no|not sure|unsure|unknown|undecided|tbd|\?+)\.?$/.test(s)) return '';
    var iop = false, php = false;
    var rest = s.replace(/intensive[\s-]*out[\s-]*patient|\biop\b/g, function () { iop = true; return ' '; })
      .replace(/partial[\s-]*hospitali[sz]ation|\bphp\b/g, function () { php = true; return ' '; });
    if (/out[\s-]*patient|\bop\b|\bobot\b|\bmat\b|suboxone|detox|residential|\bin[\s-]?patient\b|\bgaba\b|springs|nursing/.test(rest)) return 'OTHER';
    if (iop && php) return 'EITHER';
    if (iop) return 'IOP';
    if (php) return 'PHP';
    return 'OTHER';
  }
  // c: what pickContract returned. v: the parsed VOB. pre: the parsed prescreen.
  // Returns { program: 'IOP' | 'PHP' | '', reason: one plain sentence, stop: '' or why to stop, note: '' or a warning }.
  function programRule(c, v, pre) {
    c = c || {}; v = v || {}; pre = pre || {};
    var res = { program: '', reason: '', stop: '', note: '' };
    var asks = [['VOB', v.program], ['prescreen', pre.program]], wanted = [];
    for (var i = 0; i < asks.length; i++) {
      var r = requestedProgram(asks[i][1]);
      if (r === 'OTHER') { res.stop = 'The ' + asks[i][0] + ' asks for "' + String(asks[i][1]).trim() + '". New patient only admits to IOP or PHP. Ask Mendy.'; return res; }
      if (r === 'IOP' || r === 'PHP') wanted.push([asks[i][0], r]);
    }
    if (!c.id) return res; // no contract: pickContract already said why
    res.program = String(c.id) === RULE_IOP_CONTRACT ? 'IOP' : 'PHP';
    res.reason = res.program === 'IOP' ? 'Medicaid Arkansas goes to IOP.' : (c.name || 'This payer') + ' is not Medicaid Arkansas, so it goes to PHP.';
    var other = wanted.filter(function (x) { return x[1] !== res.program; })[0];
    if (other) res.note = 'The ' + other[0] + ' asked for ' + other[1] + '. CrossHope\'s rule picks ' + res.program + ' for this insurance. Change it only if Mendy said so.';
    return res;
  }

  // ----- is this VOB for the person on the chart? (no page needed, 0.2.0) -----
  // The same compare New patient makes between the prescreen and the VOB: the chart's name must hold the VOB's
  // last name (letters only, capitals or not), and the two dates of birth must be the same day.
  // v: { name, dob } from the VOB. chart: { name, dob } from LightningStep. A date is "MM/DD/YYYY" or "YYYY-MM-DD".
  // Returns { name, dob }, each true (agrees), false (does not) or null (one side is empty or can't be read, so
  // there was nothing to compare).
  function samePerson(v, chart) {
    v = v || {}; chart = chart || {};
    var letters = function (s) { return String(s || '').toLowerCase().replace(/[^a-z]/g, ''); };
    var day = function (s) { s = String(s || '').trim(); var m = s.match(/^\d{4}-\d{2}-\d{2}/); return m ? m[0] : (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(s) ? isoDate(s) : ''); };
    var nm = String(v.name || '').trim().split(/\s+/), last = letters(nm[nm.length - 1]), have = letters(chart.name);
    var a = day(v.dob), b = day(chart.dob);
    return { name: last && have ? have.indexOf(last) > -1 : null, dob: a && b ? a === b : null };
  }

  // "2026-12-01" -> "2026-11-30". '' when it is not a date.
  var dayBefore = function (iso) {
    var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '';
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]) - 864e5);
    return isNaN(d) ? '' : d.toISOString().slice(0, 10);
  };

  // ----- the message for the VOB chat in Teams (no page needed, 0.2.0) -----
  // Plain lines with the same labels parseVob() reads, so the message can be pasted back into New patient or
  // Insurance later. kind: 'added' (New patient) or 'insurance' (the Insurance button).
  // d: { name, dob, insurance, contractId, member, group, eff, verified, program, adate, atime, old }.
  //   dob, eff, verified, adate and old.ended are "YYYY-MM-DD" or "MM/DD/YYYY". verified '' gives "not verified".
  //   old: { name, ended: its last day, or '' when it was kept as secondary }, or null when there was none.
  // The member ID is in this message because the office manager typed or pasted it herself a moment ago. It is
  // put on the screen for her to copy into Teams. It is never stored and never logged.
  function chatMessage(kind, d) {
    d = d || {};
    var one = function (s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); };
    var day = function (s) { s = one(s); return /^\d{4}-\d{2}-\d{2}/.test(s) ? usDate(s) : s; };
    // "MEDICAID ID" only when parseVob() would read it back as one: Medicaid Arkansas and ten digits.
    var medicaid = String(d.contractId) === RULE_IOP_CONTRACT && /^\d{10}$/.test(one(d.member));
    var out = [
      kind === 'insurance' ? 'INSURANCE UPDATED IN LIGHTNINGSTEP' : 'ADDED TO LIGHTNINGSTEP',
      'NAME: ' + one(d.name),
      'DOB: ' + day(d.dob),
      'INSURANCE PROVIDER: ' + one(d.insurance),
      (medicaid ? 'MEDICAID ID: ' : 'MEMBER ID: ') + one(d.member),
      'GROUP #: ' + (one(d.group) || 'N/A'),
      'EFFECTIVE DATE: ' + day(d.eff),
      'DATE VERIFIED: ' + (day(d.verified) || 'not verified')
    ];
    if (kind === 'insurance') {
      var old = d.old && one(d.old.name) ? d.old : null;
      out.push('OLD INSURANCE: ' + (old ? one(old.name) + (old.ended ? ', ended ' + day(old.ended) : ', kept as secondary') : 'none on the chart'));
    } else {
      out.push('PROGRAM: ' + one(d.program));
      out.push('ADMITTED: ' + day(d.adate) + (d.atime ? ' at ' + t12(d.atime) : ''));
    }
    return out.join('\n');
  }

  // ----- Insurance: did the change land? (no page needed, 0.2.0) -----
  // rows: what parsePayerRows() read from the chart's payer table AFTER the save.
  // want: { newId: the new payer's id ('' when it is not known), before: the payer ids that were on the chart
  //         before the save, oldId: the old primary payer's id ('' when there was none), ended: true when its
  //         last day was set, false when it was kept }.
  // The new payer must be Primary and active. The old one must be not active (ended), or active and Secondary
  // (kept). Returns { ok, newOk, oldOk, newRow, oldRow }. With no rows at all nothing is ok.
  function checkInsuranceChange(rows, want) {
    want = want || {};
    var res = { ok: false, newOk: false, oldOk: false, newRow: null, oldRow: null };
    if (!Array.isArray(rows)) return res;
    var before = (want.before || []).map(String), newId = String(want.newId || ''), oldId = String(want.oldId || '');
    res.newRow = rows.filter(function (r) { return r && (newId ? String(r.id) === newId : before.indexOf(String(r.id)) < 0); })[0] || null;
    res.oldRow = oldId ? rows.filter(function (r) { return r && String(r.id) === oldId; })[0] || null : null;
    res.newOk = !!res.newRow && res.newRow.primary === true && res.newRow.active === true;
    if (!oldId) res.oldOk = true;
    else if (!res.oldRow) res.oldOk = false;
    else if (want.ended) res.oldOk = res.oldRow.active === false;
    else res.oldOk = res.oldRow.active === true && /^secondary$/i.test(String(res.oldRow.priority || '').trim());
    res.ok = res.newOk && res.oldOk;
    return res;
  }

  // ----- Chart check: reading what LightningStep sends back (no page needed) -----
  // Each of these takes the text of a LightningStep page (or a Document, whose HTML is taken) or an already
  // parsed JSON answer, and hands back only the few plain facts evaluateChart() needs. What the pages and lists
  // look like was seen on the live site on 5 and 6 Dec 2026 (read only, on a test chart and a demo chart). No
  // member ID, policy number, status note, diagnosis or consent title leaves these functions, except the consent
  // name used for matching.
  function htmlOf(src) {
    if (typeof src === 'string') return src;
    if (src && src.documentElement && typeof src.documentElement.outerHTML === 'string') return src.documentElement.outerHTML;
    if (src && typeof src.outerHTML === 'string') return src.outerHTML;
    return '';
  }
  // The page without its scripts, styles and comments, so a name written inside a script is never taken for a tag.
  function pageHtml(src) { return htmlOf(src).replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' '); }
  // The words in a piece of HTML: tags out, the common entities turned back, spaces squeezed.
  function htmlText(h) {
    return String(h == null ? '' : h).replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;|&#160;|&#xa0;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#0*39;|&apos;/gi, '\'').replace(/&amp;/gi, '&')
      .replace(/\s+/g, ' ').trim();
  }
  var TAG_REST = '\\b(?:[^>"\']|"[^"]*"|\'[^\']*\')*>'; // the rest of an opening tag: a ">" inside quotes does not end it
  // The attributes of one opening tag as { name: value }, names in lower case. An attribute with no value gives ''.
  function tagAttrs(tag) {
    var out = {}, m, re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    var body = String(tag).replace(/^<[^\s>\/]+/, '').replace(/\/?>$/, '');
    while ((m = re.exec(body))) out[m[1].toLowerCase()] = m[2] != null ? m[2] : m[3] != null ? m[3] : m[4] != null ? m[4] : '';
    return out;
  }
  // The first <name> tag with that id (and that type, when one is given): { end, attrs }, or null. `end` is where its inside starts.
  function tagById(html, name, id, type) {
    var re = new RegExp('<' + name + TAG_REST, 'gi'), m, a;
    while ((m = re.exec(html))) {
      a = tagAttrs(m[0]);
      if (a.id === id && (!type || String(a.type || '').toLowerCase() === type)) return { end: m.index + m[0].length, attrs: a };
    }
    return null;
  }
  // The inside of an element, from the end of its opening tag to its own closing tag (tags of the same name inside
  // it are counted). null when the closing tag is not there.
  function innerOf(html, name, from) {
    var re = new RegExp('<(/?)' + name + TAG_REST, 'gi'), depth = 1, m;
    re.lastIndex = from;
    while ((m = re.exec(html))) { depth += m[1] ? -1 : 1; if (!depth) return html.slice(from, m.index); }
    return null;
  }
  // The rows of a table part, each as the list of its cells' HTML. Still works when a closing </td> or </tr> is left out.
  function rowCells(part) {
    return String(part || '').split(new RegExp('<tr' + TAG_REST, 'i')).slice(1).map(function (tr) {
      return tr.replace(/<\/tr\s*>[\s\S]*$/i, '').split(new RegExp('<t[dh]' + TAG_REST, 'i')).slice(1).map(function (c) { return c.replace(/<\/t[dh]\s*>[\s\S]*$/i, ''); });
    });
  }

  // The payer table on the chart page (GET /client/index/<client>?section=finance): table#tblpayors.
  // Columns are found by their heading words, never by position. Headings seen live, in order: Date, Type, Payor,
  // Effective Date, Priority, Benefit Requested/Verified?, Active?, Policy, Created By Patient, then the links
  // (/payor/<id>/edit, /payor/<id>, /payor/print/<id>). The Policy column is the policy number: it is never read.
  // Returns [{ id, type, name, priority, primary, active, listVerified }], one per payer. Returns null when the
  // table, or its Payor, Priority or Active? heading, is not there.
  // listVerified comes from the "Benefit Requested/Verified?" cell. Seen live (6 Dec 2026): it reads "No/No" for
  // an unverified payer and "Yes/Yes - <the status note>" for a verified one. Only the second yes or no, the one
  // after the "/", is taken. The rest of that cell is free text someone typed: it is never kept, shown or logged.
  // TODO(live): a chart with NO payer was not seen. This takes it to be zero body rows, or one row with no
  // /payor/<id> link (such a row is skipped). Check that on a chart with no payer, and what the census row's
  // `payor` shows for it. The inquiry page's Payers list (the fallback count in readPayerCount) needs the same check.
  function parsePayerRows(src) {
    var html = pageHtml(src), t = tagById(html, 'table', 'tblpayors');
    var inner = t ? innerOf(html, 'table', t.end) : null;
    if (inner == null) return null;
    var head = (inner.match(/<thead\b[^>]*>([\s\S]*?)<\/thead\s*>/i) || [])[1] || '';
    var body = (inner.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody\s*>/i) || [])[1];
    if (body == null) body = inner.replace(/<thead\b[^>]*>[\s\S]*?<\/thead\s*>/i, '');
    var heads = (rowCells(head)[0] || []).map(htmlText);
    var col = function (re) { for (var i = 0; i < heads.length; i++) if (re.test(heads[i])) return i; return -1; };
    var cType = col(/^type$/i), cName = col(/^pay[oe]rs?$/i), cPri = col(/^priority$/i), cVer = col(/verified/i), cAct = col(/^active\b/i);
    if (cName < 0 || cPri < 0 || cAct < 0) return null;
    var yn = function (s) { return /^yes$/i.test(s) ? true : /^no$/i.test(s) ? false : null; };
    var cell = function (cells, i) { return i < 0 ? '' : htmlText(cells[i]); };
    var out = [];
    rowCells(body).forEach(function (cells) {
      // The payer's id, from the row's own links: looked for inside the tags only, never in words typed into a cell.
      var id = ((cells.join(' ').match(/<[a-z\/](?:[^>"']|"[^"]*"|'[^']*')*>/gi) || []).join(' ').match(/\/payor\/(?:print\/)?(\d+)/) || [])[1];
      if (!id) return; // "No data available in table", or any row that is not a payer
      var pri = cell(cells, cPri), yes2 = cell(cells, cVer).match(/^(?:yes|no)\s*\/\s*(yes|no)\b/i);
      out.push({ id: id, type: cell(cells, cType), name: cell(cells, cName), priority: pri, primary: /^primary$/i.test(pri), active: yn(cell(cells, cAct)), listVerified: yes2 ? yn(yes2[1]) : null });
    });
    return out;
  }

  // The payer's own page (GET /payor/<id>, the view page). Seen live: select#planpriority (the chosen option reads
  // "Primary"), input#memberidnumber (it has a value when a member ID is saved) and input#isverified ("I have
  // verified this benefit"). That last one comes in two shapes (seen live 6 Dec 2026):
  //   a VERIFIED payer:    a hidden input with value "1" (and the page has no status pick-list);
  //   an UNVERIFIED payer: a checkbox with no "checked" attribute (and the status pick-list is there).
  // So: a checkbox is verified when it has "checked"; a hidden input is verified when its value is "1", and not
  // when it is "0" or empty. Only yes or no leaves this function: the member ID is never kept, and the policy
  // number box on the same page is never read.
  // Returns { hasMemberId: true or false, verified: true, false or null (can't tell), priority: the chosen words },
  // or { unknown: true } when the page has no member ID box at all (so it is not a payer's page).
  function parsePayerView(src) {
    var html = pageHtml(src), member = tagById(html, 'input', 'memberidnumber');
    if (!member) return { unknown: true };
    var box = tagById(html, 'input', 'isverified', 'checkbox'), hid = box ? null : tagById(html, 'input', 'isverified', 'hidden'), sel = tagById(html, 'select', 'planpriority');
    var flag = hid ? String(hid.attrs.value || '').trim() : '';
    var verified = box ? 'checked' in box.attrs : hid ? (flag === '1' ? true : flag === '0' || flag === '' ? false : null) : null;
    var opts = sel ? (innerOf(html, 'select', sel.end) || '').split(/(?=<option\b)/i).filter(function (o) { return /^<option\b/i.test(o); }) : [];
    var chosen = opts.filter(function (o) { return 'selected' in tagAttrs((o.match(new RegExp('^<option' + TAG_REST, 'i')) || [''])[0]); })[0] || opts[0] || '';
    return { hasMemberId: /\S/.test(member.attrs.value || ''), verified: verified, priority: htmlText(chosen.replace(/<\/option\s*>[\s\S]*$/i, '')), subscriberAddress: subscriberAddressFilled(html) };
  }

  // 0.9.0: is the Primary Subscriber address filled in on the payer's page? Seen live 30 Dec 2026 on /payor/<id>
  // (the view page readPayers already reads): input#insaddress, input#inscity, input#inszip (value when saved)
  // and select#insusstate (the saved state has "selected"). A claim to this payer fails "Primary Subscriber
  // Address/City/State/Zipcode is missing!" when any is blank. true when all four are filled, false when the boxes
  // are there and one is blank, null when the page has no such boxes. The address itself is never kept.
  function subscriberAddressFilled(html) {
    var a = tagById(html, 'input', 'insaddress'), c = tagById(html, 'input', 'inscity'), z = tagById(html, 'input', 'inszip'), st = tagById(html, 'select', 'insusstate');
    if (!a || !c || !z || !st) return null;
    var filled = function (t) { return /\S/.test(t.attrs.value || ''); };
    return filled(a) && filled(c) && filled(z) && selectedValue(html, st) !== '';
  }
  // The value of the option marked "selected" in a select found by tagById ('' when none is marked or it is blank).
  function selectedValue(html, sel) {
    var inner = innerOf(html, 'select', sel.end) || '', re = new RegExp('<option' + TAG_REST, 'gi'), m, a;
    while ((m = re.exec(inner))) {
      a = tagAttrs(m[0]);
      if ('selected' in a) return a.value != null ? String(a.value).trim() : htmlText(inner.slice(m.index + m[0].length).replace(/<\/?option\b[\s\S]*$/i, ''));
    }
    return '';
  }

  // 0.9.0: the chart's demographics page (GET /demographic/<id>/edit). Seen live 30 Dec 2026: input#address,
  // input#city, input#zip carry the saved value, select#usstate has the saved state "selected", and
  // input#isactive is a checkbox that is "checked" on the active record (a chart keeps older, inactive ones).
  // Returns { active: true or false, filled: true or false, missing: ['street', 'city', 'state', 'ZIP'] }, or
  // { unknown: true } when the page has no address box (not a demographics page). The address is never kept.
  function parseDemographicAddress(src) {
    var html = pageHtml(src), a = tagById(html, 'input', 'address');
    if (!a) return { unknown: true };
    var c = tagById(html, 'input', 'city'), z = tagById(html, 'input', 'zip'), st = tagById(html, 'select', 'usstate'), act = tagById(html, 'input', 'isactive', 'checkbox'), actHid = act ? null : tagById(html, 'input', 'isactive', 'hidden');
    var has = function (t) { return !!t && /\S/.test(t.attrs.value || ''); }, missing = [];
    if (!has(a)) missing.push('street');
    if (!has(c)) missing.push('city');
    if (!st || selectedValue(html, st) === '') missing.push('state');
    if (!has(z)) missing.push('ZIP');
    return { active: act ? 'checked' in act.attrs : !!actHid && String(actHid.attrs.value || '').trim() === '1', filled: !missing.length, missing: missing };
  }

  // The emergency contact box on the same chart page: the element with class ls-emergency-container.
  // Seen live with no contact: its words are "Emergency Contact No Emergency Contact Listed".
  // Seen live with a contact (6 Dec 2026): after the heading come the contact's name, then the email, home and
  // work lines ("Missing" where one is blank). So any other words after the heading mean "has one".
  // Returns { list: [] } for none, { list: [{ emergency: true }] } for anything else (one entry, however many
  // contacts there are), and { unknown: true } when the box is not in the page or holds only the heading.
  // The words in the box are a person's name and phone numbers: they are only tested here, never kept or shown.
  // (table#tblcontacts on the same page has no emergency column, so it is not used.)
  function parseEmergency(src) {
    var html = pageHtml(src), key = 'ls-emergency-container', at = -1;
    while ((at = html.indexOf(key, at + 1)) > -1) {
      var lt = html.lastIndexOf('<', at);
      var m = lt > -1 ? html.slice(lt, lt + 4000).match(new RegExp('^<([a-z][a-z0-9-]*)' + TAG_REST, 'i')) : null;
      if (!m || lt + m[0].length <= at) continue; // the word is not inside an opening tag
      if ((' ' + String(tagAttrs(m[0])['class'] || '').replace(/\s+/g, ' ') + ' ').indexOf(' ' + key + ' ') < 0) continue;
      var inner = innerOf(html, m[1], lt + m[0].length);
      if (inner == null) return { unknown: true };
      var rest = htmlText(inner).replace(/^emergency\s+contacts?\b\s*:?\s*/i, '');
      if (!rest) return { unknown: true };
      return /^no\s+emergency\s+contacts?\s+listed\b/i.test(rest) ? { list: [] } : { list: [{ emergency: true }] };
    }
    return { unknown: true };
  }

  // The diagnosis list (GET /clientdx/profile/records/<EPISODE id>?clientId=<client id>, JSON). Seen live:
  // { recordsTotal, data: [{ client_id, priority_id: 1, priority: "Primary", isactive: 1, is_inactive: 0, ... }] }.
  // The id in the address is the EPISODE id. With a client id there, LightningStep answered with ANOTHER
  // patient's rows (seen live 6 Dec 2026; 0.1.1 had this wrong). So every row's client_id is checked against
  // clientId here: one row that is someone else's, or that has no client_id, makes the whole answer "unknown".
  // Returns { primary: true } when an active row is the Primary one, { primary: false } when none is (an empty
  // list means none), and { unknown: true } when the answer is not that list, is not all this patient's, or no
  // clientId was given to check it against. The diagnosis itself is never kept.
  function pickPrimaryDiagnosis(json, clientId) {
    var mine = String(clientId == null ? '' : clientId).trim();
    if (!json || !Array.isArray(json.data) || !mine) return { unknown: true };
    if (json.data.some(function (d) { return !d || String(d.client_id == null ? '' : d.client_id).trim() !== mine; })) return { unknown: true };
    var primary = json.data.some(function (d) {
      var off = String(d.is_inactive) === '1' || String(d.isactive) === '0';
      return !off && (String(d.priority_id) === '1' || /^primary$/i.test(htmlText(d.priority)));
    });
    // Not found, and the list says there are more rows than it sent: don't guess.
    if (!primary && Math.max(Number(json.recordsTotal) || 0, Number(json.recordsFiltered) || 0) > json.data.length) return { unknown: true };
    return { primary: primary };
  }

  // The consent list (POST /listconsent/getconsents, JSON): { data: [{ id, datedoc, status, button, title }] }.
  // Status words seen live: "Signed" and "Completed" (both mean signed), "Not Signed", "Initiated", "Expired".
  // Returns { list: [{ name, signed: true, false or null (a status word not seen before), expired: true or false }] }.
  // A title can hold another person's name ("Release of Information: <a person's name>"). That part is cut off
  // here. What is left is kept only so evaluateChart() can match it. It must never be shown, logged or stored.
  function parseConsents(json) {
    if (!json || !Array.isArray(json.data)) return { unknown: true };
    return { list: json.data.filter(Boolean).map(function (c) {
      var status = htmlText(c.status).toLowerCase();
      return {
        name: htmlText(c.title).replace(/^(release\s+of\s+information)\s*:[\s\S]*$/i, '$1'),
        signed: /^(signed|completed)$/.test(status) ? true : /^(not signed|initiated|expired)$/.test(status) ? false : null,
        expired: status === 'expired'
      };
    }) };
  }

  // The appointments list (GET /api/v1/inquiries/<inquiry>/appointments?timeframe=upcoming, JSON):
  // { data: [{ start_date: "YYYY-MM-DD", start_time: "HH:MM:SS", status, type, ... }], meta: { total } }.
  // Seen live (6 Dec 2026): `type` is "appointment" for a one-to-one visit and "group" for a program group
  // session the patient is enrolled in. A group session is not a booked visit, so the two are kept apart.
  // nowIso is the time now at the clinic, "YYYY-MM-DDTHH:MM" (the list's times are clinic times).
  // Returns { next, nextGroup }: the soonest one-to-one appointment still to come and the soonest group session
  // still to come, each "YYYY-MM-DDTHH:MM" or null. Returns { unknown: true } when the answer is not that list,
  // when no one-to-one was found but a row has a type not seen before, or when nothing at all was found and the
  // list says it has more rows than it sent. A row that is deleted, a no-show, cancelled by the client or the
  // office, or completed does not count; nor does one that is not in the future.
  function pickNextAppointment(json, nowIso) {
    var now = String(nowIso || '').replace(' ', 'T').slice(0, 16);
    if (!json || !Array.isArray(json.data) || !/^\d{4}-\d{2}-\d{2}/.test(now)) return { unknown: true };
    if (now.length < 16) now = now.slice(0, 10) + 'T00:00';
    var gone = /^(deleted|noshow|client_cancelled|office_cancelled|completed)$/, next = '', nextGroup = '', other = false;
    var sooner = function (a, b) { return !b || (a + 'T00:00').slice(0, 16) < (b + 'T00:00').slice(0, 16); };
    json.data.forEach(function (a) {
      if (!a || gone.test(String(a.status || '').trim().toLowerCase())) return;
      var d = String(a.start_date || '').slice(0, 10), t = String(a.start_time || '').match(/^(\d{1,2}):(\d{2})/);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      var when = d + (t ? 'T' + ('0' + t[1]).slice(-2) + ':' + t[2] : '');
      if (t ? when <= now : d < now.slice(0, 10)) return; // already past (with no time given, today still counts)
      var type = String(a.type || '').trim().toLowerCase();
      if (type === 'appointment') { if (sooner(when, next)) next = when; }
      else if (type === 'group') { if (sooner(when, nextGroup)) nextGroup = when; }
      else other = true;
    });
    // No one-to-one found, and a row is of a kind not seen before (it may be one): don't guess.
    if (!next && other) return { unknown: true };
    // Nothing found, and the list says there are more rows than it sent: don't guess.
    if (!next && !nextGroup && json.meta && Number(json.meta.total) > json.data.length) return { unknown: true };
    return { next: next || null, nextGroup: nextGroup || null };
  }

  // ----- Chart check: the rules (no page needed) -----
  // data = { ids: { clientId, inquiryId },
  //   admission:    { admitted, program, since, payerName, openAdmission } or { unknown: true },
  //   payers:       { count, censusPayerName, list: [{ name, primary, verified, hasMemberId }] or null } or { unknown: true },
  //   contacts:     { list: [{ emergency }] } or { unknown: true },
  //   allergies:    { count, nkda } or { unknown: true },
  //   diagnosis:    { primary } or { unknown: true },
  //   consents:     { list: [{ name, signed, expired }] } or { unknown: true },
  //   address:      { filled, missing: ['street', 'city', 'state', 'ZIP'] } or { unknown: true } (0.9.0; left out = not checked)
  //   appointments: { next: '2026-12-08T09:00' or null, nextGroup: the same for group sessions (may be left out) }
  //                 or { unknown: true } }
  // payers.list holds the ACTIVE payers only; payers.count is every payer row on the chart.
  // A member ID is never passed in: only hasMemberId (true or false). A consent name is only matched, never shown.
  // Returns [{ id, label, status: 'ok' | 'missing' | 'warn', detail, fixUrl }].
  function evaluateChart(data) {
    data = data || {};
    var ids = data.ids || {}, cid = ids.clientId ? String(ids.clientId) : '', inq = ids.inquiryId ? String(ids.inquiryId) : '';
    var chart = function (section) { return cid ? '/client/index/' + cid + (section ? '?section=' + section : '') : (inq ? '/inquiry/show/' + inq : ''); };
    var payersUrl = inq ? '/inquiry/show/' + inq + '?section=payors' : chart('');
    var unk = function (x) { return !x || x.unknown === true; };
    var out = [];
    var add = function (id, label, status, detail, fixUrl) { out.push({ id: id, label: label, status: status, detail: detail, fixUrl: fixUrl || '' }); };
    var cant = function (id, label, hint, fixUrl) { add(id, label, 'warn', 'Couldn\'t check. ' + hint, fixUrl); };

    // 1. admitted and in a program
    var A = data.admission, L1 = 'Admitted and in a program';
    if (unk(A)) cant('admitted', L1, 'Open the chart and look.', chart(''));
    else if (!A.admitted) add('admitted', L1, 'missing', 'Not on today\'s census. This person is not admitted yet, or was already discharged.', inq ? '/inquiry/show/' + inq : chart(''));
    else if (!String(A.program || '').trim()) add('admitted', L1, 'missing', 'Admitted, but no program shows.', chart(''));
    else if (A.openAdmission === false) add('admitted', L1, 'warn', 'On the census in ' + (isOutpatient(A.program) ? OP_LABEL : A.program) + ', but the admissions list shows no open admission. Ask Mendy.', chart(''));
    else add('admitted', L1, 'ok', 'In ' + (isOutpatient(A.program) ? OP_LABEL : A.program) + (A.since ? ' since ' + A.since : '') + '.', '');

    // 2. program fits the insurance (a warning only, never an error)
    var L2 = 'Program fits the insurance';
    var P = data.payers;
    // The primary payer's own name, when the chart's payer table was read. Else the name on the census row.
    var prim = !unk(P) && Array.isArray(P.list) ? P.list.filter(function (p) { return p && p.primary === true; })[0] : null;
    var payerName = (prim && String(prim.name || '').trim()) || (!unk(A) && A.payerName) || (!unk(P) && P.censusPayerName) || '';
    if (unk(A)) cant('program-rule', L2, 'Open the chart and look.', '');
    else if (!A.admitted || !String(A.program || '').trim()) add('program-rule', L2, 'warn', 'Nothing to check until the patient is admitted.', '');
    // Outpatient is a program of its own (0.2.0): correct as it stands, and the IOP and PHP rule is not applied.
    else if (isOutpatient(A.program)) add('program-rule', L2, 'ok', OP_LABEL + ' is the right program for an outpatient. The insurance rule for IOP and PHP does not apply.', '');
    else if (!programType(A.program)) add('program-rule', L2, 'ok', 'In ' + A.program + '. The IOP and PHP rule does not cover this program.', '');
    else if (!payerName) cant('program-rule', L2, 'No insurance name shows on the chart or the census.', '');
    else {
      var want = isStraightMedicaid(payerName) ? 'IOP' : 'PHP', have = programType(A.program);
      var why = want === 'IOP' ? 'Medicaid Arkansas goes to IOP.' : 'Every payer except Medicaid Arkansas goes to PHP.';
      if (have === want) add('program-rule', L2, 'ok', why, '');
      else add('program-rule', L2, 'warn', 'This patient is in ' + have + ' with ' + payerName + '. ' + why + ' Don\'t change it yourself. Ask Mendy.', '');
    }

    // 3 and 4. primary insurance, verified, member ID
    var L3 = 'Primary insurance is on the chart and verified', L4 = 'Member ID is on the primary insurance';
    if (unk(P)) { cant('payer', L3, 'Open the insurance page and look.', payersUrl); cant('member-id', L4, 'Open the insurance page and look.', payersUrl); }
    else if (!Array.isArray(P.list)) {
      if (P.count === 0 && !payerName) { add('payer', L3, 'missing', 'No insurance is on the chart.', payersUrl); add('member-id', L4, 'missing', 'No insurance is on the chart.', payersUrl); }
      else { cant('payer', L3, 'Open the insurance page. Check that one says Primary and Verified.', payersUrl); cant('member-id', L4, 'Open the primary insurance and check that the member ID is filled in.', payersUrl); }
    } else {
      if (!P.list.length) add('payer', L3, 'missing', P.count > 0 ? 'No active insurance is on the chart.' : 'No insurance is on the chart.', payersUrl);
      else if (!prim) add('payer', L3, 'missing', 'No insurance is marked Primary.', payersUrl);
      else if (prim.verified === false) add('payer', L3, 'missing', (prim.name || 'The primary insurance') + ' is not marked Verified.', payersUrl);
      else if (prim.verified !== true) cant('payer', L3, 'Open the primary insurance and check that it says Verified.', payersUrl);
      else add('payer', L3, 'ok', (prim.name || 'The primary insurance') + ' is Primary and Verified.', '');
      if (!prim) add('member-id', L4, 'missing', 'There is no primary insurance to hold a member ID.', payersUrl);
      else if (prim.hasMemberId === true) add('member-id', L4, 'ok', 'A member ID is filled in.', '');
      else if (prim.hasMemberId === false) add('member-id', L4, 'missing', 'The member ID is blank.', payersUrl);
      else cant('member-id', L4, 'Open the primary insurance and check that the member ID is filled in.', payersUrl);
    }

    // 4a and 4b (0.9.0). Addresses a claim needs. A claim copies the client address from the chart's demographics
    // and the subscriber address from the primary insurance. Either blank and every claim stops with "Client
    // Address ... is missing!" or "Primary Subscriber Address ... is missing!" (seen 30 Dec 2026).
    // Only checked when the caller read them (Today's list doesn't), so other callers see no change.
    var demoUrl = inq ? '/inquiry/show/' + inq + '?section=demographics' : chart('');
    if (Object.prototype.hasOwnProperty.call(data, 'address')) {
      var AD = data.address, LA = 'Address is on the chart';
      if (unk(AD) || typeof AD.filled !== 'boolean') cant('address', LA, 'Open Demographics on the chart and look.', demoUrl);
      else if (AD.filled) add('address', LA, 'ok', 'Street, city, state and ZIP are filled in.', '');
      else add('address', LA, 'missing', 'Blank: ' + (AD.missing && AD.missing.length ? AD.missing.join(', ') : 'the address') + '. Claims can\'t go out without it. No home? Use Unity Living if they live there (901 E 29th Ave, Pine Bluff, AR 71601), or ask Mendy.', demoUrl);
    }
    if (prim && prim.subscriberAddress !== undefined) {
      var LS = 'Primary insurance has the subscriber address';
      if (prim.subscriberAddress === true) add('subscriber-address', LS, 'ok', 'The Primary Subscriber address is filled in.', '');
      else if (prim.subscriberAddress === false) add('subscriber-address', LS, 'missing', 'The Primary Subscriber address on ' + (prim.name || 'the primary insurance') + ' is blank. Claims can\'t go out without it. Ask Mendy to fill it from the chart.', payersUrl);
      else cant('subscriber-address', LS, 'Open the primary insurance and check the Primary Subscriber address.', payersUrl);
    }

    // 5. emergency contact
    var C = data.contacts, L5 = 'Emergency contact';
    if (unk(C) || !Array.isArray(C.list)) cant('emergency-contact', L5, 'Open Contacts on the chart and look.', chart('contacts'));
    else {
      var ec = C.list.filter(function (c) { return c && c.emergency === true; }).length;
      if (ec) add('emergency-contact', L5, 'ok', ec === 1 ? 'An emergency contact is on the chart.' : ec + ' emergency contacts are on the chart.', '');
      else add('emergency-contact', L5, 'missing', 'No emergency contact yet.', chart('contacts'));
    }

    // 6. allergies (NKDA counts)
    var G = data.allergies, L6 = 'Allergies are recorded';
    if (unk(G) || typeof G.count !== 'number') cant('allergies', L6, 'Open the Medical section on the chart and look.', chart('medicalassess'));
    else if (G.count > 0) add('allergies', L6, 'ok', G.nkda ? '"No known allergies" (NKDA) is recorded.' : (G.count === 1 ? 'One allergy is recorded.' : G.count + ' allergies are recorded.'), '');
    else add('allergies', L6, 'missing', 'Nothing is recorded. Add the allergies, or NKDA if there are none.', chart('medicalassess'));

    // 7. primary diagnosis (a warning only: the clinician adds it)
    var X = data.diagnosis, L7 = 'Primary diagnosis';
    if (unk(X) || typeof X.primary !== 'boolean') cant('diagnosis', L7, 'The clinician adds this.', '');
    else if (X.primary) add('diagnosis', L7, 'ok', 'A primary diagnosis is on the chart.', '');
    else add('diagnosis', L7, 'warn', 'No primary diagnosis yet. The clinician adds this.', '');

    // 8. consents
    var S = data.consents, consentsUrl = chart('consents');
    // Each: id, label, what a matching name looks like, the plain name, and (ROI only) what does NOT count.
    // "Custom Consent for Emergency Treatment Emergency ROI" is the emergency treatment consent, not a release.
    var wantConsents = [
      ['consent-roi', 'Release of Information is signed', /release\s+of\s+information|\broi\b/i, 'Release of Information', /emergency\s+treatment/i],
      ['consent-financial', 'Financial agreement is signed (in or out of network)', /financial\s+agreement/i, 'financial agreement'],
      ['consent-telehealth', 'Telehealth Consent is signed', /tele\s*-?\s*health/i, 'Telehealth Consent']
    ];
    wantConsents.forEach(function (w) {
      if (unk(S) || !Array.isArray(S.list)) { cant(w[0], w[1], 'Open Consents on the chart and look.', consentsUrl); return; }
      var hits = S.list.filter(function (c) { var n = String((c && c.name) || ''); return !!c && w[2].test(n) && !(w[4] && w[4].test(n)); });
      if (hits.some(function (c) { return c.signed === true; })) add(w[0], w[1], 'ok', 'Signed.', '');
      else if (hits.length && hits.every(function (c) { return c.signed === false; })) add(w[0], w[1], 'missing', hits.some(function (c) { return c.expired === true; }) ? 'It is on the chart but it is expired or not signed.' : 'It was started but is not signed yet.', consentsUrl);
      else if (hits.length) cant(w[0], w[1], 'A ' + w[3] + ' is on the chart. Open Consents and check that it is signed.', consentsUrl);
      else add(w[0], w[1], 'missing', 'Not on the chart yet.', consentsUrl);
    });

    // 9. next appointment
    // The Fix link is LightningStep's calendar (the chart's own list is /client/index/<client>?section=scheduling).
    var T = data.appointments, L9 = 'Next appointment is booked', calUrl = '/calendar';
    // "2026-12-08T14:30" -> "12/08/2026 at 2:30 PM"
    var dayTime = function (v) { var m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}:\d{2}))?/); return m ? m[2] + '/' + m[3] + '/' + m[1] + (m[4] ? ' at ' + t12(m[4]) : '') : String(v); };
    if (unk(T) || T.next === undefined) cant('appointment', L9, 'Open the calendar and look.', calUrl);
    else if (T.next) add('appointment', L9, 'ok', 'Next appointment: ' + dayTime(T.next) + '.', '');
    // Program group sessions are on the calendar, but nobody has booked this patient a visit of their own.
    else if (T.nextGroup) add('appointment', L9, 'warn', 'Group sessions are on the calendar (next: ' + dayTime(T.nextGroup) + '). No one-to-one appointment is booked.', calUrl);
    else add('appointment', L9, 'missing', 'No appointment is booked. Book it on the calendar.', calUrl);

    return out;
  }

  // ---------- Attendance: reading LightningStep's answers (0.4.0, no page needed; tested in tests/) ----------
  // Recorded 7 Dec 2026 (Playwright, Mendy's sign-in, read only):
  //   POST /attendance/enrolleddatatable {location_id, datechosen, service_id:0} -> people on that day's census NOT yet
  //     marked attended: census_id, name "Last, First", programname, and a <select> whose selected option is the
  //     program's service (PHP 219, IOP 20). The page's "+" posts /attendance/markattended {census_id, service_id}.
  //   POST /attendance/attendeddatatable (same body) -> people marked attended: name, programname, totalhours, and
  //     unenrollbutton: a button whose value is the census id, disabled with a "Charged" label once billed.
  //   POST /groupsession/listsupervisor {datestart, dateend, provider_id:0, location_id, subprogram_id:0}
  //     -> {groupsessions:[{id, datedoc, timestart, timestop, groupname "PHP (Cross Hope By Restaura)", providername}]}
  //   GET /groupsession/<id>/edit -> one <tr id="mainrow<client>"> per enrolled person, with
  //     var at = "<mark>"; var cid = "<client>";  (0 none, 1 Present, 2 Absent Excused, 3 Absent Unexcused),
  //     radios data-client_id/data-inquiry_id, the name link /client/index/<client>?section=notes, and
  //     id="btnpart<client>" data-note_id="<note id or 0>".
  var ATT_PROGRAMS = { PHP: { service: 219, groupdef: 37 }, IOP: { service: 20, groupdef: 2 } };
  var ATT_MARK = { 0: '', 1: 'Present', 2: 'Absent, excused', 3: 'Absent, unexcused' };
  var attStrip = function (s) { return String(s == null ? '' : s).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#039;|&#39;/g, "'").replace(/\s+/g, ' ').trim(); };
  // "PHP", "IOP" or '' for any program name ("PHP.", "IOP. 1", "IOP (Cross Hope by Restaura)", "OBOT/OP" -> '')
  var attProgram = function (name) { var m = String(name || '').trim().match(/^(PHP|IOP)\b/i); return m ? m[1].toUpperCase() : ''; };
  // One key for a person's name, whatever the order: "Wizardtest, Demo", "demo wizardtest", "wizardtest|demo" -> "demo|wizardtest"
  var attNameKey = function (name) {
    var s = String(name || '').toLowerCase();
    var parts;
    if (s.indexOf('|') > -1) parts = s.split('|').reverse();
    else if (s.indexOf(',') > -1) { var c = s.split(','); parts = [c.slice(1).join(' '), c[0]]; }
    else parts = s.split(/\s+/);
    var w = parts.join(' ').replace(/[^a-z\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
    return w.length ? w[0] + '|' + w[w.length - 1] : '';
  };
  // "Wizardtest, Demo" -> "Demo W."
  var attShort = function (name) {
    var s = attStrip(name), first, last;
    if (s.indexOf(',') > -1) { last = s.split(',')[0].trim(); first = s.split(',').slice(1).join(' ').trim(); }
    else { var w = s.split(/\s+/); first = w[0] || ''; last = w[w.length - 1] || ''; }
    first = first.split(/\s+/)[0] || '';
    return (first + ' ' + (last ? last.charAt(0).toUpperCase() + '.' : '')).trim();
  };
  function parseEnrolledRows(rows) {
    return (rows || []).map(function (r) {
      var sel = String(r.program || '');
      var svc = (sel.match(/<option value='(\d+)'[^>]*selected/) || sel.match(/value='(\d+)'/) || [])[1];
      return { censusId: Number(r.census_id) || Number((String(r.enrollbutton || '').match(/value='(\d+)'/) || [])[1]) || 0, name: attStrip(r.name), program: attProgram(r.programname), programName: attStrip(r.programname), serviceId: Number(svc) || 0, attended: false, charged: false };
    }).filter(function (x) { return x.censusId; });
  }
  function parseAttendedRows(rows) {
    return (rows || []).map(function (r) {
      var b = String(r.unenrollbutton || '');
      return { censusId: Number((b.match(/value='(\d+)'/) || [])[1]) || 0, name: attStrip(r.name), program: attProgram(r.programname), programName: attStrip(r.programname), hours: attStrip(r.totalhours), attended: true, charged: /Charged/i.test(b) || /\bdisabled\b/.test(b.split('>')[0]) };
    }).filter(function (x) { return x.censusId; });
  }
  // The day's PHP and IOP sessions at one location, from listsupervisor's answer.
  function pickSessions(answer, locationId) {
    var list = (answer && answer.groupsessions) || [];
    if (!Array.isArray(list)) list = Object.keys(list).map(function (k) { return list[k]; });
    var out = { PHP: [], IOP: [] };
    list.forEach(function (s) {
      if (locationId && Number(s.location_id) !== Number(locationId)) return;
      var p = attProgram(s.groupname);
      if (p) out[p].push({ id: Number(s.id), date: String(s.datedoc || '').slice(0, 10), start: String(s.timestart || ''), stop: String(s.timestop || ''), groupName: attStrip(s.groupname), provider: attStrip(s.providername) });
    });
    return out;
  }
  // Everyone enrolled in a session, from the session page's html.
  function parseSessionRoster(html) {
    html = String(html || '');
    var out = [], seen = {}, re = /var at = "(\d+)";\s*var cid = "(\d+)";/g, m;
    while ((m = re.exec(html))) {
      var cid = m[2]; if (seen[cid]) continue; seen[cid] = 1;
      var nm = '', a, reA = new RegExp('<a href="/client/index/' + cid + '\\?section=notes">([^<]*)</a>', 'g');
      while ((a = reA.exec(html))) { if (attStrip(a[1])) { nm = attStrip(a[1]); break; } }
      var inq = (html.match(new RegExp('data-client_id="' + cid + '" data-inquiry_id="(\\d+)"')) || [])[1] || '';
      // The note's id: once a note exists the page has <input type="hidden" id="note_id<client>" name="note_id" value="<note>">
      // and the Participation button loses its data-note_id (seen 7 Dec 2026 after a mark); before that, btnpart<client> carries it (0).
      var note = (html.match(new RegExp('id="note_id' + cid + '"[^>]*value="(\\d+)"')) || html.match(new RegExp('data-note_id="(\\d+)"[^>]*data-client_id="' + cid + '"')) || html.match(new RegExp('id="btnpart' + cid + '"[^>]*data-note_id="(\\d+)"')) || html.match(new RegExp('btngoedit' + cid + '"[^>]*data-note_id="(\\d+)"')) || [])[1] || '0';
      out.push({ clientId: Number(cid), inquiryId: Number(inq) || 0, name: nm, mark: Number(m[1]), noteId: Number(note) || 0 });
    }
    return out;
  }
  // One row per person for a day and program: the census (marked or not) joined to the session's roster by name.
  function joinAttendance(enrolled, attended, roster, program) {
    var rows = [], byKey = {};
    enrolled.concat(attended).forEach(function (c) {
      if (program && c.program !== program) return;
      var k = attNameKey(c.name);
      if (byKey[k]) { byKey[k].dupName = true; return; } // the same person can't be both: the first answer wins. 0.8.0: two census rows with one name key are marked, so nothing acts on the wrong one
      var r = { key: k, name: c.name, short: attShort(c.name), program: c.program, censusId: c.censusId, serviceId: c.serviceId || 0, attended: c.attended, charged: c.charged, hours: c.hours || '', clientId: 0, inquiryId: 0, mark: 0, noteId: 0, enrolled: false };
      byKey[k] = r; rows.push(r);
    });
    var rosterSeen = {};
    (roster || []).forEach(function (p) {
      var k = attNameKey(p.name), r = byKey[k];
      // 0.8.0 (review): two people on the group list with one name key would overwrite each other's note id.
      if (rosterSeen[k]) { if (r) r.dupName = true; return; }
      rosterSeen[k] = 1;
      if (!r) { r = { key: k, name: p.name, short: attShort(p.name), program: program || '', censusId: 0, serviceId: 0, attended: false, charged: false, hours: '', notOnCensus: true }; byKey[k] = r; rows.push(r); }
      r.clientId = p.clientId; r.inquiryId = p.inquiryId; r.mark = p.mark; r.noteId = p.noteId; r.enrolled = true;
    });
    rows.sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : 0; });
    return rows;
  }
  // A past day is only safe to mark when the patient's newest admission had already started by then. LightningStep
  // files a new group note on the patient's CURRENT admission (seen 3 Dec 2026: Nickolas C.'s October notes landed on
  // his November admission), so a day from an earlier admission would get its note on the wrong one.
  // rows: /admission/getadmissionsdatatable's data (dateadmission 'YYYY-MM-DD', status). Returns the later start date, or ''.
  function admissionStartedAfter(rows, day) {
    var later = (rows || []).filter(function (a) { return !/error/i.test(attStrip(a.status)) && /^\d{4}-\d{2}-\d{2}/.test(String(a.dateadmission || '')) && String(a.dateadmission).slice(0, 10) > day; })
      .map(function (a) { return String(a.dateadmission).slice(0, 10); }).sort();
    return later.length ? later[later.length - 1] : '';
  }
  // ---------- Morning check (0.6.0): the rules for yesterday's attendance (no page needed; tested in tests/) ----------
  // Abigail, through Mendy (17 Dec 2026): each morning Tamara checks yesterday's PHP and IOP list in LightningStep: who
  // was here, who wasn't and why, who was discharged, and whose notes aren't done. Mendy's decisions: the reasons live in
  // LightningStep only, on the absence note ("Client was absent from group today (excused). Reason: Hospital."), written
  // by the C.A.'s panel (LS Forms / C.A. Tools 2.9.0) or here; the C.A. picks the reason when she marks someone absent;
  // Tamara fills the gaps and marks anyone nobody marked (that note carries her name on its signature line).
  // 0.6.3 (Mendy, 22 Dec 2026): three more excused reasons for a stay away the person comes back from. Same list and
  // order as C.A. Tools 2.9.3 and the CEO dashboard (it leaves these days out of the attendance rate).
  var MC_REASONS = { 2: ['Sick or medical', 'Hospital', 'Court or legal', 'Family emergency', 'Transportation', 'Work', 'Psychiatric or detox stay', 'Jail or lockup', 'Out of town (family visit)'], 3: ['No call, no show', 'Left early', 'Refused group'] };
  var MC_ABS = { 2: 'Client was absent from group today (excused).', 3: 'Client was absent from group today (unexcused).' };
  var MC_ABS_RE = /^Client was absent from group today \((excused|unexcused)\)\.(?:\s*Reason:\s*(.{1,120}?)\.?)?$/i;
  var mcCleanReason = function (v) { return String(v == null ? '' : v).replace(/[<>]/g, '').replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim().slice(0, 100); }; // 0.6.2: no < > (they don't come back)
  // 0.6.2 (review): the C.A. panel's group note in a note ("Individual participation and response:" is its own line)
  var MC_GROUP_RE = /Individual participation and response\s*:/i;
  // The absence line in a note's text: { mark: 2 excused | 3 unexcused, reason } or null when the note says something else.
  var mcAbsence = function (text) { var m = attStrip(text).match(MC_ABS_RE); return m ? { mark: /^un/i.test(m[1]) ? 3 : 2, reason: m[2] ? m[2].trim() : '' } : null; };
  var mcAbsenceText = function (mark, reason) { var b = MC_ABS[mark] || '', r = mcCleanReason(reason); return b && r ? b + ' Reason: ' + r + '.' : b; };
  // 0.6.2: the days the clinic is closed, the same list as Abigail's dashboard (Mendy's pick, 16 Dec 2026): New Year's
  // Day, Memorial Day, July 4, Labor Day, Thanksgiving and the day after, Christmas Eve (weekdays only) and Christmas. A
  // Saturday holiday is kept the Friday before, a Sunday one the Monday after.
  function mcHolidays(y) {
    var nth = function (mo, dow, n) { if (n > 0) { var f = new Date(Date.UTC(y, mo, 1)); return new Date(Date.UTC(y, mo, 1 + (dow - f.getUTCDay() + 7) % 7 + 7 * (n - 1))); } var l = new Date(Date.UTC(y, mo + 1, 0)); return new Date(Date.UTC(y, mo, l.getUTCDate() - (l.getUTCDay() - dow + 7) % 7)); };
    var kept = function (d) { var w = d.getUTCDay(); if (w === 6) d.setUTCDate(d.getUTCDate() - 1); if (w === 0) d.setUTCDate(d.getUTCDate() + 1); return d; };
    var iso = function (d) { return d.toISOString().slice(0, 10); };
    var L = {}; L[iso(kept(new Date(Date.UTC(y, 0, 1))))] = 'New Year\'s Day'; L[iso(nth(4, 1, -1))] = 'Memorial Day'; L[iso(kept(new Date(Date.UTC(y, 6, 4))))] = 'Independence Day'; L[iso(nth(8, 1, 1))] = 'Labor Day';
    var tg = nth(10, 4, 4); L[iso(tg)] = 'Thanksgiving'; L[iso(new Date(tg.getTime() + 864e5))] = 'the day after Thanksgiving';
    // Mendy, 17 Dec 2026: Christmas on a Saturday is kept Friday the 24th and Christmas Eve moves to Thursday the 23rd.
    var ce = new Date(Date.UTC(y, 11, 24)); if (new Date(Date.UTC(y, 11, 25)).getUTCDay() === 6) L[iso(new Date(Date.UTC(y, 11, 23)))] = 'Christmas Eve'; else if (ce.getUTCDay() > 0 && ce.getUTCDay() < 6) L[iso(ce)] = 'Christmas Eve';
    L[iso(kept(new Date(Date.UTC(y, 11, 25))))] = 'Christmas';
    return L;
  }
  var mcHoliday = function (iso) { var y = +String(iso || '').slice(0, 4); return y ? mcHolidays(y)[iso] || mcHolidays(y + 1)[iso] || '' : ''; };
  // The last open weekday before a day: Monday's is the Friday before, and a holiday is skipped. "YYYY-MM-DD" in and out.
  var mcPrevWeekday = function (iso) {
    var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return '';
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    do { d.setUTCDate(d.getUTCDate() - 1); } while (d.getUTCDay() === 0 || d.getUTCDay() === 6 || mcHoliday(d.toISOString().slice(0, 10)));
    return d.toISOString().slice(0, 10);
  };
  // What one person's day needs. row: a joinAttendance row (mark, noteId, attended, charged, notOnCensus).
  // note: { signed, eie, empty, text } for their group note that day, or null (no note, or it couldn't be read).
  // dc: their discharge { date, type } dated that day or later, or null. day: the day checked. awayBefore: program days in a row before this
  // one when they were on the census and not marked attended (0 to 2).
  // Returns { level, who, text, reason, canReason, canMark }:
  //   level 'ok' (nothing to do), 'you' (Tamara acts here), 'others' (someone else: who says who)
  function mcStatus(row, note, dc, awayBefore, day) {
    var out = { level: 'ok', who: '', text: '', reason: '', canReason: false, canMark: false };
    var dcLine = dc ? 'Discharged ' + usDate(dc.date) + (dc.type ? ' (' + dc.type + ')' : '') + '.' : '';
    var longAway = !dc && awayBefore >= 2 ? ' Not here ' + (awayBefore + 1) + ' program days in a row. If they left, use Discharge a patient.' : '';
    if (row.notOnCensus) return Object.assign(out, { level: 'others', who: 'Mendy', text: 'In the group but not on the census that day.' });
    // 0.6.2 (review): a note that couldn't be read isn't "no note".
    if (note && note.error) return Object.assign(out, { level: 'you', text: 'Couldn\'t read the group note. Click Check again.' });
    if (row.mark === 1) {
      if (!note) return Object.assign(out, { level: 'others', who: 'Christy', text: 'Marked here, but no group note was found.' });
      if (note.eie) return Object.assign(out, { level: 'others', who: 'Christy', text: 'Marked here, but the note was entered in error.' });
      // 0.6.2 (review): here, but the note still says absent (a mark changed from absent): Christy's step 2 writes the
      // group note; once signed only Mendy can sort it out.
      if (mcAbsence(note.text)) return Object.assign(out, { level: 'others', who: note.signed ? 'Mendy' : 'Christy', text: note.signed ? 'Here, but the signed note says absent.' : 'Here, but the note still says absent. Christy\'s step 2 writes the group note.' });
      if (note.signed) return Object.assign(out, { text: 'Here. Note signed.' + (dcLine ? ' ' + dcLine : '') });
      if (note.empty) return Object.assign(out, { level: 'others', who: 'Christy', text: 'Here. Note not written yet.' });
      return Object.assign(out, { level: 'others', who: 'Connie', text: 'Here. Note written, waiting for Connie to sign.' });
    }
    if (row.mark === 2 || row.mark === 3) {
      var kind = row.mark === 2 ? 'Absent, excused' : 'Absent, unexcused';
      if (!note) return Object.assign(out, { level: 'others', who: 'Christy', text: kind + ', but no note was found.' });
      if (note.eie) return Object.assign(out, { level: 'others', who: 'Christy', text: kind + ', but the note was entered in error.' });
      var ab = mcAbsence(note.text), why = ab && ab.mark === row.mark ? ab.reason : '';
      // 0.6.2 (review): the note still holds the group note (marked absent after it was written), or says the other kind
      // of absence: Christy's step 2 rewrites it. Picking a reason here would only race her.
      if (!note.empty && MC_GROUP_RE.test(note.text)) return Object.assign(out, { level: 'others', who: note.signed ? 'Mendy' : 'Christy', text: note.signed ? kind + ', but the signed note still has the group note.' : kind + ', but the note still has the group note. Christy\'s step 2 changes it to the absence line.' });
      if (ab && ab.mark !== row.mark) return Object.assign(out, { level: 'others', who: note.signed ? 'Mendy' : 'Christy', text: note.signed ? kind + ', but the signed note says ' + (ab.mark === 2 ? 'excused' : 'unexcused') + '.' : kind + ', but the note says ' + (ab.mark === 2 ? 'excused' : 'unexcused') + '. Christy\'s step 2 fixes the note.' });
      var own = !note.empty && !ab; // text someone wrote by hand: kept as it is
      out.reason = why;
      if (own) return Object.assign(out, { level: note.signed ? 'ok' : 'others', who: note.signed ? '' : 'Connie', text: kind + '. The note has its own wording' + (note.signed ? '.' : ', waiting for Connie to sign.') + (dcLine ? ' ' + dcLine : '') + longAway });
      if (note.signed) return why ? Object.assign(out, { text: kind + '. Reason: ' + why + '. Note signed.' + (dcLine ? ' ' + dcLine : '') + longAway, level: longAway ? 'you' : 'ok' })
        : Object.assign(out, { level: 'others', who: 'Connie', text: kind + '. No reason, and the note is already signed. Connie can unlock it if the reason should go on it.' + (dcLine ? ' ' + dcLine : '') + longAway });
      out.canReason = true;
      if (!why) return Object.assign(out, { level: 'you', text: kind + '. Pick the reason.' + (dcLine ? ' ' + dcLine : '') + longAway });
      return Object.assign(out, { level: longAway ? 'you' : 'others', who: longAway ? '' : 'Connie', text: kind + '. Reason: ' + why + '. Waiting for Connie to sign.' + (dcLine ? ' ' + dcLine : '') + longAway });
    }
    // Nobody marked them in the group that day.
    if (dc && dc.date === day) return Object.assign(out, { text: dcLine });
    if (row.attended) return Object.assign(out, { level: 'others', who: 'Christy', text: 'Checked in at the front desk, not marked in the group. Christy marks them here and writes the note.' });
    if (row.charged) return Object.assign(out, { level: 'others', who: 'Mendy', text: 'Not marked, and the day is already billed.' });
    return Object.assign(out, { level: 'you', canMark: true, text: 'Nobody marked them. If they weren\'t here, mark them absent with the reason.' + (dcLine ? ' ' + dcLine : '') + longAway });
  }
  // How many program days in a row before the day someone was on the census and not marked attended.
  // days: [{ onCensus: {key:true}, attended: {key:true} }] newest first (the day before, then the one before that).
  var mcAwayBefore = function (key, days) { var n = 0; for (var i = 0; i < (days || []).length; i++) { var d = days[i]; if (d.onCensus[key] && !d.attended[key]) n++; else break; } return n; };
  // ---------- End of day report (0.7.0): the rules and the Excel file (no page needed; tested in tests/) ----------
  // Mendy, 28 Dec 2026: Abigail gets a daily report from Tamara (Crosshope_Daily_Census_Template, to Abigail, copy to
  // Malky, Esther Freund and Mendy). It was typed by hand from a photo of the paper sign-in sheet, which misses people
  // who don't sign or come late. Now it comes from LightningStep: census by payor, who was in group (the C.A.'s marks)
  // and other visits that day (notes and assessments), admissions (and whether the biopsych and Trish's visit are done),
  // absences with the reason on the absence note, discharges, and program or payor changes.
  // Mendy's choices: the same Excel template, then an addressed email that Tamara attaches it to, reads and sends; the
  // same full report for everyone (names included); "Assessed?" says which: Biopsych, Trish, Both or No.
  // The workbook is built here, the same layout and look as Tamara's template (its styles and theme copied in, no
  // patient data in them). Sections grow when a day has more rows than the template had room for.
  var DR_TO = ['astoll@restaurabh.com'];
  var DR_CC = ['mkrel@restaurabh.com', 'esther@wellstonegp.com', 'mteitlebaum@restaurabh.com'];
  var DR_PAYORS = {
    PHP: ['Aetna', 'Ambetter', 'AR Total Care', 'BCBS', 'CareSource', 'Cigna', 'Empower', 'QualChoice', 'Summit', 'UnitedHealthcare', 'Other / self-pay'],
    IOP: ['Aetna', 'Ambetter', 'AR Total Care', 'Arkansas Medicaid', 'BCBS', 'CareSource', 'Cigna', 'Empower', 'QualChoice', 'Summit', 'UnitedHealthcare', 'Other / self-pay']
  };
  // LightningStep's program ids for the clinic's groups: PHP 219 and its auto-charge-off copy 233, IOP 20 and 230
  // (the CEO dashboard's GROUP_PROGRAM_IDS).
  var DR_PGM = { PHP: [219, 233], IOP: [20, 230] };
  var DR_SERVICES = ['PHP', 'IOP', 'Individual therapy', 'Individual therapy - 30 min', 'Individual therapy - 45 min', 'Individual therapy - 60 min', 'Medication management', 'Prescriber visit', 'Telehealth visit', 'Biopsychosocial assessment', 'Drug test'];
  var DR_ABS_LIST = ['Sick or medical', 'Hospital', 'Court or legal', 'Family emergency', 'Transportation', 'Work', 'Psychiatric or detox stay', 'Jail or lockup', 'Out of town (family visit)', 'No call, no show', 'Left early', 'Refused group', 'Not given (excused)', 'Not given (unexcused)', 'Not marked in LightningStep yet', 'Other'];
  var DR_DC_LIST = ['Successful', 'Other Than Successful', 'Against Staff Advice', 'Transfer to Different Level of Care', 'Other'];
  var DR_ASSESSED = ['Biopsych', 'Trish', 'Both', 'No'];
  var DR_CHANGES = ['PHP to IOP', 'IOP to PHP', 'PHP to outpatient', 'IOP to outpatient'];
  // The CEO dashboard's test-patient test (Demo W., Demo P. and the like never count).
  var drIsTest = function (s) { return /\bdemo\b|\btest\b|testmedicaid|donotbill|\w+test\b|tamaracheck/i.test(attStrip(s)); };
  // A payor name from LightningStep into the template's row.
  var drBucket = function (payor, prog) {
    var s = attStrip(payor).toLowerCase();
    if (!s) return 'Other / self-pay';
    // A named plan first, so a plan name that also says Medicaid (a PASSE or managed Medicaid plan) goes to its own row.
    if (/ambetter/.test(s)) return 'Ambetter';
    if (/total\s*care|\bartc\b/.test(s)) return 'AR Total Care';
    if (/blue\s*cross|\bbcbs\b|anthem/.test(s)) return 'BCBS';
    if (/care\s*source/.test(s)) return 'CareSource';
    if (/cigna/.test(s)) return 'Cigna';
    if (/empower/.test(s)) return 'Empower';
    if (/qual\s*choice/.test(s)) return 'QualChoice';
    if (/summit/.test(s)) return 'Summit';
    if (/united|\buhc\b|optum/.test(s)) return 'UnitedHealthcare';
    if (/aetna/.test(s)) return 'Aetna';
    if (/medicaid/.test(s)) return prog === 'IOP' ? 'Arkansas Medicaid' : 'Other / self-pay';
    return 'Other / self-pay';
  };
  // "Last, First" (LightningStep's lists) -> "First Last". A name with no comma is kept as it is.
  var drFirstLast = function (s) { var t = attStrip(s), i = t.indexOf(','); return i < 0 ? t : (t.slice(i + 1).trim() + ' ' + t.slice(0, i).trim()).trim(); };
  // A staff name for the Attendance list ("Sullivan, Edison" -> "Edison"). Trisha Blair goes by Trish.
  var drStaffFirst = function (s) { var t = attStrip(s), i = t.indexOf(','), f = (i < 0 ? t.split(' ')[0] : t.slice(i + 1).trim().split(' ')[0]) || t; return /^trisha$/i.test(f) && /blair/i.test(t) ? 'Trish' : f; };
  var drIsTrish = function (staff) { return /blair/i.test(attStrip(staff)) && /trish/i.test(attStrip(staff)); };
  // What a note or assessment was, in the template's Program / service words. A signed note doesn't show its service
  // code or telehealth to this login, so a therapist's note is "Individual therapy" and Trish's is "Prescriber visit";
  // Tamara changes it in the file when she knows more (it has the same dropdown).
  var drService = function (docName, staff) {
    var n = attStrip(docName);
    if (/biopsych/i.test(n)) return 'Biopsychosocial assessment';
    if (/drug|urine|\buds\b|tox(icology)? screen/i.test(n)) return 'Drug test';
    if (drIsTrish(staff)) return 'Prescriber visit';
    if (/individual/i.test(n)) return 'Individual therapy';
    return n || 'Visit';
  };
  // A group's own note, or a GABA nursing-home note: not a visit for this report.
  var drSkipDoc = function (docName, table) { var n = attStrip(docName); return /^groupnote/i.test(String(table || '')) || /^(PHP|IOP)\b/i.test(n) || /^GABA\b/i.test(n); };
  // Paperwork isn't a visit (plans, consents, releases, discharge papers, screenings). A draft counts only when it is a
  // visit note (written that day, not signed yet).
  var drIsVisit = function (docName, signed) {
    var n = attStrip(docName);
    if (/treatment plan|tx plan|master plan|review|release|\broi\b|consent|discharge|aftercare|summary|face ?sheet|financial|orientation|safety plan|screening|pre.?admission|inquiry|intake|crisis plan|agreement/i.test(n)) return false;
    // A draft (not signed) counts only for a therapy or progress note written that day: the intake links make biopsych,
    // H&P and psych eval drafts on one click (second review).
    return signed || /individual|progress/i.test(n);
  };
  // A payor change: into another template row, or between two different payors that both land in Other / self-pay.
  var drPayorChanged = function (a, b, prog) {
    var ba = drBucket(a, prog), bb = drBucket(b, prog), norm = function (x) { return attStrip(x).toLowerCase().replace(/[^a-z0-9]/g, ''); };
    return ba !== bb || (ba === 'Other / self-pay' && norm(a) !== norm(b));
  };
  var drAssessed = function (bio, trish) { return bio && trish ? 'Both' : bio ? 'Biopsych' : trish ? 'Trish' : 'No'; };
  // "Discharge Against Staff Advice" -> "Against Staff Advice"
  var drDcReason = function (t) { return attStrip(t).replace(/^discharge\s+/i, '') || 'Other'; };
  // The absence reason for the report: what the absence note says, or why it says nothing.
  var drAbsReason = function (mark, noteText) {
    var a = mcAbsence(noteText);
    if (mark === 2 || mark === 3) return a && a.mark === mark && a.reason ? a.reason : 'Not given (' + (mark === 2 ? 'excused' : 'unexcused') + ')';
    return 'Not marked in LightningStep yet';
  };
  // Excel's day number for a date (1900 system): 2026-12-23 -> 46379.
  var drSerial = function (iso) { var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 864e5) : 0; };
  var drMDY = function (iso) { var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? m[2] + ' ' + m[3] + ' ' + m[1].slice(2) : ''; };
  // Tamara's own file name: "Crosshope_Daily_Census_Template 12 23 26.xlsx".
  var drFileName = function (iso) { return 'Crosshope_Daily_Census_Template ' + drMDY(iso) + '.xlsx'; };
  var drSubject = function (iso) { return 'Daily Report ' + drMDY(iso).replace(/ /g, '/'); };
  // The email's text: the day and the totals, no names (the names are in the attachment).
  var drMailBody = function (rep, dayLabel) {
    return 'Hi Abigail,\n\nAttached is the daily census report for ' + dayLabel + '.\n\n' +
      'Census: PHP ' + rep.totals.PHP + ', IOP ' + rep.totals.IOP + '\n' +
      'In group: PHP ' + rep.inGroup.PHP + ', IOP ' + rep.inGroup.IOP + '\n' +
      'Admissions: ' + rep.admissions.length + '. Discharges: ' + rep.discharges.length + '. Absences: ' + (rep.absences.length - (rep.notMarked || 0)) + (rep.notMarked ? ' (and ' + rep.notMarked + ' not marked in LightningStep yet)' : '') + '.' +
      (rep.changes.length ? ' Program or payor changes: ' + rep.changes.length + '.' : '') + '\n\nThanks,\nTamara';
  };
  var drQuery = function (o) { return Object.keys(o).map(function (k) { return k + '=' + encodeURIComponent(o[k]).replace(/%2C/gi, ','); }).join('&'); };
  // Outlook on the web opens a new message with these filled in. mailto: is the fallback for a mail app.
  var drMailto = function (subject, body) { return 'mailto:' + DR_TO.join(',') + '?' + drQuery({ cc: DR_CC.join(','), subject: subject, body: body }); };
  // 0.7.1 (tested live 28 Dec 2026): Outlook on the web's compose link ignores cc=, every way of writing it. It fills To, Cc,
  // subject and body when the whole email goes in as one mailto link (mailtouri=), the way Outlook opens mailto links itself.
  var drComposeUrl = function (subject, body) { return 'https://outlook.office.com/mail/deeplink/compose?mailtouri=' + encodeURIComponent(drMailto(subject, body)); };
  var DR_STYLES = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:mc=\"http://schemas.openxmlformats.org/markup-compatibility/2006\" mc:Ignorable=\"x14ac x16r2 xr\" xmlns:x14ac=\"http://schemas.microsoft.com/office/spreadsheetml/2009/9/ac\" xmlns:x16r2=\"http://schemas.microsoft.com/office/spreadsheetml/2015/02/main\" xmlns:xr=\"http://schemas.microsoft.com/office/spreadsheetml/2014/revision\"><numFmts count=\"1\"><numFmt numFmtId=\"164\" formatCode=\"mm/dd/yyyy\"/></numFmts><fonts count=\"7\" x14ac:knownFonts=\"1\"><font><sz val=\"11\"/><color theme=\"1\"/><name val=\"Calibri\"/><family val=\"2\"/><charset val=\"1\"/></font><font><b/><sz val=\"18\"/><color rgb=\"FF1F4E5F\"/><name val=\"Calibri\"/><charset val=\"1\"/></font><font><b/><sz val=\"11\"/><color rgb=\"FF222222\"/><name val=\"Calibri\"/><charset val=\"1\"/></font><font><sz val=\"11\"/><color rgb=\"FF222222\"/><name val=\"Calibri\"/><charset val=\"1\"/></font><font><b/><sz val=\"12\"/><color rgb=\"FFFFFFFF\"/><name val=\"Calibri\"/><charset val=\"1\"/></font><font><sz val=\"10\"/><color rgb=\"FF52646B\"/><name val=\"Calibri\"/><charset val=\"1\"/></font><font><b/><sz val=\"11\"/><color rgb=\"FF1F4E5F\"/><name val=\"Calibri\"/><charset val=\"1\"/></font></fonts><fills count=\"5\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill><fill><patternFill patternType=\"solid\"><fgColor rgb=\"FF1F4E5F\"/><bgColor rgb=\"FF333399\"/></patternFill></fill><fill><patternFill patternType=\"solid\"><fgColor rgb=\"FFDCE9ED\"/><bgColor rgb=\"FFCCFFFF\"/></patternFill></fill><fill><patternFill patternType=\"solid\"><fgColor theme=\"0\"/><bgColor indexed=\"64\"/></patternFill></fill></fills><borders count=\"2\"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style=\"thin\"><color rgb=\"FFB8C4C8\"/></left><right style=\"thin\"><color rgb=\"FFB8C4C8\"/></right><top style=\"thin\"><color rgb=\"FFB8C4C8\"/></top><bottom style=\"thin\"><color rgb=\"FFB8C4C8\"/></bottom><diagonal/></border></borders><cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs><cellXfs count=\"17\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\"/><xf numFmtId=\"0\" fontId=\"1\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\"/><xf numFmtId=\"0\" fontId=\"2\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\" applyAlignment=\"1\"><alignment horizontal=\"right\" vertical=\"center\"/></xf><xf numFmtId=\"164\" fontId=\"3\" fillId=\"0\" borderId=\"1\" xfId=\"0\" applyNumberFormat=\"1\" applyFont=\"1\" applyBorder=\"1\" applyAlignment=\"1\"><alignment horizontal=\"center\" vertical=\"center\"/></xf><xf numFmtId=\"0\" fontId=\"4\" fillId=\"2\" borderId=\"1\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\" applyBorder=\"1\" applyAlignment=\"1\"><alignment horizontal=\"left\" vertical=\"center\" indent=\"1\"/></xf><xf numFmtId=\"0\" fontId=\"4\" fillId=\"2\" borderId=\"1\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\" applyBorder=\"1\" applyAlignment=\"1\"><alignment horizontal=\"right\" vertical=\"center\"/></xf><xf numFmtId=\"0\" fontId=\"2\" fillId=\"3\" borderId=\"1\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\" applyBorder=\"1\" applyAlignment=\"1\"><alignment horizontal=\"center\" vertical=\"center\"/></xf><xf numFmtId=\"0\" fontId=\"3\" fillId=\"0\" borderId=\"1\" xfId=\"0\" applyFont=\"1\" applyBorder=\"1\" applyAlignment=\"1\"><alignment horizontal=\"left\" vertical=\"center\" wrapText=\"1\" indent=\"1\"/></xf><xf numFmtId=\"3\" fontId=\"3\" fillId=\"0\" borderId=\"1\" xfId=\"0\" applyNumberFormat=\"1\" applyFont=\"1\" applyBorder=\"1\" applyAlignment=\"1\"><alignment horizontal=\"center\" vertical=\"center\" wrapText=\"1\"/></xf><xf numFmtId=\"0\" fontId=\"2\" fillId=\"3\" borderId=\"1\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\" applyBorder=\"1\" applyAlignment=\"1\"><alignment horizontal=\"left\" vertical=\"center\" indent=\"1\"/></xf><xf numFmtId=\"3\" fontId=\"2\" fillId=\"3\" borderId=\"1\" xfId=\"0\" applyNumberFormat=\"1\" applyFont=\"1\" applyFill=\"1\" applyBorder=\"1\" applyAlignment=\"1\"><alignment horizontal=\"center\" vertical=\"center\"/></xf><xf numFmtId=\"0\" fontId=\"3\" fillId=\"0\" borderId=\"1\" xfId=\"0\" applyFont=\"1\" applyBorder=\"1\" applyAlignment=\"1\"><alignment horizontal=\"center\" vertical=\"center\" wrapText=\"1\"/></xf><xf numFmtId=\"0\" fontId=\"5\" fillId=\"3\" borderId=\"1\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\" applyBorder=\"1\" applyAlignment=\"1\"><alignment horizontal=\"left\" vertical=\"center\" indent=\"1\"/></xf><xf numFmtId=\"0\" fontId=\"0\" fillId=\"3\" borderId=\"1\" xfId=\"0\" applyFill=\"1\" applyBorder=\"1\"/><xf numFmtId=\"0\" fontId=\"6\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\"/><xf numFmtId=\"0\" fontId=\"3\" fillId=\"0\" borderId=\"1\" xfId=\"0\" applyFont=\"1\" applyBorder=\"1\" applyAlignment=\"1\"><alignment horizontal=\"left\" vertical=\"center\" indent=\"1\"/></xf><xf numFmtId=\"0\" fontId=\"3\" fillId=\"4\" borderId=\"1\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\" applyBorder=\"1\" applyAlignment=\"1\"><alignment horizontal=\"left\" vertical=\"center\" wrapText=\"1\" indent=\"1\"/></xf></cellXfs><cellStyles count=\"1\"><cellStyle name=\"Normal\" xfId=\"0\" builtinId=\"0\"/></cellStyles><dxfs count=\"0\"/><tableStyles count=\"0\" defaultTableStyle=\"TableStyleMedium2\" defaultPivotStyle=\"PivotStyleLight16\"/><colors><indexedColors><rgbColor rgb=\"FF000000\"/><rgbColor rgb=\"FFFFFFFF\"/><rgbColor rgb=\"FFFF0000\"/><rgbColor rgb=\"FF00FF00\"/><rgbColor rgb=\"FF0000FF\"/><rgbColor rgb=\"FFFFFF00\"/><rgbColor rgb=\"FFFF00FF\"/><rgbColor rgb=\"FF00FFFF\"/><rgbColor rgb=\"FF800000\"/><rgbColor rgb=\"FF008000\"/><rgbColor rgb=\"FF000080\"/><rgbColor rgb=\"FF808000\"/><rgbColor rgb=\"FF800080\"/><rgbColor rgb=\"FF008080\"/><rgbColor rgb=\"FFB8C4C8\"/><rgbColor rgb=\"FF808080\"/><rgbColor rgb=\"FF9999FF\"/><rgbColor rgb=\"FF993366\"/><rgbColor rgb=\"FFFFFFCC\"/><rgbColor rgb=\"FFDCE9ED\"/><rgbColor rgb=\"FF660066\"/><rgbColor rgb=\"FFFF8080\"/><rgbColor rgb=\"FF0066CC\"/><rgbColor rgb=\"FFCCCCFF\"/><rgbColor rgb=\"FF000080\"/><rgbColor rgb=\"FFFF00FF\"/><rgbColor rgb=\"FFFFFF00\"/><rgbColor rgb=\"FF00FFFF\"/><rgbColor rgb=\"FF800080\"/><rgbColor rgb=\"FF800000\"/><rgbColor rgb=\"FF008080\"/><rgbColor rgb=\"FF0000FF\"/><rgbColor rgb=\"FF00CCFF\"/><rgbColor rgb=\"FFCCFFFF\"/><rgbColor rgb=\"FFCCFFCC\"/><rgbColor rgb=\"FFFFFF99\"/><rgbColor rgb=\"FF99CCFF\"/><rgbColor rgb=\"FFFF99CC\"/><rgbColor rgb=\"FFCC99FF\"/><rgbColor rgb=\"FFFFCC99\"/><rgbColor rgb=\"FF3366FF\"/><rgbColor rgb=\"FF33CCCC\"/><rgbColor rgb=\"FF99CC00\"/><rgbColor rgb=\"FFFFCC00\"/><rgbColor rgb=\"FFFF9900\"/><rgbColor rgb=\"FFFF6600\"/><rgbColor rgb=\"FF52646B\"/><rgbColor rgb=\"FF969696\"/><rgbColor rgb=\"FF1F4E5F\"/><rgbColor rgb=\"FF339966\"/><rgbColor rgb=\"FF003300\"/><rgbColor rgb=\"FF333300\"/><rgbColor rgb=\"FF993300\"/><rgbColor rgb=\"FF993366\"/><rgbColor rgb=\"FF333399\"/><rgbColor rgb=\"FF222222\"/><rgbColor rgb=\"00003366\"/><rgbColor rgb=\"00339966\"/><rgbColor rgb=\"00003300\"/><rgbColor rgb=\"00333300\"/><rgbColor rgb=\"00993300\"/><rgbColor rgb=\"00993366\"/><rgbColor rgb=\"00333399\"/><rgbColor rgb=\"00333333\"/></indexedColors></colors><extLst><ext uri=\"{EB79DEF2-80B8-43e5-95BD-54CBDDF9020C}\" xmlns:x14=\"http://schemas.microsoft.com/office/spreadsheetml/2009/9/main\"><x14:slicerStyles defaultSlicerStyle=\"SlicerStyleLight1\"/></ext><ext uri=\"{9260A510-F301-46a8-8635-F512D64BE5F5}\" xmlns:x15=\"http://schemas.microsoft.com/office/spreadsheetml/2010/11/main\"><x15:timelineStyles defaultTimelineStyle=\"TimeSlicerStyleLight1\"/></ext></extLst></styleSheet>";
  var DR_THEME = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<a:theme xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" name=\"Office Theme\"><a:themeElements><a:clrScheme name=\"Office\"><a:dk1><a:srgbClr val=\"000000\"/></a:dk1><a:lt1><a:srgbClr val=\"FFFFFF\"/></a:lt1><a:dk2><a:srgbClr val=\"1F497D\"/></a:dk2><a:lt2><a:srgbClr val=\"EEECE1\"/></a:lt2><a:accent1><a:srgbClr val=\"4F81BD\"/></a:accent1><a:accent2><a:srgbClr val=\"C0504D\"/></a:accent2><a:accent3><a:srgbClr val=\"9BBB59\"/></a:accent3><a:accent4><a:srgbClr val=\"8064A2\"/></a:accent4><a:accent5><a:srgbClr val=\"4BACC6\"/></a:accent5><a:accent6><a:srgbClr val=\"F79646\"/></a:accent6><a:hlink><a:srgbClr val=\"0000FF\"/></a:hlink><a:folHlink><a:srgbClr val=\"800080\"/></a:folHlink></a:clrScheme><a:fontScheme name=\"Office\"><a:majorFont><a:latin typeface=\"Cambria\"/><a:ea typeface=\"\"/><a:cs typeface=\"\"/></a:majorFont><a:minorFont><a:latin typeface=\"Calibri\"/><a:ea typeface=\"\"/><a:cs typeface=\"\"/></a:minorFont></a:fontScheme><a:fmtScheme><a:fillStyleLst><a:solidFill><a:schemeClr val=\"phClr\"/></a:solidFill><a:gradFill><a:gsLst><a:gs pos=\"0\"><a:schemeClr val=\"phClr\"><a:tint val=\"50000\"/></a:schemeClr></a:gs><a:gs pos=\"35000\"><a:schemeClr val=\"phClr\"><a:tint val=\"37000\"/></a:schemeClr></a:gs><a:gs pos=\"100000\"><a:schemeClr val=\"phClr\"><a:tint val=\"15000\"/></a:schemeClr></a:gs></a:gsLst><a:lin ang=\"16200000\" scaled=\"1\"/><a:tileRect/></a:gradFill><a:gradFill><a:gsLst><a:gs pos=\"0\"><a:schemeClr val=\"phClr\"><a:shade val=\"51000\"/></a:schemeClr></a:gs><a:gs pos=\"80000\"><a:schemeClr val=\"phClr\"><a:shade val=\"93000\"/></a:schemeClr></a:gs><a:gs pos=\"100000\"><a:schemeClr val=\"phClr\"><a:shade val=\"94000\"/></a:schemeClr></a:gs></a:gsLst><a:lin ang=\"16200000\" scaled=\"0\"/><a:tileRect/></a:gradFill></a:fillStyleLst><a:lnStyleLst><a:ln w=\"9525\" cap=\"flat\" cmpd=\"sng\" algn=\"ctr\"><a:prstDash val=\"solid\"/></a:ln><a:ln w=\"25400\" cap=\"flat\" cmpd=\"sng\" algn=\"ctr\"><a:prstDash val=\"solid\"/></a:ln><a:ln w=\"38100\" cap=\"flat\" cmpd=\"sng\" algn=\"ctr\"><a:prstDash val=\"solid\"/></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val=\"phClr\"/></a:solidFill><a:gradFill><a:gsLst><a:gs pos=\"0\"><a:schemeClr val=\"phClr\"><a:tint val=\"40000\"/></a:schemeClr></a:gs><a:gs pos=\"40000\"><a:schemeClr val=\"phClr\"><a:tint val=\"45000\"/><a:shade val=\"99000\"/></a:schemeClr></a:gs><a:gs pos=\"100000\"><a:schemeClr val=\"phClr\"><a:shade val=\"20000\"/></a:schemeClr></a:gs></a:gsLst><a:path path=\"circle\"><a:fillToRect l=\"50000\" t=\"-80000\" r=\"50000\" b=\"180000\"/></a:path><a:tileRect/></a:gradFill><a:gradFill><a:gsLst><a:gs pos=\"0\"><a:schemeClr val=\"phClr\"><a:tint val=\"80000\"/></a:schemeClr></a:gs><a:gs pos=\"100000\"><a:schemeClr val=\"phClr\"><a:shade val=\"30000\"/></a:schemeClr></a:gs></a:gsLst><a:path path=\"circle\"><a:fillToRect l=\"50000\" t=\"50000\" r=\"50000\" b=\"50000\"/></a:path><a:tileRect/></a:gradFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>";
  // ----- The workbook: two sheets, built as text, zipped without compression -----
  var drX = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''); };
  var drStr = function (ref, s, text) { return '<c r="' + ref + '" s="' + s + '" t="inlineStr"><is><t xml:space="preserve">' + drX(text) + '</t></is></c>'; };
  var drNum = function (ref, s, n) { return '<c r="' + ref + '" s="' + s + '"><v>' + n + '</v></c>'; };
  var drBlank = function (ref, s) { return '<c r="' + ref + '" s="' + s + '"/>'; };
  var drFormula = function (ref, s, f, v) { return typeof v === 'number' ? '<c r="' + ref + '" s="' + s + '"><f>' + drX(f) + '</f><v>' + v + '</v></c>' : '<c r="' + ref + '" s="' + s + '" t="str"><f>' + drX(f) + '</f><v>' + drX(v) + '</v></c>'; };
  // Where everything goes. The template's layout: payors in rows 7 to 18, Attendance on the left from row 24, and on
  // the right Admissions, Absences, Discharges and Status changes, 9 rows each with a blank row between. A section with
  // more than 9 grows and pushes the next ones down; the Attendance list grows to match (45 rows at least).
  var drLayout = function (rep) {
    var secs = [['Admissions', 'Assessed? \u25BC', rep.admissions, 11], ['Absences', 'Reason \u25BC', rep.absences, 7],
      ['Discharges', 'Reason \u25BC', rep.discharges, 7], ['Status Changes (Program or Payor)', 'Status change \u25BC', rep.changes, 7]];
    var r = 22, out = [];
    secs.forEach(function (x) { var n = Math.max(9, x[2].length); out.push({ title: x[0], col: x[1], rows: x[2], s: x[3], head: r, first: r + 2, last: r + 1 + n }); r = r + 3 + n; });
    var end = Math.max(out[3].last + 1, 24 + rep.attendance.length);
    return { secs: out, end: end, attLast: end - 1 };
  };
  var drSheet1 = function (rep) {
    var L = drLayout(rep), rows = {};
    var put = function (ref, xml) { var m = ref.match(/^([A-Z]+)(\d+)$/); (rows[m[2]] = rows[m[2]] || {})[m[1]] = xml; };
    put('B2', drStr('B2', 1, 'Crosshope Daily Census Report'));
    put('B3', drStr('B3', 2, 'Report date')); put('C3', drNum('C3', 3, drSerial(rep.day)));
    put('B5', drStr('B5', 4, 'PHP Census by Payor')); put('C5', drBlank('C5', 5)); put('E5', drStr('E5', 4, 'IOP Census by Payor')); put('F5', drBlank('F5', 5));
    put('B6', drStr('B6', 6, 'Payor \u25BC')); put('C6', drStr('C6', 6, 'PHP clients')); put('E6', drStr('E6', 6, 'Payor \u25BC')); put('F6', drStr('F6', 6, 'IOP clients'));
    var tot = { PHP: 0, IOP: 0 };
    for (var i = 0; i < 12; i++) {
      var rr = 7 + i;
      [['PHP', 'B', 'C'], ['IOP', 'E', 'F']].forEach(function (g) {
        var name = DR_PAYORS[g[0]][i], n = name ? (rep.payors[g[0]] || {})[name] || 0 : 0;
        put(g[1] + rr, name ? drStr(g[1] + rr, 7, name) : drBlank(g[1] + rr, 7));
        put(g[2] + rr, n ? drNum(g[2] + rr, 8, n) : drBlank(g[2] + rr, 8));
        tot[g[0]] += n;
      });
    }
    put('B19', drStr('B19', 9, 'Total PHP')); put('C19', drFormula('C19', 10, 'IF(COUNT(C7:C18)=0,"",SUM(C7:C18))', tot.PHP || ''));
    put('E19', drStr('E19', 9, 'Total IOP')); put('F19', drFormula('F19', 10, 'IF(COUNT(F7:F18)=0,"",SUM(F7:F18))', tot.IOP || ''));
    // Attendance (left)
    var ar = 'C24:C' + L.attLast, nP = 0, nI = 0;
    rep.attendance.forEach(function (a) { if (a[1] === 'PHP') nP++; if (a[1] === 'IOP') nI++; });
    put('B22', drStr('B22', 4, 'Attendance'));
    put('C22', drFormula('C22', 5, 'IF(COUNTIF(' + ar + ',"PHP")+COUNTIF(' + ar + ',"IOP")=0,"","PHP: "&COUNTIF(' + ar + ',"PHP")&"   |   IOP: "&COUNTIF(' + ar + ',"IOP"))', nP + nI ? 'PHP: ' + nP + '   |   IOP: ' + nI : ''));
    put('B23', drStr('B23', 6, 'Name')); put('C23', drStr('C23', 6, 'Program / service \u25BC'));
    for (var a = 24; a <= L.attLast; a++) { var it = rep.attendance[a - 24]; put('B' + a, it ? drStr('B' + a, 7, it[0]) : drBlank('B' + a, 7)); put('C' + a, it ? drStr('C' + a, 7, it[1]) : drBlank('C' + a, 7)); }
    // The four sections (right)
    L.secs.forEach(function (x) {
      var rg = 'E' + x.first + ':E' + x.last;
      put('E' + x.head, drStr('E' + x.head, 4, x.title));
      put('F' + x.head, drFormula('F' + x.head, 5, 'IF(COUNTA(' + rg + ')=0,"","Total: "&COUNTA(' + rg + '))', x.rows.length ? 'Total: ' + x.rows.length : ''));
      put('E' + (x.head + 1), drStr('E' + (x.head + 1), 6, 'Name')); put('F' + (x.head + 1), drStr('F' + (x.head + 1), 6, x.col));
      for (var q = x.first; q <= x.last; q++) { var v = x.rows[q - x.first]; put('E' + q, v ? drStr('E' + q, 7, v[0]) : drBlank('E' + q, 7)); put('F' + q, v ? drStr('F' + q, x.s, v[1]) : drBlank('F' + q, x.s)); }
    });
    put('B' + L.end, drStr('B' + L.end, 12, 'End of attendance')); put('C' + L.end, drBlank('C' + L.end, 13));
    put('E' + L.end, drStr('E' + L.end, 12, 'End of status changes')); put('F' + L.end, drBlank('F' + L.end, 13));
    var order = ['A', 'B', 'C', 'D', 'E', 'F'];
    var data = Object.keys(rows).map(Number).sort(function (x, y) { return x - y; }).map(function (r) {
      var ht = r === 2 ? '27.75' : r === 3 ? '19.5' : '18.75';
      return '<row r="' + r + '" spans="2:6" ht="' + ht + '" customHeight="1">' + order.filter(function (c) { return rows[r][c]; }).map(function (c) { return rows[r][c]; }).join('') + '</row>';
    }).join('');
    var list = function (col, sqref) { return '<x14:dataValidation type="list" allowBlank="1"><x14:formula1><xm:f>OFFSET(\'Dropdown Lists\'!$' + col + '$5,0,0,COUNTA(\'Dropdown Lists\'!$' + col + '$5:$' + col + '$24),1)</xm:f></x14:formula1><xm:sqref>' + sqref + '</xm:sqref></x14:dataValidation>'; };
    var S = L.secs;
    var dv = [list('B', 'C24:C' + L.attLast), list('C', 'F' + S[1].first + ':F' + S[1].last), list('D', 'F' + S[2].first + ':F' + S[2].last), list('E', 'F' + S[0].first + ':F' + S[0].last),
      list('F', 'B7:B18'), list('G', 'E7:E18'), list('H', 'F' + S[3].first + ':F' + S[3].last)];
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="B2:F' + L.end + '"/><sheetViews><sheetView showGridLines="0" tabSelected="1" zoomScaleNormal="100" workbookViewId="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="B24" sqref="B24"/></sheetView></sheetViews>' +
      '<sheetFormatPr defaultColWidth="8.7109375" defaultRowHeight="15"/><cols><col min="1" max="1" width="3" customWidth="1"/><col min="2" max="3" width="34" customWidth="1"/><col min="4" max="4" width="4" customWidth="1"/><col min="5" max="5" width="34" customWidth="1"/><col min="6" max="6" width="40" customWidth="1"/></cols>' +
      '<sheetData>' + data + '</sheetData>' +
      '<dataValidations count="1"><dataValidation type="whole" operator="greaterThanOrEqual" allowBlank="1" showErrorMessage="1" errorTitle="Client count" error="Enter a whole number, 0 or higher." sqref="C7:C18 F7:F18"><formula1>0</formula1></dataValidation></dataValidations>' +
      '<pageMargins left="0.75" right="0.75" top="1" bottom="1" header="0.511811023622047" footer="0.511811023622047"/><pageSetup orientation="portrait"/>' +
      '<extLst><ext uri="{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:dataValidations count="' + dv.length + '" xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">' + dv.join('') + '</x14:dataValidations></ext></extLst></worksheet>';
  };
  // The Dropdown Lists sheet: the template's lists, with LightningStep's own absence reasons and discharge types.
  var drSheet2 = function () {
    var cols = [['B', 'Program / service', DR_SERVICES], ['C', 'Absence reason', DR_ABS_LIST], ['D', 'Discharge reason', DR_DC_LIST], ['E', 'Assessed?', DR_ASSESSED],
      ['F', 'PHP payor', DR_PAYORS.PHP], ['G', 'IOP payor', DR_PAYORS.IOP], ['H', 'Status change', DR_CHANGES]];
    var rows = '<row r="2" spans="2:8">' + drStr('B2', 14, 'Add, change or remove dropdown choices here. Keep each list free of blank rows.') + '</row>' +
      '<row r="4" spans="2:8">' + cols.map(function (c) { return drStr(c[0] + '4', 6, c[1]); }).join('') + '</row>';
    for (var r = 5; r <= 24; r++) rows += '<row r="' + r + '" spans="2:8">' + cols.map(function (c) { var v = c[2][r - 5]; return v ? drStr(c[0] + r, 15, v) : drBlank(c[0] + r, 15); }).join('') + '</row>';
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<dimension ref="B2:H24"/><sheetViews><sheetView showGridLines="0" zoomScaleNormal="100" workbookViewId="0"/></sheetViews><sheetFormatPr defaultColWidth="8.7109375" defaultRowHeight="15"/>' +
      '<cols><col min="1" max="1" width="3" customWidth="1"/><col min="2" max="8" width="36" customWidth="1"/></cols><sheetData>' + rows + '</sheetData>' +
      '<pageMargins left="0.75" right="0.75" top="1" bottom="1" header="0.511811023622047" footer="0.511811023622047"/><pageSetup orientation="portrait"/></worksheet>';
  };
  var DR_CRC = null;
  var drCrc = function (b) {
    if (!DR_CRC) { DR_CRC = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; DR_CRC[n] = c >>> 0; } }
    var x = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) x = DR_CRC[(x ^ b[i]) & 0xFF] ^ (x >>> 8); return (x ^ 0xFFFFFFFF) >>> 0;
  };
  // A zip with every file stored as it is (no compression), which Excel opens like any other.
  var drZip = function (files, iso) {
    var enc = new TextEncoder(), parts = [], central = [], off = 0;
    var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/), dosDate = m ? ((+m[1] - 1980) << 9) | (+m[2] << 5) | +m[3] : 0x21, dosTime = 12 << 11;
    var u16 = function (a, p, v) { a[p] = v & 255; a[p + 1] = (v >>> 8) & 255; };
    var u32 = function (a, p, v) { a[p] = v & 255; a[p + 1] = (v >>> 8) & 255; a[p + 2] = (v >>> 16) & 255; a[p + 3] = (v >>> 24) & 255; };
    files.forEach(function (f) {
      var name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = drCrc(data);
      var h = new Uint8Array(30 + name.length);
      u32(h, 0, 0x04034b50); u16(h, 4, 20); u16(h, 6, 0x0800); u16(h, 8, 0); u16(h, 10, dosTime); u16(h, 12, dosDate); u32(h, 14, crc); u32(h, 18, data.length); u32(h, 22, data.length); u16(h, 26, name.length); u16(h, 28, 0); h.set(name, 30);
      var c = new Uint8Array(46 + name.length);
      u32(c, 0, 0x02014b50); u16(c, 4, 20); u16(c, 6, 20); u16(c, 8, 0x0800); u16(c, 10, 0); u16(c, 12, dosTime); u16(c, 14, dosDate); u32(c, 16, crc); u32(c, 20, data.length); u32(c, 24, data.length); u16(c, 28, name.length); u16(c, 30, 0); u16(c, 32, 0); u16(c, 34, 0); u16(c, 36, 0); u32(c, 38, 0); u32(c, 42, off); c.set(name, 46);
      parts.push(h, data); central.push(c); off += h.length + data.length;
    });
    var csize = central.reduce(function (s, c) { return s + c.length; }, 0), e = new Uint8Array(22);
    u32(e, 0, 0x06054b50); u16(e, 8, files.length); u16(e, 10, files.length); u32(e, 12, csize); u32(e, 16, off);
    var all = parts.concat(central, [e]), size = all.reduce(function (s, p) { return s + p.length; }, 0), out = new Uint8Array(size), at = 0;
    all.forEach(function (p) { out.set(p, at); at += p.length; });
    return out;
  };
  var drWorkbook = function (rep) {
    var end = drLayout(rep).end, CT = 'application/vnd.openxmlformats-officedocument.', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
    return drZip([
      { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="' + CT + 'spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="' + CT + 'spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="' + CT + 'spreadsheetml.worksheet+xml"/>' +
        '<Override PartName="/xl/theme/theme1.xml" ContentType="' + CT + 'theme+xml"/><Override PartName="/xl/styles.xml" ContentType="' + CT + 'spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="' + CT + 'extended-properties+xml"/></Types>' },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId3" Type="' + REL + 'extended-properties" Target="docProps/app.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId1" Type="' + REL + 'officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'docProps/app.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>Microsoft Excel</Application></Properties>' },
      { name: 'docProps/core.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Crosshope Daily Census Report ' + drX(rep.day) + '</dc:title><dc:creator>CrossHope Office Tools</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">' + drX(rep.day) + 'T12:00:00Z</dcterms:created></cp:coreProperties>' },
      { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr/><bookViews><workbookView tabRatio="500"/></bookViews>' +
        '<sheets><sheet name="Daily Census" sheetId="1" r:id="rId1"/><sheet name="Dropdown Lists" sheetId="2" r:id="rId2"/></sheets><definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">\'Daily Census\'!$B$2:$F$' + end + '</definedName></definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId4" Type="' + REL + 'styles" Target="styles.xml"/><Relationship Id="rId3" Type="' + REL + 'theme" Target="theme/theme1.xml"/><Relationship Id="rId2" Type="' + REL + 'worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId1" Type="' + REL + 'worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
      { name: 'xl/styles.xml', data: DR_STYLES },
      { name: 'xl/theme/theme1.xml', data: DR_THEME },
      { name: 'xl/worksheets/sheet1.xml', data: drSheet1(rep) },
      { name: 'xl/worksheets/sheet2.xml', data: drSheet2() }
    ], rep.day);
  };
// Minimal text extractor for Chrome/Skia PDFs (Jotform prescreen). No outside code.
// pdfText(bytes: Uint8Array, inflate: async (Uint8Array) => Uint8Array) -> array of lines,
// each line = array of {x, s} chunks sorted left to right; caller joins.
async function pdfText(bytes, inflate) {
  const latin = new TextDecoder('latin1').decode(bytes);
  const objs = {};
  const re = /(\d+)\s+0\s+obj\b/g;
  let m;
  const starts = [];
  while ((m = re.exec(latin))) starts.push([+m[1], m.index + m[0].length]);
  for (let i = 0; i < starts.length; i++) {
    const [num, s] = starts[i];
    const e = latin.indexOf('endobj', s);
    const body = latin.slice(s, e);
    const o = { dict: body, stream: null };
    const si = body.indexOf('stream');
    if (si >= 0 && /\/Length/.test(body.slice(0, si))) {
      let ds = s + si + 6;
      if (latin[ds] === '\r') ds++;
      if (latin[ds] === '\n') ds++;
      const lenM = body.slice(0, si).match(/\/Length\s+(\d+)(\s+0\s+R)?/);
      let len;
      if (lenM && !lenM[2]) len = +lenM[1];
      else len = latin.indexOf('endstream', ds) - ds;
      o.dict = body.slice(0, si);
      o.raw = bytes.subarray(ds, ds + len);
    }
    objs[num] = o;
  }
  const getStream = async (n) => {
    const o = objs[n];
    if (!o || !o.raw) return '';
    if (o.text != null) return o.text;
    let b = o.raw;
    if (/\/FlateDecode/.test(o.dict)) b = await inflate(b);
    o.text = new TextDecoder('latin1').decode(b);
    return o.text;
  };
  const hex2 = (h) => { const a = []; for (let i = 0; i + 1 < h.length; i += 2) a.push(parseInt(h.substr(i, 2), 16)); return a; };
  const cmapCache = {};
  const cmap = async (n) => {
    if (cmapCache[n]) return cmapCache[n];
    const t = await getStream(n);
    const map = {}; let bytesPer = 2;
    const cs = t.match(/begincodespacerange\s*<([0-9a-fA-F]+)>/); if (cs) bytesPer = cs[1].length / 2;
    t.replace(/beginbfchar([\s\S]*?)endbfchar/g, (_, blk) => {
      blk.replace(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g, (__, a, b) => { map[parseInt(a, 16)] = uni(b); return ''; });
      return '';
    });
    t.replace(/beginbfrange([\s\S]*?)endbfrange/g, (_, blk) => {
      blk.replace(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<([0-9a-fA-F]+)>|\[([^\]]*)\])/g, (__, a, b, c, d, arr) => {
        const lo = parseInt(a, 16), hi = parseInt(b, 16);
        if (d) { let base = parseInt(d, 16); for (let k = lo; k <= hi; k++) map[k] = String.fromCodePoint(base + k - lo); }
        else { const items = arr.match(/<([0-9a-fA-F]+)>/g) || []; items.forEach((it, j) => { map[lo + j] = uni(it.slice(1, -1)); }); }
        return '';
      });
      return '';
    });
    return (cmapCache[n] = { map, bytesPer });
  };
  function uni(h) { let s = ''; for (let i = 0; i + 3 < h.length + 1 && i < h.length; i += 4) s += String.fromCharCode(parseInt(h.substr(i, 4), 16)); return s; }
  const ref = (dict, key) => { const r = dict.match(new RegExp('/' + key + '\\s+(\\d+)\\s+0\\s+R')); return r ? +r[1] : null; };
  const dictOf = (txt, key) => { // inline dict after /Key << ... >>
    const i = txt.indexOf('/' + key); if (i < 0) return null;
    let j = txt.indexOf('<<', i); if (j < 0) return null;
    // if a ref comes first, follow it
    const between = txt.slice(i + key.length + 1, j);
    const r = between.match(/^\s*(\d+)\s+0\s+R/);
    if (r) return objs[+r[1]] ? objs[+r[1]].dict : null;
    let depth = 0, k = j;
    for (; k < txt.length; k++) { if (txt.startsWith('<<', k)) { depth++; k++; } else if (txt.startsWith('>>', k)) { depth--; k++; if (!depth) break; } }
    return txt.slice(j, k + 1);
  };
  // pages in order
  const pages = Object.keys(objs).map(Number).filter(n => /\/Type\s*\/Page\b(?!s)/.test(objs[n].dict)).sort((a, b) => a - b);
  // order by Kids if available
  const root = Object.values(objs).find(o => /\/Type\s*\/Pages\b/.test(o.dict) && !/\/Parent/.test(o.dict));
  let order = pages;
  if (root) {
    const flat = [];
    const walk = (d) => { const k = d.match(/\/Kids\s*\[([^\]]*)\]/); if (!k) return; (k[1].match(/(\d+)\s+0\s+R/g) || []).forEach(x => { const n = +x.split(/\s+/)[0]; const o = objs[n]; if (!o) return; if (/\/Type\s*\/Pages\b/.test(o.dict)) walk(o.dict); else flat.push(n); }); };
    walk(root.dict);
    if (flat.length) order = flat;
  }
  const lines = [];
  let pageOffset = 0;
  for (const pn of order) {
    const pd = objs[pn].dict;
    const res = dictOf(pd, 'Resources') || '';
    const fontDict = dictOf(res, 'Font') || '';
    const fonts = {};
    (fontDict.match(/\/([A-Za-z0-9_.+-]+)\s+(\d+)\s+0\s+R/g) || []).forEach(x => { const mm = x.match(/\/([A-Za-z0-9_.+-]+)\s+(\d+)/); const fo = objs[+mm[2]]; const tu = fo && ref(fo.dict, 'ToUnicode'); fonts[mm[1]] = tu; });
    const cRefs = [];
    const cm = pd.match(/\/Contents\s*(\[([^\]]*)\]|(\d+)\s+0\s+R)/);
    if (cm) { if (cm[3]) cRefs.push(+cm[3]); else (cm[2].match(/(\d+)\s+0\s+R/g) || []).forEach(x => cRefs.push(+x.split(/\s+/)[0])); }
    let content = '';
    for (const c of cRefs) content += (await getStream(c)) + '\n';
    // tokenize
    const toks = content.match(/<[0-9a-fA-F\s]*>|\((?:\\.|[^\\)])*\)|\[|\]|\/[^\s/\[\]()<>]+|-?\d*\.?\d+|[A-Za-z'"*]+/g) || [];
    let stack = [], arr = null, font = null, fsize = 10, ctm = [1, 0, 0, 1, 0, 0], tm = [1, 0, 0, 1, 0, 0], tlm = [1, 0, 0, 1, 0, 0];
    const gstack = [];
    const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
    const chunks = [];
    const emit = async (hexes) => {
      if (!font || !fonts[font]) return;
      const cmp = await cmap(fonts[font]);
      let s = '';
      for (const h of hexes) { const b = hex2(h.replace(/\s/g, '')); for (let i = 0; i + cmp.bytesPer <= b.length; i += cmp.bytesPer) { let code = 0; for (let k = 0; k < cmp.bytesPer; k++) code = code * 256 + b[i + k]; s += cmp.map[code] != null ? cmp.map[code] : ''; } }
      if (!s) return;
      const p = mul(tm, ctm);
      const sz = Math.abs(fsize * Math.hypot(p[0], p[1])) || 10;
      chunks.push({ x: p[4], y: pageOffset - p[5], s, sz });
    };
    for (const t of toks) {
      if (t === '[') { arr = []; continue; }
      if (t === ']') { stack.push(arr); arr = null; continue; }
      if (arr) { arr.push(t); continue; }
      if (/^[A-Za-z'"*]+$/.test(t)) {
        const op = t, a = stack; stack = [];
        if (op === 'q') gstack.push(ctm.slice());
        else if (op === 'Q') ctm = gstack.pop() || [1, 0, 0, 1, 0, 0];
        else if (op === 'cm') ctm = mul(a.slice(-6).map(Number), ctm);
        else if (op === 'BT') { tm = [1, 0, 0, 1, 0, 0]; tlm = tm.slice(); }
        else if (op === 'Tm') { tm = a.slice(-6).map(Number); tlm = tm.slice(); }
        else if (op === 'Td' || op === 'TD') { const [tx, ty] = a.slice(-2).map(Number); tlm = mul([1, 0, 0, 1, tx, ty], tlm); tm = tlm.slice(); }
        else if (op === 'Tf') { font = String(a[a.length - 2] || '').slice(1); fsize = +a[a.length - 1] || 10; }
        else if (op === 'Tj' || op === "'" || op === '"') { const h = a[a.length - 1]; if (h && h[0] === '<') await emit([h.slice(1, -1)]); }
        else if (op === 'TJ') { const ar = a[a.length - 1] || []; await emit(ar.filter(x => x[0] === '<').map(x => x.slice(1, -1))); }
        continue;
      }
      stack.push(t);
    }
    // group by y (Skia flips y: larger y = lower), page coordinates
    let maxY = -1e9;
    chunks.forEach(c => { if (c.y > maxY) maxY = c.y; });
    chunks.sort((a, b) => a.y - b.y || a.x - b.x);
    for (const c of chunks) {
      const L = lines.length && Math.abs(lines[lines.length - 1].y - c.y) < c.sz * 0.6 ? lines[lines.length - 1] : null;
      if (L) L.parts.push(c); else lines.push({ y: c.y, parts: [c] });
    }
    pageOffset = maxY + 2000;
  }
  const wid = (str) => { let w = 0; for (const ch of str) w += /[mwMW]/.test(ch) ? 0.86 : /[A-Z0-9]/.test(ch) ? 0.66 : /[iljI.,;:!|'ft]/.test(ch) ? 0.3 : ch === ' ' ? 0.26 : /[r]/.test(ch) ? 0.36 : 0.53; return w; };
  // merge glyphs into words and columns: returns array of lines, each an array of column strings
  return lines.map(l => {
    l.parts.sort((a, b) => a.x - b.x);
    const cols = []; let cur = '', end = -1e9;
    for (const c of l.parts) {
      const gap = c.x - end;
      if (cur && gap > c.sz * 2.2) { cols.push(cur); cur = ''; }
      else if (cur && gap > c.sz * 0.16) cur += ' ';
      cur += c.s;
      end = c.x + wid(c.s) * c.sz;
    }
    if (cur) cols.push(cur);
    return cols.map(x => x.replace(/\s+/g, ' ').trim());
  });
}

  // ---------- Lucet Authorized Delegate Form: the rules (0.10.0, 1 Jan 2027) ----------
  // Mendy, 1 Jan 2027: build Lucet's delegate form into Tamara's buttons so a patient in front of her can sign it
  // fast, by typing or drawing a signature. Lucet's form (v. 022023) is a fillable PDF; the blank copy is kept in
  // this repo (office-manager/assets/) and checked against LD_BLANK_SHA256 before it is used, so the file that
  // gets filled is always Lucet's own, unchanged. Field names were read from the PDF with pdf-lib on 1 Jan 2027.
  // Nothing here needs a page: the node tests fill a real copy of the form with made-up data.
  var LD_VERSION = '022023';
  var LD_BLANK_PATH = 'office-manager/assets/lucet-authorized-delegate-form-v022023.pdf';
  var LD_BLANK_SHA256 = 'cdc2bdfd990f84238c70d5c1ea069815ee22da68b3f8ab534d6468edb75e58d4';
  // pdf-lib 1.17.1 from jsDelivr, pinned by its sha384 (checked 1 Jan 2027 against the npm package).
  var LD_PDFLIB_URL = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
  var LD_PDFLIB_SRI = 'sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI';
  // Part 2, the organization: Absolute Authorizations, who handle CrossHope's authorizations from 1 Jan 2027.
  // Phone from Brian Neumann's email signature. Their street address wasn't published (1 Jan 2027): Tamara can type
  // it in the box; ask Absolute for it and put it here.
  var LD_DELEGATE = { name: 'Absolute Authorizations LLC', address: '', cityStateZip: 'Orangeburg, NY', phone: '929-605-5801' };
  // The PDF's own field names (pdf-lib, 1 Jan 2027). Part 3's first two boxes share one long name.
  var LD_F = {
    memberName: 'Name of Member as shown on ID card', memberDob: 'Member Date of Birth', address: 'Address', cityStateZip: 'City State Zip', memberId: 'Member ID number as shown on ID card',
    orgName: 'Organizations Name', orgAddress: 'Address_4', orgCity: 'City State Zip_4', orgPhone: 'Phone Number_3',
    shareIncluding: 'All information about eligibility enrollment plan benefits claims correspondence to or from Lucet and prior',
    shareExcluding: 'All information about eligibility enrollment plan benefits claims correspondence to or from Lucet and prior_2',
    shareSpecific: 'Only specific information', specificText: 'undefined',
    memberSig: 'Member Signature', memberDate: 'Todays Date MMDDYYYY',
    repName: 'Print Name of Personal Representative', repSig: 'Personal Representative Signature', repDate: 'Todays Date MMDDYYYY_2', repRelation: 'Relationship to Member'
  };
  // Part 3, in Lucet's words (shown to the patient before they pick). Only one may be picked.
  var LD_SHARE = [
    { key: 'including', label: 'Share everything, INCLUDING alcohol and drug use information', text: 'All information about eligibility, enrollment, plan benefits, claims, correspondence to or from Lucet and prior authorization or determinations for services provided by any physician or hospital, INCLUDING alcohol and substance use information.' },
    { key: 'excluding', label: 'Share everything, but NOT alcohol and drug use information', text: 'All information about eligibility, enrollment, plan benefits, claims, correspondence to or from Lucet and prior authorization or determinations for services provided by any physician or hospital, EXCLUDING alcohol and substance use information.' },
    { key: 'specific', label: 'Share only what I write here', text: 'Only specific information (written in by the member).' }
  ];
  // Part 4 in Lucet's words: the patient reads this above the signature.
  var LD_SIGN_TEXT = 'By signing here, you give Lucet permission to share any of your personal information that is protected by federal or state law with the authorized delegate(s) named in Part 2 of this form. You understand that this personal information may include detailed medical information about you, including information about substance abuse and mental health conditions if you have approved it in Part 3 of this form. That information does not include psychotherapy notes, HIV information, or genetic information. This authorization is valid for one year unless otherwise specified or revoked. You may change your decision about sharing your information at any time.';

  // MM/DD/YYYY from YYYY-MM-DD, MM/DD/YYYY or M/D/YY. '' when it isn't a date.
  function ldDate(s) {
    s = String(s == null ? '' : s).trim();
    var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    var ok = function (mo, d, y) { mo = Number(mo); d = Number(d); return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? ('0' + mo).slice(-2) + '/' + ('0' + d).slice(-2) + '/' + y : ''; };
    if (m) return ok(m[2], m[3], m[1]);
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
    // A two-digit year later than this year's is in the 1900s (a birth date is never in the future).
    if (m) { var yy = new Date().getFullYear() % 100, y = m[3].length === 2 ? (Number(m[3]) > yy ? '19' : '20') + m[3] : m[3]; return ok(m[1], m[2], y); }
    return '';
  }
  // LightningStep lists people as "Last, First" (the census). The card and Lucet's form want "First Last".
  function ldCardName(s) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    var m = s.match(/^([^,]+),\s*(.+)$/);
    return m ? (m[2] + ' ' + m[1]).trim() : s;
  }
  // Text pdf-lib's Helvetica can write (WinAnsi): accents dropped (Jose for José), anything else outside Latin-1 as '?'.
  function ldPlain(v) {
    var t = String(v == null ? '' : v).trim();
    try { t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
    return t.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
  }
  // Lucet handles Blue Cross ARKANSAS members (and Health Advantage, BlueAdvantage). The payer names are LightningStep's
  // contract names (BCBS Arkansas is contract 3; the same words as pickContract's BCBS Arkansas line). Another state's
  // Blue plan (BCBS Michigan, contract 77) is not Lucet: ldBlueKind tells them apart.
  function ldBlueKind(name) {
    var t = String(name || '').toLowerCase();
    if (/health\s*advantage|blue\s*advantage|arkansas\s*blue|blue\s*cross.*arkansas|arkansas.*blue\s*cross|bcbs\s*(of\s*)?(ar|arkansas)\b|arhome.*(bcbs|blue)/.test(t)) return 'arkansas';
    if (/blue\s*cross|blue\s*shield|\bbcbs\b|anthem|wellmark|highmark|premera|regence|carefirst|florida blue/.test(t)) return 'other';
    return '';
  }
  // What must be filled in before the patient signs (staff side), and before saving (patient side).
  // d: { memberName, memberDob, address, cityStateZip, memberId, org:{name,address,cityStateZip,phone},
  //      share:'including'|'excluding'|'specific', specificText, signer:'member'|'rep', repName, repRelation,
  //      sig:{ kind:'typed'|'drawn', typedName, png } }
  function ldMissing(d, stage) {
    var miss = [], has = function (v) { return /\S/.test(String(v == null ? '' : v)); };
    d = d || {};
    if (!has(d.memberName)) miss.push('the member\'s name');
    if (!ldDate(d.memberDob)) miss.push('the date of birth');
    if (!has(d.memberId)) miss.push('the member ID');
    var o = d.org || {};
    if (!has(o.name)) miss.push('the delegate\'s name (Part 2)');
    if (stage === 'sign') {
      if (['including', 'excluding', 'specific'].indexOf(d.share) < 0) miss.push('what to share (Part 3)');
      if (d.share === 'specific' && !has(d.specificText)) miss.push('what to share, written in');
      if (d.signer === 'rep' && (!has(d.repName) || !has(d.repRelation))) miss.push('the representative\'s name and relationship');
      var s = d.sig || {};
      if (s.kind === 'typed' && !has(s.typedName)) miss.push('your typed name');
      else if (!(s.png && s.png.length)) miss.push('a signature');
    }
    return miss;
  }
  // The text fields and the one checkbox to fill, by the PDF's own names.
  function ldFieldValues(d, todayUs) {
    var o = d.org || {}, t = {};
    t[LD_F.memberName] = String(d.memberName || '').trim();
    t[LD_F.memberDob] = ldDate(d.memberDob);
    t[LD_F.address] = String(d.address || '').trim();
    t[LD_F.cityStateZip] = String(d.cityStateZip || '').trim();
    t[LD_F.memberId] = String(d.memberId || '').trim();
    t[LD_F.orgName] = String(o.name || '').trim();
    t[LD_F.orgAddress] = String(o.address || '').trim();
    t[LD_F.orgCity] = String(o.cityStateZip || '').trim();
    t[LD_F.orgPhone] = String(o.phone || '').trim();
    if (d.share === 'specific') t[LD_F.specificText] = String(d.specificText || '').trim();
    if (d.signer === 'rep') { t[LD_F.repName] = String(d.repName || '').trim(); t[LD_F.repRelation] = String(d.repRelation || '').trim(); t[LD_F.repDate] = todayUs; }
    else t[LD_F.memberDate] = todayUs;
    var box = d.share === 'including' ? LD_F.shareIncluding : d.share === 'excluding' ? LD_F.shareExcluding : d.share === 'specific' ? LD_F.shareSpecific : '';
    return { text: t, check: box };
  }
  // The file name in the chart: "Lucet Authorized Delegate Form - First L - MM-DD-YYYY.pdf" (first name and last
  // initial only, so the name in the Scanned Documents list doesn't spell out the whole name).
  function ldFileName(memberName, todayUs) {
    var parts = ldPlain(memberName).replace(/,/g, ' ').trim().split(/\s+/).filter(Boolean);
    // "John Smith Jr." is John S, not John J.
    while (parts.length > 2 && /^(jr|sr|ii|iii|iv)\.?$/i.test(parts[parts.length - 1])) parts.pop();
    var first = parts[0] || 'Patient', lastI = parts.length > 1 ? parts[parts.length - 1].charAt(0).toUpperCase() : '';
    return ('Lucet Authorized Delegate Form - ' + first + (lastI ? ' ' + lastI : '') + ' - ' + String(todayUs || '').replace(/\//g, '-') + '.pdf').replace(/[^A-Za-z0-9 ._-]/g, '');
  }
  // Fills Lucet's PDF. PDFLib: the pdf-lib module. blank: the blank form's bytes (Uint8Array). d: as in ldMissing.
  // stamp: one line of signing details printed small at the foot of page 3 (who, when, how).
  // Signature fields can't hold a picture in pdf-lib, so the picture is drawn on the page where the field sits
  // and both signature fields are removed; then the form is flattened so the filled copy can't be changed.
  async function ldFill(PDFLib, blank, d, todayUs, stamp) {
    var doc = await PDFLib.PDFDocument.load(blank);
    var form = doc.getForm(), v = ldFieldValues(d, todayUs);
    Object.keys(v.text).forEach(function (k) { if (v.text[k]) form.getTextField(k).setText(ldPlain(v.text[k])); });
    if (v.check) form.getCheckBox(v.check).check();
    var pages = doc.getPages(), p3 = pages[2];
    var sigField = form.getField(d.signer === 'rep' ? LD_F.repSig : LD_F.memberSig);
    var rect = sigField.acroField.getWidgets()[0].getRectangle();
    var img = await doc.embedPng(d.sig.png);
    // Fit the signature inside the signature box (Lucet's printed words sit just above and below it; seen in the
    // first live test, 1 Jan 2027, a taller picture covered them): at most the box's height less 1 point each side.
    var h = rect.height - 2, w = img.width * (h / img.height);
    if (w > rect.width - 6) { w = rect.width - 6; h = img.height * (w / img.width); }
    p3.drawImage(img, { x: rect.x + 3, y: rect.y + (rect.height - h) / 2, width: w, height: h });
    [LD_F.memberSig, LD_F.repSig].forEach(function (n) { try { form.removeField(form.getField(n)); } catch (e) {} });
    if (stamp) {
      var font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
      p3.drawText(String(stamp).replace(/[^\x20-\x7E]/g, ' ').slice(0, 160), { x: 33, y: 12, size: 7, font: font, color: PDFLib.rgb(0.25, 0.25, 0.25) });
    }
    form.updateFieldAppearances();
    form.flatten();
    return await doc.save();
  }
  // Hex SHA-256 of bytes, with the page's own crypto (node 18+ has it too).
  async function ldSha256(bytes) {
    var c = (typeof crypto !== 'undefined' && crypto.subtle) ? crypto : require('crypto').webcrypto;
    var h = await c.subtle.digest('SHA-256', bytes);
    return Array.prototype.map.call(new Uint8Array(h), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  // ---------- New letter, part 2 (SharePoint) ----------
  // Runs on SharePoint only when the LightningStep button opened it
  // (?chotletter=1). Copies the letterhead template into CrossHope Letters with
  // a new name, then opens the copy in Word for the web.
  // The template itself is never opened or changed.
  function sharepointLetter() {
  if (!/[?&]chotletter=1/.test(location.search)) return;
  var SITE = '/sites/RestauraBH';
  var FOLDER = SITE + '/Shared Documents/Arkansas Clinic/CrossHope Letters';
  var TEMPLATE = FOLDER + '/_Template (do not edit)/CrossHope Letterhead.docx';
  var H = { Accept: 'application/json;odata=nometadata', 'Content-Type': 'application/json;odata=nometadata' };
  function say(html, bad) {
    var d = document.getElementById('chot-letter-msg');
    if (!d) { d = document.createElement('div'); d.id = 'chot-letter-msg'; document.documentElement.appendChild(d); }
    d.style.cssText = 'position:fixed;top:20px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;border:3px solid ' + (bad ? '#b91c1c' : '#1a73e8') + ';border-radius:10px;padding:16px 20px;font:16px system-ui,"Segoe UI",sans-serif;max-width:560px;box-shadow:0 6px 24px rgba(0,0,0,.25)';
    d.innerHTML = html;
  }
  function stamp() {
    var n = new Date(), h = n.getHours(), ap = h < 12 ? 'AM' : 'PM'; h = h % 12 || 12;
    var p = function (x) { return (x < 10 ? '0' : '') + x; };
    return n.getFullYear() + '-' + p(n.getMonth() + 1) + '-' + p(n.getDate()) + ' ' + h + '-' + p(n.getMinutes()) + '-' + p(n.getSeconds()) + ' ' + ap;
  }
  async function go() {
    practiceBanner();
    if (practiceOn()) {
      // Practice: write down the copy that would be made, and make nothing.
      guard('New letter: copy the letterhead into CrossHope Letters', 'POST ' + SITE + '/_api/SP.MoveCopyUtil.CopyFileByPath(overwrite=false)', ['srcPath', 'destPath'], function () {});
      say('<b>Practice mode: no letter was made.</b><br>In a real run, a new letter opens in Word here. You can close this tab.');
      return;
    }
    say('<b>Making a new CrossHope letter...</b>');
    try {
      var ci = await chotFetch(SITE + '/_api/contextinfo', { method: 'POST', headers: H, credentials: 'include' }, 'New letter: ask SharePoint for a form key');
      if (!ci.ok) throw new Error('no-access');
      var dg = (await ci.json()).FormDigestValue;
      var name = 'Letter ' + stamp() + '.docx';
      var dst = FOLDER + '/' + name;
      var r = await chotFetch(SITE + '/_api/SP.MoveCopyUtil.CopyFileByPath(overwrite=false)', { method: 'POST', credentials: 'include', headers: Object.assign({ 'X-RequestDigest': dg }, H),
        body: JSON.stringify({ srcPath: { DecodedUrl: location.origin + TEMPLATE }, destPath: { DecodedUrl: location.origin + dst } }) }, 'New letter: copy the letterhead into CrossHope Letters');
      if (r.status === 401 || r.status === 403) throw new Error('no-access');
      if (!r.ok) throw new Error('copy ' + r.status);
      var f = await chotFetch(SITE + "/_api/web/GetFileByServerRelativePath(decodedurl='" + encodeURIComponent(dst).replace(/'/g, "''") + "')?$select=UniqueId", { headers: H, credentials: 'include' });
      if (!f.ok) throw new Error('find ' + f.status);
      var id = (await f.json()).UniqueId;
      say('<b>Opening your letter in Word...</b><br>It saves itself in CrossHope Letters as "' + name + '". Rename it when you\'re done (use initials, not the full name).');
      location.replace(SITE + '/_layouts/15/Doc.aspx?sourcedoc={' + id + '}&action=edit');
    } catch (e) {
      if (e.message === 'no-access') say('<b>You don\'t have access to the CrossHope Letters folder yet.</b><br>Ask Mendy to share it with you, then click New letter again.', true);
      else say('<b>The letter didn\'t open.</b> (' + e.message + ')<br>Try New letter again. If it keeps happening, tell Mendy.', true);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
  }

  // ---------- LightningStep ----------
  function lightningStep() {
  // Only on signed-in pages. The sign-in page is /auth/login (seen 6 Dec 2026: the bar showed there).
  if (/^\/(auth\/|login|password|session|logout)/i.test(location.pathname)) return;
  if (!document.querySelector('meta[name="csrf-token"]')) return;
  if (document.getElementById('chot-bar')) return;

  // Never print the buttons or the boxes.
  var st = document.createElement('style');
  st.textContent = '@media print{#chot-bar,#chot-np,#chot-dc,#chot-roi,#chot-ldf,#chot-ldf-pt,#chot-check,#chot-ins,#chot-ver,#chot-ecn,#chot-today,#chot-att,#chot-mc,#chot-eod,#chot-help,#chot-practice-banner{display:none!important}}';
  document.head.appendChild(st);

  // The button bar sits at the bottom LEFT (LS Forms uses the bottom right).
  // LightningStep has buttons of its own down there on some pages: HOME and RETURN at the bottom left of the
  // Staff Profile page, and the calendar drawer's SAVE and SAVE REVISION at the bottom right (seen live
  // 5 Dec 2026). A fixed bar can cover them, so the bar has a Hide button: it folds the bar down to a slim
  // arrow tab on the left edge, and the arrow brings the buttons back. The choice is kept for this browser
  // in localStorage['chot-bar-hidden'].
  var bar = document.createElement('div');
  bar.id = 'chot-bar';
  bar.style.cssText = 'position:fixed;left:18px;bottom:18px;z-index:2147483646;display:flex;flex-wrap:wrap;gap:8px;border-radius:24px;max-width:calc(100vw - 36px)';
  var mk = function (id, label, color, fn) { var b = document.createElement('button'); b.id = id; b.type = 'button'; b.textContent = label; b.style.cssText = 'background:' + color + ';color:#fff;border:0;border-radius:24px;padding:11px 18px;font:600 15px system-ui,"Segoe UI",sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.25)'; b.onclick = fn; return b; };
  var barHidden = false;
  try { barHidden = localStorage.getItem('chot-bar-hidden') === '1'; } catch (e) {}
  var tog = mk('chot-bar-toggle', '', '#64748b', function () {
    barHidden = !barHidden;
    try { if (barHidden) localStorage.setItem('chot-bar-hidden', '1'); else localStorage.removeItem('chot-bar-hidden'); } catch (e) {}
    drawBar();
  });
  function drawBar() {
    [].forEach.call(bar.children, function (b) { if (b !== tog) b.style.display = barHidden ? 'none' : ''; });
    tog.textContent = barHidden ? '\u203A' : 'Hide';
    tog.title = barHidden ? 'Show the Office Tools buttons' : 'Hide these buttons when they cover something. A small arrow stays here to bring them back.';
    tog.setAttribute('aria-label', barHidden ? 'Show the Office Tools buttons' : 'Hide the Office Tools buttons');
    tog.style.padding = barHidden ? '10px 6px' : '11px 14px';
    tog.style.borderRadius = barHidden ? '0 10px 10px 0' : '24px';
    tog.style.opacity = barHidden ? '0.8' : '1';
    bar.style.left = barHidden ? '0' : '18px';
  }
  bar.appendChild(tog);
  bar.appendChild(mk('chot-np-btn', 'New patient', '#0f766e', function () { NP.openWizard(); }));
  bar.appendChild(mk('chot-today-btn', 'Today\'s list', '#9333ea', function () { TODAY.open(); }));
  bar.appendChild(mk('chot-att-btn', 'Attendance', '#15803d', function () { ATT.open(); }));
  bar.appendChild(mk('chot-mc-btn', 'Morning check', '#b45309', function () { MC.open(); }));
  // 0.7.0: the daily report for Abigail, from LightningStep (Excel file in Tamara's template, then the email).
  bar.appendChild(mk('chot-eod-btn', 'End of day report', '#1d4ed8', function () { EOD.open(); }));
  // 0.5.0: Discharge is in the main row on every page. On a chart it starts with that chart's patient.
  bar.appendChild(mk('chot-dc-btn', 'Discharge a patient', '#b91c1c', function () { DCH.openPicker(); }));
  if (/\/(client\/index|inquiry\/show)\/\d+/.test(location.pathname)) {
    bar.appendChild(mk('chot-check-btn', 'Chart check', '#7c3aed', function () { CK.open(); }));
    bar.appendChild(mk('chot-ins-btn', 'Insurance', '#0e7490', function () { INS.open(); }));
    bar.appendChild(mk('chot-ver-btn', 'Verify insurance', '#0369a1', function () { VER.open(); }));
    bar.appendChild(mk('chot-ecn-btn', 'Emergency contact', '#c2410c', function () { ECN.open(); }));
  }
  bar.appendChild(mk('chot-roi-btn', 'ROI', '#4338ca', function () { openRoi(); }));
  // 0.10.0: Lucet's Authorized Delegate Form, signed on screen by the patient (typed or drawn), saved to Scanned Documents.
  bar.appendChild(mk('chot-ldf-btn', 'Lucet delegate form', '#be185d', function () { LDF.open(); }));
  bar.appendChild(mk('chot-letter-btn', 'New letter', '#1e3a8a', function () {
    // Opens a fresh copy of the CrossHope letterhead in Word for the web.
    window.open('https://restaurabh.sharepoint.com/sites/RestauraBH/Shared%20Documents/Forms/AllItems.aspx?chotletter=1' + (practiceOn() ? '&chotpractice=1' : '') + '&id=' + encodeURIComponent('/sites/RestauraBH/Shared Documents/Arkansas Clinic/CrossHope Letters'), '_blank');
  }));
  bar.appendChild(mk('chot-help-btn', 'Help', '#475569', function () { openHelp(); }));
  drawBar();
  document.body.appendChild(bar);

  practiceBanner();
  window.addEventListener('storage', function (e) { if (e.key === PRACTICE_KEY) practiceBanner(); });

  // Help: what each button does, with a slot for its training clip.
  function openHelp() {
    var old = document.getElementById('chot-help');
    if (old) { old.remove(); return; }
    var box = document.createElement('div');
    box.id = 'chot-help';
    box.style.cssText = 'position:fixed;left:18px;bottom:74px;z-index:2147483647;background:#fff;border:3px solid #475569;border-radius:12px;padding:16px;width:min(560px,94vw);max-height:78vh;overflow:auto;font:15px system-ui,"Segoe UI",sans-serif;color:#111;box-shadow:0 8px 30px rgba(0,0,0,.3)';
    var items = [
      ['New patient', 'newPatient', 'Pick PHP or IOP, or Outpatient. Paste the newest VOB message from the VOB chat in Teams. For PHP or IOP, drop the prescreen PDF too. Outpatient has no prescreen. Check one screen, then save. The address is required: claims can\'t go out without one. No home and moving into Unity Living? Click Unity Living. It makes the inquiry, the insurance, the admission and the allergies, and gives you a message to paste in the VOB chat.'],
      ['Chart check', 'chartCheck', 'Shows what a chart still needs, including the address on the chart and on the primary insurance (claims stop without them). It only reads the chart. It changes nothing.'],
      ['Attendance', 'attendance', 'Check in a PHP or IOP patient who came today: click Check in next to their name. It marks the day attended in LightningStep and puts them on the group list for Connie. Undo takes a check-in back until the day is billed or Connie marks them Present in group. If someone was marked Present in group but wasn\'t here, click Not here: it clears that day so a discharge can go through (not once Connie signs the note or the day is billed). Connie marks the group and writes the note.'],
      ['Morning check', 'morningCheck', 'Each morning, checks the last weekday\'s PHP and IOP list: who was here, who wasn\'t and why, whose notes aren\'t written or signed, and who was discharged. Pick the reason for an absence whose note isn\'t signed yet. Mark someone nobody marked as absent, with the reason. "Copy the list for Teams" gives Christy and Connie what is theirs.'],
      ['End of day report', 'eodReport', 'Makes the daily report for Abigail from LightningStep: census by payor, who was in group and other visits, admissions (with Assessed: Biopsych, Trish, Both or No), absences with their reasons, discharges, and program or payor changes. Click 1 to download the Excel file and 2 to open the email to Abigail (Malky, Esther Freund and Mendy copied). Attach the file, read it over, then send. It only reads LightningStep. It changes nothing.'],
      ['Today\'s list', 'today', 'Shows the admitted patients that still need something: an insurance that is not verified, no emergency contact, or a consent that is not signed. It only reads. It changes nothing.'],
      ['Insurance', 'insurance', 'For a patient whose insurance changed. Open the chart, click Insurance and paste the newest VOB message. It adds the new insurance as Primary, ends the old one or keeps it as secondary, and gives you a message to paste in the VOB chat.'],
      ['Verify insurance', 'verify', 'When the VOB is done, marks an insurance Verified with the date, the rep and the call reference. Open the chart first.'],
      ['Emergency contact', 'contact', 'Adds an emergency contact to the chart: the name, the relationship and the phone. Open the chart first.'],
      ['Discharge a patient', 'discharge', 'Discharges a patient who has left. Type the name and pick the patient (on a chart, that patient is picked for you). You pick why and when. First it stops if attendance or a note is dated after that day. It goes through every LightningStep step, then checks each one: the admission says Discharged with that date and type, LightningStep finished updating, the census dropped them, and nothing is left on the calendar.'],
      ['Lucet delegate form', 'lucetDelegate', 'For a Blue Cross patient who is here. Pick the patient (on a chart, that patient is picked). Check the details from LightningStep, then click Hand the screen to the patient. The patient picks what Lucet can share and types their name or draws a signature. Then click Save to the chart: Lucet\'s own form, filled in and signed, goes into Scanned Documents under Consent. Download a copy to send to Lucet or Absolute.'],
      ['ROI', 'roi', 'Starts a Release of Information for a patient. You fill in who it goes to and get it signed.'],
      ['New letter', 'newLetter', 'Opens a new letter on CrossHope letterhead in Word. If SharePoint shows "Something went wrong" the first time, close that tab and click New letter again.'],
      ['Practice mode', 'practice', 'Lets you try the buttons. They save nothing while it is on.']
    ];
    var head = document.createElement('div');
    head.style.cssText = 'display:flex;justify-content:space-between;align-items:center';
    head.innerHTML = '<b style="font-size:18px">Help</b><button id="chot-help-x" type="button" style="font-size:22px;border:0;background:none;cursor:pointer" title="Close">&times;</button>';
    box.appendChild(head);
    items.forEach(function (it) {
      var row = document.createElement('div');
      row.style.cssText = 'padding:8px 0;border-top:1px solid #e5e7eb';
      var b = document.createElement('b'); b.textContent = it[0]; row.appendChild(b);
      var p = document.createElement('div'); p.style.cssText = 'color:#333;margin:2px 0'; p.textContent = it[2]; row.appendChild(p);
      var clip = CLIPS[it[1]];
      if (clip) { var a = document.createElement('a'); a.href = clip; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Watch the training clip'; row.appendChild(a); }
      else if (CLIP_WHERE[it[1]]) { var s = document.createElement('div'); s.style.cssText = 'color:#555;font-size:13px'; s.textContent = 'Training: on your Desktop, open LightningStep Training > ' + CLIP_WHERE[it[1]] + '.'; row.appendChild(s); }
      else { var s2 = document.createElement('span'); s2.style.cssText = 'color:#777;font-size:13px'; s2.textContent = 'Training clip: coming soon'; row.appendChild(s2); }
      box.appendChild(row);
    });
    var on = practiceOn();
    var pm = document.createElement('div');
    pm.style.cssText = 'margin-top:10px;padding:10px;border-radius:8px;background:' + (on ? '#fffbeb;border:1px solid #d97706' : '#f1f5f9;border:1px solid #cbd5e1');
    var pt = document.createElement('div'); pt.textContent = on ? 'Practice mode is ON. The Office Tools buttons save nothing.' : 'Practice mode is off. The buttons save to LightningStep.'; pm.appendChild(pt);
    var pb = document.createElement('button'); pb.type = 'button'; pb.id = 'chot-help-practice';
    pb.textContent = on ? 'Turn practice mode off' : 'Turn practice mode on';
    pb.style.cssText = 'margin-top:6px;padding:7px 12px;border-radius:8px;border:0;background:#475569;color:#fff;font-weight:600;cursor:pointer';
    pb.onclick = function () {
      if (NP.busy() || DCH.busy() || INS.busy() || VER.busy() || LDF.busy() || ECN.busy() || ATT.busy() || MC.busy() || EOD.busy()) { alert('Still working. Please wait until it finishes.'); return; }
      if (!confirm(on ? 'Turn practice mode OFF? After this the buttons save to LightningStep for real.' : 'Turn practice mode ON? The Office Tools buttons will save nothing until you turn it off.')) return;
      try { if (on) localStorage.removeItem(PRACTICE_KEY); else localStorage.setItem(PRACTICE_KEY, '1'); } catch (e) { alert('Practice mode could not be changed on this computer. Tell Mendy.'); return; }
      location.reload();
    };
    pm.appendChild(pb);
    box.appendChild(pm);
    var keep = document.createElement('div'); keep.style.cssText = 'margin-top:8px;color:#333;font-size:13px'; keep.textContent = 'What you type in a box is kept in this tab until it is saved. If you close a box or the page changes, open the same box again and your typing comes back.'; box.appendChild(keep);
    var hideTip = document.createElement('div'); hideTip.style.cssText = 'margin-top:8px;color:#333;font-size:13px'; hideTip.textContent = 'Buttons in the way? Click Hide at the left end of the bar. The small arrow at the bottom left brings them back.'; box.appendChild(hideTip);
    var ver = document.createElement('div'); ver.style.cssText = 'margin-top:8px;color:#777;font-size:12px'; ver.textContent = 'CrossHope Office Tools ' + VERSION + '. Stuck? Ask Mendy.'; box.appendChild(ver);
    document.body.appendChild(box);
    document.getElementById('chot-help-x').onclick = function () { box.remove(); };
  }


  // ---------- Double-click guard (0.5.2, 15 Dec 2026) ----------
  // Found 15 Dec in Connie's LS Forms: a double-click on a choice opened the next box with the first click, and the
  // second click pressed whatever button had just appeared under the pointer. Any of these buttons that swaps in a new
  // screen in the same spot can do that, and so can one that closes a box over LightningStep's own page. So after a
  // click anywhere in our bar or boxes (buttons, and the plain patient rows in the pickers), the second click and the
  // dblclick of that double-click are ignored, wherever they land (the second mousedown still happens, so focus can
  // move). Single clicks, keyboard presses and LightningStep's own double-clicks are untouched.
  (function () {
    if (window.__chotDblGuard) return;
    window.__chotDblGuard = true;
    var OURS = '[id^="chot-"]';
    var WINDOW = 800; // ms: a double-click that started on one of our buttons
    var armed = 0;
    var ours = function (t) { return !!(t && t.closest && t.closest(OURS)); };
    document.addEventListener('click', function (e) {
      if (e.detail >= 2 && Date.now() - armed < WINDOW) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      armed = (e.detail === 1 && ours(e.target)) ? Date.now() : 0;
    }, true);
    document.addEventListener('dblclick', function (e) {
      if (Date.now() - armed < WINDOW) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
  })();
  // ---------- Drafts (0.5.0) ----------
  // Mendy, 9 Dec 2026: "the same autosave or something, so that way notes or things don't get lost ... in all the
  // appropriate spots in Tamara's buttons."
  // What she types or pastes in a box (New patient, Insurance, Verify insurance, Emergency contact, Discharge) is
  // kept for this browser tab in sessionStorage as she types. Closing the box, a page reload or a LightningStep link
  // doesn't lose it: the next time she opens the same box (for the same patient), it comes back with a note and a
  // "Clear it" button. Nothing here sends anything to LightningStep. Saving still happens only on her own click,
  // because these boxes make records (a patient, an insurance, a discharge) that must be checked first.
  // A draft is kept for 12 hours, only in this tab (closing the tab ends it), and is cleared when its save finishes.
  // While a box with kept typing is open, or a save is running, leaving the page asks first.
  var DRAFT = (function () {
    var PFX = 'chot-draft|', TTL = 12 * 3600 * 1000, open = {};
    function read(key) {
      try { var o = JSON.parse(sessionStorage.getItem(PFX + key) || 'null'); if (o && o.v && Date.now() - (o.at || 0) < TTL) return o; } catch (e) {}
      return null;
    }
    function write(key, o) { try { o.at = Date.now(); sessionStorage.setItem(PFX + key, JSON.stringify(o)); } catch (e) {} }
    function clear(key) { try { sessionStorage.removeItem(PFX + key); } catch (e) {} }
    // Fields are kept by id; radio buttons by their group name. Read-only fields, passwords and files are never kept.
    function slot(el) {
      if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return '';
      var t = String(el.type || '').toLowerCase();
      if (t === 'file' || t === 'password' || t === 'hidden' || t === 'button' || t === 'submit' || el.readOnly || el.disabled) return '';
      if (el.getAttribute('data-nodraft') !== null) return '';
      if (t === 'radio') return el.name ? 'name:' + el.name : '';
      return el.id || '';
    }
    function value(el) { var t = String(el.type || '').toLowerCase(); return t === 'checkbox' ? !!el.checked : el.value; }
    function fire(el) { try { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {} }
    // Starts keeping what she types in `root` (a box) under `key`. The key can change when the box shows another
    // patient: the listener always uses the box's current key.
    function attach(root, key) {
      root.__chotDraftKey = key; open[key] = root;
      if (root.__chotDraftOn) return;
      root.__chotDraftOn = true;
      var keep = function (e) {
        var k = root.__chotDraftKey, el = e.target, s = slot(el);
        // Her typing, a date or time picked, and a box the tool filled for her that tells the page it changed.
        // (0.5.0 test: Chrome sends some date and time changes as script events, so script events count too.)
        if (!k || !s || root.__chotDraftFilling) return; // putting kept typing back doesn't count as new typing
        var o = read(k) || { v: {}, x: {} };
        if (String(el.type).toLowerCase() === 'radio') { if (!el.checked) return; o.v[s] = el.value; }
        else o.v[s] = value(el);
        write(k, o);
      };
      root.addEventListener('input', keep, true);
      root.addEventListener('change', keep, true);
    }
    function detach(key) { delete open[key]; }
    // Keeps every field in `root` as it is now (after a "Fill in" button set them without the page hearing it).
    function snap(root) {
      var k = root && root.__chotDraftKey; if (!k) return;
      var o = read(k) || { v: {}, x: {} };
      [].forEach.call(root.querySelectorAll('input,textarea,select'), function (el) {
        var s = slot(el); if (!s) return;
        if (String(el.type).toLowerCase() === 'radio') { if (el.checked) o.v[s] = el.value; return; }
        o.v[s] = value(el);
      });
      write(k, o);
    }
    // Puts kept typing back into the fields of `root` that are there now. Returns how many fields came back.
    // `only` (optional) is a test of the slot name, so a screen can take back only its own fields.
    function restore(root, key, only) {
      var o = read(key); if (!o) return 0;
      var n = 0; root.__chotDraftFilling = true;
      try {
        Object.keys(o.v).forEach(function (s) {
          if (only && !only(s)) return;
          var v = o.v[s], els;
          if (s.indexOf('name:') === 0) els = [].slice.call(root.querySelectorAll('input[type="radio"]')).filter(function (r) { return r.name === s.slice(5); });
          else els = [document.getElementById(s)].filter(function (el) { return el && root.contains(el); });
          els.forEach(function (el) {
            if (slot(el) !== s) return;
            var t = String(el.type || '').toLowerCase();
            if (t === 'radio') { if (el.value === v && !el.checked) { el.checked = true; fire(el); n++; } }
            else if (t === 'checkbox') { if (el.checked !== !!v) { el.checked = !!v; fire(el); n++; } }
            else if (String(el.value) !== String(v == null ? '' : v)) {
              if (el.tagName === 'SELECT' && ![].some.call(el.options, function (op) { return op.value === String(v); })) return; // that choice isn't offered now
              el.value = v; fire(el); n++;
            }
          });
        });
      } finally { root.__chotDraftFilling = false; }
      return n;
    }
    // Extra things a box keeps that aren't a field (New patient: the program screen, the prescreen read from the PDF).
    function extra(key, add) {
      var o = read(key) || { v: {}, x: {} };
      if (add) { o.x = Object.assign(o.x || {}, add); write(key, o); }
      return o.x || {};
    }
    // Drops kept fields whose slot passes `test` (a screen's fields that no longer fit).
    function forget(key, test) { var o = read(key); if (!o) return; Object.keys(o.v).forEach(function (s) { if (test(s)) delete o.v[s]; }); write(key, o); }
    // Is anything she typed kept under this key? (A field with text, a ticked box, a picked radio, or a kept prescreen.)
    function has(key) {
      var o = read(key); if (!o) return false;
      return Object.keys(o.v).some(function (s) { var v = o.v[s]; return v === true || (typeof v === 'string' && v.trim() !== ''); }) || !!(o.x && o.x.pre);
    }
    function when(key) { var o = read(key); return o ? t12(new Date(o.at).toTimeString().slice(0, 5)) : ''; }
    // The note at the top of a box when typing came back. onClear runs after the kept typing is dropped.
    function note(root, key, onClear, text, canClear) {
      var old = root.querySelector('.chot-draft-note'); if (old) old.remove();
      var d = document.createElement('div');
      d.className = 'chot-draft-note';
      d.style.cssText = 'margin:8px 0;padding:8px 10px;border-radius:8px;background:#fef9c3;border:1px solid #ca8a04;color:#713f12;font-size:14px';
      d.textContent = (text || 'What you typed here before came back (kept in this tab at ' + when(key) + '). Check it before you save.') + ' ';
      var b = document.createElement('button'); b.type = 'button'; b.textContent = 'Clear it and start over';
      b.style.cssText = 'margin-left:4px;padding:3px 10px;border-radius:6px;border:1px solid #713f12;background:#fff;cursor:pointer';
      b.onclick = function () { if (canClear && !canClear()) { alert('Still working. Please wait until it finishes.'); return; } clear(key); d.remove(); if (onClear) onClear(); };
      d.appendChild(b);
      var head = root.firstElementChild;
      if (head && head.nextSibling) root.insertBefore(d, head.nextSibling); else root.appendChild(d);
      return d;
    }
    // Leaving the page asks first while a save is running or a box with kept typing is open.
    window.addEventListener('beforeunload', function (e) {
      var busy = false;
      try { busy = (typeof NP !== 'undefined' && NP.busy()) || (typeof DCH !== 'undefined' && DCH.busy()) || (typeof INS !== 'undefined' && INS.busy()) || (typeof VER !== 'undefined' && VER.busy()) || (typeof ECN !== 'undefined' && ECN.busy()) || (typeof ATT !== 'undefined' && ATT.busy()); } catch (x) {}
      var typing = Object.keys(open).some(function (k) { var r = open[k]; return r && document.body.contains(r) && r.__chotDraftKey === k && has(k); });
      if (busy || typing) { e.preventDefault(); e.returnValue = ''; }
    });
    return { attach: attach, detach: detach, snap: snap, restore: restore, extra: extra, forget: forget, has: has, clear: clear, read: read, note: note, when: when };
  })();

  // The Copy button under a "Message for the VOB chat" box (New patient and Insurance, 0.2.0): puts the box's
  // text on her clipboard. When the browser won't allow that, the text is selected so Ctrl+C copies it.
  function wireCopy(btn, ta) {
    if (!btn || !ta) return;
    btn.onclick = function () {
      var done = function () { btn.textContent = 'Copied'; setTimeout(function () { btn.textContent = 'Copy'; }, 4000); };
      var byHand = function () {
        var ok = false;
        try { ta.focus(); ta.select(); ok = document.execCommand('copy'); } catch (e) {}
        if (ok) done(); else btn.textContent = 'Press Ctrl+C to copy';
      };
      try { navigator.clipboard.writeText(ta.value).then(done, byHand); } catch (e) { byHand(); }
    };
  }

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

// ---------- Chart check (read only) ----------
// Three parts: (a) small readers, one per place the facts come from; (b) the
// parsers and the rules, evaluateChart(), near the top of this file, which need
// no page; (c) the panel. Every reader only READS: a GET of a page or a list, or
// one of the list POSTs in READ_ONLY_POST. When a read fails, or the answer does
// not look as expected, the reader returns { unknown: true } and the panel shows
// "Couldn't check". The pages and lists were seen on the live site on 5 Dec 2026
// (read only, on a test chart, signed in as Director of Operations), and again
// on a demo chart on 6 Dec 2026, which is where 0.1.2's three fixes come from.
// TODO(live): these reads were only tried under the Director of Operations sign-in. Run Chart check once under
// the office manager's OWN sign-in and compare each row with the chart: the chart page (payer table, emergency
// box), /payor/<id>, the diagnosis list, the consent list and the appointments list. A sign-in without one of
// those rights should give "Couldn't check"; make sure none of them answers with an empty list instead.
var CK = (function () {
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var strip = DCH.strip;
  var JSON_H = { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json' };
  // The time now at the clinic (Central), as "YYYY-MM-DDTHH:MM".
  var nowCentral = function () {
    var p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
    var g = function (t) { return (p.find(function (x) { return x.type === t; }) || {}).value; };
    return g('year') + '-' + g('month') + '-' + g('day') + 'T' + (g('hour') === '24' ? '00' : g('hour')) + ':' + g('minute');
  };

  // (a) readers. Each returns plain facts, or { unknown: true }.

  // readAdmission: the census list and the admissions list, the same two reads
  // the Discharge button makes. Also fills in the other id (chart or inquiry)
  // and the open admission's episode id, which the consent list needs.
  // A census row has no episode id (its current_episode is something else).
  async function readAdmission(ctx) {
    var cen = await DCH.post('/home/census', { draw: 1, start: 0, length: 2000, 'programfilter[]': 0 });
    if (!cen || !Array.isArray(cen.data)) return { unknown: true };
    var rows = cen.data.filter(function (r) { return (ctx.clientId ? String(r.client_id) === String(ctx.clientId) : String(r.inquiry_id) === String(ctx.inquiryId)) && String(r.isdc) !== '1'; });
    var row = rows.filter(function (r) { return /Cross Hope/i.test(strip(r.location)); })[0] || rows[0];
    if (!row) return { admitted: false };
    ctx.clientId = ctx.clientId || String(row.client_id || '');
    ctx.inquiryId = ctx.inquiryId || String(row.inquiry_id || '');
    // For the Insurance button only (0.2.0): the census row's own name ("last|first") and, when the row has
    // one, its date of birth. Kept on ctx, never put in a Chart check row.
    ctx.censusName = String(row.lnamefname || '');
    ctx.censusDob = strip(row.dob || row.dateofbirth || row.birthdate || '');
    // `payor` is the payer name on the census row. The rules use it only when the chart's own payer table
    // could not be read (see evaluateChart).
    var out = { admitted: true, program: strip(row.pgmname), since: strip(row.datepgmadmission), location: strip(row.location), payerName: strip(row.payor) };
    try {
      var adm = await DCH.post('/admission/getadmissionsdatatable', { inquiry_id: ctx.inquiryId, client_id: ctx.clientId, profile: 'client', draw: 1 });
      if (adm && Array.isArray(adm.data)) {
        var open = adm.data.filter(function (a) { return /admitted/i.test(strip(a.status)); })[0];
        var ep = open ? strip(open.episode_id) : '';
        out.openAdmission = !!open;
        out.episodeId = ctx.episodeId = /^\d+$/.test(ep) ? ep : '';
        // 0.3.0: every episode on the chart (newest first, at most 5). Consents follow the episode they were made in,
        // so a patient moved from PHP to IOP (a new episode) can have signed consents on the earlier one.
        ctx.episodeIds = uniq([ctx.episodeId].concat(adm.data.map(function (a) { return strip(a.episode_id); }))).filter(function (x) { return /^\d+$/.test(x); }).slice(0, 5);
      }
    } catch (e) {}
    return out;
  }

  // The chart page, read once per check and shared by readPayers and readContacts (kept on ctx, which lives
  // only as long as one check). LightningStep sends the whole chart for any section; this is the address that
  // was seen. Gives the page's HTML, or null when it could not be read.
  function chartPage(ctx) {
    if (!ctx.clientId) return Promise.resolve(null);
    if (!ctx.chartHtml) {
      ctx.chartHtml = chotFetch('/client/index/' + encodeURIComponent(ctx.clientId) + '?section=finance', { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } }).then(function (res) {
        if (!res.ok || String(res.url || '').indexOf('/client/index/' + ctx.clientId) < 0) return null;
        return res.text();
      }).catch(function () { return null; });
    }
    return ctx.chartHtml;
  }

  // readPayers: the payer table on the chart page, then the primary payer's own page for the "verified" box
  // and whether a member ID is filled in. Only ACTIVE payers go in the list. The member ID and the policy
  // number are never kept: parsePayerView() hands back yes or no.
  async function readPayers(ctx, adm) {
    var censusName = (adm && adm.payerName) || '';
    var html = await chartPage(ctx);
    var rows = html ? parsePayerRows(html) : null;
    // No chart yet, no payer table, or a row whose Active? answer can't be read: fall back to the count.
    if (!rows || rows.some(function (r) { return r.active === null; })) return readPayerCount(ctx, censusName);
    var active = rows.filter(function (r) { return r.active === true; });
    var prim = active.filter(function (r) { return r.primary; })[0], view = null;
    if (prim) {
      try {
        var res = await chotFetch('/payor/' + encodeURIComponent(prim.id), { credentials: 'same-origin' });
        if (res.ok && String(res.url || '').indexOf('/payor/' + prim.id) > -1) view = parsePayerView(await res.text());
      } catch (e) {}
      if (view && view.unknown) view = null; // not a payer's page (a sign-in page, say): go by the table alone
    }
    var list = active.map(function (r) {
      var v = r === prim ? view : null;
      return { name: r.name, primary: r.primary, verified: v && typeof v.verified === 'boolean' ? v.verified : r.listVerified, hasMemberId: v ? v.hasMemberId : null, subscriberAddress: v && typeof v.subscriberAddress === 'boolean' ? v.subscriberAddress : null };
    });
    return { count: rows.length, censusPayerName: censusName, list: list };
  }
  // readPayerRows (0.2.0, for the Insurance button): every row of the chart's payer table, active or not, as
  // parsePayerRows() gives them: { id, type, name, priority, primary, active, listVerified }. null when the
  // table could not be read. A fresh ctx reads the chart page afresh.
  async function readPayerRows(ctx) {
    var html = await chartPage(ctx);
    return html ? parsePayerRows(html) : null;
  }
  // The fallback: the Payers list on the inquiry page, the same read New patient uses to see that a payer
  // saved. It only gives how many payers there are (list: null), so Primary, Verified and the member ID show
  // "Couldn't check".
  async function readPayerCount(ctx, censusName) {
    if (!ctx.inquiryId) return { unknown: true };
    var res = await chotFetch('/inquiry/show/' + ctx.inquiryId + '?section=payors', { credentials: 'same-origin' });
    if (!res.ok || String(res.url || '').indexOf('/inquiry/show/' + ctx.inquiryId) < 0) return { unknown: true };
    var ph = await res.text();
    var ids = uniq((ph.match(/\/payor\/(\d+)\/edit/g) || []).map(function (x) { return x.match(/\d+/)[0]; }));
    return { count: ids.length, censusPayerName: censusName, list: null };
  }

  // readAddress (0.9.0): the address on the chart's ACTIVE demographics record. The chart page (chartPage) links
  // each demographics record as /demographic/<id>/edit; a chart keeps older, inactive ones, so each is opened (at
  // most 4) and the one whose Active box is ticked is used. Gives { filled, missing } or { unknown: true }.
  // A claim copies the client address from here, so a blank one fails "Client Address ... is missing!".
  async function readAddress(ctx) {
    if (!ctx.clientId) return undefined; // an inquiry with no chart yet: the line is left out, not "Couldn't check"
    var html = await chartPage(ctx);
    if (!html) return { unknown: true };
    // Newest first (the highest id), at most 8.
    var ids = uniq((html.match(/\/demographic\/(\d+)\/edit/g) || []).map(function (x) { return x.match(/\d+/)[0]; })).sort(function (a, b) { return b - a; }).slice(0, 8);
    var read = [];
    for (var i = 0; i < ids.length; i++) {
      try {
        var res = await chotFetch('/demographic/' + ids[i] + '/edit', { credentials: 'same-origin' });
        if (!res.ok || String(res.url || '').indexOf('/demographic/' + ids[i]) < 0) continue;
        var d = parseDemographicAddress(await res.text());
        if (d.unknown) continue;
        if (d.active) return { filled: d.filled, missing: d.missing };
        read.push(d);
      } catch (e) {}
    }
    // Only one record and its Active box couldn't be read as ticked: it's the chart's only address, so use it.
    if (ids.length === 1 && read.length === 1) return { filled: read[0].filled, missing: read[0].missing };
    return { unknown: true };
  }

  // readAllergies: the Allergies table in the chart's Medical section, read in a
  // hidden frame the same way New patient reads it before and after it adds one.
  // (The chart page read by chartPage() can't be used for this: in that HTML the
  // table always says "No allergies to display". The rows are filled in later by script.)
  async function readAllergies(ctx) {
    if (!ctx.clientId) return { unknown: true };
    var fr;
    try {
      fr = await NP.frame('/client/index/' + ctx.clientId + '?section=medicalassess');
      var w = fr.contentWindow; await NP.idle(w);
      for (var k = 0; k < 20 && !w.document.querySelector('#taballergies table tbody tr'); k++) await sleep(300);
      var trs = [].slice.call(w.document.querySelectorAll('#taballergies table tbody tr'));
      if (!trs.length) return { unknown: true };
      var rows = trs.filter(function (tr) { return !/No allergies to display/i.test(tr.textContent); }).map(function (tr) { return tr.textContent.replace(/\s+/g, ' ').trim(); });
      // Seen live (6 Dec 2026): a saved NKDA allergy shows in this table as a row that reads NKDA.
      return { count: rows.length, nkda: rows.some(function (t) { return /\bNKDA\b|no known/i.test(t); }) };
    } finally { try { if (fr) fr.remove(); } catch (e) {} }
  }

  // readContacts: the emergency contact box on the chart page (the same read as readPayers).
  async function readContacts(ctx) {
    var html = await chartPage(ctx);
    return html ? parseEmergency(html) : { unknown: true };
  }

  // readDiagnosis: the diagnosis list of the open admission's episode. The id in the address is the EPISODE
  // id (readAdmission finds it), and clientId rides along. With a client id in the address LightningStep sends
  // another patient's rows, so without both ids this says "unknown", and pickPrimaryDiagnosis() checks that
  // every row that comes back is this patient's. Only "is there an active primary one" is kept.
  async function readDiagnosis(ctx) {
    if (!ctx.clientId || !ctx.episodeId) return { unknown: true };
    var res = await chotFetch('/clientdx/profile/records/' + encodeURIComponent(ctx.episodeId) + '?clientId=' + encodeURIComponent(ctx.clientId), { credentials: 'same-origin', headers: JSON_H });
    return res.ok ? pickPrimaryDiagnosis(await res.json(), ctx.clientId) : { unknown: true };
  }

  // readConsents: the list of consents on the chart. LightningStep sends no rows at all when the episode id
  // is left out, so without the open admission's episode (readAdmission) this says "unknown", never "none".
  // The titles are only matched by the rules. They are never shown, logged or stored.
  // 0.3.0: read for every episode on the chart (ctx.episodeIds), not only the open one, and joined. Seen 6 Dec 2026:
  // one patient in IOP had all their consents on the earlier PHP episode. If any one read fails: unknown.
  async function readConsents(ctx) {
    if (!ctx.clientId || !ctx.inquiryId || !ctx.episodeId) return { unknown: true };
    return consentsFor(ctx.inquiryId, ctx.clientId, ctx.episodeIds && ctx.episodeIds.length ? ctx.episodeIds : [ctx.episodeId]);
  }
  async function consentsFor(inq, cid, eps) {
    var list = [];
    for (var n = 0; n < eps.length; n++) {
      var j = await DCH.post('/listconsent/getconsents', { inquiry_id: inq, clientId: cid, episode_id: eps[n], filterByEntity: 1 });
      var got = j && !j.practice ? parseConsents(j) : { unknown: true };
      if (got.unknown) return { unknown: true };
      list = list.concat(got.list);
    }
    return { list: list };
  }

  // readAppointments: this person's upcoming calendar entries, ten at a time. ("timeframe=past" also works;
  // "future" is refused.) A patient in a program has a group session on most days, so the first ten rows can
  // all be group sessions. It reads the next page only while no one-to-one appointment has been found and the
  // list says it has more rows, and never more than APPT_PAGES pages.
  // TODO(live): only page=1 of this list was seen live. Check on a patient with more than ten upcoming calendar
  // entries that page=2 answers with the NEXT ten rows (not the same ten, and not an error).
  var APPT_PAGES = 5;
  async function readAppointments(ctx) {
    if (!ctx.inquiryId) return { unknown: true };
    var rows = [], out = { unknown: true };
    for (var page = 1; page <= APPT_PAGES; page++) {
      var j = null;
      try {
        var res = await chotFetch('/api/v1/inquiries/' + encodeURIComponent(ctx.inquiryId) + '/appointments?timeframe=upcoming&page=' + page + '&per_page=10', { credentials: 'same-origin', headers: { 'Accept': 'application/json' } });
        if (res.ok) j = await res.json();
      } catch (e) {}
      if (!j || !Array.isArray(j.data)) break; // this page did not come: go by the pages that did
      rows = rows.concat(j.data);
      var total = j.meta ? Number(j.meta.total) || 0 : 0;
      out = pickNextAppointment({ data: rows, meta: { total: total } }, nowCentral());
      if (out.next || !j.data.length || rows.length >= total) break;
    }
    return out;
  }

  // readAdmission runs first, because the others need the ids it finds. The rest run side by side.
  async function gather() {
    var ctx = { clientId: (location.pathname.match(/\/client\/index\/(\d+)/) || [])[1] || '', inquiryId: (location.pathname.match(/\/inquiry\/show\/(\d+)/) || [])[1] || '' };
    var safe = function (fn) { return Promise.resolve().then(fn).catch(function () { return { unknown: true }; }); };
    var admission = await safe(function () { return readAdmission(ctx); });
    var rest = await Promise.all([readPayers, readContacts, readAllergies, readDiagnosis, readConsents, readAppointments, readAddress].map(function (fn) { return safe(function () { return fn(ctx, admission); }); }));
    var out = { ids: { clientId: ctx.clientId, inquiryId: ctx.inquiryId }, admission: admission, payers: rest[0], contacts: rest[1], allergies: rest[2], diagnosis: rest[3], consents: rest[4], appointments: rest[5] };
    if (rest[6] !== undefined) out.address = rest[6]; // left out (not checked) for an inquiry with no chart yet
    return out;
  }

  // (c) the panel
  var LOOK = { ok: { color: '#166534', bg: '#f0fdf4', word: 'Done' }, missing: { color: '#b91c1c', bg: '#fef2f2', word: 'Missing' }, warn: { color: '#b45309', bg: '#fffbeb', word: 'Look' } };
  function render(box, items) {
    var body = box.querySelector('#chot-check-body'); body.innerHTML = '';
    var n = { ok: 0, missing: 0, warn: 0 };
    items.forEach(function (it) { n[it.status] = (n[it.status] || 0) + 1; });
    var sum = document.createElement('div'); sum.style.cssText = 'margin:6px 0 10px;font-weight:600';
    sum.textContent = (n.missing ? n.missing + ' to fix' : 'Nothing to fix') + ', ' + n.warn + ' to look at, ' + n.ok + ' done.';
    body.appendChild(sum);
    ['missing', 'warn', 'ok'].forEach(function (status) {
      items.filter(function (it) { return it.status === status; }).forEach(function (it) {
        var k = LOOK[it.status] || LOOK.warn;
        var row = document.createElement('div');
        row.setAttribute('data-check', it.id); row.setAttribute('data-status', it.status);
        row.style.cssText = 'display:flex;gap:10px;align-items:flex-start;padding:8px 10px;margin:5px 0;border-radius:8px;border-left:6px solid ' + k.color + ';background:' + k.bg;
        var tag = document.createElement('span'); tag.textContent = k.word; tag.style.cssText = 'flex:0 0 62px;font-weight:700;color:' + k.color; row.appendChild(tag);
        var mid = document.createElement('div'); mid.style.cssText = 'flex:1';
        var lab = document.createElement('b'); lab.textContent = it.label; mid.appendChild(lab);
        var det = document.createElement('div'); det.style.cssText = 'color:#333;font-size:14px'; det.textContent = it.detail; mid.appendChild(det);
        row.appendChild(mid);
        if (it.fixUrl && it.status !== 'ok') {
          var a = document.createElement('a'); a.href = it.fixUrl; a.textContent = it.status === 'missing' ? 'Fix' : 'Open';
          a.style.cssText = 'flex:0 0 auto;align-self:center;padding:5px 12px;border-radius:8px;background:' + k.color + ';color:#fff;font-weight:700;text-decoration:none';
          row.appendChild(a);
        }
        body.appendChild(row);
      });
    });
  }
  async function open() {
    var old = document.getElementById('chot-check');
    if (old) { old.remove(); return; }
    var box = document.createElement('div');
    box.id = 'chot-check';
    box.style.cssText = 'position:fixed;top:40px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;border:3px solid #7c3aed;border-radius:12px;padding:16px;width:min(680px,96vw);max-height:88vh;overflow:auto;font:15px system-ui,"Segoe UI",sans-serif;color:#111;box-shadow:0 8px 30px rgba(0,0,0,.3)';
    box.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">Chart check</b><span><button type="button" id="chot-check-again" style="border:1px solid #ccc;background:#fff;border-radius:6px;padding:4px 10px;cursor:pointer;margin-right:6px">Check again</button><button type="button" id="chot-check-x" style="font-size:22px;border:0;background:none;cursor:pointer" title="Close">&times;</button></span></div>' +
      '<div id="chot-check-body" style="margin-top:8px"></div>' +
      '<div style="margin-top:10px;color:#555;font-size:13px">This only reads the chart. It changes nothing. Green is done, red is missing, amber is something to look at.</div>';
    document.body.appendChild(box);
    box.querySelector('#chot-check-x').onclick = function () { box.remove(); };
    var run = async function () {
      var body = box.querySelector('#chot-check-body');
      body.textContent = 'Reading the chart...';
      try { render(box, evaluateChart(await gather())); }
      catch (e) { body.textContent = 'The chart could not be read. Make sure you are signed in to LightningStep, then click Check again.'; }
    };
    box.querySelector('#chot-check-again').onclick = run;
    run();
  }

  return { open: open, gather: gather, consentsFor: consentsFor, readAdmission: readAdmission, readPayers: readPayers, readPayerRows: readPayerRows, readContacts: readContacts, readAllergies: readAllergies, readDiagnosis: readDiagnosis, readConsents: readConsents, readAppointments: readAppointments, readAddress: readAddress };
})();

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

// ---------- Today's list (0.3.0) ----------
// Read only. The patients admitted at CrossHope (location 21) on today's census, and what each one still needs:
// the Primary insurance verified, an emergency contact, and the Release of Information, financial agreement and
// Telehealth consents signed. Seen 6 Dec 2026: location 21's census holds about 560 people, 435 of them in
// "OBOT/OP - Gaba/Springs" (the nursing-home patients, not the front office's work). So the list covers PHP and IOP and
// Outpatient (OP) by default, OBOT only when she ticks it, and never the Gaba/Springs program. Per patient it reads the chart page (insurance table and emergency box), the admissions
// list (for the open episode) and the consent list, three reads, a few patients at a time. The rules are Chart
// check's own (evaluateChart), so both buttons always agree. Consent titles and contact names are never shown.
var TODAY = (function () {
  var $id = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var strip = DCH.strip;
  var COLOR = '#9333ea';
  var WANT = ['payer', 'emergency-contact', 'consent-roi', 'consent-financial', 'consent-telehealth'];
  var SHORT = { 'emergency-contact': 'No emergency contact', 'consent-roi': 'ROI not signed', 'consent-financial': 'Financial agreement not signed', 'consent-telehealth': 'Telehealth consent not signed' };
  var CHECK = { payer: 'Insurance: check it', 'emergency-contact': 'Emergency contact: check it', 'consent-roi': 'ROI: check it', 'consent-financial': 'Financial agreement: check it', 'consent-telehealth': 'Telehealth consent: check it' };
  var running = false;
  // [key, label, program name test, on at first]. Gaba, Springs and Nightingale programs are never in the list.
  var GROUPS = [['php', 'PHP and IOP', /^(PHP|IOP)\b/i, true], ['op', 'Outpatient (OP)', /^(OP|outpatient)(?![A-Za-z0-9])/i, true], ['obot', 'OBOT', /^OBOT/i, false]];
  var NEVER = /gaba|springs|nightingale/i;
  var GKEY = 'chot-today-groups';
  function groupsOn() {
    var saved = null; try { saved = JSON.parse(localStorage.getItem(GKEY) || 'null'); } catch (e) {}
    var on = {}; GROUPS.forEach(function (g) { on[g[0]] = saved && typeof saved[g[0]] === 'boolean' ? saved[g[0]] : g[3]; }); return on;
  }

  // One short tag for one Chart check row that is not done.
  function tag(it) {
    if (it.status === 'warn') return CHECK[it.id] || it.label;
    if (it.id === 'payer') return /not marked verified/i.test(it.detail) ? 'Insurance not verified' : /primary/i.test(it.detail) ? 'No Primary insurance' : 'No insurance';
    return SHORT[it.id] || it.label;
  }

  async function onePatient(r) {
    var cid = String(r.client_id || ''), inq = String(r.inquiry_id || '');
    var safe = function (p) { return Promise.resolve().then(p).catch(function () { return { unknown: true }; }); };
    var html = await safe(async function () {
      var res = await chotFetch('/client/index/' + encodeURIComponent(cid) + '?section=finance', { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
      return res.ok && String(res.url || '').indexOf('/client/index/' + cid) > -1 ? res.text() : null;
    });
    var payers = { unknown: true }, contacts = { unknown: true };
    if (typeof html === 'string') {
      var rows = parsePayerRows(html);
      if (rows && !rows.some(function (x) { return x.active === null; })) payers = { count: rows.length, censusPayerName: strip(r.payor), list: rows.filter(function (x) { return x.active === true; }).map(function (x) { return { name: x.name, primary: x.primary, verified: x.listVerified, hasMemberId: null }; }) };
      contacts = parseEmergency(html);
    }
    var consents = await safe(async function () {
      var adm = await DCH.post('/admission/getadmissionsdatatable', { inquiry_id: inq, client_id: cid, profile: 'client', draw: 1 });
      if (!adm || !Array.isArray(adm.data)) return { unknown: true };
      var open = adm.data.filter(function (a) { return /admitted/i.test(strip(a.status)); })[0];
      var ep = open ? strip(open.episode_id) : '';
      if (!/^\d+$/.test(ep)) return { unknown: true };
      var eps = uniq([ep].concat(adm.data.map(function (a) { return strip(a.episode_id); }))).filter(function (x) { return /^\d+$/.test(x); }).slice(0, 5);
      return CK.consentsFor(inq, cid, eps);
    });
    var items = evaluateChart({ ids: { clientId: cid, inquiryId: inq }, admission: { admitted: true, program: strip(r.pgmname), since: strip(r.datepgmadmission), payerName: strip(r.payor), openAdmission: true }, payers: payers, contacts: contacts, allergies: { unknown: true }, diagnosis: { unknown: true }, consents: consents, appointments: { unknown: true } });
    var need = items.filter(function (it) { return WANT.indexOf(it.id) > -1 && it.status !== 'ok'; });
    var nm = String(r.lnamefname || '').split('|');
    return { cid: cid, name: (tc(strip(nm[1] || '')) + ' ' + tc(strip(nm[0] || ''))).trim() || '(no name)', program: isOutpatient(strip(r.pgmname)) ? 'OP' : strip(r.pgmname), since: strip(r.datepgmadmission), need: need };
  }

  async function open() {
    var old = $id('chot-today');
    if (old) { if (!running) old.remove(); return; }
    var b = document.createElement('div'); b.id = 'chot-today';
    b.style.cssText = 'position:fixed;top:40px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;border:3px solid ' + COLOR + ';border-radius:12px;padding:16px;width:min(860px,96vw);max-height:88vh;overflow:auto;font:15px system-ui,"Segoe UI",sans-serif;color:#111;box-shadow:0 8px 30px rgba(0,0,0,.3)';
    b.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">Today\'s list</b><span><button type="button" id="chot-today-again" style="border:1px solid #ccc;background:#fff;border-radius:6px;padding:4px 10px;cursor:pointer;margin-right:6px">Check again</button><button type="button" id="chot-today-x" style="font-size:22px;border:0;background:none;cursor:pointer" title="Close">&times;</button></span></div>' +
      '<div id="chot-today-groups" style="margin-top:6px;font-size:14px">Show: ' + GROUPS.map(function (g) { return '<label style="margin-right:12px;white-space:nowrap"><input type="checkbox" data-g="' + g[0] + '"' + (groupsOn()[g[0]] ? ' checked' : '') + '> ' + g[1] + '</label>'; }).join('') + '</div>' +
      '<div id="chot-today-body" style="margin-top:8px"></div>' +
      '<div style="margin-top:10px;color:#555;font-size:13px">This only reads. It changes nothing. Open a chart, then use Verify insurance, Emergency contact or ROI to fix it. Consents are signed on the chart.</div>';
    document.body.appendChild(b);
    $id('chot-today-x').onclick = function () { if (running) return; b.remove(); };
    $id('chot-today-again').onclick = function () { if (!running) go(); };
    [].forEach.call(b.querySelectorAll('#chot-today-groups input'), function (cb) { cb.onchange = function () {
      var on = groupsOn(); on[cb.getAttribute('data-g')] = cb.checked;
      try { localStorage.setItem(GKEY, JSON.stringify(on)); } catch (e) {}
      if (!running) go();
    }; });
    go();
  }

  async function go() {
    var body = $id('chot-today-body'); if (!body) return;
    running = true;
    body.textContent = 'Reading the census...';
    try {
      var cen = await DCH.post('/home/census', { draw: 1, start: 0, length: 2000, 'programfilter[]': 0 });
      if (!cen || !Array.isArray(cen.data)) throw new Error('census');
      var on = groupsOn();
      var inGroup = function (pg) { if (NEVER.test(pg)) return false; return GROUPS.some(function (g) { return on[g[0]] && g[2].test(pg); }); };
      var seen = {}, rows = cen.data.filter(function (r) {
        var k = String(r.client_id || '');
        if (!k || seen[k] || String(r.isdc) === '1' || !/Cross Hope/i.test(strip(r.location)) || !inGroup(strip(r.pgmname))) return false;
        seen[k] = 1; return true;
      });
      if (!rows.length) { body.textContent = 'No one in the programs you ticked is admitted at CrossHope on today\'s census.'; running = false; return; }
      var out = new Array(rows.length), next = 0, doneN = 0;
      var worker = async function () {
        while (next < rows.length) {
          var n = next++;
          try { out[n] = await onePatient(rows[n]); } catch (e) { out[n] = { cid: String(rows[n].client_id), name: '(could not read)', program: '', need: [{ id: 'x', status: 'warn', label: 'Could not read this chart' }] }; }
          doneN++; if ($id('chot-today-body')) body.textContent = 'Checking ' + rows.length + ' patients: ' + doneN + ' done...';
        }
      };
      await Promise.all([worker(), worker(), worker(), worker(), worker()]);
      if (!$id('chot-today-body')) { running = false; return; }
      render(body, out);
    } catch (e) {
      body.textContent = 'The census could not be read. Make sure you are signed in to LightningStep, then click Check again.';
    }
    running = false;
  }

  // Three columns: insurance, emergency contact, consents (the three consents in one cell). Insurance comes first in
  // the sort: an insurance that is not verified holds up billing.
  function render(body, list) {
    var part = function (p, ids) { return p.need.filter(function (x) { return ids.indexOf(x.id) > -1; }); };
    var CONS = ['consent-roi', 'consent-financial', 'consent-telehealth'];
    var need = list.filter(function (p) { return p.need.length; });
    var weight = function (p) { return (part(p, ['payer']).length ? 100 : 0) + (part(p, ['emergency-contact']).length ? 10 : 0) + part(p, CONS).length; };
    need.sort(function (a, b) { return weight(b) - weight(a) || a.name.localeCompare(b.name); });
    var count = function (ids) { return list.filter(function (p) { return part(p, ids).length; }).length; };
    var chip = function (text, red) { return '<span style="display:inline-block;margin:2px 4px 2px 0;padding:2px 8px;border-radius:10px;font-size:13px;font-weight:600;background:' + (red ? '#fef2f2' : '#fffbeb') + ';color:' + (red ? '#b91c1c' : '#b45309') + ';border:1px solid ' + (red ? '#fca5a5' : '#fcd34d') + '">' + esc(text) + '</span>'; };
    var okMark = '<span style="color:#166534;font-weight:600">OK</span>';
    var cell = function (its) { return its.length ? its.map(function (it) { return chip(tag(it), it.status === 'missing'); }).join('') : okMark; };
    var consCell = function (its) {
      if (!its.length) return okMark;
      var miss = its.filter(function (x) { return x.status === 'missing'; }).map(function (x) { return { 'consent-roi': 'ROI', 'consent-financial': 'Financial', 'consent-telehealth': 'Telehealth' }[x.id]; });
      var look = its.filter(function (x) { return x.status !== 'missing'; });
      return (miss.length ? chip(miss.join(', ') + ' not signed', true) : '') + look.map(function (it) { return chip(tag(it), false); }).join('');
    };
    var td = 'padding:6px 10px 6px 0;border-top:1px solid #e5e7eb;vertical-align:top';
    body.innerHTML = '<div style="font-weight:600;margin:4px 0 4px">' + list.length + ' patients admitted in the programs you ticked. ' + (need.length ? need.length + ' need something.' : 'Nothing to fix.') + '</div>' +
      '<div style="font-size:14px;color:#333;margin:0 0 10px">Insurance to fix: ' + count(['payer']) + '. No emergency contact: ' + count(['emergency-contact']) + '. Consents not signed: ' + count(CONS) + '.</div>' +
      (need.length ? '<table style="width:100%;border-collapse:collapse;font-size:14px"><tr>' + ['Patient', 'Program', 'Insurance', 'Emergency contact', 'Consents'].map(function (h) { return '<th style="text-align:left;padding:4px 10px 4px 0;color:#555;font-weight:600">' + h + '</th>'; }).join('') + '</tr>' +
        need.map(function (p) { return '<tr><td style="' + td + ';white-space:nowrap"><a href="/client/index/' + esc(p.cid) + '" style="color:' + COLOR + ';font-weight:600">' + esc(p.name) + '</a></td><td style="' + td + '">' + esc(p.program) + '</td><td style="' + td + '">' + cell(part(p, ['payer', 'x'])) + '</td><td style="' + td + '">' + cell(part(p, ['emergency-contact'])) + '</td><td style="' + td + '">' + consCell(part(p, CONS)) + '</td></tr>'; }).join('') + '</table>' : '') +
      '<div style="margin-top:8px;color:#555;font-size:13px">Red: missing. Amber: the tool could not tell, so open the chart and look. Consents are read from the chart\'s Consents list, every episode.</div>';
  }

  return { open: open };
})();

// ---------- Attendance (0.4.0): front-desk check-in ----------
// For the office manager. Marks a PHP or IOP patient's day attended, the way LightningStep's Attendance page does
// (Attendance menu > date > "+" on Enrolled Clients). What that does, verified on 7 Dec 2026 (Playwright, Demo patient):
//   - the census day is marked attended, and one attendance row is made under the name of whoever checked them in;
//     that row is what the biller sees in the Charges Queue;
//   - no clinical note. When Connie later marks the person Present in her group, LightningStep reuses this same row
//     (no second charge). If Connie marks them Absent, LightningStep takes the row and the census mark away.
// Check in also puts the person on that day's group list (enrollment) when they're missing from it, so Connie sees
// them in her session. It never marks Present in the group and never writes a note: those are Connie's.
// Undo takes the census mark and the attendance row away (DELETE /attendance/unmarkattended/<census id>, the route the
// Attendance page's hidden "-" button uses). Undo is refused once the day is billed ("Charged") or once Connie has
// marked the person Present in group.
// Not here (0.8.0): for a day someone was marked Present by mistake (checked in AND marked Present in Connie's group,
// so Undo is refused). It does what Mendy did by hand for a patient on 28 Dec 2026, in the connector's proven order:
//   1. marks that day's group note Entered in Error (POST /eielog/markeie, the note screen's Mark as Error), then reads
//      the note back. LightningStep then sets the session mark back to none;
//   2. takes the day off the census and retires the attendance row (DELETE /attendance/unmarkattended/<census id>).
// Retiring the note alone never takes the attendance away (verified 7 Dec 2026), which is why both steps run.
// Only when the day isn't billed and the note isn't signed. Anything else goes to Connie or Mendy.
var ATT = (function () {
  var $id = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var tok = function () { return document.querySelector('meta[name="csrf-token"]').content; };
  var COLOR = '#15803d';
  var LOC = 21;
  var state = { running: false, gen: 0, date: '', rows: { PHP: [], IOP: [] }, sessions: { PHP: [], IOP: [] }, msg: '' };

  // Today's date in Pine Bluff (Central time), "YYYY-MM-DD".
  function todayCT() {
    var p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    var g = function (t) { return (p.find(function (x) { return x.type === t; }) || {}).value; };
    return g('year') + '-' + g('month') + '-' + g('day');
  }
  // A POST through practice mode. LightningStep answers JSON or a page; both are fine.
  async function send(method, url, body, step) {
    var t = tok();
    var r = await chotFetch(url, { method: method, credentials: 'same-origin', headers: { 'X-CSRF-TOKEN': t, 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json' }, body: body ? new URLSearchParams(Object.assign({ _token: t }, body)) : undefined }, step);
    if (r && r.practice) return { practice: true };
    var txt = ''; try { txt = await r.text(); } catch (e) {}
    var j = null; try { j = JSON.parse(txt); } catch (e) {}
    return { ok: r.ok, status: r.status, json: j };
  }
  async function readJson(url, body) {
    var r = await send('POST', url, body, 'read');
    if (!r.ok || !r.json) throw new Error('LightningStep didn\'t answer ' + url + ' (' + (r.status || 'no answer') + ').');
    return r.json;
  }
  // 0.8.0: a group note's page, read only (the same reader as Morning check): signed? already in error? which day and client?
  async function readNote(id) {
    var r = await chotFetch('/groupnote/' + id + '/edit', { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    var h = await r.text();
    if (/name=["']password["']/i.test(h) && /\/(auth\/)?login/i.test(String(r.url || '') + h.slice(0, 4000))) throw new Error('LightningStep signed you out. Sign in, then click Check again.');
    if (!r.ok) throw new Error('LightningStep answered ' + r.status + ' on the group note.');
    var d = new DOMParser().parseFromString(h, 'text/html'), f = d.getElementById('frmgroup');
    if (!f) throw new Error('LightningStep didn\'t show the group note.');
    var g = function (n) { var el = f.querySelector('[name="' + n + '"]'); return el ? el.value || '' : ''; };
    return { signed: !d.getElementById('dss'), eie: !d.getElementById('iseie'), gsid: Number(g('groupsession_id')) || 0, clientId: Number(g('client_id')) || 0, inquiryId: Number(g('inquiry_id')) || 0 };
  }

  async function load(date) {
    var body = { location_id: LOC, datechosen: date, service_id: 0, draw: 1, start: 0, length: 2000 };
    var res = await Promise.all([
      readJson('/attendance/enrolleddatatable', body),
      readJson('/attendance/attendeddatatable', body),
      readJson('/groupsession/listsupervisor', { datestart: date, dateend: date, provider_id: 0, location_id: LOC, subprogram_id: 0 })
    ]);
    var enrolled = parseEnrolledRows(res[0].data), attended = parseAttendedRows(res[1].data);
    var sessions = pickSessions(res[2], LOC);
    var rosters = {};
    for (var p in sessions) {
      if (!sessions[p].length) { rosters[p] = []; continue; }
      var h = await (await chotFetch('/groupsession/' + sessions[p][0].id + '/edit', { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } })).text();
      rosters[p] = parseSessionRoster(h);
    }
    // Today only: client ids for people not on the group list yet, so Check in can add them to it.
    var censusIds = {};
    if (date === todayCT()) {
      try {
        var c = await readJson('/home/census', { draw: 1, start: 0, length: 2000, 'programfilter[]': 0 });
        (c.data || []).forEach(function (r) { if (/cross\s*hope/i.test(String(r.location || ''))) censusIds[attNameKey(r.lnamefname)] = { clientId: Number(r.client_id), inquiryId: Number(r.inquiry_id) }; });
      } catch (e) {}
    }
    var out = { PHP: joinAttendance(enrolled, attended, rosters.PHP, 'PHP'), IOP: joinAttendance(enrolled, attended, rosters.IOP, 'IOP') };
    ['PHP', 'IOP'].forEach(function (p) { out[p].forEach(function (r) { if (!r.clientId && censusIds[r.key]) { r.clientId = censusIds[r.key].clientId; r.inquiryId = censusIds[r.key].inquiryId; } }); });
    return { rows: out, sessions: sessions };
  }
  // Reads the chosen day again. An answer for a day that is no longer chosen (she changed the date while it loaded)
  // is thrown away, so a slow earlier read can't overwrite a newer one (seen in the 7 Dec test).
  async function reload() {
    var gen = ++state.gen, date = state.date;
    var r = await load(date);
    if (gen !== state.gen || date !== state.date) return false;
    state.rows = r.rows; state.sessions = r.sessions; return true;
  }

  function sessionLine(p) {
    var s = state.sessions[p] || [];
    if (!s.length) return '<div style="color:#b45309;font-size:14px">No ' + p + ' group is set up for this day yet. Connie makes it (Clinical &gt; Group Notes &gt; ' + p + '). Check in still works.</div>';
    var x = s[0];
    return '<div style="color:#444;font-size:14px">' + p + ' group ' + esc(t12(x.start)) + ' to ' + esc(t12(x.stop)) + ', ' + esc(x.provider || 'no provider') + (s.length > 1 ? ' <b style="color:#b91c1c">(' + s.length + ' groups that day: tell Mendy)</b>' : '') + '</div>';
  }
  function rowHtml(r, p) {
    var group = r.mark ? '<span style="color:' + (r.mark === 1 ? '#15803d' : '#b45309') + '">' + esc(ATT_MARK[r.mark]) + '</span>' : '<span style="color:#777">not yet</span>';
    var status, action = '';
    if (r.notOnCensus) { status = '<span style="color:#b91c1c">Not on the census that day</span>'; }
    else if (r.attended) {
      status = '<b style="color:#15803d">Checked in</b>' + (r.charged ? ' <span style="background:#fee2e2;color:#991b1b;border-radius:4px;padding:1px 6px;font-size:12px">Billed</span>' : '');
      if (!r.charged && r.mark !== 1) action = '<button type="button" data-undo="' + r.censusId + '" data-p="' + p + '" style="padding:5px 12px;border-radius:6px;border:1px solid #b91c1c;background:#fff;color:#b91c1c;cursor:pointer">Undo</button>';
      // 0.8.0: marked Present in group by mistake (Undo is refused then). Not here clears the note and the day.
      else if (!r.charged && r.mark === 1 && r.noteId) action = '<button type="button" data-nothere="' + r.censusId + '" data-p="' + p + '" style="padding:5px 12px;border-radius:6px;border:1px solid #b91c1c;background:#fff;color:#b91c1c;cursor:pointer">' + (state.date === todayCT() ? 'Not here today' : 'Not here') + '</button>';
    } else if (r.mark === 2 || r.mark === 3) {
      status = '<span style="color:#b45309">Marked absent in group</span>';
    } else {
      status = '<span style="color:#555">Not checked in</span>';
      if (state.date === todayCT()) action = '<button type="button" data-in="' + r.censusId + '" data-p="' + p + '" style="padding:6px 14px;border-radius:6px;border:0;background:' + COLOR + ';color:#fff;font-weight:600;cursor:pointer">Check in</button>';
    }
    return '<tr style="border-top:1px solid #e5e7eb"><td style="padding:6px 4px">' + esc(r.short) + '</td><td style="padding:6px 4px">' + status + '</td><td style="padding:6px 4px">' + group + '</td><td style="padding:6px 4px;text-align:right">' + action + '</td></tr>';
  }
  function draw() {
    var b = $id('chot-att'); if (!b) return;
    var body = $id('chot-att-body');
    var html = '<div id="chot-att-day" data-day="' + esc(state.date) + '" style="margin-top:6px;color:#111">Showing <b>' + esc(usDate(state.date)) + '</b></div>';
    // 0.4.2: the message sticks to the top of the box while the list scrolls, so a result is never out of view.
    html += state.msg ? '<div id="chot-att-msg" style="position:sticky;top:-16px;z-index:2;margin:6px 0;padding:8px 10px;border-radius:8px;background:#f1f5f9;border:2px solid ' + COLOR + '">' + state.msg + '</div>' : '';
    ['PHP', 'IOP'].forEach(function (p) {
      var rows = state.rows[p] || [];
      var done = rows.filter(function (r) { return r.attended; }).length, all = rows.filter(function (r) { return !r.notOnCensus; }).length;
      html += '<div style="margin-top:12px"><b style="font-size:16px">' + p + '</b> <span style="color:#555">' + done + ' of ' + all + ' checked in</span>' + sessionLine(p) +
        (rows.length ? '<table style="width:100%;border-collapse:collapse;margin-top:4px;font-size:15px"><tr style="color:#555;font-size:13px;text-align:left"><th style="padding:4px">Patient</th><th style="padding:4px">Today</th><th style="padding:4px">Group (Connie)</th><th></th></tr>' + rows.map(function (r) { return rowHtml(r, p); }).join('') + '</table>' : '<div style="color:#777">Nobody on the ' + p + ' census that day.</div>') + '</div>';
    });
    body.innerHTML = html;
    var mg = $id('chot-att-msg'); if (mg && mg.scrollIntoView) mg.scrollIntoView({ block: 'nearest' });
    [].forEach.call(body.querySelectorAll('button[data-in]'), function (x) { x.onclick = function () { act('in', x.getAttribute('data-p'), Number(x.getAttribute('data-in'))); }; });
    [].forEach.call(body.querySelectorAll('button[data-undo]'), function (x) { x.onclick = function () { act('undo', x.getAttribute('data-p'), Number(x.getAttribute('data-undo'))); }; });
    [].forEach.call(body.querySelectorAll('button[data-nothere]'), function (x) { x.onclick = function () { act('nothere', x.getAttribute('data-p'), Number(x.getAttribute('data-nothere'))); }; });
  }
  async function refresh(msg) {
    var body = $id('chot-att-body'); if (!body) return;
    if (msg !== undefined) state.msg = msg;
    body.innerHTML = '<div style="color:#555;margin-top:10px">Reading LightningStep...</div>';
    try { if (await reload()) draw(); }
    catch (e) { body.innerHTML = '<div style="color:#b91c1c;margin-top:10px">' + esc(e.message) + ' Make sure you are signed in, then click Check again.</div>'; }
  }
  function find(p, censusId) { return (state.rows[p] || []).filter(function (r) { return r.censusId === censusId; })[0]; }

  async function act(kind, p, censusId) {
    if (state.running) return;
    var r = find(p, censusId); if (!r) return;
    state.running = true;
    try {
      // 0.4.2: the list on screen can be minutes old (Connie may have marked the group, Malky may have billed the day,
      // someone else may have checked them in). Read LightningStep again and decide from what it says now.
      state.msg = 'Checking LightningStep...'; draw();
      if (!(await reload())) { state.msg = 'The day changed while checking. Nothing was saved.'; draw(); return; }
      var was = r; r = find(p, censusId);
      if (!r) { state.msg = '<span style="color:#b45309">' + esc(was.short) + ' isn\'t on the list anymore. Nothing was saved. Click Check again.</span>'; draw(); return; }
      if (kind === 'in') {
        if (r.attended) { state.msg = esc(r.short) + ' was already checked in (someone else did it a moment ago). Nothing was changed.'; draw(); return; }
        if (r.notOnCensus) { state.msg = '<span style="color:#b91c1c">' + esc(r.short) + ' isn\'t on the census that day. Nothing was saved. Tell Mendy.</span>'; draw(); return; }
        // 0.4.0: check-in is for today only, and never on top of an absence Connie marked: that would make an absent day
        // billable. Earlier days can be looked at and undone.
        if (state.date !== todayCT()) { state.msg = 'Check in is for today only. For an earlier day, ask Connie or Mendy.'; draw(); return; }
        if (r.mark === 2 || r.mark === 3) { state.msg = 'Connie marked ' + esc(r.short) + ' absent in group that day. Ask Connie before checking them in.'; draw(); return; }
        var a = await send('POST', '/attendance/markattended', { census_id: r.censusId, service_id: r.serviceId || ATT_PROGRAMS[p].service }, 'Check in ' + p);
        if (a.practice) { await refresh('Practice mode: ' + esc(r.short) + ' was not checked in.'); return; }
        if (!a.ok) { await refresh('<span style="color:#b91c1c">LightningStep didn\'t take the check-in for ' + esc(r.short) + ' (' + a.status + '). Nothing else was changed.</span>'); return; }
        var extra = '';
        var s = (state.sessions[p] || [])[0];
        if (s && !r.enrolled) {
          if (r.clientId) {
            var e = await send('POST', '/groupsession/enrollclient', { groupsession_id: s.id, client_id: r.clientId, groupdef_id: ATT_PROGRAMS[p].groupdef, groupname: s.groupName }, 'Add to the ' + p + ' group list');
            extra = e.ok ? ' Added to the ' + p + ' group list for Connie.' : ' <span style="color:#b45309">Couldn\'t add them to the ' + p + ' group list (' + e.status + '). Tell Connie.</span>';
          } else extra = ' <span style="color:#b45309">They\'re not on the ' + p + ' group list for that day. Tell Connie.</span>';
        }
        await reload();
        var now = find(p, censusId);
        state.msg = now && now.attended ? '<b style="color:#15803d">' + esc(r.short) + ' is checked in.</b>' + extra : '<span style="color:#b91c1c">' + esc(r.short) + ' doesn\'t show as checked in yet. Click Check again in a moment, then tell Mendy if it still doesn\'t.</span>';
        draw();
      } else if (kind === 'nothere') {
        await notHere(p, censusId, r);
      } else {
        if (!r.attended) { state.msg = esc(r.short) + ' isn\'t checked in anymore (someone else changed it a moment ago). Nothing was changed.'; draw(); return; }
        if (r.charged) { state.msg = esc(r.short) + '\'s day is already billed. Tell Malky and Mendy instead of undoing it.'; draw(); return; }
        if (r.mark === 1) { state.msg = 'Connie marked ' + esc(r.short) + ' Present in group. Ask Connie: she changes it in her group.'; draw(); return; }
        if (!confirm('Undo the check-in for ' + r.short + ' on ' + usDate(state.date) + '? The day comes off the census.')) return;
        var u = await send('DELETE', '/attendance/unmarkattended/' + r.censusId, null, 'Undo check-in');
        if (u.practice) { await refresh('Practice mode: the check-in was not undone.'); return; }
        await reload();
        var after = find(p, censusId);
        state.msg = after && !after.attended ? 'The check-in for ' + esc(r.short) + ' was undone.' : '<span style="color:#b91c1c">The check-in for ' + esc(r.short) + ' still shows. Tell Mendy.</span>';
        draw();
      }
    } catch (e) {
      if (e && e.practice) state.msg = 'Practice mode: nothing was saved.';
      else state.msg = '<span style="color:#b91c1c">' + esc(e.message || e) + '</span>';
      draw();
    } finally { state.running = false; }
  }

  // 0.8.0: Not here. r is the row as LightningStep shows it right now (act() read it again just before).
  async function notHere(p, censusId, r) {
    var day = usDate(state.date);
    if (!r.attended) { state.msg = esc(r.short) + ' isn\'t marked here on ' + esc(day) + ' anymore (someone changed it a moment ago). Nothing was changed.'; draw(); return; }
    if (r.charged) { state.msg = esc(r.short) + '\'s day on ' + esc(day) + ' is already billed. Nothing was changed. Tell Malky and Mendy.'; draw(); return; }
    if (r.mark !== 1) { state.msg = esc(r.short) + ' isn\'t marked Present in group anymore. Nothing was changed. Click Check again.'; draw(); return; }
    if (r.dupName) { state.msg = '<span style="color:#b91c1c">Two people share the name ' + esc(r.short) + ' on that day\'s list. Nothing was changed. Tell Mendy.</span>'; draw(); return; }
    if (!r.noteId || !r.clientId) { state.msg = '<span style="color:#b91c1c">The group note for ' + esc(r.short) + ' couldn\'t be found. Nothing was changed. Tell Mendy.</span>'; draw(); return; }
    var s = (state.sessions[p] || [])[0];
    if ((state.sessions[p] || []).length !== 1) { state.msg = '<span style="color:#b91c1c">There\'s more than one ' + p + ' group on ' + esc(day) + '. Nothing was changed. Tell Mendy.</span>'; draw(); return; }
    var n = await readNote(r.noteId);
    // The note must be this person's, in this day's group, live and not signed. A signed note is Connie's to unlock.
    if (n.eie) { state.msg = 'The group note for ' + esc(r.short) + ' is already marked Entered in Error. Nothing was changed. Click Check again, then tell Mendy if the day still shows.'; draw(); return; }
    if (n.signed) { state.msg = '<span style="color:#b45309">Connie already signed ' + esc(r.short) + '\'s group note for ' + esc(day) + '. Nothing was changed. Ask Connie: she unlocks the note and marks them Absent.</span>'; draw(); return; }
    // The client and inquiry come from the note page itself: on an earlier day the list has no inquiry ids (seen live
    // 28 Dec 2026, Demo P. on 12/27), and the note page always has both.
    if (n.clientId !== r.clientId || !n.inquiryId || n.gsid !== s.id) { state.msg = '<span style="color:#b91c1c">The group note doesn\'t match ' + esc(r.short) + ' on ' + esc(day) + '. Nothing was changed. Tell Mendy.</span>'; draw(); return; }
    if (!confirm(r.short + ' was NOT here on ' + day + '?\n\nThis marks their ' + p + ' group note for that day Entered in Error and takes the day off the census and the attendance. Use it only when they weren\'t here.')) { state.msg = 'Nothing was changed.'; draw(); return; }
    var reason = 'Not here ' + day + '. Marked Present by mistake. Cleared with ' + TOOL + '.';
    var e = await send('POST', '/eielog/markeie', { inquiry_id: n.inquiryId, client_id: n.clientId, modelname: 'groupnote', docname: 'Group Note', eiereason: reason, doc_id: r.noteId, tablename: 'groupnotes' }, 'Not here: note Entered in Error');
    if (e.practice) { await refresh('Practice mode: nothing was changed.'); return; }
    var n2 = null; try { n2 = await readNote(r.noteId); } catch (x) {}
    if (!n2) { await refresh('<span style="color:#b91c1c">Couldn\'t confirm the group note for ' + esc(r.short) + ' was marked Entered in Error. The day was left alone. Click Check again, then tell Mendy.</span>'); return; }
    if (!n2.eie) { await refresh('<span style="color:#b91c1c">LightningStep didn\'t mark the group note for ' + esc(r.short) + ' Entered in Error' + (e.status && !e.ok ? ' (' + e.status + ')' : '') + ' (it may already be on a charge). Nothing else was changed. Ask Connie or Mendy.</span>'); return; }
    var u = await send('DELETE', '/attendance/unmarkattended/' + r.censusId, null, 'Not here: take the day off');
    try { await reload(); }
    catch (x) { state.msg = '<span style="color:#b45309">The group note for ' + esc(r.short) + ' is Entered in Error and the day was sent to come off, but the list couldn\'t be read again. Click Check again to see the day. Tell Mendy if it still shows.</span>'; draw(); return; }
    var after = find(p, censusId);
    if (after && !after.attended) state.msg = '<b style="color:#15803d">Done. ' + esc(r.short) + ' isn\'t marked here on ' + esc(day) + ' anymore.</b> The group note is Entered in Error and the day is off the census. A discharge can go through now.';
    else state.msg = '<span style="color:#b91c1c">The group note for ' + esc(r.short) + ' is Entered in Error, but the day still shows as here' + (u && u.status ? ' (' + u.status + ')' : '') + '. Tell Mendy.</span>';
    draw();
  }

  function open() {
    var old = $id('chot-att');
    if (old) { if (!state.running) old.remove(); return; }
    state.date = todayCT(); state.msg = '';
    var b = document.createElement('div'); b.id = 'chot-att';
    b.style.cssText = 'position:fixed;top:40px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;border:3px solid ' + COLOR + ';border-radius:12px;padding:16px;width:min(760px,96vw);max-height:88vh;overflow:auto;font:15px system-ui,"Segoe UI",sans-serif;color:#111;box-shadow:0 8px 30px rgba(0,0,0,.3)';
    b.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">Attendance (check in)</b><span><button type="button" id="chot-att-again" style="border:1px solid #ccc;background:#fff;border-radius:6px;padding:4px 10px;cursor:pointer;margin-right:6px">Check again</button><button type="button" id="chot-att-x" style="font-size:22px;border:0;background:none;cursor:pointer" title="Close">&times;</button></span></div>' +
      '<div style="margin-top:6px">Day: <input type="date" id="chot-att-date" max="' + state.date + '" value="' + state.date + '" style="font-size:15px;padding:3px 6px"></div>' +
      '<div id="chot-att-body"></div>' +
      '<div style="margin-top:12px;color:#555;font-size:13px">Check in is for today. Earlier days show what was marked, and a check-in can be undone. Not here is for someone marked Present in group who wasn\'t here: it clears that day (only before Connie signs the note and before it\'s billed). Check in marks the patient\'s PHP or IOP day attended in LightningStep (the census and the attendance the biller sees) and puts them on the group list if they\'re missing. It doesn\'t mark the group or write a note: Connie marks Present in her group and writes the note.</div>';
    document.body.appendChild(b);
    $id('chot-att-x').onclick = function () { if (state.running) { alert('Still working. Please wait until it finishes.'); return; } b.remove(); };
    $id('chot-att-again').onclick = function () { if (!state.running) refresh(''); };
    $id('chot-att-date').onchange = function () {
      var v = this.value;
      if (state.running) { this.value = state.date; return; } // 0.8.0 (review): never switch days in the middle of a save
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v > todayCT()) { this.value = state.date; return; }
      state.date = v; refresh('');
    };
    refresh('');
  }

  return { open: open, busy: function () { return !!state.running; } };
})();
// ---------- Morning check (0.6.0): yesterday's PHP and IOP attendance, checked each morning ----------
// For Tamara (Abigail's ask, through Mendy, 17 Dec 2026). Opens on the last weekday before today. For each person on
// that day's PHP or IOP census it reads, from LightningStep only: the group mark (Present, Absent excused, Absent
// unexcused or none), their group note (written? signed? the absence reason on it), a discharge dated that day or
// later, and whether they were away the program days before. Rules: mcStatus in shared/morning-check-rules.js.
// What she can do here, and only this:
//   - pick the reason for someone absent whose note isn't signed yet: the note becomes "Client was absent from group
//     today (excused). Reason: Hospital." with Participation N/A, the way the C.A.'s panel writes it;
//   - mark someone nobody marked as Absent excused or Absent unexcused, with the reason. That makes their absence note
//     under her login (LightningStep keeps her name on its signature line; Mendy accepted that on 17 Dec).
// It never marks anyone Present (that's the clinical team's, with the note), never signs, and never touches a signed
// note. Everything goes through practice mode.
var MC = (function () {
  var $id = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var tok = function () { return document.querySelector('meta[name="csrf-token"]').content; };
  var COLOR = '#b45309', LOC = 21;
  var state = { running: false, gen: 0, day: '', rows: { PHP: [], IOP: [] }, sessions: { PHP: [], IOP: [] }, notes: {}, dcs: {}, away: {}, msg: '', other: {} };

  function todayCT() {
    var p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    var g = function (t) { return (p.find(function (x) { return x.type === t; }) || {}).value; };
    return g('year') + '-' + g('month') + '-' + g('day');
  }
  async function send(method, url, body, step) {
    var t = tok();
    var r = await chotFetch(url, { method: method, credentials: 'same-origin', headers: { 'X-CSRF-TOKEN': t, 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json' }, body: body ? new URLSearchParams(Object.assign({ _token: t }, body)) : undefined }, step);
    if (r && r.practice) return { practice: true };
    var txt = ''; try { txt = await r.text(); } catch (e) {}
    var j = null; try { j = JSON.parse(txt); } catch (e) {}
    return { ok: r.ok, status: r.status, json: j, text: txt };
  }
  async function readJson(url, body) {
    var r = await send('POST', url, body, 'read');
    if (!r.ok || !r.json) throw new Error('LightningStep didn\'t answer ' + url + ' (' + (r.status || 'no answer') + ').');
    return r.json;
  }
  async function getHtml(url) {
    var r = await chotFetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    var h = await r.text();
    if (/name=["']password["']/i.test(h) && /\/(auth\/)?login/i.test(String(r.url || '') + h.slice(0, 4000))) throw new Error('LightningStep signed you out. Sign in, then click Check again.');
    if (!r.ok) throw new Error('LightningStep answered ' + r.status + ' on ' + url.split('?')[0] + '.');
    return h;
  }
  // A group note's page, read only: is it signed, in error, written, and what it says.
  async function readNote(id) {
    var h = await getHtml('/groupnote/' + id + '/edit');
    var d = new DOMParser().parseFromString(h, 'text/html'), f = d.getElementById('frmgroup');
    if (!f) throw new Error('LightningStep didn\'t show note ' + id + '.');
    var g = function (n) { var el = f.querySelector('[name="' + n + '"]'); return el ? el.value || '' : ''; };
    return { id: id, form: f, text: g('data'), part: g('participation'), gsid: g('groupsession_id'), signed: !d.getElementById('dss'), eie: !d.getElementById('iseie'), empty: !attStrip(g('data')), objectives: d.querySelectorAll('.btnremoveobj').length };
  }
  async function pool(items, n, f) { var i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async function () { while (i < items.length) { var k = i++; await f(items[k]); } })); }

  async function load(day) {
    var body = { location_id: LOC, datechosen: day, service_id: 0, draw: 1, start: 0, length: 2000 };
    var prev1 = mcPrevWeekday(day), prev2 = mcPrevWeekday(prev1);
    var res = await Promise.all([
      readJson('/attendance/enrolleddatatable', body),
      readJson('/attendance/attendeddatatable', body),
      readJson('/groupsession/listsupervisor', { datestart: day, dateend: day, provider_id: 0, location_id: LOC, subprogram_id: 0 }),
      readJson('/dbadmission/findDischarges', { draw: 1, start: 0, length: -1, datefrom: day, dateto: todayCT(), locationId: String(LOC) }),
      readJson('/home/census', { draw: 1, start: 0, length: 2000, 'programfilter[]': 0 })
    ].concat([prev1, prev2].map(function (d) { var b = Object.assign({}, body, { datechosen: d }); return Promise.all([readJson('/attendance/enrolleddatatable', b), readJson('/attendance/attendeddatatable', b)]); })));
    var enrolled = parseEnrolledRows(res[0].data), attended = parseAttendedRows(res[1].data);
    var sessions = pickSessions(res[2], LOC), rosters = {};
    for (var p in sessions) rosters[p] = sessions[p].length === 1 ? parseSessionRoster(await getHtml('/groupsession/' + sessions[p][0].id + '/edit')) : [];
    var rows = { PHP: joinAttendance(enrolled, attended, rosters.PHP, 'PHP'), IOP: joinAttendance(enrolled, attended, rosters.IOP, 'IOP') };
    // Client ids for people not on the group list (from the census as it is now), so they can be added and marked.
    // 0.6.2 (review): a name two people share on the census is never matched (the wrong person could be marked).
    var ids = {}; (res[4].data || []).forEach(function (r) { if (/cross\s*hope/i.test(String(r.location || ''))) { var k = attNameKey(r.lnamefname), v = { clientId: Number(r.client_id), inquiryId: Number(r.inquiry_id) }; ids[k] = ids[k] && ids[k].clientId !== v.clientId ? { dup: true } : v; } });
    ['PHP', 'IOP'].forEach(function (pg) { rows[pg].forEach(function (r) { var x = ids[r.key]; if (x && x.dup) { r.dupName = true; return; } if (!r.clientId && x) { r.clientId = x.clientId; r.inquiryId = x.inquiryId; } if (!r.inquiryId && x) r.inquiryId = x.inquiryId; }); });
    // Discharges dated that day or later, by name.
    var dcs = {}; (res[3].data || []).forEach(function (r) { var k = attNameKey(attStrip(r.clientlink)); var d = isoDate(attStrip(r.datedischarge)); if (k && d && (!dcs[k] || d < dcs[k].date)) dcs[k] = { date: d, type: attStrip(r.dctype).replace(/^discharge\s+/i, '') }; });
    // The two program days before: on the census and not marked attended.
    var before = [res[5], res[6]].map(function (pair) {
      var on = {}, at = {};
      parseEnrolledRows(pair[0].data).forEach(function (r) { on[attNameKey(r.name)] = true; });
      parseAttendedRows(pair[1].data).forEach(function (r) { on[attNameKey(r.name)] = true; at[attNameKey(r.name)] = true; });
      return { onCensus: on, attended: at };
    });
    var away = {}; ['PHP', 'IOP'].forEach(function (pg) { rows[pg].forEach(function (r) { away[r.key] = mcAwayBefore(r.key, before); }); });
    // Each group note, read only (4 at a time).
    var notes = {}, list = rows.PHP.concat(rows.IOP).filter(function (r) { return r.noteId; });
    await pool(list, 4, async function (r) { try { notes[r.noteId] = await readNote(r.noteId); } catch (e) { notes[r.noteId] = { error: e.message || String(e) }; } });
    return { rows: rows, sessions: sessions, notes: notes, dcs: dcs, away: away };
  }
  async function reload() {
    var gen = ++state.gen, day = state.day;
    var r = await load(day);
    if (gen !== state.gen || day !== state.day) return false;
    Object.assign(state, r); return true;
  }
  function statusOf(r) {
    var n = r.noteId ? state.notes[r.noteId] : null; // 0.6.2: a note that couldn't be read says so (n.error)
    return mcStatus(r, n, state.dcs[r.key] || null, state.away[r.key] || 0, state.day);
  }
  function find(p, key) { return (state.rows[p] || []).filter(function (r) { return r.key === key; })[0]; }

  function reasonPick(p, r, mark, cur) {
    var list = MC_REASONS[mark] || [], other = !!cur && list.indexOf(cur) < 0, typing = other || !!state.other[p + r.key];
    return '<select data-reason="' + esc(r.key) + '" data-p="' + p + '" style="font-size:14px;max-width:240px"><option value="">' + (cur ? 'Not known' : 'Pick the reason') + '</option>' +
      list.map(function (o) { return '<option' + (o === cur ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') + '<option value="*"' + (typing ? ' selected' : '') + '>Other (type it)</option></select>' +
      (typing ? '<input data-other="' + esc(r.key) + '" data-p="' + p + '" maxlength="100" value="' + esc(other ? cur : '') + '" placeholder="Type the reason, then press Enter" style="font-size:14px;margin-top:4px;padding:3px 6px;border:1px solid #bbb;border-radius:6px;width:190px">' : '');
  }
  // For someone nobody marked: both lists, so the reason can be picked before choosing excused or unexcused.
  function reasonPickBoth(p, r, cur) {
    var all = MC_REASONS[2].concat(MC_REASONS[3]), other = !!cur && all.indexOf(cur) < 0, typing = other || !!state.other[p + r.key];
    var opts = function (L) { return L.map(function (o) { return '<option' + (o === cur ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join(''); };
    return '<select data-reason="' + esc(r.key) + '" data-p="' + p + '" style="font-size:14px;max-width:240px"><option value="">Reason (if known)</option><optgroup label="Excused">' + opts(MC_REASONS[2]) + '</optgroup><optgroup label="Not excused">' + opts(MC_REASONS[3]) + '</optgroup><option value="*"' + (typing ? ' selected' : '') + '>Other (type it)</option></select>' +
      (typing ? '<input data-other="' + esc(r.key) + '" data-p="' + p + '" maxlength="100" value="' + esc(other ? cur : '') + '" placeholder="Type the reason" style="font-size:14px;padding:3px 6px;border:1px solid #bbb;border-radius:6px;width:190px">' : '');
  }
  function rowHtml(p, r) {
    var s = statusOf(r);
    var col = s.level === 'ok' ? '#15803d' : s.level === 'you' ? COLOR : '#1d4ed8';
    var tag = s.level === 'ok' ? 'Done' : s.level === 'you' ? 'You' : s.who;
    var grp = r.mark ? ATT_MARK[r.mark] : 'Not marked';
    var act = '';
    if (s.canReason) act = reasonPick(p, r, r.mark, s.reason);
    else if (s.canMark) act = '<div style="display:flex;flex-direction:column;gap:4px;align-items:flex-end">' + reasonPickBoth(p, r, (state.pending || {})[p + r.key] || '') +
      '<span><button type="button" data-mark="2" data-key="' + esc(r.key) + '" data-p="' + p + '" style="padding:4px 9px;border-radius:6px;border:2px solid #b45309;background:#fff;color:#b45309;font-weight:600;cursor:pointer">Absent excused</button> ' +
      '<button type="button" data-mark="3" data-key="' + esc(r.key) + '" data-p="' + p + '" style="padding:4px 9px;border-radius:6px;border:2px solid #b91c1c;background:#fff;color:#b91c1c;font-weight:600;cursor:pointer">Absent unexcused</button></span></div>';
    var link = r.noteId ? ' <a href="/groupnote/' + r.noteId + '/edit" target="_blank" rel="noopener" style="color:#1a73e8;font-size:13px">Open note</a>' : '';
    var dcBtn = / If they left, use Discharge a patient\./.test(s.text) ? ' <button type="button" data-dc="1" style="padding:2px 8px;border-radius:6px;border:1px solid #b91c1c;background:#fff;color:#b91c1c;font-size:13px;cursor:pointer">Discharge a patient</button>' : '';
    return '<tr style="border-top:1px solid #e5e7eb;vertical-align:top"><td style="padding:6px 4px"><b>' + esc(r.short) + '</b><div style="font-size:13px;color:#555">' + esc(grp) + link + '</div></td>' +
      '<td style="padding:6px 4px"><span style="display:inline-block;font-size:12px;font-weight:700;color:#fff;background:' + col + ';border-radius:10px;padding:1px 8px;margin-right:6px">' + esc(tag) + '</span>' + esc(s.text) + dcBtn + '</td>' +
      '<td style="padding:6px 4px;text-align:right;white-space:nowrap">' + act + '</td></tr>';
  }
  function counts() {
    var c = { you: 0, Christy: 0, Connie: 0, Mendy: 0, ok: 0, total: 0 };
    ['PHP', 'IOP'].forEach(function (p) { (state.rows[p] || []).forEach(function (r) { var s = statusOf(r); c.total++; if (s.level === 'ok') c.ok++; else if (s.level === 'you') c.you++; else c[s.who] = (c[s.who] || 0) + 1; }); });
    return c;
  }
  function draw() {
    var body = $id('chot-mc-body'); if (!body) return;
    var c = counts();
    var head = !c.total ? '<div style="margin-top:8px;padding:10px;border-radius:8px;background:#f1f5f9">Nobody was on the PHP or IOP census that day (a weekend or a day the clinic was closed?).</div>'
      : c.ok === c.total ? '<div style="margin-top:8px;padding:10px;border-radius:8px;background:#f0fdf4;border:2px solid #15803d;color:#14532d"><b>All done for ' + esc(usDate(state.day)) + '.</b> Everyone is marked, every absence has a reason and every note is signed.</div>'
      : '<div style="margin-top:8px;padding:10px;border-radius:8px;background:#fffbeb;border:2px solid ' + COLOR + '"><b>' + (c.total - c.ok) + ' of ' + c.total + ' still need something.</b> ' +
        [c.you ? 'You: ' + c.you : '', c.Christy ? 'Christy: ' + c.Christy : '', c.Connie ? 'Connie: ' + c.Connie : '', c.Mendy ? 'Mendy: ' + c.Mendy : ''].filter(Boolean).join(' · ') +
        (c.Christy || c.Connie ? ' <button type="button" id="chot-mc-copy" style="margin-left:6px;padding:3px 10px;border-radius:6px;border:1px solid #1d4ed8;background:#fff;color:#1d4ed8;cursor:pointer">Copy the list for Teams</button>' : '') + '</div>';
    // 0.6.1 (live test 17 Dec 2026): a weekend lists everyone on the census as not marked. Say so instead of leaving 30 items.
    var wd = new Date(state.day + 'T12:00:00').getDay(), wkend = wd === 0 || wd === 6;
    var html = '<div id="chot-mc-day" data-day="' + esc(state.day) + '" style="margin-top:6px">Checking <b>' + esc(usDate(state.day)) + '</b></div>' +
      (wkend || mcHoliday(state.day) ? '<div id="chot-mc-weekend" style="margin-top:8px;padding:8px 10px;border-radius:8px;background:#eff6ff;border:1px solid #93c5fd;color:#1e3a8a">' + (wkend ? 'That day is a ' + (wd === 0 ? 'Sunday' : 'Saturday') + '. The clinic doesn\'t run groups on weekends' : 'That day is ' + esc(mcHoliday(state.day)) + '. The clinic is closed') + ', so nobody needs to be marked. Pick another day.</div>' : '') + head;
    html += state.msg ? '<div id="chot-mc-msg" style="position:sticky;top:-16px;z-index:2;margin:8px 0;padding:8px 10px;border-radius:8px;background:#f1f5f9;border:2px solid ' + COLOR + '">' + state.msg + '</div>' : '';
    ['PHP', 'IOP'].forEach(function (p) {
      var rows = state.rows[p] || [], s = state.sessions[p] || [];
      var here = rows.filter(function (r) { return r.mark === 1; }).length, away = rows.filter(function (r) { return r.mark === 2 || r.mark === 3; }).length;
      html += '<div style="margin-top:14px"><b style="font-size:16px">' + p + '</b> <span style="color:#555">' + rows.length + ' on the list · ' + here + ' here · ' + away + ' absent · ' + (rows.length - here - away) + ' not marked</span>' +
        (!s.length ? '<div style="color:#b45309;font-size:14px">No ' + p + ' group was set up that day.</div>' : s.length > 1 ? '<div style="color:#b91c1c;font-size:14px"><b>' + s.length + ' ' + p + ' groups that day. Nothing can be marked here. Tell Mendy.</b></div>' : '') +
        (rows.length ? '<table style="width:100%;border-collapse:collapse;margin-top:4px;font-size:15px">' + rows.map(function (r) { return rowHtml(p, r); }).join('') + '</table>' : '<div style="color:#777">Nobody on the ' + p + ' census that day.</div>') + '</div>';
    });
    body.innerHTML = html;
    var mg = $id('chot-mc-msg'); if (mg && mg.scrollIntoView) mg.scrollIntoView({ block: 'nearest' });
    [].forEach.call(body.querySelectorAll('select[data-reason]'), function (x) { x.onchange = function () {
      var p = x.getAttribute('data-p'), key = x.getAttribute('data-reason'), r = find(p, key); if (!r) return;
      if (x.value === '*') { state.other[p + key] = true; draw(); var i = body.querySelector('input[data-other="' + key + '"][data-p="' + p + '"]'); if (i) i.focus(); return; }
      state.other[p + key] = false;
      if (r.mark === 2 || r.mark === 3) saveReason(p, key, x.value); else keepPending(p, key, x.value);
    }; });
    [].forEach.call(body.querySelectorAll('input[data-other]'), function (x) {
      var go = function () { var p = x.getAttribute('data-p'), key = x.getAttribute('data-other'), r = find(p, key); if (!r || !mcCleanReason(x.value)) return; if (r.mark === 2 || r.mark === 3) saveReason(p, key, x.value); else keepPending(p, key, x.value); };
      x.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); go(); } };
      x.onchange = go;
    });
    [].forEach.call(body.querySelectorAll('button[data-mark]'), function (x) { x.onclick = function () { markAbsent(x.getAttribute('data-p'), x.getAttribute('data-key'), Number(x.getAttribute('data-mark'))); }; });
    [].forEach.call(body.querySelectorAll('button[data-dc]'), function (x) { x.onclick = function () { if (typeof DCH !== 'undefined') DCH.openPicker(); }; });
    var cp = $id('chot-mc-copy'); if (cp) cp.onclick = copyList;
  }
  // For someone not marked yet, the reason picked waits here until she clicks Absent excused or unexcused.
  function keepPending(p, key, v) { state.pending = state.pending || {}; state.pending[p + key] = mcCleanReason(v); }
  function copyList() {
    var lines = ['Attendance check for ' + usDate(state.day) + ':'];
    ['PHP', 'IOP'].forEach(function (p) { (state.rows[p] || []).forEach(function (r) { var s = statusOf(r); if (s.level === 'others') lines.push(s.who + ': ' + r.short + ' (' + p + ') ' + s.text); }); });
    var t = lines.join('\n');
    var done = function () { state.msg = 'Copied. Paste it in Teams for Christy and Connie.'; draw(); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, function () { prompt('Copy this:', t); });
    else prompt('Copy this:', t);
  }
  async function refresh(msg) {
    var body = $id('chot-mc-body'); if (!body) return;
    if (msg !== undefined) state.msg = msg;
    body.innerHTML = '<div style="color:#555;margin-top:10px">Reading LightningStep (the day\'s list, the group, each note)...</div>';
    try { if (await reload()) draw(); }
    catch (e) { body.innerHTML = '<div style="color:#b91c1c;margin-top:10px">' + esc(e.message) + ' Make sure you are signed in, then click Check again.</div>'; }
  }

  // Writes the absence line with the reason into an absence note that isn't signed. The note is read again first.
  async function writeAbsence(noteId, mark, reason, sid, step) {
    var info = await readNote(noteId);
    if (info.signed) return 'The note was signed meanwhile. Nothing was changed.';
    if (info.eie) return 'The note was entered in error. Nothing was changed.';
    if (sid && info.gsid && Number(info.gsid) !== Number(sid)) return 'The note belongs to another group. Nothing was changed. Tell Mendy.';
    var ab = mcAbsence(info.text);
    if (!info.empty && !ab) return 'The note has its own wording, so it wasn\'t changed. Open it and add the reason by hand.';
    if (ab && ab.mark !== mark) return 'The note says ' + (ab.mark === 2 ? 'excused' : 'unexcused') + ' but the group says ' + (mark === 2 ? 'excused' : 'unexcused') + '. Nothing was changed. Christy\'s step 2 fixes the note.'; // 0.6.2
    var want = mcAbsenceText(mark, reason);
    if (ab && attStrip(info.text) === attStrip(want) && info.part === 'N/A') return '';
    var fd = new FormData(info.form);
    fd.delete('dss'); fd.delete('action');
    fd.set('data', want); fd.set('participation', 'N/A');
    fd.set('origin', location.origin + '/groupnote/' + noteId + '/edit');
    var res = await chotFetch(info.form.getAttribute('action'), { method: 'POST', credentials: 'same-origin', body: fd }, step);
    if (res && res.practice) return 'practice';
    if (!res.ok) return 'LightningStep answered ' + res.status + '. Nothing else was changed.';
    var back = await readNote(noteId);
    if (attStrip(back.text) !== attStrip(want) || back.part !== 'N/A') return 'The note doesn\'t read back right. Open it and check.';
    if (back.signed) return 'The note shows as signed. Tell Mendy.';
    return '';
  }
  async function saveReason(p, key, reason) {
    if (state.running) { state.msg = 'Still saving. Wait a moment, then pick again.'; draw(); return; } // 0.6.2: said, not silent
    state.running = true;
    try {
      var r0 = find(p, key); if (!r0) return;
      // 0.6.2 (review): what her list showed. The note and the group are read again, and nothing is written when either
      // changed since (Christy may have changed the mark or the reason after the list loaded).
      var seen = r0.noteId && state.notes[r0.noteId] ? attStrip(state.notes[r0.noteId].text) : null;
      state.msg = 'Checking LightningStep...'; draw();
      if (!(await reload())) { state.msg = 'The day changed while checking. Nothing was saved.'; draw(); return; }
      var r = find(p, key), now = r && r.noteId ? state.notes[r.noteId] : null;
      if (!r || r.mark !== r0.mark || r.noteId !== r0.noteId || !now || now.error || seen === null || attStrip(now.text) !== seen) {
        state.msg = '<span style="color:#b45309">' + esc(r0.short) + ' was changed by someone else after this list loaded. Nothing was saved. The list now shows what LightningStep has: pick again if the reason still needs changing.</span>'; draw(); return;
      }
      var sx = statusOf(r); if (!sx.canReason) { state.msg = '<span style="color:#b45309">' + esc(r.short) + ': ' + esc(sx.text) + ' Nothing was saved.</span>'; draw(); return; }
      state.msg = 'Saving the reason for ' + esc(r.short) + '...'; draw();
      var s = (state.sessions[p] || []); if (s.length !== 1) { state.msg = '<span style="color:#b91c1c">There isn\'t exactly one ' + p + ' group that day. Nothing was saved. Tell Mendy.</span>'; draw(); return; }
      var e = await writeAbsence(r.noteId, r.mark, reason, s[0].id, 'Save the absence reason on the note');
      if (e === 'practice') { await refresh('Practice mode: the reason was not saved.'); return; }
      await reload();
      state.msg = e ? '<span style="color:#b91c1c">' + esc(r.short) + ': ' + esc(e) + '</span>' : '<b style="color:#15803d">' + esc(r.short) + ': ' + (mcCleanReason(reason) ? 'reason saved on the note.' : 'the reason was taken off the note.') + '</b>';
      draw();
    } catch (e2) { state.msg = '<span style="color:#b91c1c">' + esc(e2.message || e2) + '</span>'; draw(); }
    finally { state.running = false; }
  }
  // Marks someone nobody marked as absent in that day's group, then writes the absence line with the reason.
  async function markAbsent(p, key, t) {
    if (state.running) { state.msg = 'Still saving. Wait a moment.'; draw(); return; }
    var r0 = find(p, key); if (!r0) return;
    if (state.day >= todayCT()) { alert('Today\'s group is Christy\'s to mark while it runs. Check today\'s list tomorrow morning.'); return; } // 0.6.2 (review)
    if (r0.dupName) { alert('Two people on the census have the name ' + r0.short + ', so this can\'t tell which one. Ask Christy to mark them in the group.'); return; } // 0.6.2 (review)
    var reason = (state.pending || {})[p + key] || '';
    if (reason && (MC_REASONS[t === 2 ? 3 : 2] || []).indexOf(reason) >= 0) { alert('"' + reason + '" is ' + (t === 2 ? 'a not-excused' : 'an excused') + ' reason. Click ' + (t === 2 ? 'Absent unexcused' : 'Absent excused') + ', or pick another reason.'); return; }
    var dayUs = usDate(state.day);
    if (!confirm('Mark ' + r0.short + ' ' + (t === 2 ? 'absent, excused' : 'absent, unexcused') + ' in the ' + p + ' group for ' + dayUs + '?' + (reason ? '\nReason: ' + reason : '\nNo reason picked.') +
      '\n\nThis makes an absence note under your name and keeps the day off billing.')) return;
    state.running = true;
    try {
      state.msg = 'Checking LightningStep...'; draw();
      if (!(await reload())) { state.msg = 'The day changed while checking. Nothing was saved.'; draw(); return; }
      var r = find(p, key), s = state.sessions[p] || [];
      if (!r) { state.msg = esc(r0.short) + ' isn\'t on the list anymore. Nothing was saved.'; draw(); return; }
      if (r.mark) { state.msg = esc(r.short) + ' was marked meanwhile (' + esc(ATT_MARK[r.mark]) + '). Nothing was changed.'; draw(); return; }
      if (r.dupName) { state.msg = '<span style="color:#b45309">Two people on the census have the name ' + esc(r.short) + '. Nothing was saved. Ask Christy.</span>'; draw(); return; }
      var sm = statusOf(r); if (!sm.canMark) { state.msg = '<span style="color:#b45309">' + esc(r.short) + ': ' + esc(sm.text) + ' Nothing was saved.</span>'; draw(); return; } // 0.6.2 (review): not on the census, discharged that day
      if (r.attended) { state.msg = esc(r.short) + ' was checked in that day. Ask Christy instead of marking them absent.'; draw(); return; }
      if (r.charged) { state.msg = esc(r.short) + '\'s day is billed. Tell Malky and Mendy.'; draw(); return; }
      if (s.length !== 1) { state.msg = '<span style="color:#b91c1c">There isn\'t exactly one ' + p + ' group that day. Nothing was saved. Tell Mendy.</span>'; draw(); return; }
      if (!r.clientId) { state.msg = '<span style="color:#b45309">' + esc(r.short) + ' isn\'t on the group list and isn\'t on today\'s census, so they can\'t be added from here. Ask Christy.</span>'; draw(); return; }
      if (state.day < todayCT()) {
        if (!r.inquiryId) { state.msg = '<span style="color:#b45309">Couldn\'t check ' + esc(r.short) + '\'s admissions. Nothing was saved. Ask Christy.</span>'; draw(); return; }
        var adm = await send('POST', '/admission/getadmissionsdatatable', { inquiry_id: r.inquiryId, client_id: r.clientId, profile: 'client', draw: 1 }, 'read');
        if (!adm.ok || !adm.json || !Array.isArray(adm.json.data)) { state.msg = '<span style="color:#b91c1c">Couldn\'t read ' + esc(r.short) + '\'s admissions. Nothing was saved.</span>'; draw(); return; }
        var later = admissionStartedAfter(adm.json.data, state.day);
        if (later) { state.msg = '<span style="color:#b45309">' + esc(r.short) + ' has a newer admission (from ' + esc(usDate(later)) + '), so this day can\'t be marked here. Ask Mendy.</span>'; draw(); return; }
      }
      if (!r.enrolled) {
        var en = await send('POST', '/groupsession/enrollclient', { groupsession_id: s[0].id, client_id: r.clientId, groupdef_id: ATT_PROGRAMS[p].groupdef, groupname: s[0].groupName }, 'Add to the ' + p + ' group list');
        if (en.practice) { await refresh('Practice mode: ' + esc(r.short) + ' was not marked.'); return; }
        if (!en.ok) { state.msg = '<span style="color:#b91c1c">Couldn\'t add ' + esc(r.short) + ' to the group (' + en.status + '). Nothing else was changed.</span>'; draw(); return; }
      }
      var a = await send('POST', '/groupsession/markattendii', { attendancetype_id: t, groupsession_id: s[0].id, secprovider_id: 0, client_id: r.clientId, doc_id: 0 }, 'Mark absent in the ' + p + ' group');
      if (a.practice) { await refresh('Practice mode: ' + esc(r.short) + ' was not marked.'); return; }
      if (!a.ok) { await refresh('<span style="color:#b91c1c">LightningStep didn\'t take the mark for ' + esc(r.short) + ' (' + a.status + ').</span>'); return; }
      await reload();
      var now = find(p, key);
      if (!now || now.mark !== t) { state.msg = '<span style="color:#b91c1c">' + esc(r.short) + ' doesn\'t show as marked yet. Click Check again, then tell Mendy if it still doesn\'t.</span>'; draw(); return; }
      var e = now.noteId ? await writeAbsence(now.noteId, t, reason, s[0].id, 'Write the absence note') : 'No note was made for the mark.';
      if (state.pending) delete state.pending[p + key];
      await reload();
      state.msg = e && e !== 'practice' ? '<span style="color:#b45309">' + esc(r.short) + ' is marked ' + esc(ATT_MARK[t]) + ', but the note: ' + esc(e) + '</span>' : '<b style="color:#15803d">' + esc(r.short) + ' is marked ' + esc(ATT_MARK[t]) + (reason ? ', reason on the note.' : '. Pick the reason when you know it.') + '</b>';
      draw();
    } catch (e2) { state.msg = '<span style="color:#b91c1c">' + esc(e2.message || e2) + '</span>'; draw(); }
    finally { state.running = false; }
  }

  function open() {
    var old = $id('chot-mc');
    if (old) { if (!state.running) old.remove(); return; }
    state.day = mcPrevWeekday(todayCT()); state.msg = ''; state.other = {}; state.pending = {};
    var b = document.createElement('div'); b.id = 'chot-mc';
    b.style.cssText = 'position:fixed;top:40px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;border:3px solid ' + COLOR + ';border-radius:12px;padding:16px;width:min(980px,96vw);max-height:88vh;overflow:auto;font:15px system-ui,"Segoe UI",sans-serif;color:#111;box-shadow:0 8px 30px rgba(0,0,0,.3)';
    b.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">Morning check</b><span><button type="button" id="chot-mc-again" style="border:1px solid #ccc;background:#fff;border-radius:6px;padding:4px 10px;cursor:pointer;margin-right:6px">Check again</button><button type="button" id="chot-mc-x" style="font-size:22px;border:0;background:none;cursor:pointer" title="Close">&times;</button></span></div>' +
      '<div style="margin-top:6px">Day: <input type="date" id="chot-mc-date" max="' + todayCT() + '" value="' + state.day + '" style="font-size:15px;padding:3px 6px"> <span style="color:#555;font-size:13px">(opens on the last weekday)</span></div>' +
      '<div id="chot-mc-body"></div>' +
      '<div style="margin-top:12px;color:#555;font-size:13px">Each person on that day\'s PHP or IOP census, from LightningStep: the group mark, the note (written, signed, the reason for an absence) and any discharge. You can pick the reason for an absence whose note isn\'t signed, and mark someone nobody marked as absent. Marking someone Present and writing their note stay with Christy and Connie.</div>';
    document.body.appendChild(b);
    $id('chot-mc-x').onclick = function () { if (state.running) { alert('Still working. Please wait until it finishes.'); return; } b.remove(); };
    $id('chot-mc-again').onclick = function () { if (!state.running) refresh(''); };
    $id('chot-mc-date').onchange = function () {
      var v = this.value;
      if (state.running || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v > todayCT()) { this.value = state.day; return; }
      state.day = v; state.other = {}; state.pending = {}; refresh('');
    };
    refresh('');
  }
  return { open: open, busy: function () { return !!state.running; } };
})();
// ---------- End of day report (0.7.0): the daily report for Abigail, from LightningStep ----------
// Mendy, 28 Dec 2026. Reads the day from LightningStep (read only, nothing is saved there), shows it, makes the Excel
// file in Tamara's template and opens a new email to Abigail with Malky, Esther Freund and Mendy copied. Tamara attaches
// the file, reads it and sends it. The rules and the workbook are in shared/daily-report-rules.js.
// What it reads, all with Tamara's own sign-in:
//   - census by payor: /dbkeymetrics/censusbydaterange for the day, PHP (219, 233) and IOP (20, 230); and for the last
//     open day before, to find program and payor changes;
//   - who was in group: the day's group marks (the Attendance page's lists and each group's page), the same reads as
//     Morning check; the absence reason from each absence note;
//   - other visits: Staff Documentation's notes and assessments for the day (group notes and GABA notes left out, only
//     CrossHope's own patients);
//   - admissions and discharges (findAdmissions, findDischarges), and for each admission whether a biopsych and a visit
//     with Trish are on the chart since the admission.
var EOD = (function () {
  var $id = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var tok = function () { return document.querySelector('meta[name="csrf-token"]').content; };
  var COLOR = '#1d4ed8', LOC = 21, P2 = ['PHP', 'IOP'];
  var state = { running: false, gen: 0, day: '', rep: null, info: null, msg: '' };

  function todayCT() {
    var p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    var g = function (t) { return (p.find(function (x) { return x.type === t; }) || {}).value; };
    return g('year') + '-' + g('month') + '-' + g('day');
  }
  function dayLabel(iso) {
    var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return iso;
    return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()] + ' ' + m[2] + '/' + m[3] + '/' + m[1].slice(2);
  }
  async function readJson(url, body) {
    var t = tok();
    var r = await chotFetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-TOKEN': t, 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json' }, body: new URLSearchParams(Object.assign({ _token: t }, body)) }, 'read');
    var txt = ''; try { txt = await r.text(); } catch (e) {}
    var j = null; try { j = JSON.parse(txt); } catch (e) {}
    if (!r.ok || !j) throw new Error('LightningStep didn\'t answer ' + url + ' (' + (r.status || 'no answer') + '). Make sure you are signed in, then click Check again.');
    return j;
  }
  async function getHtml(url) {
    var r = await chotFetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } }, 'read');
    var h = await r.text();
    if (/name=["']password["']/i.test(h) && /\/(auth\/)?login/i.test(String(r.url || '') + h.slice(0, 4000))) throw new Error('LightningStep signed you out. Sign in, then click Check again.');
    if (!r.ok) throw new Error('LightningStep answered ' + r.status + ' on ' + url.split('?')[0] + '.');
    return h;
  }
  async function noteText(id) {
    var d = new DOMParser().parseFromString(await getHtml('/groupnote/' + id + '/edit'), 'text/html'), f = d.getElementById('frmgroup');
    if (!f) throw new Error('no note on the page');
    var el = f.querySelector('[name="data"]'); return el ? el.value || '' : '';
  }
  async function pool(items, n, f) { var i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async function () { while (i < items.length) { var k = i++; await f(items[k]); } })); }
  var cidOf = function (link) { var m = String(link || '').match(/\/client\/index\/(\d+)/); return m ? Number(m[1]) : 0; };
  var progOf = function (name) { return attProgram(attStrip(name)); }; // 'PHP', 'IOP' or ''
  var outpatient = function (name) { var s = attStrip(name); return /^(OP|OBOT)/i.test(s) && !/gaba|springs|nightingale/i.test(s); };

  async function load(day) {
    var prev = mcPrevWeekday(day);
    var cen = function (d, id) { return readJson('/dbkeymetrics/censusbydaterange', { datefrom: d, dateto: d, pgm_id: id, location_id: LOC }); };
    var att = { location_id: LOC, datechosen: day, service_id: 0, draw: 1, start: 0, length: 2000 };
    var docs = { datestart: day, dateend: day, location_id: LOC, staff_id: 0, client_id: 0, signed: '', episode_type: '', draw: 1, start: 0, length: 1000 };
    var win = { draw: 1, start: 0, length: -1, datefrom: prev, dateto: day, locationId: String(LOC) };
    var ids = [219, 233, 20, 230];
    var res = await Promise.all(ids.map(function (id) { return cen(day, id); }).concat(ids.map(function (id) { return cen(prev, id); }), [
      readJson('/attendance/enrolleddatatable', att), readJson('/attendance/attendeddatatable', att),
      readJson('/groupsession/listsupervisor', { datestart: day, dateend: day, provider_id: 0, location_id: LOC, subprogram_id: 0 }),
      readJson('/dbadmission/findAdmissions', win), readJson('/dbadmission/findDischarges', win),
      readJson('/dbstaffdoc/getnotes', docs), readJson('/dbstaffdoc/getassessments', docs),
      readJson('/home/census', { draw: 1, start: 0, length: 5000, 'programfilter[]': 0 })]));
    var info = { warn: [], other: {}, notRead: 0, prev: prev };
    // Census: one row per person and program (a program and its copy count once), test patients left out.
    var census = function (parts) {
      var out = { PHP: {}, IOP: {} };
      parts.forEach(function (j, i) { var p = i < 2 ? 'PHP' : 'IOP'; ((j && j.alldata) || []).forEach(function (r) {
        if (String(r.location_id) !== String(LOC)) return; // review: CrossHope's rows only, as the CEO dashboard reads them
        var nm = attStrip(r.fname) + ' ' + attStrip(r.lname); if (drIsTest(nm)) return;
        var k = String(r.client_id || r.mrn || attNameKey(nm)); if (!out[p][k]) out[p][k] = { cid: Number(r.client_id) || 0, name: nm.trim(), payor: attStrip(r.payor) };
      }); });
      return out;
    };
    var today = census(res.slice(0, 4)), before = census(res.slice(4, 8));
    // Admissions and discharges in the window (the day and the open day before), PHP and IOP, no test patients.
    var adms = ((res[11] && res[11].data) || []).map(function (r) { return { cid: cidOf(r.clientlink), name: drFirstLast(r.clientlink), date: isoDate(attStrip(r.dateadmission)), program: attStrip(r.program) }; }).filter(function (r) { return !drIsTest(r.name); });
    var dcs = ((res[12] && res[12].data) || []).map(function (r) { return { cid: cidOf(r.clientlink), name: drFirstLast(r.clientlink), date: isoDate(attStrip(r.datedischarge)), program: attStrip(r.program), type: attStrip(r.dctype) }; }).filter(function (r) { return !drIsTest(r.name); });
    var changes = [], seenChange = {}, admitted = [], discharged = [];
    var addChange = function (cid, name, text) { var k = (cid || attNameKey(name)) + '|' + text; if (!seenChange[k]) { seenChange[k] = 1; changes.push([name, text]); } };
    // A move between PHP and IOP (or to outpatient) shows as a discharge and an admission a day apart: it is a status
    // change, not an admission and a discharge (as on Abigail's dashboard).
    var inDay = function (x) { return x.date > prev && x.date <= day; };
    // Second review: a copy swap (PHP 219 to "PHP." 233, IOP 20 to 230) is a discharge and an admission on the same day in the
    // same program family with a different program name. A readmission days later, or a same-day admit and discharge in one
    // program, is real and counts.
    var swap = function (d, a) { return d.cid === a.cid && d.date === a.date && progOf(d.program) && progOf(d.program) === progOf(a.program) && d.program !== a.program; };
    dcs.filter(function (d) { return inDay(d) && progOf(d.program); }).forEach(function (d) {
      var later = adms.filter(function (a) { return a.cid === d.cid && a.date >= d.date; });
      if (later.some(function (a) { return swap(d, a); })) return; // a copy swap: no change
      var to = later.filter(function (a) { return (progOf(a.program) && progOf(a.program) !== progOf(d.program)) || outpatient(a.program); })[0];
      if (to) addChange(d.cid, d.name, progOf(d.program) + ' to ' + (progOf(to.program) || 'outpatient'));
      else discharged.push(d);
    });
    adms.filter(function (a) { return inDay(a) && progOf(a.program); }).forEach(function (a) {
      var earlier = dcs.filter(function (d) { return d.cid === a.cid && d.date <= a.date && progOf(d.program); });
      if (earlier.some(function (d) { return swap(d, a); })) return; // a copy swap, not an admission
      var from = earlier.filter(function (d) { return progOf(d.program) !== progOf(a.program); })[0];
      if (from) addChange(a.cid, a.name, progOf(from.program) + ' to ' + progOf(a.program)); else admitted.push(a);
    });
    // Program and payor changes on the census since the last open day (a Power Edit move shows only here).
    P2.forEach(function (p) { Object.keys(today[p]).forEach(function (k) {
      var r = today[p][k], other = p === 'PHP' ? 'IOP' : 'PHP';
      if (before[other][k] && !before[p][k] && !today[other][k]) addChange(r.cid, r.name, other + ' to ' + p);
      else if (before[p][k] && before[p][k].payor && r.payor && drPayorChanged(before[p][k].payor, r.payor, p)) addChange(r.cid, r.name, before[p][k].payor + ' to ' + r.payor); // the same payor written another way isn't a change
    }); });
    // Someone on both lists the same day (moved that day): counted where they ended up.
    var doneDc = {}; dcs.forEach(function (d) { if (inDay(d) && progOf(d.program)) doneDc[d.cid + '|' + progOf(d.program)] = 1; });
    var payors = { PHP: {}, IOP: {} }, totals = { PHP: 0, IOP: 0 };
    P2.forEach(function (p) { Object.keys(today[p]).forEach(function (k) {
      var r = today[p][k], other = p === 'PHP' ? 'IOP' : 'PHP';
      if (today[other][k] && doneDc[r.cid + '|' + p]) return;
      var b = drBucket(r.payor, p); payors[p][b] = (payors[p][b] || 0) + 1; totals[p]++;
      if (b === 'Other / self-pay') info.other[r.payor || '(no payor)'] = (info.other[r.payor || '(no payor)'] || 0) + 1;
    }); });
    // Group attendance: the marks in the day's PHP and IOP groups.
    var sessions = pickSessions(res[10], LOC), enrolled = parseEnrolledRows(res[8].data), attended = parseAttendedRows(res[9].data), rows = {};
    for (var pi = 0; pi < 2; pi++) {
      var p = P2[pi], s = sessions[p] || [], roster = [];
      if (s.length === 1) roster = parseSessionRoster(await getHtml('/groupsession/' + s[0].id + '/edit'));
      rows[p] = joinAttendance(enrolled, attended, roster, p).filter(function (r) { return !drIsTest(r.name); });
      var onCensus = rows[p].filter(function (r) { return !r.notOnCensus; }).length;
      if (onCensus && !s.length) info.warn.push('No ' + p + ' group in LightningStep that day, so nobody in ' + p + ' shows as in group. Christy makes it with Take attendance.');
      if (s.length > 1) info.warn.push('There are ' + s.length + ' ' + p + ' groups that day. Tell Mendy which one stays; the marks were read from neither.');
    }
    var goneKeys = {}; dcs.forEach(function (d) { if (d.date <= day && progOf(d.program) && !adms.some(function (a) { return swap(d, a); })) goneKeys[attNameKey(d.name) + '|' + progOf(d.program)] = 1; });
    var groupRows = [], absences = [], unmarked = [], inGroup = { PHP: 0, IOP: 0 }, absent = [];
    P2.forEach(function (p) { rows[p].forEach(function (r) {
      if (r.mark === 1) { groupRows.push([drFirstLast(r.name), p]); inGroup[p]++; }
      else if (r.mark === 2 || r.mark === 3) absent.push({ r: r, p: p });
      else if (!r.notOnCensus && !goneKeys[r.key + '|' + p]) { unmarked.push(r.short); absences.push([drFirstLast(r.name), 'Not marked in LightningStep yet']); }
    }); });
    await pool(absent, 4, async function (a) { var t = ''; if (a.r.noteId) { try { t = await noteText(a.r.noteId); } catch (e) { info.notRead++; } } a.reason = drAbsReason(a.r.mark, t); });
    absent.forEach(function (a) { absences.push([drFirstLast(a.r.name), a.reason]); });
    if (unmarked.length) info.warn.push(unmarked.length + ' on the census not marked in group yet: ' + unmarked.join(', ') + '. They are listed under Absences as "Not marked". Ask Christy to mark them (Take attendance), then click Check again.');
    // Other visits: notes and assessments that day for CrossHope's own patients.
    var ours = {}, oursId = {};
    ((res[15] && res[15].data) || []).forEach(function (r) { if (/cross\s*hope/i.test(attStrip(r.location)) && !/gaba|springs|nightingale/i.test(attStrip(r.pgmname))) { ours[attNameKey(r.lnamefname)] = 1; oursId[Number(r.client_id)] = 1; } });
    P2.forEach(function (p) { Object.keys(today[p]).forEach(function (k) { ours[attNameKey(today[p][k].name)] = 1; if (today[p][k].cid) oursId[today[p][k].cid] = 1; }); });
    adms.concat(dcs).forEach(function (x) { if (progOf(x.program) || outpatient(x.program)) { ours[attNameKey(x.name)] = 1; if (x.cid) oursId[x.cid] = 1; } });
    var visits = [], seenV = {};
    ((res[13] && res[13].data) || []).concat((res[14] && res[14].data) || []).forEach(function (d) {
      var name = attStrip(d.notename || d.assessname), who = attStrip(d.clientname);
      if (drSkipDoc(name, d.tablename) || drIsTest(who) || !drIsVisit(name, attStrip(d.dss) !== 'No')) return;
      if (!(Number(d.client_id) && oursId[Number(d.client_id)]) && !ours[attNameKey(who)]) return;
      var row = [drFirstLast(who) + '/' + drStaffFirst(d.staffname), drService(name, d.staffname)], k = row.join('|');
      if (!seenV[k]) { seenV[k] = 1; visits.push(row); }
    });
    visits.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; });
    groupRows.sort(function (a, b) { return a[1] !== b[1] ? (a[1] === 'PHP' ? -1 : 1) : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; });
    // Admissions: was the biopsych done, and did Trish see them, since the admission?
    var admissions = [];
    // Review: only signed documents count (the intake links make a draft on one click), only rows that name this patient.
    await pool(admitted, 3, async function (a) {
      var bio = false, trish = false;
      if (!a.cid) { a.assessed = 'Not checked'; info.warn.push('Couldn\'t tell who ' + a.name + ' is in the admissions list, so Assessed wasn\'t checked.'); return; }
      try {
        var q = { datestart: a.date, dateend: day, location_id: 0, staff_id: 0, client_id: a.cid, signed: '', episode_type: '', draw: 1, start: 0, length: 500 };
        var two = await Promise.all([readJson('/dbstaffdoc/getnotes', q), readJson('/dbstaffdoc/getassessments', q)]);
        (two[0].data || []).concat(two[1].data || []).forEach(function (d) {
          if (d.client_id == null || String(d.client_id) === '' || Number(d.client_id) !== a.cid) return;
          if (attStrip(d.dss) === 'No') return;
          if (/biopsych/i.test(attStrip(d.notename || d.assessname))) bio = true;
          if (drIsTrish(d.staffname)) trish = true;
        });
        a.assessed = drAssessed(bio, trish);
      } catch (e) { a.assessed = 'Not checked'; info.warn.push('Couldn\'t check ' + attShort(a.name) + '\'s chart for the biopsych and Trish\'s visit.'); }
    });
    admitted.forEach(function (a) { admissions.push([a.name, a.assessed]); });
    var discharges = discharged.map(function (d) { return [d.name, drDcReason(d.type)]; });
    if (info.notRead) info.warn.push(info.notRead + ' absence note(s) couldn\'t be read, so their reason shows as Not given. Click Check again.');
    return { rep: { day: day, payors: payors, totals: totals, inGroup: inGroup, attendance: visits.concat(groupRows), admissions: admissions, absences: absences, notMarked: unmarked.length, discharges: discharges, changes: changes }, info: info };
  }

  function box() {
    var b = document.createElement('div'); b.id = 'chot-eod';
    b.style.cssText = 'position:fixed;top:30px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;border:3px solid ' + COLOR + ';border-radius:12px;padding:16px;width:min(920px,96vw);max-height:calc(100vh - 60px);overflow:auto;font:15px system-ui,"Segoe UI",sans-serif;color:#111;box-shadow:0 10px 30px rgba(0,0,0,.3)';
    b.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">End of day report</b><span>' +
      '<button type="button" id="chot-eod-again" style="border:1px solid #ccc;background:#fff;border-radius:6px;padding:4px 10px;cursor:pointer;margin-right:6px">Check again</button>' +
      '<button type="button" id="chot-eod-x" title="Close" style="border:0;background:none;font-size:22px;cursor:pointer">&times;</button></span></div>' +
      '<div style="margin-top:8px">Day: <input type="date" id="chot-eod-date" max="' + todayCT() + '" value="' + state.day + '" style="font-size:15px;padding:3px 6px"></div><div id="chot-eod-body"></div>';
    document.body.appendChild(b);
    $id('chot-eod-x').onclick = function () { if (state.running) { alert('Still reading. Please wait a moment.'); return; } b.remove(); };
    $id('chot-eod-again').onclick = function () { if (!state.running) refresh(); };
    // A new day can be picked while the last one is still being read: the newer read wins (state.gen).
    $id('chot-eod-date').onchange = function () { var v = this.value; if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v > todayCT()) { this.value = state.day; return; } state.day = v; refresh(); };
  }
  function table(head, rows, empty) {
    if (!rows.length) return '<div style="color:#6b7280;font-size:14px;margin:2px 0 8px">' + esc(empty) + '</div>';
    return '<table style="width:100%;border-collapse:collapse;font-size:14px;margin:2px 0 8px"><tr>' + head.map(function (h) { return '<th style="text-align:left;background:#dce9ed;padding:3px 6px">' + esc(h) + '</th>'; }).join('') + '</tr>' +
      rows.map(function (r) { return '<tr style="border-top:1px solid #e5e7eb">' + r.map(function (c) { return '<td style="padding:3px 6px">' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>';
  }
  function draw() {
    var body = $id('chot-eod-body'); if (!body) return;
    var rep = state.rep, info = state.info, h = '';
    if (state.msg) h += '<div style="margin:8px 0;padding:8px 10px;border-radius:8px;background:#f1f5f9">' + state.msg + '</div>';
    if (!rep) { body.innerHTML = h; return; }
    var closed = mcHoliday(rep.day) || (/^(Saturday|Sunday)/.test(dayLabel(rep.day)) ? 'the weekend' : '');
    h += '<div style="margin-top:8px;font-size:16px">Report for <b>' + esc(dayLabel(rep.day)) + '</b>' + (rep.day === todayCT() ? ' (today)' : '') + (closed ? ' <span style="color:#991b1b;font-weight:700">Clinic closed: ' + esc(closed) + '</span>' : '') + '</div>';
    if (info.warn.length) h += '<div style="margin:8px 0;padding:8px 12px;border-radius:8px;background:#fef3c7;border:2px solid #d97706;color:#78350f"><b>Check before sending:</b><ul style="margin:4px 0 0 18px;padding:0">' + info.warn.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul></div>';
    h += '<div style="margin:10px 0;display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
      '<button type="button" id="chot-eod-xlsx" style="padding:8px 14px;border-radius:8px;border:0;background:#15803d;color:#fff;font-weight:700;cursor:pointer">1. Download the Excel report</button>' +
      '<button type="button" id="chot-eod-mail" style="padding:8px 14px;border-radius:8px;border:0;background:' + COLOR + ';color:#fff;font-weight:700;cursor:pointer">2. Open the email (Outlook)</button>' +
      '<a id="chot-eod-mailto" href="#" style="font-size:13px;color:#1a73e8">or in your mail app</a></div>' +
      '<div style="font-size:13px;color:#555;margin-bottom:6px">The email goes to Abigail, with Malky, Esther Freund and Mendy copied. Attach the file you downloaded (it\'s in Downloads), read it over, then send.</div>';
    var pay = function (p) { return DR_PAYORS[p].filter(function (n) { return rep.payors[p][n]; }).map(function (n) { return [n, String(rep.payors[p][n])]; }).concat([['Total ' + p, String(rep.totals[p])]]); };
    h += '<div style="display:flex;gap:16px;flex-wrap:wrap"><div style="flex:1;min-width:260px"><b>PHP census by payor</b>' + table(['Payor', 'Clients'], pay('PHP'), '') + '</div><div style="flex:1;min-width:260px"><b>IOP census by payor</b>' + table(['Payor', 'Clients'], pay('IOP'), '') + '</div></div>';
    var oth = Object.keys(info.other); if (oth.length) h += '<div style="font-size:13px;color:#555;margin:-4px 0 8px">In Other / self-pay: ' + esc(oth.map(function (k) { return k + ' (' + info.other[k] + ')'; }).join(', ')) + '</div>';
    h += '<b>Attendance</b> <span style="color:#555;font-size:14px">(in group: PHP ' + rep.inGroup.PHP + ', IOP ' + rep.inGroup.IOP + ')</span>' + table(['Name', 'Program / service'], rep.attendance, 'Nobody yet.');
    h += '<b>Admissions</b>' + table(['Name', 'Assessed?'], rep.admissions, 'None.');
    h += '<b>Absences</b>' + table(['Name', 'Reason'], rep.absences, 'None.');
    h += '<b>Discharges</b>' + table(['Name', 'Reason'], rep.discharges, 'None.');
    h += '<b>Status changes (program or payor)</b>' + table(['Name', 'Change'], rep.changes, 'None.');
    h += '<div style="font-size:13px;color:#555;margin-top:6px">Drug tests aren\'t in LightningStep\'s notes, so add them in the Excel file. A therapist\'s note shows as Individual therapy and Trish\'s as Prescriber visit: change it in the file if it was a telehealth visit.</div>';
    body.innerHTML = h;
    $id('chot-eod-xlsx').onclick = download;
    $id('chot-eod-mail').onclick = function () { window.open(drComposeUrl(drSubject(rep.day), drMailBody(rep, dayLabel(rep.day))), '_blank', 'noopener'); };
    $id('chot-eod-mailto').onclick = function (e) { e.preventDefault(); location.href = drMailto(drSubject(rep.day), drMailBody(rep, dayLabel(rep.day))); };
  }
  function download() {
    var rep = state.rep; if (!rep) return;
    var blob = new Blob([drWorkbook(rep)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = drFileName(rep.day);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
  }
  async function refresh() {
    var gen = ++state.gen, day = state.day;
    state.running = true; state.rep = null; state.msg = 'Reading LightningStep...'; draw();
    try {
      var r = await load(day);
      if (gen !== state.gen || day !== state.day) return;
      state.rep = r.rep; state.info = r.info; state.msg = '';
    } catch (e) { if (gen === state.gen) state.msg = '<span style="color:#b91c1c">' + esc(e.message || e) + '</span>'; }
    finally { if (gen === state.gen) { state.running = false; draw(); } }
  }
  function open() {
    var old = $id('chot-eod'); if (old) { if (!state.running) old.remove(); else try { old.animate([{ boxShadow: '0 0 0 8px ' + COLOR }, { boxShadow: '0 0 0 0 ' + COLOR }], { duration: 900 }); } catch (e) {} return; }
    state.day = todayCT(); state.rep = null; state.msg = '';
    box(); refresh();
  }
  return { open: open, busy: function () { return state.running; } };
})();

  } // end of lightningStep()

  // ---------- start ----------
  // Under node (the tests) there is no page: hand out the parts that need none, and stop.
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    if (typeof module !== 'undefined' && module.exports) {
      module.exports = {
        VERSION: VERSION, CLIPS: CLIPS, PRACTICE: PRACTICE,
        tc: tc, isoDate: isoDate, t12: t12, usDate: usDate,
        parseVob: parseVob, parsePrescreen: parsePrescreen, textToLines: textToLines, pickContract: pickContract, idKind: idKind,
        isStraightMedicaid: isStraightMedicaid, programType: programType, requestedProgram: requestedProgram, programRule: programRule,
        CONTRACTS: CONTRACTS, ruleProgram: ruleProgram, isOutpatient: isOutpatient, OP_SUB: OP_SUB, OP_LABEL: OP_LABEL,
        samePerson: samePerson, dayBefore: dayBefore, chatMessage: chatMessage, checkInsuranceChange: checkInsuranceChange,
        evaluateChart: evaluateChart, pdfText: pdfText,
        parsePayerRows: parsePayerRows, parsePayerView: parsePayerView, parseDemographicAddress: parseDemographicAddress, subscriberAddressFilled: subscriberAddressFilled, parseEmergency: parseEmergency,
        pickPrimaryDiagnosis: pickPrimaryDiagnosis, parseConsents: parseConsents, pickNextAppointment: pickNextAppointment,
        leftPage: leftPage,
        mcAbsence: mcAbsence, mcAbsenceText: mcAbsenceText, mcPrevWeekday: mcPrevWeekday, mcStatus: mcStatus, mcAwayBefore: mcAwayBefore, mcCleanReason: mcCleanReason, mcHoliday: mcHoliday, MC_REASONS: MC_REASONS,
        attNameKey: attNameKey, attShort: attShort, attProgram: attProgram, parseEnrolledRows: parseEnrolledRows, parseAttendedRows: parseAttendedRows, pickSessions: pickSessions, parseSessionRoster: parseSessionRoster, joinAttendance: joinAttendance, admissionStartedAfter: admissionStartedAfter, ATT_PROGRAMS: ATT_PROGRAMS,
        DR_PAYORS: DR_PAYORS, drBucket: drBucket, drIsTest: drIsTest, drFirstLast: drFirstLast, drStaffFirst: drStaffFirst, drIsTrish: drIsTrish, drService: drService, drSkipDoc: drSkipDoc, drIsVisit: drIsVisit, drPayorChanged: drPayorChanged, drAssessed: drAssessed, drDcReason: drDcReason, drAbsReason: drAbsReason,
        drSerial: drSerial, drFileName: drFileName, drSubject: drSubject, drMailBody: drMailBody, drComposeUrl: drComposeUrl, drMailto: drMailto, drLayout: drLayout, drSheet1: drSheet1, drSheet2: drSheet2, drWorkbook: drWorkbook, drCrc: drCrc, DR_TO: DR_TO, DR_CC: DR_CC,
        LD_F: LD_F, LD_SHARE: LD_SHARE, LD_DELEGATE: LD_DELEGATE, LD_BLANK_SHA256: LD_BLANK_SHA256, LD_BLANK_PATH: LD_BLANK_PATH, ldDate: ldDate, ldCardName: ldCardName, ldPlain: ldPlain, ldBlueKind: ldBlueKind, ldMissing: ldMissing, ldFieldValues: ldFieldValues, ldFileName: ldFileName, ldFill: ldFill, ldSha256: ldSha256,
        practiceOn: practiceOn, guard: guard, isWrite: isWrite, savesWhenOpened: savesWhenOpened, fieldNames: fieldNames, chotFetch: chotFetch, press: press, guardOpen: guardOpen
      };
    }
    return;
  }
  if (location.hostname === 'restaurabh.sharepoint.com') { sharepointLetter(); return; }
  if (location.hostname === 'chtc.lightningstep.com') lightningStep();
})();
