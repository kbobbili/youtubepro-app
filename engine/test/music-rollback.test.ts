import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { USER_MIGRATIONS, UserStore } from '../src/music/user-store.ts';

// sharing-phase-2-login.md §11 rollback: older code refuses a v4 user.db, so a rollback puts back the copy the store
// made just before migrating. This runs the real pre-Phase-2 store (from git, the parent of slice 1) against both files.

const PRE_PHASE_2 = '334bc19~1'; // the commit before "Muzic Phase 2 slice 1"
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mz-rollback-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
const old = spawnSync('git', ['show', `${PRE_PHASE_2}:engine/src/music/user-store.ts`], { encoding: 'utf8' });
const haveOld = old.status === 0 && old.stdout.includes('export class UserStore');

const schema = (file: string) => {
  const db = new DatabaseSync(file, { readOnly: true });
  const rows = db.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type, name").all();
  const v = (db.prepare('SELECT schema_version FROM meta').get() as { schema_version: number }).schema_version;
  db.close();
  return { rows, v };
};

describe('rollback (§11)', () => {
  it.skipIf(!haveOld)('the pre-migration copy runs on the old code; the migrated file is refused by it', async () => {
    const oldFile = path.join(dir, 'user-store-v3.ts');
    fs.writeFileSync(oldFile, old.stdout);
    const { UserStore: OldStore, USER_MIGRATIONS: OLD_MIGRATIONS } = await import(pathToFileURL(oldFile).href) as typeof import('../src/music/user-store.ts');
    expect(OLD_MIGRATIONS).toHaveLength(3);
    expect(OLD_MIGRATIONS).toEqual(USER_MIGRATIONS.slice(0, 3)); // migrations are append-only

    // A v3 user.db made by the old code, with a heart in it.
    const file = path.join(dir, 'user.db'), backups = path.join(dir, 'backups');
    const v3 = new OldStore(file, { backupDir: null });
    v3.addFavorite({ language: 'hindi', tmdbId: 1, songKey: '1|before', videoId: 'vb' }, '2026-12-01T00:00:00Z');
    v3.close();
    const before = schema(file);
    expect(before.v).toBe(3);

    // Deploy: the v4 store copies it, migrates, and gets used (a person, another heart).
    const v4 = new UserStore(file, { backupDir: backups, now: () => new Date('2026-12-10T09:00:00Z') });
    v4.people.inviteOwner('Owner');
    v4.addFavorite({ language: 'hindi', tmdbId: 1, songKey: '1|after', videoId: 'va' }, '2026-12-10T10:00:00Z');
    v4.close();
    const copies = fs.readdirSync(backups).filter((f) => f.startsWith('user-v')); // beside it: the daily copy of the first write
    expect(copies).toEqual(['user-v3-20261210T090000.db']);

    // Old code on the migrated file: refused, so reverting the code alone leaves Muzic down.
    expect(() => new OldStore(file, { backupDir: null })).toThrow('user.db schema v4 is newer than this dashboard (v3)');

    // Rollback: the copy goes back in place; the old code opens it and has the data as it stood before the deploy.
    const copy = path.join(backups, copies[0]!);
    expect(schema(copy)).toEqual(before);
    fs.copyFileSync(copy, file);
    for (const f of [`${file}-wal`, `${file}-shm`]) fs.rmSync(f, { force: true });
    const back = new OldStore(file, { backupDir: null });
    expect(back.favorites().map((f) => f.songKey)).toEqual(['1|before']); // the heart from after the deploy is lost
    back.close();
  }, 30_000);
});
