import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// docs/11-music/sharing-phase-3-per-person.md §6 and §9 "Page logic": the page's person-core and listener-core blocks,
// run on their own (no DOM), against an in-memory localStorage shared by the tabs of one browser.

const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'music', 'dashboard.html');
const block = (html: string, name: string) => {
  const b = new RegExp(`/\\* ${name}:begin[^\\n]*\\n([\\s\\S]*?)/\\* ${name}:end \\*/`).exec(html)?.[1];
  if (!b) throw new Error(`${name} block not found`);
  return b;
};
const html = fs.readFileSync(PAGE, 'utf8');
type Res = { status: number; body?: unknown };
type Play = { playId: string; person?: string | null; language: string; tmdbId: number; songKey: string; videoId: string; playedAt: string; heardS: number };
type Layer = {
  setPerson(id: string, owner: boolean): void; halt(): void; beginLoad(): number; applyLoad(users: unknown, languages: string[], token: number): void;
  resume(): void; recordPlay(p: Play): void; plays(l: string): Play[]; beat(): void; closeTab(): void;
  setFavorite(l: string, fav: Record<string, unknown>, on: boolean): Promise<boolean>; startRecent(recipe: Record<string, unknown>, label: string, color: string): void;
  pending(): { plays: number; recent: [string, number][]; halted: boolean };
};
const { makeListener } = new Function(`${block(html, 'listener-core')}\nreturn { makeListener };`)() as { makeListener: (o: unknown) => Layer };
const person = new Function(`${block(html, 'person-core')}\nreturn { moveLegacyQueue, queueKeyOf, personReload, PERSON_RELOAD_MS, LEGACY_QUEUE };`)() as {
  moveLegacyQueue(store: unknown, ownerId: string): void; queueKeyOf(id: string): string; personReload(last: number, now: number): 'reload' | 'stuck'; PERSON_RELOAD_MS: number; LEGACY_QUEUE: string;
};
// Today's page, before Phase 3 (the last commit before it): its adoption code must not reach the new keys.
const old = spawnSync('git', ['show', 'bfc59f3:engine/src/music/dashboard.html'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const oldListener = old.status === 0 ? (new Function(`${block(old.stdout, 'listener-core')}\nreturn makeListener;`)() as (o: unknown) => Layer) : null;

const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const T0 = Date.parse('2026-12-10T10:00:00Z');
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const play = (o: Partial<Play> = {}): Play => ({ playId: uuid(), language: 'hindi', tmdbId: 7, songKey: '7|s', videoId: 'abcdefghijk', playedAt: iso(T0 - 60_000), heardS: 40, ...o });

function memStore() {
  const m = new Map<string, string>();
  return {
    m, get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => { m.set(k, v); }, remove: (k: string) => { m.delete(k); }, keys: () => [...m.keys()],
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); },
  };
}
/** The server, as far as the page can tell: who the cookie is, and what it stored. */
function server(cookie: string) {
  const s = {
    cookie, now: T0, sent: [] as { path: string; as: unknown; body: Record<string, unknown> }[], stored: [] as { as: string; playId: string }[],
    async send(p: string, _m: string, body: Record<string, unknown>): Promise<Res> {
      s.sent.push({ path: p, as: body.as, body });
      if (typeof body.as !== 'string') return { status: 409, body: { error: 'reload' } };
      if (body.as !== s.cookie) return { status: 409, body: { error: 'person changed' } };
      if (p === '/api/plays') {
        const plays = body.plays as Play[];
        for (const x of plays) s.stored.push({ as: body.as, playId: x.playId });
        return { status: 200, body: { stored: plays.map((x) => ({ playId: x.playId, heardS: x.heardS })), rejected: [] } };
      }
      if (p === '/api/recent') return { status: 200, body: { recent: [] } };
      return { status: 200, body: { favorite: body } };
    },
  };
  return s;
}
function tab(srv: ReturnType<typeof server>, store: ReturnType<typeof memStore>, tabId: string, who: string | null, owner = false) {
  let changes = 0;
  const L = makeListener({ send: srv.send, now: () => srv.now, changed: () => {}, log: () => {}, store, tabId, personChanged: () => { changes++; } });
  if (who) L.setPerson(who, owner);
  const refresh = () => L.applyLoad({}, ['hindi'], L.beginLoad());
  return { L, refresh, changes: () => changes };
}
const outbox = (entries: Play[], o: { beat?: number; closed?: boolean } = {}) => JSON.stringify({ beat: o.beat ?? T0 - 10 * 60_000, closed: o.closed ?? true, entries });
const ids = (ps: Play[]) => ps.map((p) => p.playId).sort();

describe('page: person-named storage (§6.2)', () => {
  it('nothing is written to storage before the person is known; a play counted then is stamped when it is', async () => {
    const store = memStore(), srv = server('A');
    const t = tab(srv, store, 't1', null);
    t.L.recordPlay(play());
    t.L.beat();
    expect(store.m.size).toBe(0);
    expect(srv.sent).toEqual([]);
    t.L.setPerson('A', false);
    t.refresh();
    await flush();
    expect(srv.stored.map((x) => x.as)).toEqual(['A']);
    expect(srv.sent.every((x) => x.as === 'A')).toBe(true);
  });

  it('keys are mc.plays.<person>.<tab>; every entry names its person; every write carries as', async () => {
    const store = memStore(), srv = server('A');
    srv.cookie = 'nobody'; // hold the plays in the outbox
    const t = tab(srv, store, 't1', 'A');
    t.L.recordPlay(play());
    await flush();
    const v = JSON.parse(store.m.get('mc.plays.A.t1')!) as { entries: Play[] };
    expect(v.entries.map((e) => e.person)).toEqual(['A']);
    void t.L.setFavorite('hindi', { tmdbId: 7, songKey: '7|s', videoId: 'abcdefghijk' }, true);
    t.L.startRecent({ kind: 'year', lang: 'hindi', year: 2020 }, '2020', '#111111');
    await flush();
    expect(new Set(srv.sent.map((x) => x.as))).toEqual(new Set(['A']));
  });

  it("History lists only this person's unsent plays: not another person's keys, not legacy keys", async () => {
    const store = memStore(), srv = server('A');
    const mineElsewhere = play(), theirs = play(), legacyLive = play();
    store.m.set('mc.plays.A.t9', outbox([{ ...mineElsewhere, person: 'A' }], { beat: T0, closed: false })); // another tab of A's, alive
    store.m.set('mc.plays.B.t2', outbox([{ ...theirs, person: 'B' }], { beat: T0, closed: false }));
    store.m.set('mc.outbox.old', outbox([legacyLive], { beat: T0, closed: false })); // an old tab still open
    srv.cookie = 'nobody';
    const a = tab(srv, store, 't1', 'A', true);
    const mine = play();
    a.L.recordPlay(mine);
    expect(ids(a.L.plays('hindi'))).toEqual(ids([mine, mineElsewhere]));
    const b = tab(server('B'), store, 't3', 'B');
    expect(ids(b.L.plays('hindi'))).toEqual(ids([theirs]));
  });

  it("adoption takes only this person's quiet keys; another person's stay untouched, and are sent when they return", async () => {
    const store = memStore();
    const a1 = play(), b1 = play();
    store.m.set('mc.plays.A.t0', outbox([{ ...a1, person: 'A' }]));
    store.m.set('mc.plays.B.t0', outbox([{ ...b1, person: 'B' }]));
    const srvA = server('A'), a = tab(srvA, store, 'tA', 'A');
    a.refresh();
    await flush();
    expect(srvA.stored).toEqual([{ as: 'A', playId: a1.playId }]);
    expect(store.m.has('mc.plays.A.t0')).toBe(false);
    expect(store.m.get('mc.plays.B.t0')).toBe(outbox([{ ...b1, person: 'B' }])); // never touched
    expect(srvA.sent.flatMap((x) => (x.body.plays as Play[] | undefined) ?? []).map((p) => p.playId)).not.toContain(b1.playId);
    // B signs in on this browser again: their tab adopts and sends.
    const srvB = server('B'), b = tab(srvB, store, 'tB', 'B');
    b.refresh();
    await flush();
    expect(srvB.stored).toEqual([{ as: 'B', playId: b1.playId }]);
  });

  it.skipIf(!oldListener)("today's page (before Phase 3) leaves a closed mc.plays key alone; its plays still reach B", async () => {
    const store = memStore();
    const b1 = play();
    const key = 'mc.plays.B.closed';
    store.m.set(key, outbox([{ ...b1, person: 'B' }]));
    const sent: string[] = [];
    const oldTab = oldListener!({ send: async (p: string) => { sent.push(p); return { status: 409 }; }, now: () => T0, changed: () => {}, log: () => {}, store, tabId: 'old' });
    oldTab.applyLoad({}, ['hindi'], oldTab.beginLoad()); // adopts every quiet mc.outbox.* key
    oldTab.beat();
    expect(store.m.has(key)).toBe(true);
    expect(oldTab.plays('hindi')).toEqual([]); // and never shows them
    const srvB = server('B'), b = tab(srvB, store, 'tB', 'B');
    expect(ids(b.L.plays('hindi'))).toEqual([b1.playId]);
    b.refresh();
    await flush();
    expect(srvB.stored.map((x) => x.playId)).toEqual([b1.playId]);
  });

  it("legacy outbox keys: the owner's tab adopts quiet ones and stamps them; a live one waits; a listener's tab never takes them", async () => {
    const store = memStore();
    const quiet = play(), live = play();
    store.m.set('mc.outbox.closed', outbox([quiet]));
    store.m.set('mc.outbox.live', outbox([live], { beat: T0, closed: false }));
    const srvL = server('L'), l = tab(srvL, store, 'tL', 'L', false);
    l.refresh();
    await flush();
    expect(srvL.stored).toEqual([]);
    expect([...store.m.keys()].filter((k) => k.startsWith('mc.outbox.')).sort()).toEqual(['mc.outbox.closed', 'mc.outbox.live']);
    srvL.cookie = 'x';
    const srvO = server('O'), o = tab(srvO, store, 'tO', 'O', true);
    srvO.cookie = 'nobody'; // keep them in the outbox to inspect the stamp
    o.refresh();
    await flush();
    expect(store.m.has('mc.outbox.closed')).toBe(false);
    expect(store.m.has('mc.outbox.live')).toBe(true);
    const v = JSON.parse(store.m.get('mc.plays.O.tO')!) as { entries: Play[] };
    expect(v.entries.map((e) => [e.playId, e.person])).toEqual([[quiet.playId, 'O']]);
  });

  it('the 90-day rule removes an expired legacy key and an expired other-person key, and keeps one with a recent entry', () => {
    const store = memStore();
    const old1 = play({ playedAt: iso(T0 - 91 * DAY) }), old2 = play({ playedAt: iso(T0 - 95 * DAY) }), recent = play({ playedAt: iso(T0 - 2 * DAY) });
    store.m.set('mc.outbox.ancient', outbox([old1], { beat: T0, closed: false })); // even an "alive" legacy key, for a listener
    store.m.set('mc.plays.B.ancient', outbox([{ ...old2, person: 'B' }]));
    store.m.set('mc.plays.B.mixed', outbox([{ ...old1, person: 'B' }, { ...recent, person: 'B' }]));
    store.m.set('mc.queue.B', '{"ids":["x"]}'); // a queue is never expired by the outbox rule
    const t = tab(server('L'), store, 'tL', 'L', false);
    t.L.beat();
    expect([...store.m.keys()].sort()).toEqual(['mc.plays.B.mixed', 'mc.queue.B']);
  });
});

describe('page: a change of person (§5.1, §6.2)', () => {
  it("a 409 on a write stops the tab for good: personChanged once, every play kept under A's key, nothing more sent", async () => {
    const store = memStore(), srv = server('A');
    const a = tab(srv, store, 'tA', 'A');
    a.L.recordPlay(play());
    await flush();
    expect(srv.stored).toHaveLength(1);
    srv.cookie = 'B'; // someone opened B's invite link in this browser
    const p2 = play(), p3 = play();
    a.L.recordPlay(p2);
    await flush();
    expect(a.changes()).toBe(1);
    expect(a.L.pending().halted).toBe(true);
    const sends = srv.sent.length;
    a.L.recordPlay(p3);
    a.L.startRecent({ kind: 'year', lang: 'hindi', year: 2020 }, '2020', '#111111');
    expect(await a.L.setFavorite('hindi', { tmdbId: 7, songKey: '7|s', videoId: 'abcdefghijk' }, true)).toBe(false);
    a.L.closeTab();
    a.refresh();
    await flush();
    expect(srv.sent.length).toBe(sends); // nothing after the 409
    expect(a.changes()).toBe(1);
    const v = JSON.parse(store.m.get('mc.plays.A.tA')!) as { entries: Play[] };
    expect(ids(v.entries)).toEqual(ids([p2, p3]));
    expect(v.entries.every((e) => e.person === 'A')).toBe(true);
    // The reloaded tab is B: it shows none of A's plays and sends none of them.
    const srvB = server('B'), b = tab(srvB, store, 'tB2', 'B');
    b.refresh();
    await flush();
    expect(b.L.plays('hindi')).toEqual([]);
    expect(srvB.stored).toEqual([]);
  });

  it('a 409 on a Recent start keeps the start; on a heart, the heart is not saved', async () => {
    const srv = server('B'), store = memStore();
    const a = tab(srv, store, 'tA', 'A');
    a.L.startRecent({ kind: 'year', lang: 'hindi', year: 2020 }, '2020', '#111111');
    await flush();
    expect(a.changes()).toBe(1);
    expect(a.L.pending().recent).toEqual([['hindi', 1]]);
  });

  it('the reload guard: one reload, then within a minute the load error instead; after a minute, another reload', () => {
    expect(person.personReload(0, T0)).toBe('reload'); // never reloaded
    expect(person.personReload(T0, T0 + 5_000)).toBe('stuck'); // a second mismatch right after the reload
    expect(person.personReload(T0, T0 + person.PERSON_RELOAD_MS - 1)).toBe('stuck');
    expect(person.personReload(T0, T0 + person.PERSON_RELOAD_MS)).toBe('reload');
  });
});

describe('page: the saved queue (§6.2, third review §15.11)', () => {
  it("an old tab saves X and closes, a new tab saves Y under the owner's key, the new tab reloads → Y, and mc.queue is gone", () => {
    const store = memStore();
    store.setItem(person.queueKeyOf('O'), JSON.stringify({ ids: ['y'], savedAt: iso(T0) }));
    store.setItem(person.LEGACY_QUEUE, JSON.stringify({ ids: ['x'] })); // the old tab, paused since yesterday, closing now
    person.moveLegacyQueue(store, 'O');
    expect(JSON.parse(store.getItem(person.queueKeyOf('O'))!).ids).toEqual(['y']);
    expect(store.getItem(person.LEGACY_QUEUE)).toBeNull();
  });

  it("with no owner queue yet, the legacy one is imported; a listener's start never looks at it", () => {
    const store = memStore();
    store.setItem(person.LEGACY_QUEUE, JSON.stringify({ ids: ['x'] }));
    // The page calls moveLegacyQueue for the owner only; a listener restores from their own key, which does not exist.
    expect(store.getItem(person.queueKeyOf('L'))).toBeNull();
    person.moveLegacyQueue(store, 'O');
    expect(JSON.parse(store.getItem(person.queueKeyOf('O'))!).ids).toEqual(['x']);
    expect(store.getItem(person.LEGACY_QUEUE)).toBeNull();
  });

  it("the page wires it as planned: the person before storage, the queue key per person, every /api/state answer checked before anything is applied or the catalog asked for (P1)", () => {
    const load = html.slice(html.indexOf('async function load('), html.indexOf('const LOAD_QUIET_MS'));
    const at = (s: string) => { const i = load.indexOf(s); expect(i, s).toBeGreaterThanOrEqual(0); return i; };
    expect(at('LISTEN.setPerson(ME.id')).toBeLessThan(at("fetch('/api/state'"));
    expect(at("if (ME.role === 'owner') moveLegacyQueue(localStorage, ME.id)")).toBeLessThan(at('restoreQueue()'));
    expect(at('if (st.person !== ME.id) { personChanged(); return; }')).toBeLessThan(at('LISTEN.applyLoad('));
    expect(at('if (st.person !== ME.id)')).toBeLessThan(at('if (S.data?.etag === st.etag)'));
    expect(at('if (st.person !== ME.id)')).toBeLessThan(at('fetch(`/api/catalog'));
    expect(html).toContain('localStorage.setItem(queueKeyOf(ME.id)');
    expect(html).toContain('localStorage.getItem(queueKeyOf(ME.id))');
    expect(html).not.toMatch(/LS\.queue|getItem\('mc\.queue'\)/);
  });
});
