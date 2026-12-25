# LP Assistant

A zero-build Manifest V3 Chrome extension that calculates **USBC & IGBO awards**, exports **bowler stats CSV**, and builds **substitute reports** from [LeaguePals](https://www.leaguepals.com) completely locally inside your browser.

- **100% local & private**: Reuses your existing LeaguePals browser session (`credentials: "include"`). Never asks for or stores passwords, and sends no data to any third-party server. See [PRIVACY.md](PRIVACY.md).
- **Persistent Side Panel**: Fetches full league rosters, bowler stats, substitutes, and full-season scores without closing if you click elsewhere.
- **Offline cache & JSON interop**: Caches fetched leagues in IndexedDB and supports importing/exporting `<league_id>.json` files.

> *Disclaimer: LP Assistant is an independent open-source tool and is not affiliated with, endorsed by, or sponsored by LeaguePals, USBC, or IGBO.*

---

## Installation (Load Unpacked)

1. Open `chrome://extensions`.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this `lpassist/` directory.
4. Pin **LP Assistant** in your browser toolbar and click its icon to open the Side Panel.

---

## Usage

1. **Sign in to LeaguePals**: If you are not already signed in at `https://www.leaguepals.com`, click **Sign in** in the Side Panel, log in, and click **Refresh**.
2. **Select a league**: Pick a league from the dropdown (combines your live LeaguePals leagues with locally cached leagues).
3. **Fetch league data**: Click **Get Info** to download all teams, rostered bowlers, substitutes, and season match scores into your local IndexedDB cache. You can click **Cancel** at any time while fetching.
4. **Run reports**:
   - **USBC** — Calculates USBC awards (`75 over game`, `100 over game`, `150 over series`, `200 over series`) grouped in weekly stanzas, awarding only the highest eligible tier per game/series and suppressing repeat bowler/award combinations.
   - **IGBO** — Calculates IGBO awards (`triplicate`, `50 over game < 140`, `75 over game`, `100 over game`, `500 series < 140`, `600 series < 175`, `700 series`) with the same weekly stanza layout and deduplication.
   - **Stats** — Outputs `Last,First,Pins,Games,Average` CSV sorted alphabetically (USBC integer-truncated averages).
   - **Subs** — Lists all substitutes (and rostered bowlers with earlier subbed weeks) with their current average, total games, and weekly breakdown including entering average and individual game scores.
5. **Export / Import / Copy**:
   - **Copy** copies the output pane to the clipboard.
   - **Download CSV** downloads `<league_name>_stats.csv`.
   - **Export JSON** saves `<league_id>.json`.
   - **Import JSON** loads any `<league_id>.json` file into browser IndexedDB for offline use or testing.
6. **Settings**: Expand **Settings** to remove a cached league from IndexedDB.

---

## Packaging for Chrome Web Store

To create a clean `.zip` package excluding documentation and source assets:

```bash
zip -r lp-assistant-1.0.0.zip \
  manifest.json background.js sidepanel.html sidepanel.css sidepanel.js \
  lib/ icons/icon16.png icons/icon32.png icons/icon48.png icons/icon128.png
```

---

## Project Structure

```
lpassist/
  manifest.json       # MV3 extension manifest
  background.js       # Opens Side Panel on toolbar click
  sidepanel.html      # Side Panel UI markup
  sidepanel.css       # Light/dark responsive Side Panel styling
  sidepanel.js        # Side Panel controller & IndexedDB/UI wiring
  lib/
    leaguepals.js     # LeaguePals API client & substitute merging logic
    awards.js         # USBC & IGBO award calculations
    stats.js          # CSV stats export & Substitutes report formatting
    cache.js          # IndexedDB league cache
  icons/
    icon.svg          # Editable vector source
    icon16.png
    icon32.png
    icon48.png
    icon128.png
  PRIVACY.md          # Chrome Web Store privacy policy
  README.md
```
