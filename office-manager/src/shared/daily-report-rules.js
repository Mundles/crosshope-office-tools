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
