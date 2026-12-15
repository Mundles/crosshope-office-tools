
  // ---------- Double-click guard (0.5.2, 15 Dec 2026) ----------
  // Found 15 Dec in Connie's LS Forms: a double-click on a choice opened the next box with the first click, and the
  // second click pressed whatever button had just appeared under the pointer. Any of these buttons that swaps in a new
  // screen in the same spot can do that, and so can one that closes a box over LightningStep's own page. So after a
  // click on one of our buttons or links, the rest of that double-click (the second click and the dblclick) goes
  // nowhere, wherever it lands. Single clicks, keyboard presses and LightningStep's own double-clicks are untouched.
  (function () {
    if (window.__chotDblGuard) return;
    window.__chotDblGuard = true;
    var OURS = '[id^="chot-"]';
    var CLICKABLE = 'button,a,[role="button"],input[type="button"],input[type="submit"],input[type="checkbox"],input[type="radio"],label';
    var WINDOW = 800; // ms: a double-click that started on one of our buttons
    var armed = 0;
    var ours = function (t) { var c = t && t.closest && t.closest(CLICKABLE); return !!(c && c.closest(OURS)); };
    document.addEventListener('click', function (e) {
      if (e.detail >= 2 && Date.now() - armed < WINDOW) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      armed = (e.detail === 1 && ours(e.target)) ? Date.now() : 0;
    }, true);
    document.addEventListener('dblclick', function (e) {
      if (Date.now() - armed < WINDOW) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
  })();
