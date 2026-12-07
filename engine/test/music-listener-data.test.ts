import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { loadMusicConfig } from '../src/music/config.ts';
import { allowedOrigins, checkPlaysWrite, checkRecentWrite, serveDashboard } from '../src/music/dashboard.ts';
import { Store } from '../src/store.ts';
import { RECENT_KEPT, recipeKey, USER_MIGRATIONS, UserStore, type Play } from '../src/music/user-store.ts';

// docs/11-music/listener-data.md, phase 1: the server foundation (§4, §13).

const NOW = '2026-12-07T20:00:00.000Z';
const DAY = 86_400_000;
const ago = (days: number, from = NOW) => new Date(Date.parse(from) - days * DAY).toISOString();
const cfg = loadMusicConfig();
const tmp: string[] = [];
const tmpDir = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-listen-')); tmp.push(d); return d; };
afterEach(() => { for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const play = (o: Partial<Play> = {}): Play => ({ playId: uuid(), language: 'hindi', tmdbId: 7, songKey: '7|song', videoId: 'abcdefghijk', playedAt: ago(1), heardS: 45, ...o });
const recipe = (o: Record<string, unknown> = {}) => ({ kind: 'year', lang: 'hindi', year: 2020, mood: 'all', ...o });

describe('user store v3: migration', () => {
  it('v2 → v3 keeps favorites, corrections and mixes, makes the v2 copy, and creates both tables', () => {
    const dir = tmpDir(), file = path.join(dir, 'user.db'), backups = path.join(dir, 'backups');
    const db = new DatabaseSync(file);
    db.exec('CREATE TABLE meta (schema_version INTEGER NOT NULL); INSERT INTO meta VALUES (2);');
    db.exec(USER_MIGRATIONS[0]!);
    db.exec(USER_MIGRATIONS[1]!);
    db.prepare('INSERT INTO favorites VALUES (?,?,?,?,?)').run('hindi', 1, '1|a', 'va', NOW);
    db.prepare('INSERT INTO mood_corrections VALUES (?,?,?,?,?,?)').run('hindi', 1, '1|a', 'va', 'party', NOW);
    db.prepare('INSERT INTO daily_mixes VALUES (?,?,?,?,?,?,?)').run('hindi', '2026-12-07', 0, 1, '1|a', 'va', 'favorite');
    db.close();
    const u = new UserStore(file, { backupDir: backups, now: () => new Date(NOW) });
    expect(USER_MIGRATIONS.length).toBe(3);
    expect(u.favorites().map((f) => f.songKey)).toEqual(['1|a']);
    expect(u.corrections().map((c) => c.mood)).toEqual(['party']);
    expect(u.dailyMix('hindi', '2026-12-07')).toHaveLength(1);
    expect(u.recent('hindi')).toEqual([]);
    expect(u.plays('hindi', ago(90))).toEqual([]);
    u.close();
    expect(fs.readdirSync(backups)).toEqual(['user-v2-20261207T200000.db']);
  });
});

describe('user store: Recent', () => {
  it('an upsert moves an existing list to the top and takes the new label, colour and shuffle', () => {
    const u = new UserStore(':memory:');
    u.rememberRecent({ language: 'hindi', recipe: recipe({ year: 2020 }), label: '2020', color: '#111111', shuffle: false }, ago(0.3));
    u.rememberRecent({ language: 'hindi', recipe: recipe({ year: 2021 }), label: '2021', color: '#222222', shuffle: false }, ago(0.2));
    const list = u.rememberRecent({ language: 'hindi', recipe: recipe({ year: 2020 }), label: '2020 again', color: '#333333', shuffle: true }, ago(0.1));
    expect(list.map((r) => r.label)).toEqual(['2020 again', '2021']);
    expect(list[0]).toMatchObject({ color: '#333333', shuffle: true, playedAt: ago(0.1) });
  });

  it('identity is the recipe: label, colour and shuffle are left out of it, key order does not matter', () => {
    expect(recipeKey({ lang: 'hindi', kind: 'year', label: 'x', color: '#000000', shuffle: true })).toBe(recipeKey({ kind: 'year', lang: 'hindi' }));
    const u = new UserStore(':memory:');
    u.rememberRecent({ language: 'hindi', recipe: { kind: 'year', lang: 'hindi', year: 2020 }, label: 'A', color: '#111111', shuffle: false }, ago(0.2));
    u.rememberRecent({ language: 'hindi', recipe: { year: 2020, lang: 'hindi', kind: 'year' }, label: 'B', color: '#111111', shuffle: true }, ago(0.1));
    expect(u.recent('hindi').map((r) => r.label)).toEqual(['B']);
  });

  it('two recipes with the same label stay two entries; a 13th drops the oldest; languages are separate', () => {
    const u = new UserStore(':memory:');
    u.rememberRecent({ language: 'telugu', recipe: recipe({ lang: 'telugu' }), label: 'Telugu', color: '#111111', shuffle: false }, ago(1));
    u.rememberRecent({ language: 'hindi', recipe: recipe({ year: 1999 }), label: 'Same', color: '#111111', shuffle: false }, ago(0.9));
    u.rememberRecent({ language: 'hindi', recipe: recipe({ year: 1998 }), label: 'Same', color: '#111111', shuffle: false }, ago(0.8));
    expect(u.recent('hindi')).toHaveLength(2);
    for (let i = 0; i < RECENT_KEPT; i++) u.rememberRecent({ language: 'hindi', recipe: recipe({ year: 2000 + i }), label: `${2000 + i}`, color: '#111111', shuffle: false }, ago(0.5 - i / 100));
    const list = u.recent('hindi');
    expect(list).toHaveLength(RECENT_KEPT);
    expect(list[0]!.label).toBe('2011');
    expect(list.some((r) => r.label === 'Same')).toBe(false);
    expect(u.recent('telugu').map((r) => r.label)).toEqual(['Telugu']);
  });

  it('two starts in the same millisecond keep start order', () => {
    const u = new UserStore(':memory:');
    u.rememberRecent({ language: 'hindi', recipe: recipe({ year: 1 }), label: 'A', color: '#111111', shuffle: false }, NOW);
    const list = u.rememberRecent({ language: 'hindi', recipe: recipe({ year: 2 }), label: 'B', color: '#111111', shuffle: false }, NOW);
    expect(list.map((r) => r.label)).toEqual(['B', 'A']);
  });
});

describe('user store: plays', () => {
  it('the same playId twice stores one row and keeps the larger heard_s', () => {
    const u = new UserStore(':memory:');
    const p = play({ heardS: 30 });
    expect(u.recordPlays([p], NOW)).toEqual([{ playId: p.playId, heardS: 30 }]);
    expect(u.recordPlays([{ ...p, heardS: 180 }], NOW)).toEqual([{ playId: p.playId, heardS: 180 }]);
    expect(u.recordPlays([{ ...p, heardS: 30, songKey: '7|other' }], NOW)).toEqual([{ playId: p.playId, heardS: 180 }]); // a late repeat
    const rows = u.plays('hindi', ago(8));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ heardS: 180, songKey: '7|song' });
  });

  it('plays older than 90 days are trimmed on write and on start; newest first; languages separate', () => {
    const u = new UserStore(':memory:');
    u.recordPlays([play({ playedAt: ago(91, ago(-1)) }), play({ playedAt: ago(2) }), play({ playedAt: ago(1) }), play({ language: 'telugu', playedAt: ago(95) })], ago(-1));
    // Written "tomorrow": every touched language drops what is more than 90 days before that.
    expect(u.plays('hindi', ago(100)).map((p) => p.playedAt)).toEqual([ago(1), ago(2)]);
    expect(u.plays('telugu', ago(100))).toEqual([]);
    u.db.prepare('INSERT INTO plays VALUES (?,?,?,?,?,?,?)').run(uuid(), 'telugu', 7, '7|song', 'abcdefghijk', ago(120), 60);
    expect(u.trimPlays(NOW)).toBe(1);
    expect(u.plays('hindi', ago(8))).toHaveLength(2);
  });
});

describe('write gate: Recent', () => {
  const origins = allowedOrigins(4173, []);
  const req = (body: Record<string, unknown>, o: Partial<{ origin: string; contentType: string; method: string }> = {}) =>
    checkRecentWrite({ method: 'POST', contentType: 'application/json', origin: 'http://localhost:4173', body: JSON.stringify(body), ...o }, { origins, languages: ['hindi', 'telugu'] });
  const good = { language: 'hindi', recipe: recipe(), label: '2020', color: '#AA33cc', shuffle: true };

  it('accepts a valid start; refuses origin, content type and language as favorites do', () => {
    expect(req(good)).toMatchObject({ ok: true, write: { language: 'hindi', label: '2020', shuffle: true } });
    expect(req(good, { origin: 'https://evil.example' })).toMatchObject({ status: 403 });
    expect(req(good, { contentType: 'text/plain' })).toMatchObject({ status: 415 });
    expect(req(good, { method: 'DELETE' })).toMatchObject({ status: 405 });
    expect(req({ ...good, language: 'tamil' })).toMatchObject({ status: 400 });
  });

  it('refuses mix, history, an unknown kind, another language, nesting, oversize, bad label and colour', () => {
    for (const bad of [
      { recipe: recipe({ kind: 'mix' }) },
      { recipe: recipe({ kind: 'history' }) },
      { recipe: recipe({ kind: 'nope' }) },
      { recipe: recipe({ lang: 'telugu' }) },
      { recipe: recipe({ mood: { a: 1 } }) },
      { recipe: recipe({ ids: [1, 2] }) },
      { recipe: recipe({ q: 'x'.repeat(1100) }) },
      { label: '' },
      { label: 'x'.repeat(201) },
      { color: 'red' },
      { recipe: 'year' },
    ]) expect(req({ ...good, ...bad })).toMatchObject({ ok: false, status: 400 });
  });
});

describe('write gate: plays', () => {
  const origins = allowedOrigins(4173, []);
  const req = (plays: unknown, o: Partial<{ origin: string }> = {}) =>
    checkPlaysWrite({ method: 'POST', contentType: 'application/json', origin: 'http://localhost:4173', body: JSON.stringify({ language: 'hindi', plays }), ...o }, { origins, languages: ['hindi', 'telugu'] }, NOW);
  const wire = (o: Partial<Play> = {}) => { const { language: _l, ...p } = play(o); return p; };

  it('a bad envelope fails the whole request: none, 41 plays, not an array, wrong origin', () => {
    expect(req([])).toMatchObject({ ok: false, status: 400 });
    expect(req(Array.from({ length: 41 }, () => wire()))).toMatchObject({ ok: false, status: 400 });
    expect(req('x')).toMatchObject({ ok: false, status: 400 });
    expect(req([wire()], { origin: 'https://evil.example' })).toMatchObject({ ok: false, status: 403 });
  });

  it('each play stands alone: a bad one is listed, the others accepted', () => {
    const r = req([wire(), wire({ playId: 'not-a-uuid' }), wire({ heardS: 0 }), wire({ songKey: '8|wrong film' }), wire({ playedAt: 'yesterday' })]);
    if (!r.ok) throw new Error('expected ok');
    expect(r.write.accepted).toHaveLength(1);
    expect(r.write.rejected.map((x) => x.reason)).toEqual(['bad playId', 'bad heardS', 'bad songKey', 'bad playedAt']);
  });

  it('heardS 4000 is clamped to 3600; 8 days ago keeps its real time; 91 days ago is rejected; an hour ahead is clamped to now', () => {
    const r = req([wire({ heardS: 4000 }), wire({ playedAt: ago(8) }), wire({ playedAt: ago(91) }), wire({ playedAt: ago(-1 / 24) }), wire({ playedAt: ago(-2 / 1440) })]);
    if (!r.ok) throw new Error('expected ok');
    expect(r.write.accepted.map((p) => [p.heardS, p.playedAt])).toEqual([[3600, ago(1)], [45, ago(8)], [45, NOW], [45, ago(-2 / 1440)]]);
    expect(r.write.rejected).toEqual([{ playId: expect.any(String), reason: 'past retention' }]);
  });
});

describe('dashboard server: Recent and plays over HTTP', () => {
  const start = async (userDbFile?: string) => {
    const dir = tmpDir(), dbFile = path.join(dir, 'mediacenter.db');
    Store.migrateFile(dbFile, path.join(dir, 'backups'), NOW);
    const port = 44000 + Math.floor(Math.random() * 2000);
    const logs: string[] = [];
    const server = serveDashboard({ dbFile, userDbFile: userDbFile ?? path.join(dir, 'user.db'), backupDir: path.join(dir, 'backups'), cfg: () => cfg, dailyBudgetUnits: 10_000, port, tmdb: null, log: (l) => logs.push(l) });
    await new Promise((r) => server.once('listening', r));
    const base = `http://127.0.0.1:${port}`;
    const post = (route: string, body: unknown, origin = `http://localhost:${port}`) =>
      fetch(`${base}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: typeof body === 'string' ? body : JSON.stringify(body) });
    return { server, base, post, logs, close: () => new Promise((r) => server.close(r)) };
  };

  it('a Recent start and a batch of plays show in /api/data; a play repeat raises heardS only', async () => {
    const s = await start();
    try {
      const r = await s.post('/api/recent', { language: 'hindi', recipe: recipe(), label: '2020', color: '#112233', shuffle: false });
      expect(r.status).toBe(200);
      expect(((await r.json()) as { recent: { label: string }[] }).recent.map((x) => x.label)).toEqual(['2020']);
      const p = { playId: uuid(), tmdbId: 7, songKey: '7|song', videoId: 'abcdefghijk', playedAt: new Date(Date.now() - 60_000).toISOString(), heardS: 30 };
      const w = await s.post('/api/plays', { language: 'hindi', plays: [p, { ...p, playId: 'bad' }] });
      expect(await w.json()).toEqual({ stored: [{ playId: p.playId, heardS: 30 }], rejected: [{ playId: 'bad', reason: 'bad playId' }] });
      await s.post('/api/plays', { language: 'hindi', plays: [{ ...p, heardS: 180 }] });
      const data = await (await fetch(`${s.base}/api/data`)).json() as { user: Record<string, { recent: { label: string; recipe: unknown }[]; plays: { heardS: number }[] }> };
      expect(data.user.hindi!.recent).toMatchObject([{ label: '2020', recipe: recipe() }]);
      expect(data.user.hindi!.plays.map((x) => x.heardS)).toEqual([180]);
      expect(data.user.telugu!.plays).toEqual([]);
    } finally { await s.close(); }
  });

  it('a 30 KB batch is accepted, a 40 KB body is 413; a refused origin is 403 and logged with the origin', async () => {
    const s = await start();
    try {
      const big = (count: number, keyLen: number) => ({
        language: 'hindi',
        plays: Array.from({ length: count }, () => ({ playId: uuid(), tmdbId: 7, songKey: `7|${'k'.repeat(keyLen)}`, videoId: 'abcdefghijk', playedAt: new Date().toISOString(), heardS: 40 })),
      });
      const ok = JSON.stringify(big(40, 600));
      expect(ok.length).toBeGreaterThan(28_000);
      expect(ok.length).toBeLessThan(32 * 1024);
      expect((await s.post('/api/plays', ok)).status).toBe(200); // song keys over 400 are rejected per play, but the body is read
      const tooBig = JSON.stringify(big(40, 900));
      expect(tooBig.length).toBeGreaterThan(36_000);
      expect((await s.post('/api/plays', tooBig)).status).toBe(413);
      expect((await s.post('/api/plays', big(1, 10), 'https://box.tail999.ts.net')).status).toBe(403);
      expect(s.logs.some((l) => l.includes('origin https://box.tail999.ts.net is not allowed'))).toBe(true);
      expect((await s.post('/api/recent', { language: 'hindi', recipe: recipe({ kind: 'mix' }), label: 'x', color: '#000000' })).status).toBe(400);
    } finally { await s.close(); }
  });

  it('with user.db unavailable the page loads and listener writes answer 503', async () => {
    const dir = tmpDir(), notAFile = path.join(dir, 'user.db');
    fs.mkdirSync(notAFile); // a folder where the store should be
    const s = await start(notAFile);
    try {
      expect((await fetch(`${s.base}/api/data`)).status).toBe(200);
      expect((await s.post('/api/recent', { language: 'hindi', recipe: recipe(), label: '2020', color: '#112233' })).status).toBe(503);
      const p = { playId: uuid(), tmdbId: 7, songKey: '7|song', videoId: 'abcdefghijk', playedAt: new Date().toISOString(), heardS: 30 };
      expect((await s.post('/api/plays', { language: 'hindi', plays: [p] })).status).toBe(503);
    } finally { await s.close(); }
  });
});

describe('TEMPORARY: phase 3 phone spike logging', () => {
  it('/api/spike exists only with --spike, needs an allowed origin, and appends one line per entry', async () => {
    const dir = tmpDir(), dbFile = path.join(dir, 'mediacenter.db'), logs = path.join(dir, 'logs');
    Store.migrateFile(dbFile, path.join(dir, 'backups'), NOW);
    for (const spikeDir of [undefined, logs]) {
      const port = 46000 + Math.floor(Math.random() * 2000);
      const server = serveDashboard({ dbFile, userDbFile: path.join(dir, 'user.db'), backupDir: path.join(dir, 'backups'), cfg: () => cfg, dailyBudgetUnits: 10_000, port, tmdb: null, log: () => {}, spikeDir });
      await new Promise((r) => server.once('listening', r));
      try {
        const base = `http://127.0.0.1:${port}`;
        const post = (origin: string) => fetch(`${base}/api/spike`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ language: 'hindi', device: 'ios test', entries: [{ t: 1, ev: 'state' }, { t: 2, ev: 'index' }] }) });
        const data = await (await fetch(`${base}/api/data`)).json() as { spike?: boolean };
        if (!spikeDir) {
          expect(data.spike).toBeUndefined();
          expect((await post(`http://localhost:${port}`)).status).toBe(404);
        } else {
          expect(data.spike).toBe(true);
          expect((await post('https://evil.example')).status).toBe(403);
          expect(await (await post(`http://localhost:${port}`)).json()).toEqual({ stored: 2 });
          const lines = fs.readFileSync(path.join(logs, fs.readdirSync(logs)[0]!), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { device: string; ev: string });
          expect(lines.map((l) => [l.device, l.ev])).toEqual([['ios test', 'state'], ['ios test', 'index']]);
        }
      } finally { await new Promise((r) => server.close(r)); }
    }
  });
});
