import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../src/config.ts';
import type { Transport } from '../src/http.ts';
import { loadMusicConfig, parseMusicConfig, type MusicConfig } from '../src/music/config.ts';
import type { RankedSong } from '../src/music/rank.ts';
import type { PlaylistSong } from '../src/music/sources/jiosaavn.ts';
import { replaceAliases, replaceFilms, saveRanking, saveTracklist } from '../src/music/store.ts';
import { fromFilm, refreshTags, tagMatcher, tagMembers, tagPool, tagRefreshRows, tagWarnings, withoutFrom } from '../src/music/tags-saavn.ts';
import { norm } from '../src/music/text.ts';
import { Store } from '../src/store.ts';
import { dashboardData, mixPools } from '../src/music/dashboard.ts';

const AT = '2026-12-06T10:00:00.000Z';
const base = loadMusicConfig();

const film = (tmdbId: number, title: string, year: number) => ({ tmdbId, title, originalTitle: null, releaseDate: `${year}-03-01`, year, composers: [], popularity: 1 });
const ranked = (tmdbId: number, filmTitle: string, year: number, song: string, views = 1000): RankedSong => ({
  rank: 1, key: `${tmdbId}|${norm(song)}`, tmdbId, film: filmTitle, releaseDate: `${year}-03-01`, song, mood: 'party', views, scorePublishedAt: `${year}-03-01`,
  videoId: `v${tmdbId}-${norm(song).replace(/ /g, '-')}`, kind: 'full_video', videoTitle: song, channelId: 'UC', videos: 1,
});

/** Films, track lists and rankings for the matching rules (jiosaavn-tags.md §5.3). */
function seed(): Store {
  const store = new Store(':memory:');
  replaceFilms(store, 'hindi', 2023, [film(1, 'Pathaan', 2023)], AT);
  replaceFilms(store, 'hindi', 2018, [film(2, 'Simmba', 2018)], AT);
  replaceFilms(store, 'hindi', 2007, [film(3, 'Welcome', 2007)], AT);
  replaceFilms(store, 'hindi', 2008, [film(4, 'Welcome', 2008)], AT);
  replaceFilms(store, 'hindi', 2019, [film(5, 'Kesari', 2019)], AT);
  const tl = (tmdbId: number, verification: 'composer_match' | 'rejected', tracks: [string, string][]) => saveTracklist(store, {
    language: 'hindi', tmdbId, source: 'jiosaavn', sourceRef: `alb${tmdbId}`, verification, detail: {}, fetchedAt: AT,
    tracks: tracks.map(([title, saavnId]) => ({ title, singers: '', durationSeconds: 200, saavnId })),
  });
  tl(1, 'composer_match', [['Jhoome Jo Pathaan', 'A1'], ['Besharam Rang (Remix)', 'A2'], ['Besharam Rang (From "Pathaan")', 'A3'], ['Not Ranked', 'A4'], ['Jhoome (Old Name)', 'A5']]);
  tl(2, 'rejected', [['Aankh Marey', 'B1']]);
  replaceAliases(store, 'hindi', 1, new Map([['Jhoome (Old Name)', 'Jhoome Jo Pathaan']]), 1, AT);
  saveRanking(store, { language: 'hindi', year: 2023, complete: true, songs: [ranked(1, 'Pathaan', 2023, 'Jhoome Jo Pathaan', 900), ranked(1, 'Pathaan', 2023, 'Besharam Rang', 800)], issues: [], createdAt: AT });
  saveRanking(store, { language: 'hindi', year: 2018, complete: true, songs: [ranked(2, 'Simmba', 2018, 'Aankh Marey')], issues: [], createdAt: AT });
  saveRanking(store, { language: 'hindi', year: 2007, complete: true, songs: [ranked(3, 'Welcome', 2007, 'Ucha Lamba Kad')], issues: [], createdAt: AT });
  saveRanking(store, { language: 'hindi', year: 2019, complete: true, songs: [ranked(5, 'Kesari', 2019, 'Teri Mitti'), ranked(5, 'Kesari', 2019, 'Teri Mitti (Female)'), ranked(5, 'Kesari', 2019, 'Ve Maahi')], issues: [], createdAt: AT });
  return store;
}

const ps = (saavnId: string, title: string, album: string, language: string | null = 'hindi', year: number | null = 2019): PlaylistSong => ({ saavnId, title, album, language, year });

describe('JioSaavn tags: matching (§5.3)', () => {
  const store = seed();
  const match = tagMatcher(store, 'hindi', tagPool(store, base, 'hindi', AT));

  it('rule 1: by JioSaavn ID through an accepted track list; a version qualifier never maps to the plain song', () => {
    expect(match(ps('A1', 'anything', 'x', null, null))).toEqual({ kind: 'matched', key: '1|jhoome jo pathaan', by: 'saavn_id' });
    expect(match(ps('A3', 'x', 'x'))).toEqual({ kind: 'matched', key: '1|besharam rang', by: 'saavn_id' }); // (From "Film") is removed
    expect(match(ps('A2', 'x', 'x'))).toEqual({ kind: 'missing' }); // (Remix) is not our Besharam Rang
    expect(match(ps('A4', 'x', 'x'))).toEqual({ kind: 'missing' }); // track of our film, song not ranked
    expect(match(ps('A5', 'x', 'x'))).toEqual({ kind: 'matched', key: '1|jhoome jo pathaan', by: 'saavn_id' }); // Claude's merged name
  });

  it('an ID in a track list we did not accept does not match; without its own language it is not name-matched either', () => {
    expect(match(ps('B1', 'Aankh Marey', 'Simmba', null, 2018))).toEqual({ kind: 'unmatched' });
    expect(match(ps('B1', 'Aankh Marey', 'Simmba', 'hindi', 2018))).toEqual({ kind: 'matched', key: '2|aankh marey', by: 'film_song' });
  });

  it('rule 2: by film and song name, a `Song (From "Film")` single, film year within ±1', () => {
    expect(match(ps('x1', 'Teri Mitti', 'Kesari', 'hindi', 2020))).toEqual({ kind: 'matched', key: '5|teri mitti', by: 'film_song' });
    expect(match(ps('x2', 'Ve Maahi (From "Kesari")', 'Ve Maahi (From "Kesari")'))).toEqual({ kind: 'matched', key: '5|ve maahi', by: 'film_song' });
    expect(match(ps('x3', 'Teri Mitti', 'Kesari', 'hindi', 2021))).toEqual({ kind: 'unmatched' }); // two years off
  });

  it('two films of one name within ±1 year are skipped as ambiguous', () => {
    expect(match(ps('w1', 'Ucha Lamba Kad', 'Welcome', 'hindi', 2007))).toEqual({ kind: 'ambiguous' });
    expect(match(ps('w2', 'Ucha Lamba Kad', 'Welcome', 'hindi', 2006))).toEqual({ kind: 'matched', key: '3|ucha lamba kad', by: 'film_song' }); // only 2007 within ±1
  });

  it('version qualifiers must appear on both sides; nothing is stripped to find a match', () => {
    expect(match(ps('k1', 'Teri Mitti (Female)', 'Kesari'))).toEqual({ kind: 'matched', key: '5|teri mitti female', by: 'film_song' });
    expect(match(ps('k2', 'Teri Mitti - Remix', 'Kesari'))).toEqual({ kind: 'missing' });
    expect(match(ps('k3', 'Teri Mitti (Reprise)', 'Kesari'))).toEqual({ kind: 'missing' });
  });

  it("another language's version, a wrong-language recording with no marker, and a pre-2005 song don't match", () => {
    expect(match(ps('t1', 'Teri Mitti (Telugu)', 'Kesari', 'telugu'))).toEqual({ kind: 'unmatched' });
    expect(match(ps('t2', 'Teri Mitti', 'Kesari', 'tamil'))).toEqual({ kind: 'unmatched' }); // no marker in the title
    expect(match(ps('t3', 'Chaiyya Chaiyya', 'Dil Se', 'hindi', 1998))).toEqual({ kind: 'unmatched' });
  });

  it('reads the film and strips only the From suffix', () => {
    expect(fromFilm('Hitman (From "Fateh")')).toBe('Fateh');
    expect(withoutFrom('Hitman (From "Fateh")')).toBe('Hitman');
    expect(withoutFrom('Teri Mitti (Female Version)')).toBe('Teri Mitti (Female Version)');
  });
});

describe('JioSaavn tags: pool (§5.2)', () => {
  it("a year's newer incomplete ranking is passed over for its latest complete one; a year with only an incomplete ranking uses it", () => {
    const store = seed();
    saveRanking(store, { language: 'hindi', year: 2023, complete: false, songs: [ranked(1, 'Pathaan', 2023, 'Only In Incomplete')], issues: [], createdAt: AT });
    saveRanking(store, { language: 'hindi', year: 2024, complete: false, songs: [ranked(9, 'Fighter', 2024, 'Ishq Jaisa Kuch')], issues: [], createdAt: AT });
    const keys = tagPool(store, base, 'hindi', AT).map((s) => s.key);
    expect(keys).toContain('1|jhoome jo pathaan');
    expect(keys).not.toContain('1|only in incomplete');
    expect(keys).toContain('9|ishq jaisa kuch');
  });
});

// ---- Refresh -----------------------------------------------------------------------------------------------------

type FakeList = { title?: string; total?: number; songs: PlaylistSong[]; failPage?: number };
const raw = (s: PlaylistSong) => ({ id: s.saavnId, title: s.title, language: s.language ?? '', year: String(s.year ?? ''), more_info: { album: s.album } });

/** Serves playlist.getDetails pages from `lists` (by listid, p, n); `failPage` answers 404. */
function fakeSaavn(lists: Record<string, FakeList>): { transport: Transport; calls: string[] } {
  const calls: string[] = [];
  const transport: Transport = async (url) => {
    const id = url.searchParams.get('listid')!, p = Number(url.searchParams.get('p')), n = Number(url.searchParams.get('n'));
    calls.push(`${id}:${p}`);
    const l = lists[id];
    if (!l || l.failPage === p) return { status: 404, body: {} };
    const page = l.songs.slice((p - 1) * n, p * n).map(raw);
    return { status: 200, body: { id, title: l.title ?? id, list_count: String(l.total ?? l.songs.length), list: page.length ? page : '', more_info: { uid: 'phulki_user' } } };
  };
  return { transport, calls };
}

const cfgWith = (lists: MusicConfig['tags']['lists']): MusicConfig => ({ ...base, tags: { lists } });
const run = (store: Store, cfg: MusicConfig, transport: Transport, at = AT) => refreshTags({ store, cfg, transport, language: 'hindi', now: () => at, pauseMs: 0 });
const keys = (store: Store, tag: string) => tagMembers(store, 'hindi', tag).map((m) => m.songKey);

const TERI = ps('k0', 'Teri Mitti', 'Kesari');
const VE = ps('k9', 'Ve Maahi (From "Kesari")', 'Ve Maahi (From "Kesari")');
const JHOOME = ps('A1', 'Jhoome Jo Pathaan', 'Pathaan', 'hindi', 2023);

describe('JioSaavn tags: refresh (§5.4, §6)', () => {
  it('songs join and leave between runs; a continuing song keeps first_seen_at; a rerun changes no membership row', async () => {
    const store = seed();
    const cfg = cfgWith({ dance: { hindi: [{ id: '1', name: 'One' }] } });
    await run(store, cfg, fakeSaavn({ '1': { songs: [TERI, JHOOME] } }).transport, '2026-12-01T00:00:00Z');
    expect(keys(store, 'dance')).toEqual(['1|jhoome jo pathaan', '5|teri mitti']);
    const r = await run(store, cfg, fakeSaavn({ '1': { songs: [TERI, VE] } }).transport, AT);
    expect(r[0]).toMatchObject({ status: 'ok', matched: 2, joined: 1, left: 1 });
    const m = tagMembers(store, 'hindi', 'dance');
    expect(m.find((x) => x.songKey === '5|teri mitti')!.firstSeenAt).toBe('2026-12-01T00:00:00Z');
    expect(m.find((x) => x.songKey === '5|ve maahi')!.firstSeenAt).toBe(AT);
    const before = JSON.stringify(m);
    const again = await run(store, cfg, fakeSaavn({ '1': { songs: [TERI, VE] } }).transport, '2026-12-07T00:00:00Z');
    expect(again[0]).toMatchObject({ joined: 0, left: 0 });
    expect(JSON.stringify(tagMembers(store, 'hindi', 'dance'))).toBe(before);
    expect(tagRefreshRows(store)[0]).toMatchObject({ lastSuccessAt: '2026-12-07T00:00:00Z', lastAttemptStatus: 'ok' });
  });

  it('reads every page; a song in two lists is stored once with both refs', async () => {
    const store = seed();
    const many = Array.from({ length: 60 }, (_, i) => ps(`n${i}`, `Nope ${i}`, 'Nowhere'));
    const { transport, calls } = fakeSaavn({ '1': { songs: [...many, TERI] }, '2': { songs: [TERI] } });
    await run(store, cfgWith({ dance: { hindi: [{ id: '1', name: 'A' }, { id: '2', name: 'B' }] } }), transport);
    expect(calls).toEqual(['1:1', '1:2', '2:1']); // 61 songs at 50 a page
    expect(tagMembers(store, 'hindi', 'dance')).toMatchObject([{ songKey: '5|teri mitti', refs: { lists: ['1', '2'], songs: ['k0'] }, matchedBy: 'film_song' }]);
  });

  it('a failure on page 2 of one list keeps that tag as it was, while other tags refresh; failing_since keeps the first failure', async () => {
    const store = seed();
    const cfg = cfgWith({ dance: { hindi: [{ id: '1', name: 'A' }] }, workout: { hindi: [{ id: '2', name: 'B' }] } });
    const many = Array.from({ length: 55 }, (_, i) => ps(`n${i}`, `Nope ${i}`, 'Nowhere'));
    await run(store, cfg, fakeSaavn({ '1': { songs: [TERI, ...many] }, '2': { songs: [VE] } }).transport, '2026-12-01T00:00:00Z');
    const r = await run(store, cfg, fakeSaavn({ '1': { songs: [JHOOME, ...many], failPage: 2 }, '2': { songs: [JHOOME] } }).transport, '2026-12-02T00:00:00Z');
    expect(r.map((x) => x.status)).toEqual(['failed', 'ok']);
    expect(keys(store, 'dance')).toEqual(['5|teri mitti']);
    expect(keys(store, 'workout')).toEqual(['1|jhoome jo pathaan']);
    await run(store, cfg, fakeSaavn({ '1': { songs: [JHOOME, ...many], failPage: 2 }, '2': { songs: [JHOOME] } }).transport, '2026-12-02T05:00:00Z');
    const row = tagRefreshRows(store).find((x) => x.tag === 'dance')!;
    expect(row).toMatchObject({ lastAttemptStatus: 'failed', failingSince: '2026-12-02T00:00:00Z', lastSuccessAt: '2026-12-01T00:00:00Z', lastAttemptAt: '2026-12-02T05:00:00Z' });
    await run(store, cfg, fakeSaavn({ '1': { songs: [JHOOME] }, '2': { songs: [JHOOME] } }).transport, '2026-12-03T00:00:00Z');
    expect(tagRefreshRows(store).find((x) => x.tag === 'dance')).toMatchObject({ lastAttemptStatus: 'ok', failingSince: null });
  });

  it('an empty list, or one read short of its reported total, keeps the tag', async () => {
    const store = seed();
    const cfg = cfgWith({ dance: { hindi: [{ id: '1', name: 'A' }, { id: '2', name: 'B' }] } });
    await run(store, cfg, fakeSaavn({ '1': { songs: [TERI] }, '2': { songs: [VE] } }).transport);
    const empty = await run(store, cfg, fakeSaavn({ '1': { songs: [JHOOME] }, '2': { songs: [] } }).transport);
    expect(empty[0]).toMatchObject({ status: 'failed', note: 'list 2 came back empty' });
    const short = await run(store, cfg, fakeSaavn({ '1': { songs: [JHOOME], total: 10 }, '2': { songs: [VE] } }).transport);
    expect(short[0]).toMatchObject({ status: 'failed', note: 'list 1 read short: 1 of 10 songs' });
    expect(keys(store, 'dance')).toEqual(['5|teri mitti', '5|ve maahi']);
  });

  it('zero matches across every list empties the tag and is a success; a list with no matches beside others adds nothing', async () => {
    const store = seed();
    const nope = ps('n1', 'Nope', 'Nowhere');
    await run(store, cfgWith({ dance: { hindi: [{ id: '1', name: 'A' }] } }), fakeSaavn({ '1': { songs: [TERI] } }).transport);
    const r = await run(store, cfgWith({ dance: { hindi: [{ id: '1', name: 'A' }] } }), fakeSaavn({ '1': { songs: [nope] } }).transport);
    expect(r[0]).toMatchObject({ status: 'ok', matched: 0, left: 1 });
    expect(keys(store, 'dance')).toEqual([]);
    await run(store, cfgWith({ dance: { hindi: [{ id: '1', name: 'A' }, { id: '2', name: 'B' }] } }), fakeSaavn({ '1': { songs: [nope] }, '2': { songs: [VE] } }).transport);
    expect(keys(store, 'dance')).toEqual(['5|ve maahi']);
  });

  it('removing a list ID drops only the songs that list alone held', async () => {
    const store = seed();
    const lists = { '1': { songs: [TERI, VE] }, '2': { songs: [TERI] } };
    await run(store, cfgWith({ dance: { hindi: [{ id: '1', name: 'A' }, { id: '2', name: 'B' }] } }), fakeSaavn(lists).transport);
    await run(store, cfgWith({ dance: { hindi: [{ id: '2', name: 'B' }] } }), fakeSaavn(lists).transport);
    expect(tagMembers(store, 'hindi', 'dance')).toMatchObject([{ songKey: '5|teri mitti', refs: { lists: ['2'] } }]);
  });
});

describe('JioSaavn tags: warnings (§5.4)', () => {
  const ok = { language: 'hindi', tag: 'dance', lastAttemptAt: AT, lastAttemptStatus: 'ok' as const, lastAttemptNote: null, lastSuccessAt: '2026-12-01T00:00:00Z', failingSince: null, listsRead: null, summary: null };
  it('stale after 15 days without a success, by time even with no attempt; never refreshed is not stale', () => {
    expect(tagWarnings(ok, '2026-12-16T00:00:00Z')).toEqual({ failing: false, stale: false, never: false });
    expect(tagWarnings(ok, '2026-12-16T00:00:01Z')).toEqual({ failing: false, stale: true, never: false });
    expect(tagWarnings({ ...ok, lastAttemptStatus: 'failed', failingSince: AT }, AT)).toMatchObject({ failing: true, stale: false });
    expect(tagWarnings(undefined, AT)).toEqual({ failing: false, stale: false, never: true });
  });
});

describe('JioSaavn tags: config (§4.1)', () => {
  const rawCfg = () => parseYaml(fs.readFileSync(path.join(repoRoot(), 'config', 'music.yaml'), 'utf8'));
  it('refuses an unknown tag, an unknown language and a duplicate list ID', () => {
    const r = rawCfg();
    r.tags = { lists: { happy: { hindi: [{ id: '1', name: 'x' }] }, dance: { tamil: [{ id: '2', name: 'y' }], hindi: [{ id: '3', name: 'a' }, { id: '3', name: 'b' }] } } };
    expect(() => parseMusicConfig(r, [])).toThrow(/unknown tag happy[\s\S]*unknown language tamil[\s\S]*list 3 \(b\) is listed twice/);
  });
  it('the checked-in lists are valid and cover the three tags in both languages', () => {
    for (const tag of ['dance', 'workout', 'road_trip'] as const) for (const l of ['hindi', 'telugu']) expect(base.tags.lists[tag]?.[l]?.length).toBeGreaterThanOrEqual(2);
  });
});

describe('JioSaavn tags on the dashboard (§7)', () => {
  it('sends each tag as stored (key unchanged, video), counts entries that resolve by neither as not found, and leaves the Daily Mix pools alone', async () => {
    const store = seed();
    const cfg = cfgWith({ dance: { hindi: [{ id: '1', name: 'A' }] }, workout: { hindi: [{ id: '2', name: 'B' }] } });
    const before = mixPools(dashboardData(store, cfg, AT, { dailyBudgetUnits: 10_000 }).languages.find((l) => l.language === "hindi")!, []);
    await run(store, cfg, fakeSaavn({ '1': { songs: [TERI, VE] }, '2': { songs: [] } }).transport);
    // A stored entry whose song left the shown rankings (key and video both gone).
    store.db.prepare(`INSERT INTO music_song_tags VALUES ('hindi','dance','77|gone',77,'vgone','jiosaavn','{"lists":["1"],"songs":["g"]}','film_song',?)`).run(AT);
    const h = dashboardData(store, cfg, AT, { dailyBudgetUnits: 10_000 }).languages.find((l) => l.language === 'hindi')!;
    expect(h.tags.dance).toEqual([{ key: '5|teri mitti', videoId: 'v5-teri-mitti' }, { key: '5|ve maahi', videoId: 'v5-ve-maahi' }, { key: '77|gone', videoId: 'vgone' }].sort((a, b) => a.key.localeCompare(b.key)));
    expect(h.tags.workout).toBeUndefined(); // no rows: the page hides the tile
    expect(h.health.tags.find((t) => t.tag === 'dance')).toMatchObject({ songs: 3, notFound: 1, joined: 2, failing: null, stale: false, never: false });
    expect(h.health.tags.find((t) => t.tag === 'workout')).toMatchObject({ songs: 0, failing: { note: 'list 2 came back empty' }, never: true });
    expect(h.health.tags.some((t) => t.tag === 'road_trip')).toBe(false); // not configured, nothing stored
    expect(mixPools(h, [])).toEqual(before);
  });
});
