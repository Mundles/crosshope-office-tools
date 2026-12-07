# CrossHope Office Tools

Tools for CrossHope's office manager in LightningStep. No patient data and no passwords are in this repo.

- **`office-manager/`**: everything for the office manager's buttons. Start with `office-manager/README.md` (the map of every part, what each button reads and saves, how to change and release it).
- **`office-manager.user.js`**: the one file Tampermonkey installs, built from `office-manager/src/`. Don't edit it by hand. Install or update: https://raw.githubusercontent.com/Mundles/crosshope-office-tools/main/office-manager.user.js

Build and test: `node office-manager/build.js` then `cd office-manager && npm test`.

The clinicians' script (LS Forms, for Connie) is a different repo: `crosshope-ls-tools`.
