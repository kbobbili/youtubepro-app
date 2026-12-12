import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { personOf, seedPerson, seedSession } from './music-auth-helpers.ts';
import { afterEach, describe, expect, it } from 'vitest';
import { loadMusicConfig } from '../src/music/config.ts';
import { allowedOrigins, checkFavoriteWrite, dashboardData, homeRanges, mixPools, newAlbums, personKit, serveDashboard, userData, type DashLanguage, type NewAlbumSong } from '../src/music/dashboard.ts';
import type { Reading } from '../src/music/views.ts';
import { makeDailyMix, seeded, type MixSong } from '../src/music/daily-mix.ts';
import type { RankedSong } from '../src/music/rank.ts';
import { saveRanking } from '../src/music/store.ts';
import { Store } from '../src/store.ts';
import { addDays, UserStore } from '../src/music/user-store.ts';

const NOW = '2026-12-05T20:00:00.000Z';
const cfg = loadMusicConfig();
const tmp: string[] = [];
const tmpDir = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-home-')); tmp.push(d); return d; };
afterEach(() => { for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

const ranked = (rank: number, year: number, o: Partial<RankedSong> = {}): RankedSong => ({
  rank, key: `${100 + rank}|song ${year} ${rank}`, tmdbId: 100 + rank, film: `Film ${rank}`, releaseDate: `${year}-06-01`, song: `Song ${year} ${rank}`,
  mood: ['party', 'romantic', 'feel_good'][rank % 3]!, views: 10_000_000 - rank * 1000, scorePublishedAt: `${year}-06-01`,
  videoId: `v${year}-${rank}`, kind: 'full_video', videoTitle: 't', channelId: 'UC', videos: 1, ...o,
});

describe('song keys on dashboard songs', () => {
  it('every song the server sends carries the catalog song key, album-only songs included', () => {
    const store = new Store(':memory:');
    saveRanking(store, { language: 'hindi', year: 2012, complete: true, songs: Array.from({ length: 120 }, (_, i) => ranked(i + 1, 2012)), issues: [], createdAt: NOW });
    const h = dashboardData(store, cfg, NOW, { dailyBudgetUnits: 10_000 }).languages.find((l) => l.language === 'hindi')!;
    const songs = h.years.find((y) => y.year === 2012)!.songs;
    expect(songs.every((s) => s.songKey === `${s.tmdbId}|song 2012 ${s.rank}`)).toBe(true);
    expect(songs.filter((s) => !s.kept).length).toBe(20); // past the year's top 100: album-only, still keyed
  });
});

describe('user store (data/user.db)', () => {
  it('a fresh store has no favorites and no mix; hearting twice keeps the first time; unhearting removes it', () => {
    const u = new UserStore(':memory:'), me = personOf(u);
    expect(me.favorites('hindi')).toEqual([]);
    expect(me.dailyMix('hindi', '2026-12-06')).toBeNull();
    const f = { language: 'hindi', tmdbId: 1, songKey: '1|a', videoId: 'va' };
    expect(me.addFavorite(f, '2026-12-01T00:00:00Z').addedAt).toBe('2026-12-01T00:00:00Z');
    expect(me.addFavorite(f, '2026-12-05T00:00:00Z').addedAt).toBe('2026-12-01T00:00:00Z');
    expect(me.removeFavorite(f)).toBe(true);
    expect(me.favorites()).toEqual([]);
  });

  it('two devices hearting different songs at once: both kept', () => {
    const dir = tmpDir(), file = path.join(dir, 'user.db');
    const a = new UserStore(file), b = new UserStore(file);
    const id = personOf(a).personId, ma = a.of(id), mb = b.of(id);
    ma.addFavorite({ language: 'hindi', tmdbId: 1, songKey: '1|a', videoId: 'va' }, NOW);
    mb.addFavorite({ language: 'hindi', tmdbId: 2, songKey: '2|b', videoId: 'vb' }, NOW);
    expect(ma.favorites('hindi').map((f) => f.songKey).sort()).toEqual(['1|a', '2|b']);
    a.close(); b.close();
  });

  it('a favorite survives a new video for its song, and a renamed song keeps a favorite through its video; merged duplicates keep the earlier time', () => {
    const u = new UserStore(':memory:'), me = personOf(u);
    me.addFavorite({ language: 'hindi', tmdbId: 1, songKey: '1|tum hi ho', videoId: 'old' }, '2026-11-01T00:00:00Z');
    me.addFavorite({ language: 'hindi', tmdbId: 2, songKey: '2|kesariya', videoId: 'k1' }, '2026-11-05T00:00:00Z');
    me.addFavorite({ language: 'hindi', tmdbId: 2, songKey: '2|kesariya (from brahmastra)', videoId: 'k1' }, '2026-11-02T00:00:00Z');
    me.addFavorite({ language: 'hindi', tmdbId: 3, songKey: '3|gone', videoId: 'gone' }, '2026-11-03T00:00:00Z');
    // Catalog now: song 1 on a different upload; the "(from …)" variant merged into "kesariya" (same video).
    const moves = u.reconcileAll('hindi', [{ tmdbId: 1, songKey: '1|tum hi ho', videoId: 'new' }, { tmdbId: 2, songKey: '2|kesariya', videoId: 'k1' }]);
    expect(moves).toBe(2);
    const favs = me.favorites('hindi');
    expect(favs.find((f) => f.tmdbId === 1)).toMatchObject({ songKey: '1|tum hi ho', videoId: 'new', addedAt: '2026-11-01T00:00:00Z' });
    expect(favs.filter((f) => f.tmdbId === 2)).toEqual([{ language: 'hindi', tmdbId: 2, songKey: '2|kesariya', videoId: 'k1', addedAt: '2026-11-02T00:00:00Z' }]);
    expect(favs.find((f) => f.tmdbId === 3)).toBeDefined(); // gone from the catalog: kept, hidden by the page
    expect(u.reconcileAll('hindi', [{ tmdbId: 1, songKey: '1|tum hi ho', videoId: 'new' }])).toBe(0); // nothing to do: no write
  });

  it('a stored mix wins: a second save for the same day returns the first; mixes older than 7 days are dropped', () => {
    const u = new UserStore(':memory:'), me = personOf(u);
    const e = (k: string) => [{ position: 1, tmdbId: 1, songKey: k, videoId: k, source: 'new' as const }];
    expect(me.saveDailyMix('hindi', '2026-11-28', e('old')).stored).toBe(true);
    expect(me.saveDailyMix('hindi', '2026-12-06', e('first')).stored).toBe(true);
    const second = me.saveDailyMix('hindi', '2026-12-06', e('second'));
    expect(second.stored).toBe(false);
    expect(second.entries[0]!.songKey).toBe('first');
    expect(me.dailyMix('hindi', '2026-11-28')).toBeNull();
    expect(me.dailyMix('telugu', '2026-12-06')).toBeNull(); // per language
  });

  it('backups: at start and on the first write of each day, a second start the same day does not fail, 14 kept', () => {
    const dir = tmpDir(), backups = path.join(dir, 'backups');
    let day = '2026-12-01';
    for (let i = 0; i < 16; i++) fs.mkdirSync(backups, { recursive: true }), fs.writeFileSync(path.join(backups, `user-2026-11-${String(i + 1).padStart(2, '0')}.db`), '');
    fs.writeFileSync(path.join(backups, 'sportscenter-v5-x.db'), ''); // the engine's backups are never touched
    const u = new UserStore(path.join(dir, 'user.db'), { backupDir: backups, today: () => day });
    expect(u.backup()).toBe(path.join(backups, 'user-2026-12-01.db'));
    const me = personOf(u);
    const again = new UserStore(path.join(dir, 'user.db'), { backupDir: backups, today: () => day });
    expect(again.backup()).toBeNull(); // today's copy exists: skipped, no error
    again.close();
    me.addFavorite({ language: 'hindi', tmdbId: 1, songKey: '1|a', videoId: 'va' }, NOW); // same day: no new backup
    day = '2026-12-02';
    me.addFavorite({ language: 'hindi', tmdbId: 2, songKey: '2|b', videoId: 'vb' }, NOW); // first write of a new day
    const files = fs.readdirSync(backups).filter((f) => f.startsWith('user-')).sort();
    expect(files).toHaveLength(14);
    expect(files.slice(-2)).toEqual(['user-2026-12-01.db', 'user-2026-12-02.db']);
    expect(fs.existsSync(path.join(backups, 'sportscenter-v5-x.db'))).toBe(true);
    const copy = new UserStore(path.join(backups, 'user-2026-12-02.db'));
    expect(copy.of(me.personId).favorites().map((f) => f.songKey)).toEqual(['1|a']); // the state before that day's first write
    copy.close(); u.close();
  });
});

const pool = (prefix: string, n: number, films = n, views = 1_000_000): MixSong[] =>
  Array.from({ length: n }, (_, i) => ({ tmdbId: 1000 * prefix.charCodeAt(0) + (i % films), songKey: `${prefix}${i}`, videoId: `${prefix}${i}`, film: `F${i % films}`, views: views + i }));

describe('Daily Mix (§5)', () => {
  it('50 songs, 20 new / 15 favorites / 15 all-time with full pools; no song twice; no film twice in a row', () => {
    const m = makeDailyMix({ newHits: pool('n', 125), favorites: pool('f', 60), allTime: pool('a', 150), yesterday: new Set(), random: seeded(1) });
    expect(m).toHaveLength(50);
    const by = (s: string) => m.filter((e) => e.source === s).length;
    expect([by('new'), by('favorite'), by('all_time')]).toEqual([20, 15, 15]);
    expect(new Set(m.map((e) => e.songKey)).size).toBe(50);
    expect(m.every((e, i) => i === 0 || e.tmdbId !== m[i - 1]!.tmdbId)).toBe(true);
    expect(m.map((e) => e.position)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
    expect(m.slice(0, 10).map((e) => e.source)).not.toEqual(Array(10).fill('new')); // interleaved, not blocks
  });

  it('favorites are capped at about a third of them; the unused share goes to New hits; none gives New hits + All-time hits', () => {
    const few = makeDailyMix({ newHits: pool('n', 125), favorites: pool('f', 6), allTime: pool('a', 150), yesterday: new Set(), random: seeded(2) });
    expect(few.filter((e) => e.source === 'favorite')).toHaveLength(2);
    expect(few.filter((e) => e.source === 'new')).toHaveLength(33);
    const none = makeDailyMix({ newHits: pool('n', 125), favorites: [], allTime: pool('a', 150), yesterday: new Set(), random: seeded(3) });
    expect(none).toHaveLength(50);
    expect(new Set(none.map((e) => e.source))).toEqual(new Set(['new', 'all_time']));
  });

  it('a favorite that is also a new hit counts once, in Favorites', () => {
    const fav = pool('n', 3); // the same songs as the first three new hits
    const m = makeDailyMix({ newHits: pool('n', 125), favorites: fav, allTime: pool('a', 150), yesterday: new Set(), random: seeded(4) });
    expect(new Set(m.map((e) => e.songKey)).size).toBe(m.length);
    for (const f of fav) expect(m.filter((e) => e.songKey === f.songKey).every((e) => e.source === 'favorite')).toBe(true);
  });

  it('no New hits or All-time hits song from yesterday when the pools allow it; favorites may repeat', () => {
    const news = pool('n', 125), all = pool('a', 150), fav = pool('f', 3);
    const day1 = makeDailyMix({ newHits: news, favorites: fav, allTime: all, yesterday: new Set(), random: seeded(5) });
    const y = new Set(day1.map((e) => e.songKey));
    const day2 = makeDailyMix({ newHits: news, favorites: fav, allTime: all, yesterday: y, random: seeded(6) });
    expect(day2.filter((e) => e.source !== 'favorite' && y.has(e.songKey))).toEqual([]);
  });

  it('small pools (Telugu): fill order — pools after yesterday, then the others, then yesterday again, then a shorter mix', () => {
    const news = pool('n', 12, 6), all = pool('a', 20, 10);
    const yesterday = new Set([...news.slice(0, 6), ...all.slice(0, 10)].map((s) => s.songKey));
    const m = makeDailyMix({ newHits: news, favorites: [], allTime: all, yesterday, random: seeded(7) });
    expect(m).toHaveLength(32); // every song once: 12 + 20 < 50, so a shorter mix
    const fresh = makeDailyMix({ newHits: pool('n', 12, 6), favorites: [], allTime: pool('a', 60, 30), yesterday: new Set(), random: seeded(8) });
    expect(fresh.filter((e) => e.source === 'new')).toHaveLength(12); // New hits gave what it had
    expect(fresh.filter((e) => e.source === 'all_time')).toHaveLength(38); // All-time hits filled the rest
  });

  it('more viewed songs are picked more often, but any song can be', () => {
    const news = [...pool('n', 100, 100, 1_000), { tmdbId: 9, songKey: 'big', videoId: 'big', film: 'B', views: 1e9 }];
    let big = 0, small = 0;
    for (let i = 0; i < 200; i++) {
      const m = makeDailyMix({ newHits: news, favorites: [], allTime: [], yesterday: new Set(), size: 5, random: seeded(100 + i) });
      if (m.some((e) => e.songKey === 'big')) big++;
      if (m.some((e) => e.songKey === 'n0')) small++;
    }
    expect(big).toBeGreaterThan(150);
    expect(small).toBeGreaterThan(0);
    expect(small).toBeLessThan(big);
  });
});

describe('Daily Mix on the server: once per language per day, frozen', () => {
  const store = () => {
    const s = new Store(':memory:');
    const songs = (year: number, n: number) => Array.from({ length: n }, (_, i) => ranked(i + 1, year, { tmdbId: year * 1000 + i, key: `${year * 1000 + i}|s${i}`, film: `F${year}-${i}` }));
    saveRanking(s, { language: 'hindi', year: 2026, complete: true, songs: songs(2026, 60).map((x) => ({ ...x, releaseDate: '2026-03-01' })), issues: [], createdAt: NOW });
    saveRanking(s, { language: 'hindi', year: 2015, complete: true, songs: songs(2015, 120), issues: [], createdAt: NOW });
    saveRanking(s, { language: 'telugu', year: 2015, complete: true, songs: songs(2015, 30), issues: [], createdAt: NOW });
    return s;
  };
  const conf = { ...cfg, ranking: { ...cfg.ranking, thisYearMinViewsPerDay: 1, thisYearMinAgeDays: 1 } };

  it('made on first request, the same on reload and on a second device, a new one the next day without yesterday’s new or all-time songs', () => {
    const s = store(), u = new UserStore(':memory:'), pid = personOf(u).personId;
    const d = dashboardData(s, conf, NOW, { dailyBudgetUnits: 10_000 });
    const first = userData(u, pid, personKit(d), '2026-12-06', seeded(1));
    const again = userData(u, pid, personKit(d), '2026-12-06', seeded(99)); // another device, another random source: the stored mix
    expect(again.hindi!.dailyMix).toEqual(first.hindi!.dailyMix);
    expect(first.hindi!.dailyMix!.songs).toHaveLength(50);
    expect(first.telugu!.dailyMix!.songs.length).toBe(30); // a small pool still yields a (shorter) mix
    // The weekly run changes the catalog mid-day: today's mix is unchanged.
    s.db.prepare('DELETE FROM music_rankings WHERE language = ? AND year = ?').run('hindi', 2015);
    const changed = dashboardData(s, conf, NOW, { dailyBudgetUnits: 10_000 });
    expect(userData(u, pid, personKit(changed), '2026-12-06').hindi!.dailyMix).toEqual(first.hindi!.dailyMix);
    const next = userData(u, pid, personKit(d), addDays('2026-12-06', 1), seeded(2)).hindi!.dailyMix!;
    const y = new Set(first.hindi!.dailyMix!.songs.map((e) => e.songKey));
    expect(next.date).toBe('2026-12-07');
    expect(next.songs.filter((e) => y.has(e.songKey))).toEqual([]); // 60 new + 150 all-time candidates: room to avoid all of yesterday
  });

  it('favorites feed the mix, album-only songs included', () => {
    const s = store(), u = new UserStore(':memory:'), me = personOf(u);
    const d = dashboardData(s, conf, NOW, { dailyBudgetUnits: 10_000 });
    const albumOnly = d.languages[0]!.years.find((y) => y.year === 2015)!.songs.find((x) => !x.kept)!;
    for (let i = 0; i < 3; i++) {
      const x = i === 0 ? albumOnly : d.languages[0]!.years.find((y) => y.year === 2015)!.songs[i]!;
      me.addFavorite({ language: 'hindi', tmdbId: x.tmdbId, songKey: x.songKey, videoId: x.videoId }, NOW);
    }
    const pools = mixPools(d.languages[0]!, me.favorites('hindi'));
    expect(pools.favorites.map((x) => x.songKey)).toContain(albumOnly.songKey);
    expect(pools.allTime.length).toBeLessThanOrEqual(150);
  });

  it('per person (sharing-phase-3-per-person.md §4.1): two people get their own stored mixes; no favorites still makes a full mix; a second device gets the stored copy', () => {
    const s = store(), u = new UserStore(':memory:'), a = personOf(u), b = personOf(u, 'listener');
    const d = dashboardData(s, conf, NOW, { dailyBudgetUnits: 10_000 });
    for (const x of d.languages[0]!.years.find((y) => y.year === 2015)!.songs.slice(0, 20)) a.addFavorite({ language: 'hindi', tmdbId: x.tmdbId, songKey: x.songKey, videoId: x.videoId }, NOW);
    const mixA = userData(u, a.personId, personKit(d), '2026-12-06', seeded(1)).hindi!.dailyMix!;
    const mixB = userData(u, b.personId, personKit(d), '2026-12-06', seeded(1)).hindi!.dailyMix!; // same random source: only the person differs
    expect(mixB.songs).toHaveLength(50); // B has no favorites: their share goes to New hits
    expect(mixB.songs.some((e) => e.source === 'favorite')).toBe(false);
    expect(mixA.songs.some((e) => e.source === 'favorite')).toBe(true); // A's favorites feed A's mix only
    expect(mixA).not.toEqual(mixB);
    expect(a.dailyMix('hindi', '2026-12-06')!.map((e) => e.songKey)).toEqual(mixA.songs.map((e) => e.songKey));
    expect(b.dailyMix('hindi', '2026-12-06')!.map((e) => e.songKey)).toEqual(mixB.songs.map((e) => e.songKey));
    expect(userData(u, b.personId, personKit(d), '2026-12-06', seeded(42)).hindi!.dailyMix).toEqual(mixB); // B's phone after B's laptop
  });
});

describe('favorites writes: origin and content type', () => {
  const origins = allowedOrigins(4173, ['https://box.tail123.ts.net']);
  const body = JSON.stringify({ language: 'hindi', tmdbId: 1, songKey: '1|a', videoId: 'abcdefghijk' });
  const req = (o: Partial<{ method: string; contentType: string; origin: string; body: string }>) =>
    checkFavoriteWrite({ method: 'POST', contentType: 'application/json', origin: 'http://localhost:4173', body, ...o }, { origins, languages: ['hindi', 'telugu'] });

  it('accepts localhost, 127.0.0.1 and the configured Tailscale origin; refuses any other origin, a missing one, and non-JSON', () => {
    expect(req({}).ok).toBe(true);
    expect(req({ origin: 'http://127.0.0.1:4173' }).ok).toBe(true);
    expect(req({ origin: 'https://box.tail123.ts.net' }).ok).toBe(true);
    expect(req({ origin: 'https://evil.example' })).toMatchObject({ ok: false, status: 403 });
    expect(req({ origin: 'http://localhost:9999' })).toMatchObject({ ok: false, status: 403 });
    expect(req({ origin: undefined as unknown as string })).toMatchObject({ ok: false, status: 403 });
    expect(req({ contentType: 'text/plain' })).toMatchObject({ ok: false, status: 415 });
    expect(req({ contentType: 'application/x-www-form-urlencoded' })).toMatchObject({ ok: false, status: 415 });
    expect(req({ body: '{"language":"tamil","tmdbId":1,"songKey":"1|a","videoId":"abcdefghijk"}' })).toMatchObject({ ok: false, status: 400 });
    expect(req({ method: 'DELETE' })).toMatchObject({ ok: true, write: { op: 'remove' } });
  });
});

describe('dashboard server: favorites over HTTP', () => {
  it('no user.db yet: loads with no favorites; writes from an allowed origin persist and show on a reload; others are refused', async () => {
    const dir = tmpDir(), dbFile = path.join(dir, 'mediacenter.db');
    Store.migrateFile(dbFile, path.join(dir, 'backups'), NOW);
    const port = 42000 + Math.floor(Math.random() * 2000);
    const { cookie, personId } = seedPerson(path.join(dir, 'user.db'));
    const server = serveDashboard({ dbFile, userDbFile: path.join(dir, 'user.db'), backupDir: path.join(dir, 'backups'), cfg: () => cfg, dailyBudgetUnits: 10_000, port, tmdb: null, tailscaleOrigin: 'https://box.tail123.ts.net', log: () => {} });
    await new Promise((r) => server.once('listening', r));
    try {
      const base = `http://127.0.0.1:${port}`;
      const data = await (await fetch(`${base}/api/data`, { headers: { cookie } })).json() as { user: Record<string, { favorites: unknown[] }> };
      expect(data.user.hindi!.favorites).toEqual([]);
      const write = (origin: string, method = 'POST') => fetch(`${base}/api/favorites`, { method, headers: { 'content-type': 'application/json', origin, cookie }, body: JSON.stringify({ language: 'hindi', tmdbId: 7, songKey: '7|song', videoId: 'abcdefghijk', as: personId }) });
      expect((await write('https://evil.example')).status).toBe(403);
      expect((await write('https://box.tail123.ts.net')).status).toBe(200);
      const list = await (await fetch(`${base}/api/favorites?lang=hindi`, { headers: { cookie } })).json() as { favorites: { songKey: string }[] };
      expect(list.favorites.map((f) => f.songKey)).toEqual(['7|song']);
      expect((await write(`http://localhost:${port}`, 'DELETE')).status).toBe(200);
      expect((await (await fetch(`${base}/api/favorites`, { headers: { cookie } })).json() as { favorites: unknown[] }).favorites).toEqual([]);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});

describe("Home's Moods and Eras ranges (home-moods-eras.md §3)", () => {
  const r = (y: number, first = 2005) => homeRanges(y, first);
  const eras = (y: number, first = 2005) => r(y, first).eras.map((e) => [e.label, e.from, e.to]);

  it('Moods: the current decade to last year, at least 3 calendar years', () => {
    expect([2026, 2029, 2030, 2031, 2032, 2033].map((y) => r(y).moods)).toEqual([
      { from: 2020, to: 2025 }, { from: 2020, to: 2028 }, { from: 2027, to: 2029 },
      { from: 2028, to: 2030 }, { from: 2029, to: 2031 }, { from: 2030, to: 2032 },
    ]);
  });

  it('Eras: the newest past decade in halves, older decades whole, trimmed by Moods and the first catalog year (2005)', () => {
    const tail = [['2010s', 2010, 2019], ['2000s', 2005, 2009]];
    expect(eras(2026)).toEqual([['2015–19', 2015, 2019], ['2010–14', 2010, 2014], ['2000s', 2005, 2009]]);
    expect(eras(2029)).toEqual(eras(2026));
    expect(eras(2030)).toEqual([['2025–26', 2025, 2026], ['2020–24', 2020, 2024], ...tail]);
    expect(eras(2031).slice(0, 2)).toEqual([['2025–27', 2025, 2027], ['2020–24', 2020, 2024]]);
    expect(eras(2032)[0]).toEqual(['2025–28', 2025, 2028]);
    expect(eras(2033)).toEqual([['2025–29', 2025, 2029], ['2020–24', 2020, 2024], ...tail]);
  });

  it('a catalog from 1990: whole 2000s and 1990s eras', () => {
    expect(eras(2026, 1990)).toEqual([['2015–19', 2015, 2019], ['2010–14', 2010, 2014], ['2000s', 2000, 2009], ['1990s', 1990, 1999]]);
    expect(eras(2030, 1990).map((e) => e[0])).toEqual(['2025–26', '2020–24', '2010s', '2000s', '1990s']);
  });

  it('a catalog that starts inside the newest past decade: halves trimmed, an empty half left out', () => {
    expect(eras(2026, 2012)).toEqual([['2015–19', 2015, 2019], ['2012–14', 2012, 2014]]);
    expect(eras(2026, 2017)).toEqual([['2017–19', 2017, 2019]]);
    expect(eras(2026, 2019)).toEqual([['2019', 2019, 2019]]);
  });

  it('every year from the first catalog year to last year is in exactly one range', () => {
    for (const first of [1990, 2005]) for (let y = 2026; y <= 2045; y++) {
      const { moods, eras: es } = r(y, first);
      for (let year = first; year < y; year++) {
        const n = [moods, ...es].filter((x) => year >= x.from && year <= x.to).length;
        expect(n, `${year} in ${y} (from ${first})`).toBe(1);
      }
      expect(moods.to - moods.from + 1).toBeGreaterThanOrEqual(3);
    }
  });

  // Every song in a mood's playlist is on exactly one Moods or Eras tile of that mood (the client filters each mood's
  // playlist by these ranges). Songs still in This Year (New hits not yet matured; they also sit in their mood playlist)
  // are on the New hits tiles and not counted (user, 2026-12-06); album-only songs are in no playlist.
  const membership = (L: DashLanguage) => {
    const tiles = [L.home.moods, ...L.home.eras];
    const newHits = new Set(L.collections.find((c) => c.kind === 'this_year')?.songs.map((s) => s.videoId));
    const songs = L.collections.filter((c) => c.kind === 'mood').flatMap((c) => c.songs.map((s) => ({ c, s }))).filter(({ s }) => !newHits.has(s.videoId));
    for (const { c, s } of songs) expect(tiles.filter((t) => s.year >= t.from && s.year <= t.to).length, `${s.videoId} (${s.year}) in ${c.id}`).toBe(1);
    // Only New hits fall outside every tile: the current year's songs.
    const outside = L.collections.filter((c) => c.kind === 'mood').flatMap((c) => c.songs).filter((s) => !tiles.some((t) => s.year >= t.from && s.year <= t.to));
    expect(outside.every((s) => newHits.has(s.videoId))).toBe(true);
    return songs.length;
  };
  const store = (years: number[], n = 120) => {
    const s = new Store(':memory:');
    for (const year of years) saveRanking(s, { language: 'hindi', year, complete: true, songs: Array.from({ length: n }, (_, i) => ranked(i + 1, year)), issues: [], createdAt: NOW });
    return s;
  };
  const hindi = (s: Store, now: string) => dashboardData(s, cfg, now, { dailyBudgetUnits: 10_000 }).languages.find((l) => l.language === 'hindi')!;

  it('membership: every mood-playlist song on exactly one tile (2005–2026 catalog, December 2026)', () => {
    const years = Array.from({ length: 22 }, (_, i) => 2005 + i);
    const L = hindi(store(years), NOW);
    expect(L.home).toEqual(homeRanges(2026, 2005));
    // The case that matters: 2026 New hits also sit in their mood playlists, on the New hits tiles only.
    expect(L.collections.filter((c) => c.kind === 'mood').some((c) => c.songs.some((x) => x.year === 2026))).toBe(true);
    expect(membership(L)).toBeGreaterThan(0);
  });

  it('January rollover: on 2030-01-02, with no 2029 song matured yet, the ranges are the same as in December', () => {
    const s = store([2012, 2020, 2027, 2028, 2029]);
    const jan = hindi(s, '2030-01-02T12:00:00.000Z'), dec = hindi(s, '2030-12-20T12:00:00.000Z');
    expect(jan.home).toEqual(dec.home);
    expect(jan.home).toEqual(homeRanges(2030, 2005));
    expect(membership(jan)).toBeGreaterThan(0);
    expect(membership(dec)).toBeGreaterThan(0);
  });

  it('empty and sparse catalogs: ranges unchanged, no errors', () => {
    const empty = hindi(new Store(':memory:'), NOW);
    expect(empty.home).toEqual(homeRanges(2026, 2005));
    expect(membership(empty)).toBe(0);
    const sparse = hindi(store([2007, 2024], 5), NOW);
    expect(sparse.home).toEqual(homeRanges(2026, 2005)); // the 2010s keep their tile range; with no songs the page hides it
    expect(membership(sparse)).toBeGreaterThan(0);
  });
});

describe("Home's New albums (home-new-albums.md)", () => {
  const TODAY = NOW.slice(0, 10), CYCLE = addDays(TODAY, -4), PREV = addDays(CYCLE, -7);
  const ago = (n: number) => addDays(TODAY, -n);
  // An upload exactly `n` days before NOW, so upload ages are whole days.
  const upAgo = (n: number) => new Date(Date.parse(NOW) - n * 86_400_000).toISOString();
  let seq = 0;
  const song = (film: string, released: number, o: Partial<NewAlbumSong> = {}): NewAlbumSong => {
    const releaseDate = ago(released);
    return { film, releaseDate, year: Number(releaseDate.slice(0, 4)), views: 700_000, scorePublishedAt: upAgo(70), videoId: `v${++seq}`, ...o };
  };
  /** Two readings a week apart ending on `to`: a valid weekly gain of `gain` when `to` is the fresh cycle. */
  const gainOf = (gain: number, to = CYCLE): Reading[] => [{ checkedOn: addDays(to, -7), views: 1_000_000 }, { checkedOn: to, views: 1_000_000 + gain }];
  const keys = (xs: { key: string }[]) => xs.map((x) => x.key);
  const k = (s: NewAlbumSong) => `${s.year}|${s.film}`;

  it('pool: 182 days in, 183 out, unreleased out; the 2-song minimum counts the album (a one-song film is left out)', () => {
    const songs = [song('Edge in', 182), song('Edge in', 182), song('Edge out', 183), song('Edge out', 183), song('Soon', -3), song('Soon', -3), song('Single', 10)];
    expect(keys(newAlbums(songs, new Map(), CYCLE, NOW))).toEqual(['2026|Edge in']);
  });

  it('albums group by year and film and count one entry per video, as the album page does', () => {
    const a = song('Dup', 10, { videoId: 'same' }), b = song('Dup', 10, { videoId: 'same' }); // two songs, one video
    const other = song('Two', 20), other2 = song('Two', 20);
    const r = newAlbums([a, b, other, other2], new Map(), CYCLE, NOW);
    expect(keys(r)).toEqual(['2026|Two']); // Dup is one video: under the minimum
    expect(r[0]!.songs).toBe(2);
  });

  it('score: a valid gain counts as is; no gain counts 7 × views ÷ upload age; an invalid interval falls back to the estimate', () => {
    const g = song('F', 30, { videoId: 'g' }), e = song('F', 30, { videoId: 'e', views: 1_000_000, scorePublishedAt: upAgo(70) });
    const bad = song('F', 30, { videoId: 'bad', views: 1_400_000, scorePublishedAt: upAgo(70) });
    const h = new Map([['g', gainOf(50_000)], ['bad', gainOf(0)]]);
    const [r] = newAlbums([g, e, bad], h, CYCLE, NOW);
    expect(r).toMatchObject({ score: 50_000 + 100_000 + 140_000, measured: 1, estimated: 240_000 });
  });

  it('upload age, not release: a song uploaded 60 days before a film released today is not inflated', () => {
    const s = [song('Today', 0, { views: 6_000_000, scorePublishedAt: upAgo(60) }), song('Today', 0, { views: 0, scorePublishedAt: upAgo(60) })];
    expect(newAlbums(s, new Map(), CYCLE, NOW)[0]!.score).toBe(700_000);
  });

  it('seven-day floor: uploads aged 1, 6 and 7 days count their views so far; older ones the scaled average', () => {
    const one = (age: number) => newAlbums([song('A', 0, { views: 70_000, scorePublishedAt: upAgo(age) }), song('A', 0, { views: 0 })], new Map(), CYCLE, NOW)[0]!.score;
    expect([one(1), one(6), one(7), one(14)]).toEqual([70_000, 70_000, 70_000, 35_000]);
  });

  it('different videos: the estimate uses the ranking views and date (most-viewed upload); the gain uses the played video', () => {
    // Song 1 plays 'played' (has a gain); its most-viewed upload has other views: the gain wins.
    const s1 = song('F', 20, { videoId: 'played', views: 9_000_000, scorePublishedAt: upAgo(90) });
    // Song 2 plays 'p2' (no history); readings exist for its most-viewed upload 'mv' but are not read.
    const s2 = song('F', 20, { videoId: 'p2', views: 2_100_000, scorePublishedAt: upAgo(21) });
    const h = new Map([['played', gainOf(50_000)], ['mv', gainOf(5_000_000)]]);
    expect(newAlbums([s1, s2], h, CYCLE, NOW)[0]).toMatchObject({ score: 50_000 + 700_000, measured: 1 });
  });

  it('transition: one song gaining a valid gain changes the score only by that song’s difference', () => {
    const s = [song('F', 40, { videoId: 'a', views: 1_000_000 }), song('F', 40, { videoId: 'b', views: 2_000_000 }), song('F', 40, { videoId: 'c', views: 3_000_000 })];
    const before = newAlbums(s, new Map(), CYCLE, NOW)[0]!.score;
    const after = newAlbums(s, new Map([['b', gainOf(30_000)]]), CYCLE, NOW)[0]!.score;
    expect(before).toBe(600_000);
    expect(after - before).toBe(30_000 - 200_000);
  });

  it('a film first ranked this week outranks an older film with a smaller gain', () => {
    const fresh = [song('New', 3, { views: 3_000_000, scorePublishedAt: upAgo(10) }), song('New', 3, { views: 1_000_000, scorePublishedAt: upAgo(3) })];
    const old = [song('Old', 120, { videoId: 'o1' }), song('Old', 120, { videoId: 'o2' })];
    const h = new Map([['o1', gainOf(500_000)], ['o2', gainOf(500_000)]]);
    const r = newAlbums([...old, ...fresh], h, CYCLE, NOW);
    expect(r.find((a) => a.key === '2026|New')!.score).toBeGreaterThan(r.find((a) => a.key === '2026|Old')!.score);
    expect(keys(newAlbums([...old, ...fresh], h, CYCLE, NOW, { days: 183, minSongs: 2, size: 1 }))).toEqual(['2026|New']); // only one place: New takes it
  });

  it('picked by score, shown newest release first: a quiet new film does not displace a hit, and the hit is shown below it if older', () => {
    const pair = (film: string, released: number, views: number) => [song(film, released, { views }), song(film, released, { views })];
    const hit = pair('Hit', 90, 7_000_000), mid = pair('Mid', 40, 700_000), quiet = pair('Quiet', 2, 7_000);
    const r = newAlbums([...hit, ...mid, ...quiet], new Map(), CYCLE, NOW, { days: 183, minSongs: 2, size: 2 });
    expect(keys(r)).toEqual(['2026|Mid', '2026|Hit']); // Quiet is newest but not picked; Mid shows above the bigger, older Hit
  });

  it('stale cycle: every song uses its estimate', () => {
    const s = [song('F', 30, { videoId: 'a' }), song('F', 30, { videoId: 'b' })];
    const r = newAlbums(s, new Map([['a', gainOf(5_000_000)], ['b', gainOf(5_000_000)]]), null, NOW)[0]!;
    expect(r).toMatchObject({ score: 140_000, measured: 0, estimated: 140_000 });
  });

  it('interrupted collection: songs read on the new cycle count their gain, the others their estimate', () => {
    const s = [song('F', 30, { videoId: 'a' }), song('F', 30, { videoId: 'b' })];
    const h = new Map([['a', gainOf(300_000)], ['b', gainOf(300_000, PREV)]]); // b's newest reading is the previous cycle
    expect(newAlbums(s, h, CYCLE, NOW)[0]).toMatchObject({ score: 300_000 + 70_000, measured: 1 });
  });

  it('ties: newer release first, then album key; at most 12 (picked by score, then newer release); a short pool; an empty pool', () => {
    const pair = (film: string, released: number) => [song(film, released), song(film, released)];
    expect(keys(newAlbums([...pair('B', 50), ...pair('A', 50), ...pair('C', 20)], new Map(), CYCLE, NOW))).toEqual(['2026|C', '2026|A', '2026|B']);
    const many = Array.from({ length: 15 }, (_, i) => pair(`F${String(i).padStart(2, '0')}`, 10 + i)).flat();
    const top = newAlbums(many, new Map(), CYCLE, NOW);
    expect(top).toHaveLength(12);
    expect(keys(top)[0]).toBe('2026|F00');
    expect(newAlbums(pair('Only', 5), new Map(), CYCLE, NOW)).toHaveLength(1);
    expect(newAlbums([], new Map(), CYCLE, NOW)).toEqual([]);
  });

  it('the server sends album keys from the shown rankings, reading history for album-only songs, before the view overlay', () => {
    const store = new Store(':memory:');
    const r = (rank: number, o: Partial<RankedSong>) => ranked(rank, 2026, { tmdbId: 900 + rank, key: `${900 + rank}|s${rank}`, ...o });
    const big = { film: 'Big', releaseDate: ago(20) }, small = { film: 'Small', releaseDate: ago(25) };
    saveRanking(store, { language: 'hindi', year: 2026, complete: true, issues: [], createdAt: NOW, songs: [
      r(1, { ...small, videoId: 's1', views: 700_000, scorePublishedAt: upAgo(70) }), r(2, { ...small, videoId: 's2', views: 700_000, scorePublishedAt: upAgo(70) }),
      r(3, { ...big, videoId: 'b1', views: 70_000, scorePublishedAt: upAgo(70) }), r(4, { ...big, videoId: 'b2', views: 70_000, scorePublishedAt: upAgo(70) }),
    ] });
    // A newer incomplete ranking is not shown while a complete one exists.
    saveRanking(store, { language: 'hindi', year: 2026, complete: false, issues: [], createdAt: NOW, songs: [r(1, { film: 'Ghost', releaseDate: ago(5), videoId: 'g1' }), r(2, { film: 'Ghost', releaseDate: ago(5), videoId: 'g2' })] });
    const put = store.db.prepare('INSERT INTO music_view_history (video_id, checked_on, view_count) VALUES (?,?,?)');
    for (const id of ['b1', 'b2']) for (const x of gainOf(1_000_000)) put.run(id, x.checkedOn, x.views);
    // The overlay gives Small's played video a newer, far larger count: shown on the page, not scored.
    store.db.prepare("INSERT INTO music_videos (video_id, channel_id, title, published_at, view_count, views_checked_at, found_via, first_seen_at, refreshed_at) VALUES ('s1','UC','t',?,?,?,'uploads',?,?)")
      .run(upAgo(1), 900_000_000, NOW.replace('20:00', '21:00'), NOW, NOW);
    const h = dashboardData(store, cfg, NOW, { dailyBudgetUnits: 10_000 }).languages.find((l) => l.language === 'hindi')!;
    expect(h.years.find((y) => y.year === 2026)!.songs.find((s) => s.videoId === 's1')!.views).toBe(900_000_000);
    expect(h.newAlbums).toEqual(['2026|Big', '2026|Small']); // Big by its measured gains; Small by estimate (140k)
    expect(dashboardData(new Store(':memory:'), cfg, NOW, { dailyBudgetUnits: 10_000 }).languages[0]!.newAlbums).toEqual([]);
  });
});
