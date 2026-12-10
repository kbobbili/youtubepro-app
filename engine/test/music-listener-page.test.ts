import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkPlaysWrite, MAX_PLAYS_BODY } from '../src/music/dashboard.ts';
import { recipeKey, UserStore, type PersonData } from '../src/music/user-store.ts';
import { personOf } from './music-auth-helpers.ts';

// The page's listener layer (listener-data.md §5), run on its own: the block between the listener-core markers in
// dashboard.html, against a real UserStore standing in for the server.

const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'music', 'dashboard.html');
type Res = { status: number; body?: unknown };
type Send = (path: string, method: string, body: Record<string, unknown>, keepalive?: boolean) => Promise<Res>;
type Play = { playId: string; language: string; tmdbId: number; songKey: string; videoId: string; playedAt: string; heardS: number };
type Store = { get(k: string): string | null; set(k: string, v: string): void; remove(k: string): void; keys(): string[] };
type Entry = Record<string, unknown> & { label: string; rkey: string; shuffle: boolean };
type Layer = {
  setPerson(id: string, owner: boolean): void;
  halt(): void;
  beginLoad(): number;
  applyLoad(users: unknown, languages: string[], token: number): void;
  resume(): void;
  favorites(l: string): Map<string, { songKey: string; addedAt: string }>;
  setFavorite(l: string, fav: Record<string, unknown>, on: boolean): Promise<boolean>;
  recent(l: string): Entry[];
  startRecent(recipe: Record<string, unknown>, label: string, color: string, shuffle?: boolean): void;
  recordPlay(p: Play): void;
  plays(l: string): Play[];
  beat(): void;
  closeTab(): void;
  reopenTab(): void;
  pending(): { recent: [string, number][]; favorites: number; acked: number; retryMs: number; plays: number; playsRetryMs: number; halted: boolean };
};
const core = (): { makeListener: (o: unknown) => Layer; recipeKeyOf: (r: unknown) => string } => {
  const html = fs.readFileSync(PAGE, 'utf8');
  const block = /\/\* listener-core:begin[^\n]*\n([\s\S]*?)\/\* listener-core:end \*\//.exec(html)?.[1];
  if (!block) throw new Error('listener-core block not found in dashboard.html');
  return new Function(`${block}\nreturn { makeListener, recipeKeyOf };`)() as ReturnType<typeof core>;
};
const { makeListener, recipeKeyOf } = core();
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

/** The server: a UserStore behind the same routes, with a switch for the network and a hold for slow replies. */
interface Srv {
  u: PersonData; online: boolean; failNext: number; status: number; held: (() => void)[]; hold: boolean;
  poison: Set<string>; posts: { path: string; n: number; bytes: number; keepalive: boolean }[];
  /** The person the browser's cookie is for: a write must name them as `as` (phase 3 §5.1). */
  cookie: string;
  tick(ms?: number): void; now(): number; data(): Record<string, unknown>; send: Send;
}
const ORIGIN = 'http://localhost:4173';
function server(): Srv {
  const u = personOf(new UserStore(':memory:'));
  let clock = Date.parse('2026-12-07T10:00:00Z');
  const s: Srv = {
    u, online: true, failNext: 0, status: 200, cookie: u.personId,
    held: [], hold: false, poison: new Set(), posts: [],
    tick(ms = 1000) { clock += ms; },
    now: () => clock,
    data() {
      const users: Record<string, unknown> = {};
      const since = new Date(clock - 8 * 86_400_000).toISOString();
      for (const l of ['hindi', 'telugu']) users[l] = { favorites: u.favorites(l).map(({ language: _l, ...f }) => f), recent: u.recent(l).map(({ language: _l, ...r }) => r), plays: u.plays(l, since).map(({ language: _l, ...p }) => p) };
      return users;
    },
    send: async (p, method, body, keepalive = false) => {
      const text = JSON.stringify(body);
      if (p === '/api/plays') s.posts.push({ path: p, n: (body.plays as unknown[]).length, bytes: Buffer.byteLength(text), keepalive });
      if (s.hold) await new Promise<void>((r) => s.held.push(r));
      if (!s.online) return { status: 0 };
      if (s.failNext > 0) { s.failNext--; return { status: 503 }; }
      if (s.status !== 200) return { status: s.status };
      if (typeof body.as !== 'string') return { status: 409, body: { error: 'reload' } };
      if (body.as !== s.cookie) return { status: 409, body: { error: 'person changed' } };
      clock += 1;
      const at = new Date(clock).toISOString();
      if (p === '/api/recent') {
        const list = u.rememberRecent({ language: body.language as string, recipe: body.recipe as Record<string, unknown>, label: body.label as string, color: body.color as string, shuffle: !!body.shuffle }, at);
        return { status: 200, body: { recent: list.map(({ language: _l, ...r }) => r) } };
      }
      if (p === '/api/plays') {
        if (Buffer.byteLength(text) > MAX_PLAYS_BODY) return { status: 413 };
        if ((body.plays as Play[]).some((x) => s.poison.has(x.playId))) return { status: 400 };
        const c = checkPlaysWrite({ method: 'POST', contentType: 'application/json', origin: ORIGIN, body: text }, { origins: new Set([ORIGIN]), languages: ['hindi', 'telugu'] }, at);
        if (!c.ok) return { status: c.status };
        const r = u.recordPlays(c.write.accepted, null, at);
        return { status: 200, body: { stored: r.stored, rejected: [...c.write.rejected, ...r.rejected] } };
      }
      if (p === '/api/favorites') {
        const f = { language: body.language as string, tmdbId: body.tmdbId as number, songKey: body.songKey as string, videoId: body.videoId as string };
        if (method === 'POST') { const x = u.addFavorite(f, at); return { status: 200, body: { favorite: x } }; }
        return { status: 200, body: { removed: u.removeFavorite(f) } };
      }
      return { status: 404 };
    },
  };
  return s;
}
/** localStorage, shared by the tabs of one browser. */
function memStore(): Store & { m: Map<string, string> } {
  const m = new Map<string, string>();
  return { m, get: (k) => m.get(k) ?? null, set: (k, v) => { m.set(k, v); }, remove: (k) => { m.delete(k); }, keys: () => [...m.keys()] };
}
function page(srv: Srv, store?: Store, tabId = 'tab-a', person: string | null = srv.u.personId, owner = true) {
  const logs: string[] = [];
  let changes = 0;
  const L = makeListener({ send: srv.send, now: srv.now, changed: () => {}, log: (t: string) => logs.push(t), store, tabId, personChanged: () => { changes++; } });
  if (person) L.setPerson(person, owner);
  const refresh = () => { const t = L.beginLoad(); L.applyLoad(srv.data(), ['hindi', 'telugu'], t); };
  return { L, logs, refresh, changes: () => changes };
}
const year = (y: number, o: Record<string, unknown> = {}) => ({ kind: 'year', lang: 'hindi', year: y, mood: 'all', ...o });
const labels = (xs: Entry[]) => xs.map((x) => x.label);
const fav = (n: number) => ({ tmdbId: n, songKey: `${n}|s`, videoId: 'abcdefghijk', addedAt: '2026-12-07T10:00:00Z' });

describe('listener layer: recipe identity', () => {
  it('matches the server: label, colour, shuffle and the card key are not part of it; undefined fields drop out', () => {
    const r = { kind: 'year', lang: 'hindi', year: 2020, era: undefined, label: 'x', color: '#000000', shuffle: true, rkey: 'k' };
    expect(recipeKeyOf(r)).toBe(recipeKey({ year: 2020, lang: 'hindi', kind: 'year' }));
  });

  it("keeps a recipe's own `key` (albums and Home lists): it is the list's identity, not the card's", async () => {
    expect(recipeKeyOf({ kind: 'album', lang: 'hindi', key: '2026|Film', mood: 'all' })).toBe(recipeKey({ kind: 'album', lang: 'hindi', key: '2026|Film', mood: 'all' }));
    const srv = server(), a = page(srv);
    a.L.startRecent({ kind: 'album', lang: 'hindi', key: '2026|Film', mood: 'all' }, 'Film', '#111111');
    a.L.startRecent({ kind: 'album', lang: 'hindi', key: '2025|Other', mood: 'all' }, 'Other', '#111111');
    await flush();
    expect(srv.u.recent('hindi').map((r) => r.recipe.key)).toEqual(['2025|Other', '2026|Film']);
    const card = a.L.recent('hindi')[1]!;
    expect(card).toMatchObject({ kind: 'album', key: '2026|Film', label: 'Film' });
  });
});

describe('listener layer: Recent', () => {
  it('a start is on top at once, acknowledged into the snapshot, and seen by a second device after its refresh', async () => {
    const srv = server(), a = page(srv), b = page(srv);
    a.refresh(); b.refresh();
    a.L.startRecent(year(2020), '2020', '#111111');
    expect(labels(a.L.recent('hindi'))).toEqual(['2020']);
    await flush();
    expect(a.L.pending().recent).toEqual([['hindi', 0]]);
    expect(labels(a.L.recent('hindi'))).toEqual(['2020']); // from the snapshot now
    expect(labels(b.L.recent('hindi'))).toEqual([]);
    b.refresh();
    expect(labels(b.L.recent('hindi'))).toEqual(['2020']);
  });

  it('never the Daily Mix or History', async () => {
    const srv = server(), a = page(srv);
    a.L.startRecent({ kind: 'mix', lang: 'hindi' }, 'Daily Mix', '#111111');
    a.L.startRecent({ kind: 'history', lang: 'hindi', day: null }, 'History', '#111111');
    await flush();
    expect(a.L.recent('hindi')).toEqual([]);
    expect(srv.u.recent('hindi')).toEqual([]);
  });

  it('never a queue across languages (Favorites on All): Recent is per language', async () => {
    const srv = server(), a = page(srv);
    a.L.startRecent({ kind: 'fav', lang: 'all', mood: 'all' }, 'Favorites', '#111111');
    a.L.startRecent({ kind: 'fav', lang: 'telugu', mood: 'all' }, 'Favorites · Telugu', '#111111');
    await flush();
    expect(a.L.recent('hindi')).toEqual([]);
    expect(labels(a.L.recent('telugu'))).toEqual(['Favorites · Telugu']);
  });

  it('Shuffle and plain are one card, the latest start wins; two lists with the same label stay two', async () => {
    const srv = server(), a = page(srv);
    a.L.startRecent(year(2020), '2020', '#111111', false);
    a.L.startRecent(year(2020), '2020', '#111111', true);
    a.L.startRecent(year(2021), '2020', '#111111');
    await flush();
    const list = a.L.recent('hindi');
    expect(list.map((x) => [x.year, x.shuffle])).toEqual([[2021, false], [2020, true]]);
  });

  it('a failed write survives a refresh and is retried after the next one, past the backoff', async () => {
    const srv = server(), a = page(srv);
    a.refresh();
    srv.online = false;
    a.L.startRecent(year(2020), '2020', '#111111');
    await flush();
    srv.online = true;
    a.refresh(); // still backing off: nothing sent, the card stays
    await flush();
    expect(labels(a.L.recent('hindi'))).toEqual(['2020']);
    expect(srv.u.recent('hindi')).toEqual([]);
    expect(a.L.pending().retryMs).toBe(5000);
    srv.tick(5001);
    a.refresh();
    await flush();
    expect(srv.u.recent('hindi').map((r) => r.label)).toEqual(['2020']);
    expect(a.L.pending().retryMs).toBe(0);
  });

  it("start A then B with A's POST failing: B shows above A, A is retried first, the server ends with B above A", async () => {
    const srv = server(), a = page(srv);
    a.refresh();
    srv.failNext = 1;
    a.L.startRecent(year(1), 'A', '#111111');
    await flush();
    a.L.startRecent(year(2), 'B', '#111111');
    await flush();
    expect(labels(a.L.recent('hindi'))).toEqual(['B', 'A']);
    expect(srv.u.recent('hindi')).toEqual([]); // B waits behind A
    srv.tick(6000);
    a.refresh();
    await flush();
    expect(srv.u.recent('hindi').map((r) => r.label)).toEqual(['B', 'A']);
    expect(labels(a.L.recent('hindi'))).toEqual(['B', 'A']);
  });

  it("starting yesterday's list again while offline keeps it on top across refreshes, though the server has that recipe", async () => {
    const srv = server(), a = page(srv);
    a.L.startRecent(year(1), 'Old', '#111111');
    await flush();
    a.L.startRecent(year(2), 'Newer', '#111111');
    await flush();
    a.refresh();
    expect(labels(a.L.recent('hindi'))).toEqual(['Newer', 'Old']);
    srv.online = false;
    a.L.startRecent(year(1), 'Old', '#111111');
    await flush();
    a.refresh(); a.refresh();
    expect(labels(a.L.recent('hindi'))).toEqual(['Old', 'Newer']);
  });

  it('a refresh that started before an acknowledgment and lands after it does not undo the order', async () => {
    const srv = server(), a = page(srv);
    a.L.startRecent(year(1), 'A', '#111111');
    await flush();
    a.refresh();
    const token = a.L.beginLoad(), stale = srv.data(); // the poll reads the server now...
    a.L.startRecent(year(2), 'B', '#111111');
    await flush(); // ...B is acknowledged...
    a.L.applyLoad(stale, ['hindi', 'telugu'], token); // ...then the poll lands
    expect(labels(a.L.recent('hindi'))).toEqual(['B', 'A']);
    a.refresh(); // a newer poll: no duplicate, the held acknowledgment is cleared
    expect(labels(a.L.recent('hindi'))).toEqual(['B', 'A']);
    expect(a.L.pending().acked).toBe(0);
  });

  it('a 400 drops that start and the next one goes on', async () => {
    const srv = server(), a = page(srv);
    srv.status = 400;
    a.L.startRecent(year(1), 'Bad', '#111111');
    await flush();
    expect(a.L.recent('hindi')).toEqual([]);
    expect(a.logs[0]).toMatch(/dropped \(400\)/);
    srv.status = 200;
    a.L.startRecent(year(2), 'Good', '#111111');
    await flush();
    expect(srv.u.recent('hindi').map((r) => r.label)).toEqual(['Good']);
  });
});

describe('listener layer: favorites (same behaviour as before the layer)', () => {
  it('a heart flips at once, and the stored favorite takes the server time', async () => {
    const srv = server(), a = page(srv);
    a.refresh();
    const p = a.L.setFavorite('hindi', fav(1), true);
    expect([...a.L.favorites('hindi').keys()]).toEqual(['1|s']);
    expect(await p).toBe(true);
    expect(a.L.favorites('hindi').get('1|s')!.addedAt).toBe(srv.u.favorites('hindi')[0]!.addedAt);
  });

  it('a failed write puts the heart back and reports false', async () => {
    const srv = server(), a = page(srv);
    a.refresh();
    srv.online = false;
    expect(await a.L.setFavorite('hindi', fav(1), true)).toBe(false);
    expect(a.L.favorites('hindi').size).toBe(0);
  });

  it('a pending heart survives a refresh; a refresh that started before the save does not undo it', async () => {
    const srv = server(), a = page(srv);
    a.refresh();
    srv.hold = true;
    const token = a.L.beginLoad(), stale = srv.data();
    const p = a.L.setFavorite('hindi', fav(1), true);
    a.refresh(); // pending: the overlay wins
    expect(a.L.favorites('hindi').has('1|s')).toBe(true);
    srv.hold = false;
    srv.held.splice(0).forEach((r) => r());
    await p;
    a.L.applyLoad(stale, ['hindi', 'telugu'], token); // the older poll lands after the save
    expect(a.L.favorites('hindi').has('1|s')).toBe(true);
  });

  it('a later click on the same song owns the state', async () => {
    const srv = server(), a = page(srv);
    a.refresh();
    srv.hold = true;
    const on = a.L.setFavorite('hindi', fav(1), true);
    const off = a.L.setFavorite('hindi', fav(1), false);
    expect(a.L.favorites('hindi').has('1|s')).toBe(false);
    srv.hold = false;
    srv.held.splice(0).forEach((r) => r());
    await on; await off;
    expect(a.L.favorites('hindi').has('1|s')).toBe(false);
    expect(srv.u.favorites('hindi')).toEqual([]);
  });
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const play = (n: number, o: Partial<Play> = {}): Play => ({ playId: uuid(n), language: 'hindi', tmdbId: 500 + n, songKey: `${500 + n}|song ${n}`, videoId: 'abcdefghijk', playedAt: '2026-12-07T09:00:00.000Z', heardS: 30, ...o });
const heard = (xs: Play[]) => xs.map((p) => [p.playId.slice(-2), p.heardS]);

describe('listener layer: the plays outbox', () => {
  it('a play shows at once, is sent, and moves into the snapshot with the server value', async () => {
    const srv = server(), store = memStore(), a = page(srv, store);
    a.refresh();
    a.L.recordPlay(play(1));
    expect(heard(a.L.plays('hindi'))).toEqual([['01', 30]]);
    await flush();
    expect(srv.u.plays('hindi', '2026-01-01T00:00:00Z').map((p) => p.heardS)).toEqual([30]);
    expect(a.L.pending().plays).toBe(0);
    expect(store.m.size).toBe(0); // nothing waiting: the key is gone
    expect(heard(a.L.plays('hindi'))).toEqual([['01', 30]]); // acknowledged before the next poll: still shown
    a.refresh();
    expect(heard(a.L.plays('hindi'))).toEqual([['01', 30]]); // once the poll lands, one row
  });

  it('entries survive a reload: a new tab adopts a closed tab\'s outbox and sends it', async () => {
    const srv = server(), store = memStore(), a = page(srv, store, 'tab-a');
    srv.online = false;
    a.refresh();
    a.L.recordPlay(play(1));
    a.L.recordPlay(play(2, { language: 'telugu' }));
    await flush();
    a.L.closeTab();
    srv.online = true;
    const b = page(srv, store, 'tab-b');
    expect(heard(b.L.plays('hindi'))).toEqual([['01', 30]]); // every tab shows every outbox
    b.refresh(); // adopts and sends
    await flush();
    expect(srv.u.plays('hindi', '2026-01-01T00:00:00Z')).toHaveLength(1);
    expect(srv.u.plays('telugu', '2026-01-01T00:00:00Z')).toHaveLength(1);
    expect([...store.m.keys()]).toEqual([]);
  });

  it('an acknowledgment of 30 does not clear an entry that has grown to 180 (the race)', async () => {
    const srv = server(), a = page(srv, memStore());
    a.refresh();
    srv.hold = true;
    a.L.recordPlay(play(1, { heardS: 30 }));
    await flush();
    a.L.recordPlay(play(1, { heardS: 180 })); // settles while the 30 is in flight
    srv.hold = false;
    srv.held.splice(0).forEach((r) => r());
    await flush();
    expect(srv.u.plays('hindi', '2026-01-01T00:00:00Z').map((p) => p.heardS)).toEqual([180]);
    expect(a.L.pending().plays).toBe(0);
    expect(srv.posts.map((p) => p.n)).toEqual([1, 1]);
  });

  it('a smaller copy never replaces a larger one', () => {
    const srv = server(), a = page(srv, memStore());
    srv.online = false;
    a.L.recordPlay(play(1, { heardS: 90 }));
    a.L.recordPlay(play(1, { heardS: 30 }));
    expect(heard(a.L.plays('hindi'))).toEqual([['01', 90]]);
  });

  it('a play the server rejects is removed; the others are stored', async () => {
    const srv = server(), a = page(srv, memStore());
    a.refresh();
    srv.hold = true;
    a.L.recordPlay(play(1));
    a.L.recordPlay(play(2, { playId: 'not-a-uuid' })); // the server refuses it (and cannot name it)
    a.L.recordPlay(play(3));
    srv.hold = false;
    srv.held.splice(0).forEach((r) => r());
    await flush();
    expect(srv.u.plays('hindi', '2026-01-01T00:00:00Z').map((p) => p.playId.slice(-2)).sort()).toEqual(['01', '03']);
    expect(a.L.pending().plays).toBe(0);
    expect(a.logs.some((l) => l.includes('not-a-uuid'))).toBe(true);
  });

  it('a 400 batch is split: the bad entry is dropped, the rest are stored, the batch is never resent', async () => {
    const srv = server(), a = page(srv, memStore());
    a.refresh();
    srv.poison.add(uuid(2));
    srv.hold = true;
    for (const n of [1, 2, 3]) a.L.recordPlay(play(n));
    srv.hold = false;
    srv.held.splice(0).forEach((r) => r());
    await flush();
    expect(srv.u.plays('hindi', '2026-01-01T00:00:00Z')).toHaveLength(2);
    expect(a.L.pending().plays).toBe(0);
    expect(a.logs.some((l) => l.includes('dropped (400)'))).toBe(true);
    const n = srv.posts.length;
    a.L.resume();
    await flush();
    expect(srv.posts.length).toBe(n);
  });

  it('40 entries with 400-character song keys go in batches under 24 KB', async () => {
    const srv = server(), a = page(srv, memStore());
    srv.online = false;
    for (let n = 1; n <= 40; n++) a.L.recordPlay(play(n, { songKey: `${500 + n}|${'ं'.repeat(395)}` })); // 3 bytes each in UTF-8
    await flush(); // the failed send finishes
    srv.online = true;
    srv.tick(5000); // past the backoff
    srv.posts.length = 0;
    a.L.resume();
    await flush();
    await flush();
    expect(srv.posts.length).toBeGreaterThan(1);
    expect(Math.max(...srv.posts.map((p) => p.bytes))).toBeLessThanOrEqual(24 * 1024);
    expect(srv.u.plays('hindi', '2026-01-01T00:00:00Z')).toHaveLength(40);
  });

  it('a full outbox drops the oldest; entries older than 90 days are dropped before sending', async () => {
    const srv = server(), a = page(srv, memStore());
    srv.online = false;
    a.L.recordPlay(play(9999, { playedAt: '2026-08-01T00:00:00.000Z' }));
    for (let n = 1; n <= 501; n++) a.L.recordPlay(play(n, { playedAt: new Date(Date.parse('2026-12-01T00:00:00Z') + n * 1000).toISOString() }));
    expect(a.L.pending().plays).toBe(500);
    const ids = new Set(a.L.plays('hindi').map((p) => p.playId));
    expect(ids.has(uuid(9999))).toBe(false);
    expect(ids.has(uuid(1))).toBe(false);
    expect(ids.has(uuid(501))).toBe(true);
  });

  it('a 403 (origin not configured) keeps every entry and backs off; they send once it is fixed', async () => {
    const srv = server(), a = page(srv, memStore());
    a.refresh();
    srv.status = 403;
    a.L.recordPlay(play(1));
    await flush();
    expect(a.L.pending()).toMatchObject({ plays: 1, playsRetryMs: 5000 });
    srv.status = 200;
    a.L.resume(); // still backing off
    await flush();
    expect(a.L.pending().plays).toBe(1);
    srv.tick(5000);
    a.L.resume();
    await flush();
    expect(a.L.pending()).toMatchObject({ plays: 0, playsRetryMs: 0 });
  });

  it('closing the tab sends with keepalive without waiting, and marks the key for adoption', () => {
    const srv = server(), store = memStore(), a = page(srv, store);
    srv.hold = true; // nothing answers
    a.L.recordPlay(play(1));
    a.L.closeTab();
    expect(srv.posts.at(-1)).toMatchObject({ keepalive: true, n: 1 });
    expect(JSON.parse(store.m.get(`mc.plays.${srv.u.personId}.tab-a`)!).closed).toBe(true);
  });
});

describe('listener layer: plays across tabs (no Web Locks)', () => {
  it('two tabs adding plays at the same moment lose nothing', async () => {
    const srv = server(), store = memStore();
    srv.online = false;
    const a = page(srv, store, 'tab-a'), b = page(srv, store, 'tab-b');
    a.L.recordPlay(play(1));
    b.L.recordPlay(play(2));
    a.L.recordPlay(play(3));
    expect(heard(a.L.plays('hindi')).map((x) => x[0]).sort()).toEqual(['01', '02', '03']);
    await flush(); // the failed sends finish
    srv.online = true;
    srv.tick(10_000); // past the backoff
    a.L.resume(); b.L.resume();
    await flush();
    expect(srv.u.plays('hindi', '2026-01-01T00:00:00Z')).toHaveLength(3);
  });

  it('a live tab\'s key is left alone; a stale one is adopted after 3 minutes', () => {
    const srv = server(), store = memStore();
    srv.online = false;
    const a = page(srv, store, 'tab-a'), b = page(srv, store, 'tab-b');
    a.L.recordPlay(play(1));
    b.L.beat();
    expect(b.L.pending().plays).toBe(0);
    srv.tick(3 * 60_000);
    b.L.beat();
    expect(b.L.pending().plays).toBe(1);
    expect(store.m.has(`mc.plays.${srv.u.personId}.tab-a`)).toBe(false);
  });

  it('two tabs adopting the same orphan send a play twice and store it once', async () => {
    const srv = server(), store = memStore();
    srv.online = false;
    const a = page(srv, store, 'tab-a');
    a.L.recordPlay(play(1));
    a.L.closeTab();
    const orphan = store.m.get(`mc.plays.${srv.u.personId}.tab-a`)!;
    const b = page(srv, store, 'tab-b'), c = page(srv, store, 'tab-c');
    b.L.beat();
    store.m.set(`mc.plays.${srv.u.personId}.tab-a`, orphan); // c read it before b removed it
    c.L.beat();
    srv.online = true;
    srv.posts.length = 0;
    b.L.resume(); c.L.resume();
    await flush();
    expect(srv.posts.filter((p) => !p.keepalive)).toHaveLength(2);
    expect(srv.u.plays('hindi', '2026-01-01T00:00:00Z')).toHaveLength(1);
  });

  it('a frozen tab that wakes after being adopted loses nothing', async () => {
    const srv = server(), store = memStore();
    srv.online = false;
    const a = page(srv, store, 'tab-a'), b = page(srv, store, 'tab-b');
    a.L.recordPlay(play(1));
    srv.tick(4 * 60_000); // a is frozen
    b.L.beat(); // adopts
    a.L.recordPlay(play(2)); // a wakes and goes on
    await flush(); // the failed sends finish
    srv.online = true;
    srv.tick(10_000); // past the backoff
    a.L.resume(); b.L.resume();
    await flush();
    expect(srv.u.plays('hindi', '2026-01-01T00:00:00Z')).toHaveLength(2);
  });

  it('a poll that started before an acknowledgment and lands after it does not hide the play', async () => {
    const srv = server(), a = page(srv, memStore());
    a.refresh();
    const token = a.L.beginLoad(), stale = srv.data();
    a.L.recordPlay(play(1));
    await flush();
    expect(a.L.pending().plays).toBe(0);
    a.L.applyLoad(stale, ['hindi', 'telugu'], token);
    expect(heard(a.L.plays('hindi'))).toEqual([['01', 30]]);
  });
});
