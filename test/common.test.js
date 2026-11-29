const test = require('node:test');
const assert = require('node:assert');
const {
  parseTitleYear,
  parseMlbdCards,
  resolveMeta,
  buildCatalog,
} = require('../lib/common.js');

test('parseTitleYear parses DhakaFlix and MovieLinkBD titles cleanly', () => {
  assert.deepStrictEqual(parseTitleYear('Resident Evil (2026) 1080p AMZN [Dual Audio]'), { title: 'Resident Evil', year: 2026 });
  assert.deepStrictEqual(parseTitleYear('3 Body Problem (TV Series 2024– ) 1080p [Dual Audio]'), { title: '3 Body Problem', year: 2024 });
  assert.deepStrictEqual(parseTitleYear('11.22.63 (TV Mini Series 2016) 1080p'), { title: '11.22.63', year: 2016 });
  assert.deepStrictEqual(parseTitleYear('Drishyam: The Conclusion (2026) Full HD - Drishyam 3'), { title: 'Drishyam: The Conclusion', year: 2026 });
  assert.deepStrictEqual(parseTitleYear('Breaking Bad - S05 Completed [ORG Hindi Dubbed]'), { title: 'Breaking Bad', year: null });
  assert.deepStrictEqual(parseTitleYear('[S02 Ep01-09 Added] Squid Game (2024)'), { title: 'Squid Game', year: 2024 });
  assert.deepStrictEqual(parseTitleYear('038. The Matrix (1999) 1080p'), { title: 'The Matrix', year: 1999 });
  assert.deepStrictEqual(parseTitleYear('Bachelor Point (2026) S05 [Ep 135-140 Completed]'), { title: 'Bachelor Point', year: 2026 });
  assert.deepStrictEqual(parseTitleYear('Drishyam-The Conclusion (2026) 1080p'), { title: 'Drishyam The Conclusion', year: 2026 });
});

test('parseMlbdCards extracts valid cards and ignores JS templates / duplicates', () => {
  const html = `
    <a data-mlbd-click-ad="movie-card" href="'+esc(it.href)+'"><img alt="Netflix" /></a>
    <a data-mlbd-click-ad="movie-card" href="/movie/mKs_1"><img alt="Inception (2010)" /></a>
    <a data-mlbd-click-ad="movie-card" href="/movie/mKs_1"><img alt="Inception (2010)" /></a>
    <a data-mlbd-click-ad="movie-card" href="/series/mKs_2"><img alt="Sword &amp; Silence (2026) S01" /></a>
    <a data-mlbd-click-ad="movie-card" href="/drama/mKs_3"><img alt="Oh! My Guard (2026) S01" /></a>
  `;
  assert.deepStrictEqual(parseMlbdCards(html), [
    { href: '/movie/mKs_1', title: 'Inception (2010)', kind: 'movie' },
    { href: '/series/mKs_2', title: 'Sword & Silence (2026) S01', kind: 'series' },
    { href: '/drama/mKs_3', title: 'Oh! My Guard (2026) S01', kind: 'drama' },
  ]);
});

test('resolveMeta returns rich Stremio meta, hits cache on repeat, rejects incomplete/mismatched hits', async () => {
  const origFetch = global.fetch;
  let fetchCount = 0;
  global.fetch = async (url) => {
    fetchCount++;
    if (url.includes('/search/movie') && url.includes('Inception')) {
      return {
        ok: true,
        json: async () => ({
          results: [{
            id: 27205,
            title: 'Inception',
            release_date: '2010-07-16',
            poster_path: '/poster.jpg',
            backdrop_path: '/backdrop.jpg',
            vote_average: 8.37,
            genre_ids: [28, 878],
            overview: 'Dream heist.',
          }],
        }),
      };
    }
    if (url.includes('/movie/27205/external_ids')) {
      return { ok: true, json: async () => ({ imdb_id: 'tt1375666' }) };
    }
    if (url.includes('/search/movie') && url.includes('NoPoster')) {
      return {
        ok: true,
        json: async () => ({
          results: [{ id: 1, title: 'NoPoster', release_date: '2024-01-01', poster_path: null }],
        }),
      };
    }
    if (url.includes('/search/movie') && url.includes('TotallyWrong')) {
      return {
        ok: true,
        json: async () => ({
          results: [{ id: 2, title: 'Unrelated Film', release_date: '2024-01-01', poster_path: '/p.jpg' }],
        }),
      };
    }
    throw new Error('unexpected fetch: ' + url);
  };

  try {
    const cache = {};
    const m1 = await resolveMeta('movie', 'Inception', 2010, cache);
    assert.deepStrictEqual(m1, {
      id: 'tt1375666',
      type: 'movie',
      name: 'Inception',
      poster: 'https://image.tmdb.org/t/p/w500/poster.jpg',
      background: 'https://image.tmdb.org/t/p/w1280/backdrop.jpg',
      releaseInfo: '2010',
      imdbRating: '8.4',
      genres: ['Action', 'Science Fiction'],
      description: 'Dream heist.',
    });
    const callsAfterFirst = fetchCount;
    const m2 = await resolveMeta('movie', 'Inception', 2010, cache);
    assert.deepStrictEqual(m2, m1);
    assert.strictEqual(fetchCount, callsAfterFirst);

    assert.strictEqual(await resolveMeta('movie', 'NoPoster', 2024, cache), null);
    assert.strictEqual(await resolveMeta('movie', 'TotallyWrong', 2024, cache), null);
  } finally {
    global.fetch = origFetch;
  }
});

test('buildCatalog dedupes by IMDb id and respects limit', async () => {
  const cache = {
    'series|breaking bad|2008': {
      meta: { id: 'tt0903747', type: 'series', name: 'Breaking Bad', poster: 'https://image.tmdb.org/t/p/w500/bb.jpg' },
      ts: Date.now(),
    },
    'series|breaking bad|2013': {
      meta: { id: 'tt0903747', type: 'series', name: 'Breaking Bad', poster: 'https://image.tmdb.org/t/p/w500/bb.jpg' },
      ts: Date.now(),
    },
    'series|squid game|2021': {
      meta: { id: 'tt10919420', type: 'series', name: 'Squid Game', poster: 'https://image.tmdb.org/t/p/w500/sg.jpg' },
      ts: Date.now(),
    },
    'series|dark|2017': {
      meta: { id: 'tt5753856', type: 'series', name: 'Dark', poster: 'https://image.tmdb.org/t/p/w500/dk.jpg' },
      ts: Date.now(),
    },
  };
  const metas = await buildCatalog([
    { title: 'Breaking Bad', year: 2008 },
    { title: 'Breaking Bad', year: 2013 },
    { title: 'Squid Game', year: 2021 },
    { title: 'Dark', year: 2017 },
  ], 'series', cache, 2);
  assert.strictEqual(metas.length, 2);
  assert.deepStrictEqual(metas.map((m) => m.id), ['tt0903747', 'tt10919420']);
});
