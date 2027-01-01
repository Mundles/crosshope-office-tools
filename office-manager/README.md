# Office Tools for the office manager

CrossHope Office Tools is one Tampermonkey userscript. It puts a row of buttons at the bottom left of LightningStep for the office manager (Tamara Mack, from 7 Dec 2026). Everything for it lives in this folder. The file Tampermonkey installs is built from the parts here.

## Where things are

```
office-manager.user.js            the built file (top of the repo). Tampermonkey installs and updates from it.
office-manager/
  build.js                        joins the parts below into office-manager.user.js
  package.json                    npm run build | npm run check | npm test
  src/
    core/                         the script itself: header, practice mode, button bar and Help, start
    shared/                       parts with no page, used by several buttons (tested in tests/)
    tools/                        one part per button
  tests/rules.test.js             node tests for the shared parts (made-up data only)
  tests/lucet-delegate.test.js    node tests for the Lucet form (needs pdf-lib for the fill tests: npm i pdf-lib@1.17.1)
  tests/mock_attendance.py        Playwright practice test of Attendance against a fake LightningStep
  tests/mock_morning.py           Playwright practice test of Morning check against a fake LightningStep
  tests/mock_morning_stale.py     Morning check: a list that went stale (Christy changed the mark or reason) writes nothing
  tests/mock_discharge.py         Playwright practice test of Discharge a patient and the kept typing (0.5.0)
  tests/mock_nothere.py           Playwright practice test of Attendance's Not here (0.8.0)
  tests/mock_dblclick.py          Playwright practice test of the double-click guard (0.5.2)
  docs/CHANGES.md                 what changed in each version
```

| Part | What it is |
|---|---|
| `src/core/header.js` | The Tampermonkey header (`@version`, `@updateURL`), `VERSION`, the Help training map (`CLIPS`, `CLIP_WHERE`) |
| `src/core/practice-mode.js` | Practice mode: the one guard every save goes through (`chotFetch`, `press`, `guardOpen`), the read-only list (`READ_ONLY_POST`) |
| `src/core/button-bar-and-help.js` | Opens `lightningStep()`: the button bar (which buttons show on which page) and the Help box |
| `src/core/drafts.js` | Kept typing (0.5.0): what she types in a box is kept in this browser tab (12 hours) until it is saved, comes back with a yellow note and "Clear it and start over", and leaving the page asks first |
| `src/core/double-click-guard.js` | Double-click guard (0.5.2): after a click on one of these buttons, the rest of that double-click (second click and dblclick) goes nowhere, so it can't press whatever opens under the pointer or reach LightningStep's page under a box that just closed. Single clicks, keys and LightningStep's own double-clicks are untouched |
| `src/core/copy-button.js` | The Copy button under "Message for the VOB chat" |
| `src/core/start.js` | Closes `lightningStep()`, hands the shared parts to the node tests, starts the right side (LightningStep or SharePoint) |
| `src/shared/basics-and-dates.js` | Name case, dates, 12-hour time, "has the hidden frame left the page" |
| `src/shared/vob-and-prescreen.js` | Reads the Teams VOB message and the prescreen |
| `src/shared/insurance-and-program-rules.js` | The contract map, IOP or PHP by insurance, Outpatient, "is this VOB for this person", the VOB chat message, the Insurance change check |
| `src/shared/chart-readers.js` | Reads LightningStep's answers: insurance table, insurance page, emergency box, diagnosis, consents, appointments |
| `src/shared/chart-rules.js` | Chart check's rules (`evaluateChart`). Today's list uses the same rules |
| `src/shared/pdf-reader.js` | Reads the prescreen PDF with no outside code |
| `src/shared/attendance-rules.js` | Reads the Attendance page's lists, the day's group sessions and a session's list (marks, notes); joins them by name. The same code is in LS Forms 2.4.0 |
| `src/shared/morning-check-rules.js` | Morning check's rules: the absence line and its reason, the last weekday, what each person needs (tested) |
| `src/tools/new-patient.js` | **New patient**: inquiry (with How did you hear and the referral source), insurance, admission, allergies, emergency contact |
| `src/tools/todays-list.js` | **Today's list** (read only): admitted PHP, IOP and OP patients who still need insurance verified, an emergency contact or consents |
| `src/tools/attendance.js` | **Attendance**: front-desk check-in for PHP and IOP (and Undo); **Not here** (0.8.0) clears a day marked Present in group by mistake |
| `src/tools/morning-check.js` | **Morning check**: the last weekday's PHP and IOP list; pick an absence reason, mark someone nobody marked as absent |
| `src/tools/chart-check.js` | **Chart check** (read only): what one chart still needs |
| `src/tools/insurance.js` | **Insurance**: a changed insurance, from the newest VOB |
| `src/tools/verify-insurance.js` | **Verify insurance**: marks a Pending insurance Verified when the VOB is done |
| `src/tools/emergency-contact.js` | **Emergency contact**: adds one to the chart |
| `src/tools/discharge.js` | **Discharge a patient** (main row, 0.5.0): pick from today's census, stops, the discharge with LightningStep's review and approval, then every step after it checked |
| `src/tools/roi.js` | **ROI**: starts LightningStep's own Release of Information |
| `src/tools/lucet-delegate.js` | **Lucet delegate form** (0.10.0): the patient picks what Lucet may share and types or draws a signature on a screen that covers LightningStep; Lucet's own PDF is filled, locked and saved to Scanned Documents (Consent) |
| `src/shared/lucet-delegate-rules.js` | The Lucet form's field names, checks, Arkansas-Blue test and the PDF fill (tested with the real blank form) |
| `assets/lucet-authorized-delegate-form-v022023.pdf` | Lucet's blank Authorized Delegate Form, v. 022023, from lucethealth.com (checked by SHA-256 before use) |
| `src/tools/new-letter.js` | **New letter**: the SharePoint side (a fresh copy of the CrossHope letterhead in Word) |

## What each button reads and saves in LightningStep

| Button | Reads | Saves (hidden frame, LightningStep's own Save button) |
|---|---|---|
| New patient | census, open inquiries (duplicate check), referral source search `/cm/searchcmperson` | `/ice/create` (inquiry, How did you hear, referral source), `/payor/create/<inq>/<ep>`, `/admission/create/<inq>`, allergies on the chart, `/contact/create/<inq>` |
| Today's list | census, each chart's insurance table and emergency box, admissions list, consent list (every episode) | nothing |
| Attendance | `/attendance/enrolleddatatable` and `/attendance/attendeddatatable` (the Attendance page's lists), `/groupsession/listsupervisor` (the day's groups), `/groupsession/<id>/edit` (who is on the group list, Connie's marks), today's census | `POST /attendance/markattended` (Check in), `DELETE /attendance/unmarkattended/<census id>` (Undo, and Not here after the note), `POST /groupsession/enrollclient` (adds a missing patient to the group list), `POST /eielog/markeie` (Not here: the group note Entered in Error, after reading `/groupnote/<id>/edit`) |
| Morning check | Reads: the Attendance page's lists (the day and the two program days before), `/groupsession/listsupervisor`, `/groupsession/<id>/edit`, each group note's page `/groupnote/<id>/edit`, `/dbadmission/findDischarges`, `/home/census`, `/admission/getadmissionsdatatable`. Saves: the absence note (the note's own form: `data` and `participation` N/A), `/groupsession/enrollclient`, `/groupsession/markattendii` (2 or 3 only) |
| Chart check | the same, plus allergies, diagnosis, appointments | nothing |
| Insurance | census, the chart's insurance table | `/payor/create/<inq>/<ep>`, the old insurance's `/payor/<id>/edit` |
| Verify insurance | the chart's insurance table, the insurance's own page | `/payor/<id>/edit` (status Verified, the verified box, status note, Additional Information, rep, call reference) |
| Emergency contact | the chart page | `/contact/create/<inq>` |
| Discharge a patient | census, admissions list, attendance after the date, notes and assessments after the date (`/dbstaffdoc/getnotes`, `/getassessments`), the chart's Primary insurance; after the save: the admissions list (date, type), the admission's Activity History (the update job), census, upcoming appointments | `/admission/<id>/edit` (Save, Approve change, the approval box, CONFIRM) |
| ROI | census | `/consent/create/...` (LightningStep's unsigned ROI), then opens it |
| Lucet delegate form | census, admissions list, the chart page, the active `/demographic/<id>/edit`, the Blue Cross Arkansas `/payor/<id>`, `/exdoc/index/<inq>/<client>/<ep>`; the blank form from GitHub; pdf-lib from jsDelivr (pinned by SRI) | `POST /exdoc/storemultiple` (the Scanned Documents page's own upload form: category Consent, EMR only), then the page is read back |

Every save goes through `src/core/practice-mode.js`. With practice mode on (Help > Turn practice mode on, per browser), nothing is saved.

## Change something

1. Edit the part in `src/`. Never edit `office-manager.user.js` by hand.
2. For a new version, change `@version` and `VERSION` in `src/core/header.js` (build.js stops if they differ).
3. `node office-manager/build.js`, then `cd office-manager && npm test`, then `python3 tests/mock_attendance.py`, `python3 tests/mock_discharge.py`, `python3 tests/mock_dblclick.py` `python3 tests/mock_morning.py` and `python3 tests/mock_morning_stale.py` (all print VERIFY: PASS).
4. Test the built file on a **Demo** patient in LightningStep before it goes to `main`: load it in a signed-in tab with `fetch` of the branch's raw file and `eval`, as in the 0.3.0 test.
5. Add a line to `docs/CHANGES.md`. Push to `main`. Tampermonkey on the office manager's Chrome and Edge picks it up on its next update check, or at once with Tampermonkey > Utilities > Check for userscript updates.

The working notes for each version (live tests, field maps, decisions) are in the LightningStep claude.ai Project, `claude/office-tools-*.md`.
