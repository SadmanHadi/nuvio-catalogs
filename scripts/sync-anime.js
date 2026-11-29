const { loadCache, saveCache, writeCatalog } = require('../lib/common.js');
const { loadFribbMaps, buildAnimeCatalog } = require('../lib/anime.js');

const ANILIST_URL = 'https://graphql.anilist.co';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const MEDIA_FIELDS = `
  id
  idMal
  format
  title { english romaji }
  seasonYear
  averageScore
  genres
  description(asHtml: false)
  coverImage { extraLarge }
  bannerImage
`;

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function anilistQuery(query, variables) {
  const res = await fetch(ANILIST_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': UA },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`AniList HTTP ${res.status}`);
  const j = await res.json();
  if (j.errors && !j.data) throw new Error(j.errors[0].message || 'AniList error');
  return j.data;
}

async function fetchKuroiruItems() {
  const [trend, featured] = await Promise.all([
    fetchJson('https://kuroiru.co/data/public/quick/trendtoday.json').catch(() => []),
    fetchJson('https://kuroiru.co/data/public/featuredlist.json').catch(() => []),
  ]);

  const seenMal = new Set();
  const ordered = [];
  for (const raw of [...trend, ...featured]) {
    if (!raw || !raw.malid || seenMal.has(raw.malid)) continue;
    seenMal.add(raw.malid);
    ordered.push(raw);
  }
  if (!ordered.length) return [];

  const malIds = ordered.map((x) => x.malid);
  const byMal = new Map();
  for (let i = 0; i < malIds.length; i += 50) {
    const chunk = malIds.slice(i, i + 50);
    const data = await anilistQuery(
      `query ($ids: [Int]) { Page(page: 1, perPage: 50) { media(idMal_in: $ids, type: ANIME, isAdult: false) { ${MEDIA_FIELDS} } } }`,
      { ids: chunk }
    ).catch(() => null);
    const list = (data && data.Page && data.Page.media) || [];
    for (const m of list) {
      if (m.idMal) byMal.set(m.idMal, m);
    }
  }

  return ordered
    .map((k) => {
      const m = byMal.get(k.malid);
      if (m) return m;
      return { idMal: k.malid, title: { english: k.title }, rawTitle: k.title };
    })
    .filter((m) => m.format !== 'MOVIE');
}

async function fetchAniListFeeds() {
  const query = `query {
    trending1: Page(page: 1, perPage: 50) { media(type: ANIME, format_in: [TV, TV_SHORT, ONA], sort: TRENDING_DESC, isAdult: false) { ${MEDIA_FIELDS} } }
    trending2: Page(page: 2, perPage: 50) { media(type: ANIME, format_in: [TV, TV_SHORT, ONA], sort: TRENDING_DESC, isAdult: false) { ${MEDIA_FIELDS} } }
    airing1: Page(page: 1, perPage: 50) { media(type: ANIME, format_in: [TV, TV_SHORT, ONA], status: RELEASING, sort: POPULARITY_DESC, isAdult: false) { ${MEDIA_FIELDS} } }
    airing2: Page(page: 2, perPage: 50) { media(type: ANIME, format_in: [TV, TV_SHORT, ONA], status: RELEASING, sort: POPULARITY_DESC, isAdult: false) { ${MEDIA_FIELDS} } }
    movies1: Page(page: 1, perPage: 50) { media(type: ANIME, format: MOVIE, sort: TRENDING_DESC, isAdult: false) { ${MEDIA_FIELDS} } }
    movies2: Page(page: 2, perPage: 50) { media(type: ANIME, format: MOVIE, sort: TRENDING_DESC, isAdult: false) { ${MEDIA_FIELDS} } }
  }`;
  const d = await anilistQuery(query, {});
  return {
    trending: [...((d.trending1 && d.trending1.media) || []), ...((d.trending2 && d.trending2.media) || [])],
    airing: [...((d.airing1 && d.airing1.media) || []), ...((d.airing2 && d.airing2.media) || [])],
    movies: [...((d.movies1 && d.movies1.media) || []), ...((d.movies2 && d.movies2.media) || [])],
  };
}

(async () => {
  const t0 = Date.now();
  const cache = loadCache();
  const [fribbMaps, kuroiruItems, feeds] = await Promise.all([
    loadFribbMaps(),
    fetchKuroiruItems(),
    fetchAniListFeeds(),
  ]);

  const [kuroiruMetas, trendingMetas, airingMetas, movieMetas] = await Promise.all([
    buildAnimeCatalog(kuroiruItems, 'series', fribbMaps, cache, 60),
    buildAnimeCatalog(feeds.trending, 'series', fribbMaps, cache, 60),
    buildAnimeCatalog(feeds.airing, 'series', fribbMaps, cache, 60),
    buildAnimeCatalog(feeds.movies, 'movie', fribbMaps, cache, 60),
  ]);

  writeCatalog('series', 'kuroiru-trending', kuroiruMetas);
  writeCatalog('series', 'anime-trending', trendingMetas);
  writeCatalog('series', 'anime-airing', airingMetas);
  writeCatalog('movie', 'anime-movies', movieMetas);
  saveCache(cache);

  console.log(
    `Anime synced in ${((Date.now() - t0) / 1000).toFixed(1)}s:`,
    `kuroiru=${kuroiruMetas.length}`,
    `trending=${trendingMetas.length}`,
    `airing=${airingMetas.length}`,
    `movies=${movieMetas.length}`
  );
})().catch((err) => {
  console.error('sync-anime failed:', err);
  process.exit(1);
});
