import type { Store } from '../store.ts';
import type { ChannelInfo, VideoDetails, YouTubeClient } from '../youtube/client.ts';
import type { MusicChannel } from './config.ts';
import {
  knownMusicVideoIds, markMusicVideoUnavailable, mirrorProgress, saveMirrorProgress, staleMusicVideoIds, upsertMusicVideo, type MirrorProgress,
} from './store.ts';

/**
 * Mirror of official label uploads (docs/11-music/plan.md §2 step 3, §3). Every step is resumable: progress is saved
 * in the same transaction as each page's videos, so a run stopped anywhere (budget, quota, crash) continues from the
 * last saved page and never repeats more than the page in flight.
 *
 * - Uploads listing, newest first. The first pass reads to the end (YouTube lists at most the newest 20,000).
 *   Later passes stop at the first whole page at or before the newest upload the last complete pass saw.
 * - Channel playlists reach videos past the 20,000 cap. Only playlists whose titles match are read, once each,
 *   and only videos uploaded by the channel itself are kept.
 * - Stored rows are re-read before they are 30 days old (YouTube API policy), which also refreshes view counts.
 */

const REGION = 'US'; // playback region (ADR-015)

export interface MirrorContext {
  store: Store;
  youtube: YouTubeClient;
  now: () => string;
  log?: (line: string) => void;
}

export interface ListResult {
  listId: string;
  pages: number;
  /** Items listed by this run. */
  listed: number;
  added: number;
  complete: boolean;
}

export interface ChannelResult {
  channelId: string;
  name: string;
  language: string;
  title?: string;
  videoCount?: number;
  uploads?: ListResult;
  playlists: ListResult[];
  /** Playlists considered and matched (only when a playlist filter is given). */
  playlistIndex?: { total: number; matched: number };
  notes: string[];
}

export interface MirrorSummary {
  channels: ChannelResult[];
  refreshed: number;
  issues: string[];
}

export function toUpsert(d: VideoDetails, foundVia: 'uploads' | 'playlist') {
  return {
    videoId: d.videoId, channelId: d.channelId, title: d.title, publishedAt: d.publishedAt,
    durationSeconds: d.durationSeconds ?? null, views: d.views ?? null, playableUs: d.playableIn(REGION), foundVia,
  };
}

function newestUploadOf(store: Store, channelId: string): string | null {
  return (store.db.prepare("SELECT MAX(published_at) AS m FROM music_videos WHERE channel_id = ? AND found_via = 'uploads'").get(channelId) as { m: string | null }).m;
}

/**
 * Page through one list, saving each page and its progress atomically. `isLastPage` decides when an incremental pass
 * can stop early; `accept` keeps only the channel's own videos.
 */
async function listPages(
  ctx: MirrorContext,
  channel: MusicChannel,
  listId: string,
  playlistId: string,
  foundVia: 'uploads' | 'playlist',
  stopAt: (p: MirrorProgress) => string | null,
  /** Filled as pages complete, so a run stopped mid-list still reports what it did. */
  result: ListResult = { listId, pages: 0, listed: 0, added: 0, complete: false },
): Promise<ListResult> {
  const { store, youtube } = ctx;
  let p = mirrorProgress(store, channel.id, listId);
  if (!p || p.phase === 'done') {
    const now = ctx.now();
    p = { channelId: channel.id, listId, phase: 'listing', pageToken: null, pages: 0, items: 0, newestPublishedAt: p?.newestPublishedAt ?? null, startedAt: now, updatedAt: now, completedAt: null };
    store.tx(() => saveMirrorProgress(store, p!));
  }
  const boundary = stopAt(p);
  for (;;) {
    const page = await youtube.playlistPage(playlistId, p.pageToken ?? undefined);
    const ids = [...new Set(page.items.map((i) => i.videoId))];
    const known = knownMusicVideoIds(store, ids);
    const unknown = ids.filter((id) => !known.has(id));
    const details = unknown.length ? await youtube.videoDetails(unknown) : new Map<string, VideoDetails>();
    const allAtOrBefore = !!boundary && page.items.length > 0 && page.items.every((i) => !!i.publishedAt && i.publishedAt <= boundary);
    const done = allAtOrBefore || !page.nextPageToken;
    const at = ctx.now();
    store.tx(() => {
      for (const id of unknown) {
        const d = details.get(id);
        // Absent: private or deleted. Another channel's upload in a label playlist is never trusted.
        if (d && d.channelId === channel.id) {
          upsertMusicVideo(store, toUpsert(d, foundVia), at);
          result.added++;
        }
      }
      p = {
        ...p!, pages: p!.pages + 1, items: p!.items + page.items.length, pageToken: done ? null : page.nextPageToken!, updatedAt: at,
        ...(done ? { phase: 'done' as const, completedAt: at, newestPublishedAt: foundVia === 'uploads' ? newestUploadOf(store, channel.id) : p!.newestPublishedAt } : {}),
      };
      saveMirrorProgress(store, p);
    });
    result.pages++;
    result.listed += page.items.length;
    if (done) {
      result.complete = true;
      return result;
    }
  }
}

/** Uploads listing for one channel: a full first pass, then incremental passes down to the last pass's newest upload. */
export function mirrorUploads(ctx: MirrorContext, channel: MusicChannel, info: ChannelInfo, result?: ListResult): Promise<ListResult> {
  return listPages(ctx, channel, '', info.uploadsPlaylistId, 'uploads', (p) => p.newestPublishedAt, result);
}

export type PlaylistIndex = { id: string; title: string }[];

/** Every playlist of a channel (about 24 units for T-Series's 1,154). Not stored: re-listed when needed. */
export async function listChannelPlaylists(ctx: MirrorContext, channelId: string): Promise<PlaylistIndex> {
  const all: PlaylistIndex = [];
  let token: string | undefined;
  do {
    const page = await ctx.youtube.channelPlaylistsPage(channelId, token);
    all.push(...page.items.map((i) => ({ id: i.id, title: i.title })));
    token = page.nextPageToken;
  } while (token);
  return all;
}

/**
 * Read the channel's playlists whose titles match, each once (a finished playlist is not re-read). `index` reuses a
 * playlist index already listed in this run (backfill matches one index against many years).
 */
export async function mirrorChannelPlaylists(
  ctx: MirrorContext,
  channel: MusicChannel,
  match: (title: string) => boolean,
  lists: ListResult[] = [],
  index?: PlaylistIndex,
): Promise<{ lists: ListResult[]; index: { total: number; matched: number } }> {
  const all = index ?? (await listChannelPlaylists(ctx, channel.id));
  const picked = all.filter((pl) => match(pl.title));
  for (const pl of picked) {
    if (mirrorProgress(ctx.store, channel.id, pl.id)?.phase === 'done') continue;
    ctx.log?.(`  playlist ${pl.id} "${pl.title}"`);
    const result: ListResult = { listId: pl.id, pages: 0, listed: 0, added: 0, complete: false };
    lists.push(result);
    await listPages(ctx, channel, pl.id, pl.id, 'playlist', () => null, result);
  }
  return { lists, index: { total: all.length, matched: picked.length } };
}

/** Re-read stored videos last refreshed before `beforeIso` (oldest first), 50 per call, until none remain. */
export async function refreshStale(ctx: MirrorContext, channelIds: string[], beforeIso: string, onBatch?: (n: number) => void): Promise<number> {
  let refreshed = 0;
  for (;;) {
    const ids = staleMusicVideoIds(ctx.store, channelIds, beforeIso, 50);
    if (!ids.length) return refreshed;
    const details = await ctx.youtube.videoDetails(ids);
    const at = ctx.now();
    ctx.store.tx(() => {
      for (const id of ids) {
        const d = details.get(id);
        if (d) upsertMusicVideo(ctx.store, toUpsert(d, 'uploads'), at); // found_via keeps its first value
        else markMusicVideoUnavailable(ctx.store, id, at);
      }
    });
    refreshed += ids.length;
    onBatch?.(ids.length);
  }
}

/**
 * Mirror the given channels in order, then refresh stale rows. `summary` is filled as work completes, so a run that
 * stops at the budget still reports what it did. Budget and quota stops propagate to the caller.
 */
export async function mirrorChannels(
  ctx: MirrorContext,
  channels: MusicChannel[],
  o: { refreshBefore: string; playlistMatch?: (title: string) => boolean },
  summary: MirrorSummary,
): Promise<MirrorSummary> {
  // One call verifies every configured channel ID and gives each uploads playlist (documented path, ADR-004).
  const infos = await ctx.youtube.channels(channels.map((c) => c.id));
  for (const ch of channels) {
    const info = infos.get(ch.id);
    const r: ChannelResult = { channelId: ch.id, name: ch.name, language: ch.language, title: info?.title, videoCount: info?.videoCount, playlists: [], notes: [] };
    summary.channels.push(r);
    if (!info) {
      summary.issues.push(`${ch.name} (${ch.id}): channel not found; skipped`);
      continue;
    }
    if (info.title !== ch.name) r.notes.push(`YouTube title is "${info.title}"`);
    ctx.log?.(`${ch.language} · ${ch.name}: uploads`);
    r.uploads = { listId: '', pages: 0, listed: 0, added: 0, complete: false };
    await mirrorUploads(ctx, ch, info, r.uploads);
    const firstPass = mirrorProgress(ctx.store, ch.id, '');
    if (info.videoCount !== undefined && firstPass && firstPass.items + 500 < info.videoCount && r.uploads.listed === firstPass.items) {
      r.notes.push(`uploads listing ended after ${firstPass.items} of ${info.videoCount} videos (20,000 cap): older videos need --playlists`);
    }
    if (o.playlistMatch) {
      ctx.log?.(`${ch.language} · ${ch.name}: playlists`);
      r.playlistIndex = (await mirrorChannelPlaylists(ctx, ch, o.playlistMatch, r.playlists)).index;
    }
  }
  ctx.log?.('refreshing stored videos older than the refresh age');
  await refreshStale(ctx, channels.map((c) => c.id), o.refreshBefore, (n) => (summary.refreshed += n));
  return summary;
}
