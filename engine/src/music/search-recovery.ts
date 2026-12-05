import type { Store } from '../store.ts';
import type { VideoDetails } from '../youtube/client.ts';
import type { MusicChannel, SearchRecoveryRule } from './config.ts';
import type { MirrorContext } from './mirror.ts';
import { knownMusicVideoIds, latestCompleteRankings, mirrorProgress, saveMirrorProgress, upsertMusicVideo } from './store.ts';

/**
 * Channel-restricted search recovery (ADR-024, docs/11-music/plan.md §5.11). A capped label's uploads listing stops at
 * its newest 20,000 videos (T-Series: September 2015), so older films' songs are missing. For each film that a rule
 * selects, one `search.list` restricted to the label's channel (100 units) finds candidate uploads; every hit is then
 * re-read with `videos.list` and stored only when YouTube reports that same channel as its uploader. Search results
 * are never stored or ranked unverified.
 *
 * Resumable: each searched film is marked done in `music_mirror_progress` (list id `search:<tmdbId>`) in the same
 * transaction as its videos, so a budget stop costs at most the film in flight, and later days continue the list.
 */

const REGION = 'US';
const VERIFIED = new Set(['composer_match', 'exact_year']);

export const searchListId = (tmdbId: number): string => `search:${tmdbId}`;

export interface SearchTarget {
  tmdbId: number;
  title: string;
  year: number;
  popularity: number;
  /** Ranked songs found so far (latest complete snapshot of the film's year). */
  songs: number;
  /** Album record label from the verified JioSaavn track list, if any. */
  label: string | null;
  /** The text searched for. */
  query: string;
  done: boolean;
}

/**
 * The search text: the verified album's name (labels title videos by it), else the TMDB title without a subtitle,
 * followed by "song" so short titles ("PK", "Dus") rank song uploads above unrelated videos.
 */
export function searchQuery(title: string, album: string | null): string {
  const main = title.split(/\s*[:–—]\s*|\s+-\s+/)[0]!.trim();
  return `${album ?? (main.length >= 2 ? main : title)} song`;
}

/**
 * Films a rule selects, most popular first: verified albums whose label matches with at most `labelled.maxSongs`
 * ranked songs, and films with no verified album with at most `unlabelled.maxSongs`, each above its popularity floor.
 */
export function searchTargets(store: Store, rule: SearchRecoveryRule): SearchTarget[] {
  const songs = new Map<number, number>();
  for (const r of latestCompleteRankings<{ tmdbId: number }>(store, rule.language)) {
    for (const s of r.songs) songs.set(s.tmdbId, (songs.get(s.tmdbId) ?? 0) + 1);
  }
  const label = new RegExp(rule.albumLabel, 'i');
  const rows = store.db
    .prepare(
      `SELECT f.tmdb_id, f.title, f.year, f.popularity, t.verification, t.detail_json FROM music_films f
       LEFT JOIN music_tracklists t ON t.language = f.language AND t.tmdb_id = f.tmdb_id
       WHERE f.language = ? AND f.year BETWEEN ? AND ?`,
    )
    .all(rule.language, rule.from, rule.to) as { tmdb_id: number; title: string; year: number; popularity: number | null; verification: string | null; detail_json: string | null }[];
  const out: SearchTarget[] = [];
  for (const r of rows) {
    const detail = r.verification && VERIFIED.has(r.verification) ? (JSON.parse(r.detail_json ?? '{}') as { album?: string; label?: string | null }) : undefined;
    const albumLabel = detail?.label ?? null;
    const n = songs.get(r.tmdb_id) ?? 0;
    const pop = r.popularity ?? 0;
    const pick = albumLabel
      ? label.test(albumLabel) && n <= rule.labelled.maxSongs && pop >= rule.labelled.minPopularity
      : !detail && n <= rule.unlabelled.maxSongs && pop >= rule.unlabelled.minPopularity;
    if (!pick) continue;
    out.push({
      tmdbId: r.tmdb_id, title: r.title, year: r.year, popularity: pop, songs: n, label: albumLabel, query: searchQuery(r.title, detail?.album ?? null),
      done: mirrorProgress(store, rule.channel, searchListId(r.tmdb_id))?.phase === 'done',
    });
  }
  return out.sort((a, b) => b.popularity - a.popularity || a.tmdbId - b.tmdbId);
}

export interface SearchRecoveryReport {
  /** Films searched by this run. */
  searched: { tmdbId: number; title: string; year: number; hits: number; added: number; rejected: number }[];
  /** Hits whose videos.list uploader was another channel, or that were unavailable: never stored. */
  rejected: number;
  added: number;
  remaining: number;
}

/**
 * Search each not-yet-searched target once, newest information first (targets are already ordered). Budget and quota
 * stops propagate (the guard throws before the call is sent); `report` holds what finished.
 */
export async function recoverBySearch(ctx: MirrorContext, channel: MusicChannel, targets: SearchTarget[], report: SearchRecoveryReport): Promise<SearchRecoveryReport> {
  const { store, youtube } = ctx;
  const todo = targets.filter((t) => !t.done);
  report.remaining = todo.length;
  for (const t of todo) {
    if (mirrorProgress(store, channel.id, searchListId(t.tmdbId))?.phase === 'done') {
      report.remaining--;
      continue;
    }
    const hits = await youtube.searchChannelVideos(channel.id, t.query);
    const ids = [...new Set(hits.map((h) => h.videoId))];
    const known = knownMusicVideoIds(store, ids);
    const unknown = ids.filter((id) => !known.has(id));
    // Re-read every new hit: the search snippet is not trusted, videos.list's uploader channel is (ADR-024).
    const details = unknown.length ? await youtube.videoDetails(unknown) : new Map<string, VideoDetails>();
    const at = ctx.now();
    let added = 0;
    let rejected = 0;
    store.tx(() => {
      for (const id of unknown) {
        const d = details.get(id);
        if (!d || d.channelId !== channel.id) {
          rejected++;
          continue;
        }
        upsertMusicVideo(store, {
          videoId: d.videoId, channelId: d.channelId, title: d.title, publishedAt: d.publishedAt, durationSeconds: d.durationSeconds ?? null,
          views: d.views ?? null, playableUs: d.playableIn(REGION), foundVia: 'search',
        }, at);
        added++;
      }
      saveMirrorProgress(store, {
        channelId: channel.id, listId: searchListId(t.tmdbId), phase: 'done', pageToken: null, pages: 1, items: hits.length,
        newestPublishedAt: null, startedAt: at, updatedAt: at, completedAt: at,
      });
    });
    report.searched.push({ tmdbId: t.tmdbId, title: t.title, year: t.year, hits: hits.length, added, rejected });
    report.added += added;
    report.rejected += rejected;
    report.remaining--;
    ctx.log?.(`  ${t.year} ${t.title} ("${t.query}"): ${hits.length} hits, ${added} new, ${known.size} already mirrored${rejected ? `, ${rejected} rejected` : ''}`);
  }
  return report;
}
