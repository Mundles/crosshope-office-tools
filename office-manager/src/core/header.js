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

