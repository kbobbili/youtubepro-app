import type { Store } from '../store.ts';

/**
 * Music tables (schema v4) over the shared database. Kept in the music module so sports code never depends on it.
 */

export type MusicRunStatus = 'ok' | 'budget_limited' | 'quota_exhausted' | 'degraded' | 'needs_user' | 'failed';

export function startMusicRun(store: Store, r: { id: string; step: string; language?: string; year?: number; startedAt: string; quotaDay: string }): void {
  store.db
    .prepare('INSERT INTO music_runs (id, step, language, year, started_at, quota_day) VALUES (?,?,?,?,?,?)')
    .run(r.id, r.step, r.language ?? null, r.year ?? null, r.startedAt, r.quotaDay);
}

/** Persisted before each request is sent, so a crashed run still counts its attempted calls in the quota ledger. */
export function recordMusicCalls(store: Store, runId: string, calls: Record<string, number>, units: number): void {
  store.db.prepare('UPDATE music_runs SET calls_json = ?, youtube_units = ? WHERE id = ?').run(JSON.stringify(calls), units, runId);
}

export function finishMusicRun(store: Store, runId: string, finishedAt: string, status: MusicRunStatus, summary: unknown): void {
  store.db.prepare('UPDATE music_runs SET finished_at = ?, status = ?, summary_json = ? WHERE id = ?').run(finishedAt, status, JSON.stringify(summary), runId);
}

export interface MusicRunRow {
  id: string;
  step: string;
  language: string | null;
  year: number | null;
  startedAt: string;
  finishedAt: string | null;
  status: string | null;
  youtubeUnits: number;
  claudeCostUsd: number;
}

export function recentMusicRuns(store: Store, limit = 10): MusicRunRow[] {
  const rows = store.db
    .prepare('SELECT id, step, language, year, started_at, finished_at, status, youtube_units, claude_cost_usd FROM music_runs ORDER BY started_at DESC LIMIT ?')
    .all(limit) as { id: string; step: string; language: string | null; year: number | null; started_at: string; finished_at: string | null; status: string | null; youtube_units: number; claude_cost_usd: number }[];
  return rows.map((r) => ({
    id: r.id, step: r.step, language: r.language, year: r.year, startedAt: r.started_at, finishedAt: r.finished_at, status: r.status,
    youtubeUnits: r.youtube_units, claudeCostUsd: r.claude_cost_usd,
  }));
}

/** Claude spend recorded by music runs started on or after `sinceIso`. */
export function claudeSpendSince(store: Store, sinceIso: string): number {
  return (store.db.prepare('SELECT COALESCE(SUM(claude_cost_usd), 0) AS n FROM music_runs WHERE started_at >= ?').get(sinceIso) as { n: number }).n;
}

// ---- Mirror ---------------------------------------------------------------------

export interface MusicVideoUpsert {
  videoId: string;
  channelId: string;
  title: string;
  publishedAt: string;
  durationSeconds: number | null;
  views: number | null;
  playableUs: boolean;
  /** search: a channel-restricted search hit, re-verified by videos.list (ADR-024). */
  foundVia: 'uploads' | 'playlist' | 'search';
}

/** Insert or refresh a mirrored video. `first_seen_at` and `found_via` keep their first values. */
export function upsertMusicVideo(store: Store, v: MusicVideoUpsert, at: string): void {
  store.db
    .prepare(
      `INSERT INTO music_videos (video_id, channel_id, title, published_at, duration_seconds, view_count, views_checked_at, playable_us, available, found_via, first_seen_at, refreshed_at)
       VALUES (?,?,?,?,?,?,?,?,1,?,?,?)
       ON CONFLICT(video_id) DO UPDATE SET channel_id = excluded.channel_id, title = excluded.title, published_at = excluded.published_at,
         duration_seconds = excluded.duration_seconds, view_count = excluded.view_count, views_checked_at = excluded.views_checked_at,
         playable_us = excluded.playable_us, available = 1, refreshed_at = excluded.refreshed_at`,
    )
    .run(v.videoId, v.channelId, v.title, v.publishedAt, v.durationSeconds, v.views, v.views === null ? null : at, v.playableUs ? 1 : 0, v.foundVia, at, at);
}

/** Confirmed removal: videos.list succeeded and omitted the video. */
export function markMusicVideoUnavailable(store: Store, videoId: string, at: string): void {
  store.db.prepare('UPDATE music_videos SET available = 0, refreshed_at = ? WHERE video_id = ?').run(at, videoId);
}

export function knownMusicVideoIds(store: Store, ids: string[]): Set<string> {
  const out = new Set<string>();
  const stmt = store.db.prepare('SELECT 1 FROM music_videos WHERE video_id = ?');
  for (const id of ids) if (stmt.get(id)) out.add(id);
  return out;
}

/** Mirrored videos of the given channels whose stored data is older than `beforeIso`, oldest first. */
export function staleMusicVideoIds(store: Store, channelIds: string[], beforeIso: string, limit: number): string[] {
  if (!channelIds.length) return [];
  const rows = store.db
    .prepare(`SELECT video_id FROM music_videos WHERE channel_id IN (${channelIds.map(() => '?').join(',')}) AND available = 1 AND refreshed_at < ? ORDER BY refreshed_at LIMIT ?`)
    .all(...channelIds, beforeIso, limit) as { video_id: string }[];
  return rows.map((r) => r.video_id);
}

export interface ChannelVideoStats {
  channelId: string;
  videos: number;
  available: number;
  viaPlaylists: number;
  viaSearch: number;
  oldest: string | null;
  newest: string | null;
  oldestRefresh: string | null;
}

export function channelVideoStats(store: Store, channelId: string): ChannelVideoStats {
  const r = store.db
    .prepare(
      `SELECT COUNT(*) AS videos, COALESCE(SUM(available), 0) AS available, COALESCE(SUM(found_via = 'playlist'), 0) AS via_playlists, COALESCE(SUM(found_via = 'search'), 0) AS via_search,
         MIN(published_at) AS oldest, MAX(published_at) AS newest, MIN(refreshed_at) AS oldest_refresh FROM music_videos WHERE channel_id = ?`,
    )
    .get(channelId) as { videos: number; available: number; via_playlists: number; via_search: number; oldest: string | null; newest: string | null; oldest_refresh: string | null };
  return { channelId, videos: r.videos, available: r.available, viaPlaylists: r.via_playlists, viaSearch: r.via_search, oldest: r.oldest, newest: r.newest, oldestRefresh: r.oldest_refresh };
}

export interface MirrorProgress {
  channelId: string;
  /** '' = the channel's uploads listing; otherwise a channel playlist ID. */
  listId: string;
  phase: 'listing' | 'done';
  pageToken: string | null;
  pages: number;
  items: number;
  /** Newest upload seen by the last complete listing (incremental runs stop once a whole page is at or before it). */
  newestPublishedAt: string | null;
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
}

type ProgressRow = {
  channel_id: string; list_id: string; phase: 'listing' | 'done'; page_token: string | null; pages: number; items: number;
  newest_published_at: string | null; started_at: string; updated_at: string; completed_at: string | null;
};
const toProgress = (r: ProgressRow): MirrorProgress => ({
  channelId: r.channel_id, listId: r.list_id, phase: r.phase, pageToken: r.page_token, pages: r.pages, items: r.items,
  newestPublishedAt: r.newest_published_at, startedAt: r.started_at, updatedAt: r.updated_at, completedAt: r.completed_at,
});

export function mirrorProgress(store: Store, channelId: string, listId: string): MirrorProgress | undefined {
  const r = store.db.prepare('SELECT * FROM music_mirror_progress WHERE channel_id = ? AND list_id = ?').get(channelId, listId) as ProgressRow | undefined;
  return r && toProgress(r);
}

export function channelProgress(store: Store, channelId: string): MirrorProgress[] {
  return (store.db.prepare('SELECT * FROM music_mirror_progress WHERE channel_id = ? ORDER BY list_id').all(channelId) as ProgressRow[]).map(toProgress);
}

export function saveMirrorProgress(store: Store, p: MirrorProgress): void {
  store.db
    .prepare(
      `INSERT INTO music_mirror_progress (channel_id, list_id, phase, page_token, pages, items, newest_published_at, started_at, updated_at, completed_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(channel_id, list_id) DO UPDATE SET phase = excluded.phase, page_token = excluded.page_token, pages = excluded.pages,
         items = excluded.items, newest_published_at = excluded.newest_published_at, started_at = excluded.started_at,
         updated_at = excluded.updated_at, completed_at = excluded.completed_at`,
    )
    .run(p.channelId, p.listId, p.phase, p.pageToken, p.pages, p.items, p.newestPublishedAt, p.startedAt, p.updatedAt, p.completedAt);
}

// ---- Films and track lists ----------------------------------------------------------

export interface FilmRow {
  language: string;
  tmdbId: number;
  title: string;
  originalTitle: string | null;
  releaseDate: string;
  year: number;
  composers: string[];
  popularity: number | null;
  /** TMDB alternative titles in Latin script (e.g. "Tillu Square" for "(Tillu)²"): extra names for candidate matching. */
  altTitles?: string[];
  fetchedAt: string;
}

type FilmDbRow = { language: string; tmdb_id: number; title: string; original_title: string | null; release_date: string; year: number; composers_json: string; popularity: number | null; alt_titles_json: string; fetched_at: string };
const toFilm = (r: FilmDbRow): FilmRow => ({
  language: r.language, tmdbId: r.tmdb_id, title: r.title, originalTitle: r.original_title, releaseDate: r.release_date, year: r.year,
  composers: JSON.parse(r.composers_json), popularity: r.popularity, altTitles: JSON.parse(r.alt_titles_json), fetchedAt: r.fetched_at,
});

/**
 * Replace one language-year's film list with a complete TMDB listing. Films no longer listed for that year are removed
 * (a corrected release date moves a film to its new year through the same primary key).
 */
export function replaceFilms(store: Store, language: string, year: number, films: Omit<FilmRow, 'language' | 'fetchedAt'>[], at: string): void {
  store.tx(() => {
    const upsert = store.db.prepare(
      `INSERT INTO music_films (language, tmdb_id, title, original_title, release_date, year, composers_json, popularity, alt_titles_json, fetched_at) VALUES (?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(language, tmdb_id) DO UPDATE SET title = excluded.title, original_title = excluded.original_title, release_date = excluded.release_date,
         year = excluded.year, composers_json = excluded.composers_json, popularity = excluded.popularity, alt_titles_json = excluded.alt_titles_json, fetched_at = excluded.fetched_at`,
    );
    for (const f of films) upsert.run(language, f.tmdbId, f.title, f.originalTitle, f.releaseDate, f.year, JSON.stringify(f.composers), f.popularity, JSON.stringify(f.altTitles ?? []), at);
    const keep = new Set(films.map((f) => f.tmdbId));
    const stale = (store.db.prepare('SELECT tmdb_id FROM music_films WHERE language = ? AND year = ?').all(language, year) as { tmdb_id: number }[]).filter((r) => !keep.has(r.tmdb_id));
    const del = store.db.prepare('DELETE FROM music_films WHERE language = ? AND tmdb_id = ?');
    for (const r of stale) del.run(language, r.tmdb_id);
  });
}

export function filmsFor(store: Store, language: string, year: number): FilmRow[] {
  return (store.db.prepare('SELECT * FROM music_films WHERE language = ? AND year = ? ORDER BY popularity DESC, tmdb_id').all(language, year) as FilmDbRow[]).map(toFilm);
}

export type TracklistVerification = 'composer_match' | 'exact_year' | 'not_found' | 'rejected';

export interface TracklistRow {
  language: string;
  tmdbId: number;
  source: 'jiosaavn' | 'wikipedia' | 'none';
  sourceRef: string | null;
  tracks: { title: string; singers: string; durationSeconds: number; saavnId?: string; artists?: { id: string; name: string; role: string }[] }[];
  verification: TracklistVerification;
  detail: Record<string, unknown>;
  fetchedAt: string;
}

export function tracklistFor(store: Store, language: string, tmdbId: number): TracklistRow | undefined {
  const r = store.db.prepare('SELECT * FROM music_tracklists WHERE language = ? AND tmdb_id = ?').get(language, tmdbId) as
    | { language: string; tmdb_id: number; source: TracklistRow['source']; source_ref: string | null; tracks_json: string; verification: TracklistVerification; detail_json: string; fetched_at: string }
    | undefined;
  return (
    r && {
      language: r.language, tmdbId: r.tmdb_id, source: r.source, sourceRef: r.source_ref, tracks: JSON.parse(r.tracks_json), verification: r.verification,
      detail: JSON.parse(r.detail_json), fetchedAt: r.fetched_at,
    }
  );
}

export function saveTracklist(store: Store, t: TracklistRow): void {
  store.db
    .prepare(
      `INSERT INTO music_tracklists (language, tmdb_id, source, source_ref, tracks_json, verification, detail_json, fetched_at) VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(language, tmdb_id) DO UPDATE SET source = excluded.source, source_ref = excluded.source_ref, tracks_json = excluded.tracks_json,
         verification = excluded.verification, detail_json = excluded.detail_json, fetched_at = excluded.fetched_at`,
    )
    .run(t.language, t.tmdbId, t.source, t.sourceRef, JSON.stringify(t.tracks), t.verification, JSON.stringify(t.detail), t.fetchedAt);
}

export interface FilmYearStats {
  language: string;
  year: number;
  films: number;
  withComposer: number;
  verifiedTracklists: number;
  fetchedAt: string;
}

/** Per language-year: films stored, films with a TMDB composer credit, and verified track lists. */
export function filmYearStats(store: Store): FilmYearStats[] {
  const rows = store.db
    .prepare(
      `SELECT f.language, f.year, COUNT(*) AS films, SUM(f.composers_json != '[]') AS with_composer,
         SUM(t.verification IN ('composer_match','exact_year')) AS verified, MAX(f.fetched_at) AS fetched_at
       FROM music_films f LEFT JOIN music_tracklists t ON t.language = f.language AND t.tmdb_id = f.tmdb_id
       GROUP BY f.language, f.year ORDER BY f.language, f.year DESC`,
    )
    .all() as { language: string; year: number; films: number; with_composer: number; verified: number | null; fetched_at: string }[];
  return rows.map((r) => ({ language: r.language, year: r.year, films: r.films, withComposer: r.with_composer, verifiedTracklists: r.verified ?? 0, fetchedAt: r.fetched_at }));
}

// ---- Claude usage, tags and aliases ---------------------------------------------------

/** Add Claude tokens and estimated cost to a run (called after every request, so a crash still records spend). */
export function addClaudeUsage(store: Store, runId: string, u: { inputTokens: number; outputTokens: number; costUsd: number }): void {
  store.db
    .prepare('UPDATE music_runs SET claude_input_tokens = claude_input_tokens + ?, claude_output_tokens = claude_output_tokens + ?, claude_cost_usd = claude_cost_usd + ? WHERE id = ?')
    .run(u.inputTokens, u.outputTokens, u.costUsd, runId);
}

export interface MirroredVideo {
  videoId: string;
  channelId: string;
  title: string;
  publishedAt: string;
  durationSeconds: number | null;
  views: number | null;
  playableUs: boolean;
}

/** Available mirrored videos of the given channels uploaded at or after `sinceIso`. */
export function mirroredVideosSince(store: Store, channelIds: string[], sinceIso: string): MirroredVideo[] {
  if (!channelIds.length) return [];
  const rows = store.db
    .prepare(
      `SELECT video_id, channel_id, title, published_at, duration_seconds, view_count, playable_us FROM music_videos
       WHERE channel_id IN (${channelIds.map(() => '?').join(',')}) AND available = 1 AND published_at >= ? ORDER BY published_at, video_id`,
    )
    .all(...channelIds, sinceIso) as { video_id: string; channel_id: string; title: string; published_at: string; duration_seconds: number | null; view_count: number | null; playable_us: number }[];
  return rows.map((r) => ({
    videoId: r.video_id, channelId: r.channel_id, title: r.title, publishedAt: r.published_at, durationSeconds: r.duration_seconds, views: r.view_count,
    playableUs: r.playable_us === 1,
  }));
}

export interface MusicTag {
  videoId: string;
  language: string;
  /** The film the video belongs to; null when it is from none of the films it was checked against. */
  tmdbId: number | null;
  song: string | null;
  kind: 'full_video' | 'lyrical' | 'audio' | 'other' | null;
  /** Tagged mood (four moods); the published playlist comes from config `moods`. */
  mood: string | null;
  /** null = a usable song. Otherwise why it is not (see tag.ts `excludedReason`). */
  excludedReason: string | null;
  promptVersion: number;
  model: string;
  taggedAt: string;
}

type TagRow = { video_id: string; language: string; tmdb_id: number | null; song: string | null; kind: MusicTag['kind']; mood: string | null; excluded_reason: string | null; prompt_version: number; model: string; tagged_at: string };
const toTag = (r: TagRow): MusicTag => ({
  videoId: r.video_id, language: r.language, tmdbId: r.tmdb_id, song: r.song, kind: r.kind, mood: r.mood, excludedReason: r.excluded_reason,
  promptVersion: r.prompt_version, model: r.model, taggedAt: r.tagged_at,
});

/** Save one chunk's tags atomically. */
export function saveTags(store: Store, tags: MusicTag[]): void {
  store.tx(() => {
    const stmt = store.db.prepare(
      `INSERT INTO music_tags (video_id, language, tmdb_id, song, kind, mood, excluded_reason, prompt_version, model, tagged_at) VALUES (?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(video_id) DO UPDATE SET language = excluded.language, tmdb_id = excluded.tmdb_id, song = excluded.song, kind = excluded.kind, mood = excluded.mood,
         excluded_reason = excluded.excluded_reason, prompt_version = excluded.prompt_version, model = excluded.model, tagged_at = excluded.tagged_at`,
    );
    for (const t of tags) stmt.run(t.videoId, t.language, t.tmdbId, t.song, t.kind, t.mood, t.excludedReason, t.promptVersion, t.model, t.taggedAt);
  });
}

/** Exclude the given video tags (e.g. the mood pass found the song is not from its film). */
export function excludeTags(store: Store, videoIds: string[], reason: string): void {
  store.tx(() => {
    const stmt = store.db.prepare('UPDATE music_tags SET mood = NULL, excluded_reason = ? WHERE video_id = ?');
    for (const id of videoIds) stmt.run(reason, id);
  });
}

/** Set the (per-song) mood on the given video tags. */
export function setTagMoods(store: Store, videoIds: string[], mood: string): void {
  store.tx(() => {
    const stmt = store.db.prepare('UPDATE music_tags SET mood = ? WHERE video_id = ?');
    for (const id of videoIds) stmt.run(mood, id);
  });
}

export function tagsFor(store: Store, videoIds: string[]): Map<string, MusicTag> {
  const out = new Map<string, MusicTag>();
  const stmt = store.db.prepare('SELECT * FROM music_tags WHERE video_id = ?');
  for (const id of videoIds) {
    const r = stmt.get(id) as TagRow | undefined;
    if (r) out.set(id, toTag(r));
  }
  return out;
}

/** Tags assigned to the given films. */
export function tagsForFilms(store: Store, language: string, tmdbIds: number[]): MusicTag[] {
  if (!tmdbIds.length) return [];
  return (store.db.prepare(`SELECT * FROM music_tags WHERE language = ? AND tmdb_id IN (${tmdbIds.map(() => '?').join(',')}) ORDER BY video_id`).all(language, ...tmdbIds) as TagRow[]).map(toTag);
}

export interface AliasRow { alias: string; canonical: string; promptVersion: number }

export function aliasesFor(store: Store, language: string, tmdbId: number): Map<string, AliasRow> {
  const rows = store.db.prepare('SELECT alias, canonical, prompt_version FROM music_aliases WHERE language = ? AND tmdb_id = ?').all(language, tmdbId) as { alias: string; canonical: string; prompt_version: number }[];
  return new Map(rows.map((r) => [r.alias, { alias: r.alias, canonical: r.canonical, promptVersion: r.prompt_version }]));
}

/** Replace one film's merge result: every song name seen for the film maps to its canonical name (itself when unique). */
export function replaceAliases(store: Store, language: string, tmdbId: number, map: Map<string, string>, promptVersion: number, at: string): void {
  store.tx(() => {
    store.db.prepare('DELETE FROM music_aliases WHERE language = ? AND tmdb_id = ?').run(language, tmdbId);
    const stmt = store.db.prepare('INSERT INTO music_aliases (language, tmdb_id, alias, canonical, prompt_version, created_at) VALUES (?,?,?,?,?,?)');
    for (const [alias, canonical] of map) stmt.run(language, tmdbId, alias, canonical, promptVersion, at);
  });
}

export interface TagYearStats { language: string; year: number; tagged: number; songs: number; filmsWithSongs: number }

/** Per language-year (film release year): videos tagged to a film, usable songs, films with at least one song. */
export function tagYearStats(store: Store): TagYearStats[] {
  const rows = store.db
    .prepare(
      `SELECT f.language, f.year, COUNT(*) AS tagged, SUM(t.excluded_reason IS NULL) AS songs, COUNT(DISTINCT CASE WHEN t.excluded_reason IS NULL THEN f.tmdb_id END) AS films
       FROM music_tags t JOIN music_films f ON f.language = t.language AND f.tmdb_id = t.tmdb_id
       GROUP BY f.language, f.year ORDER BY f.language, f.year DESC`,
    )
    .all() as { language: string; year: number; tagged: number; songs: number | null; films: number }[];
  return rows.map((r) => ({ language: r.language, year: r.year, tagged: r.tagged, songs: r.songs ?? 0, filmsWithSongs: r.films }));
}

// ---- Ranking snapshots ------------------------------------------------------------------

export interface VideoState {
  videoId: string;
  channelId: string;
  title: string;
  publishedAt: string;
  durationSeconds: number | null;
  views: number | null;
  playableUs: boolean;
  available: boolean;
}

/** Current mirrored state of the given videos (missing ids are absent from the map). */
export function videoStates(store: Store, ids: string[]): Map<string, VideoState> {
  const out = new Map<string, VideoState>();
  const stmt = store.db.prepare('SELECT video_id, channel_id, title, published_at, duration_seconds, view_count, playable_us, available FROM music_videos WHERE video_id = ?');
  for (const id of ids) {
    const r = stmt.get(id) as { video_id: string; channel_id: string; title: string; published_at: string; duration_seconds: number | null; view_count: number | null; playable_us: number; available: number } | undefined;
    if (r) {
      out.set(id, {
        videoId: r.video_id, channelId: r.channel_id, title: r.title, publishedAt: r.published_at, durationSeconds: r.duration_seconds, views: r.view_count,
        playableUs: r.playable_us === 1, available: r.available === 1,
      });
    }
  }
  return out;
}

export interface RankingSnapshot<S = unknown> {
  language: string;
  year: number;
  version: number;
  complete: boolean;
  songs: S[];
  issues: string[];
  createdAt: string;
}

type RankingRow = { language: string; year: number; version: number; complete: number; songs_json: string; issues_json: string; created_at: string };
const toRanking = <S>(r: RankingRow): RankingSnapshot<S> => ({
  language: r.language, year: r.year, version: r.version, complete: r.complete === 1, songs: JSON.parse(r.songs_json), issues: JSON.parse(r.issues_json), createdAt: r.created_at,
});

/** Append a snapshot as the year's next version. Earlier snapshots are kept (last-known-good). */
export function saveRanking<S>(store: Store, s: Omit<RankingSnapshot<S>, 'version'>): number {
  return store.tx(() => {
    const v = (store.db.prepare('SELECT COALESCE(MAX(version), 0) + 1 AS v FROM music_rankings WHERE language = ? AND year = ?').get(s.language, s.year) as { v: number }).v;
    store.db
      .prepare('INSERT INTO music_rankings (language, year, version, complete, songs_json, issues_json, created_at) VALUES (?,?,?,?,?,?,?)')
      .run(s.language, s.year, v, s.complete ? 1 : 0, JSON.stringify(s.songs), JSON.stringify(s.issues), s.createdAt);
    return v;
  });
}

/** The latest complete snapshot of each year of a language (year-level last-known-good). */
export function latestCompleteRankings<S>(store: Store, language: string): RankingSnapshot<S>[] {
  const rows = store.db
    .prepare(
      `SELECT r.* FROM music_rankings r
       JOIN (SELECT year, MAX(version) AS v FROM music_rankings WHERE language = ? AND complete = 1 GROUP BY year) m ON m.year = r.year AND m.v = r.version
       WHERE r.language = ? ORDER BY r.year DESC`,
    )
    .all(language, language) as RankingRow[];
  return rows.map((r) => toRanking<S>(r));
}

export interface RankingStatus { language: string; year: number; latestVersion: number; latestComplete: boolean; latestAt: string; completeVersion: number | null; songs: number }

export function rankingStatus(store: Store): RankingStatus[] {
  const rows = store.db
    .prepare(
      `SELECT r.language, r.year, r.version, r.complete, r.created_at, json_array_length(r.songs_json) AS songs,
         (SELECT MAX(version) FROM music_rankings c WHERE c.language = r.language AND c.year = r.year AND c.complete = 1) AS complete_version
       FROM music_rankings r
       JOIN (SELECT language, year, MAX(version) AS v FROM music_rankings GROUP BY language, year) m ON m.language = r.language AND m.year = r.year AND m.v = r.version
       ORDER BY r.language, r.year DESC`,
    )
    .all() as { language: string; year: number; version: number; complete: number; created_at: string; songs: number; complete_version: number | null }[];
  return rows.map((r) => ({ language: r.language, year: r.year, latestVersion: r.version, latestComplete: r.complete === 1, latestAt: r.created_at, completeVersion: r.complete_version, songs: r.songs }));
}

/** The latest snapshot of one language-year, complete or not. */
export function latestRanking<S>(store: Store, language: string, year: number): RankingSnapshot<S> | undefined {
  const r = store.db.prepare('SELECT * FROM music_rankings WHERE language = ? AND year = ? ORDER BY version DESC LIMIT 1').get(language, year) as RankingRow | undefined;
  return r ? toRanking<S>(r) : undefined;
}

/**
 * What the dashboard shows per year, newest first: the latest complete snapshot, else the latest one (incomplete), else
 * nothing. `latest` is the newest snapshot of any state (for the year's status). The JioSaavn tags step matches against
 * the same songs (jiosaavn-tags.md §5.2), so a tag never points at a song the listener cannot open.
 */
export function shownRankings<S>(store: Store, language: string, firstYear: number, lastYear: number, completeList?: RankingSnapshot<S>[]): { year: number; latest?: RankingSnapshot<S>; shown?: RankingSnapshot<S> }[] {
  const complete = new Map((completeList ?? latestCompleteRankings<S>(store, language)).map((r) => [r.year, r]));
  // The latest snapshot of each year by version alone; one that is also the latest complete is not read twice (P1a).
  const versions = new Map((store.db.prepare('SELECT year, MAX(version) AS v FROM music_rankings WHERE language = ? GROUP BY year').all(language) as { year: number; v: number }[]).map((r) => [r.year, r.v]));
  const out: { year: number; latest?: RankingSnapshot<S>; shown?: RankingSnapshot<S> }[] = [];
  for (let year = lastYear; year >= firstYear; year--) {
    const c = complete.get(year), v = versions.get(year);
    const latest = v === undefined ? undefined : c && c.version === v ? c : latestRanking<S>(store, language, year);
    out.push({ year, latest, shown: complete.get(year) ?? latest });
  }
  return out;
}

/** How many of the given videos were first mirrored after `iso` (new material since a snapshot). */
export function countFirstSeenAfter(store: Store, ids: string[], iso: string): number {
  const stmt = store.db.prepare('SELECT 1 FROM music_videos WHERE video_id = ? AND first_seen_at > ?');
  return ids.filter((id) => stmt.get(id, iso)).length;
}

/** What a channel's uploads listing has stored: count and oldest upload (playlist finds excluded). */
export function uploadsCoverage(store: Store, channelId: string): { stored: number; oldest: string | null } {
  const r = store.db.prepare("SELECT COUNT(*) AS n, MIN(published_at) AS oldest FROM music_videos WHERE channel_id = ? AND found_via = 'uploads'").get(channelId) as { n: number; oldest: string | null };
  return { stored: r.n, oldest: r.oldest };
}

/**
 * Backfill marks a year's playlist recovery done per channel with a progress row under this pseudo list id (real list
 * ids are '' for uploads and YouTube playlist ids), so a resumed backfill does not re-list the playlist index.
 */
export const recoveryListId = (year: number): string => `films:${year}`;
export const isRecoveryMarker = (listId: string): boolean => listId.startsWith('films:') || listId.startsWith('search:');
