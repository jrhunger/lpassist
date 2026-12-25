# Privacy Policy — LP Assistant

**Effective date:** December 25, 2026

LP Assistant is a local-only Chrome extension for generating USBC and IGBO bowling awards, bowler stats CSV exports, and substitute reports from [LeaguePals](https://www.leaguepals.com).

## Data Collection & Transmission

- **No third-party servers:** LP Assistant does **not** collect, transmit, sell, or share any personal data, bowling data, browsing history, or analytics with the developer or any third party.
- **Direct communication with LeaguePals only:** When you click **Refresh** or **Get Info**, the extension sends requests directly from your browser to `https://www.leaguepals.com` using your existing signed-in browser session (`credentials: "include"`). LP Assistant never asks for, reads, or stores your LeaguePals password.

## Local Storage

- League rosters, bowler stats, and match scores retrieved from LeaguePals (or imported via **Import JSON**) are stored **locally in your browser's IndexedDB** so you can run reports offline.
- You can remove cached data for any league at any time using **Settings → Delete Selected League from Cache**, or remove all stored data by uninstalling the extension or clearing site/extension data in Chrome.

## Permissions

- **`sidePanel`**: Displays the persistent LP Assistant interface in Chrome's Side Panel.
- **`https://www.leaguepals.com/*`**: Allows the extension to fetch your league, team, bowler, substitute, and score data directly from LeaguePals while you are signed in.

## Contact

Questions or issues can be reported on GitHub at [github.com/jrhunger/lpassist/issues](https://github.com/jrhunger/lpassist/issues).
