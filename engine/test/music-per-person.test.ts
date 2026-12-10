import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { loadMusicConfig } from '../src/music/config.ts';
import { allowedOrigins, checkFavoriteWrite, checkPlaysWrite, checkRecentWrite, serveDashboard } from '../src/music/dashboard.ts';
import { buildFromExport, exportUserDb, readExportDir } from '../src/music/user-backup.ts';
import { PersonData, PLAY_ID_IN_USE, RECENT_KEPT, USER_MIGRATIONS, UserStore, type MixEntry, type Play } from '../src/music/user-store.ts';
import { Store } from '../src/store.ts';
import { personOf, seedPerson } from './music-auth-helpers.ts';

// docs/11-music/sharing-phase-3-per-person.md: slices 1 (store) and 2 (server), §9 unit and server tests.

const NOW = '2026-12-10T09:00:00.000Z';
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.parse(NOW) - days * DAY).toISOString();
const tmps: string[] = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mz-pp-')); tmps.push(d); return d; };
afterEach(() => { for (const d of tmps.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const play = (o: Partial<Play> = {}): Play => ({ playId: uuid(), language: 'hindi', tmdbId: 7, songKey: '7|song', videoId: 'abcdefghijk', playedAt: ago(1), heardS: 45, ...o });
const fav = (k: number, video = `v${k}`) => ({ language: 'hindi', tmdbId: k, songKey: `${k}|s`, videoId: video });
const mix = (k: string): MixEntry[] => [{ position: 1, tmdbId: 1, songKey: k, videoId: k, source: 'new' }];
const recent = (year: number) => ({ language: 'hindi', recipe: { kind: 'year', lang: 'hindi', year }, label: `${year}`, color: '#111111', shuffle: false });

/** A v4 file (the schema Phase 2 shipped), with rows in every listener table and, optionally, an owner. */
function v4File(dir: string, o: { owner?: boolean; rows?: boolean } = {}): string {
  const file = path.join(dir, 'user.db');
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE meta (schema_version INTEGER NOT NULL); INSERT INTO meta VALUES (4);');
  for (const m of USER_MIGRATIONS.slice(0, 4)) db.exec(m as string);
  if (o.owner) db.exec("INSERT INTO people VALUES ('owner-1', 'Me', 'owner', '2026-12-09T00:00:00Z', NULL)");
  if (o.rows !== false) {
    db.prepare('INSERT INTO favorites VALUES (?,?,?,?,?)').run('hindi', 1, '1|a', 'va', '2026-12-01T00:00:00Z');
    db.prepare('INSERT INTO favorites VALUES (?,?,?,?,?)').run('telugu', 2, '2|b', 'vb', '2026-12-02T00:00:00Z');
    db.prepare('INSERT INTO recent_queues VALUES (?,?,?,?,?,?,?)').run('hindi', '{"kind":"year"}', '{"kind":"year"}', '2020', '#111111', 0, '2026-12-03T00:00:00Z');
    db.prepare('INSERT INTO plays VALUES (?,?,?,?,?,?,?)').run(uuid(), 'hindi', 1, '1|a', 'va', ago(1), 60);
    db.prepare('INSERT INTO daily_mixes VALUES (?,?,?,?,?,?,?)').run('hindi', '2026-12-10', 1, 1, '1|a', 'va', 'favorite');
    db.prepare('INSERT INTO mood_corrections VALUES (?,?,?,?,?,?)').run('hindi', 1, '1|a', 'va', 'party', NOW);
  }
  db.close();
  return file;
}
const counts = (db: DatabaseSync) => Object.fromEntries(['favorites', 'recent_queues', 'plays', 'daily_mixes', 'mood_corrections'].map((t) => [t, (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n]));
const version = (file: string) => { const db = new DatabaseSync(file); try { return (db.prepare('SELECT schema_version AS v FROM meta').get() as { v: number }).v; } finally { db.close(); } };

describe('migration v4 → v5 (§3)', () => {
  it('every row becomes the owner\'s; counts kept; the v4 copy is written first; plays have no device', () => {
    const dir = tmp(), file = v4File(dir, { owner: true }), backups = path.join(dir, 'backups');
    const u = new UserStore(file, { backupDir: backups, now: () => new Date(NOW) });
    expect(version(file)).toBe(5);
    expect(counts(u.db)).toEqual({ favorites: 2, recent_queues: 1, plays: 1, daily_mixes: 1, mood_corrections: 1 });
    for (const t of ['favorites', 'recent_queues', 'plays', 'daily_mixes']) {
      expect((u.db.prepare(`SELECT DISTINCT person_id FROM ${t}`).all() as { person_id: string }[]).map((r) => r.person_id)).toEqual(['owner-1']);
    }
    expect(u.db.prepare('SELECT device_id FROM plays').get()).toEqual({ device_id: null });
    const me = u.of('owner-1');
    expect(me.favorites().map((f) => f.songKey)).toEqual(['2|b', '1|a']);
    expect(me.recent('hindi').map((r) => r.label)).toEqual(['2020']);
    expect(me.plays('hindi', ago(8))).toHaveLength(1);
    expect(me.dailyMix('hindi', '2026-12-10')).toHaveLength(1);
    expect(u.people.list().map((p) => p.id)).toEqual(['owner-1']); // nobody new
    u.close();
    expect(fs.readdirSync(backups)).toEqual(['user-v4-20261210T090000.db']);
    expect(version(path.join(backups, 'user-v4-20261210T090000.db'))).toBe(4);
  });

  it('an empty database makes no owner', () => {
    const u = new UserStore(':memory:');
    expect(u.people.owner()).toBeNull();
    const dir = tmp(), file = v4File(dir, { rows: false });
    const v = new UserStore(file, { backupDir: null });
    expect(v.people.owner()).toBeNull();
    v.close();
  });

  it('rows with no owner make one owner, named Owner, who gets every row; invite --owner then signs them in', () => {
    const dir = tmp(), file = v4File(dir);
    const u = new UserStore(file, { backupDir: null, now: () => new Date(NOW) });
    const owner = u.people.owner()!;
    expect(owner).toMatchObject({ name: 'Owner', role: 'owner', createdAt: NOW });
    expect(u.of(owner.id).favorites()).toHaveLength(2);
    const again = u.people.inviteOwner('Bobbi'); // the recovery command: a link for the existing owner
    expect(again.created).toBe(false);
    expect(again.person.id).toBe(owner.id);
    expect(u.people.redeem(again.token, 'Laptop').ok).toBe(true);
    u.close();
  });

  it('a failure inside the step (here: a stray favorites_v5) rolls back to v4 with every row intact', () => {
    const dir = tmp(), file = v4File(dir, { owner: true });
    const db = new DatabaseSync(file);
    db.exec('CREATE TABLE favorites_v5 (x)');
    db.close();
    expect(() => new UserStore(file, { backupDir: null })).toThrow(/favorites_v5 already exists/);
    expect(version(file)).toBe(4);
    const check = new DatabaseSync(file);
    expect(counts(check)).toEqual({ favorites: 2, recent_queues: 1, plays: 1, daily_mixes: 1, mood_corrections: 1 });
    expect((check.prepare('PRAGMA table_info(favorites)').all() as { name: string }[]).map((c) => c.name)).not.toContain('person_id');
    check.close();
  });

  it('v1–v4 stay SQL strings; v5 is a function step', () => {
    expect(USER_MIGRATIONS.slice(0, 4).every((m) => typeof m === 'string')).toBe(true);
    expect(typeof USER_MIGRATIONS[4]).toBe('function');
  });

  const REAL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'user.db');
  const realIsV4 = (() => { try { return fs.existsSync(REAL) && version(REAL) === 4; } catch { return false; } })();
  it.skipIf(!realIsV4)('on a copy of the real user.db: same counts, every row the owner\'s, the owner\'s data identical', () => {
    const dir = tmp(), file = path.join(dir, 'user.db');
    const src = new DatabaseSync(REAL, { readOnly: true });
    src.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    src.close();
    const raw = new DatabaseSync(file);
    const before = counts(raw);
    const ownerId = (raw.prepare("SELECT person_id FROM people WHERE role = 'owner' AND removed_at IS NULL").get() as { person_id: string }).person_id;
    const snap = (db: DatabaseSync, cols: string) => ({
      favorites: db.prepare(`SELECT language, tmdb_id, song_key, video_id, added_at FROM favorites ORDER BY 1, 2, 3`).all(),
      recent: db.prepare(`SELECT language, recipe_key, recipe, label, color, shuffle, played_at FROM recent_queues ORDER BY 1, 2`).all(),
      plays: db.prepare(`SELECT play_id, language, tmdb_id, song_key, video_id, played_at, heard_s FROM plays ORDER BY 1`).all(),
      mixes: db.prepare(`SELECT language, date, position, tmdb_id, song_key, video_id, source FROM daily_mixes ORDER BY 1, 2, 3`).all(),
      cols,
    });
    const was = snap(raw, 'v4');
    raw.close();
    const backups = path.join(dir, 'backups');
    const u = new UserStore(file, { backupDir: backups });
    expect(counts(u.db)).toEqual(before);
    for (const t of ['favorites', 'recent_queues', 'plays', 'daily_mixes']) {
      expect(u.db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE person_id IS NOT ?`).get(ownerId)).toEqual({ n: 0 });
    }
    expect(snap(u.db, 'v4')).toEqual(was);
    // The page's data for the owner, through the person view, is the same rows.
    const me = u.of(ownerId);
    expect(me.favorites().length).toBe(before.favorites);
    expect(['hindi', 'telugu'].reduce((s, l) => s + me.plays(l, '2000-01-01').length, 0)).toBe(before.plays);
    u.close();
    expect(fs.readdirSync(backups).filter((f) => f.startsWith('user-v4-'))).toHaveLength(1);
  });
});

describe('person view (§4): isolation by construction', () => {
  it('throws for an unknown or removed person', () => {
    const u = new UserStore(':memory:');
    expect(() => u.of('nobody')).toThrow(/no such person/);
    const l = u.people.createPerson('Ravi', 'listener');
    u.people.removePerson(l.id);
    expect(() => u.of(l.id)).toThrow(/removed/);
  });

  // Every method of the view, with two people: each read sees only its own rows; each write changes only its own.
  const cases: Record<string, (a: PersonData, b: PersonData) => void> = {
    favorites: (a, b) => {
      a.addFavorite(fav(1), NOW);
      expect(a.favorites().map((f) => f.songKey)).toEqual(['1|s']);
      expect(b.favorites()).toEqual([]);
      expect(b.favorites('hindi')).toEqual([]);
    },
    addFavorite: (a, b) => {
      expect(a.addFavorite(fav(1), ago(2)).addedAt).toBe(ago(2));
      expect(b.addFavorite(fav(1), ago(1)).addedAt).toBe(ago(1)); // the same song for someone else: two rows
      expect(a.favorites()[0]!.addedAt).toBe(ago(2));
    },
    removeFavorite: (a, b) => {
      a.addFavorite(fav(1), NOW); b.addFavorite(fav(1), NOW);
      expect(b.removeFavorite(fav(1))).toBe(true);
      expect(a.favorites()).toHaveLength(1);
      expect(b.removeFavorite(fav(1))).toBe(false);
    },
    recent: (a, b) => {
      a.rememberRecent(recent(2020), NOW);
      expect(a.recent('hindi')).toHaveLength(1);
      expect(b.recent('hindi')).toEqual([]);
    },
    rememberRecent: (a, b) => {
      b.rememberRecent(recent(2019), ago(0.5));
      const list = a.rememberRecent(recent(2020), NOW);
      expect(list.map((r) => r.label)).toEqual(['2020']);
      expect(b.recent('hindi').map((r) => r.label)).toEqual(['2019']);
    },
    plays: (a, b) => {
      a.recordPlays([play()], null, NOW);
      expect(a.plays('hindi', ago(8))).toHaveLength(1);
      expect(b.plays('hindi', ago(8))).toEqual([]);
    },
    recordPlays: (a, b) => {
      const x = play({ heardS: 30 });
      expect(a.recordPlays([x], null, NOW)).toEqual({ stored: [{ playId: x.playId, heardS: 30 }], rejected: [] });
      // B sends A's play ID, larger: A's row unchanged; B's answer has it rejected, not stored (§4.3).
      expect(b.recordPlays([{ ...x, heardS: 900 }], null, NOW)).toEqual({ stored: [], rejected: [{ playId: x.playId, reason: PLAY_ID_IN_USE }] });
      expect(a.plays('hindi', ago(8)).map((p) => p.heardS)).toEqual([30]);
      expect(b.plays('hindi', ago(8))).toEqual([]);
    },
    dailyMix: (a, b) => {
      a.saveDailyMix('hindi', '2026-12-10', mix('a'));
      expect(a.dailyMix('hindi', '2026-12-10')).toHaveLength(1);
      expect(b.dailyMix('hindi', '2026-12-10')).toBeNull();
    },
    saveDailyMix: (a, b) => {
      expect(a.saveDailyMix('hindi', '2026-12-10', mix('a')).stored).toBe(true);
      const mine = b.saveDailyMix('hindi', '2026-12-10', mix('b'));
      expect(mine).toMatchObject({ stored: true, entries: [{ songKey: 'b' }] }); // not A's mix
      expect(a.saveDailyMix('hindi', '2026-12-10', mix('again')).entries[0]!.songKey).toBe('a'); // A's second device
    },
  };

  for (const [name, run] of Object.entries(cases)) {
    it(`${name}: two people stay apart`, () => {
      const u = new UserStore(':memory:');
      run(personOf(u), personOf(u, 'listener'));
    });
  }

  it('every method of the view has a case above', () => {
    const methods = Object.getOwnPropertyNames(PersonData.prototype).filter((m) => m !== 'constructor');
    expect(methods.sort()).toEqual(Object.keys(cases).sort());
  });
});

describe('per-person rules (§4.1–§4.3)', () => {
  it('Recent: the 12 cap and "same millisecond on top" are per person', () => {
    const u = new UserStore(':memory:'), a = personOf(u), b = personOf(u, 'listener');
    b.rememberRecent(recent(1999), ago(1));
    for (let i = 0; i < RECENT_KEPT + 2; i++) a.rememberRecent(recent(2000 + i), ago(0.5 - i / 100));
    expect(a.recent('hindi')).toHaveLength(RECENT_KEPT);
    expect(b.recent('hindi').map((r) => r.label)).toEqual(['1999']); // never pushed out by A's starts
    b.rememberRecent(recent(1), NOW);
    a.rememberRecent(recent(2), NOW);
    expect(b.rememberRecent(recent(3), NOW).map((r) => r.label)).toEqual(['3', '1', '1999']);
  });

  it('reconcile: a merge inside one person keeps the earlier time; the same song hearted by two people stays two rows', () => {
    const u = new UserStore(':memory:'), a = personOf(u), b = personOf(u, 'listener');
    a.addFavorite({ language: 'hindi', tmdbId: 2, songKey: '2|kesariya', videoId: 'k1' }, '2026-11-05T00:00:00Z');
    a.addFavorite({ language: 'hindi', tmdbId: 2, songKey: '2|kesariya (from brahmastra)', videoId: 'k1' }, '2026-11-02T00:00:00Z');
    b.addFavorite({ language: 'hindi', tmdbId: 2, songKey: '2|kesariya (from brahmastra)', videoId: 'k1' }, '2026-11-07T00:00:00Z');
    b.addFavorite({ language: 'hindi', tmdbId: 1, songKey: '1|tum hi ho', videoId: 'old' }, '2026-11-01T00:00:00Z');
    const moves = u.reconcileAll('hindi', [{ tmdbId: 2, songKey: '2|kesariya', videoId: 'k1' }, { tmdbId: 1, songKey: '1|tum hi ho', videoId: 'new' }]);
    expect(moves).toBe(3);
    expect(a.favorites('hindi')).toEqual([{ language: 'hindi', tmdbId: 2, songKey: '2|kesariya', videoId: 'k1', addedAt: '2026-11-02T00:00:00Z' }]);
    expect(b.favorites('hindi').map((f) => [f.songKey, f.videoId, f.addedAt])).toEqual([
      ['2|kesariya', 'k1', '2026-11-07T00:00:00Z'], // moved, not merged into A's
      ['1|tum hi ho', 'new', '2026-11-01T00:00:00Z'], // matched even though B did not ask
    ]);
    expect(u.reconcileAll('hindi', [{ tmdbId: 2, songKey: '2|kesariya', videoId: 'k1' }, { tmdbId: 1, songKey: '1|tum hi ho', videoId: 'new' }])).toBe(0);
  });

  it('plays: device_id is set when first stored and never changed by a repeat; trims stay global', () => {
    const u = new UserStore(':memory:'), a = personOf(u), b = personOf(u, 'listener');
    const device = (label: string) => { const r = u.people.redeem(u.people.createInvite(a.personId).token, label); if (!r.ok) throw new Error(r.reason); return r.device.id; };
    const phone = device('Phone'), laptop = device('Laptop');
    const x = play({ heardS: 30 });
    a.recordPlays([x], phone, NOW);
    a.recordPlays([{ ...x, heardS: 90 }], laptop, NOW);
    expect(u.db.prepare('SELECT device_id, heard_s FROM plays WHERE play_id = ?').get(x.playId)).toEqual({ device_id: phone, heard_s: 90 });
    expect(() => a.recordPlays([play()], 'no-such-device', NOW)).toThrow(/FOREIGN KEY/); // node:sqlite enforces foreign keys
    u.db.prepare('INSERT INTO plays VALUES (?,?,?,?,?,?,?,?,?)').run(uuid(), b.personId, null, 'hindi', 7, '7|s', 'abcdefghijk', ago(120), 60);
    a.recordPlays([play()], null, NOW); // A's write trims B's old play too: retention is for everyone
    expect(u.db.prepare('SELECT COUNT(*) AS n FROM plays WHERE person_id = ?').get(b.personId)).toEqual({ n: 0 });
  });
});

describe('write gate: the expected person (§5.1)', () => {
  const origins = allowedOrigins(4173, []);
  const base = { method: 'POST', contentType: 'application/json', origin: 'http://localhost:4173' };
  const o = { origins, languages: ['hindi', 'telugu'], person: 'p-a' };
  const bodies = {
    favorites: { language: 'hindi', tmdbId: 7, songKey: '7|s', videoId: 'abcdefghijk' },
    recent: { language: 'hindi', recipe: { kind: 'year', lang: 'hindi', year: 2020 }, label: '2020', color: '#112233' },
    plays: { language: 'hindi', plays: [{ playId: uuid(), tmdbId: 7, songKey: '7|s', videoId: 'abcdefghijk', playedAt: ago(0.01), heardS: 40 }] },
  };
  const check = (kind: keyof typeof bodies, as?: string) => {
    const req = { ...base, body: JSON.stringify(as === undefined ? bodies[kind] : { ...bodies[kind], as }) };
    return kind === 'favorites' ? checkFavoriteWrite(req, o) : kind === 'recent' ? checkRecentWrite(req, o) : checkPlaysWrite(req, o, NOW);
  };
  it('matching: accepted; different: 409 person changed; missing: 409 reload', () => {
    for (const kind of ['favorites', 'recent', 'plays'] as const) {
      expect(check(kind, 'p-a')).toMatchObject({ ok: true });
      expect(check(kind, 'p-b')).toEqual({ ok: false, status: 409, error: 'person changed' });
      expect(check(kind)).toEqual({ ok: false, status: 409, error: 'reload' });
      expect(check(kind, '')).toEqual({ ok: false, status: 409, error: 'reload' });
    }
  });
});

// ---- Server (§9) ---------------------------------------------------------------------------------------------------

const cfg = loadMusicConfig();
async function startServer() {
  const dir = tmp(), dbFile = path.join(dir, 'mediacenter.db'), userDbFile = path.join(dir, 'user.db');
  Store.migrateFile(dbFile, path.join(dir, 'backups'), NOW);
  const owner = seedPerson(userDbFile, 'owner'), listener = seedPerson(userDbFile, 'listener', 'Ravi');
  const port = 46000 + Math.floor(Math.random() * 2000);
  const logs: string[] = [];
  const server = serveDashboard({ dbFile, userDbFile, backupDir: path.join(dir, 'backups'), cfg: () => cfg, dailyBudgetUnits: 10_000, port, tmdb: null, log: (l) => logs.push(l) });
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${port}`, origin = `http://localhost:${port}`;
  const call = (cookie: string, method: string, route: string, body?: unknown) =>
    fetch(`${base}${route}`, { method, headers: { 'content-type': 'application/json', origin, cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = async (cookie: string, have?: string) => (await (await call(cookie, 'GET', have ? `/api/data?have=${have}` : '/api/data')).json()) as
    { person: string; etag: string; same?: boolean; user: Record<string, { favorites: { songKey: string }[]; recent: { label: string }[]; plays: { playId: string }[] }> };
  return { dir, userDbFile, owner, listener, logs, call, data, close: () => new Promise((r) => server.close(r)) };
}
const wirePlay = (o: Record<string, unknown> = {}) => ({ playId: uuid(), tmdbId: 7, songKey: '7|song', videoId: 'abcdefghijk', playedAt: new Date(Date.now() - 60_000).toISOString(), heardS: 40, ...o });

describe('server (§5): every listener route is the session\'s person', () => {
  it('two sessions: a heart, a Recent start and a play by one never appear in the other\'s poll', async () => {
    const s = await startServer();
    try {
      const { owner: A, listener: B } = s;
      expect((await s.call(A.cookie, 'POST', '/api/favorites', { language: 'hindi', tmdbId: 7, songKey: '7|song', videoId: 'abcdefghijk', as: A.personId })).status).toBe(200);
      expect((await s.call(A.cookie, 'POST', '/api/recent', { language: 'hindi', recipe: { kind: 'year', lang: 'hindi', year: 2020 }, label: '2020', color: '#112233', as: A.personId })).status).toBe(200);
      const p = wirePlay();
      const w = await s.call(A.cookie, 'POST', '/api/plays', { language: 'hindi', plays: [p], as: A.personId });
      expect(await w.json()).toEqual({ stored: [{ playId: p.playId, heardS: 40 }], rejected: [] });
      const a = await s.data(A.cookie), b = await s.data(B.cookie);
      expect(a.user.hindi!.favorites.map((f) => f.songKey)).toEqual(['7|song']);
      expect(a.user.hindi!.recent.map((r) => r.label)).toEqual(['2020']);
      expect(a.user.hindi!.plays.map((x) => x.playId)).toEqual([p.playId]);
      expect(b.user.hindi!.favorites).toEqual([]);
      expect(b.user.hindi!.recent).toEqual([]);
      expect(b.user.hindi!.plays).toEqual([]);
      expect(((await (await s.call(B.cookie, 'GET', '/api/favorites')).json()) as { favorites: unknown[] }).favorites).toEqual([]);
      // B's play with A's ID: refused, A's play unchanged.
      const steal = await s.call(B.cookie, 'POST', '/api/plays', { language: 'hindi', plays: [{ ...p, heardS: 3000 }], as: B.personId });
      expect(await steal.json()).toEqual({ stored: [], rejected: [{ playId: p.playId, reason: PLAY_ID_IN_USE }] });
      expect(s.logs.some((l) => l.includes(`play ${p.playId} refused (id in use)`))).toBe(true);
      // The play stored the device it came from.
      const u = new UserStore(s.userDbFile, { backupDir: null });
      expect(u.db.prepare('SELECT person_id, device_id, heard_s FROM plays').all()).toEqual([{ person_id: A.personId, device_id: A.deviceId, heard_s: 40 }]);
      u.close();
    } finally { await s.close(); }
  });

  it('as mismatch → 409 person changed; as absent (today\'s page) → 409 reload; nothing written for anyone', async () => {
    const s = await startServer();
    try {
      const { owner: A, listener: B } = s;
      const fav = { language: 'hindi', tmdbId: 7, songKey: '7|song', videoId: 'abcdefghijk' };
      const rec = { language: 'hindi', recipe: { kind: 'year', lang: 'hindi', year: 2020 }, label: '2020', color: '#112233' };
      // A tab that loaded as A, in a browser whose cookie is now B's.
      for (const [route, body] of [['/api/favorites', fav], ['/api/recent', rec], ['/api/plays', { language: 'hindi', plays: [wirePlay()] }]] as [string, object][]) {
        const changed = await s.call(B.cookie, 'POST', route, { ...body, as: A.personId });
        expect([route, changed.status, await changed.json()]).toEqual([route, 409, { error: 'person changed' }]);
        const old = await s.call(B.cookie, 'POST', route, body); // exactly today's page: no `as`
        expect([route, old.status, await old.json()]).toEqual([route, 409, { error: 'reload' }]);
      }
      expect((await s.call(B.cookie, 'DELETE', '/api/favorites', fav)).status).toBe(409);
      for (const who of [A, B]) {
        const d = await s.data(who.cookie);
        expect([d.user.hindi!.favorites, d.user.hindi!.recent, d.user.hindi!.plays]).toEqual([[], [], []]);
      }
      expect(s.logs.some((l) => l.includes('plays write refused: reload'))).toBe(true);
    } finally { await s.close(); }
  });

  it('every /api/data answer, full and same, names the session\'s person; the same answer stays small (no catalog)', async () => {
    const s = await startServer();
    try {
      for (const who of [s.owner, s.listener]) {
        const full = await s.data(who.cookie);
        expect(full.person).toBe(who.personId);
        const res = await s.call(who.cookie, 'GET', `/api/data?have=${full.etag}`);
        const same = await res.json() as Record<string, unknown>;
        expect(same).toMatchObject({ same: true, person: who.personId });
        expect(Object.keys(same).sort()).toEqual(who === s.owner ? ['etag', 'generatedAt', 'person', 'same', 'server', 'user'] : ['etag', 'generatedAt', 'person', 'same', 'user']);
      }
    } finally { await s.close(); }
  });

  it('a person view that throws inside /api/data: logged, an empty user block, 200', async () => {
    const s = await startServer();
    try {
      expect((await s.call(s.listener.cookie, 'GET', '/api/me')).status).toBe(200); // the session is now cached
      const u = new UserStore(s.userDbFile, { backupDir: null });
      u.db.prepare('UPDATE people SET removed_at = ? WHERE person_id = ?').run(NOW, s.listener.personId); // behind the server's back
      u.close();
      const r = await s.call(s.listener.cookie, 'GET', '/api/data');
      expect(r.status).toBe(200);
      const d = await r.json() as { user: unknown; person: string };
      expect(d.user).toEqual({});
      expect(d.person).toBe(s.listener.personId);
      expect(s.logs.some((l) => /user data failed \(person .* was removed\)/.test(l))).toBe(true);
    } finally { await s.close(); }
  });
});

// ---- The old page against the new server (§5.1) ------------------------------------------------------------------

const PRE_PHASE_3 = 'bfc59f3';
const oldPage = spawnSync('git', ['show', `${PRE_PHASE_3}:engine/src/music/dashboard.html`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const oldCore = oldPage.status === 0 ? /\/\* listener-core:begin[^\n]*\n([\s\S]*?)\/\* listener-core:end \*\//.exec(oldPage.stdout)?.[1] : undefined;

describe("today's page (before Phase 3) and a 409", () => {
  it.skipIf(!oldCore)('keeps its plays in the outbox and its Recent start, and retries later', async () => {
    const make = new Function(`${oldCore}\nreturn makeListener;`)() as (o: unknown) => {
      recordPlay(p: unknown): void; startRecent(r: unknown, label: string, color: string): void; pending(): { plays: number; recent: [string, number][] };
    };
    const m = new Map<string, string>();
    const store = { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => { m.set(k, v); }, remove: (k: string) => { m.delete(k); }, keys: () => [...m.keys()] };
    const sent: string[] = [];
    const L = make({ send: async (p: string) => { sent.push(p); return { status: 409, body: { error: 'reload' } }; }, now: () => Date.parse(NOW), changed: () => {}, log: () => {}, store, tabId: 'old' });
    L.recordPlay({ ...wirePlay(), language: 'hindi' });
    L.startRecent({ kind: 'year', lang: 'hindi', year: 2020 }, '2020', '#112233');
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(sent).toEqual(expect.arrayContaining(['/api/plays', '/api/recent']));
    expect(L.pending()).toMatchObject({ plays: 1, recent: [['hindi', 1]] });
    expect([...m.keys()]).toEqual(['mc.outbox.old']);
  });
});

// ---- Backup and restore (§8) -------------------------------------------------------------------------------------

describe('backup and restore with per-person data (§8)', () => {
  it('a v5 database with two people → export → restore → open: each person\'s rows intact and still separate', () => {
    const dir = tmp(), file = path.join(dir, 'user.db'), out = path.join(dir, 'export');
    const u = new UserStore(file, { backupDir: null });
    const a = personOf(u), b = personOf(u, 'listener');
    for (const [p, k] of [[a, 1], [b, 2]] as const) {
      p.addFavorite(fav(k), NOW);
      p.rememberRecent(recent(2000 + k), NOW);
      p.recordPlays([play({ songKey: `7|${k}` })], null, NOW);
      p.saveDailyMix('hindi', '2026-12-10', mix(`m${k}`));
    }
    u.close();
    exportUserDb(file, out);
    const restored = path.join(dir, 'restored.db');
    buildFromExport(readExportDir(out), restored, NOW);
    const r = new UserStore(restored, { backupDir: null });
    for (const [p, k] of [[a, 1], [b, 2]] as const) {
      const v = r.of(p.personId);
      expect(v.favorites().map((f) => f.songKey)).toEqual([`${k}|s`]);
      expect(v.recent('hindi').map((x) => x.label)).toEqual([`${2000 + k}`]);
      expect(v.plays('hindi', ago(8)).map((x) => x.songKey)).toEqual([`7|${k}`]);
      expect(v.dailyMix('hindi', '2026-12-10')!.map((x) => x.songKey)).toEqual([`m${k}`]);
    }
    r.close();
  });

  it('the full recovery from a v3 export: restore → service start → invite --owner → redeem → the owner\'s /api/data has the old data', async () => {
    const dir = tmp(), v3 = path.join(dir, 'v3.db'), out = path.join(dir, 'export');
    const db = new DatabaseSync(v3);
    db.exec('CREATE TABLE meta (schema_version INTEGER NOT NULL); INSERT INTO meta VALUES (3);');
    for (const m of USER_MIGRATIONS.slice(0, 3)) db.exec(m as string);
    db.prepare('INSERT INTO favorites VALUES (?,?,?,?,?)').run('hindi', 7, '7|song', 'abcdefghijk', '2026-12-01T00:00:00Z');
    const old = uuid();
    db.prepare('INSERT INTO plays VALUES (?,?,?,?,?,?,?)').run(old, 'hindi', 7, '7|song', 'abcdefghijk', new Date(Date.now() - DAY).toISOString(), 120);
    db.close();
    exportUserDb(v3, out);
    // `pnpm music backup-restore --dir`: builds the file from the export (what the command runs).
    const userDbFile = path.join(dir, 'user.db');
    buildFromExport(readExportDir(out), userDbFile);
    // Service start: the store opens and migrates v3 → v5; the ownerless rows make the owner.
    const dbFile = path.join(dir, 'mediacenter.db');
    Store.migrateFile(dbFile, path.join(dir, 'backups'), NOW);
    const port = 48000 + Math.floor(Math.random() * 1500);
    const server = serveDashboard({ dbFile, userDbFile, backupDir: path.join(dir, 'backups'), cfg: () => cfg, dailyBudgetUnits: 10_000, port, tmdb: null, log: () => {} });
    await new Promise((r) => server.once('listening', r));
    try {
      // `pnpm music invite --owner "<name>"`: opens the store (already v5) and makes a link for the existing owner.
      const u = new UserStore(userDbFile, { backupDir: null });
      const made = u.people.inviteOwner('Bobbi');
      u.close();
      expect(made.created).toBe(false);
      const base = `http://127.0.0.1:${port}`, origin = `http://localhost:${port}`;
      const redeem = await fetch(`${base}/api/auth/redeem`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ token: made.token }) });
      expect(redeem.status).toBe(200);
      const cookie = redeem.headers.get('set-cookie')!.split(';')[0]!;
      const d = await (await fetch(`${base}/api/data`, { headers: { cookie } })).json() as { person: string; user: Record<string, { favorites: { songKey: string }[]; plays: { playId: string; heardS: number }[] }> };
      expect(d.person).toBe(made.person.id);
      expect(d.user.hindi!.favorites.map((f) => f.songKey)).toEqual(['7|song']);
      expect(d.user.hindi!.plays).toMatchObject([{ playId: old, heardS: 120 }]);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});
