import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { seedSession } from './music-auth-helpers.ts';
import { afterEach, describe, expect, it } from 'vitest';
import { loadMusicConfig } from '../src/music/config.ts';
import { allowedOrigins, checkMoodWrite, correctionsHealth, dashboardData, serveDashboard, type DashboardData } from '../src/music/dashboard.ts';
import { buildCatalog, correctedMood, moodCorrections, type RankedSong } from '../src/music/rank.ts';
import { saveRanking } from '../src/music/store.ts';
import { Store } from '../src/store.ts';
import { USER_MIGRATIONS, UserStore, type PlayableSong } from '../src/music/user-store.ts';

// docs/11-music/mood-corrections-and-tag-moods.md, part A.

const NOW = '2026-12-05T20:00:00.000Z';
const cfg = loadMusicConfig();
const tmp: string[] = [];
const tmpDir = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-mood-')); tmp.push(d); return d; };
afterEach(() => { for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

const ranked = (rank: number, year: number, o: Partial<RankedSong> = {}): RankedSong => ({
  rank, key: `${100 + rank}|song ${year} ${rank}`, tmdbId: 100 + rank, film: `Film ${rank}`, releaseDate: `${year}-06-01`, song: `Song ${year} ${rank}`,
  mood: ['party', 'romantic', 'feel_good'][rank % 3]!, views: 10_000_000 - rank * 1000, scorePublishedAt: `${year}-06-01`,
  videoId: `v${year}-${rank}`, kind: 'full_video', videoTitle: 't', channelId: 'UC', videos: 1, ...o,
});
const song = (tmdbId: number, name: string, videoId: string): PlayableSong => ({ tmdbId, songKey: `${tmdbId}|${name}`, videoId });

describe('user store: v2 and the backup before a migration (A.4)', () => {
  const v1File = (dir: string) => {
    const file = path.join(dir, 'user.db');
    const db = new DatabaseSync(file);
    db.exec('CREATE TABLE meta (schema_version INTEGER NOT NULL); INSERT INTO meta VALUES (1);');
    db.exec(USER_MIGRATIONS[0] as string);
    db.prepare('INSERT INTO favorites VALUES (?,?,?,?,?)').run('hindi', 1, '1|a', 'va', NOW);
    db.close();
    return file;
  };
  const version = (file: string) => { const db = new DatabaseSync(file); try { return (db.prepare('SELECT schema_version AS v FROM meta').get() as { v: number }).v; } finally { db.close(); } };

  it('a v1 file migrates to the latest version with a v1 copy written first; its favorites are intact in both', () => {
    const dir = tmpDir(), file = v1File(dir), backups = path.join(dir, 'backups');
    const u = new UserStore(file, { backupDir: backups, now: () => new Date('2026-12-06T09:30:00Z') });
    expect(version(file)).toBe(USER_MIGRATIONS.length);
    expect(u.of(u.people.owner()!.id).favorites().map((f) => f.songKey)).toEqual(['1|a']); // v5: rows with no owner make one
    expect(u.corrections()).toEqual([]);
    u.close();
    const copy = path.join(backups, 'user-v1-20261206T093000.db');
    expect(fs.existsSync(copy)).toBe(true);
    expect(version(copy)).toBe(1);
    const c = new UserStore(copy); // opening a copy without a backup dir migrates it; fine for a check
    expect(c.of(c.people.owner()!.id).favorites().map((f) => f.songKey)).toEqual(['1|a']);
    c.close();
    // Kept outside the 14 daily copies: the daily backup's pruning never matches it.
    const again = new UserStore(file, { backupDir: backups, today: () => '2026-12-06' });
    again.backup();
    again.close();
    expect(fs.readdirSync(backups).sort()).toEqual(['user-2026-12-06.db', 'user-v1-20261206T093000.db']);
  });

  it('a failed backup before the migration leaves the file at v1 and the store refuses to open', () => {
    const dir = tmpDir(), file = v1File(dir), notADir = path.join(dir, 'backups');
    fs.writeFileSync(notADir, 'a file where the backup folder should be');
    expect(() => new UserStore(file, { backupDir: notADir })).toThrow(/not migrated/);
    expect(version(file)).toBe(1);
  });

  it('a new file needs no backup: created straight at the latest version', () => {
    const dir = tmpDir(), backups = path.join(dir, 'backups');
    const u = new UserStore(path.join(dir, 'user.db'), { backupDir: backups });
    u.close();
    expect(version(path.join(dir, 'user.db'))).toBe(USER_MIGRATIONS.length);
    expect(fs.existsSync(backups)).toBe(false);
  });
});

describe('user store: mood corrections (A.3)', () => {
  it('set, set again, reset by key, reset by video', () => {
    const u = new UserStore(':memory:');
    u.setCorrection({ language: 'telugu', tmdbId: 1, songKey: '1|ganga', videoId: 'va', mood: 'soulful' }, '2026-12-06T01:00:00Z');
    u.setCorrection({ language: 'telugu', tmdbId: 1, songKey: '1|ganga', videoId: 'va', mood: 'party' }, '2026-12-06T02:00:00Z');
    expect(u.corrections('telugu')).toEqual([{ language: 'telugu', tmdbId: 1, songKey: '1|ganga', videoId: 'va', mood: 'party', correctedAt: '2026-12-06T02:00:00Z' }]);
    expect(u.removeCorrection({ language: 'telugu', tmdbId: 1, songKey: '1|ganga' })).toBe(true);
    expect(u.corrections()).toEqual([]);
    u.setCorrection({ language: 'telugu', tmdbId: 2, songKey: '2|old', videoId: 'vb', mood: 'party' }, NOW);
    expect(u.removeCorrection({ language: 'telugu', tmdbId: 2, songKey: '2|new', videoId: 'vb' })).toBe(true); // belt and braces
    expect(u.corrections()).toEqual([]);
    expect(u.removeCorrection({ language: 'telugu', tmdbId: 2, songKey: '2|new' })).toBe(false);
  });

  it('a renamed song: the correction moves to the new key, so a reset by the new key leaves no stale row', () => {
    const u = new UserStore(':memory:');
    u.setCorrection({ language: 'hindi', tmdbId: 1, songKey: '1|old name', videoId: 'va', mood: 'soulful' }, NOW);
    expect(u.reconcileCorrections('hindi', [song(1, 'new name', 'va')])).toBe(1);
    expect(u.corrections('hindi').map((c) => c.songKey)).toEqual(['1|new name']);
    u.removeCorrection({ language: 'hindi', tmdbId: 1, songKey: '1|new name' });
    expect(u.corrections()).toEqual([]);
  });

  it('a renamed song, then a video replacement: still matches (the row took the song’s video, then follows its key)', () => {
    const u = new UserStore(':memory:');
    u.setCorrection({ language: 'hindi', tmdbId: 1, songKey: '1|old', videoId: 'va', mood: 'soulful' }, NOW);
    u.reconcileCorrections('hindi', [song(1, 'new', 'va')]);
    expect(u.reconcileCorrections('hindi', [song(1, 'new', 'vz')])).toBe(1); // the key matches: takes the new video
    expect(u.corrections('hindi')).toMatchObject([{ songKey: '1|new', videoId: 'vz', mood: 'soulful' }]);
    expect(u.reconcileCorrections('hindi', [song(1, 'new', 'vz')])).toBe(0); // nothing to change: no write
  });

  it('two corrected songs merge: the most recent correction wins, the other row is deleted', () => {
    for (const [older, newer, want] of [['a', 'b', 'romantic'], ['b', 'a', 'party']] as const) {
      const u = new UserStore(':memory:');
      const at = (k: string) => (k === older ? '2026-12-01T00:00:00Z' : '2026-12-05T00:00:00Z');
      u.setCorrection({ language: 'hindi', tmdbId: 1, songKey: '1|a', videoId: 'va', mood: 'party' }, at('a'));
      u.setCorrection({ language: 'hindi', tmdbId: 1, songKey: '1|b', videoId: 'vb', mood: 'romantic' }, at('b'));
      u.reconcileCorrections('hindi', [song(1, 'a', 'vb')]); // "b" was merged into "a", which now plays b's video
      const rows = u.corrections('hindi');
      expect(rows, `${newer} is newer`).toHaveLength(1);
      expect(rows[0]).toMatchObject({ songKey: '1|a', videoId: 'vb', mood: want });
    }
  });

  it('a song that leaves and returns: the correction stays stored, unused, and applies again', () => {
    const u = new UserStore(':memory:');
    u.setCorrection({ language: 'hindi', tmdbId: 1, songKey: '1|a', videoId: 'va', mood: 'party' }, NOW);
    expect(u.reconcileCorrections('hindi', [song(2, 'b', 'vb')])).toBe(0);
    expect(u.corrections('hindi')).toHaveLength(1);
    expect(u.reconcileCorrections('hindi', [song(1, 'a', 'va')])).toBe(0);
    expect(u.corrections('hindi')).toMatchObject([{ songKey: '1|a', mood: 'party' }]);
  });
});

describe('catalog: corrections change a published mood only (A.2, A.5)', () => {
  const songs = Array.from({ length: 12 }, (_, i) => ranked(i + 1, 2015));
  const base = { now: NOW, collections: cfg.collections.filter((c) => c.language === 'hindi'), moods: cfg.moods, songsPerYear: () => 100, thisYear: { minViewsPerDay: 1, minAgeDays: 1 } };
  const ty = [ranked(1, 2026, { key: '901|new', tmdbId: 901, videoId: 'vnew', releaseDate: '2026-03-01', scorePublishedAt: '2026-03-01', mood: 'romantic' })];
  const rankings = [{ language: 'hindi', year: 2015, version: 1, createdAt: NOW, songs }, { language: 'hindi', year: 2026, version: 1, createdAt: NOW, songs: ty }];
  const members = (c: ReturnType<typeof buildCatalog>) => Object.fromEntries(c.collections.map((x) => [x.mood ?? x.kind, x.songs.map((s) => s.videoId)]));

  it('no corrections: every mood as tagged (Feel-good published as Soulful)', () => {
    const c = buildCatalog({ ...base, rankings });
    for (const col of c.collections) for (const s of col.songs) expect(s.playlist).toBe(cfg.moods[s.mood as keyof typeof cfg.moods]);
    expect(correctedMood({ key: 'k', videoId: 'v', mood: 'feel_good' }, cfg.moods)).toEqual({ mood: 'soulful', claudeMood: 'soulful', corrected: false });
  });

  it('a correction moves a song between mood playlists, This Year carries it; membership size and order are unchanged', () => {
    const plain = buildCatalog({ ...base, rankings });
    const romantic = songs.find((s) => s.mood === 'romantic')!;
    const fixed = buildCatalog({ ...base, rankings, corrections: { hindi: moodCorrections([{ songKey: romantic.key, videoId: romantic.videoId, mood: 'soulful' }, { songKey: '901|new', videoId: 'vnew', mood: 'party' }]) } });
    const a = members(plain), b = members(fixed);
    expect(a.romantic).toContain(romantic.videoId);
    expect(b.romantic).not.toContain(romantic.videoId);
    expect(b.soulful).toContain(romantic.videoId);
    expect(b.party).toContain('vnew');
    expect(b.this_year).toEqual(a.this_year);
    expect(fixed.collections.find((x) => x.kind === 'this_year')!.songs[0]!.playlist).toBe('party');
    expect(Object.values(b).flat().length).toBe(Object.values(a).flat().length);
    // Within the new playlist, the song sits in its year-then-views place.
    const soul = fixed.collections.find((x) => x.mood === 'soulful')!.songs.filter((s) => s.year === 2015).map((s) => s.views);
    expect(soul).toEqual([...soul].sort((x, y) => y - x));
  });

  it('Feel-good corrected to Party; a correction naming an unpublished mood is ignored', () => {
    const fg = { key: 'k', videoId: 'v', mood: 'feel_good' };
    expect(correctedMood(fg, cfg.moods, moodCorrections([{ songKey: 'k', videoId: 'v', mood: 'party' }]))).toEqual({ mood: 'party', claudeMood: 'soulful', corrected: true });
    expect(correctedMood(fg, cfg.moods, moodCorrections([{ songKey: 'k', videoId: 'v', mood: 'feel_good' }]))).toEqual({ mood: 'soulful', claudeMood: 'soulful', corrected: false });
    expect(correctedMood(fg, cfg.moods, moodCorrections([{ songKey: 'other', videoId: 'v', mood: 'romantic' }])).mood).toBe('romantic'); // video fallback
  });
});

describe('dashboard data: a corrected song has the corrected mood in every song array sent (A.5)', () => {
  const conf = { ...cfg, ranking: { ...cfg.ranking, thisYearMinViewsPerDay: 1, thisYearMinAgeDays: 1 } };
  const store = () => {
    const s = new Store(':memory:');
    saveRanking(s, { language: 'telugu', year: 2026, complete: true, issues: [], createdAt: NOW,
      songs: [ranked(1, 2026, { key: '501|ganga theme', tmdbId: 501, film: 'Bhogi', song: 'Ganga Theme', mood: 'romantic', videoId: 'vganga', releaseDate: '2026-01-10', scorePublishedAt: '2026-01-10' })] });
    saveRanking(s, { language: 'telugu', year: 2015, complete: true, issues: [], createdAt: NOW, songs: Array.from({ length: 30 }, (_, i) => ranked(i + 1, 2015)) });
    return s;
  };
  /** Every object carrying a videoId anywhere in the payload, with the path it was found at. */
  const songArrays = (d: unknown) => {
    const out: { at: string; s: Record<string, unknown> }[] = [];
    const walk = (x: unknown, at: string) => {
      if (Array.isArray(x)) x.forEach((y, i) => walk(y, `${at}[${i}]`));
      else if (x && typeof x === 'object') {
        const o = x as Record<string, unknown>;
        if (typeof o.videoId === 'string') out.push({ at, s: o });
        for (const [k, v] of Object.entries(o)) walk(v, `${at}.${k}`);
      }
    };
    walk(d, '');
    return out;
  };

  it('years, every collection (This Year and mood playlists); tags, New albums and charts reference songs by key or video only', () => {
    const s = store(), u = new UserStore(':memory:');
    u.setCorrection({ language: 'telugu', tmdbId: 501, songKey: '501|ganga theme', videoId: 'vganga', mood: 'soulful' }, NOW);
    const d: DashboardData = dashboardData(s, conf, NOW, { dailyBudgetUnits: 10_000, corrections: (l, p) => { u.reconcileCorrections(l, p); return u.corrections(l); } });
    const hits = songArrays(d).filter(({ s: x }) => x.videoId === 'vganga');
    const T = d.languages.find((l) => l.language === 'telugu')!;
    expect(hits.length).toBeGreaterThanOrEqual(3); // the year song, This Year, the Soulful playlist
    for (const { at, s: x } of hits) {
      // A song object either carries its published mood, or carries no mood at all (joined by the page to the year song).
      if ('mood' in x || 'playlist' in x) expect(x.playlist, at).toBe('soulful');
      else expect(Object.keys(x).some((k) => /mood/i.test(k)), at).toBe(false);
    }
    const year = T.years.find((y) => y.year === 2026)!.songs[0]!;
    expect(year).toMatchObject({ playlist: 'soulful', claudeMood: 'romantic', corrected: true, mood: 'romantic' });
    expect(T.collections.find((c) => c.mood === 'romantic')!.songs.map((x) => x.videoId)).not.toContain('vganga');
    expect(T.collections.find((c) => c.mood === 'soulful')!.songs.map((x) => x.videoId)).toContain('vganga');
    expect(T.health.corrections).toMatchObject({ stored: 1, unmatched: 0, overrules: [{ from: 'romantic', to: 'soulful', count: 1 }] });
    // Without corrections (no user.db) nothing is corrected and Health has no card data.
    const plain = dashboardData(s, conf, NOW, { dailyBudgetUnits: 10_000 }).languages.find((l) => l.language === 'telugu')!;
    expect(plain.years.find((y) => y.year === 2026)!.songs[0]).toMatchObject({ playlist: 'romantic', corrected: false });
    expect(plain.health.corrections).toBeNull();
  });

  it('Health counts only overrules of Claude’s current tag, and lists the latest ten', () => {
    const shown = [ranked(1, 2015, { mood: 'romantic' }), ranked(2, 2015, { mood: 'feel_good' })];
    const c = (k: string, v: string, mood: string, at: string) => ({ language: 'hindi', tmdbId: 1, songKey: k, videoId: v, mood, correctedAt: at });
    const h = correctionsHealth([c(shown[0]!.key, 'x', 'soulful', '2026-12-02'), c(shown[1]!.key, 'y', 'soulful', '2026-12-03'), c('9|gone', 'z', 'party', '2026-12-01')], shown, cfg.moods);
    expect(h.overrules).toEqual([{ from: 'romantic', to: 'soulful', count: 1 }]); // Feel-good → Soulful agrees with Claude
    expect(h.unmatched).toBe(1);
    expect(h.latest.map((x) => x.at)).toEqual(['2026-12-03', '2026-12-02', '2026-12-01']);
  });
});

describe('mood writes over HTTP (A.6)', () => {
  const origins = allowedOrigins(4173, ['https://box.tail123.ts.net']);
  const moods = ['party', 'romantic', 'soulful'];
  const body = (o: Record<string, unknown> = {}) => JSON.stringify({ language: 'telugu', tmdbId: 501, songKey: '501|ganga theme', videoId: 'abcdefghijk', mood: 'soulful', ...o });
  const req = (o: Partial<{ method: string; contentType: string; origin: string; body: string }>) =>
    checkMoodWrite({ method: 'POST', contentType: 'application/json', origin: 'http://localhost:4173', body: body(), ...o }, { origins, languages: ['hindi', 'telugu'], moods });

  it('the favorites checks, plus a published mood for POST', () => {
    expect(req({})).toMatchObject({ ok: true, write: { op: 'set', mood: 'soulful' } });
    expect(req({ origin: 'https://box.tail123.ts.net' }).ok).toBe(true);
    expect(req({ origin: 'https://evil.example' })).toMatchObject({ ok: false, status: 403 });
    expect(req({ origin: undefined as unknown as string })).toMatchObject({ ok: false, status: 403 });
    expect(req({ contentType: 'text/plain' })).toMatchObject({ ok: false, status: 415 });
    expect(req({ method: 'PUT' })).toMatchObject({ ok: false, status: 405 });
    expect(req({ body: body({ language: 'tamil' }) })).toMatchObject({ ok: false, status: 400 });
    expect(req({ body: body({ tmdbId: 0 }) })).toMatchObject({ ok: false, status: 400 });
    expect(req({ body: body({ songKey: '9|other' }) })).toMatchObject({ ok: false, status: 400 });
    expect(req({ body: body({ videoId: 'x' }) })).toMatchObject({ ok: false, status: 400 });
    expect(req({ body: body({ mood: 'feel_good' }) })).toMatchObject({ ok: false, status: 400, error: 'bad mood' });
    expect(req({ body: body({ mood: undefined }) })).toMatchObject({ ok: false, status: 400 });
    expect(req({ method: 'DELETE', body: body({ mood: undefined }) })).toMatchObject({ ok: true, write: { op: 'reset', mood: null } });
  });

  it('a correction persists across a reload and a server restart; choosing Claude’s mood removes it', async () => {
    const dir = tmpDir(), dbFile = path.join(dir, 'mediacenter.db'), userDbFile = path.join(dir, 'user.db');
    Store.migrateFile(dbFile, path.join(dir, 'backups'), NOW);
    const s = new Store(dbFile);
    saveRanking(s, { language: 'telugu', year: 2015, complete: true, issues: [], createdAt: NOW, songs: [ranked(1, 2015, { key: '501|ganga theme', tmdbId: 501, mood: 'romantic', videoId: 'abcdefghijk' })] });
    s.close();
    const cookie = seedSession(userDbFile);
    const start = async () => {
      const port = 42000 + Math.floor(Math.random() * 2000);
      const server = serveDashboard({ dbFile, userDbFile, backupDir: path.join(dir, 'backups'), cfg: () => cfg, dailyBudgetUnits: 10_000, port, tmdb: null, log: () => {} });
      await new Promise((r) => server.once('listening', r));
      return { server, base: `http://127.0.0.1:${port}`, origin: `http://localhost:${port}` };
    };
    const moodOf = async (base: string) => {
      const d = await (await fetch(`${base}/api/data`, { headers: { cookie } })).json() as DashboardData;
      return d.languages.find((l) => l.language === 'telugu')!.years.find((y) => y.year === 2015)!.songs[0]!;
    };
    const write = (a: { base: string; origin: string }, method: string, mood?: string) =>
      fetch(`${a.base}/api/mood`, { method, headers: { 'content-type': 'application/json', origin: a.origin, cookie }, body: body({ tmdbId: 501, mood }) });

    let a = await start();
    try {
      expect((await moodOf(a.base)).playlist).toBe('romantic');
      const r = await write(a, 'POST', 'soulful');
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual({ mood: 'soulful', corrected: true });
      expect(await moodOf(a.base)).toMatchObject({ playlist: 'soulful', claudeMood: 'romantic', corrected: true });
    } finally { await new Promise((r) => a.server.close(r)); }
    a = await start();
    try {
      expect((await moodOf(a.base)).playlist).toBe('soulful'); // after a restart
      const r = await write(a, 'POST', 'romantic'); // Claude's own mood: stores nothing, removes the correction
      expect(await r.json()).toEqual({ mood: 'romantic', corrected: false });
      expect(await moodOf(a.base)).toMatchObject({ playlist: 'romantic', corrected: false });
      await write(a, 'POST', 'party');
      const del = await write(a, 'DELETE');
      expect(await del.json()).toEqual({ mood: 'romantic', corrected: false });
      expect((await moodOf(a.base)).corrected).toBe(false);
    } finally { await new Promise((r) => a.server.close(r)); }
  });
});
