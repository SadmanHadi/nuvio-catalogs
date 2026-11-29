# DhakaFlix & MovieLinkBD Home Catalogs — Design

## Intent
Provide Home screen catalog rows inside Nuvio for DhakaFlix and MovieLinkBD movies and series, backed by a static Stremio addon hosted on GitHub Pages.

## Architecture
- Static Stremio addon (`manifest.json` + `catalog/{type}/{id}.json`) served from GitHub Pages (`main` root with `.nojekyll`).
- 6 Home rows:
  - `DhakaFlix Movies` (`catalog/movie/dhakaflix-movies.json`)
  - `DhakaFlix Series` (`catalog/series/dhakaflix-series.json`)
  - `DhakaFlix Hindi & South` (`catalog/movie/dhakaflix-hindi-south.json`)
  - `MovieLinkBD Movies` (`catalog/movie/movielinkbd-movies.json`)
  - `MovieLinkBD Series` (`catalog/series/movielinkbd-series.json`)
  - `MovieLinkBD Bangla & Hindi` (`catalog/movie/movielinkbd-bangla-hindi.json`)
- Clicking any item opens Nuvio details using its real IMDb `tt...` ID and triggers the installed `DhakaFlix` and `MovieLinkBD` local plugins automatically.

## Upgrades Included
1. **TMDB cache (`data/tmdb-cache.json`)**: caches title -> IMDb ID + metadata across runs (7-day TTL on misses).
2. **Rich Stremio metadata**: `poster` (`w500`), `background` (`w1280`), `imdbRating`, `genres`, `releaseInfo`, `description`.
3. **6 rows + `.nojekyll` + Windows Task Scheduler**: adds regional Hindi/South & Bangla/Hindi rows alongside base Movies & Series, plus daily auto-sync command for DhakaFlix and 6-hourly GitHub Actions sync for MovieLinkBD.
