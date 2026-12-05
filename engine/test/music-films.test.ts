import { describe, expect, it } from 'vitest';
import type { JsonResponse, Transport } from '../src/http.ts';
import { refreshFilms } from '../src/music/films.ts';
import { pickAlbum, titleVariants, type AlbumCandidate } from '../src/music/sources/jiosaavn.ts';
import { TmdbAuthError } from '../src/music/sources/tmdb.ts';
import { filmsFor, filmYearStats, tracklistFor } from '../src/music/store.ts';
import { Store } from '../src/store.ts';

const NOW = '2026-12-04T20:00:00.000Z';

const album = (o: Partial<AlbumCandidate> & { music?: string; songs?: number }): AlbumCandidate =>
  ({ id: o.id ?? 'a1', title: o.title ?? 'Ghost', year: o.year ?? '2012', language: o.language ?? 'hindi', more_info: { music: o.music ?? 'Shamir Tandon', song_count: String(o.songs ?? 5) } }) as AlbumCandidate;

describe('JioSaavn acceptance rule', () => {
  const ghost2012 = { title: 'Ghost', year: 2012, composers: ['Shamir Tandon'] };

  it('accepts an album whose composer matches a TMDB music credit', () => {
    expect(pickAlbum(ghost2012, 'hindi', [album({})])).toMatchObject({ verification: 'composer_match', album: { id: 'a1' } });
  });

  it('rejects a same-title album by another composer (Ghost 2019 for Ghost 2012)', () => {
    expect(pickAlbum(ghost2012, 'hindi', [album({ id: 'g19', year: '2019', music: 'Sanjeev Darshan' })])).toEqual({ verification: 'rejected' });
  });

  it('tolerates an album dated a year early when the composer matches, preferring the closest year', () => {
    const r = pickAlbum(ghost2012, 'hindi', [album({ id: 'early', year: '2011' }), album({ id: 'exact', year: '2012' })]);
    expect(r.album?.id).toBe('exact');
    expect(pickAlbum(ghost2012, 'hindi', [album({ id: 'early', year: '2011' })]).album?.id).toBe('early');
    expect(pickAlbum(ghost2012, 'hindi', [album({ id: 'old', year: '2010' })]).verification).toBe('rejected');
  });

  it('without a TMDB composer, accepts only an album dated exactly the release year', () => {
    const noCredit = { title: 'Ghost', year: 2012, composers: [] };
    expect(pickAlbum(noCredit, 'hindi', [album({ year: '2012', music: 'Anyone' })]).verification).toBe('exact_year');
    expect(pickAlbum(noCredit, 'hindi', [album({ year: '2011', music: 'Anyone' })]).verification).toBe('rejected');
  });

  it('needs the right language, at least 3 songs, and a matching title (suffixed names only near the year)', () => {
    expect(pickAlbum(ghost2012, 'hindi', [album({ language: 'tamil' })]).verification).toBe('rejected');
    expect(pickAlbum(ghost2012, 'hindi', [album({ songs: 2 })]).verification).toBe('rejected');
    expect(pickAlbum(ghost2012, 'hindi', [album({ title: 'Ghost Rider' })]).verification).toBe('composer_match'); // suffixed, same year
    expect(pickAlbum(ghost2012, 'hindi', [album({ title: 'Ghostbusters' })]).verification).toBe('rejected');
    expect(pickAlbum(ghost2012, 'hindi', []).verification).toBe('not_found');
  });

  it('treats a null composer field as no credit instead of failing (JioSaavn sends nulls)', () => {
    const nullMusic = { ...album({}), more_info: { music: null, song_count: '5' } } as unknown as AlbumCandidate;
    expect(pickAlbum(ghost2012, 'hindi', [nullMusic]).verification).toBe('rejected');
    expect(pickAlbum({ ...ghost2012, composers: [] }, 'hindi', [nullMusic]).verification).toBe('exact_year');
  });

  it('searches the title, the original title and the parts of a colon title', () => {
    expect(titleVariants({ title: 'OMG: Oh My God!', originalTitle: 'ओह माय गॉड', year: 2012, composers: [] })).toEqual(['OMG: Oh My God!', 'OMG', 'Oh My God!']);
  });
});

/** Fake TMDB + JioSaavn. */
function fakes(o: { films?: { id: number; title: string; date: string; composers: string[] }[]; tmdbStatus?: number; saavnDown?: boolean; albums?: Record<string, AlbumCandidate[]> } = {}) {
  const films = o.films ?? [
    { id: 1, title: 'Ghost', date: '2012-10-12', composers: ['Shamir Tandon'] },
    { id: 2, title: 'Nameless', date: '2012-03-01', composers: [] },
    { id: 3, title: 'Undated', date: '', composers: [] },
  ];
  const requests: URL[] = [];
  const tmdb: Transport = async (url): Promise<JsonResponse> => {
    requests.push(url);
    if (o.tmdbStatus) return { status: o.tmdbStatus, body: {} };
    if (url.pathname.endsWith('/discover/movie')) {
      return { status: 200, body: { page: 1, total_pages: 1, results: films.map((f) => ({ id: f.id, title: f.title, original_title: f.title, release_date: f.date, popularity: 10 - f.id })) } };
    }
    const id = Number(url.pathname.split('/').at(-2));
    const f = films.find((x) => x.id === id)!;
    return { status: 200, body: { crew: [...f.composers.map((name) => ({ name, job: 'Original Music Composer' })), { name: 'Editor Person', job: 'Editor' }] } };
  };
  const albums = o.albums ?? { Ghost: [album({ id: 'ghost-2012' })] };
  const saavn: Transport = async (url): Promise<JsonResponse> => {
    requests.push(url);
    if (o.saavnDown) return { status: 503, body: {} };
    const q = url.searchParams;
    if (q.get('__call') === 'search.getAlbumResults') {
      // A real-world shape: null fields on an unrelated result must not break parsing.
      return { status: 200, body: { results: [...(albums[q.get('q')!] ?? []), { id: 'junk', title: 'Other', year: null, language: null, more_info: { music: null, song_count: null } }] } };
    }
    return { status: 200, body: { title: 'Ghost', list: [{ id: 's1', title: 'Tu Kya Jaane', subtitle: 'Singer A', more_info: { duration: '245' } }, { id: 's2', title: 'Mujhe Teri &amp; Zaroorat', subtitle: '', more_info: { duration: '300' } }] } };
  };
  return { tmdb, saavn, requests };
}

const refresh = (store: Store, f: ReturnType<typeof fakes>, now = NOW) =>
  refreshFilms({ store, tmdb: f.tmdb, saavn: f.saavn, language: 'hindi', tmdbLanguage: 'hi', year: 2012, now: () => now, saavnPauseMs: 0 });

describe('films step', () => {
  it('stores dated films with music credits and composer-verified track lists', async () => {
    const store = new Store(':memory:');
    const r = await refresh(store, fakes());
    expect(r).toMatchObject({ films: 2, filmsFromStore: false, issues: [], tracklists: { fetched: 2, composer_match: 1, rejected: 1 } });
    expect(filmsFor(store, 'hindi', 2012).map((f) => [f.title, f.releaseDate, f.composers])).toEqual([['Ghost', '2012-10-12', ['Shamir Tandon']], ['Nameless', '2012-03-01', []]]);
    expect(tracklistFor(store, 'hindi', 1)).toMatchObject({
      source: 'jiosaavn', sourceRef: 'ghost-2012', verification: 'composer_match',
      tracks: [{ title: 'Tu Kya Jaane', singers: 'Singer A', durationSeconds: 245 }, { title: 'Mujhe Teri & Zaroorat' }],
    });
    expect(tracklistFor(store, 'hindi', 2)).toMatchObject({ source: 'none', verification: 'rejected', tracks: [] });
    expect(filmYearStats(store)).toEqual([{ language: 'hindi', year: 2012, films: 2, withComposer: 1, verifiedTracklists: 1, fetchedAt: NOW }]);
  });

  it('keeps verified track lists for good and retries a film without one only after 30 days', async () => {
    const store = new Store(':memory:');
    await refresh(store, fakes());
    const soon = fakes();
    const r1 = await refresh(store, soon, '2026-12-20T00:00:00.000Z');
    expect(r1.tracklists).toMatchObject({ kept: 2, fetched: 0 });
    expect(soon.requests.some((u) => u.hostname.includes('jiosaavn'))).toBe(false);
    const later = fakes({ albums: { Ghost: [album({ id: 'ghost-2012' })], Nameless: [album({ id: 'n', title: 'Nameless', music: 'X' })] } });
    const r2 = await refresh(store, later, '2027-01-10T00:00:00.000Z');
    expect(r2.tracklists).toMatchObject({ kept: 1, fetched: 1, exact_year: 1 });
  });

  it('keeps the last stored film list when TMDB fails, and needs the user on a rejected token', async () => {
    const store = new Store(':memory:');
    await refresh(store, fakes());
    const r = await refresh(store, fakes({ tmdbStatus: 503 }));
    expect(r).toMatchObject({ films: 2, filmsFromStore: true });
    expect(r.issues[0]).toMatch(/TMDB failed .*using 2 stored film/);
    await expect(refresh(store, fakes({ tmdbStatus: 401 }))).rejects.toBeInstanceOf(TmdbAuthError);
    expect(filmsFor(store, 'hindi', 2012)).toHaveLength(2);
  }, 30_000);

  it('a JioSaavn outage keeps stored track lists, reports the films, and retries them next run', async () => {
    const store = new Store(':memory:');
    const r = await refresh(store, fakes({ saavnDown: true }));
    expect(r.tracklists).toMatchObject({ fetched: 0, errors: 2 });
    expect(r.issues).toEqual(['JioSaavn errors for 2 film(s); they are retried next run']);
    expect(tracklistFor(store, 'hindi', 1)).toBeUndefined();
    expect((await refresh(store, fakes())).tracklists).toMatchObject({ fetched: 2, composer_match: 1 });
  }, 30_000);

  it('a complete TMDB listing drops films no longer released that year', async () => {
    const store = new Store(':memory:');
    await refresh(store, fakes());
    await refresh(store, fakes({ films: [{ id: 1, title: 'Ghost', date: '2012-10-12', composers: ['Shamir Tandon'] }] }));
    expect(filmsFor(store, 'hindi', 2012).map((f) => f.tmdbId)).toEqual([1]);
  });
});

describe('TMDB alternative titles', () => {
  it('keeps Latin-script names that differ from the main title', async () => {
    const { usableAltTitles } = await import('../src/music/sources/tmdb.ts');
    expect(usableAltTitles('(Tillu)²', ['Tillu Square', 'టిల్లు స్క్వేర్', 'tillu square', 'Tillu', 'DJ'])).toEqual(['Tillu Square']);
  });
});
