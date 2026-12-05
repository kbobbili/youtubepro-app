import { describe, expect, it } from 'vitest';
import { creditsIndex, refreshCredits } from '../src/music/credits.ts';
import { replaceFilms, saveTracklist, tracklistFor } from '../src/music/store.ts';
import { Store } from '../src/store.ts';
import type { Transport } from '../src/http.ts';

const AT = '2026-12-05T00:00:00.000Z';
const artists = (singers: [string, string][], music: [string, string][] = [['1', 'Pritam']]) => [
  ...music.map(([id, name]) => ({ id, name, role: 'music' })),
  ...singers.map(([id, name]) => ({ id, name, role: 'singer' })),
  { id: '9', name: 'Amitabh Bhattacharya', role: 'lyricist' },
  { id: '8', name: 'Ranbir Kapoor', role: 'starring' },
];

function seed(): Store {
  const store = new Store(':memory:');
  replaceFilms(store, 'hindi', 2012, [
    { tmdbId: 1, title: 'Barfi!', originalTitle: null, releaseDate: '2012-09-14', year: 2012, composers: ['Pritam'], popularity: 2 },
    { tmdbId: 2, title: 'Joker', originalTitle: null, releaseDate: '2012-08-31', year: 2012, composers: ['G. V. Prakash Kumar', 'Gaurav Dagaonkar'], popularity: 1 },
  ], AT);
  saveTracklist(store, {
    language: 'hindi', tmdbId: 1, source: 'jiosaavn', sourceRef: 'alb1', verification: 'composer_match', detail: { label: 'T-Series' }, fetchedAt: AT,
    tracks: [
      { title: 'Ala Barfi!', singers: 'Mohit Chauhan - Barfi', durationSeconds: 200, artists: artists([['2', 'Mohit Chauhan']]) },
      { title: 'Phir Le Aya Dil (Reprise)', singers: 'Arijit Singh - Barfi', durationSeconds: 200, artists: artists([['3', 'Arijit Singh']]) },
      { title: 'Kyon', singers: 'Papon, Sunidhi', durationSeconds: 200, artists: artists([['4', 'Papon'], ['5', 'Sunidhi Chauhan']], []) },
    ],
  });
  return store;
}

describe('music song credits', () => {
  it('joins a song to its verified track by name: singers, music director and lyricist with stable JioSaavn IDs', () => {
    const store = seed();
    const c = creditsIndex(store, 'hindi', [
      { key: 'a', tmdbId: 1, song: 'Ala Barfi!' },
      { key: 'b', tmdbId: 1, song: 'Phir Le Aya Dil' }, // track carries a "(Reprise)" qualifier
      { key: 'c', tmdbId: 1, song: 'Kyon' }, // track without a music credit: TMDB film composer fills in
      { key: 'd', tmdbId: 1, song: 'Not On The Album' },
      { key: 'e', tmdbId: 2, song: 'Any' }, // no track list: film-level composers only
    ]);
    expect(c.get('a')).toEqual({
      singers: [{ id: 'saavn:2', name: 'Mohit Chauhan' }], composers: [{ id: 'saavn:1', name: 'Pritam' }], lyricists: [{ id: 'saavn:9', name: 'Amitabh Bhattacharya' }], source: 'track',
    });
    expect(c.get('b')!.singers.map((a) => a.name)).toEqual(['Arijit Singh']);
    // No music credit on the track, or song not on the album: the album's own music director.
    expect(c.get('c')).toMatchObject({ singers: [{ name: 'Papon' }, { name: 'Sunidhi Chauhan' }], composers: [{ id: 'saavn:1', name: 'Pritam' }], source: 'track' });
    expect(c.get('d')).toEqual({ singers: [], composers: [{ id: 'saavn:1', name: 'Pritam' }], lyricists: [], source: 'film' });
    expect(c.get('e')!.composers.map((a) => a.name)).toEqual(['G. V. Prakash Kumar', 'Gaurav Dagaonkar']);
  });

  it('drops the composer from singers when others sing, and maps TMDB composer names to JioSaavn identities', () => {
    const store = seed();
    replaceFilms(store, 'hindi', 2013, [{ tmdbId: 3, title: 'Race 2', originalTitle: null, releaseDate: '2013-01-25', year: 2013, composers: ['Pritam Chakraborty'], popularity: 1 }], AT);
    saveTracklist(store, {
      language: 'hindi', tmdbId: 4, source: 'jiosaavn', sourceRef: 'alb4', verification: 'composer_match', detail: {}, fetchedAt: AT,
      tracks: [
        { title: 'Duet', singers: '', durationSeconds: 1, artists: artists([['1', 'Pritam'], ['3', 'Arijit Singh']]) },
        { title: 'Solo', singers: '', durationSeconds: 1, artists: artists([['1', 'Pritam']]) },
      ],
    });
    const c = creditsIndex(store, 'hindi', [{ key: 'duet', tmdbId: 4, song: 'Duet' }, { key: 'solo', tmdbId: 4, song: 'Solo' }, { key: 'race', tmdbId: 3, song: 'Any' }]);
    expect(c.get('duet')!.singers.map((a) => a.name)).toEqual(['Arijit Singh']);
    expect(c.get('solo')!.singers.map((a) => a.name)).toEqual(['Pritam']); // the composer is the only singer
    expect(c.get('race')!.composers).toEqual([{ id: 'saavn:1', name: 'Pritam' }]); // "Pritam Chakraborty" → JioSaavn's Pritam
  });

  it('refreshes albums that predate structured credits, keeps the rest, and records the label', async () => {
    const store = seed();
    saveTracklist(store, { language: 'hindi', tmdbId: 2, source: 'jiosaavn', sourceRef: 'alb2', verification: 'composer_match', detail: { album: 'Joker' }, fetchedAt: AT, tracks: [{ title: 'Kaafirana', singers: 'x', durationSeconds: 1 }] });
    const urls: string[] = [];
    const transport: Transport = async (url) => {
      urls.push(String(url));
      const body = { title: 'Joker', list: [{ id: 's1', title: 'Kaafirana', subtitle: 'Sonu Kakkar - Joker', more_info: { duration: '240', label: 'Sony Music', artistMap: { artists: [{ id: '7', name: 'Sonu Kakkar', role: 'singer' }] } } }] };
      return { status: 200, body };
    };
    const r = await refreshCredits({ store, transport, language: 'hindi', now: () => AT, log: () => {}, pauseMs: 0 });
    expect(r).toEqual({ albums: 2, refreshed: 1, failed: [] }); // Barfi already has credits and a label
    expect(urls).toHaveLength(1);
    const t = tracklistFor(store, 'hindi', 2)!;
    expect(t.detail).toEqual({ album: 'Joker', label: 'Sony Music' });
    expect(t.tracks[0]!.artists).toEqual([{ id: '7', name: 'Sonu Kakkar', role: 'singer' }]);
  });
});
