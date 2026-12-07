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

