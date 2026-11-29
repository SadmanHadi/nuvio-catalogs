# DhakaFlix & MovieLinkBD Home Catalogs for Nuvio

Static Stremio catalog addon hosted on GitHub Pages. Adds 6 Home rows in Nuvio:
- **DhakaFlix Movies**
- **DhakaFlix Series**
- **DhakaFlix Hindi & South**
- **MovieLinkBD Movies**
- **MovieLinkBD Series**
- **MovieLinkBD Bangla & Hindi**

## GitHub Pages Setup

1. Push this repo to GitHub (`main` branch).
2. Repo **Settings -> Pages -> Build and deployment -> Source: Deploy from a branch**, select `main` / `/ (root)`.

## Add to Nuvio

1. Open Nuvio -> **Settings -> Addons -> Add Addon**.
2. Paste:
   `https://sadmanhadi.github.io/nuvio-catalogs/manifest.json`
3. Your 6 rows appear on the Nuvio Home screen. Clicking any title resolves streams via your installed `DhakaFlix` and `MovieLinkBD` plugins.

## Syncing

- **MovieLinkBD** auto-syncs every 6 hours via GitHub Actions.
- **DhakaFlix** (LAN-only, run on DhakaFlix ISP network):
  ```
  node scripts/sync-dhakaflix.js --push
  ```
- Optional daily Windows Task Scheduler auto-sync (runs at 20:00 when PC is on):
  ```
  schtasks /Create /TN "SyncDhakaFlixCatalog" /TR "node C:\Users\Administrator\.gemini\antigravity\scratch\nuvio-bd-catalogs\scripts\sync-dhakaflix.js --push" /SC DAILY /ST 20:00 /F
  ```
