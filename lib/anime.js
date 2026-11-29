const { TMDB_KEY, resolveMeta } = require('./common.js');

const FRIBB_URL = 'https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-mini.json';

function extractImdbId(entry) {
  if (!entry || !entry.imdb_id) return null;
  const list = Array.isArray(entry.imdb_id) ? entry.imdb_id : [entry.imdb_id];
  for (const v of list) {
    if (typeof v === 'string' && /^tt\d+$/.test(v)) return v;
  }
  return null;
}

function extractTmdbId(entry, type) {
  if (!entry || entry.themoviedb_id == null) return null;
  const v = entry.themoviedb_id;
  if (typeof v === 'number' && Number.isInteger(v)) return v;
  if (typeof v === 'object') {
    const key = type === 'movie' ? 'movie' : 'tv';
    if (typeof v[key] === 'number' && Number.isInteger(v[key])) return v[key];
  }
  return null;
}

function cleanDescription(s) {
  return String(s || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*\(Source:[^)]+\)\s*$/i, '')
    .trim();
}

function stripSeasonSuffix(title) {
  return String(title || '')
    .replace(/\s+(?:Season\s+\d+|\d+(?:st|nd|rd|th)\s+Season|Part\s+\d+|Cour\s+\d+)\s*$/i, '')
    .trim();
}

async function loadFribbMaps() {
  const res = await fetch(FRIBB_URL, {
    headers: { 'User-Agent': 'nuvio-bd-catalogs/1.0' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Fribb HTTP ${res.status}`);
  const list = await res.json();
  const byMal = new Map();
  const byAnilist = new Map();
  for (const entry of list) {
    if (entry.mal_id) byMal.set(entry.mal_id, entry);
    if (entry.anilist_id) byAnilist.set(entry.anilist_id, entry);
  }
  return { byMal, byAnilist };
}

async function fetchTmdbDetail(tmdbType, tmdbId, cache) {
  const key = `tmdb-detail|${tmdbType}|${tmdbId}`;
  const cached = cache && cache[key];
  if (cached && cached.detail !== undefined) return cached.detail;
  try {
    const res = await fetch(`https://api.themoviedb.org/3/${tmdbType}/${tmdbId}?api_key=${TMDB_KEY}`, {
      headers: { 'User-Agent': 'nuvio-bd-catalogs/1.0' },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const detail = await res.json();
    const slim = {
      name: detail.title || detail.name || '',
      poster_path: detail.poster_path || null,
      backdrop_path: detail.backdrop_path || null,
      releaseInfo: ((detail.release_date || detail.first_air_date) || '').slice(0, 4),
      imdbRating: detail.vote_average ? Number(detail.vote_average).toFixed(1) : '',
      genres: Array.isArray(detail.genres) ? detail.genres.map((g) => g.name).filter(Boolean) : [],
      description: detail.overview || '',
    };
    if (cache) cache[key] = { detail: slim, ts: Date.now() };
    return slim;
  } catch {
    return null;
  }
}

async function resolveAnimeMeta(item, expectedType, fribbMaps, cache) {
  if (!item) return null;
  const rawTitle = (item.title && (item.title.english || item.title.romaji)) || item.rawTitle || '';
  if (!rawTitle) return null;

  const entry =
    (item.id && fribbMaps && fribbMaps.byAnilist && fribbMaps.byAnilist.get(item.id)) ||
    (item.idMal && fribbMaps && fribbMaps.byMal && fribbMaps.byMal.get(item.idMal)) ||
    null;

  const imdbId = extractImdbId(entry);
  const anilistPoster = item.coverImage && (item.coverImage.extraLarge || item.coverImage.large);
  const anilistBg = item.bannerImage || null;
  const anilistScore = item.averageScore ? (item.averageScore / 10).toFixed(1) : '';
  const anilistDesc = cleanDescription(item.description);
  const anilistGenres = Array.isArray(item.genres) ? item.genres.filter(Boolean) : [];
  const tmdbType = expectedType === 'movie' ? 'movie' : 'tv';

  if (imdbId) {
    const tmdbId = extractTmdbId(entry, expectedType);
    const detail = tmdbId ? await fetchTmdbDetail(tmdbType, tmdbId, cache) : null;
    const poster = (detail && detail.poster_path ? `https://image.tmdb.org/t/p/w500${detail.poster_path}` : null) || anilistPoster;
    if (!poster) return null;

    const meta = {
      id: imdbId,
      type: expectedType,
      name: (detail && detail.name) || rawTitle,
      poster,
    };
    const background = (detail && detail.backdrop_path ? `https://image.tmdb.org/t/p/w1280${detail.backdrop_path}` : null) || anilistBg;
    if (background) meta.background = background;
    const releaseInfo = (detail && detail.releaseInfo) || (item.seasonYear ? String(item.seasonYear) : '');
    if (releaseInfo) meta.releaseInfo = releaseInfo;
    const rating = (detail && detail.imdbRating) || anilistScore;
    if (rating) meta.imdbRating = rating;
    const genres = (detail && detail.genres && detail.genres.length) ? detail.genres : anilistGenres;
    if (genres.length) meta.genres = genres;
    const description = (detail && detail.description) || anilistDesc;
    if (description) meta.description = description;
    return meta;
  }

  // Not in Fribb: fall back to TMDB search using stripped title (first english, then romaji)
  const candidates = [stripSeasonSuffix(rawTitle)];
  if (item.title && item.title.romaji && item.title.romaji !== rawTitle) {
    candidates.push(stripSeasonSuffix(item.title.romaji));
  }
  for (const q of candidates) {
    if (!q) continue;
    const m = await resolveMeta(expectedType, q, item.seasonYear || null, cache);
    if (m) {
      const out = { ...m };
      if (!out.background && anilistBg) out.background = anilistBg;
      if (!out.description && anilistDesc) out.description = anilistDesc;
      return out;
    }
  }
  return null;
}

async function buildAnimeCatalog(items, expectedType, fribbMaps, cache, limit = 60) {
  const metas = [];
  const seen = new Set();
  const batchSize = 6;
  for (let i = 0; i < items.length && metas.length < limit; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const resolved = await Promise.all(
      batch.map((it) => resolveAnimeMeta(it, expectedType, fribbMaps, cache))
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

module.exports = {
  FRIBB_URL,
  extractImdbId,
  extractTmdbId,
  cleanDescription,
  stripSeasonSuffix,
  loadFribbMaps,
  resolveAnimeMeta,
  buildAnimeCatalog,
};
