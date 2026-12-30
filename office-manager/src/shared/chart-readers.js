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

