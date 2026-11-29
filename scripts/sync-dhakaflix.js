const { execSync } = require('node:child_process');
const {
  parseTitleYear,
  loadCache,
  saveCache,
  buildCatalog,
  writeCatalog,
} = require('../lib/common.js');

const MOVIE_DIRS = [
  ['http://172.16.50.14', '/DHAKA-FLIX-14/English Movies (1080p)/'],
  ['http://172.16.50.7', '/DHAKA-FLIX-7/English Movies/'],
  ['http://172.16.50.14', '/DHAKA-FLIX-14/Animation Movies (1080p)/'],
  ['http://172.16.50.7', '/DHAKA-FLIX-7/Foreign Language Movies/'],
];

const HINDI_SOUTH_DIRS = [
  ['http://172.16.50.14', '/DHAKA-FLIX-14/Hindi Movies/'],
  ['http://172.16.50.14', '/DHAKA-FLIX-14/SOUTH INDIAN MOVIES/South Movies/'],
  ['http://172.16.50.14', '/DHAKA-FLIX-14/SOUTH INDIAN MOVIES/Hindi Dubbed/'],
  ['http://172.16.50.7', '/DHAKA-FLIX-7/Kolkata Bangla Movies/'],
];

const SERIES_DIRECT_DIRS = [
  ['http://172.16.50.14', '/DHAKA-FLIX-14/KOREAN TV & WEB Series/'],
  ['http://172.16.50.10', '/DHAKA-FLIX-10/Anime & Cartoon TV Series/'],
];

function encodeHref(dir) {
  return encodeURI(dir)
    .replace(/&/g, '%26')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29');
}

async function listChildren(host, rawHref) {
  try {
    const res = await fetch(host + rawHref, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'get', items: { href: rawHref, what: 1 } }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return [];
    const j = await res.json();
    return ((j && j.items) || []).filter((it) => it.href && it.href.startsWith(rawHref) && it.href !== rawHref);
  } catch {
    return [];
  }
}

async function listNewestYearDirs(host, dir) {
  const children = await listChildren(host, encodeHref(dir));
  const yearDirs = children
    .map((it) => {
      const name = decodeURIComponent(it.href).split('/').filter(Boolean).pop() || '';
      const m = name.match(/^\(((?:19|20)\d\d)(?:\D|$)/);
      return m ? { href: it.href, year: parseInt(m[1], 10) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.year - a.year)
    .slice(0, 2);

  if (!yearDirs.length) return children;
  const lists = await Promise.all(yearDirs.map((d) => listChildren(host, d.href)));
  return lists.flat();
}

async function listSeriesAll() {
  const tvRoots = await listChildren('http://172.16.50.12', encodeHref('/DHAKA-FLIX-12/TV-WEB-Series/'));
  const tvSubLists = await Promise.all(
    tvRoots
      .filter((r) => r.href.endsWith('/'))
      .map((r) => listChildren('http://172.16.50.12', r.href))
  );
  const directLists = await Promise.all(
    SERIES_DIRECT_DIRS.map(([h, d]) => listChildren(h, encodeHref(d)))
  );
  return [...tvSubLists.flat(), ...directLists.flat()];
}

function itemsToParsed(items) {
  const sorted = [...items].sort((a, b) => (b.time || 0) - (a.time || 0));
  const out = [];
  const seen = new Set();
  for (const it of sorted) {
    const rawName = decodeURIComponent(it.href).split('/').filter(Boolean).pop() || '';
    if (!rawName || /^DHAKA-FLIX-/i.test(rawName) || /\bCollection\b/i.test(rawName)) continue;
    const p = parseTitleYear(rawName);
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

  const [movieLists, hindiSouthLists, seriesItems] = await Promise.all([
    Promise.all(MOVIE_DIRS.map(([h, d]) => listNewestYearDirs(h, d))),
    Promise.all(HINDI_SOUTH_DIRS.map(([h, d]) => listNewestYearDirs(h, d))),
    listSeriesAll(),
  ]);

  const movieItems = itemsToParsed(movieLists.flat()).slice(0, 120);
  const hindiSouthItems = itemsToParsed(hindiSouthLists.flat()).slice(0, 120);
  const seriesParsed = itemsToParsed(seriesItems).slice(0, 120);

  const [moviesMetas, hindiSouthMetas, seriesMetas] = await Promise.all([
    buildCatalog(movieItems, 'movie', cache, 60),
    buildCatalog(hindiSouthItems, 'movie', cache, 60),
    buildCatalog(seriesParsed, 'series', cache, 60),
  ]);

  writeCatalog('movie', 'dhakaflix-movies', moviesMetas);
  writeCatalog('movie', 'dhakaflix-hindi-south', hindiSouthMetas);
  writeCatalog('series', 'dhakaflix-series', seriesMetas);
  saveCache(cache);

  console.log(
    `DhakaFlix synced in ${((Date.now() - t0) / 1000).toFixed(1)}s:`,
    `movies=${moviesMetas.length}`,
    `hindi-south=${hindiSouthMetas.length}`,
    `series=${seriesMetas.length}`
  );

  if (process.argv.includes('--push')) {
    const status = execSync('git status --porcelain catalog data/tmdb-cache.json', { encoding: 'utf8' }).trim();
    if (status) {
      execSync('git add catalog data/tmdb-cache.json', { stdio: 'inherit' });
      execSync('git commit -m "chore: sync dhakaflix catalogs"', { stdio: 'inherit' });
      execSync('git pull --rebase --autostash', { stdio: 'inherit' });
      execSync('git push', { stdio: 'inherit' });
    } else {
      console.log('No catalog changes to push.');
    }
  }
})().catch((err) => {
  console.error('sync-dhakaflix failed:', err);
  process.exit(1);
});
