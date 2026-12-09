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

