import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { BackupStatus } from './dashboard.ts';

/**
 * Off-laptop backup of `data/prod/user.db` (docs/11-music/sharing-and-profiles.md §4.1): a text export, one `.sql` file per
 * table plus `schema.sql`, committed to a private git repo and pushed. Text rather than the database file, so git keeps
 * only each day's changes and any day can be compared or restored. Sign-in secrets never leave the laptop: the rows of
 * SECRET_TABLES and the columns in SECRET_COLUMNS are left out, so a restore signs everyone out once.
 */

/**
 * Tables whose rows are never exported (their schemas are: a restore must have every table, sharing-phase-2-login.md §3),
 * and columns replaced in the tables that are. A device's session hash becomes `signed-out:<device_id>`: unique (the
 * column is UNIQUE), the same every day (no git churn), and never a SHA-256 hex hash, so no session can match it.
 */
export const SECRET_TABLES: ReadonlySet<string> = new Set(['invites', 'pair_codes']);
export const SECRET_COLUMNS: Readonly<Record<string, Readonly<Record<string, (row: Record<string, unknown>) => string>>>> = {
  devices: { token_hash: (row) => `signed-out:${String(row.device_id)}` },
};

const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;

/** One SQL literal: numbers as they are, text quoted, blobs as hex, null as NULL. */
export function sqlLiteral(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number' || typeof v === 'bigint') return String(v);
  if (v instanceof Uint8Array) return `X'${Buffer.from(v).toString('hex')}'`;
  return `'${String(v).replace(/'/g, "''")}'`;
}

/**
 * Writes the export into `outDir` and returns the files written. Reads in one transaction, so a write landing meanwhile
 * is either wholly in or wholly out. Rows are sorted by every column, so an unchanged table gives an unchanged file.
 * `.sql` files of tables that no longer exist are removed.
 */
export function exportUserDb(dbFile: string, outDir: string): string[] {
  const db = new DatabaseSync(dbFile, { readOnly: true });
  try {
    db.exec('BEGIN');
    const objects = db.prepare("SELECT type, name, tbl_name AS tbl, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type DESC, name").all() as { type: string; name: string; tbl: string; sql: string }[];
    const tables = objects.filter((x) => x.type === 'table' && !SECRET_TABLES.has(x.name));
    const schema = objects.map((x) => `${x.sql};`).join('\n\n');
    fs.mkdirSync(outDir, { recursive: true });
    const written = ['schema.sql'];
    fs.writeFileSync(path.join(outDir, 'schema.sql'), `${schema}\n`);
    for (const t of tables) {
      const cols = (db.prepare(`PRAGMA table_info(${quoteIdent(t.name)})`).all() as { name: string }[]).map((c) => c.name);
      const replace = SECRET_COLUMNS[t.name] ?? {};
      const order = cols.map((_, i) => i + 1).join(', ');
      const rows = db.prepare(`SELECT ${cols.map(quoteIdent).join(', ')} FROM ${quoteIdent(t.name)} ORDER BY ${order}`).all() as Record<string, unknown>[];
      const head = `INSERT INTO ${quoteIdent(t.name)} (${cols.map(quoteIdent).join(', ')}) VALUES`;
      const lines = rows.map((r) => `${head} (${cols.map((c) => sqlLiteral(replace[c] ? replace[c](r) : r[c])).join(', ')});`);
      const file = `${t.name}.sql`;
      fs.writeFileSync(path.join(outDir, file), lines.length ? `${lines.join('\n')}\n` : '');
      written.push(file);
    }
    db.exec('COMMIT');
    for (const f of fs.readdirSync(outDir)) if (f.endsWith('.sql') && !written.includes(f)) fs.rmSync(path.join(outDir, f));
    return written;
  } finally {
    db.close();
  }
}

/**
 * Builds a new database file from an export (`files`: name → text, as read from a folder or a git commit). The target
 * must not exist: the caller swaps it in, after backing up the current file. Every device not already removed is marked
 * removed at `now` in the same step (sessions never leave the laptop, so none can connect): People shows them signed out.
 */
export function buildFromExport(files: Map<string, string>, target: string, now: string = new Date().toISOString()): void {
  if (fs.existsSync(target)) throw new Error(`${target} already exists`);
  const schema = files.get('schema.sql');
  if (!schema) throw new Error('the export has no schema.sql');
  const db = new DatabaseSync(target);
  try {
    db.exec('BEGIN');
    db.exec('PRAGMA defer_foreign_keys = ON'); // files load in name order (devices before people): check at commit
    db.exec(schema);
    for (const [name, text] of [...files].sort(([a], [b]) => a.localeCompare(b))) if (name !== 'schema.sql' && name.endsWith('.sql') && text.trim()) db.exec(text);
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'devices'").get()) {
      const cols = (db.prepare('PRAGMA table_info(devices)').all() as { name: string }[]).map((c) => c.name);
      if (cols.includes('removed_at')) db.prepare('UPDATE devices SET removed_at = ? WHERE removed_at IS NULL').run(now);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.close();
    fs.rmSync(target, { force: true });
    throw err;
  }
  db.close();
}

/** Reads an export from a folder. */
export function readExportDir(dir: string): Map<string, string> {
  return new Map(fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
}

/** Reads an export as it was at a commit of the backup repo, without touching its working tree. */
export function readExportAt(repoDir: string, commit: string): Map<string, string> {
  const git = (...args: string[]) => execFileSync('git', ['-C', repoDir, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const names = git('ls-tree', '--name-only', commit, `${EXPORT_DIR}/`).split('\n').filter((n) => n.endsWith('.sql'));
  return new Map(names.map((n) => [path.posix.basename(n), git('show', `${commit}:${n}`)]));
}

/** The export's folder inside the backup repo. */
export const EXPORT_DIR = 'user-db';

/** Where the last attempt is recorded, for Health. */
export function backupStatusFile(logDir: string): string {
  return path.join(logDir, 'last-backup.json');
}

export function readBackupStatus(logDir: string): BackupStatus | null {
  try {
    return JSON.parse(fs.readFileSync(backupStatusFile(logDir), 'utf8')) as BackupStatus;
  } catch {
    return null;
  }
}

/**
 * Exports, commits and pushes. Returns what happened; never throws. Nothing changed since the last backup counts as
 * pushed (the remote already has it). `run` is the git runner (tests pass their own).
 */
export function backupToGit(o: {
  userDbFile: string; repoDir: string; logDir: string; now: string; log: (line: string) => void;
  run?: (args: string[]) => string;
}): BackupStatus {
  const run = o.run ?? ((args: string[]) => execFileSync('git', ['-C', o.repoDir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000 }));
  const prev = readBackupStatus(o.logDir);
  let status: BackupStatus;
  try {
    if (!fs.existsSync(path.join(o.repoDir, '.git'))) throw new Error(`no git repo at ${o.repoDir} (set MUSIC_BACKUP_REPO)`);
    if (!fs.existsSync(o.userDbFile)) throw new Error(`no ${o.userDbFile}`);
    exportUserDb(o.userDbFile, path.join(o.repoDir, EXPORT_DIR));
    run(['add', '-A', EXPORT_DIR]);
    const changed = run(['status', '--porcelain', EXPORT_DIR]).trim() !== '';
    if (changed) run(['commit', '-q', '-m', `Backup ${o.now.slice(0, 10)}`]);
    run(['push', '-q']);
    status = { lastAttemptAt: o.now, lastPushedAt: o.now, error: null };
    o.log(`backup: ${changed ? 'pushed' : 'no changes; remote up to date'} (${o.repoDir})`);
  } catch (err) {
    const msg = ((err as { stderr?: string }).stderr || (err as Error).message).toString().trim().split('\n')[0] ?? 'failed';
    status = { lastAttemptAt: o.now, lastPushedAt: prev?.lastPushedAt ?? null, error: msg };
    o.log(`backup failed: ${msg}`);
  }
  try {
    fs.mkdirSync(o.logDir, { recursive: true });
    fs.writeFileSync(backupStatusFile(o.logDir), JSON.stringify(status, null, 2));
  } catch { /* Health shows the previous status */ }
  return status;
}
