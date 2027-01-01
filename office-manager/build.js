#!/usr/bin/env node
// Builds the one file Tampermonkey installs: ../office-manager.user.js
//
//   node office-manager/build.js           join the parts below, in this order, and write the file
//   node office-manager/build.js --check   only check that the file matches the parts (exit 1 if not)
//
// Tampermonkey (on the office manager's Chrome and Edge) installs and updates from
// https://raw.githubusercontent.com/Mundles/crosshope-office-tools/main/office-manager.user.js
// so the built file stays at the top of the repo. Edit the parts in src/, never the built file.
//
// The parts are plain pieces of one script, joined end to end. A part is not a module on its own: the tools
// sit inside lightningStep() (opened in core/button-bar-and-help.js, closed in core/start.js). Keep the order.
'use strict';
const fs = require('fs');
const path = require('path');

const PARTS = [
  // core: the script's header, practice mode, the button bar and Help, the start
  'core/header.js',
  'core/practice-mode.js',
  // shared: parts that need no page (VOB and prescreen reading, insurance rules, chart readers and rules).
  // Several tools use each of them. tests/ checks them with node.
  'shared/basics-and-dates.js',
  'shared/vob-and-prescreen.js',
  'shared/insurance-and-program-rules.js',
  'shared/chart-readers.js',
  'shared/chart-rules.js',
  'shared/attendance-rules.js',
  'shared/morning-check-rules.js',
  'shared/daily-report-rules.js',
  'shared/pdf-reader.js',
  'shared/lucet-delegate-rules.js',
  // the New letter button's SharePoint side (runs on restaurabh.sharepoint.com)
  'tools/new-letter.js',
  // LightningStep: the button bar and Help, then one part per button
  'core/button-bar-and-help.js',
  'core/double-click-guard.js',
  'core/drafts.js',
  'core/copy-button.js',
  'tools/roi.js',
  'tools/lucet-delegate.js',
  'tools/new-patient.js',
  'tools/discharge.js',
  'tools/chart-check.js',
  'tools/insurance.js',
  'tools/verify-insurance.js',
  'tools/emergency-contact.js',
  'tools/todays-list.js',
  'tools/attendance.js',
  'tools/morning-check.js',
  'tools/daily-report.js',
  'core/start.js'
];

const here = __dirname;
const out = path.join(here, '..', 'office-manager.user.js');
const built = PARTS.map(p => fs.readFileSync(path.join(here, 'src', p), 'utf8')).join('');

// Every file in src/ must be in PARTS, so nothing is left out by mistake.
const all = [];
(function walk(dir, rel) {
  for (const n of fs.readdirSync(dir)) {
    const f = path.join(dir, n), r = rel ? rel + '/' + n : n;
    if (fs.statSync(f).isDirectory()) walk(f, r); else if (n.endsWith('.js')) all.push(r);
  }
})(path.join(here, 'src'), '');
const missing = all.filter(f => PARTS.indexOf(f) < 0);
if (missing.length) { console.error('Not in PARTS (add them to build.js): ' + missing.join(', ')); process.exit(1); }

const ver = (built.match(/@version\s+(\S+)/) || [])[1], ver2 = (built.match(/var VERSION = '([^']+)'/) || [])[1];
if (ver !== ver2) { console.error('The @version line (' + ver + ') and VERSION (' + ver2 + ') differ.'); process.exit(1); }

if (process.argv.includes('--check')) {
  const now = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  if (now !== built) { console.error('office-manager.user.js does not match src/. Run: node office-manager/build.js'); process.exit(1); }
  console.log('OK: office-manager.user.js matches src/ (version ' + ver + ').');
} else {
  fs.writeFileSync(out, built);
  console.log('Built office-manager.user.js, version ' + ver + ', ' + built.length + ' characters, from ' + PARTS.length + ' parts.');
}
