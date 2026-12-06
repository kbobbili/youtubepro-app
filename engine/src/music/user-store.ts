import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * The music dashboard's own store, `data/user.db` (docs/11-music/dashboard-home.md §6.3): favorites and the stored
 * Daily Mix. It is the one place the listener's data lives, the only data here that cannot be rebuilt, so it is kept
 * apart from the engine database (which the dashboard only reads) and backed up on its own. Its migrations are its own
 * (`meta.schema_version`), separate from the engine's `user_version`.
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

/** A song the dashboard plays now, as the reconcile step sees it. */
export interface PlayableSong {
  tmdbId: number;
  songKey: string;
  videoId: string;
}

/** USER_MIGRATIONS[i] upgrades schema_version i → i+1. Append only; never edit a shipped entry. */
export const USER_MIGRATIONS: readonly string[] = [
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
];

const BACKUPS_KEPT = 14;
const MIX_DAYS_KEPT = 7;

/** The server's local calendar date (YYYY-MM-DD): the Daily Mix day and the backup day. */
export function localDay(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export class UserStore {
  readonly db: DatabaseSync;
  private lastBackupDay: string | null = null;

  /**
   * Opens (creating if needed) and migrates the store. `backupDir` null: no backups (tests). `today` gives the server's
   * local date; injected so tests can cross midnight.
   */
  constructor(readonly file: string, private readonly o: { backupDir: string | null; today?: () => string; log?: (line: string) => void } = { backupDir: null }) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
    this.migrate();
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
    for (let v = from; v < USER_MIGRATIONS.length; v++) {
      this.tx(() => {
        this.db.exec(USER_MIGRATIONS[v]!);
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

  /** Before the first write of a day: back up the store as it stood. A failed backup is logged, never blocks a write. */
  private beforeWrite(): void {
    if (this.lastBackupDay === this.today()) return;
    try {
      this.backup();
    } catch (err) {
      this.o.log?.(`dashboard: user.db backup failed (${(err as Error).message})`);
    }
  }

  // ---- Favorites -----------------------------------------------------------------------------------------------

  favorites(language?: string): Favorite[] {
    const rows = (language
      ? this.db.prepare('SELECT * FROM favorites WHERE language = ? ORDER BY added_at DESC, song_key').all(language)
      : this.db.prepare('SELECT * FROM favorites ORDER BY added_at DESC, song_key').all()) as { language: string; tmdb_id: number; song_key: string; video_id: string; added_at: string }[];
    return rows.map((r) => ({ language: r.language, tmdbId: r.tmdb_id, songKey: r.song_key, videoId: r.video_id, addedAt: r.added_at }));
  }

  /** Heart a song. Hearting it again keeps the first `added_at`. Returns the stored favorite. */
  addFavorite(f: Omit<Favorite, 'addedAt'>, now: string): Favorite {
    this.beforeWrite();
    this.db.prepare('INSERT INTO favorites (language, tmdb_id, song_key, video_id, added_at) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING')
      .run(f.language, f.tmdbId, f.songKey, f.videoId, now);
    const r = this.db.prepare('SELECT added_at FROM favorites WHERE language = ? AND tmdb_id = ? AND song_key = ?').get(f.language, f.tmdbId, f.songKey) as { added_at: string };
    return { ...f, addedAt: r.added_at };
  }

  /** Unheart a song. True when something was removed. */
  removeFavorite(f: Pick<Favorite, 'language' | 'tmdbId' | 'songKey'>): boolean {
    this.beforeWrite();
    return Number(this.db.prepare('DELETE FROM favorites WHERE language = ? AND tmdb_id = ? AND song_key = ?').run(f.language, f.tmdbId, f.songKey).changes) > 0;
  }

  /**
   * Keep favorites matched to the songs the dashboard plays now (§6.3): a favorite whose key still matches takes the
   * song's current video (the fallback for later); one whose key no longer matches but whose video does moves to that
   * song's key; two that end up as the same song become one with the earlier `added_at`. A favorite matching neither
   * stays stored (hidden until its song returns). Writes only when something changed. Returns the moves made.
   */
  reconcile(language: string, songs: PlayableSong[]): number {
    const byKey = new Map(songs.map((s) => [`${s.tmdbId}\u0000${s.songKey}`, s]));
    const byVideo = new Map(songs.map((s) => [s.videoId, s]));
    const favs = this.favorites(language);
    const plan: { f: Favorite; to: PlayableSong }[] = [];
    for (const f of favs) {
      const same = byKey.get(`${f.tmdbId}\u0000${f.songKey}`);
      if (same) { if (same.videoId !== f.videoId) plan.push({ f, to: same }); continue; }
      const moved = byVideo.get(f.videoId);
      if (moved) plan.push({ f, to: moved });
    }
    if (!plan.length) return 0;
    this.beforeWrite();
    this.tx(() => {
      for (const { f, to } of plan) {
        const target = this.db.prepare('SELECT added_at FROM favorites WHERE language = ? AND tmdb_id = ? AND song_key = ?').get(language, to.tmdbId, to.songKey) as { added_at: string } | undefined;
        const isSelf = f.tmdbId === to.tmdbId && f.songKey === to.songKey;
        if (target && !isSelf) {
          this.db.prepare('UPDATE favorites SET added_at = MIN(added_at, ?), video_id = ? WHERE language = ? AND tmdb_id = ? AND song_key = ?').run(f.addedAt, to.videoId, language, to.tmdbId, to.songKey);
          this.db.prepare('DELETE FROM favorites WHERE language = ? AND tmdb_id = ? AND song_key = ?').run(language, f.tmdbId, f.songKey);
        } else {
          this.db.prepare('UPDATE favorites SET tmdb_id = ?, song_key = ?, video_id = ? WHERE language = ? AND tmdb_id = ? AND song_key = ?')
            .run(to.tmdbId, to.songKey, to.videoId, language, f.tmdbId, f.songKey);
        }
      }
    });
    return plan.length;
  }

  // ---- Daily Mix -----------------------------------------------------------------------------------------------

  dailyMix(language: string, date: string): MixEntry[] | null {
    const rows = this.db.prepare('SELECT position, tmdb_id, song_key, video_id, source FROM daily_mixes WHERE language = ? AND date = ? ORDER BY position')
      .all(language, date) as { position: number; tmdb_id: number; song_key: string; video_id: string; source: MixSource }[];
    return rows.length ? rows.map((r) => ({ position: r.position, tmdbId: r.tmdb_id, songKey: r.song_key, videoId: r.video_id, source: r.source })) : null;
  }

  /**
   * Store a day's mix in one transaction. If a mix for that day is already stored (another device asked first), the
   * primary key refuses this one and the stored mix is returned instead, so every device gets the same mix. Mixes older
   * than 7 days are dropped. An empty mix is not stored (nothing to freeze; the next request tries again).
   */
  saveDailyMix(language: string, date: string, entries: MixEntry[]): { entries: MixEntry[]; stored: boolean } {
    if (!entries.length) return { entries, stored: false };
    const existing = this.dailyMix(language, date);
    if (existing) return { entries: existing, stored: false };
    this.beforeWrite();
    try {
      this.tx(() => {
        const ins = this.db.prepare('INSERT INTO daily_mixes (language, date, position, tmdb_id, song_key, video_id, source) VALUES (?,?,?,?,?,?,?)');
        for (const e of entries) ins.run(language, date, e.position, e.tmdbId, e.songKey, e.videoId, e.source);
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
