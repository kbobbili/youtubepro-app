import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { People, PeopleError } from './people.ts';

/**
 * The music dashboard's own store, `data/prod/user.db` (docs/11-music/dashboard-home.md §6.3): favorites, the stored
 * Daily Mix, Recent and the plays log (listener-data.md §4), each per person since v5 (sharing-phase-3-per-person.md),
 * plus the owner's mood corrections (one set for everyone, mood-corrections-and-tag-moods.md A.4) and people, devices
 * and invites (sharing-phase-2-login.md §3). It is the only data here that cannot be rebuilt, so it is kept apart from
 * the engine database (which the dashboard only reads) and backed up on its own. Its migrations are its own
 * (`meta.schema_version`), separate from the engine's `user_version`. Listener data is reached only through
 * `UserStore.of(personId)`. node:sqlite enforces the declared foreign keys.
 */

export interface Favorite {
  language: string;
  tmdbId: number;
  /** The catalog's song identity (`tmdbId|norm(song)`, as `songKeyOf`): a favorite survives a new upload. */
  songKey: string;
  /** Fallback match when the song key changes (a merge renamed the song). */
  videoId: string;
  addedAt: string;
}

export type MixSource = 'new' | 'favorite' | 'all_time';
export interface MixEntry {
  position: number;
  tmdbId: number;
  songKey: string;
  videoId: string;
  source: MixSource;
}

/**
 * The listener's mood for a song (mood-corrections-and-tag-moods.md A): replaces the published mood Claude's tag maps to,
 * in the dashboard only. Keyed by song like a favorite; `videoId` is the fallback when a merge renames the song.
 */
export interface MoodCorrection {
  language: string;
  tmdbId: number;
  songKey: string;
  videoId: string;
  /** A published mood (party, romantic or soulful). */
  mood: string;
  correctedAt: string;
}

/** A song the dashboard plays now, as the reconcile step sees it. */
export interface PlayableSong {
  tmdbId: number;
  songKey: string;
  videoId: string;
}

/**
 * A migration step: SQL run with `exec`, or a function for a step that needs logic (v5's owner step and row-count check,
 * sharing-phase-3-per-person.md §3.3). Either runs inside the migration's transaction.
 */
export type UserMigration = string | ((db: DatabaseSync, now: Date) => void);

/** The four listener tables v5 gives a person (sharing-phase-3-per-person.md §3). */
const PERSON_TABLES = ['favorites', 'recent_queues', 'plays', 'daily_mixes'] as const;

/**
 * v5 (sharing-phase-3-per-person.md §3): `person_id` on favorites, Recent, plays and Daily Mix, `device_id` on plays.
 * SQLite cannot change a primary key in place, so each table is rebuilt and today's rows become the owner's. Rows with
 * no live owner (an old v3 backup restored) make one, named `Owner`: before Phase 2 the owner was the only user. An
 * empty database makes nobody. Each table must keep its row count, or the migration throws (and rolls back).
 */
function migrateV5(db: DatabaseSync, now: Date): void {
  const count = (t: string) => Number((db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n);
  const before = Object.fromEntries(PERSON_TABLES.map((t) => [t, count(t)])) as Record<(typeof PERSON_TABLES)[number], number>;
  let owner = (db.prepare("SELECT person_id FROM people WHERE role = 'owner' AND removed_at IS NULL").get() as { person_id: string } | undefined)?.person_id ?? null;
  if (!owner && Object.values(before).some((n) => n > 0)) {
    owner = randomUUID();
    db.prepare("INSERT INTO people (person_id, name, role, created_at) VALUES (?, 'Owner', 'owner', ?)").run(owner, now.toISOString());
  }
  db.exec(`
    CREATE TABLE favorites_v5 (
      person_id TEXT NOT NULL REFERENCES people (person_id),
      language TEXT NOT NULL,
      tmdb_id INTEGER NOT NULL,
      song_key TEXT NOT NULL,
      video_id TEXT NOT NULL,
      added_at TEXT NOT NULL,
      PRIMARY KEY (person_id, language, tmdb_id, song_key)
    );
    CREATE TABLE recent_queues_v5 (
      person_id TEXT NOT NULL REFERENCES people (person_id),
      language TEXT NOT NULL,
      recipe_key TEXT NOT NULL,
      recipe TEXT NOT NULL,
      label TEXT NOT NULL,
      color TEXT NOT NULL,
      shuffle INTEGER NOT NULL CHECK (shuffle IN (0, 1)),
      played_at TEXT NOT NULL,
      PRIMARY KEY (person_id, language, recipe_key)
    );
    CREATE TABLE plays_v5 (
      play_id TEXT PRIMARY KEY,
      person_id TEXT NOT NULL REFERENCES people (person_id),
      device_id TEXT REFERENCES devices (device_id),
      language TEXT NOT NULL,
      tmdb_id INTEGER NOT NULL,
      song_key TEXT NOT NULL,
      video_id TEXT NOT NULL,
      played_at TEXT NOT NULL,
      heard_s INTEGER NOT NULL
    );
    CREATE TABLE daily_mixes_v5 (
      person_id TEXT NOT NULL REFERENCES people (person_id),
      language TEXT NOT NULL,
      date TEXT NOT NULL,
      position INTEGER NOT NULL,
      tmdb_id INTEGER NOT NULL,
      song_key TEXT NOT NULL,
      video_id TEXT NOT NULL,
      source TEXT NOT NULL CHECK (source IN ('new', 'favorite', 'all_time')),
      PRIMARY KEY (person_id, language, date, position)
    );
  `);
  // With no owner there are no rows (checked above), so the copies insert nothing.
  db.prepare('INSERT INTO favorites_v5 SELECT ?, language, tmdb_id, song_key, video_id, added_at FROM favorites').run(owner);
  db.prepare('INSERT INTO recent_queues_v5 SELECT ?, language, recipe_key, recipe, label, color, shuffle, played_at FROM recent_queues').run(owner);
  db.prepare('INSERT INTO plays_v5 SELECT play_id, ?, NULL, language, tmdb_id, song_key, video_id, played_at, heard_s FROM plays').run(owner);
  db.prepare('INSERT INTO daily_mixes_v5 SELECT ?, language, date, position, tmdb_id, song_key, video_id, source FROM daily_mixes').run(owner);
  for (const t of PERSON_TABLES) db.exec(`DROP TABLE ${t}; ALTER TABLE ${t}_v5 RENAME TO ${t};`);
  db.exec(`
    CREATE INDEX favorites_video ON favorites (person_id, language, video_id);
    CREATE INDEX recent_queues_played ON recent_queues (person_id, language, played_at);
    CREATE INDEX plays_played ON plays (person_id, language, played_at);
    CREATE INDEX plays_trim ON plays (played_at);
  `);
  for (const t of PERSON_TABLES) {
    const after = count(t);
    if (after !== before[t]) throw new Error(`v5: ${t} had ${before[t]} rows, ${after} after the copy; not migrated`);
  }
}

/** USER_MIGRATIONS[i] upgrades schema_version i → i+1. Append only; never edit a shipped entry. */
export const USER_MIGRATIONS: readonly UserMigration[] = [
  `
  CREATE TABLE favorites (
    language TEXT NOT NULL,
    tmdb_id INTEGER NOT NULL,
    song_key TEXT NOT NULL,
    video_id TEXT NOT NULL,
    added_at TEXT NOT NULL,
    PRIMARY KEY (language, tmdb_id, song_key)
  );
  CREATE INDEX favorites_video ON favorites (language, video_id);
  CREATE TABLE daily_mixes (
    language TEXT NOT NULL,
    date TEXT NOT NULL,
    position INTEGER NOT NULL,
    tmdb_id INTEGER NOT NULL,
    song_key TEXT NOT NULL,
    video_id TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('new', 'favorite', 'all_time')),
    PRIMARY KEY (language, date, position)
  );
  `,
  // v2 (mood-corrections-and-tag-moods.md A.4): the listener's mood corrections, beside favorites.
  `
  CREATE TABLE mood_corrections (
    language TEXT NOT NULL,
    tmdb_id INTEGER NOT NULL,
    song_key TEXT NOT NULL,
    video_id TEXT NOT NULL,
    mood TEXT NOT NULL,
    corrected_at TEXT NOT NULL,
    PRIMARY KEY (language, tmdb_id, song_key)
  );
  CREATE INDEX mood_corrections_video ON mood_corrections (language, video_id);
  `,
  // v3 (listener-data.md §4.1): Recent on the server and the plays log, in one migration.
  `
  CREATE TABLE recent_queues (
    language TEXT NOT NULL,
    recipe_key TEXT NOT NULL,
    recipe TEXT NOT NULL,
    label TEXT NOT NULL,
    color TEXT NOT NULL,
    shuffle INTEGER NOT NULL CHECK (shuffle IN (0, 1)),
    played_at TEXT NOT NULL,
    PRIMARY KEY (language, recipe_key)
  );
  CREATE INDEX recent_queues_played ON recent_queues (language, played_at);
  CREATE TABLE plays (
    play_id TEXT PRIMARY KEY,
    language TEXT NOT NULL,
    tmdb_id INTEGER NOT NULL,
    song_key TEXT NOT NULL,
    video_id TEXT NOT NULL,
    played_at TEXT NOT NULL,
    heard_s INTEGER NOT NULL
  );
  CREATE INDEX plays_played ON plays (language, played_at);
  `,
  // v4 (sharing-phase-2-login.md §3): people, their devices (sessions) and invites; pair codes for Phase 5.
  `
  CREATE TABLE people (
    person_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner', 'listener')),
    created_at TEXT NOT NULL,
    removed_at TEXT
  );
  CREATE UNIQUE INDEX people_one_owner ON people (role) WHERE role = 'owner' AND removed_at IS NULL;
  CREATE TABLE devices (
    device_id TEXT PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES people (person_id),
    token_hash TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL,
    created_via TEXT NOT NULL CHECK (created_via IN ('invite', 'pair')),
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    renewed_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    removed_at TEXT
  );
  CREATE INDEX devices_person ON devices (person_id);
  CREATE TABLE invites (
    invite_id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    person_id TEXT NOT NULL REFERENCES people (person_id),
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    used_device TEXT REFERENCES devices (device_id),
    revoked_at TEXT
  );
  CREATE INDEX invites_person ON invites (person_id);
  CREATE TABLE pair_codes (
    code_hash TEXT PRIMARY KEY,
    pending_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    approved_by TEXT REFERENCES devices (device_id),
    device_id TEXT REFERENCES devices (device_id)
  );
  `,
  // v5 (sharing-phase-3-per-person.md §3): listener data per person.
  migrateV5,
];

const BACKUPS_KEPT = 14;
const MIX_DAYS_KEPT = 7;
/** Recent queues kept per language (listener-data.md §4.2). */
export const RECENT_KEPT = 12;
/** Plays kept in the log; older ones are trimmed on every write and when the server starts. */
export const PLAYS_KEPT_DAYS = 90;
/** Plays sent to the page: 8 days, so the page's "today plus six local days" window is always covered (§9.1). */
export const PLAYS_SENT_DAYS = 8;
const DAY_MS = 86_400_000;

/** A queue the listener started (§2): identity is the recipe without label, colour and shuffle. */
export interface RecentQueue {
  language: string;
  recipe: Record<string, unknown>;
  label: string;
  color: string;
  shuffle: boolean;
  playedAt: string;
}

/** A song heard (§2): one row per play, made by the page with its own ID. */
export interface Play {
  playId: string;
  language: string;
  tmdbId: number;
  songKey: string;
  videoId: string;
  playedAt: string;
  heardS: number;
}

/** A recipe's identity: its fields without `label`, `color` and `shuffle`, as JSON with sorted keys. */
export function recipeKey(recipe: Record<string, unknown>): string {
  const keys = Object.keys(recipe).filter((k) => k !== 'label' && k !== 'color' && k !== 'shuffle').sort();
  return JSON.stringify(Object.fromEntries(keys.map((k) => [k, recipe[k]])));
}

/** The server's local calendar date (YYYY-MM-DD): the Daily Mix day and the backup day. */
export function localDay(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The oldest `played_at` the log keeps: PLAYS_KEPT_DAYS before `now`. */
export function playsCutoff(now: string): string {
  return new Date(Date.parse(now) - PLAYS_KEPT_DAYS * DAY_MS).toISOString();
}

/** Stored mood corrections, newest first (one language, or all). Also read by the catalog worker on its own read-only
 *  connection (performance-optimizations.md P1). */
export function readCorrections(db: DatabaseSync, language?: string): MoodCorrection[] {
  const rows = (language
    ? db.prepare('SELECT * FROM mood_corrections WHERE language = ? ORDER BY corrected_at DESC, song_key').all(language)
    : db.prepare('SELECT * FROM mood_corrections ORDER BY corrected_at DESC, song_key').all()) as { language: string; tmdb_id: number; song_key: string; video_id: string; mood: string; corrected_at: string }[];
  return rows.map((r) => ({ language: r.language, tmdbId: r.tmdb_id, songKey: r.song_key, videoId: r.video_id, mood: r.mood, correctedAt: r.corrected_at }));
}

/** The moves `reconcileCorrections` makes (A.3), worked out without writing: each correction whose song now plays
 *  another video, or whose key is gone but whose video plays under another key. */
export function correctionsPlan(list: MoodCorrection[], songs: PlayableSong[]): { c: MoodCorrection; to: PlayableSong }[] {
  const byKey = new Map(songs.map((s) => [`${s.tmdbId}\u0000${s.songKey}`, s]));
  const byVideo = new Map(songs.map((s) => [s.videoId, s]));
  const plan: { c: MoodCorrection; to: PlayableSong }[] = [];
  for (const c of list) {
    const same = byKey.get(`${c.tmdbId}\u0000${c.songKey}`);
    if (same) { if (same.videoId !== c.videoId) plan.push({ c, to: same }); continue; }
    const moved = byVideo.get(c.videoId);
    if (moved) plan.push({ c, to: moved });
  }
  return plan;
}

/**
 * One language's corrections as `reconcileCorrections` would leave them, in memory: the catalog worker builds with
 * these while the main thread writes the same moves to user.db before the new catalog is served (P1). Same order as
 * `corrections()`.
 */
export function reconciledCorrections(list: MoodCorrection[], songs: PlayableSong[]): MoodCorrection[] {
  const plan = correctionsPlan(list, songs);
  if (!plan.length) return list;
  const k = (tmdbId: number, songKey: string) => `${tmdbId}\u0000${songKey}`;
  const rows = new Map(list.map((c) => [k(c.tmdbId, c.songKey), { ...c }]));
  for (const { c, to } of plan) {
    const from = k(c.tmdbId, c.songKey), into = k(to.tmdbId, to.songKey);
    const target = from === into ? undefined : rows.get(into);
    if (target) {
      if (c.correctedAt > target.correctedAt) Object.assign(target, { mood: c.mood, correctedAt: c.correctedAt });
      target.videoId = to.videoId;
      rows.delete(from);
    } else {
      const row = rows.get(from);
      if (!row) continue;
      rows.delete(from);
      rows.set(into, { ...row, tmdbId: to.tmdbId, songKey: to.songKey, videoId: to.videoId });
    }
  }
  return [...rows.values()].sort((a, b) => b.correctedAt.localeCompare(a.correctedAt) || (a.songKey < b.songKey ? -1 : a.songKey > b.songKey ? 1 : 0));
}

export class UserStore {
  readonly db: DatabaseSync;
  /** People, devices and invites (sharing-phase-2-login.md §3), on the same database and clock. */
  readonly people: People;
  private lastBackupDay: string | null = null;

  /**
   * Opens (creating if needed) and migrates the store. `backupDir` null: no backups (tests). `today` gives the server's
   * local date; injected so tests can cross midnight. A file with data that needs a migration is copied first
   * (`user-v<from>-<time>.db`, A.4); if that copy fails the constructor throws and the file is left as it was.
   */
  constructor(readonly file: string, private readonly o: { backupDir: string | null; today?: () => string; log?: (line: string) => void; now?: () => Date } = { backupDir: null }) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    try {
      this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
      this.migrate();
      this.people = new People(this.db, () => (this.o.now ? this.o.now() : new Date()));
    } catch (err) {
      this.db.close();
      throw err;
    }
  }

  private today(): string {
    return this.o.today ? this.o.today() : localDay();
  }

  private migrate(): void {
    this.db.exec('CREATE TABLE IF NOT EXISTS meta (schema_version INTEGER NOT NULL)');
    let row = this.db.prepare('SELECT schema_version FROM meta').get() as { schema_version: number } | undefined;
    if (!row) {
      this.db.exec('INSERT INTO meta (schema_version) VALUES (0)');
      row = { schema_version: 0 };
    }
    const from = row.schema_version;
    if (from > USER_MIGRATIONS.length) throw new Error(`user.db schema v${from} is newer than this dashboard (v${USER_MIGRATIONS.length})`);
    if (from > 0 && from < USER_MIGRATIONS.length) this.backupBeforeMigration(from);
    for (let v = from; v < USER_MIGRATIONS.length; v++) {
      this.tx(() => {
        const m = USER_MIGRATIONS[v]!;
        if (typeof m === 'string') this.db.exec(m);
        else m(this.db, this.o.now ? this.o.now() : new Date());
        this.db.prepare('UPDATE meta SET schema_version = ?').run(v + 1);
      });
    }
  }

  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  close(): void {
    this.db.close();
  }

  // ---- Backups -------------------------------------------------------------------------------------------------

  /**
   * `VACUUM INTO <backupDir>/user-<date>.db`, at most once a day: skipped when today's file exists (a second restart
   * the same day; VACUUM INTO refuses to overwrite). Keeps the newest 14. Returns the file written, or null.
   */
  backup(): string | null {
    const dir = this.o.backupDir;
    if (!dir || this.file === ':memory:') return null;
    const day = this.today();
    this.lastBackupDay = day;
    const out = path.join(dir, `user-${day}.db`);
    if (fs.existsSync(out)) return null;
    fs.mkdirSync(dir, { recursive: true });
    this.db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`);
    const old = fs.readdirSync(dir).filter((f) => /^user-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().reverse().slice(BACKUPS_KEPT);
    for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
    return out;
  }

  /**
   * Before a pending migration (A.4): `VACUUM INTO <backupDir>/user-v<from>-<time>.db`, kept outside the 14 daily
   * copies. Throws when the copy fails, so the migration does not run unprotected. No backup dir (tests): nothing.
   */
  private backupBeforeMigration(from: number): void {
    const dir = this.o.backupDir;
    if (!dir || this.file === ':memory:') return;
    const stamp = (this.o.now ? this.o.now() : new Date()).toISOString().replace(/[-:]/g, '').replace(/\..*$/, '');
    const out = path.join(dir, `user-v${from}-${stamp}.db`);
    try {
      fs.mkdirSync(dir, { recursive: true });
      this.db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`);
    } catch (err) {
      throw new Error(`backup before migrating user.db from v${from} failed (${(err as Error).message}); not migrated`);
    }
    this.o.log?.(`dashboard: backed up user.db v${from} to ${out} before migrating`);
  }

  /** Before the first write of a day: back up the store as it stood. A failed backup is logged, never blocks a write. */
  private beforeWrite(): void {
    if (this.lastBackupDay === this.today()) return;
    try {
      this.backup();
    } catch (err) {
      this.o.log?.(`dashboard: user.db backup failed (${(err as Error).message})`);
    }
  }

  // ---- Mood corrections (mood-corrections-and-tag-moods.md A) ----------------------------------------------------

  corrections(language?: string): MoodCorrection[] {
    return readCorrections(this.db, language);
  }

  /** Set a song's mood. Setting it again replaces the mood and the time. Returns the stored correction. */
  setCorrection(c: Omit<MoodCorrection, 'correctedAt'>, now: string): MoodCorrection {
    this.beforeWrite();
    this.db.prepare(
      `INSERT INTO mood_corrections (language, tmdb_id, song_key, video_id, mood, corrected_at) VALUES (?,?,?,?,?,?)
       ON CONFLICT (language, tmdb_id, song_key) DO UPDATE SET video_id = excluded.video_id, mood = excluded.mood, corrected_at = excluded.corrected_at`,
    ).run(c.language, c.tmdbId, c.songKey, c.videoId, c.mood, now);
    return { ...c, correctedAt: now };
  }

  /**
   * Remove a song's correction (back to Claude's choice): the row with the song's key, and any row whose video matches
   * (A.3, belt and braces). True when something was removed.
   */
  removeCorrection(c: Pick<MoodCorrection, 'language' | 'tmdbId' | 'songKey'> & { videoId?: string }): boolean {
    this.beforeWrite();
    return this.tx(() => {
      let n = Number(this.db.prepare('DELETE FROM mood_corrections WHERE language = ? AND tmdb_id = ? AND song_key = ?').run(c.language, c.tmdbId, c.songKey).changes);
      if (c.videoId) n += Number(this.db.prepare('DELETE FROM mood_corrections WHERE language = ? AND video_id = ?').run(c.language, c.videoId).changes);
      return n > 0;
    });
  }

  /**
   * Keep corrections matched to the songs the dashboard plays now (A.3), as `reconcile` does for favorites: a key that
   * still matches takes the song's current video; a key gone but whose video matches moves to that song's key; two
   * corrections on the same song (a merge) keep the most recent `corrected_at`. One matching neither stays stored,
   * unused. Writes only when something changed. Returns the moves made.
   */
  reconcileCorrections(language: string, songs: PlayableSong[]): number {
    const plan = correctionsPlan(this.corrections(language), songs);
    if (!plan.length) return 0;
    this.beforeWrite();
    this.tx(() => {
      for (const { c, to } of plan) {
        const isSelf = c.tmdbId === to.tmdbId && c.songKey === to.songKey;
        const target = isSelf ? undefined : this.db.prepare('SELECT corrected_at FROM mood_corrections WHERE language = ? AND tmdb_id = ? AND song_key = ?')
          .get(language, to.tmdbId, to.songKey) as { corrected_at: string } | undefined;
        if (target) {
          // A merge: the most recent correction wins; the other row goes.
          if (c.correctedAt > target.corrected_at) {
            this.db.prepare('UPDATE mood_corrections SET mood = ?, corrected_at = ?, video_id = ? WHERE language = ? AND tmdb_id = ? AND song_key = ?')
              .run(c.mood, c.correctedAt, to.videoId, language, to.tmdbId, to.songKey);
          } else {
            this.db.prepare('UPDATE mood_corrections SET video_id = ? WHERE language = ? AND tmdb_id = ? AND song_key = ?').run(to.videoId, language, to.tmdbId, to.songKey);
          }
          this.db.prepare('DELETE FROM mood_corrections WHERE language = ? AND tmdb_id = ? AND song_key = ?').run(language, c.tmdbId, c.songKey);
        } else {
          this.db.prepare('UPDATE mood_corrections SET tmdb_id = ?, song_key = ?, video_id = ? WHERE language = ? AND tmdb_id = ? AND song_key = ?')
            .run(to.tmdbId, to.songKey, to.videoId, language, c.tmdbId, c.songKey);
        }
      }
    });
    return plan.length;
  }

  // ---- Listener data, per person (sharing-phase-3-per-person.md §4) ---------------------------------------------

  /**
   * One person's favorites, Recent, plays and Daily Mix: the only way to reach listener data, so no read or write can
   * forget whose it is. Throws for an unknown or removed person.
   */
  of(personId: string): PersonData {
    const p = this.people.person(personId);
    if (!p) throw new Error(`no such person (${personId})`);
    if (p.removedAt) throw new Error(`person ${personId} was removed`);
    return new PersonData(personId, this.db, { tx: (fn) => this.tx(fn), beforeWrite: () => this.beforeWrite() });
  }

  /**
   * Keep **everyone's** favorites matched to the songs the dashboard plays now (§4.2, dashboard-home.md §6.3): a
   * favorite whose key still matches takes the song's current video (the fallback for later); one whose key no longer
   * matches but whose video does moves to that song's key; two of one person's that end up as the same song become one
   * with the earlier `added_at` (never across people). A favorite matching neither stays stored (hidden until its song
   * returns). Writes only when something changed. Returns the moves made.
   */
  reconcileAll(language: string, songs: PlayableSong[]): number {
    const byKey = new Map(songs.map((s) => [`${s.tmdbId}\u0000${s.songKey}`, s]));
    const byVideo = new Map(songs.map((s) => [s.videoId, s]));
    const favs = this.db.prepare('SELECT person_id, tmdb_id, song_key, video_id, added_at FROM favorites WHERE language = ? ORDER BY person_id, added_at DESC, song_key').all(language) as
      { person_id: string; tmdb_id: number; song_key: string; video_id: string; added_at: string }[];
    const plan: { person: string; tmdbId: number; songKey: string; addedAt: string; to: PlayableSong }[] = [];
    for (const f of favs) {
      const same = byKey.get(`${f.tmdb_id}\u0000${f.song_key}`);
      const row = { person: f.person_id, tmdbId: f.tmdb_id, songKey: f.song_key, addedAt: f.added_at };
      if (same) { if (same.videoId !== f.video_id) plan.push({ ...row, to: same }); continue; }
      const moved = byVideo.get(f.video_id);
      if (moved) plan.push({ ...row, to: moved });
    }
    if (!plan.length) return 0;
    this.beforeWrite();
    this.tx(() => {
      const target = this.db.prepare('SELECT added_at FROM favorites WHERE person_id = ? AND language = ? AND tmdb_id = ? AND song_key = ?');
      const merge = this.db.prepare('UPDATE favorites SET added_at = MIN(added_at, ?), video_id = ? WHERE person_id = ? AND language = ? AND tmdb_id = ? AND song_key = ?');
      const drop = this.db.prepare('DELETE FROM favorites WHERE person_id = ? AND language = ? AND tmdb_id = ? AND song_key = ?');
      const move = this.db.prepare('UPDATE favorites SET tmdb_id = ?, song_key = ?, video_id = ? WHERE person_id = ? AND language = ? AND tmdb_id = ? AND song_key = ?');
      for (const { person, tmdbId, songKey, addedAt, to } of plan) {
        const isSelf = tmdbId === to.tmdbId && songKey === to.songKey;
        if (!isSelf && target.get(person, language, to.tmdbId, to.songKey)) {
          merge.run(addedAt, to.videoId, person, language, to.tmdbId, to.songKey);
          drop.run(person, language, tmdbId, songKey);
        } else {
          move.run(to.tmdbId, to.songKey, to.videoId, person, language, tmdbId, songKey);
        }
      }
    });
    return plan.length;
  }

  /** The 90-day trim on its own, for everyone and every language: run when the server starts, so a quiet month still trims. */
  trimPlays(now: string): number {
    return Number(this.db.prepare('DELETE FROM plays WHERE played_at < ?').run(playsCutoff(now)).changes);
  }

  /**
   * The owner's admin view (sharing-phase-6-admin-view.md §3): reads any person's listener data, removed people
   * included, and deletes a removed person outright. Separate from `of()`, which stays the only write path and still
   * refuses removed people.
   */
  get admin(): AdminReads {
    return new AdminReads(this.db, this.people, { tx: (fn) => this.tx(fn), beforeWrite: () => this.beforeWrite() });
  }
}

/** A play as the admin view reads it (§3): no `play_id`; `deviceId` null for plays from before Phase 3. */
export interface AdminPlay { language: string; tmdbId: number; songKey: string; videoId: string; playedAt: string; heardS: number; deviceId: string | null }
/** A play as the People list reads it (§4.1): enough to match it to the catalog and place it on a day. */
export interface AdminPlayRef { language: string; songKey: string; videoId: string; playedAt: string }
/** A device as the admin view reads it: never a token hash. */
export interface AdminDevice { id: string; label: string; createdAt: string; lastSeenAt: string; removedAt: string | null }
export interface PersonActivity { plays: AdminPlay[]; favorites: Favorite[]; devices: AdminDevice[] }
/** Newest plays kept per person for the People list's Last played (§4.1). */
export const LAST_PLAYS_SENT = 10;

/** Rows deleted per table by `AdminReads.deletePerson`, in the order they go (§4.3). */
export type DeletedCounts = Record<'plays' | 'favorites' | 'recent_queues' | 'daily_mixes' | 'pair_codes' | 'invites' | 'devices' | 'people', number>;

/** Made by `UserStore.admin`. Every read is by person ID; the only write is `deletePerson`. */
export class AdminReads {
  constructor(
    private readonly db: DatabaseSync,
    private readonly people: People,
    private readonly s: { tx: <T>(fn: () => T) => T; beforeWrite: () => void },
  ) {}

  /** One person's plays at or after `since` (newest first, every language), favorites and every device they have had. */
  activity(personId: string, since: string): PersonActivity {
    const plays = (this.db.prepare('SELECT language, tmdb_id, song_key, video_id, played_at, heard_s, device_id FROM plays WHERE person_id = ? AND played_at >= ? ORDER BY played_at DESC, play_id').all(personId, since) as
      { language: string; tmdb_id: number; song_key: string; video_id: string; played_at: string; heard_s: number; device_id: string | null }[])
      .map((r) => ({ language: r.language, tmdbId: r.tmdb_id, songKey: r.song_key, videoId: r.video_id, playedAt: r.played_at, heardS: r.heard_s, deviceId: r.device_id }));
    const favorites = (this.db.prepare('SELECT language, tmdb_id, song_key, video_id, added_at FROM favorites WHERE person_id = ? ORDER BY added_at DESC, song_key').all(personId) as
      { language: string; tmdb_id: number; song_key: string; video_id: string; added_at: string }[])
      .map((r) => ({ language: r.language, tmdbId: r.tmdb_id, songKey: r.song_key, videoId: r.video_id, addedAt: r.added_at }));
    const devices = (this.db.prepare('SELECT device_id, label, created_at, last_seen_at, removed_at FROM devices WHERE person_id = ? ORDER BY created_at, device_id').all(personId) as
      { device_id: string; label: string; created_at: string; last_seen_at: string; removed_at: string | null }[])
      .map((r) => ({ id: r.device_id, label: r.label, createdAt: r.created_at, lastSeenAt: r.last_seen_at, removedAt: r.removed_at }));
    return { plays, favorites, devices };
  }

  /**
   * Per person with any play since `keptSince` (§4.1): `recent`, every play at or after `recentSince` (newest first),
   * and `last`, their newest LAST_PLAYS_SENT plays at or after `keptSince`, newest first. People without plays are absent.
   */
  summary(recentSince: string, keptSince: string): Map<string, { recent: AdminPlayRef[]; last: AdminPlayRef[] }> {
    type Row = { person_id: string; language: string; song_key: string; video_id: string; played_at: string };
    const ref = (r: Row): AdminPlayRef => ({ language: r.language, songKey: r.song_key, videoId: r.video_id, playedAt: r.played_at });
    const out = new Map<string, { recent: AdminPlayRef[]; last: AdminPlayRef[] }>();
    const of = (id: string) => { let e = out.get(id); if (!e) out.set(id, (e = { recent: [], last: [] })); return e; };
    const last = this.db.prepare(
      `SELECT person_id, language, song_key, video_id, played_at FROM (
         SELECT *, ROW_NUMBER() OVER (PARTITION BY person_id ORDER BY played_at DESC, play_id) AS n FROM plays WHERE played_at >= ?
       ) WHERE n <= ? ORDER BY person_id, played_at DESC, play_id`,
    ).all(keptSince, LAST_PLAYS_SENT) as Row[];
    for (const r of last) of(r.person_id).last.push(ref(r));
    const recent = this.db.prepare('SELECT person_id, language, song_key, video_id, played_at FROM plays WHERE played_at >= ? ORDER BY person_id, played_at DESC, play_id').all(recentSince) as Row[];
    for (const r of recent) of(r.person_id).recent.push(ref(r));
    return out;
  }

  /**
   * Deletes a removed listener and every row of theirs (§4.3), in one transaction, children before parents (foreign keys
   * are enforced). The owner is refused (`owner_protected`), a live listener too (`not_removed`: Remove comes first).
   */
  deletePerson(personId: string): { name: string; counts: DeletedCounts } {
    const p = this.people.person(personId);
    if (!p) throw new PeopleError('not_found', 404, 'no such person');
    if (p.role === 'owner') throw new PeopleError('owner_protected', 409, 'the owner cannot be deleted');
    if (!p.removedAt) throw new PeopleError('not_removed', 409, 'remove first');
    this.s.beforeWrite();
    return this.s.tx(() => {
      const run = (sql: string, ...args: string[]) => Number(this.db.prepare(sql).run(...args).changes);
      const mine = 'SELECT device_id FROM devices WHERE person_id = ?';
      const counts: DeletedCounts = {
        plays: run('DELETE FROM plays WHERE person_id = ?', personId),
        favorites: run('DELETE FROM favorites WHERE person_id = ?', personId),
        recent_queues: run('DELETE FROM recent_queues WHERE person_id = ?', personId),
        daily_mixes: run('DELETE FROM daily_mixes WHERE person_id = ?', personId),
        // Both columns point at devices: the TV that was paired and the phone that approved it (review §13.2).
        pair_codes: run(`DELETE FROM pair_codes WHERE device_id IN (${mine}) OR approved_by IN (${mine})`, personId, personId),
        invites: run('DELETE FROM invites WHERE person_id = ?', personId),
        devices: run('DELETE FROM devices WHERE person_id = ?', personId),
        people: run('DELETE FROM people WHERE person_id = ?', personId),
      };
      return { name: p.name, counts };
    });
  }
}

/** Why a play was not stored for the requester (§4.3): its ID belongs to another person's play. */
export const PLAY_ID_IN_USE = 'id in use';

/**
 * One person's listener data (sharing-phase-3-per-person.md §4), made by `UserStore.of`. Every statement binds
 * `person_id`. The 90-day plays trim and the 7-day mix trim run across everyone (they are by date).
 */
export class PersonData {
  constructor(
    readonly personId: string,
    private readonly db: DatabaseSync,
    private readonly s: { tx: <T>(fn: () => T) => T; beforeWrite: () => void },
  ) {}

  // ---- Favorites ---------------------------------------------------------------------------------------------------

  favorites(language?: string): Favorite[] {
    const rows = (language
      ? this.db.prepare('SELECT * FROM favorites WHERE person_id = ? AND language = ? ORDER BY added_at DESC, song_key').all(this.personId, language)
      : this.db.prepare('SELECT * FROM favorites WHERE person_id = ? ORDER BY added_at DESC, song_key').all(this.personId)) as { language: string; tmdb_id: number; song_key: string; video_id: string; added_at: string }[];
    return rows.map((r) => ({ language: r.language, tmdbId: r.tmdb_id, songKey: r.song_key, videoId: r.video_id, addedAt: r.added_at }));
  }

  /** Heart a song. Hearting it again keeps the first `added_at`. Returns the stored favorite. */
  addFavorite(f: Omit<Favorite, 'addedAt'>, now: string): Favorite {
    this.s.beforeWrite();
    this.db.prepare('INSERT INTO favorites (person_id, language, tmdb_id, song_key, video_id, added_at) VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING')
      .run(this.personId, f.language, f.tmdbId, f.songKey, f.videoId, now);
    const r = this.db.prepare('SELECT added_at FROM favorites WHERE person_id = ? AND language = ? AND tmdb_id = ? AND song_key = ?').get(this.personId, f.language, f.tmdbId, f.songKey) as { added_at: string };
    return { ...f, addedAt: r.added_at };
  }

  /** Unheart a song. True when something was removed. */
  removeFavorite(f: Pick<Favorite, 'language' | 'tmdbId' | 'songKey'>): boolean {
    this.s.beforeWrite();
    return Number(this.db.prepare('DELETE FROM favorites WHERE person_id = ? AND language = ? AND tmdb_id = ? AND song_key = ?').run(this.personId, f.language, f.tmdbId, f.songKey).changes) > 0;
  }

  // ---- Recent (listener-data.md §4.2) ------------------------------------------------------------------------------

  /** A language's Recent, newest first, at most RECENT_KEPT. */
  recent(language: string): RecentQueue[] {
    const rows = this.db.prepare('SELECT * FROM recent_queues WHERE person_id = ? AND language = ? ORDER BY played_at DESC, recipe_key LIMIT ?').all(this.personId, language, RECENT_KEPT) as
      { language: string; recipe: string; label: string; color: string; shuffle: number; played_at: string }[];
    return rows.map((r) => ({ language: r.language, recipe: JSON.parse(r.recipe) as Record<string, unknown>, label: r.label, color: r.color, shuffle: r.shuffle === 1, playedAt: r.played_at }));
  }

  /**
   * A queue started: upsert by recipe (moves to the top, takes the new label, colour and shuffle), then keep the newest
   * RECENT_KEPT for that language; one transaction. `now` is the server's time. Returns the language's Recent.
   */
  rememberRecent(e: Omit<RecentQueue, 'playedAt'>, now: string): RecentQueue[] {
    this.s.beforeWrite();
    const recipe = Object.fromEntries(Object.entries(e.recipe).filter(([k]) => k !== 'label' && k !== 'color' && k !== 'shuffle'));
    this.s.tx(() => {
      // A start in the same millisecond as the newest must still land on top.
      const top = this.db.prepare('SELECT MAX(played_at) AS t FROM recent_queues WHERE person_id = ? AND language = ?').get(this.personId, e.language) as { t: string | null };
      const at = top.t && top.t >= now ? new Date(Date.parse(top.t) + 1).toISOString() : now;
      this.db.prepare(
        `INSERT INTO recent_queues (person_id, language, recipe_key, recipe, label, color, shuffle, played_at) VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT (person_id, language, recipe_key) DO UPDATE SET recipe = excluded.recipe, label = excluded.label, color = excluded.color, shuffle = excluded.shuffle, played_at = excluded.played_at`,
      ).run(this.personId, e.language, recipeKey(recipe), JSON.stringify(recipe), e.label, e.color, e.shuffle ? 1 : 0, at);
      this.db.prepare(
        `DELETE FROM recent_queues WHERE person_id = ? AND language = ? AND recipe_key NOT IN
         (SELECT recipe_key FROM recent_queues WHERE person_id = ? AND language = ? ORDER BY played_at DESC, recipe_key LIMIT ?)`,
      ).run(this.personId, e.language, this.personId, e.language, RECENT_KEPT);
    });
    return this.recent(e.language);
  }

  // ---- Plays (listener-data.md §4.2) -------------------------------------------------------------------------------

  /** A language's plays at or after `since` (ISO), newest first. */
  plays(language: string, since: string): Play[] {
    const rows = this.db.prepare('SELECT * FROM plays WHERE person_id = ? AND language = ? AND played_at >= ? ORDER BY played_at DESC, play_id').all(this.personId, language, since) as
      { play_id: string; language: string; tmdb_id: number; song_key: string; video_id: string; played_at: string; heard_s: number }[];
    return rows.map((r) => ({ playId: r.play_id, language: r.language, tmdbId: r.tmdb_id, songKey: r.song_key, videoId: r.video_id, playedAt: r.played_at, heardS: r.heard_s }));
  }

  /**
   * Store checked plays in one transaction, from `deviceId` (null: unknown): a new `playId` is inserted; a known one of
   * this person's only raises `heard_s` (nothing else changes, the device included, so a repeat is harmless). A
   * `playId` already used by another person's play changes nothing and comes back rejected (§4.3). Then each touched
   * language's plays past PLAYS_KEPT_DAYS are trimmed, for everyone. `stored` holds the `heardS` the store now has for
   * each of this person's plays.
   */
  recordPlays(plays: Play[], deviceId: string | null, now: string): { stored: { playId: string; heardS: number }[]; rejected: { playId: string; reason: string }[] } {
    if (!plays.length) return { stored: [], rejected: [] };
    this.s.beforeWrite();
    return this.s.tx(() => {
      const ins = this.db.prepare(
        `INSERT INTO plays (play_id, person_id, device_id, language, tmdb_id, song_key, video_id, played_at, heard_s) VALUES (?,?,?,?,?,?,?,?,?)
         ON CONFLICT (play_id) DO UPDATE SET heard_s = MAX(heard_s, excluded.heard_s) WHERE plays.person_id = excluded.person_id`,
      );
      const get = this.db.prepare('SELECT heard_s FROM plays WHERE play_id = ? AND person_id = ?');
      const stored: { playId: string; heardS: number }[] = [], rejected: { playId: string; reason: string }[] = [];
      for (const p of plays) {
        ins.run(p.playId, this.personId, deviceId, p.language, p.tmdbId, p.songKey, p.videoId, p.playedAt, p.heardS);
        const r = get.get(p.playId, this.personId) as { heard_s: number } | undefined;
        if (r) stored.push({ playId: p.playId, heardS: r.heard_s });
        else rejected.push({ playId: p.playId, reason: PLAY_ID_IN_USE });
      }
      const cutoff = playsCutoff(now);
      const del = this.db.prepare('DELETE FROM plays WHERE language = ? AND played_at < ?');
      for (const language of new Set(plays.map((p) => p.language))) del.run(language, cutoff);
      return { stored, rejected };
    });
  }

  // ---- Daily Mix ---------------------------------------------------------------------------------------------------

  dailyMix(language: string, date: string): MixEntry[] | null {
    const rows = this.db.prepare('SELECT position, tmdb_id, song_key, video_id, source FROM daily_mixes WHERE person_id = ? AND language = ? AND date = ? ORDER BY position')
      .all(this.personId, language, date) as { position: number; tmdb_id: number; song_key: string; video_id: string; source: MixSource }[];
    return rows.length ? rows.map((r) => ({ position: r.position, tmdbId: r.tmdb_id, songKey: r.song_key, videoId: r.video_id, source: r.source })) : null;
  }

  /**
   * Store this person's mix for a day in one transaction. If one is already stored (another of their devices asked
   * first), the primary key refuses this one and the stored mix is returned instead, so every device of theirs gets the
   * same mix. Mixes older than 7 days are dropped, for everyone. An empty mix is not stored (the next request tries again).
   */
  saveDailyMix(language: string, date: string, entries: MixEntry[]): { entries: MixEntry[]; stored: boolean } {
    if (!entries.length) return { entries, stored: false };
    const existing = this.dailyMix(language, date);
    if (existing) return { entries: existing, stored: false };
    this.s.beforeWrite();
    try {
      this.s.tx(() => {
        const ins = this.db.prepare('INSERT INTO daily_mixes (person_id, language, date, position, tmdb_id, song_key, video_id, source) VALUES (?,?,?,?,?,?,?,?)');
        for (const e of entries) ins.run(this.personId, language, date, e.position, e.tmdbId, e.songKey, e.videoId, e.source);
        this.db.prepare('DELETE FROM daily_mixes WHERE date < ?').run(addDays(date, -(MIX_DAYS_KEPT - 1)));
      });
    } catch (err) {
      const won = this.dailyMix(language, date);
      if (won) return { entries: won, stored: false };
      throw err;
    }
    return { entries, stored: true };
  }
}
