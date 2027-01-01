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

