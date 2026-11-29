# DhakaFlix, MovieLinkBD & Anime Home Catalogs for Nuvio

Static Stremio catalog addon hosted on GitHub Pages. Adds 10 Home rows in Nuvio:
- **DhakaFlix Movies**
- **DhakaFlix Series**
- **DhakaFlix Hindi & South**
- **MovieLinkBD Movies**
- **MovieLinkBD Series**
- **MovieLinkBD Bangla & Hindi**
- **Kuroiru Trending Anime**
- **Anime Trending Now**
- **Anime Airing Now**
- **Anime Movies**

## GitHub Pages Setup

1. Push this repo to GitHub (`main` branch).
2. Repo **Settings -> Pages -> Build and deployment -> Source: Deploy from a branch**, select `main` / `/ (root)`.

## Add to Nuvio

1. Open Nuvio -> **Settings -> Addons -> Add Addon**.
2. Paste:
   `https://sadmanhadi.github.io/nuvio-catalogs/manifest.json`
3. For streaming seasonal subbed/dubbed anime not on DhakaFlix or MovieLinkBD, also add community anime plugins under **Settings -> Plugins -> Add Repository**:
   `https://raw.githubusercontent.com/tapframe/nuvio-providers/main/manifest.json`

## Syncing

- **MovieLinkBD + Anime** auto-sync every 2 hours via GitHub Actions.
- **DhakaFlix** (LAN-only, run on DhakaFlix ISP network):
  ```
  node scripts/sync-dhakaflix.js --push
  ```
- Optional 2-hour Windows Task Scheduler auto-sync (runs when PC is on):
  ```
  schtasks /Create /TN "SyncDhakaFlixCatalog" /TR "node C:\Users\Administrator\.gemini\antigravity\scratch\nuvio-bd-catalogs\scripts\sync-dhakaflix.js --push" /SC HOURLY /MO 2 /F
  ```
