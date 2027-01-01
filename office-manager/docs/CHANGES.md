# Office Tools: changes

## 0.10.0 (1 Jan 2027)
- **Lucet delegate form** button. For a Blue Cross Arkansas patient who is here: Tamara checks the member's details (from LightningStep) and Part 2 (Absolute Authorizations), then hands the screen to the patient. The patient's screen covers LightningStep (the page behind is inert), explains the form, shows Lucet's Part 3 and Part 4 wording and Lucet's whole form on request, and takes a typed name or a drawn signature (finger, pen or mouse). A parent, guardian or power of attorney can sign instead (Part 5).
- Save fills Lucet's own PDF (v. 022023, kept in assets/ and checked by SHA-256), places the signature in its box, prints a signing line (time, typed or drawn, who signed, the staff member), locks the form, uploads it to Scanned Documents (Consent, EMR only) and reads it back. Download a copy for Lucet or Absolute. Practice mode saves nothing.
- Once the upload is sent, Save can't be pressed again (no duplicate if the check fails). Only Blue Cross Arkansas IDs are used; another state's Blue plan gets a warning.
- Live tests on the demo patient: typed (member) saved and read back, drawn (representative) in practice mode, page lock, the form inside the patient screen, a second save the same day. Demo uploads marked Entered in Error. Fresh-eyes review: 2 must-fix and 4 should-fix items fixed.

## 0.9.0 (30 Dec 2026)
- New patient: street, city, state and ZIP are required (5-digit ZIP, 2-letter state). A **Unity Living** button under Street fills 901 E 29th Ave, Pine Bluff, AR 71601. When the VOB has no address the screen says so, and adds a line when the prescreen says Unity Living housing.
- Chart check: two new lines. **Address is on the chart** (the active demographics record: street, city, state, ZIP) and **Primary insurance has the subscriber address** (the Primary Subscriber block on the primary payer). Both are Missing when blank. Today's list is unchanged (it doesn't read them).
- Help updated.
Why: a patient added 12/29 from a VOB and prescreen with no address had his claim stop with Client and Primary Subscriber Address/City/State/Zipcode missing, the same as two charts earlier in December. The button let the chart save with no address, and Chart check didn't look.

## 0.8.0 (28 Dec 2026)
Attendance: **Not here** ("Not here today" on today). For someone checked in AND marked Present in Connie's group who wasn't here (Undo is refused then). It reads LightningStep again and refuses a billed day, a signed note, a note already in error, a note that doesn't match the person or the session, more than one group that day, and two people with one name. After a confirm it marks the group note Entered in Error (`POST /eielog/markeie`), reads the note back, and only then takes the day off the census and retires the attendance row (`DELETE /attendance/unmarkattended/<census>`). Works on earlier days too. Discharge's "attendance after the discharge date" stop now points to it. Help updated.
Why: a patient marked Present on a day after he left couldn't be discharged from Office Tools.
Tested: `tests/mock_nothere.py` (new), and live on a demo patient in a practice group (retired after). The first live run caught that earlier days' rows have no inquiry id, so the client and inquiry now come from the note page. Fresh-eyes review: 4 should-fix items, all fixed.

## 0.6.3 (22 Dec 2026): away reasons
- Morning check's excused list adds Psychiatric or detox stay, Jail or lockup, and Out of town (family visit), the same words as C.A. Tools 2.9.3. Abigail's dashboard reads these (with Hospital) as away days and leaves them out of Showed up.
- The reason box is a little wider (240px), so the longer reasons aren't cut off.
- Live test on Demo W. (practice session 1745, Sun 12/20): both new reasons saved on the absence note and read back; the session was retired after.

## 0.6.2 (17 Dec 2026): fresh-eyes review fixes
- A reason pick re-reads the group and the note first. If the mark or the note changed after the list loaded (Christy's panel), nothing is written and the row says so. Before, a pick could write over Christy's newer reason or mark (proved in tests/mock_morning_stale.py).
- The note's own excused/unexcused must match the group mark, or nothing is written (Christy's step 2 fixes the note).
- Who fixes what: here but the note says absent goes to Christy (Mendy if signed); an absence whose note still holds the group note goes to Christy; a note that couldn't be read says "Click Check again" instead of "no note".
- Mark absent: refused for today (Christy marks the group while it runs), for a name two people share on the census, and when the re-read shows the row can't be marked (not on the census, discharged that day).
- Closed days: the clinic holidays (same list as Abigail's dashboard; Christmas on a Saturday closes Thursday the 23rd and Friday the 24th, Mendy, 17 Dec) are skipped when it opens on the last weekday and when counting days in a row away; a holiday picked by hand says the clinic was closed.
- A pick while one is saving says "Still saving" instead of nothing. Typed reasons drop < and > (LightningStep's page cuts them out).

## 0.6.1 (17 Dec 2026)
- Morning check: a Saturday or Sunday says the clinic doesn't run groups on weekends (live test on a Sunday practice group listed all 30 census patients as not marked).
- Live test on LightningStep (Demo W., practice IOP group 12/13): picking a reason, typing Other, marking someone nobody marked (with the excused/not-excused check) and reading back Christy's change all worked.

## 0.6.0 (17 Dec 2026): Morning check
Abigail's ask, through Mendy (17 Dec): each morning Tamara checks yesterday's PHP and IOP attendance so the CEO dashboard is right. Mendy's decisions: Tamara does it each morning for the last weekday; reasons live in LightningStep only, on the absence note; the C.A. picks the reason when she marks someone absent (LS Forms / C.A. Tools 2.9.0); Tamara marks anyone nobody marked herself.

Morning check (amber button, main row)
- Opens on the last weekday (Monday shows Friday); any earlier day can be picked.
- Reads each person on that day's PHP or IOP census: the group mark, their group note (written? signed? the reason on an absence), a discharge dated that day or later, and the two program days before.
- Each person gets one line and a tag:
  - **Done:** here with a signed note; absent with the reason on a signed note; discharged that day.
  - **You:** an absence with no reason (pick it from the dropdown; the note becomes "Client was absent from group today (excused). Reason: Hospital." with Participation N/A); nobody marked them (pick the reason if known, then Absent excused or Absent unexcused); not here 3 program days in a row (Discharge a patient button).
  - **Christy:** here but the note isn't written; checked in at the front desk but not marked in the group.
  - **Connie:** a note written and waiting for her signature; an absence note signed with no reason (she can unlock it).
  - **Mendy:** in the group but not on the census; not marked on a billed day.
- "Copy the list for Teams" copies Christy's and Connie's items (first name and last initial).
- Marking someone absent: the list is read again first; refused if someone marked them meanwhile, they were checked in, the day is billed, there isn't exactly one group that day, or (for a past day) they have a newer admission. Adds them to the group list if needed. An excused reason can't go with Absent unexcused, and the other way round. The note is made under her login, so LightningStep keeps "Tamara Mack" on its stored signature line (Mendy accepted, 17 Dec).
- A reason is never written over a signed note, a note in error, a note from another group, or a note with its own wording.
- Never marks Present, never signs. Everything goes through practice mode; the discharges list is on the read-only list.
- Tests: rules in tests/rules.test.js; tests/mock_morning.py (practice copy: every tag, a reason saved, marking on and off the group list, the reason check, practice mode sends nothing).

## 0.5.0 (9 Dec 2026): Discharge a patient in the main row, and typing is kept

Discharge a patient (red, main row, on every page)
- Type the name, pick the patient from today's CrossHope census. On a chart, that chart's patient is offered first. "Pick a different patient" goes back.
- Before anything is saved it stops when: the date is in the future or more than a month back; attendance is marked on any day after the date; any note or assessment is dated after the date (Staff Documentation, any staff, retired ones don't count). Those notes must be retired first (Connie: Entered in Error).
- The discharge itself is unchanged: status Discharged, date, time, type, status code, reason, follow-up off, Save, then for a past date Approve change, the approval box ("update the affected items") and CONFIRM.
- After the save, every step is checked and listed: the admissions list says Discharged with the date and type she picked; the admission's Activity History shows LightningStep finished its update job (counted before and after, so an older job can't count) and whether auto-charge was turned off; the census (off after the date, or today marked discharged for a same-day discharge); nothing left on the calendar after today (else "Tell Mendy"); Unity Living reminder. Green "fully discharged" only when every step checked out; amber with "!" on the step that needs a look.
- A stop before Save leaves the button working again and keeps what she typed.

Kept typing in every typing box (new `src/core/drafts.js`)
- New patient, Insurance, Verify insurance, Emergency contact and Discharge keep what she types or pastes in this browser tab (12 hours), per patient. Closing the box, a reload or a LightningStep link doesn't lose it. It comes back with a yellow note and "Clear it and start over". New patient asks "Pick up where I left off" or "Start over".
- If a save was running when the page changed, the box says so and to look before saving again.
- Cleared when the save is done and checked. Kept when nothing was sent (a stop, practice mode).
- Leaving the page asks first while a save runs or a box with kept typing is open.
- Verify insurance and Emergency contact have "Back to the form" after a stop.
- Nothing is sent to LightningStep by any of this, and nothing leaves the browser tab.

Practice mode: the two Staff Documentation lists are on the read-only list.

Fixed after a fresh-eyes review (same day, before release)
- A double click on "Check and discharge" could save the discharge twice; a run kept going after the box closed or she picked another patient. Now one run at a time, tied to its box: a second click does nothing, closing or going back waits while the checks run, and a run whose box is gone stops before the question and saves nothing.
- A past-date discharge whose update job can't be confirmed is amber, not green. A hiccup in LightningStep's own steps is amber.
- A failed attendance read stops (it counted as "no attendance"). Names match exactly on last and first name (was a part match).
- The notes check skips rows for other patients and stops if a row doesn't say whose it is. Discharge Summary and aftercare notes don't stop it.
- The date can't be before the admission. Two open admissions stop it (tell Mendy).
- Insurance and New patient set "was being saved" only once the save really starts (a missing field no longer leaves a false warning).
- Putting kept typing back no longer rewrites the draft (the "kept at" time and the 12-hour limit stay right). The picker screen doesn't ask before leaving. "Clear it" waits while a discharge runs.
- Activity History: descriptions are read with their tags removed, and every row is asked for (the list pages when asked).

Live test (9 Dec 2026, about 4:17 PM ET, Mendy's login, Playwright Chrome, the old OP test chart Am T., admission 355, approved by Mendy): discharged 12/08/2026 8:00 PM, Other Than Successful, code 01. The first try found a bug: LightningStep's CONFIRM box is its own `#finalConfirm` inside the pop-up (the standard `.swal2-input` is hidden), so the tool never typed CONFIRM; it ended "LightningStep didn't confirm", nothing was saved, and the kept typing came back with the "was being saved" warning after a reload. Fixed, and the second try went through Save, Approve change, the approval box and CONFIRM. Read back: Discharged, 12/08/2026, "Discharge Other Than Successful", census dropped, nothing on the calendar, stored follow-up 0, auto-charge 1 to 0, "Finished job for admission changes" by Mendy, no charges since 11/1. Two checks were too strict and were fixed from what LightningStep showed: the type reads "Discharge Other Than Successful" (with "Discharge " in front), and the update job finished more than 20 seconds after CONFIRM (the tool now waits up to 2 minutes, with a progress line).

Practice test `tests/mock_discharge.py` (made-up people): a double click, closing the box during the checks, a box that goes away during the checks, a save that doesn't take (red, typing kept, warning on reopen), a missing update job (amber), a date before the admission, another patient's note and a discharge summary, no writes of any kind in practice mode; picker, chart patient first, kept typing after close, leave-page question, the note stop, the attendance stop, practice mode, a late discharge (fields posted, approval path, every step), a same-day discharge (no review, census marked, a left appointment shown amber), kept typing in Emergency contact, Verify insurance (per chart), Insurance and New patient (after a reload).

## 0.4.2 (9 Dec 2026): Attendance reads LightningStep again before every Check in and Undo

- **Check in** and **Undo** used what the list showed when it was opened. Now each click reads LightningStep first and
  decides from what it says at that moment. Nothing is saved when meanwhile Connie marked the person absent (Check in
  would have made an absent day billable), someone else already checked them in, the day was billed (Undo would have
  deleted a billed row), or Connie marked them Present (Undo would have taken the row her note uses).
- The result message sticks to the top of the box while the list scrolls, so it's never out of view.
- Practice test `tests/mock_attendance.py` (made-up people): each of those cases, plus a normal Check in and Undo.

## 0.4.1 (7 Dec 2026, about 4:10 PM ET): Attendance safety checks

- Check in is for **today only**. Earlier days show what was marked, and a check-in can still be undone there.
- No Check in for a patient Connie marked **absent** in group that day ("Marked absent in group"): checking them in would make an absent day billable.
- Found while checking every place attendance touches (census, attendance row, group list, group note, the charge's admission and provider). The rows the button makes carry the same admission, episode, program and service as the rows Connie's group marks make.

## 0.4.0 (7 Dec 2026, 4:01 PM ET): Attendance

New button
- **Attendance** (on every page, green). The PHP and IOP patients on the census for a day (today unless she picks another day), each with **Check in** or **Undo**, and what Connie has marked in the group.
- **Check in** does what LightningStep's Attendance page "+" does (`POST /attendance/markattended {census_id, service_id}`): the census day is marked attended and one attendance row is made under her name. That row is what the biller sees in the Charges Queue. When Connie later marks the patient Present in group, LightningStep reuses this row (no second charge). If Connie marks them Absent, LightningStep takes the row and the census mark away.
- Check in also puts the patient on that day's group list (`/groupsession/enrollclient`) when they're missing from it, so Connie sees them in her session.
- **Undo** takes the census mark and the attendance row away (`DELETE /attendance/unmarkattended/<census id>`, the Attendance page's own route; its button isn't drawn on screen). Refused once the day is billed ("Billed") or once Connie has marked the patient Present in group.
- It never marks the group and never writes a note: those are Connie's (LS Forms 2.4.0, Group attendance).
- Practice mode guards every check-in, undo and group-list add. The two new reads (the Attendance page's list and the day's group sessions) are on the read-only list.
- Only the newest read is shown: changing the day while a list loads can't leave the old day's list on screen (found in the test). The box says which day it shows.

Tested 7 Dec 2026 on the Demo patient (Demo W., 12/1 IOP) in the Playwright Chrome, read back from the tables after each step: Check in made attendance row 3811 and census 1; Undo retired 3811 and set census 0. A first try landed on today (the cached script without the newest-read fix): row 3810 was made for 12/7 and removed with the connector's attendance_unmark.

## 0.3.3 (6 Dec 2026, about 11:35 PM ET), from the test under Tamara's own login

- Emergency contact: Phone now comes before Relationship. On her PC the Relationship suggestion list opened over the Phone box, and the phone number went into Relationship.
- Verify insurance: the result filled in from the VOB ends with a space, so words she adds are not stuck to it. The saved text is trimmed as before.
- Help, New letter: if SharePoint shows "Something went wrong" the first time, close that tab and click New letter again. Seen once on her PC on the first sign-in to SharePoint; the second click opened the letter.

## 0.3.2 (6 Dec 2026, about 11:30 PM ET)

- New patient, Insurance and Verify insurance have an "Open the VOB chat in Teams" link where they ask for the VOB, and next to "Message for the VOB chat". It is a Teams deep link to Crosshope VOB-Insurance-Billing by its chat id. It opens only for a member of that chat.

## 0.3.1 (6 Dec 2026, late evening)

- Help points to the new training clip 21 ("The Office Tools buttons", folder 6) for Today's list, Verify insurance, Emergency contact, New letter and practice mode. No other change.

## 0.3.0 (6 Dec 2026, night before the office manager's first day)

New buttons
- **Today's list** (read only, on every page). Admitted patients at CrossHope (location 21) in PHP and IOP and Outpatient, with what each one still needs: insurance (not verified, no Primary), emergency contact, and the ROI, financial agreement and Telehealth consents. OBOT is a tick box, off at first. The Gaba/Springs program (about 435 nursing-home patients) is never in it. Same rules as Chart check. About 40 seconds for 80 patients.
- **Verify insurance** (on a chart). Marks a Pending insurance Verified: status Verified, the verified box, Status Note "Verified mm/dd/yyyy; see Additional Information", the full line in Additional Information (the earlier note is kept under it), rep and call reference. Can fill in from a pasted VOB, and stops if the VOB is for another person or another insurance. Only the five CrossHope contracts. Reads the insurance page back.
- **Emergency contact** (on a chart). First and last name, relationship, phone (both phone boxes), "Use as Emergency Contact" ticked. Reads the chart back: a new contact with the box ticked and that first name.

New patient
- "How they heard about us" (LightningStep's `howhear` list), saved on the inquiry.
- Referral source: search LightningStep's saved referral sources (people and places) and pick one. The run presses the New Inquiry page's own "use this referral source" button in the hidden frame, so LightningStep fills its own boxes. Stored on the inquiry (`rsperson_id`, `rsorg_id`) and in `referralhx`, which is where the census's referral column comes from. Note: when a referral PERSON is picked, LightningStep itself also adds that person to the chart's contacts (not as an emergency contact).

Fixes
- Discharge shows the chart's own Primary insurance. The census payer can be a day behind after an insurance change.
- Chart check reads consents from every episode on the chart (a patient moved from PHP to IOP can have the signed consents on the earlier episode).
- New patient and Insurance point to the new Verify insurance button when the insurance is saved NOT verified.
- Help lists the new buttons and where their training is.
- No buttons on LightningStep's sign-in page (/auth/login). Seen on her PC: the bar showed there after a sign-out.

Repo
- The script is now in parts under `office-manager/src/` (core, shared, one part per button), built into the same `office-manager.user.js` at the top of the repo, so the install address does not change. Node tests in `office-manager/tests/`.

Tested live on 6 Dec 2026 under Mendy's login on Demo Tamarathree (inquiry 1336, client 855): New patient (Outpatient, How did you hear, a referral person), admitted on screen, Verify insurance (a wrong-person VOB was refused, then Verified), Emergency contact, practice mode for both new save buttons, Today's list, Discharge.

## 0.2.1 (6 Dec 2026)
Full VOB line in Additional Information (Status Note holds 50 characters), rep and call reference saved, Tamara (153) in the staff table, Help points to her training folders, Scanned Documents link after an insurance change.

## 0.2.0 (5 to 6 Dec 2026)
Outpatient in New patient, the Insurance button, the VOB chat message, practice mode, Chart check rules for Outpatient.

## 0.1 (Dec 2026)
New patient (PHP and IOP from the Teams VOB and the prescreen), Chart check, Discharge, ROI, New letter, Help.
