import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CatalogCache } from '../src/music/catalog-cache.ts';
import { loadMusicConfig, type MusicConfig } from '../src/music/config.ts';
import { serveDashboard } from '../src/music/dashboard.ts';
import type { RankedSong } from '../src/music/rank.ts';
import { saveRanking } from '../src/music/store.ts';
import { Store } from '../src/store.ts';
import { seedPerson } from './music-auth-helpers.ts';

// docs/11-music/performance-optimizations.md P1: the catalog is built in a worker, served as stored bytes, and split
// from the person's data (/api/state + /api/catalog); pages from before P1 keep working on /api/data.

const NOW = '2026-12-10T09:00:00.000Z';
const cfg = loadMusicConfig();
const tmps: string[] = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mz-cat-')); tmps.push(d); return d; };
afterEach(() => { for (const d of tmps.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

const ranked = (rank: number, year: number, o: Partial<RankedSong> = {}): RankedSong => ({
  rank, key: `${100 + rank}|song ${year} ${rank}`, tmdbId: 100 + rank, film: `Film ${rank}`, releaseDate: `${year}-06-01`, song: `Song ${year} ${rank}`,
  mood: ['party', 'romantic', 'feel_good'][rank % 3]!, views: 10_000_000 - rank * 1000, scorePublishedAt: `${year}-06-01`,
  videoId: `v${year}-${rank}abcd`, kind: 'full_video', videoTitle: 't', channelId: 'UC', videos: 1, ...o,
});
/** A new snapshot of hindi 2015: a database change, as a weekly run makes. */
const addRanking = (dbFile: string, songs: number) => {
  const s = new Store(dbFile);
  try {
    saveRanking(s, { language: 'hindi', year: 2015, complete: true, issues: [], createdAt: NOW, songs: Array.from({ length: songs }, (_, i) => ranked(i + 1, 2015)) });
  } finally { s.close(); }
};
const waitFor = async (ok: () => boolean, ms = 15_000) => {
  const end = Date.now() + ms;
  while (!ok()) { if (Date.now() > end) throw new Error('timed out waiting'); await new Promise((r) => setTimeout(r, 25)); }
};

type State = { etag: string; page: string; person: string; generatedAt: string; server?: unknown; user: Record<string, { favorites: { songKey: string }[] }> };

async function startServer(o: { buildDelayMs?: number; cfg?: () => MusicConfig; pageFile?: string } = {}) {
  const dir = tmp(), dbFile = path.join(dir, 'mediacenter.db'), userDbFile = path.join(dir, 'user.db');
  Store.migrateFile(dbFile, path.join(dir, 'backups'), NOW);
  addRanking(dbFile, 3);
  const owner = seedPerson(userDbFile), listener = seedPerson(userDbFile, 'listener', 'Ravi');
  const port = 44000 + Math.floor(Math.random() * 2000);
  const logs: string[] = [];
  const server = serveDashboard({ dbFile, userDbFile, backupDir: null, cfg: o.cfg ?? (() => cfg), dailyBudgetUnits: 10_000, port, tmdb: null, log: (l) => logs.push(l), buildDelayMs: o.buildDelayMs, pageFile: o.pageFile });
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${port}`, origin = `http://localhost:${port}`;
  const get = (cookie: string, route: string) => fetch(`${base}${route}`, { headers: { cookie } });
  const state = async (cookie: string) => (await (await get(cookie, '/api/state')).json()) as State;
  const post = (cookie: string, route: string, body: unknown) =>
    fetch(`${base}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', origin, cookie }, body: JSON.stringify(body) });
  const built = () => logs.filter((l) => l.startsWith('dashboard: catalog built ')).length;
  return { dir, dbFile, userDbFile, owner, listener, logs, get, state, post, built, close: () => new Promise((r) => server.close(r)) };
}

describe('the catalog generation (P1)', () => {
  it('a trigger during a build gives exactly one more build, which covers every trigger', async () => {
    const dir = tmp(), dbFile = path.join(dir, 'mediacenter.db');
    Store.migrateFile(dbFile, path.join(dir, 'backups'), NOW);
    const logs: string[] = [];
    const cache = new CatalogCache({ dbFile, userDbFile: null, cfg: () => cfg, dailyBudgetUnits: 10_000, log: (l) => logs.push(l), reconcile: () => {}, buildDelayMs: 400, buildAtStart: true });
    try {
      await new Promise((r) => setTimeout(r, 100)); // the first build is running
      cache.trigger('mood'); cache.trigger('database');
      const last = cache.trigger('config');
      await cache.until(last);
      expect(cache.stats.builds).toBe(2);
      expect(logs.filter((l) => l.startsWith('dashboard: catalog built ')).map((l) => /\((\w+)\)/.exec(l)?.[1])).toEqual(['start', 'queued']);
      expect(logs.filter((l) => l.startsWith('dashboard: catalog rebuild queued'))).toHaveLength(3);
    } finally { await cache.close(); }
  }, 20_000);

  it('a failed build keeps serving the last good generation, and the next change builds again', async () => {
    let broken = false;
    const s = await startServer({ cfg: () => (broken ? { ...cfg, ranking: { ...cfg.ranking, songsPerYear: [] } } : cfg) });
    try {
      const before = await s.state(s.owner.cookie);
      broken = true;
      addRanking(s.dbFile, 4);
      await s.state(s.owner.cookie); // notices the change; the rebuild fails in the background
      await waitFor(() => s.logs.some((l) => l.startsWith('dashboard: catalog build failed (database), still serving the last one')));
      expect((await s.state(s.owner.cookie)).etag).toBe(before.etag);
      expect((await s.get(s.owner.cookie, `/api/catalog?v=${before.etag}`)).status).toBe(200);
      broken = false;
      addRanking(s.dbFile, 5);
      await s.state(s.owner.cookie);
      await waitFor(() => s.built() === 2);
      expect((await s.state(s.owner.cookie)).etag).not.toBe(before.etag);
    } finally { await s.close(); }
  }, 30_000);

  it('no request waits for a build: with a 2 s build running, polls answer at once (server under 50 ms)', async () => {
    const s = await startServer({ buildDelayMs: 2000 });
    try {
      const first = await s.state(s.owner.cookie); // waits for the first build only
      addRanking(s.dbFile, 4);
      const t: number[] = [];
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now();
        const st = await s.state(i % 2 ? s.listener.cookie : s.owner.cookie);
        t.push(performance.now() - t0);
        if (i % 2 === 0) expect(st.etag).toBe(first.etag); // the previous generation, while the rebuild runs
      }
      expect(s.built()).toBe(1); // still building
      expect(Math.max(...t)).toBeLessThan(500); // nowhere near the 2 s build
      const served = s.logs.filter((l) => /^dashboard: \/api\/state \w+ \d+ ms/.test(l)).slice(-5).map((l) => Number(/ (\d+) ms/.exec(l)![1]));
      expect(Math.max(...served)).toBeLessThan(50);
    } finally { await s.close(); }
  }, 30_000);

  it('the worker never writes: a listener\'s favorite and a play during a slow build (holding a read on user.db) finish at once', async () => {
    const s = await startServer({ buildDelayMs: 2500 });
    try {
      await s.state(s.listener.cookie);
      addRanking(s.dbFile, 4);
      await s.state(s.listener.cookie); // starts the slow rebuild
      await new Promise((r) => setTimeout(r, 300)); // the worker now holds its read
      const timed = async (f: () => Promise<Response>) => { const t0 = performance.now(); const r = await f(); return { status: r.status, ms: performance.now() - t0 }; };
      const fav = await timed(() => s.post(s.listener.cookie, '/api/favorites', { as: s.listener.personId, language: 'hindi', tmdbId: 101, songKey: '101|song 2015 1', videoId: 'v2015-1abcd' }));
      const play = await timed(() => s.post(s.listener.cookie, '/api/plays', { as: s.listener.personId, language: 'hindi', plays: [{ playId: '00000000-0000-4000-8000-000000000001', tmdbId: 101, songKey: '101|song 2015 1', videoId: 'v2015-1abcd', playedAt: new Date().toISOString(), heardS: 30 }] }));
      expect([fav.status, play.status]).toEqual([200, 200]);
      expect(s.built()).toBe(1); // the rebuild is still running
      expect(Math.max(fav.ms, play.ms)).toBeLessThan(250); // a write lock would have waited for the 5 s busy timeout
    } finally { await s.close(); }
  }, 30_000);
});

describe('/api/state and /api/catalog (P1)', () => {
  it('state is the person\'s own; the catalog is the role\'s stored bytes, matched to the state\'s etag', async () => {
    const s = await startServer();
    try {
      await s.post(s.listener.cookie, '/api/favorites', { as: s.listener.personId, language: 'hindi', tmdbId: 101, songKey: '101|song 2015 1', videoId: 'v2015-1abcd' });
      const [o, l] = [await s.state(s.owner.cookie), await s.state(s.listener.cookie)];
      expect([o.person, l.person]).toEqual([s.owner.personId, s.listener.personId]);
      expect(l.user.hindi!.favorites.map((f) => f.songKey)).toEqual(['101|song 2015 1']);
      expect(o.user.hindi!.favorites).toEqual([]); // never another person's
      expect('server' in o).toBe(true);
      expect('server' in l).toBe(false);
      expect(o.etag).not.toBe(l.etag);

      const oc = await s.get(s.owner.cookie, `/api/catalog?v=${o.etag}`);
      expect(oc.headers.get('cache-control')).toBe('no-store');
      const owner = await oc.json() as { etag: string; health: unknown; languages: { health?: unknown }[]; person?: unknown; user?: unknown };
      expect(owner.etag).toBe(o.etag);
      expect(owner.health).toBeDefined();
      expect([owner.person, owner.user]).toEqual([undefined, undefined]); // nothing personal in the catalog
      const listener = await (await s.get(s.listener.cookie, `/api/catalog?v=${l.etag}`)).json() as { etag: string; health?: unknown; languages: { health?: unknown }[] };
      expect(listener.etag).toBe(l.etag);
      expect([listener.health, listener.languages[0]!.health]).toEqual([undefined, undefined]);
    } finally { await s.close(); }
  }, 30_000);

  it('a listener asking for the owner\'s version gets 409 and no Health data; the role comes from the session', async () => {
    const s = await startServer();
    try {
      const o = await s.state(s.owner.cookie);
      const r = await s.get(s.listener.cookie, `/api/catalog?v=${o.etag}`);
      expect(r.status).toBe(409);
      const text = await r.text();
      expect(text).not.toMatch(/health|quota|problems/);
      expect((await s.get(s.listener.cookie, '/api/catalog')).status).toBe(409);
    } finally { await s.close(); }
  }, 30_000);

  it('a swap between /api/state and /api/catalog: the old version is 409, starting over gives a matching pair', async () => {
    const s = await startServer();
    try {
      const a = await s.state(s.owner.cookie);
      addRanking(s.dbFile, 6);
      await s.state(s.owner.cookie); // notices the change
      await waitFor(() => s.built() === 2);
      expect((await s.get(s.owner.cookie, `/api/catalog?v=${a.etag}`)).status).toBe(409);
      const b = await s.state(s.owner.cookie);
      expect(b.etag).not.toBe(a.etag);
      const cat = await (await s.get(s.owner.cookie, `/api/catalog?v=${b.etag}`)).json() as { etag: string; languages: { language: string; years: { year: number; songs: unknown[] }[] }[] };
      expect(cat.etag).toBe(b.etag);
      expect(cat.languages.find((l) => l.language === 'hindi')!.years.find((y) => y.year === 2015)!.songs).toHaveLength(6);
    } finally { await s.close(); }
  }, 30_000);

  it('a mood correction shows on the reload right after it: that /api/state waits for the rebuild it started', async () => {
    const s = await startServer({ buildDelayMs: 500 });
    try {
      const a = await s.state(s.owner.cookie);
      const r = await s.post(s.owner.cookie, '/api/mood', { language: 'hindi', tmdbId: 101, songKey: '101|song 2015 1', videoId: 'v2015-1abcd', mood: 'soulful' });
      expect(await r.json()).toEqual({ mood: 'soulful', corrected: true });
      const b = await s.state(s.owner.cookie);
      expect(b.etag).not.toBe(a.etag);
      const cat = await (await s.get(s.owner.cookie, `/api/catalog?v=${b.etag}`)).json() as { languages: { language: string; years: { year: number; songs: { songKey: string; playlist: string; corrected: boolean }[] }[] }[] };
      const song = cat.languages.find((l) => l.language === 'hindi')!.years.find((y) => y.year === 2015)!.songs.find((x) => x.songKey === '101|song 2015 1')!;
      expect([song.playlist, song.corrected]).toEqual(['soulful', true]);
    } finally { await s.close(); }
  }, 30_000);
});

describe('pages from before P1 keep working, then move on (P1)', () => {
  it('/api/data keeps its contract from the current generation: full, then same with the same version as /api/state', async () => {
    const s = await startServer();
    try {
      const full = await (await s.get(s.listener.cookie, '/api/data')).json() as { etag: string; person: string; languages: unknown[]; health?: unknown; user: unknown; generatedAt: string };
      expect([full.person, full.health, full.languages.length > 0]).toEqual([s.listener.personId, undefined, true]);
      expect(Date.parse(full.generatedAt) % 3_600_000).not.toBe(0); // the real clock, not the catalog's hour
      expect((await s.state(s.listener.cookie)).etag).toBe(full.etag);
      const same = await (await s.get(s.listener.cookie, `/api/data?have=${full.etag}`)).json() as Record<string, unknown>;
      expect(same).toMatchObject({ same: true, etag: full.etag, person: s.listener.personId });
      expect(same.languages).toBeUndefined();
      expect(s.built()).toBe(1); // no request built anything
    } finally { await s.close(); }
  }, 30_000);

  it('the page carries its version and /api/state names the one being served: an edited page is a new version', async () => {
    const pageFile = path.join(tmp(), 'page.html');
    fs.writeFileSync(pageFile, "<script>const PAGE_VERSION = '__MZ_PAGE_VERSION__';</script>");
    const s = await startServer({ pageFile });
    try {
      const page = await (await s.get('', '/muzic/')).text();
      const v = /PAGE_VERSION = '([\w-]+)'/.exec(page)![1]!;
      expect(v).not.toBe('__MZ_PAGE_VERSION__');
      expect((await s.state(s.owner.cookie)).page).toBe(v);
      fs.writeFileSync(pageFile, "<script>const PAGE_VERSION = '__MZ_PAGE_VERSION__'; // edited</script>");
      const next = (await s.state(s.owner.cookie)).page;
      expect(next).not.toBe(v);
      expect(await (await s.get('', '/muzic/')).text()).toContain(`'${next}'`);
    } finally { await s.close(); }
  }, 30_000);
});
