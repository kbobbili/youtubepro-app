import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { recipeKey, UserStore } from '../src/music/user-store.ts';

// The page's listener layer (listener-data.md §5), run on its own: the block between the listener-core markers in
// dashboard.html, against a real UserStore standing in for the server.

const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'music', 'dashboard.html');
type Res = { status: number; body?: unknown };
type Send = (path: string, method: string, body: Record<string, unknown>) => Promise<Res>;
type Entry = Record<string, unknown> & { label: string; rkey: string; shuffle: boolean };
type Layer = {
  beginLoad(): number;
  applyLoad(users: unknown, languages: string[], token: number): void;
  resume(): void;
  favorites(l: string): Map<string, { songKey: string; addedAt: string }>;
  setFavorite(l: string, fav: Record<string, unknown>, on: boolean): Promise<boolean>;
  recent(l: string): Entry[];
  startRecent(recipe: Record<string, unknown>, label: string, color: string, shuffle?: boolean): void;
  pending(): { recent: [string, number][]; favorites: number; acked: number; retryMs: number };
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
  u: UserStore; online: boolean; failNext: number; status: number; held: (() => void)[]; hold: boolean;
  tick(ms?: number): void; now(): number; data(): Record<string, unknown>; send: Send;
}
function server(): Srv {
  const u = new UserStore(':memory:');
  let clock = Date.parse('2026-12-07T10:00:00Z');
  const s: Srv = {
    u, online: true, failNext: 0, status: 200,
    held: [], hold: false,
    tick(ms = 1000) { clock += ms; },
    now: () => clock,
    data() {
      const users: Record<string, unknown> = {};
      for (const l of ['hindi', 'telugu']) users[l] = { favorites: u.favorites(l).map(({ language: _l, ...f }) => f), recent: u.recent(l).map(({ language: _l, ...r }) => r) };
      return users;
    },
    send: async (p, method, body) => {
      if (s.hold) await new Promise<void>((r) => s.held.push(r));
      if (!s.online) return { status: 0 };
      if (s.failNext > 0) { s.failNext--; return { status: 503 }; }
      if (s.status !== 200) return { status: s.status };
      clock += 1;
      const at = new Date(clock).toISOString();
      if (p === '/api/recent') {
        const list = u.rememberRecent({ language: body.language as string, recipe: body.recipe as Record<string, unknown>, label: body.label as string, color: body.color as string, shuffle: !!body.shuffle }, at);
        return { status: 200, body: { recent: list.map(({ language: _l, ...r }) => r) } };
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
function page(srv: Srv) {
  const logs: string[] = [];
  const L = makeListener({ send: srv.send, now: srv.now, changed: () => {}, log: (t: string) => logs.push(t) });
  const refresh = () => { const t = L.beginLoad(); L.applyLoad(srv.data(), ['hindi', 'telugu'], t); };
  return { L, logs, refresh };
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
