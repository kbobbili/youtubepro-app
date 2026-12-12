import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isNflEvent, type Cohort, type DiscoveryStatus, type RunIssue, type RunKind, type RunStatus, type SportEvent, type Window } from './domain.ts';

/** Raw `events` row (v3 schema). */
export interface EventRow {
  id: string;
  sport: string;
  competition: string;
  competition_id: string;
  provider: string;
  provider_event_id: string;
  season: number | null;
  stage: string | null;
  participants_json: string;
  meta_json: string;
  start_time: string;
  status: string;
  provider_status: string;
}

export function rowToEvent(r: EventRow): SportEvent {
  return {
    id: r.id, sport: r.sport, competition: r.competition, competitionId: r.competition_id, provider: r.provider, providerEventId: r.provider_event_id,
    season: r.season, startTime: r.start_time, status: r.status as SportEvent['status'], providerStatus: r.provider_status, stage: r.stage,
    participants: JSON.parse(r.participants_json), meta: JSON.parse(r.meta_json),
  };
}

export interface RankingSnapshot {
  /** Provider snapshot identity (e.g. ESPN season/week ref). */
  id: string;
  tour: string;
  providerUpdatedAt: string;
  fetchedAt: string;
  /** True only when the full ranking list was read. */
  complete: boolean;
  /** Provider athlete ID → rank. Absent athletes in a complete snapshot rank below its last entry. */
  ranks: Record<string, number>;
}

/** v1: the original NFL discovery schema (IF NOT EXISTS adopts databases created before versioning). */
const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  sport TEXT NOT NULL,
  cohort TEXT NOT NULL CHECK (cohort IN ('personal','diagnostic')),
  kind TEXT NOT NULL CHECK (kind IN ('prospective','backfill','manual')),
  started_at TEXT NOT NULL,
  finished_at TEXT,
  window_start TEXT NOT NULL,
  window_end TEXT NOT NULL,
  status TEXT CHECK (status IN ('ok','incomplete','failed')),
  issues_json TEXT NOT NULL DEFAULT '[]',
  config_json TEXT NOT NULL,
  quota_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  sport TEXT NOT NULL,
  competition TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  season INTEGER NOT NULL,
  season_type INTEGER NOT NULL,
  week INTEGER NOT NULL,
  start_time TEXT NOT NULL,
  status TEXT NOT NULL,
  provider_status TEXT NOT NULL,
  home_json TEXT NOT NULL,
  away_json TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  -- Observation bounds for completion time. Never overwritten once set.
  last_observed_nonfinal_at TEXT,
  first_observed_final_at TEXT
);

-- Per-run denominators: which events each run considered eligible, under that run's config.
CREATE TABLE IF NOT EXISTS run_events (
  run_id TEXT NOT NULL REFERENCES runs(id),
  event_id TEXT NOT NULL REFERENCES events(id),
  eligible INTEGER NOT NULL,
  PRIMARY KEY (run_id, event_id)
);

CREATE TABLE IF NOT EXISTS discovery (
  event_id TEXT PRIMARY KEY REFERENCES events(id),
  status TEXT NOT NULL CHECK (status IN ('WAITING_FOR_EVENT_END','SEARCHING','FOUND','UNAVAILABLE')),
  first_searched_at TEXT,
  found_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS discovery_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id),
  event_id TEXT NOT NULL REFERENCES events(id),
  source_id TEXT NOT NULL,
  attempted_at TEXT NOT NULL,
  method TEXT NOT NULL,
  scan_complete INTEGER NOT NULL,
  outcome TEXT NOT NULL,
  diagnostics_json TEXT NOT NULL DEFAULT '{}'
);

-- Raw publisher titles stay inside the engine; they are never exported to the TV.
CREATE TABLE IF NOT EXISTS candidates (
  event_id TEXT NOT NULL REFERENCES events(id),
  video_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  raw_title TEXT NOT NULL,
  published_at TEXT NOT NULL,
  duration_seconds INTEGER,
  confidence REAL NOT NULL,
  match_flags_json TEXT NOT NULL,
  metadata_eligible INTEGER NOT NULL,
  metadata_reasons_json TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  PRIMARY KEY (event_id, video_id)
);

-- Deterministic primary per event (one row per event: no duplicate library items).
CREATE TABLE IF NOT EXISTS highlights (
  event_id TEXT PRIMARY KEY REFERENCES events(id),
  video_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  selected_at TEXT NOT NULL
);

-- Playback evidence, independent of metadata screening.
CREATE TABLE IF NOT EXISTS playback_observations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  video_id TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('target-tv','browser')),
  region TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('VERIFIED','FAILED')),
  failure_reason TEXT,
  notes TEXT
);

-- Manual match audits: the only source of "correct"/"wrong" match truth.
CREATE TABLE IF NOT EXISTS match_audits (
  event_id TEXT NOT NULL,
  video_id TEXT NOT NULL,
  verdict TEXT NOT NULL CHECK (verdict IN ('correct','wrong')),
  audited_at TEXT NOT NULL,
  notes TEXT,
  PRIMARY KEY (event_id, video_id)
);
`;

/** v2: playlist-publishing experiment — install identity, metadata revalidation, title screening, publish state. */
const SCHEMA_V2 = `
CREATE TABLE engine_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Latest metadata check per video, from discovery or catalog revalidation.
-- available = 0 only when videos.list succeeded and omitted the video (confirmed removal), never on a failed fetch.
CREATE TABLE video_checks (
  video_id TEXT PRIMARY KEY,
  checked_at TEXT NOT NULL,
  available INTEGER NOT NULL,
  channel_id TEXT,
  title TEXT,
  title_fingerprint TEXT,
  screen_reasons_json TEXT NOT NULL
);

-- Title spoiler heuristic per video, valid for one title fingerprint and screening version.
-- 'unflagged' means the heuristic found no warning, not that the title is proven spoiler-safe.
CREATE TABLE title_screens (
  video_id TEXT PRIMARY KEY,
  title_fingerprint TEXT NOT NULL,
  screening_version INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('flagged','unflagged','unreviewed')),
  reasons_json TEXT NOT NULL,
  screened_at TEXT NOT NULL
);

-- Engine-owned playlists. Never adopted by title; owner channel and install marker are tracked.
CREATE TABLE publish_playlists (
  collection_id TEXT PRIMARY KEY,
  playlist_id TEXT,
  channel_id TEXT NOT NULL,
  install_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('creating','active','unresolved','conflict')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- One row per publisher run. units counts attempted calls (succeeded or not), updated as each call is made.
CREATE TABLE publish_runs (
  id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  quota_day TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('dry-run','apply')),
  status TEXT CHECK (status IN ('ok','incomplete','failed','budget_limited')),
  catalog_generated_at TEXT,
  calls_json TEXT NOT NULL DEFAULT '{}',
  units INTEGER NOT NULL DEFAULT 0,
  summary_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX publish_runs_quota_day ON publish_runs (quota_day);
`;

/**
 * v3: multi-sport events. Rebuilds `events` (SQLite's documented table-rebuild procedure; foreign keys are
 * disabled by migrate() and checked before commit) to add generic columns and make NFL-only columns nullable.
 * NFL rows keep their exact legacy values; participants, stage and meta are derived from them without
 * changing stable IDs. Non-NFL sports never get fabricated home/away teams or weeks.
 */
const SCHEMA_V3 = `
CREATE TABLE events_v3 (
  id TEXT PRIMARY KEY,
  sport TEXT NOT NULL,
  competition TEXT NOT NULL,
  competition_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  season INTEGER,
  -- Legacy NFL-only columns: exact values for NFL rows, NULL for other sports.
  season_type INTEGER,
  week INTEGER,
  home_json TEXT,
  away_json TEXT,
  stage TEXT,
  participants_json TEXT NOT NULL,
  meta_json TEXT NOT NULL DEFAULT '{}',
  start_time TEXT NOT NULL,
  status TEXT NOT NULL,
  provider_status TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  -- Observation bounds for completion time. Never overwritten once set.
  last_observed_nonfinal_at TEXT,
  first_observed_final_at TEXT
);
INSERT INTO events_v3 (id, sport, competition, competition_id, provider, provider_event_id, season, season_type, week, home_json, away_json,
  stage, participants_json, meta_json, start_time, status, provider_status, first_seen_at, last_seen_at, last_observed_nonfinal_at, first_observed_final_at)
SELECT id, sport, competition, competition, provider, provider_event_id, season, season_type, week, home_json, away_json,
  'Week ' || week,
  json_array(
    json_object('id', json_extract(home_json, '$.abbr'), 'name', json_extract(home_json, '$.name'), 'shortName', json_extract(home_json, '$.shortName'), 'abbr', json_extract(home_json, '$.abbr'), 'role', 'home'),
    json_object('id', json_extract(away_json, '$.abbr'), 'name', json_extract(away_json, '$.name'), 'shortName', json_extract(away_json, '$.shortName'), 'abbr', json_extract(away_json, '$.abbr'), 'role', 'away')),
  json_object('seasonType', season_type, 'week', week),
  start_time, status, provider_status, first_seen_at, last_seen_at, last_observed_nonfinal_at, first_observed_final_at
FROM events;
DROP TABLE events;
ALTER TABLE events_v3 RENAME TO events;
CREATE INDEX events_sport_start ON events (sport, start_time);

-- Per-run eligibility reason (e.g. tennis ranking outcome), alongside the existing eligible flag.
ALTER TABLE run_events ADD COLUMN reason TEXT;

-- Ranking snapshots used for eligibility (tennis). ranks_json maps provider athlete ID → rank.
CREATE TABLE ranking_snapshots (
  id TEXT PRIMARY KEY,
  tour TEXT NOT NULL,
  provider_updated_at TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  complete INTEGER NOT NULL,
  ranks_json TEXT NOT NULL
);
`;

/**
 * v4: curated music (docs/11-music/plan.md §5.3, ADR-021) and the project-wide quota ledger. Creates tables only;
 * no existing table or row changes. Enumerated values (kind, mood, status, phase) are validated in code rather than
 * with CHECK constraints, so adding a value later never needs a table rebuild.
 */
const SCHEMA_V4 = `
-- Units for components with no run table of their own (catalog revalidation). One row per component run,
-- updated as each call is attempted, so a crashed run still counts.
CREATE TABLE quota_usage (
  component TEXT NOT NULL,
  run_id TEXT NOT NULL,
  quota_day TEXT NOT NULL,
  units INTEGER NOT NULL,
  recorded_at TEXT NOT NULL,
  PRIMARY KEY (component, run_id)
);
CREATE INDEX quota_usage_day ON quota_usage (quota_day);

-- Mirror of official label uploads. Language comes from the channel's entry in config/music.yaml.
CREATE TABLE music_videos (
  video_id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  title TEXT NOT NULL,
  published_at TEXT NOT NULL,
  duration_seconds INTEGER,
  view_count INTEGER,
  views_checked_at TEXT,
  -- 1 playable in the US, 0 region-blocked, NULL not yet checked.
  playable_us INTEGER,
  -- 0 only when videos.list succeeded and omitted the video (confirmed removal).
  available INTEGER NOT NULL DEFAULT 1,
  -- How the video was found: the uploads listing or a channel playlist (20,000-upload cap workaround).
  found_via TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  refreshed_at TEXT NOT NULL
);
CREATE INDEX music_videos_channel_published ON music_videos (channel_id, published_at);

-- Resumable listing per channel (list_id '' = uploads) and per channel playlist. Saved after every page.
CREATE TABLE music_mirror_progress (
  channel_id TEXT NOT NULL,
  list_id TEXT NOT NULL,
  phase TEXT NOT NULL,
  page_token TEXT,
  pages INTEGER NOT NULL DEFAULT 0,
  items INTEGER NOT NULL DEFAULT 0,
  -- Newest upload seen by the last complete listing; incremental runs stop once they reach it.
  newest_published_at TEXT,
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT,
  PRIMARY KEY (channel_id, list_id)
);

-- TMDB films per language. release_date decides each song's ranking year and This Year eligibility.
CREATE TABLE music_films (
  language TEXT NOT NULL,
  tmdb_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  original_title TEXT,
  release_date TEXT NOT NULL,
  year INTEGER NOT NULL,
  composers_json TEXT NOT NULL DEFAULT '[]',
  popularity REAL,
  fetched_at TEXT NOT NULL,
  PRIMARY KEY (language, tmdb_id)
);
CREATE INDEX music_films_year ON music_films (language, year);

-- Track list per film, for naming only. verification records the composer check (or why there is no list).
CREATE TABLE music_tracklists (
  language TEXT NOT NULL,
  tmdb_id INTEGER NOT NULL,
  source TEXT NOT NULL,
  source_ref TEXT,
  tracks_json TEXT NOT NULL DEFAULT '[]',
  verification TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  fetched_at TEXT NOT NULL,
  PRIMARY KEY (language, tmdb_id)
);

-- Claude's reading of one video title. Never redone unless prompt_version changes.
-- tmdb_id NULL: not a song from a known film. excluded_reason set: devotional, qawwali, jukebox, remix, ...
CREATE TABLE music_tags (
  video_id TEXT PRIMARY KEY,
  language TEXT NOT NULL,
  tmdb_id INTEGER,
  song TEXT,
  kind TEXT,
  mood TEXT,
  excluded_reason TEXT,
  prompt_version INTEGER NOT NULL,
  model TEXT NOT NULL,
  tagged_at TEXT NOT NULL
);
CREATE INDEX music_tags_film ON music_tags (language, tmdb_id);

-- Merge pass: different names for one song within a film.
CREATE TABLE music_aliases (
  language TEXT NOT NULL,
  tmdb_id INTEGER NOT NULL,
  alias TEXT NOT NULL,
  canonical TEXT NOT NULL,
  prompt_version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (language, tmdb_id, alias)
);

-- Ranking snapshots per language and year. The catalog uses each year's latest complete snapshot.
CREATE TABLE music_rankings (
  language TEXT NOT NULL,
  year INTEGER NOT NULL,
  version INTEGER NOT NULL,
  complete INTEGER NOT NULL,
  songs_json TEXT NOT NULL,
  issues_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  PRIMARY KEY (language, year, version)
);

-- One row per music step. youtube_units is updated as each call is attempted and feeds the quota ledger.
CREATE TABLE music_runs (
  id TEXT PRIMARY KEY,
  step TEXT NOT NULL,
  language TEXT,
  year INTEGER,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT,
  quota_day TEXT NOT NULL,
  calls_json TEXT NOT NULL DEFAULT '{}',
  youtube_units INTEGER NOT NULL DEFAULT 0,
  claude_input_tokens INTEGER NOT NULL DEFAULT 0,
  claude_output_tokens INTEGER NOT NULL DEFAULT 0,
  claude_cost_usd REAL NOT NULL DEFAULT 0,
  summary_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX music_runs_quota_day ON music_runs (quota_day);
`;

/** v5: TMDB alternative titles per music film, extra names for candidate matching (Telugu prototype, plan §5.12). */
const SCHEMA_V5 = `
ALTER TABLE music_films ADD COLUMN alt_titles_json TEXT NOT NULL DEFAULT '[]';
`;

/**
 * v6: one view count per tracked music video per weekly collection cycle (docs/11-music/chart-playlists.md §4).
 * checked_on is the Pacific quota day the collecting run started on. Append only; a rerun the same day overwrites.
 */
const SCHEMA_V6 = `
CREATE TABLE music_view_history (
  video_id TEXT NOT NULL,
  checked_on TEXT NOT NULL,
  view_count INTEGER NOT NULL,
  PRIMARY KEY (video_id, checked_on)
);
CREATE INDEX music_view_history_day ON music_view_history (checked_on);
`;

/**
 * v7: JioSaavn editorial tags (docs/11-music/jiosaavn-tags.md §6). Membership per language and tag, written only by the
 * music `tags` step as a diff (first_seen_at survives while a song stays), and one refresh row per language and tag.
 * Not `music_tags`, which holds Claude's reading of each video title.
 */
const SCHEMA_V7 = `
CREATE TABLE music_song_tags (
  language TEXT NOT NULL,
  tag TEXT NOT NULL,
  song_key TEXT NOT NULL,
  tmdb_id INTEGER NOT NULL,
  video_id TEXT NOT NULL,
  source TEXT NOT NULL,
  source_refs_json TEXT NOT NULL,
  matched_by TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  PRIMARY KEY (language, tag, song_key, source)
);
CREATE TABLE music_tag_refresh (
  language TEXT NOT NULL,
  tag TEXT NOT NULL,
  last_attempt_at TEXT NOT NULL,
  last_attempt_status TEXT NOT NULL,
  last_attempt_note TEXT,
  last_success_at TEXT,
  failing_since TEXT,
  lists_read_json TEXT,
  summary_json TEXT,
  PRIMARY KEY (language, tag)
);
`;

/** Sequential migrations: MIGRATIONS[i] upgrades user_version i → i+1. Append only; never edit a shipped entry. */
export const MIGRATIONS: readonly string[] = [SCHEMA_V1, SCHEMA_V2, SCHEMA_V3, SCHEMA_V4, SCHEMA_V5, SCHEMA_V6, SCHEMA_V7];

export class SchemaOutdatedError extends Error {}

export function userVersion(db: DatabaseSync): number {
  return (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
}

export function verifyIntegrity(db: DatabaseSync): void {
  const integrity = db.prepare('PRAGMA integrity_check').all() as { integrity_check: string }[];
  if (integrity.length !== 1 || integrity[0]!.integrity_check !== 'ok') throw new Error(`integrity_check failed: ${JSON.stringify(integrity)}`);
  const fk = db.prepare('PRAGMA foreign_key_check').all();
  if (fk.length) throw new Error(`foreign_key_check failed: ${fk.length} violation(s)`);
}

/**
 * Apply pending migrations, each in its own transaction (user_version is set inside it, so an
 * interrupted migration rolls back cleanly), then verify integrity and foreign keys.
 */
export function migrate(db: DatabaseSync, migrations: readonly string[] = MIGRATIONS): { from: number; to: number } {
  const from = userVersion(db);
  if (from > migrations.length) throw new Error(`Database schema v${from} is newer than this engine (v${migrations.length}); run the matching engine version`);
  // Table rebuilds require foreign keys off (it cannot change inside a transaction); each migration is
  // checked with foreign_key_check before it commits, so a violation rolls that migration back.
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    for (let v = from; v < migrations.length; v++) {
      db.exec('BEGIN IMMEDIATE');
      try {
        db.exec(migrations[v]!);
        const fk = db.prepare('PRAGMA foreign_key_check').all();
        if (fk.length) throw new Error(`foreign_key_check: ${fk.length} violation(s)`);
        db.exec(`PRAGMA user_version = ${v + 1}`);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw new Error(`Migration to v${v + 1} failed and was rolled back: ${(err as Error).message}`);
      }
    }
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
  verifyIntegrity(db);
  return { from, to: userVersion(db) };
}

export interface MigrationResult {
  from: number;
  to: number;
  backup?: string;
}

export interface CandidateRow {
  eventId: string;
  videoId: string;
  sourceId: string;
  channelId: string;
  rawTitle: string;
  publishedAt: string;
  durationSeconds: number | null;
  confidence: number;
  flags: string[];
  metadataEligible: boolean;
  metadataReasons: string[];
}

/** Production's databases and their backups live in `data/prod/` (owner, 2026-12-10); the dev server has `data/dev/`. */
export const PROD_DIR = 'prod';
const PROD_FILES = ['mediacenter.db', 'user.db'];

/** `data/prod`, after checking no production database is still at its old place in `data/`. */
export function prodDir(dataDir: string): string {
  assertProdMoved(dataDir);
  return path.join(dataDir, PROD_DIR);
}

/**
 * Fails closed while a production database is still in `data/` and not yet in `data/prod/`: opening it there would
 * create an empty database beside the real one.
 */
function assertProdMoved(dataDir: string): void {
  for (const f of PROD_FILES) {
    const old = path.join(dataDir, f), moved = path.join(dataDir, PROD_DIR, f);
    if (fs.existsSync(old) && !fs.existsSync(moved)) {
      throw new Error(`found ${old} but not ${moved}: stop the server and jobs, then move it (with its -wal and -shm files) into ${path.join(dataDir, PROD_DIR)}`);
    }
  }
}

/** The engine database file name (renamed from `sportscenter.db` on 2026-12-06: Media Center, not only sports). */
export const ENGINE_DB = 'mediacenter.db';
const LEGACY_ENGINE_DB = 'sportscenter.db';

/**
 * The engine database in `dataDir`. Fails closed when only the old `sportscenter.db` is there, so a run never creates an
 * empty database beside the real one: rename the file (after a backup) and run again.
 */
export function engineDbFile(dataDir: string): string {
  const file = path.join(dataDir, ENGINE_DB);
  const legacy = path.join(dataDir, LEGACY_ENGINE_DB);
  if (!fs.existsSync(file) && fs.existsSync(legacy)) throw new Error(`found ${legacy} but not ${file}: back it up and rename it to ${ENGINE_DB}`);
  return file;
}

export class Store {
  readonly db: DatabaseSync;

  /**
   * A file database is never migrated implicitly: an outdated schema throws SchemaOutdatedError, so
   * scheduled jobs fail closed until `pnpm migrate` (backup, migrate, verify under the engine lock) runs.
   * In-memory databases (tests) are always migrated.
   */
  constructor(file: string, o: { readOnly?: boolean } = {}) {
    if (o.readOnly) {
      // A reader that stays open (Muzic's catalog worker, performance-optimizations.md P1): it can never write, and its
      // 64 MB page cache keeps the catalog's rows in memory between builds (lookups ~3× faster than the default 2 MB).
      this.db = new DatabaseSync(file, { readOnly: true });
      this.db.exec('PRAGMA busy_timeout = 5000; PRAGMA cache_size = -65536;');
    } else {
      if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
      this.db = new DatabaseSync(file);
      this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    }
    if (file === ':memory:') migrate(this.db);
    else if (userVersion(this.db) !== MIGRATIONS.length) {
      const v = userVersion(this.db);
      this.db.close();
      throw new SchemaOutdatedError(`Database schema is v${v}, engine expects v${MIGRATIONS.length}; run \`pnpm migrate\``);
    }
  }

  /**
   * Back up with VACUUM INTO (SQLite-consistent, never a raw copy of a live WAL file), verify the backup,
   * then migrate and verify. The caller must hold the engine lock so no scheduled writer runs concurrently.
   */
  static migrateFile(file: string, backupDir: string, now: string, migrations: readonly string[] = MIGRATIONS): MigrationResult {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const db = new DatabaseSync(file);
    try {
      db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
      const from = userVersion(db);
      if (from === migrations.length) return { from, to: from };
      let backup: string | undefined;
      if ((db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table'").get() as { n: number }).n > 0) {
        fs.mkdirSync(backupDir, { recursive: true });
        backup = path.join(backupDir, `${path.basename(file, '.db')}-v${from}-${now.replace(/[:.]/g, '')}.db`);
        db.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
        const check = new DatabaseSync(backup, { readOnly: true });
        try {
          verifyIntegrity(check);
        } finally {
          check.close();
        }
      }
      return { ...migrate(db, migrations), backup };
    } finally {
      db.close();
    }
  }

  close(): void {
    this.db.close();
  }

  tx<T>(fn: () => T): T {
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

  startRun(r: { id: string; sport: string; cohort: Cohort; kind: RunKind; startedAt: string; window: Window; config: unknown }): void {
    this.db
      .prepare('INSERT INTO runs (id, sport, cohort, kind, started_at, window_start, window_end, config_json) VALUES (?,?,?,?,?,?,?,?)')
      .run(r.id, r.sport, r.cohort, r.kind, r.startedAt, r.window.start, r.window.end, JSON.stringify(r.config));
  }

  finishRun(id: string, finishedAt: string, status: RunStatus, issues: RunIssue[], quota: unknown): void {
    this.db
      .prepare('UPDATE runs SET finished_at = ?, status = ?, issues_json = ?, quota_json = ? WHERE id = ?')
      .run(finishedAt, status, JSON.stringify(issues), JSON.stringify(quota), id);
  }

  /** Upsert an observed event; completion observation bounds are write-once. */
  upsertEvent(e: SportEvent, observedAt: string, prospective: boolean): void {
    const isFinal = e.status === 'COMPLETED';
    const nfl = isNflEvent(e) ? e : undefined; // legacy columns stay populated for NFL readers
    this.db
      .prepare(
        `INSERT INTO events (id, sport, competition, competition_id, provider, provider_event_id, season, season_type, week, home_json, away_json,
           stage, participants_json, meta_json, start_time, status, provider_status, first_seen_at, last_seen_at, last_observed_nonfinal_at, first_observed_final_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET
           competition = excluded.competition, competition_id = excluded.competition_id,
           season = excluded.season, season_type = excluded.season_type, week = excluded.week,
           home_json = excluded.home_json, away_json = excluded.away_json,
           stage = excluded.stage, participants_json = excluded.participants_json, meta_json = excluded.meta_json,
           start_time = excluded.start_time, status = excluded.status, provider_status = excluded.provider_status,
           last_seen_at = excluded.last_seen_at,
           last_observed_nonfinal_at = CASE
             WHEN events.first_observed_final_at IS NULL AND excluded.last_observed_nonfinal_at IS NOT NULL
             THEN excluded.last_observed_nonfinal_at ELSE events.last_observed_nonfinal_at END,
           first_observed_final_at = COALESCE(events.first_observed_final_at, excluded.first_observed_final_at)`,
      )
      .run(
        e.id, e.sport, e.competition, e.competitionId, e.provider, e.providerEventId, e.season,
        nfl?.seasonType ?? null, nfl?.week ?? null, nfl ? JSON.stringify(nfl.home) : null, nfl ? JSON.stringify(nfl.away) : null,
        e.stage, JSON.stringify(e.participants), JSON.stringify(e.meta), e.startTime, e.status, e.providerStatus, observedAt, observedAt,
        isFinal ? null : observedAt,
        // A backfill seeing an already-final game does not bound completion time; only prospective runs record it.
        isFinal && prospective ? observedAt : null,
      );
  }

  /** Load a stored event in its generic form (no legacy NFL fields). */
  event(id: string): SportEvent | undefined {
    const r = this.db.prepare('SELECT * FROM events WHERE id = ?').get(id) as EventRow | undefined;
    return r && rowToEvent(r);
  }

  recordRunEvent(runId: string, eventId: string, eligible: boolean, reason?: string): void {
    this.db.prepare('INSERT OR REPLACE INTO run_events (run_id, event_id, eligible, reason) VALUES (?,?,?,?)').run(runId, eventId, eligible ? 1 : 0, reason ?? null);
  }

  saveRankingSnapshot(s: RankingSnapshot): void {
    this.db
      .prepare(
        `INSERT INTO ranking_snapshots (id, tour, provider_updated_at, fetched_at, complete, ranks_json) VALUES (?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET fetched_at = excluded.fetched_at, complete = excluded.complete, ranks_json = excluded.ranks_json`,
      )
      .run(s.id, s.tour, s.providerUpdatedAt, s.fetchedAt, s.complete ? 1 : 0, JSON.stringify(s.ranks));
  }

  /** Most recent complete snapshot for a tour (by provider update time), if any. */
  latestRankingSnapshot(tour: string): RankingSnapshot | undefined {
    const r = this.db
      .prepare('SELECT * FROM ranking_snapshots WHERE tour = ? AND complete = 1 ORDER BY provider_updated_at DESC, fetched_at DESC LIMIT 1')
      .get(tour) as { id: string; tour: string; provider_updated_at: string; fetched_at: string; complete: number; ranks_json: string } | undefined;
    return r && { id: r.id, tour: r.tour, providerUpdatedAt: r.provider_updated_at, fetchedAt: r.fetched_at, complete: r.complete === 1, ranks: JSON.parse(r.ranks_json) };
  }

  getDiscovery(eventId: string): { status: DiscoveryStatus; first_searched_at: string | null; found_at: string | null } | undefined {
    return this.db.prepare('SELECT status, first_searched_at, found_at FROM discovery WHERE event_id = ?').get(eventId) as never;
  }

  setDiscovery(eventId: string, status: DiscoveryStatus, at: string): void {
    this.db
      .prepare(
        `INSERT INTO discovery (event_id, status, first_searched_at, found_at, updated_at) VALUES (?,?,?,?,?)
         ON CONFLICT(event_id) DO UPDATE SET
           status = excluded.status,
           first_searched_at = COALESCE(discovery.first_searched_at, excluded.first_searched_at),
           found_at = CASE WHEN excluded.status = 'FOUND' THEN COALESCE(discovery.found_at, excluded.found_at) ELSE discovery.found_at END,
           updated_at = excluded.updated_at`,
      )
      .run(eventId, status, status === 'WAITING_FOR_EVENT_END' ? null : at, status === 'FOUND' ? at : null, at);
  }

  recordAttempt(a: { runId: string; eventId: string; sourceId: string; at: string; method: string; scanComplete: boolean; outcome: string; diagnostics: unknown }): void {
    this.db
      .prepare('INSERT INTO discovery_attempts (run_id, event_id, source_id, attempted_at, method, scan_complete, outcome, diagnostics_json) VALUES (?,?,?,?,?,?,?,?)')
      .run(a.runId, a.eventId, a.sourceId, a.at, a.method, a.scanComplete ? 1 : 0, a.outcome, JSON.stringify(a.diagnostics));
  }

  upsertCandidate(c: CandidateRow, at: string): void {
    this.db
      .prepare(
        `INSERT INTO candidates (event_id, video_id, source_id, channel_id, raw_title, published_at, duration_seconds, confidence,
           match_flags_json, metadata_eligible, metadata_reasons_json, first_seen_at, last_seen_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(event_id, video_id) DO UPDATE SET
           raw_title = excluded.raw_title, duration_seconds = excluded.duration_seconds, confidence = excluded.confidence,
           match_flags_json = excluded.match_flags_json, metadata_eligible = excluded.metadata_eligible,
           metadata_reasons_json = excluded.metadata_reasons_json, last_seen_at = excluded.last_seen_at`,
      )
      .run(
        c.eventId, c.videoId, c.sourceId, c.channelId, c.rawTitle, c.publishedAt, c.durationSeconds, c.confidence,
        JSON.stringify(c.flags), c.metadataEligible ? 1 : 0, JSON.stringify(c.metadataReasons), at, at,
      );
  }

  /**
   * Deterministic primary among eligible candidates: preferred source first (`sourceRank`, lower wins), then
   * highest confidence, then the longer video (best content, e.g. an extended cut), then earliest publish, then ID.
   */
  selectPrimary(eventId: string, at: string, sourceRank: (sourceId: string) => number = () => 0): { videoId: string; sourceId: string } | undefined {
    const rows = this.db
      .prepare('SELECT video_id, source_id, confidence, duration_seconds, published_at FROM candidates WHERE event_id = ? AND metadata_eligible = 1')
      .all(eventId) as { video_id: string; source_id: string; confidence: number; duration_seconds: number | null; published_at: string }[];
    const best = rows.sort(
      (a, b) =>
        sourceRank(a.source_id) - sourceRank(b.source_id) || b.confidence - a.confidence || (b.duration_seconds ?? 0) - (a.duration_seconds ?? 0) ||
        a.published_at.localeCompare(b.published_at) || a.video_id.localeCompare(b.video_id),
    )[0];
    if (!best) {
      this.db.prepare('DELETE FROM highlights WHERE event_id = ?').run(eventId);
      return undefined;
    }
    this.db
      .prepare(
        `INSERT INTO highlights (event_id, video_id, source_id, selected_at) VALUES (?,?,?,?)
         ON CONFLICT(event_id) DO UPDATE SET
           selected_at = CASE WHEN highlights.video_id = excluded.video_id THEN highlights.selected_at ELSE excluded.selected_at END,
           video_id = excluded.video_id, source_id = excluded.source_id`,
      )
      .run(eventId, best.video_id, best.source_id, at);
    return { videoId: best.video_id, sourceId: best.source_id };
  }

  /** Latest playback evidence for a video in an environment, or NOT_TESTED. */
  playbackStatus(videoId: string, environment: 'target-tv' | 'browser'): 'NOT_TESTED' | 'VERIFIED' | 'FAILED' {
    const row = this.db
      .prepare('SELECT status FROM playback_observations WHERE video_id = ? AND environment = ? ORDER BY observed_at DESC, id DESC LIMIT 1')
      .get(videoId, environment) as { status: 'VERIFIED' | 'FAILED' } | undefined;
    return row?.status ?? 'NOT_TESTED';
  }

  recordPlayback(o: { videoId: string; at: string; environment: 'target-tv' | 'browser'; region: string; status: 'VERIFIED' | 'FAILED'; failureReason?: string; notes?: string }): void {
    this.db
      .prepare('INSERT INTO playback_observations (video_id, observed_at, environment, region, status, failure_reason, notes) VALUES (?,?,?,?,?,?,?)')
      .run(o.videoId, o.at, o.environment, o.region, o.status, o.failureReason ?? null, o.notes ?? null);
  }

  recordAudit(eventId: string, videoId: string, verdict: 'correct' | 'wrong', at: string, notes?: string): void {
    this.db
      .prepare('INSERT OR REPLACE INTO match_audits (event_id, video_id, verdict, audited_at, notes) VALUES (?,?,?,?,?)')
      .run(eventId, videoId, verdict, at, notes ?? null);
  }

  // ---- v2: revalidation, title screening, publishing ------------------------

  getMeta(key: string): string | undefined {
    return (this.db.prepare('SELECT value FROM engine_meta WHERE key = ?').get(key) as { value: string } | undefined)?.value;
  }

  setMeta(key: string, value: string): void {
    this.db.prepare('INSERT INTO engine_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  /** Stable engine install ID, durably created on first use (before any remote creation relies on it). */
  installId(create: () => string): string {
    this.db.prepare("INSERT OR IGNORE INTO engine_meta (key, value) VALUES ('install_id', ?)").run(create());
    return (this.db.prepare("SELECT value FROM engine_meta WHERE key = 'install_id'").get() as { value: string }).value;
  }

  /** Record a successful metadata lookup. `available: false` only for confirmed removal (absent from a successful videos.list). */
  recordVideoCheck(c: VideoCheck): void {
    this.db
      .prepare(
        `INSERT INTO video_checks (video_id, checked_at, available, channel_id, title, title_fingerprint, screen_reasons_json) VALUES (?,?,?,?,?,?,?)
         ON CONFLICT(video_id) DO UPDATE SET checked_at = excluded.checked_at, available = excluded.available, channel_id = excluded.channel_id,
           title = excluded.title, title_fingerprint = excluded.title_fingerprint, screen_reasons_json = excluded.screen_reasons_json`,
      )
      .run(c.videoId, c.checkedAt, c.available ? 1 : 0, c.channelId ?? null, c.title ?? null, c.titleFingerprint ?? null, JSON.stringify(c.screenReasons));
  }

  videoCheck(videoId: string): VideoCheck | undefined {
    const r = this.db.prepare('SELECT * FROM video_checks WHERE video_id = ?').get(videoId) as
      | { video_id: string; checked_at: string; available: number; channel_id: string | null; title: string | null; title_fingerprint: string | null; screen_reasons_json: string }
      | undefined;
    return (
      r && {
        videoId: r.video_id, checkedAt: r.checked_at, available: r.available === 1, channelId: r.channel_id ?? undefined,
        title: r.title ?? undefined, titleFingerprint: r.title_fingerprint ?? undefined, screenReasons: JSON.parse(r.screen_reasons_json),
      }
    );
  }

  recordTitleScreen(s: { videoId: string; titleFingerprint: string; version: number; status: string; reasons: string[]; at: string }): void {
    this.db
      .prepare(
        `INSERT INTO title_screens (video_id, title_fingerprint, screening_version, status, reasons_json, screened_at) VALUES (?,?,?,?,?,?)
         ON CONFLICT(video_id) DO UPDATE SET title_fingerprint = excluded.title_fingerprint, screening_version = excluded.screening_version,
           status = excluded.status, reasons_json = excluded.reasons_json, screened_at = excluded.screened_at`,
      )
      .run(s.videoId, s.titleFingerprint, s.version, s.status, JSON.stringify(s.reasons), s.at);
  }

  titleScreen(videoId: string): { titleFingerprint: string; version: number; status: 'flagged' | 'unflagged' | 'unreviewed'; reasons: string[] } | undefined {
    const r = this.db.prepare('SELECT title_fingerprint, screening_version, status, reasons_json FROM title_screens WHERE video_id = ?').get(videoId) as
      | { title_fingerprint: string; screening_version: number; status: 'flagged' | 'unflagged' | 'unreviewed'; reasons_json: string }
      | undefined;
    return r && { titleFingerprint: r.title_fingerprint, version: r.screening_version, status: r.status, reasons: JSON.parse(r.reasons_json) };
  }

  publishPlaylist(collectionId: string): PublishPlaylist | undefined {
    const r = this.db.prepare('SELECT * FROM publish_playlists WHERE collection_id = ?').get(collectionId) as
      | { collection_id: string; playlist_id: string | null; channel_id: string; install_id: string; state: PublishPlaylist['state'] }
      | undefined;
    return r && { collectionId: r.collection_id, playlistId: r.playlist_id ?? undefined, channelId: r.channel_id, installId: r.install_id, state: r.state };
  }

  setPublishPlaylist(p: PublishPlaylist, at: string): void {
    this.db
      .prepare(
        `INSERT INTO publish_playlists (collection_id, playlist_id, channel_id, install_id, state, created_at, updated_at) VALUES (?,?,?,?,?,?,?)
         ON CONFLICT(collection_id) DO UPDATE SET playlist_id = excluded.playlist_id, channel_id = excluded.channel_id,
           install_id = excluded.install_id, state = excluded.state, updated_at = excluded.updated_at`,
      )
      .run(p.collectionId, p.playlistId ?? null, p.channelId, p.installId, p.state, at, at);
  }

  deletePublishPlaylist(collectionId: string): void {
    this.db.prepare('DELETE FROM publish_playlists WHERE collection_id = ?').run(collectionId);
  }

  startPublishRun(r: { id: string; startedAt: string; quotaDay: string; mode: 'dry-run' | 'apply'; catalogGeneratedAt?: string }): void {
    this.db
      .prepare('INSERT INTO publish_runs (id, started_at, quota_day, mode, catalog_generated_at) VALUES (?,?,?,?,?)')
      .run(r.id, r.startedAt, r.quotaDay, r.mode, r.catalogGeneratedAt ?? null);
  }

  /** Persisted before each request is sent, so crashed runs still count their attempted calls. */
  recordPublishCalls(runId: string, calls: Record<string, number>, units: number): void {
    this.db.prepare('UPDATE publish_runs SET calls_json = ?, units = ? WHERE id = ?').run(JSON.stringify(calls), units, runId);
  }

  finishPublishRun(runId: string, finishedAt: string, status: 'ok' | 'incomplete' | 'failed' | 'budget_limited', summary: unknown): void {
    this.db.prepare('UPDATE publish_runs SET finished_at = ?, status = ?, summary_json = ? WHERE id = ?').run(finishedAt, status, JSON.stringify(summary), runId);
  }

  /** Units attempted by all publisher runs on a Pacific-time quota day. */
  /** `sinceIso` counts only runs started at or after it (the current quota project's start, quota.ts). */
  publishUnitsOn(quotaDay: string, sinceIso = ''): number {
    return (this.db.prepare('SELECT COALESCE(SUM(units), 0) AS n FROM publish_runs WHERE quota_day = ? AND started_at >= ?').get(quotaDay, sinceIso) as { n: number }).n;
  }

  // ---- v4: quota ledger ---------------------------------------------------------

  /** Set the units attempted so far by one component run (idempotent; call before each request is sent). */
  recordQuotaUsage(u: { component: string; runId: string; quotaDay: string; units: number; at: string }): void {
    this.db
      .prepare(
        `INSERT INTO quota_usage (component, run_id, quota_day, units, recorded_at) VALUES (?,?,?,?,?)
         ON CONFLICT(component, run_id) DO UPDATE SET units = excluded.units, recorded_at = excluded.recorded_at`,
      )
      .run(u.component, u.runId, u.quotaDay, u.units, u.at);
  }

  /** Units recorded in `quota_usage` on a quota day, per component. */
  quotaUsageOn(quotaDay: string, sinceIso = ''): Record<string, number> {
    const rows = this.db.prepare('SELECT component, SUM(units) AS n FROM quota_usage WHERE quota_day = ? AND recorded_at >= ? GROUP BY component').all(quotaDay, sinceIso) as { component: string; n: number }[];
    return Object.fromEntries(rows.map((r) => [r.component, r.n]));
  }

  /** Discovery runs started in [startIso, endIso), with their recorded quota (written when a run finishes). */
  discoveryRunsStartedBetween(startIso: string, endIso: string): { startedAt: string; units: number }[] {
    const rows = this.db
      .prepare("SELECT started_at, json_extract(quota_json, '$.estimatedUnits') AS units FROM runs WHERE started_at >= ? AND started_at < ?")
      .all(startIso, endIso) as { started_at: string; units: number | null }[];
    return rows.map((r) => ({ startedAt: r.started_at, units: r.units ?? 0 }));
  }

  /** YouTube units attempted by music runs on a quota day. */
  musicUnitsOn(quotaDay: string, sinceIso = ''): number {
    return (this.db.prepare('SELECT COALESCE(SUM(youtube_units), 0) AS n FROM music_runs WHERE quota_day = ? AND started_at >= ?').get(quotaDay, sinceIso) as { n: number }).n;
  }
}

export interface VideoCheck {
  videoId: string;
  checkedAt: string;
  available: boolean;
  channelId?: string;
  title?: string;
  titleFingerprint?: string;
  screenReasons: string[];
}

export interface PublishPlaylist {
  collectionId: string;
  playlistId?: string;
  channelId: string;
  installId: string;
  /** creating: insert sent, outcome not yet confirmed. unresolved: lookup found nothing after an uncertain create. conflict: duplicate markers. */
  state: 'creating' | 'active' | 'unresolved' | 'conflict';
}
