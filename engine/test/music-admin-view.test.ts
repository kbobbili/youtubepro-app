import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadMusicConfig } from '../src/music/config.ts';
import { serveDashboard } from '../src/music/dashboard.ts';
import { DAY_MS, PeopleError } from '../src/music/people.ts';
import { exportUserDb } from '../src/music/user-backup.ts';
import { UserStore, type Play } from '../src/music/user-store.ts';
import { Store } from '../src/store.ts';
import { seedPerson } from './music-auth-helpers.ts';

// docs/11-music/sharing-phase-6-admin-view.md, slice 1: the admin store path (§3) and server (§4).

const START = Date.parse('2026-12-10T09:00:00.000Z');
const iso = (offsetMs: number) => new Date(START + offsetMs).toISOString();
const tmps: string[] = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mz-admin-')); tmps.push(d); return d; };
afterEach(() => { for (const d of tmps.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

let seq = 0;
const play = (language: string, song: string, playedAt: string, heardS = 200): Play =>
  ({ playId: `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`, language, tmdbId: 1, songKey: `1|${song}`, videoId: `v${song}`.padEnd(11, 'x'), playedAt, heardS });

/** A store on a fixed clock with an owner and a listener who has a device (signed in with an invite). */
function setup(file = ':memory:') {
  const clock = { t: START };
  const u = new UserStore(file, { backupDir: null, now: () => new Date(clock.t) });
  const owner = u.people.inviteOwner('Owner');
  const ownerDev = u.people.redeem(owner.token, 'Laptop');
  const inv = u.people.inviteNew('Ravi');
  const r = u.people.redeem(inv.token, 'Android · Chrome');
  if (!r.ok || !ownerDev.ok) throw new Error('redeem failed');
  return { u, clock, owner: owner.person, ownerDevice: ownerDev.device, ravi: r.person, raviDevice: r.device };
}

/** Rows of a person in every table that can hold them. */
function rowsOf(u: UserStore, personId: string) {
  const n = (sql: string, ...a: string[]) => Number((u.db.prepare(sql).get(...a) as { n: number }).n);
  const devs = 'SELECT device_id FROM devices WHERE person_id = ?';
  return {
    plays: n('SELECT COUNT(*) AS n FROM plays WHERE person_id = ?', personId),
    favorites: n('SELECT COUNT(*) AS n FROM favorites WHERE person_id = ?', personId),
    recent_queues: n('SELECT COUNT(*) AS n FROM recent_queues WHERE person_id = ?', personId),
    daily_mixes: n('SELECT COUNT(*) AS n FROM daily_mixes WHERE person_id = ?', personId),
    pair_codes: n(`SELECT COUNT(*) AS n FROM pair_codes WHERE device_id IN (${devs}) OR approved_by IN (${devs})`, personId, personId),
    invites: n('SELECT COUNT(*) AS n FROM invites WHERE person_id = ?', personId),
    devices: n('SELECT COUNT(*) AS n FROM devices WHERE person_id = ?', personId),
    people: n('SELECT COUNT(*) AS n FROM people WHERE person_id = ?', personId),
  };
}
const totals = (u: UserStore) => Object.fromEntries(['plays', 'favorites', 'recent_queues', 'daily_mixes', 'pair_codes', 'invites', 'devices', 'people']
  .map((t) => [t, Number((u.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n)]));

/** Every kind of listener row for a person: plays in two languages, a favorite, Recent, a Daily Mix. */
function fill(u: UserStore, personId: string, deviceId: string | null, now: string) {
  const d = u.of(personId);
  d.recordPlays([play('hindi', `${personId.slice(0, 4)}a`, iso(-DAY_MS)), play('telugu', `${personId.slice(0, 4)}b`, iso(-2 * DAY_MS))], deviceId, now);
  d.addFavorite({ language: 'hindi', tmdbId: 1, songKey: '1|fav', videoId: 'vfavxxxxxxx' }, now);
  d.rememberRecent({ language: 'hindi', recipe: { kind: 'mood', mood: 'party' }, label: 'Party', color: '#f00', shuffle: false }, now);
  d.saveDailyMix('telugu', '2026-12-10', [{ position: 0, tmdbId: 1, songKey: '1|m', videoId: 'vmxxxxxxxxx', source: 'new' }]);
}

describe('admin store path (§3)', () => {
  it('activity reads a removed person: their plays since `since`, favorites, every device (removed too), no token hash', () => {
    const { u, ravi, raviDevice, owner, ownerDevice } = setup();
    const now = iso(0);
    u.of(ravi.id).recordPlays([play('hindi', 'a', iso(-DAY_MS)), play('telugu', 'b', iso(-40 * DAY_MS)), play('hindi', 'c', iso(-89 * DAY_MS))], raviDevice.id, now);
    u.of(ravi.id).addFavorite({ language: 'telugu', tmdbId: 1, songKey: '1|f', videoId: 'vfxxxxxxxxx' }, now);
    u.of(owner.id).recordPlays([play('hindi', 'owner', iso(-DAY_MS))], ownerDevice.id, now);
    u.people.removePerson(ravi.id);
    expect(() => u.of(ravi.id)).toThrow(); // of() still refuses a removed person

    const a = u.admin.activity(ravi.id, iso(-60 * DAY_MS));
    expect(a.plays.map((p) => [p.songKey, p.language, p.deviceId])).toEqual([['1|a', 'hindi', raviDevice.id], ['1|b', 'telugu', raviDevice.id]]);
    expect(a.plays[0]).toEqual({ language: 'hindi', tmdbId: 1, songKey: '1|a', videoId: 'vaxxxxxxxxx', playedAt: iso(-DAY_MS), heardS: 200, deviceId: raviDevice.id });
    expect(a.favorites.map((f) => f.songKey)).toEqual(['1|f']);
    expect(a.devices).toEqual([{ id: raviDevice.id, label: 'Android · Chrome', createdAt: raviDevice.createdAt, lastSeenAt: raviDevice.lastSeenAt, removedAt: expect.any(String) }]);
    expect(JSON.stringify(a)).not.toMatch(/token|hash|playId/i);
  });

  it('summary: recent within 8 days with song identity; last = newest 10 across languages, newest first; nobody else mixed in', () => {
    const { u, ravi, raviDevice, owner, ownerDevice } = setup();
    const now = iso(0);
    const plays = Array.from({ length: 12 }, (_, i) => play(i % 2 ? 'telugu' : 'hindi', `s${i}`, iso(-(i + 1) * DAY_MS)));
    u.of(ravi.id).recordPlays(plays, raviDevice.id, now);
    u.of(owner.id).recordPlays([play('hindi', 'o', iso(-3600_000))], ownerDevice.id, now);
    const invited = u.people.inviteNew('Amma').person;
    const s = u.admin.summary(iso(-8 * DAY_MS), iso(-90 * DAY_MS));
    const r = s.get(ravi.id)!;
    expect(r.recent.map((p) => p.songKey)).toEqual(['1|s0', '1|s1', '1|s2', '1|s3', '1|s4', '1|s5', '1|s6', '1|s7']);
    expect(r.recent[1]).toEqual({ language: 'telugu', songKey: '1|s1', videoId: 'vs1xxxxxxxx', playedAt: iso(-2 * DAY_MS) });
    expect(r.last).toHaveLength(10);
    expect(r.last.map((p) => p.songKey)).toEqual(plays.slice(0, 10).map((p) => p.songKey));
    expect(s.get(owner.id)!.last.map((p) => p.songKey)).toEqual(['1|o']);
    expect(s.has(invited.id)).toBe(false);
  });

  it('deletePerson refuses the owner, a live listener and an unknown id', () => {
    const { u, owner, ravi } = setup();
    const code = (id: string) => { try { u.admin.deletePerson(id); return 'ok'; } catch (e) { return e instanceof PeopleError ? `${e.status} ${e.code}` : String(e); } };
    expect(code(owner.id)).toBe('409 owner_protected');
    expect(code(ravi.id)).toBe('409 not_removed');
    expect(code('00000000-0000-4000-8000-000000000009')).toBe('404 not_found');
  });

  it('deletes every row of a removed person, pair codes on either column included; other people untouched', () => {
    const { u, owner, ownerDevice, ravi, raviDevice } = setup();
    const now = iso(0);
    // A second device for Ravi (a TV), later removed: its rows still go.
    const inv = u.people.createInvite(ravi.id);
    const tv = u.people.redeem(inv.token, 'Living room TV');
    if (!tv.ok) throw new Error('redeem failed');
    u.people.removeDevice(tv.device.id);
    fill(u, ravi.id, raviDevice.id, now);
    u.of(ravi.id).recordPlays([play('hindi', 'tv', iso(-3600_000))], tv.device.id, now);
    fill(u, owner.id, ownerDevice.id, now);
    const pc = u.db.prepare('INSERT INTO pair_codes (code_hash, pending_hash, created_at, expires_at, approved_by, device_id) VALUES (?,?,?,?,?,?)');
    pc.run('c1', 'p1', now, iso(600_000), ownerDevice.id, tv.device.id); // Ravi's TV paired, approved by the owner
    pc.run('c2', 'p2', now, iso(600_000), raviDevice.id, null); // approved by Ravi's phone
    pc.run('c3', 'p3', now, iso(600_000), null, null); // someone else's pending code
    u.people.removePerson(ravi.id);
    const before = totals(u), mine = rowsOf(u, ravi.id), ownerBefore = rowsOf(u, owner.id);
    expect(mine).toEqual({ plays: 3, favorites: 1, recent_queues: 1, daily_mixes: 1, pair_codes: 2, invites: 2, devices: 2, people: 1 });

    const d = u.admin.deletePerson(ravi.id);
    expect(d.name).toBe('Ravi');
    expect(d.counts).toEqual(mine);
    expect(rowsOf(u, ravi.id)).toEqual({ plays: 0, favorites: 0, recent_queues: 0, daily_mixes: 0, pair_codes: 0, invites: 0, devices: 0, people: 0 });
    const after = totals(u);
    for (const t of Object.keys(before)) expect([t, after[t]]).toEqual([t, before[t]! - mine[t as keyof typeof mine]]);
    expect(rowsOf(u, owner.id)).toEqual({ ...ownerBefore, pair_codes: 0 }); // c1 named the owner's laptop too, but it went with Ravi's TV
    expect((u.db.prepare('SELECT code_hash FROM pair_codes').all() as { code_hash: string }[]).map((r) => r.code_hash)).toEqual(['c3']);
    expect(u.people.person(ravi.id)).toBeNull();
  });

  it('delete after plays expire: a removed person with only people and devices rows is still deletable', () => {
    const { u, ravi, raviDevice } = setup();
    u.of(ravi.id).recordPlays([play('hindi', 'old', iso(0))], raviDevice.id, iso(0));
    u.people.removePerson(ravi.id);
    expect(u.trimPlays(iso(91 * DAY_MS))).toBe(1);
    expect(u.people.listRemoved().map((p) => p.name)).toEqual(['Ravi']);
    u.admin.deletePerson(ravi.id);
    expect(rowsOf(u, ravi.id)).toEqual({ plays: 0, favorites: 0, recent_queues: 0, daily_mixes: 0, pair_codes: 0, invites: 0, devices: 0, people: 0 });
    expect(u.people.listRemoved()).toEqual([]);
  });

  it('after a delete, the next backup export has none of the person\'s rows', () => {
    const dir = tmp(), file = path.join(dir, 'user.db');
    const { u, ravi, raviDevice } = setup(file);
    fill(u, ravi.id, raviDevice.id, iso(0));
    u.people.removePerson(ravi.id);
    const out = path.join(dir, 'export');
    exportUserDb(file, out);
    const text = () => fs.readdirSync(out).map((f) => fs.readFileSync(path.join(out, f), 'utf8')).join('\n');
    expect(text()).toContain(ravi.id);
    u.admin.deletePerson(ravi.id);
    exportUserDb(file, out);
    expect(text()).not.toContain(ravi.id);
    expect(text()).not.toContain(raviDevice.id);
    u.close();
  });
});

const cfg = loadMusicConfig();

async function startServer() {
  const dir = tmp(), dbFile = path.join(dir, 'mediacenter.db'), userDbFile = path.join(dir, 'user.db');
  Store.migrateFile(dbFile, path.join(dir, 'backups'), '2026-12-10T09:00:00.000Z');
  const owner = seedPerson(userDbFile);
  const port = 48000 + Math.floor(Math.random() * 2000);
  const logs: string[] = [];
  const server = serveDashboard({ dbFile, userDbFile, backupDir: path.join(dir, 'backups'), cfg: () => cfg, dailyBudgetUnits: 10_000, port, tmdb: null, log: (l) => logs.push(l) });
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${port}`, origin = `http://localhost:${port}`;
  const call = (cookie: string, method: string, route: string, body?: unknown, o: { origin?: string } = {}) =>
    fetch(`${base}${route}`, { method, headers: { 'content-type': 'application/json', origin: o.origin ?? origin, cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  /** Opens user.db beside the running server (SQLite handles both). */
  const withStore = <T>(fn: (u: UserStore) => T): T => { const u = new UserStore(userDbFile, { backupDir: null }); try { return fn(u); } finally { u.close(); } };
  return { base, userDbFile, owner, logs, call, withStore, close: () => new Promise((r) => server.close(r)) };
}

type PeopleAnswer = { people: { id: string; name: string; removedAt: string | null; devices: unknown[]; invites: unknown[]; activity: { recent: { language: string; songKey: string; videoId: string; playedAt: string }[]; last: { songKey: string }[] } }[] };

describe('admin server (§4)', () => {
  it('GET /api/admin/people: activity on every person; removed people listed after live ones; a deleted person not listed', async () => {
    const s = await startServer();
    try {
      const ravi = seedPerson(s.userDbFile, 'listener', 'Ravi');
      const gone = seedPerson(s.userDbFile, 'listener', 'Kiran');
      const now = new Date().toISOString(), ago = (d: number) => new Date(Date.now() - d * DAY_MS).toISOString();
      s.withStore((u) => {
        u.of(ravi.personId).recordPlays([play('hindi', 'r1', ago(1)), play('telugu', 'r2', ago(3)), play('hindi', 'r3', ago(20))], ravi.deviceId, now);
        u.of(gone.personId).recordPlays([play('hindi', 'k1', ago(2))], gone.deviceId, now);
        u.people.inviteNew('Amma');
      });
      expect((await s.call(s.owner.cookie, 'POST', `/api/admin/people/${gone.personId}/remove`, {})).status).toBe(200);
      let list = await (await s.call(s.owner.cookie, 'GET', '/api/admin/people')).json() as PeopleAnswer;
      expect(list.people.map((p) => [p.name, !!p.removedAt])).toEqual([['Owner', false], ['Amma', false], ['Ravi', false], ['Kiran', true]]);
      const r = list.people.find((p) => p.name === 'Ravi')!;
      expect(r.activity.recent.map((p) => [p.language, p.songKey])).toEqual([['hindi', '1|r1'], ['telugu', '1|r2']]);
      expect(r.activity.last.map((p) => p.songKey)).toEqual(['1|r1', '1|r2', '1|r3']);
      expect(list.people.find((p) => p.name === 'Amma')!.activity).toEqual({ recent: [], last: [] });
      const k = list.people.find((p) => p.name === 'Kiran')!;
      expect([k.devices, k.invites, k.activity.last.length]).toEqual([[], [], 1]);
      expect(JSON.stringify(list)).not.toMatch(/token|hash/i);

      expect((await s.call(s.owner.cookie, 'POST', `/api/admin/people/${gone.personId}/delete`, {})).status).toBe(200);
      list = await (await s.call(s.owner.cookie, 'GET', '/api/admin/people')).json() as PeopleAnswer;
      expect(list.people.map((p) => p.name)).toEqual(['Owner', 'Amma', 'Ravi']);
    } finally { await s.close(); }
  });

  it('GET /api/admin/people/<id>/activity: owner 200 (a removed person too), listener 403, no session 401, bad id 404', async () => {
    const s = await startServer();
    try {
      const ravi = seedPerson(s.userDbFile, 'listener', 'Ravi');
      const now = new Date().toISOString();
      s.withStore((u) => {
        u.of(ravi.personId).recordPlays([play('hindi', 'a', now), play('telugu', 'b', now)], ravi.deviceId, now);
        u.of(ravi.personId).addFavorite({ language: 'hindi', tmdbId: 1, songKey: '1|a', videoId: 'vaxxxxxxxxx' }, now);
      });
      const route = `/api/admin/people/${ravi.personId}/activity`;
      const res = await s.call(s.owner.cookie, 'GET', route);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      const a = await res.json() as { person: { name: string; removedAt: string | null }; plays: { language: string; deviceId: string }[]; favorites: unknown[]; devices: { id: string; label: string }[] };
      expect(a.person).toMatchObject({ name: 'Ravi', removedAt: null });
      expect(a.plays.map((p) => [p.language, p.deviceId]).sort()).toEqual([['hindi', ravi.deviceId], ['telugu', ravi.deviceId]]);
      expect(a.favorites).toHaveLength(1);
      expect(a.devices.map((d) => d.id)).toEqual([ravi.deviceId]);
      expect(JSON.stringify(a)).not.toMatch(/token|hash|playId/i);

      expect((await s.call(ravi.cookie, 'GET', route)).status).toBe(403);
      expect((await fetch(`${s.base}${route}`)).status).toBe(401);
      expect((await s.call(s.owner.cookie, 'GET', '/api/admin/people/not-a-uuid/activity')).status).toBe(404);
      expect((await s.call(s.owner.cookie, 'GET', '/api/admin/people/00000000-0000-4000-8000-000000000009/activity')).status).toBe(404);
      expect((await s.call(s.owner.cookie, 'POST', route, {})).status).toBe(405);

      // a removed person is still readable, devices marked removed
      expect((await s.call(s.owner.cookie, 'POST', `/api/admin/people/${ravi.personId}/remove`, {})).status).toBe(200);
      const b = await (await s.call(s.owner.cookie, 'GET', route)).json() as typeof a & { devices: { removedAt: string | null }[] };
      expect(b.person.removedAt).toBeTruthy();
      expect(b.plays).toHaveLength(2);
      expect(b.devices[0]!.removedAt).toBeTruthy();
    } finally { await s.close(); }
  });

  it('POST …/delete: removed listener 200 and logged with counts; live 409; owner 409 owner_protected; listener 403; foreign Origin 403; unknown 404', async () => {
    const s = await startServer();
    try {
      const ravi = seedPerson(s.userDbFile, 'listener', 'Ravi');
      const amma = seedPerson(s.userDbFile, 'listener', 'Amma');
      s.withStore((u) => fill(u, ravi.personId, ravi.deviceId, new Date().toISOString()));
      const del = (cookie: string, id: string, o?: { origin?: string }) => s.call(cookie, 'POST', `/api/admin/people/${id}/delete`, {}, o);
      expect(await (await del(s.owner.cookie, ravi.personId)).json()).toEqual({ error: 'remove first', code: 'not_removed' });
      expect((await del(s.owner.cookie, ravi.personId)).status).toBe(409);
      const own = await del(s.owner.cookie, s.owner.personId);
      expect([own.status, ((await own.json()) as { code: string }).code]).toEqual([409, 'owner_protected']);
      expect((await del(amma.cookie, ravi.personId)).status).toBe(403);
      expect((await del(s.owner.cookie, '00000000-0000-4000-8000-000000000009')).status).toBe(404);
      expect((await del(s.owner.cookie, 'not-a-uuid')).status).toBe(404);

      expect((await s.call(s.owner.cookie, 'POST', `/api/admin/people/${ravi.personId}/remove`, {})).status).toBe(200);
      expect((await del(s.owner.cookie, ravi.personId, { origin: 'https://evil.example' })).status).toBe(403);
      const ammaBefore = s.withStore((u) => rowsOf(u, amma.personId));
      expect(await (await del(s.owner.cookie, ravi.personId)).json()).toEqual({ ok: true });
      expect(s.withStore((u) => rowsOf(u, ravi.personId))).toEqual({ plays: 0, favorites: 0, recent_queues: 0, daily_mixes: 0, pair_codes: 0, invites: 0, devices: 0, people: 0 });
      expect(s.withStore((u) => rowsOf(u, amma.personId))).toEqual(ammaBefore);
      expect(s.logs).toContain(`person deleted: Ravi (${ravi.personId}) by Owner; rows: plays 2, favorites 1, recent_queues 1, daily_mixes 1, pair_codes 0, invites 1, devices 1, people 1`);
      expect((await del(s.owner.cookie, ravi.personId)).status).toBe(404);
    } finally { await s.close(); }
  });

  it('the owner\'s /api/data poll carries no other person\'s activity', async () => {
    const s = await startServer();
    try {
      const ravi = seedPerson(s.userDbFile, 'listener', 'Ravi');
      const now = new Date().toISOString();
      s.withStore((u) => u.of(ravi.personId).recordPlays([play('hindi', 'ravisong', now)], ravi.deviceId, now));
      const body = await (await s.call(s.owner.cookie, 'GET', '/api/data')).text();
      expect(body).not.toContain('ravisong');
      expect(body).not.toContain(ravi.personId);
    } finally { await s.close(); }
  });
});

// Slice 2: the People row's numbers (§5.1), run from the page's history-core block (no DOM), in a time zone with
// daylight saving, as the History tests.
describe('People row: This week and Last played (§5.1)', () => {
  const PAGE = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', 'src', 'music', 'dashboard.html'), 'utf8');
  type Ref = { language: string; songKey: string; videoId: string; playedAt: string };
  type Song = { songKey: string; videoId: string; song: string };
  const load = () => {
    const block = /\/\* history-core:begin[^\n]*\n([\s\S]*?)\/\* history-core:end \*\//.exec(PAGE)![1];
    return new Function(`${block}\nreturn { peopleWeek, historyView };`)() as {
      peopleWeek: (a: { recent: Ref[]; last: Ref[] } | undefined, now: number, songOf: (p: Ref) => Song | null) => { days: number[]; total: number; last: Song | null };
      historyView: (plays: unknown[], now: number, songOf: (p: Ref) => Song | null, sel: unknown) => { total: { plays: number } };
    };
  };
  const TZ0 = process.env.TZ;
  afterEach(() => { process.env.TZ = TZ0; });
  const catalog: Song[] = [{ songKey: '1|a', videoId: 'va', song: 'Kesariya' }, { songKey: '1|b', videoId: 'vb', song: 'Tum Hi Ho' }];
  const songOf = (p: Ref) => (p.language === 'hindi' && (catalog.find((s) => s.songKey === p.songKey) ?? catalog.find((s) => s.videoId === p.videoId))) || null;
  const ref = (songKey: string, playedAt: Date, videoId = 'gone', language = 'hindi'): Ref => ({ language, songKey, videoId, playedAt: playedAt.toISOString() });

  it('counts 7 local days, oldest first, leaves out songs gone from the catalog, and matches History\'s count for the same week', () => {
    process.env.TZ = 'America/New_York';
    const { peopleWeek, historyView } = load();
    const now = new Date(2026, 10, 3, 9, 0).getTime(); // Tue 3 Nov 2026, two days after the DST change
    const recent = [
      ref('1|a', new Date(2026, 10, 3, 0, 5)), // today, just after midnight
      ref('1|a', new Date(2026, 10, 2, 23, 55)), // yesterday
      ref('1|old', new Date(2026, 10, 2, 22, 0), 'vb'), // key changed, video still in the catalog: counts
      ref('1|gone', new Date(2026, 10, 1, 12, 0)), // song gone: not counted
      ref('1|b', new Date(2026, 9, 28, 0, 0)), // the oldest day's local midnight: in
      ref('1|b', new Date(2026, 9, 27, 23, 59)), // the day before the window: out
    ];
    const w = peopleWeek({ recent, last: [] }, now, songOf);
    expect(w.days).toEqual([1, 0, 0, 0, 0, 2, 1]);
    expect(w.total).toBe(4);
    const plays = recent.map((r, i) => ({ ...r, playId: String(i), heardS: 60 }));
    const h = historyView(plays, now, songOf, { day: null, mood: 'all', fav: false, repeats: false, isFav: () => false });
    expect(h.total.plays).toBe(w.total);
  });

  it('Last played is the newest play whose song is still in the catalog, or null; no activity counts zero', () => {
    const { peopleWeek } = load();
    const now = Date.now();
    const last = [ref('1|gone', new Date(now - 60_000)), ref('1|b', new Date(now - 120_000)), ref('1|a', new Date(now - 180_000))];
    expect(peopleWeek({ recent: [], last }, now, songOf).last?.song).toBe('Tum Hi Ho');
    expect(peopleWeek({ recent: [], last: [last[0]!] }, now, songOf).last).toBeNull();
    expect(peopleWeek(undefined, now, songOf)).toEqual({ days: [0, 0, 0, 0, 0, 0, 0], total: 0, last: null });
  });

  it('the People list says songs, never plays, and drops the Devices column', () => {
    const i = PAGE.indexOf('function renderPeople()'), j = PAGE.indexOf("// ---- A person's page", i);
    const list = PAGE.slice(i, j);
    expect(list).toContain('<span>This week</span><span>Last played</span><span>Last seen</span>');
    expect(list).not.toMatch(/<span>Devices<\/span>/);
    // Counts say songs (code only, not comments); "Play <song>" on the Last played button is an action, not a count.
    const code = list.replace(/\/\/[^\n]*/g, '').replace(/peopleWeek|playedAt|data-pplay|aria-label="Play /g, '');
    expect(code).not.toMatch(/\bplays?\b/i);
    expect(list).toContain('nSongs(wk.total)');
  });

  it('the page script still compiles (a duplicate declaration stops the whole page)', () => {
    const scripts = [...PAGE.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
    expect(scripts.length).toBeGreaterThan(0);
    for (const js of scripts) expect(() => new Function(js)).not.toThrow();
  });
});
