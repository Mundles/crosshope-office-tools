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

