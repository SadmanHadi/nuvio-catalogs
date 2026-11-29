const fs = require('node:fs');
const path = require('node:path');

const TMDB_KEY = '439c478a771f35c05022f9feabcca01c';
const CACHE_PATH = path.join(__dirname, '..', 'data', 'tmdb-cache.json');
const MISS_TTL_MS = 7 * 24 * 3600 * 1000;

const GENRES = {
  12: 'Adventure',
  14: 'Fantasy',
  16: 'Animation',
  18: 'Drama',
  27: 'Horror',
  28: 'Action',
  35: 'Comedy',
  36: 'History',
  37: 'Western',
  53: 'Thriller',
  80: 'Crime',
  99: 'Documentary',
  878: 'Science Fiction',
  9648: 'Mystery',
  10402: 'Music',
  10749: 'Romance',
  10751: 'Family',
  10752: 'War',
  10759: 'Action & Adventure',
  10762: 'Kids',
  10763: 'News',
  10764: 'Reality',
  10765: 'Sci-Fi & Fantasy',
  10766: 'Soap',
  10767: 'Talk',
  10768: 'War & Politics',
  10770: 'TV Movie',
};

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/gi, '&')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)));
}

function normalizeTitle(s) {
  return decodeEntities(s)
    .toLowerCase()
    .replace(/['\u2018\u2019]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parseTitleYear(raw) {
  let s = decodeEntities(raw).trim();
  s = s.replace(/^(?:\[[^\]]+\]\s*)+/, '');
  s = s.replace(/^\d+\s*[.\-]\s+/, '');

  const ym = s.match(/\((?:TV\s*(?:Mini\s*)?Series\s+)?((?:19|20)\d\d)[^)]*\)/i) || s.match(/\b((?:19|20)\d\d)\b/);
  const year = ym ? parseInt(ym[1], 10) : null;

  s = s
    .replace(/\s*\((?:TV\s*(?:Mini\s*)?Series\s+)?(?:19|20)\d\d[^)]*\)[\s\S]*$/i, '')
    .replace(/\s+-\s+S\d+\b[\s\S]*$/i, '')
    .replace(/\s+\b(?:S\d{1,2}(?:E\d{1,2})?|Season\s*\d+|Full\s*HD|2160p|1080p|720p|480p|HDRip|WEB-?DL|WEBRip|BluRay|HDTC|Hindi\s*ORG|Bangla\s*Dubbed)\b[\s\S]*$/i, '')
    .replace(/\s*\[[^\]]*\][\s\S]*$/, '')
    .replace(/([A-Za-z])-([A-Za-z])/g, '$1 $2')
    .replace(/[\s\-:]+$/, '')
    .trim();

  return { title: s, year };
}

function parseMlbdCards(html) {
  const re = /<a\b[^>]*data-mlbd-click-ad="movie-card"[^>]*>[\s\S]*?<\/a>/gi;
  const seen = new Set();
  const out = [];
  let m;
  while ((m = re.exec(html)) !== null) {
    const block = m[0];
    const hm = block.match(/href="(\/(movie|series|drama|anime)\/[^"]+)"/i);
    if (!hm || seen.has(hm[1])) continue;
    const am = block.match(/\balt="([^"]+)"/i) || block.match(/\btitle="([^"]+)"/i);
    if (!am) continue;
    seen.add(hm[1]);
    out.push({
      href: hm[1],
      title: decodeEntities(am[1]).trim(),
      kind: hm[2].toLowerCase(),
    });
  }
  return out;
}

function loadCache(filePath = CACHE_PATH) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return {};
  }
}

function saveCache(cache, filePath = CACHE_PATH) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(cache, null, 2) + '\n');
}

function scoreCandidate(item, targetTitle, targetYear) {
  const nt = normalizeTitle(targetTitle);
  const titles = [item.title, item.name, item.original_title, item.original_name]
    .filter(Boolean)
    .map(normalizeTitle);
  let titleScore = 0;
  for (const ct of titles) {
    if (!ct) continue;
    if (ct === nt) { titleScore = Math.max(titleScore, 100); }
    else if (ct.startsWith(nt + ' ') || nt.startsWith(ct + ' ')) { titleScore = Math.max(titleScore, 70); }
    else {
      const tw = new Set(nt.split(' ').filter(Boolean));
      const cw = ct.split(' ').filter(Boolean);
      const overlap = cw.filter((w) => tw.has(w)).length;
      if (overlap > 0 && overlap / Math.max(tw.size, cw.length) >= 0.6) {
        titleScore = Math.max(titleScore, 50);
      }
    }
  }
  if (titleScore === 0) return -1;
  const cy = parseInt(((item.release_date || item.first_air_date) || '').slice(0, 4), 10);
  let yearBonus = 0;
  if (targetYear && cy) {
    const diff = Math.abs(targetYear - cy);
    if (diff === 0) yearBonus = 30;
    else if (diff === 1) yearBonus = 20;
    else if (diff > 2 && titleScore < 100) return -1;
    else if (diff > 3) yearBonus = -20;
  }
  return titleScore + yearBonus + (item.poster_path ? 5 : -100);
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'nuvio-bd-catalogs/1.0' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function searchTmdb(tmdbType, title, year) {
  const base = `https://api.themoviedb.org/3/search/${tmdbType}?api_key=${TMDB_KEY}&query=${encodeURIComponent(title)}`;
  if (year) {
    const yearParam = tmdbType === 'movie' ? `&year=${year}` : `&first_air_date_year=${year}`;
    const d1 = await fetchJson(base + yearParam);
    if (d1 && Array.isArray(d1.results) && d1.results.length) return d1.results;
  }
  const d2 = await fetchJson(base);
  return (d2 && d2.results) || [];
}

async function resolveMeta(type, title, year, cache) {
  if (!title) return null;
  const key = `${type}|${normalizeTitle(title)}|${year || ''}`;
  const cached = cache && cache[key];
  if (cached) {
    if (cached.meta) return cached.meta;
    if (Date.now() - (cached.ts || 0) < MISS_TTL_MS) return null;
  }

  const tmdbType = type === 'movie' ? 'movie' : 'tv';
  try {
    const results = await searchTmdb(tmdbType, title, year);
    let best = null;
    let bestScore = -1;
    for (const r of results) {
      if (!r.poster_path) continue;
      const sc = scoreCandidate(r, title, year);
      if (sc > bestScore) {
        bestScore = sc;
        best = r;
      }
    }
    if (!best) {
      if (cache) cache[key] = { meta: null, ts: Date.now() };
      return null;
    }

    const ext = await fetchJson(`https://api.themoviedb.org/3/${tmdbType}/${best.id}/external_ids?api_key=${TMDB_KEY}`);
    const imdbId = ext && ext.imdb_id;
    if (!imdbId || !/^tt\d+$/.test(imdbId)) {
      if (cache) cache[key] = { meta: null, ts: Date.now() };
      return null;
    }

    const meta = {
      id: imdbId,
      type,
      name: best.title || best.name || title,
      poster: `https://image.tmdb.org/t/p/w500${best.poster_path}`,
    };
    if (best.backdrop_path) meta.background = `https://image.tmdb.org/t/p/w1280${best.backdrop_path}`;
    const ry = ((best.release_date || best.first_air_date) || '').slice(0, 4);
    if (ry) meta.releaseInfo = ry;
    if (best.vote_average) meta.imdbRating = Number(best.vote_average).toFixed(1);
    if (Array.isArray(best.genre_ids) && best.genre_ids.length) {
      const gs = best.genre_ids.map((id) => GENRES[id]).filter(Boolean);
      if (gs.length) meta.genres = gs;
    }
    if (best.overview) meta.description = best.overview;

    if (cache) cache[key] = { meta, ts: Date.now() };
    return meta;
  } catch {
    return null;
  }
}

async function buildCatalog(items, type, cache, limit = 60) {
  const metas = [];
  const seen = new Set();
  const batchSize = 6;
  for (let i = 0; i < items.length && metas.length < limit; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const resolved = await Promise.all(
      batch.map((it) => resolveMeta(type, it.title, it.year, cache))
    );
    for (const m of resolved) {
      if (!m || seen.has(m.id)) continue;
      seen.add(m.id);
      metas.push(m);
      if (metas.length >= limit) break;
    }
  }
  return metas;
}

function writeCatalog(type, id, metas) {
  const filePath = path.join(__dirname, '..', 'catalog', type, `${id}.json`);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify({ metas }, null, 2) + '\n');
  return filePath;
}

module.exports = {
  TMDB_KEY,
  GENRES,
  decodeEntities,
  normalizeTitle,
  parseTitleYear,
  parseMlbdCards,
  loadCache,
  saveCache,
  resolveMeta,
  buildCatalog,
  writeCatalog,
};
