import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { USER_MIGRATIONS, UserStore } from '../src/music/user-store.ts';

// Rollback (sharing-phase-2-login.md §11, sharing-phase-3-per-person.md §10): older code refuses a newer user.db, so a
// rollback puts back the copy the store made just before migrating. These run the real older stores (from git) against
// both files.

const PRE_PHASE_2 = '334bc19~1'; // the commit before "Muzic Phase 2 slice 1": user.db v3
const PRE_PHASE_3 = 'bfc59f3'; // the last commit before Phase 3: user.db v4
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mz-rollback-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

/** The older code's listener methods, as they were before the person view (v3 and v4 stores). */
interface OldStore {
  addFavorite(f: { language: string; tmdbId: number; songKey: string; videoId: string }, now: string): unknown;
  favorites(language?: string): { songKey: string }[];
  people?: { inviteOwner(name: string): unknown };
  close(): void;
}
type OldModule = { UserStore: new (file: string, o: { backupDir: string | null }) => OldStore; USER_MIGRATIONS: readonly string[] };

const show = (commit: string, file: string) => spawnSync('git', ['show', `${commit}:engine/src/music/${file}`], { encoding: 'utf8' });
/** Writes the older store (and the modules it imports) into its own folder and imports it. */
async function oldStore(commit: string, files: string[]): Promise<OldModule | null> {
  const out = path.join(dir, commit.replace(/\W/g, '_'));
  fs.mkdirSync(out, { recursive: true });
  for (const f of files) {
    const r = show(commit, f);
    if (r.status !== 0) return null;
    fs.writeFileSync(path.join(out, f), r.stdout);
  }
  return await import(pathToFileURL(path.join(out, 'user-store.ts')).href) as OldModule;
}
const haveV3 = show(PRE_PHASE_2, 'user-store.ts').status === 0;
const haveV4 = show(PRE_PHASE_3, 'user-store.ts').status === 0;

const schema = (file: string) => {
  const db = new DatabaseSync(file, { readOnly: true });
  const rows = db.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type, name").all();
  const v = (db.prepare('SELECT schema_version FROM meta').get() as { schema_version: number }).schema_version;
  db.close();
  return { rows, v };
};
const putBack = (copy: string, file: string) => {
  fs.copyFileSync(copy, file);
  for (const f of [`${file}-wal`, `${file}-shm`]) fs.rmSync(f, { force: true });
};

describe('rollback', () => {
  it.skipIf(!haveV3)('Phase 2 (§11): the pre-migration v3 copy runs on the v3 code; the migrated file is refused by it', async () => {
    const m = (await oldStore(PRE_PHASE_2, ['user-store.ts']))!;
    expect(m.USER_MIGRATIONS).toHaveLength(3);
    expect(m.USER_MIGRATIONS).toEqual(USER_MIGRATIONS.slice(0, 3)); // migrations are append-only

    const file = path.join(dir, 'p2.db'), backups = path.join(dir, 'p2-backups');
    const v3 = new m.UserStore(file, { backupDir: null });
    v3.addFavorite({ language: 'hindi', tmdbId: 1, songKey: '1|before', videoId: 'vb' }, '2026-12-01T00:00:00Z');
    v3.close();
    const before = schema(file);
    expect(before.v).toBe(3);

    // Deploy: today's store copies it and migrates (v3 → v5; the ownerless heart makes the owner), then gets used.
    const now = new UserStore(file, { backupDir: backups, now: () => new Date('2026-12-10T09:00:00Z') });
    now.of(now.people.owner()!.id).addFavorite({ language: 'hindi', tmdbId: 1, songKey: '1|after', videoId: 'va' }, '2026-12-10T10:00:00Z');
    now.close();
    const copies = fs.readdirSync(backups).filter((f) => f.startsWith('user-v'));
    expect(copies).toEqual(['user-v3-20261210T090000.db']);

    expect(() => new m.UserStore(file, { backupDir: null })).toThrow(`user.db schema v${USER_MIGRATIONS.length} is newer than this dashboard (v3)`);

    const copy = path.join(backups, copies[0]!);
    expect(schema(copy)).toEqual(before);
    putBack(copy, file);
    const back = new m.UserStore(file, { backupDir: null });
    expect(back.favorites().map((f) => f.songKey)).toEqual(['1|before']); // the heart from after the deploy is lost
    back.close();
  }, 30_000);

  it.skipIf(!haveV4)('Phase 3 (§10): a v4 file opened by the v5 store leaves a v4 copy that the v4 code opens and uses', async () => {
    const m = (await oldStore(PRE_PHASE_3, ['user-store.ts', 'people.ts']))!;
    expect(m.USER_MIGRATIONS).toHaveLength(4);
    expect(m.USER_MIGRATIONS).toEqual(USER_MIGRATIONS.slice(0, 4)); // v1–v4 untouched: v5 is appended

    const file = path.join(dir, 'p3.db'), backups = path.join(dir, 'p3-backups');
    const v4 = new m.UserStore(file, { backupDir: null });
    v4.people!.inviteOwner('Owner');
    v4.addFavorite({ language: 'hindi', tmdbId: 1, songKey: '1|before', videoId: 'vb' }, '2026-12-01T00:00:00Z');
    v4.close();
    const before = schema(file);
    expect(before.v).toBe(4);

    const v5 = new UserStore(file, { backupDir: backups, now: () => new Date('2026-12-10T09:00:00Z') });
    expect(schema(file).v).toBe(5);
    const owner = v5.of(v5.people.owner()!.id);
    expect(owner.favorites().map((f) => f.songKey)).toEqual(['1|before']);
    owner.addFavorite({ language: 'hindi', tmdbId: 1, songKey: '1|after', videoId: 'va' }, '2026-12-10T10:00:00Z');
    v5.close();
    const copies = fs.readdirSync(backups).filter((f) => f.startsWith('user-v'));
    expect(copies).toEqual(['user-v4-20261210T090000.db']);

    expect(() => new m.UserStore(file, { backupDir: null })).toThrow('user.db schema v5 is newer than this dashboard (v4)');

    const copy = path.join(backups, copies[0]!);
    expect(schema(copy)).toEqual(before);
    putBack(copy, file);
    const back = new m.UserStore(file, { backupDir: null });
    expect(back.favorites().map((f) => f.songKey)).toEqual(['1|before']);
    back.addFavorite({ language: 'hindi', tmdbId: 2, songKey: '2|x', videoId: 'vx' }, '2026-12-11T00:00:00Z'); // and it takes writes
    expect(back.favorites('hindi')).toHaveLength(2);
    back.close();
  }, 30_000);
});
