import type { Store } from '../store.ts';
import { quotaDay } from '../quota.ts';
import type { YouTubeClient } from '../youtube/client.ts';
import type { MusicConfig } from './config.ts';
import { musicCatalog } from './curate.ts';
import { toUpsert } from './mirror.ts';
import { windowYears, type CatalogSong, type RankedSong } from './rank.ts';
import { latestRanking, markMusicVideoUnavailable, upsertMusicVideo } from './store.ts';

/**
 * Weekly view history and the two lists built on it (docs/11-music/chart-playlists.md §4): Trending this week
 * (momentum: this week's gain against the song's own usual weekly gain) and New hits (This Year songs by last week's
 * gain). One reading per tracked song per collection cycle; gains come from non-overlapping intervals only.
 */

/** Hypotheses (§4.2): tune after a few weeks of real data. */
export const TREND = { MIN_DAYS: 6, MAX_DAYS: 14, STALE_DAYS: 9, MIN_GAIN: 100_000, MIN_MOMENTUM: 2, BASELINE_WEEKS: 4 } as const;
export const TRENDING_SIZE = 25;
export const NEW_HITS_SIZE = 25;
const DAY_MS = 86_400_000;
/** History older than this cannot reach a current chain (5 intervals of at most 14 days, plus slack). */
const HISTORY_DAYS = TREND.MAX_DAYS * (TREND.BASELINE_WEEKS + 2) + TREND.STALE_DAYS;

// ---- Collection ------------------------------------------------------------------------------------------------

/**
 * Songs the weekly `views` step reads: every catalog song, plus every song in the latest snapshot of the years the
 * weekly run re-ranks (so songs just below the cut get counts as fresh as the songs in it, §4).
 */
export function trackedVideoIds(store: Store, cfg: MusicConfig, now: string, languages: string[] = Object.keys(cfg.languages)): string[] {
  const ids = new Set<string>();
  for (const language of languages) {
    for (const c of musicCatalog(store, cfg, now, language).collections) for (const s of c.songs) ids.add(s.videoId);
    for (const year of windowYears(now)) for (const s of latestRanking<RankedSong>(store, language, year)?.songs ?? []) ids.add(s.videoId);
  }
  return [...ids].sort();
}

export interface ViewsReport {
  /** Quota day (Pacific) the run started on: every reading it writes carries it. */
  checkedOn: string;
  tracked: number;
  read: number;
  removed: number;
}

/**
 * Re-read the tracked songs' views, 50 per videos.list call. Each batch updates `music_videos` the way the mirror
 * refresh does (a removed video is marked unavailable) and writes its history rows in one transaction, so a budget
 * stop keeps every finished batch. `report` is filled as batches finish.
 */
export async function collectViews(
  ctx: { store: Store; youtube: YouTubeClient; now: () => string; log?: (line: string) => void },
  ids: string[],
  report: ViewsReport,
): Promise<ViewsReport> {
  const { store } = ctx;
  const put = store.db.prepare('INSERT INTO music_view_history (video_id, checked_on, view_count) VALUES (?,?,?) ON CONFLICT(video_id, checked_on) DO UPDATE SET view_count = excluded.view_count');
  report.tracked = ids.length;
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    const details = await ctx.youtube.videoDetails(batch);
    const at = ctx.now();
    store.tx(() => {
      for (const id of batch) {
        const d = details.get(id);
        if (!d) {
          markMusicVideoUnavailable(store, id, at);
          report.removed++;
          continue;
        }
        upsertMusicVideo(store, toUpsert(d, 'uploads'), at); // found_via keeps its first value
        if (d.views !== undefined) {
          put.run(id, report.checkedOn, d.views);
          report.read++;
        }
      }
    });
  }
  ctx.log?.(`  views ${report.checkedOn}: ${report.read} of ${report.tracked} read${report.removed ? `, ${report.removed} removed` : ''}`);
  return report;
}

export const newViewsReport = (startedAt: string): ViewsReport => ({ checkedOn: quotaDay(startedAt), tracked: 0, read: 0, removed: 0 });

// ---- Gains (§4.1) ----------------------------------------------------------------------------------------------

export interface Reading { checkedOn: string; views: number }

export interface Interval {
  from: string;
  to: string;
  days: number;
  /** Gain scaled to 7 days. */
  gain: number;
  valid: boolean;
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS);

/**
 * Non-overlapping intervals, newest first: from the newest reading, step back to the newest reading at least
 * `MIN_DAYS` older; repeat. Readings skipped in between are ignored (a rerun never adds a week). An interval longer
 * than `MAX_DAYS` ends the chain. A zero or negative interval is a frozen or corrected count: it is invalid, and so is
 * the interval after it in time (its jump is likely a catch-up).
 */
export function intervals(readings: Reading[]): Interval[] {
  const r = [...readings].sort((a, b) => b.checkedOn.localeCompare(a.checkedOn));
  const out: Interval[] = [];
  let i = 0;
  for (;;) {
    let j = i + 1;
    while (j < r.length && daysBetween(r[j]!.checkedOn, r[i]!.checkedOn) < TREND.MIN_DAYS) j++;
    if (j >= r.length) break;
    const days = daysBetween(r[j]!.checkedOn, r[i]!.checkedOn);
    if (days > TREND.MAX_DAYS) break;
    const raw = r[i]!.views - r[j]!.views;
    out.push({ from: r[j]!.checkedOn, to: r[i]!.checkedOn, days, gain: Math.round((raw * 7) / days), valid: raw > 0 });
    i = j;
  }
  for (let k = 0; k < out.length - 1; k++) if (out[k + 1]!.gain <= 0) out[k]!.valid = false;
  return out;
}

/** The latest collection cycle counts while it is within `STALE_DAYS` of today. */
export function freshCycle(latest: string | null, now: string): string | null {
  return latest && daysBetween(latest, now.slice(0, 10)) <= TREND.STALE_DAYS ? latest : null;
}

/** This week's gain (the newest interval, valid, ending on the fresh cycle) and the valid gains before it. */
export function weekly(readings: Reading[], cycle: string | null): { current: Interval; prior: number[] } | null {
  if (!cycle) return null;
  const iv = intervals(readings);
  const current = iv[0];
  if (!current || current.to !== cycle || !current.valid) return null;
  return { current, prior: iv.slice(1).filter((x) => x.valid).slice(0, TREND.BASELINE_WEEKS).map((x) => x.gain) };
}

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

// ---- Lists ------------------------------------------------------------------------------------------------------

export interface TrendingSong { videoId: string; gain: number; usual: number; momentum: number }
export interface Trending { since: string; until: string; songs: TrendingSong[] }

/** Momentum = gain ÷ usual (median of up to 4 prior gains); eligible at ≥ MIN_GAIN and ≥ MIN_MOMENTUM (§4.2). */
export function trending(history: Map<string, Reading[]>, videoIds: Iterable<string>, cycle: string | null): Trending | null {
  const songs: (TrendingSong & { from: string })[] = [];
  for (const videoId of videoIds) {
    const w = weekly(history.get(videoId) ?? [], cycle);
    if (!w || !w.prior.length) continue;
    const usual = Math.round(median(w.prior));
    const momentum = w.current.gain / Math.max(1, usual);
    if (w.current.gain < TREND.MIN_GAIN || momentum < TREND.MIN_MOMENTUM) continue;
    songs.push({ videoId, gain: w.current.gain, usual, momentum: Math.round(momentum * 10) / 10, from: w.current.from });
  }
  if (!songs.length) return null;
  songs.sort((a, b) => b.momentum - a.momentum || b.gain - a.gain || a.videoId.localeCompare(b.videoId));
  const top = songs.slice(0, TRENDING_SIZE);
  return { since: top.map((s) => s.from).sort()[0]!, until: cycle!, songs: top.map(({ from, ...s }) => s) };
}

export interface NewHits {
  /** week: by last week's gain; day: the fallback, views per day since release (no fresh weekly gains). */
  basis: 'week' | 'day';
  songs: { videoId: string; gain?: number; perDay?: number }[];
}

/** Songs by views per day since their film's release (at least one day), most first: New hits' fallback. */
export function newHitsByDay(songs: Pick<CatalogSong, 'videoId' | 'views' | 'releaseDate'>[], now: string, n = NEW_HITS_SIZE): { videoId: string; perDay: number }[] {
  const t = Date.parse(now.slice(0, 10));
  return songs
    .map((s) => ({ videoId: s.videoId, perDay: Math.round(s.views / Math.max(1, Math.floor((t - Date.parse(s.releaseDate)) / DAY_MS))) }))
    .sort((a, b) => b.perDay - a.perDay)
    .slice(0, n);
}

/** This Year songs by last week's gain (§4.3); no threshold. Falls back to views per day when no song has a fresh gain. */
export function newHits(thisYear: Pick<CatalogSong, 'videoId' | 'views' | 'releaseDate'>[], history: Map<string, Reading[]>, cycle: string | null, now: string, n = NEW_HITS_SIZE): NewHits {
  const xs = thisYear
    .map((s) => ({ s, w: weekly(history.get(s.videoId) ?? [], cycle) }))
    .filter((x) => x.w)
    .sort((a, b) => b.w!.current.gain - a.w!.current.gain || b.s.views - a.s.views)
    .slice(0, n);
  if (!xs.length) return { basis: 'day', songs: newHitsByDay(thisYear, now, n) };
  return { basis: 'week', songs: xs.map((x) => ({ videoId: x.s.videoId, gain: x.w!.current.gain })) };
}

// ---- Charts page: weekly gains by week, milestones (charts-weekly.md) -------------------------------------------

/** View milestones: 100M, 500M, then every billion. */
export const MILESTONES = [100_000_000, 500_000_000, ...Array.from({ length: 20 }, (_, i) => (i + 1) * 1_000_000_000)];

export interface WeekGains {
  /** Collection days that end a chart week, newest first: the fresh cycle, then each week's start before it. */
  cycles: string[];
  /** Where the newest week starts (the reading it is measured from); null with no week yet. */
  since: string | null;
  /** Video → its valid weekly gain for each of `cycles` (null: no valid gain that week). Songs with none are left out. */
  gains: Record<string, (number | null)[]>;
  /** Songs whose count passed a milestone in the newest week (the highest one passed), most views first. */
  crossed: { videoId: string; mark: number; views: number }[];
  /** Where the oldest week starts (the earliest reading the chain reaches); null with no week yet. */
  from: string | null;
  /** Songs whose readings passed a billion within the history kept (the first reading at or over it), latest first:
   *  the Recent 1B club (charts-weekly.md §2). Readings, not valid intervals: a crossing is a fact whatever the gain. */
  joined: { videoId: string; on: string }[];
}

const mostCommon = (xs: string[]): string | null => {
  const n = new Map<string, number>();
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0] ?? null;
};

/**
 * Each song's weekly gains week by week, for the Charts page's Top 25, albums chart, movement, weeks on the chart and
 * best place (worked out in the page, so its filters rank the same way). Weeks chain back from the fresh cycle: a week
 * ends where most songs' newest interval began. The chain is as long as the history kept (`HISTORY_DAYS`).
 */
export function weekGains(history: Map<string, Reading[]>, videoIds: Iterable<string>, cycle: string | null): WeekGains {
  const empty: WeekGains = { cycles: [], since: null, gains: {}, crossed: [], from: null, joined: [] };
  if (!cycle) return empty;
  const ivs = new Map<string, Interval[]>();
  for (const id of videoIds) {
    const iv = intervals(history.get(id) ?? []);
    if (iv.length) ivs.set(id, iv);
  }
  const cycles: string[] = [];
  let since: string | null = null, oldest: string | null = null;
  for (let c: string | null = cycle; c && !cycles.includes(c); ) {
    const from = mostCommon([...ivs.values()].flatMap((iv) => iv.filter((x) => x.to === c).map((x) => x.from)));
    if (!from) break;
    cycles.push(c);
    since ??= from;
    oldest = from;
    c = from;
  }
  if (!cycles.length) return empty;
  const gains: WeekGains['gains'] = {};
  const crossed: WeekGains['crossed'] = [];
  for (const [id, iv] of ivs) {
    const g = cycles.map((c) => iv.find((x) => x.to === c && x.valid)?.gain ?? null);
    if (g.some((x) => x !== null)) gains[id] = g;
    const cur = iv.find((x) => x.to === cycles[0] && x.valid);
    if (!cur) continue;
    const r = history.get(id)!, before = r.find((x) => x.checkedOn === cur.from)!.views, after = r.find((x) => x.checkedOn === cur.to)!.views;
    const mark = MILESTONES.filter((m) => before < m && after >= m).pop();
    if (mark) crossed.push({ videoId: id, mark, views: after });
  }
  crossed.sort((a, b) => b.mark - a.mark || b.views - a.views);
  const joined: WeekGains['joined'] = [];
  for (const id of ivs.keys()) {
    const r = [...history.get(id)!].sort((a, b) => a.checkedOn.localeCompare(b.checkedOn));
    const i = r.findIndex((x) => x.views >= 1e9);
    if (i > 0) joined.push({ videoId: id, on: r[i]!.checkedOn });
  }
  joined.sort((a, b) => b.on.localeCompare(a.on) || (a.videoId < b.videoId ? -1 : 1));
  return { cycles, since, gains, crossed, from: oldest, joined };
}

// ---- Reading history --------------------------------------------------------------------------------------------

export function latestCycle(store: Store): string | null {
  return (store.db.prepare('SELECT MAX(checked_on) AS d FROM music_view_history').get() as { d: string | null }).d;
}

/** Recent readings of the given videos, by video. */
export function viewHistory(store: Store, videoIds: Set<string>, now: string): Map<string, Reading[]> {
  const since = new Date(Date.parse(now) - HISTORY_DAYS * DAY_MS).toISOString().slice(0, 10);
  const rows = store.db.prepare('SELECT video_id, checked_on, view_count FROM music_view_history WHERE checked_on >= ?').all(since) as { video_id: string; checked_on: string; view_count: number }[];
  const out = new Map<string, Reading[]>();
  for (const r of rows) {
    if (!videoIds.has(r.video_id)) continue;
    (out.get(r.video_id) ?? out.set(r.video_id, []).get(r.video_id)!).push({ checkedOn: r.checked_on, views: r.view_count });
  }
  return out;
}
