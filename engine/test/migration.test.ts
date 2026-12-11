import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { MIGRATIONS, SchemaOutdatedError, Store, userVersion } from '../src/store.ts';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

/** A pre-versioning (user_version 0) database with representative NFL rows, as production had. */
function legacyDb(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-migrate-'));
  dirs.push(dir);
  const file = path.join(dir, 'mediacenter.db');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(MIGRATIONS[0]!);
  db.exec(`
    INSERT INTO runs (id, sport, cohort, kind, started_at, window_start, window_end, status, config_json) VALUES ('r1','nfl','personal','prospective','2026-10-02T00:00:00Z','a','b','ok','{}');
    INSERT INTO events VALUES ('nfl:espn:1','nfl','NFL','espn','1',2026,2,3,'2026-09-27T17:00:00Z','COMPLETED','STATUS_FINAL','{"abbr":"BUF"}','{"abbr":"LAC"}','2026-09-28T00:00:00Z','2026-10-02T00:00:00Z','2026-09-27T18:00:00Z','2026-09-27T21:00:00Z');
    INSERT INTO run_events VALUES ('r1','nfl:espn:1',1);
    INSERT INTO discovery VALUES ('nfl:espn:1','FOUND','2026-09-27T21:00:00Z','2026-09-27T21:00:00Z','2026-10-02T00:00:00Z');
    INSERT INTO candidates VALUES ('nfl:espn:1','v1','nfl-youtube','UC','t','2026-09-27T21:30:00Z',900,1,'[]',1,'[]','x','y');
    INSERT INTO highlights VALUES ('nfl:espn:1','v1','nfl-youtube','2026-09-27T21:31:00Z');
    INSERT INTO match_audits VALUES ('nfl:espn:1','v1','correct','2026-10-02T00:00:00Z',NULL);
  `);
  db.close();
  return file;
}

/** Every pre-existing value: whole rows for unchanged tables, the original columns for rebuilt `events`/`run_events`. */
const LEGACY_EVENT_COLUMNS = 'id, sport, competition, provider, provider_event_id, season, season_type, week, start_time, status, provider_status, home_json, away_json, first_seen_at, last_seen_at, last_observed_nonfinal_at, first_observed_final_at';
const dump = (file: string) => {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return {
      ...Object.fromEntries(['runs', 'discovery', 'candidates', 'highlights', 'match_audits'].map((t) => [t, db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()])),
      events: db.prepare(`SELECT ${LEGACY_EVENT_COLUMNS} FROM events ORDER BY id`).all(),
      run_events: db.prepare('SELECT run_id, event_id, eligible FROM run_events ORDER BY 1, 2').all(),
    };
  } finally {
    db.close();
  }
};

describe('store migrations', () => {
  it('opening an outdated file database fails closed instead of migrating implicitly', () => {
    const file = legacyDb();
    expect(() => new Store(file)).toThrow(SchemaOutdatedError);
  });

  it('backs up consistently, migrates v0 → current, and preserves every existing row', () => {
    const file = legacyDb();
    const before = dump(file);
    const r = Store.migrateFile(file, path.join(path.dirname(file), 'backups'), '2026-10-03T12:00:00.000Z');
    expect(r).toMatchObject({ from: 0, to: MIGRATIONS.length });
    expect(dump(file)).toEqual(before);
    expect(dump(r.backup!)).toEqual(before); // restorable copy of the pre-migration state

    const store = new Store(file);
    expect(userVersion(store.db)).toBe(MIGRATIONS.length);
    // v3 derives generic fields from the legacy NFL columns without changing the stable ID.
    expect(store.event('nfl:espn:1')).toMatchObject({
      competitionId: 'NFL', stage: 'Week 3', meta: { seasonType: 2, week: 3 },
      participants: [{ id: 'BUF', role: 'home' }, { id: 'LAC', role: 'away' }],
    });
    // Foreign keys still point at the rebuilt table, and a non-NFL event (no legacy columns) can be inserted.
    expect(store.db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    store.upsertEvent(
      { id: 'f1:espn:9', sport: 'f1', competition: 'Formula 1', competitionId: 'F1', provider: 'espn', providerEventId: '9', season: 2026, startTime: '2026-09-26T11:00:00.000Z', status: 'COMPLETED', providerStatus: 'STATUS_FINAL', stage: 'Race', participants: [], meta: { gp: 'Azerbaijan Grand Prix' } },
      'now', false,
    );
    store.setDiscovery('f1:espn:9', 'SEARCHING', 'now');
    expect(store.db.prepare("SELECT week, home_json FROM events WHERE id = 'f1:espn:9'").get()).toEqual({ week: null, home_json: null });
    expect(store.installId(() => 'install-1')).toBe('install-1');
    expect(store.installId(() => 'install-2')).toBe('install-1'); // stable once created
    store.close();
    expect(Store.migrateFile(file, path.join(path.dirname(file), 'backups'), 'later')).toEqual({ from: MIGRATIONS.length, to: MIGRATIONS.length });
  });

  it('v3 → v4 only adds the music and quota tables: every existing table and row is unchanged', () => {
    const file = legacyDb();
    Store.migrateFile(file, path.join(path.dirname(file), 'backups'), 'now', MIGRATIONS.slice(0, 3));
    const tables = (db: DatabaseSync) => db.prepare("SELECT name, sql FROM sqlite_master WHERE type IN ('table','index') ORDER BY name").all() as { name: string; sql: string | null }[];
    const v3 = new DatabaseSync(file, { readOnly: true });
    const schemaBefore = tables(v3);
    v3.close();
    const before = dump(file);

    const r = Store.migrateFile(file, path.join(path.dirname(file), 'backups'), 'now2', MIGRATIONS.slice(0, 4));
    expect(r).toMatchObject({ from: 3, to: 4 });
    expect(r.backup).toMatch(/-v3-/);
    expect(dump(file)).toEqual(before);
    const v4 = new DatabaseSync(file, { readOnly: true });
    const schemaAfter = tables(v4);
    v4.close();
    expect(schemaAfter.filter((t) => schemaBefore.some((b) => b.name === t.name))).toEqual(schemaBefore);
    expect(schemaAfter.filter((t) => !schemaBefore.some((b) => b.name === t.name)).map((t) => t.name).filter((n) => !n.startsWith('sqlite_autoindex'))).toEqual([
      'music_aliases', 'music_films', 'music_films_year', 'music_mirror_progress', 'music_rankings', 'music_runs', 'music_runs_quota_day',
      'music_tags', 'music_tags_film', 'music_tracklists', 'music_videos', 'music_videos_channel_published', 'quota_usage', 'quota_usage_day',
    ]);
  });

  it('v4 → v5 only adds alt_titles_json to music_films, keeping every row', () => {
    const file = legacyDb();
    Store.migrateFile(file, path.join(path.dirname(file), 'backups'), 'now', MIGRATIONS.slice(0, 4));
    const before = dump(file);
    expect(Store.migrateFile(file, path.join(path.dirname(file), 'backups'), 'now2', MIGRATIONS.slice(0, 5))).toMatchObject({ from: 4, to: 5 });
    expect(dump(file)).toEqual(before);
    const db = new DatabaseSync(file, { readOnly: true });
    const cols = (db.prepare('PRAGMA table_info(music_films)').all() as { name: string }[]).map((c) => c.name);
    db.close();
    expect(cols.at(-1)).toBe('alt_titles_json');
  });

  it('an interrupted migration rolls back and leaves the previous version intact', () => {
    const file = legacyDb();
    Store.migrateFile(file, path.join(path.dirname(file), 'backups'), 'now');
    const broken = [...MIGRATIONS, 'CREATE TABLE half_done (a INTEGER); THIS IS NOT SQL;'];
    expect(() => Store.migrateFile(file, path.join(path.dirname(file), 'backups'), 'now2', broken)).toThrow(/rolled back/);
    const db = new DatabaseSync(file, { readOnly: true });
    expect(userVersion(db)).toBe(MIGRATIONS.length);
    expect(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'half_done'").get()).toEqual({ n: 0 });
    db.close();
  });

  it('refuses a database newer than the engine', () => {
    const file = legacyDb();
    const db = new DatabaseSync(file);
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length + 1}`);
    db.close();
    expect(() => Store.migrateFile(file, path.dirname(file), 'now')).toThrow(/newer than this engine/);
  });
});

describe('engine database file', () => {
  it('is mediacenter.db, and refuses to start beside only the old sportscenter.db', async () => {
    const { engineDbFile } = await import('../src/store.ts');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-db-'));
    expect(engineDbFile(dir)).toBe(path.join(dir, 'mediacenter.db'));
    fs.writeFileSync(path.join(dir, 'sportscenter.db'), '');
    expect(() => engineDbFile(dir)).toThrow(/rename it to mediacenter\.db/);
    fs.writeFileSync(path.join(dir, 'mediacenter.db'), '');
    expect(engineDbFile(dir)).toBe(path.join(dir, 'mediacenter.db'));
  });

  it('production lives in data/prod, and nothing opens while a database is still at its old place in data/', async () => {
    const { prodDir } = await import('../src/store.ts');
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-data-'));
    expect(prodDir(data)).toBe(path.join(data, 'prod')); // a fresh install
    for (const f of ['mediacenter.db', 'user.db']) {
      fs.writeFileSync(path.join(data, f), '');
      expect(() => prodDir(data)).toThrow(new RegExp(`found .*${f.replace('.', '\\.')} but not .*prod.*: stop the server and jobs, then move it`));
      fs.mkdirSync(path.join(data, 'prod'), { recursive: true });
      fs.renameSync(path.join(data, f), path.join(data, 'prod', f));
      expect(prodDir(data)).toBe(path.join(data, 'prod'));
    }
  });
});
