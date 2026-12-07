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

