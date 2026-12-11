import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { catalogTag, encodeBody, pickEncoding, SECURITY_HEADERS, type DashboardData } from '../src/music/dashboard.ts';
import { backupToGit, buildFromExport, EXPORT_DIR, exportUserDb, readBackupStatus, readExportAt, readExportDir, sqlLiteral } from '../src/music/user-backup.ts';
import { dailyLog, pruneLogs, recordStart, startsWithin7Days } from '../src/music/server-log.ts';

// docs/11-music/sharing-and-profiles.md §4 (always-on server, backup) and §5 (fit for a public link).

const tmps: string[] = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mz-')); tmps.push(d); return d; };
afterEach(() => { for (const d of tmps.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

describe('compression (§5.1)', () => {
  it('prefers Brotli, then gzip, and honours q=0', () => {
    expect(pickEncoding('gzip, deflate, br')).toBe('br');
    expect(pickEncoding('gzip, deflate')).toBe('gzip');
    expect(pickEncoding('br;q=0, gzip')).toBe('gzip');
    expect(pickEncoding('identity')).toBeNull();
    expect(pickEncoding(undefined)).toBeNull();
    expect(pickEncoding('*')).toBe('br');
  });

  it('compresses big bodies so they decode to the same text, and leaves small ones alone', () => {
    const big = JSON.stringify({ songs: Array.from({ length: 2000 }, (_, i) => ({ song: `Song ${i}`, film: 'Film', views: i * 1000 })) });
    const br = encodeBody(big, 'br');
    expect(br.encoding).toBe('br');
    expect(br.body.length).toBeLessThan(big.length / 5);
    expect(zlib.brotliDecompressSync(br.body).toString()).toBe(big);
    const gz = encodeBody(big, 'gzip');
    expect(zlib.gunzipSync(gz.body).toString()).toBe(big);
    expect(encodeBody('{"ok":true}', 'br')).toEqual({ body: Buffer.from('{"ok":true}'), encoding: null });
  });
});

describe('catalog version (§5.1)', () => {
  const data = (over: Partial<DashboardData> = {}) => ({ generatedAt: '2026-12-09T10:00:00Z', moods: { love: 'romantic' }, languages: [], problems: [], ...over }) as unknown as DashboardData;

  it('ignores the clock and changes with the catalog', () => {
    expect(catalogTag(data())).toBe(catalogTag(data({ generatedAt: '2026-12-09T10:01:00Z' })));
    expect(catalogTag(data())).not.toBe(catalogTag(data({ moods: { love: 'soulful' } })));
  });
});

describe('security headers (§5.3)', () => {
  it('forbids framing and allows only the outside hosts the page uses', () => {
    const csp = SECURITY_HEADERS['content-security-policy']!;
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('frame-src https://www.youtube.com https://www.youtube-nocookie.com');
    expect(csp).toContain('img-src \'self\' data: https://i.ytimg.com');
    expect(csp).toContain("connect-src 'self'");
    expect(SECURITY_HEADERS['x-content-type-options']).toBe('nosniff');
    // The YouTube embed needs the page's origin as referrer: never no-referrer or same-origin.
    expect(SECURITY_HEADERS['referrer-policy']).toBe('strict-origin-when-cross-origin');
  });
});

describe('user.db backup (§4.1)', () => {
  /** A user.db with listener data and the Phase 2 secret tables. */
  function seed(file: string) {
    const db = new DatabaseSync(file);
    db.exec(`
      CREATE TABLE favorites (language TEXT NOT NULL, song_key TEXT NOT NULL, added_at TEXT NOT NULL, PRIMARY KEY (language, song_key));
      CREATE INDEX favorites_added ON favorites (added_at);
      CREATE TABLE devices (device_id TEXT PRIMARY KEY, label TEXT, token_hash TEXT NOT NULL UNIQUE, removed_at TEXT);
      CREATE TABLE invites (token_hash TEXT PRIMARY KEY, person TEXT);
      CREATE TABLE meta (schema_version INTEGER NOT NULL);
      INSERT INTO meta VALUES (3);
      INSERT INTO favorites VALUES ('telugu', 'b|song', '2026-12-02'), ('hindi', 'a|it''s', '2026-12-01');
      INSERT INTO devices VALUES ('d1', 'Pixel · Chrome', 'secret-hash', NULL), ('d2', 'Laptop', 'secret-hash-2', NULL);
      INSERT INTO invites VALUES ('invite-hash', 'Ravi');
    `);
    db.close();
  }

  it('quotes values as SQL', () => {
    expect(sqlLiteral(null)).toBe('NULL');
    expect(sqlLiteral(3)).toBe('3');
    expect(sqlLiteral("it's")).toBe("'it''s'");
    expect(sqlLiteral(new Uint8Array([1, 255]))).toBe("X'01ff'");
  });

  it('exports sorted text without sign-in secrets, and rebuilds the same rows', () => {
    const dir = tmp(), src = path.join(dir, 'user.db'), out = path.join(dir, 'export');
    seed(src);
    const files = exportUserDb(src, out);
    expect(files).toEqual(['schema.sql', 'devices.sql', 'favorites.sql', 'meta.sql']);
    expect(fs.existsSync(path.join(out, 'invites.sql'))).toBe(false);
    const all = fs.readdirSync(out).map((f) => fs.readFileSync(path.join(out, f), 'utf8')).join('\n');
    expect(all).not.toContain('secret-hash');
    expect(all).not.toContain('invite-hash');
    expect(all).toContain('CREATE TABLE invites'); // every schema, so a restore has every table (phase 2 §3)
    // sorted by every column: hindi before telugu, whatever the insert order
    expect(fs.readFileSync(path.join(out, 'favorites.sql'), 'utf8').indexOf('hindi')).toBeLessThan(fs.readFileSync(path.join(out, 'favorites.sql'), 'utf8').indexOf('telugu'));
    // an unchanged database gives unchanged files
    const before = fs.readFileSync(path.join(out, 'favorites.sql'), 'utf8');
    exportUserDb(src, out);
    expect(fs.readFileSync(path.join(out, 'favorites.sql'), 'utf8')).toBe(before);

    const back = path.join(dir, 'restored.db');
    buildFromExport(readExportDir(out), back);
    const db = new DatabaseSync(back, { readOnly: true });
    expect(db.prepare('SELECT language, song_key FROM favorites ORDER BY 1').all()).toEqual([{ language: 'hindi', song_key: "a|it's" }, { language: 'telugu', song_key: 'b|song' }]);
    expect(db.prepare('SELECT label, token_hash, removed_at IS NOT NULL AS removed FROM devices ORDER BY 1').all()).toEqual([
      { label: 'Laptop', token_hash: 'signed-out:d2', removed: 1 }, { label: 'Pixel · Chrome', token_hash: 'signed-out:d1', removed: 1 },
    ]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM invites').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT schema_version FROM meta').get()).toEqual({ schema_version: 3 });
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'favorites_added'").get()).toBeTruthy();
    db.close();
    expect(() => buildFromExport(readExportDir(out), back)).toThrow(/already exists/);
  });

  it('commits and pushes to the repo, records the result, and restores from a commit', () => {
    const dir = tmp(), src = path.join(dir, 'user.db'), remote = path.join(dir, 'remote.git'), repo = path.join(dir, 'muzic-backup'), logs = path.join(dir, 'logs');
    seed(src);
    const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8' });
    execFileSync('git', ['init', '-q', '--bare', remote]);
    execFileSync('git', ['clone', '-q', remote, repo]);
    git(repo, 'config', 'user.email', 'test@example.com');
    git(repo, 'config', 'user.name', 'Test');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'start');
    git(repo, 'push', '-q', '-u', 'origin', 'HEAD');

    const s1 = backupToGit({ userDbFile: src, repoDir: repo, logDir: logs, now: '2026-12-09T03:00:00Z', log: () => {} });
    expect(s1).toEqual({ lastAttemptAt: '2026-12-09T03:00:00Z', lastPushedAt: '2026-12-09T03:00:00Z', error: null });
    expect(readBackupStatus(logs)).toEqual(s1);
    expect(git(remote, 'log', '--format=%s', '-1')).toBe('Backup 2026-12-09\n');

    // nothing changed: no new commit, still counted as pushed
    backupToGit({ userDbFile: src, repoDir: repo, logDir: logs, now: '2026-12-10T03:00:00Z', log: () => {} });
    expect(git(remote, 'rev-list', '--count', 'HEAD')).toBe('2\n');

    const files = readExportAt(repo, 'HEAD');
    expect([...files.keys()].sort()).toEqual(['devices.sql', 'favorites.sql', 'meta.sql', 'schema.sql']);
    const back = path.join(dir, 'restored.db');
    buildFromExport(files, back);
    const db = new DatabaseSync(back, { readOnly: true });
    expect(db.prepare('SELECT count(*) AS n FROM favorites').get()).toEqual({ n: 2 });
    db.close();
    expect(fs.existsSync(path.join(repo, EXPORT_DIR, 'schema.sql'))).toBe(true);
  }, 30_000); // several git processes: slow when the machine is busy

  it('records a failure and keeps the last good push time', () => {
    const dir = tmp(), logs = path.join(dir, 'logs');
    fs.mkdirSync(logs);
    fs.writeFileSync(path.join(logs, 'last-backup.json'), JSON.stringify({ lastAttemptAt: 'x', lastPushedAt: '2026-12-08T03:00:00Z', error: null }));
    const s = backupToGit({ userDbFile: path.join(dir, 'user.db'), repoDir: path.join(dir, 'missing'), logDir: logs, now: '2026-12-09T03:00:00Z', log: () => {} });
    expect(s.lastPushedAt).toBe('2026-12-08T03:00:00Z');
    expect(s.error).toMatch(/no git repo/);
  });
});

describe('server log and starts (§4)', () => {
  it('writes tagged lines to the shared file per local day and removes days older than the days kept', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, '2026-11-01.log'), 'old');
    fs.writeFileSync(path.join(dir, '2026-12-01.log'), 'recent');
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'not a daily log');
    const log = dailyLog(dir, 'muzic', 14, () => new Date(2026, 11, 9, 12));
    log('hello');
    expect(fs.readdirSync(dir).sort()).toEqual(['2026-12-01.log', '2026-12-09.log', 'notes.txt']);
    expect(fs.readFileSync(path.join(dir, '2026-12-09.log'), 'utf8')).toMatch(/Z \[muzic\] hello\n$/);
    pruneLogs(dir, 1, new Date(2026, 11, 9, 12));
    expect(fs.readdirSync(dir).sort()).toEqual(['2026-12-09.log', 'notes.txt']);
  });

  it('counts starts within 7 days', () => {
    const file = path.join(tmp(), 'server-starts.json');
    recordStart(file, '2026-11-30T10:00:00Z');
    recordStart(file, '2026-12-05T10:00:00Z');
    const all = recordStart(file, '2026-12-09T10:00:00Z');
    expect(all).toHaveLength(3);
    expect(startsWithin7Days(all, '2026-12-09T12:00:00Z')).toBe(2);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ starts: all });
  });
});
