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
  foundVia: 'uploads' | 'playlist';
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
  oldest: string | null;
  newest: string | null;
  oldestRefresh: string | null;
}

export function channelVideoStats(store: Store, channelId: string): ChannelVideoStats {
  const r = store.db
    .prepare(
      `SELECT COUNT(*) AS videos, COALESCE(SUM(available), 0) AS available, COALESCE(SUM(found_via = 'playlist'), 0) AS via_playlists,
         MIN(published_at) AS oldest, MAX(published_at) AS newest, MIN(refreshed_at) AS oldest_refresh FROM music_videos WHERE channel_id = ?`,
    )
    .get(channelId) as { videos: number; available: number; via_playlists: number; oldest: string | null; newest: string | null; oldest_refresh: string | null };
  return { channelId, videos: r.videos, available: r.available, viaPlaylists: r.via_playlists, oldest: r.oldest, newest: r.newest, oldestRefresh: r.oldest_refresh };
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
