const test = require('node:test');
const assert = require('node:assert');
const {
  extractImdbId,
  extractTmdbId,
  cleanDescription,
  stripSeasonSuffix,
  resolveAnimeMeta,
  buildAnimeCatalog,
} = require('../lib/anime.js');

test('extractImdbId handles string, array, and missing/invalid', () => {
  assert.strictEqual(extractImdbId({ imdb_id: 'tt0286390' }), 'tt0286390');
  assert.strictEqual(extractImdbId({ imdb_id: ['tt0286390', 'tt9999999'] }), 'tt0286390');
  assert.strictEqual(extractImdbId({ imdb_id: ['bad', 'tt1234567'] }), 'tt1234567');
  assert.strictEqual(extractImdbId({ imdb_id: 'bad' }), null);
  assert.strictEqual(extractImdbId({}), null);
  assert.strictEqual(extractImdbId(null), null);
});

test('extractTmdbId handles object, number, and missing', () => {
  assert.strictEqual(extractTmdbId({ themoviedb_id: { tv: 26209 } }, 'series'), 26209);
  assert.strictEqual(extractTmdbId({ themoviedb_id: { movie: 12345 } }, 'movie'), 12345);
  assert.strictEqual(extractTmdbId({ themoviedb_id: 26209 }, 'series'), 26209);
  assert.strictEqual(extractTmdbId({ themoviedb_id: { movie: 123 } }, 'series'), null);
  assert.strictEqual(extractTmdbId({}, 'series'), null);
});

test('cleanDescription strips HTML, collapses spaces, trims (Source: ...)', () => {
  assert.strictEqual(
    cleanDescription('Hello<br><br> <i>World</i>!  (Source: AniList)'),
    'Hello World!'
  );
  assert.strictEqual(cleanDescription('Plain text\n\nhere.'), 'Plain text here.');
  assert.strictEqual(cleanDescription(''), '');
});

test('stripSeasonSuffix strips Season N, Nth Season, Part N', () => {
  assert.strictEqual(stripSeasonSuffix('Black Clover Season 2'), 'Black Clover');
  assert.strictEqual(stripSeasonSuffix('The Apothecary Diaries 2nd Season'), 'The Apothecary Diaries');
  assert.strictEqual(stripSeasonSuffix('Attack on Titan Part 2'), 'Attack on Titan');
  assert.strictEqual(stripSeasonSuffix('Fool Night'), 'Fool Night');
});

test('resolveAnimeMeta uses Fribb + TMDB + AniList artwork fallback, and falls back to resolveMeta when absent from Fribb', async () => {
  const origFetch = global.fetch;
  global.fetch = async (url) => {
    if (url.includes('/tv/26209?')) {
      return {
        ok: true,
        json: async () => ({
          id: 26209,
          name: 'Crest of the Stars',
          first_air_date: '1999-01-03',
          poster_path: null,
          backdrop_path: '/tmdb_bg.jpg',
          vote_average: 7.5,
          genres: [{ name: 'Animation' }, { name: 'Sci-Fi & Fantasy' }],
          overview: 'TMDB overview.',
        }),
      };
    }
    if (url.includes('/search/tv') && url.includes('Black%20Clover')) {
      return {
        ok: true,
        json: async () => ({
          results: [{
            id: 73223,
            name: 'Black Clover',
            first_air_date: '2017-10-03',
            poster_path: '/bc_poster.jpg',
            backdrop_path: null,
            vote_average: 8.5,
            genre_ids: [16, 10759],
            overview: 'Asta magic.',
          }],
        }),
      };
    }
    if (url.includes('/tv/73223/external_ids')) {
      return { ok: true, json: async () => ({ imdb_id: 'tt7441658' }) };
    }
    throw new Error('unexpected fetch: ' + url);
  };

  try {
    const fribbMaps = {
      byAnilist: new Map([
        [290, { imdb_id: ['tt0286390'], themoviedb_id: { tv: 26209 } }],
        [999, { imdb_id: 'tt1111111' }],
      ]),
      byMal: new Map(),
    };
    const cache = {};

    // 1. Fribb + TMDB detail (missing TMDB poster -> AniList coverImage fallback, keeps TMDB backdrop)
    const m1 = await resolveAnimeMeta({
      id: 290,
      idMal: 290,
      title: { english: 'Crest of the Stars', romaji: 'Seikai no Monshou' },
      seasonYear: 1999,
      averageScore: 76,
      genres: ['Action', 'Sci-Fi'],
      description: 'Space opera.<br>(Source: MAL)',
      coverImage: { extraLarge: 'https://s4.anilist.co/crest.jpg' },
      bannerImage: 'https://s4.anilist.co/crest_banner.jpg',
    }, 'series', fribbMaps, cache);

    assert.deepStrictEqual(m1, {
      id: 'tt0286390',
      type: 'series',
      name: 'Crest of the Stars',
      poster: 'https://s4.anilist.co/crest.jpg',
      background: 'https://image.tmdb.org/t/p/w1280/tmdb_bg.jpg',
      releaseInfo: '1999',
      imdbRating: '7.5',
      genres: ['Animation', 'Sci-Fi & Fantasy'],
      description: 'TMDB overview.',
    });

    // 2. Fribb with NO themoviedb_id -> uses AniList cover/banner/score/genres/description
    const m2 = await resolveAnimeMeta({
      id: 999,
      title: { english: 'No TMDB Show' },
      seasonYear: 2026,
      averageScore: 84,
      genres: ['Drama'],
      description: '<i>Cool</i> show. (Source: AniList)',
      coverImage: { extraLarge: 'https://s4.anilist.co/no_tmdb.jpg' },
      bannerImage: 'https://s4.anilist.co/no_tmdb_banner.jpg',
    }, 'series', fribbMaps, cache);

    assert.deepStrictEqual(m2, {
      id: 'tt1111111',
      type: 'series',
      name: 'No TMDB Show',
      poster: 'https://s4.anilist.co/no_tmdb.jpg',
      background: 'https://s4.anilist.co/no_tmdb_banner.jpg',
      releaseInfo: '2026',
      imdbRating: '8.4',
      genres: ['Drama'],
      description: 'Cool show.',
    });

    // 3. Not in Fribb -> stripSeasonSuffix + resolveMeta + AniList banner fallback
    const m3 = await resolveAnimeMeta({
      id: 195604,
      idMal: 61967,
      title: { english: 'Black Clover Season 2', romaji: 'Black Clover 2' },
      seasonYear: 2026,
      coverImage: { extraLarge: 'https://s4.anilist.co/bc2.jpg' },
      bannerImage: 'https://s4.anilist.co/bc2_banner.jpg',
    }, 'series', fribbMaps, cache);

    assert.deepStrictEqual(m3, {
      id: 'tt7441658',
      type: 'series',
      name: 'Black Clover',
      poster: 'https://image.tmdb.org/t/p/w500/bc_poster.jpg',
      background: 'https://s4.anilist.co/bc2_banner.jpg',
      releaseInfo: '2017',
      imdbRating: '8.5',
      genres: ['Animation', 'Action & Adventure'],
      description: 'Asta magic.',
    });

    // 4. Missing IMDb and missing poster -> null
    const m4 = await resolveAnimeMeta({
      id: 999999,
      title: { english: 'Nothing' },
    }, 'series', { byAnilist: new Map([[999999, { imdb_id: 'tt2222222' }]]), byMal: new Map() }, cache);
    assert.strictEqual(m4, null);
  } finally {
    global.fetch = origFetch;
  }
});

test('buildAnimeCatalog dedupes parent IMDb ID across multiple seasons and respects limit', async () => {
  const fribbMaps = {
    byAnilist: new Map([
      [1, { imdb_id: 'tt0988824' }],
      [2, { imdb_id: 'tt0988824' }],
      [3, { imdb_id: 'tt2560140' }],
      [4, { imdb_id: 'tt5311514' }],
    ]),
    byMal: new Map(),
  };
  const metas = await buildAnimeCatalog([
    { id: 1, title: { english: 'Show S1' }, coverImage: { extraLarge: 'https://a/1.jpg' } },
    { id: 2, title: { english: 'Show S2' }, coverImage: { extraLarge: 'https://a/2.jpg' } },
    { id: 3, title: { english: 'Other Show' }, coverImage: { extraLarge: 'https://a/3.jpg' } },
    { id: 4, title: { english: 'Third Show' }, coverImage: { extraLarge: 'https://a/4.jpg' } },
  ], 'series', fribbMaps, {}, 2);
  assert.strictEqual(metas.length, 2);
  assert.deepStrictEqual(metas.map((m) => m.id), ['tt0988824', 'tt2560140']);
});
