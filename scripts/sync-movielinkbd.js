const {
  parseTitleYear,
  parseMlbdCards,
  loadCache,
  saveCache,
  buildCatalog,
  writeCatalog,
} = require('../lib/common.js');

const MIRRORS = ['https://movielinkbd.tv', 'https://movielinkbd.one', 'https://movielinkbd.shop'];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

async function fetchWithMirrors(pagePath) {
  for (const origin of MIRRORS) {
    try {
      const res = await fetch(origin + pagePath, {
        headers: { 'User-Agent': UA, Referer: origin + '/' },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) continue;
      const html = await res.text();
      if (html.length > 500 && !/cf-turnstile|Just a moment\.\.\./i.test(html)) {
        return parseMlbdCards(html);
      }
    } catch {}
  }
  return [];
}

function roundRobin(lists) {
  const out = [];
  const maxLen = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < maxLen; i++) {
    for (const l of lists) {
      if (i < l.length) out.push(l[i]);
    }
  }
  return out;
}

function toParsed(cards) {
  const out = [];
  const seen = new Set();
  for (const c of cards) {
    const p = parseTitleYear(c.title);
    if (!p.title || p.title.length < 2) continue;
    const key = `${p.title.toLowerCase()}|${p.year || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

(async () => {
  const t0 = Date.now();
  const cache = loadCache();

  const [home, typeMovies, typeMovies2, typeSeries, typeSeries2, drama, bangla, bollywood, hindiDub] =
    await Promise.all([
      fetchWithMirrors('/'),
      fetchWithMirrors('/type/movies'),
      fetchWithMirrors('/type/movies?page=2'),
      fetchWithMirrors('/type/series'),
      fetchWithMirrors('/type/series?page=2'),
      fetchWithMirrors('/drama'),
      fetchWithMirrors('/language/bangla'),
      fetchWithMirrors('/bollywood'),
      fetchWithMirrors('/language/hindi-dubbed'),
    ]);

  const movieCards = [...home, ...typeMovies, ...typeMovies2].filter((c) => c.kind === 'movie');
  const seriesCards = [...home, ...typeSeries, ...typeSeries2, ...drama].filter((c) => c.kind !== 'movie');
  const regionalCards = roundRobin([bangla, bollywood, hindiDub]).filter((c) => c.kind === 'movie');

  const [moviesMetas, seriesMetas, regionalMetas] = await Promise.all([
    buildCatalog(toParsed(movieCards).slice(0, 120), 'movie', cache, 60),
    buildCatalog(toParsed(seriesCards).slice(0, 120), 'series', cache, 60),
    buildCatalog(toParsed(regionalCards).slice(0, 120), 'movie', cache, 60),
  ]);

  writeCatalog('movie', 'movielinkbd-movies', moviesMetas);
  writeCatalog('series', 'movielinkbd-series', seriesMetas);
  writeCatalog('movie', 'movielinkbd-bangla-hindi', regionalMetas);
  saveCache(cache);

  console.log(
    `MovieLinkBD synced in ${((Date.now() - t0) / 1000).toFixed(1)}s:`,
    `movies=${moviesMetas.length}`,
    `series=${seriesMetas.length}`,
    `bangla-hindi=${regionalMetas.length}`
  );
})().catch((err) => {
  console.error('sync-movielinkbd failed:', err);
  process.exit(1);
});
