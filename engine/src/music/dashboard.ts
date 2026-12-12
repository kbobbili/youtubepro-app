import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { quotaDay, unitsUsedOn } from '../quota.ts';
import { Store } from '../store.ts';
import { musicChannels, SAAVN_TAGS, songsForYear, sportsReserveAt, tagLists, type MusicConfig } from './config.ts';
import { tagMembers, tagRefreshRows, tagWarnings, type TagRefreshRow } from './tags-saavn.ts';
import { anniversary, buildCatalog, correctedMood, moodCorrections, type CatalogCollection, type CatalogSong, type RankedSong } from './rank.ts';
import { latestCompleteRankings, shownRankings, type RankingSnapshot } from './store.ts';
import { creditsIndex, type SongCredits } from './credits.ts';
import { CatalogCache, type Generation } from './catalog-cache.ts';
import { fetchOverview } from './sources/tmdb.ts';
import type { Transport } from '../http.ts';
import { freshCycle, latestCycle, newHits, trending, viewHistory, weekGains, weekly, type NewHits, type Reading, type Trending, type WeekGains } from './views.ts';
import { makeDailyMix, type MixSong } from './daily-mix.ts';
import { clientAddress, COOKIE, isPublicRoute, INVITE_PATH, readSessionCookie, RedeemLimiter, sessionCookie, Sessions, type Session } from './auth.ts';
import { deviceLabel, TOKEN_RE } from './people.ts';
import { adminRequest, isOwnerOnly, listenerView } from './admin.ts';
import { addDays, localDay, PLAYS_SENT_DAYS, playsCutoff, UserStore, type Favorite, type MixEntry, type MoodCorrection, type Play, type PlayableSong, type RecentQueue } from './user-store.ts';

/**
 * Muzic's server (`pnpm music prod` restarts the service; `pnpm music dev` runs a dev copy). Serves one page, the
 * person's data per request (/api/state) and the catalog as stored bytes (/api/catalog), rebuilt in a worker whenever
 * the live database changes (ADR-036), so playlists appear as the backfill curates years. Never writes the engine database and never takes a
 * lock: SQLite WAL lets it read while a music run writes. Its only writes go to its own store, `data/prod/user.db`
 * (favorites, the stored Daily Mix, mood corrections, Recent and plays; dashboard-home.md §6.3, listener-data.md). Listens on 127.0.0.1 only.
 */

export interface DashSong {
  rank: number;
  /** The catalog's song identity (film + normalized merged song name, `songKeyOf`): favorites are keyed by it. */
  songKey: string;
  song: string;
  film: string;
  /** TMDB film ID: the dashboard reads the film's synopsis through /api/film on demand. */
  tmdbId: number;
  releaseDate: string;
  mood: string;
  /** Published playlist mood (config `moods`), with the listener's correction applied (mood-corrections A.5). */
  playlist: string;
  /** The published mood Claude's tag maps to ("Claude's choice"). */
  claudeMood: string;
  /** A listener's correction applies. */
  corrected: boolean;
  views: number;
  videoId: string;
  kind: string;
  /** Kept in the mood playlist under the current cut (past its anniversary and within the year's top N). */
  kept: boolean;
  /** Film still inside the rolling 12-month window (This Year candidate). */
  inWindow: boolean;
  /** Artist IDs into DashLanguage.artists: singers, music director(s), lyricists. */
  singers: string[];
  composers: string[];
  lyricists: string[];
  creditSource: SongCredits['source'];
}

/** One artist across a language's ranked songs (the basis for possible singer / music-director playlists). */
export interface DashArtist {
  id: string;
  name: string;
  /** Ranked songs (any year) and kept songs (in the catalog under the current cut) per role. */
  sung: number;
  sungKept: number;
  composed: number;
  composedKept: number;
  firstYear: number;
  lastYear: number;
}

export interface DashYear {
  year: number;
  /** complete: the catalog uses it; incomplete: latest snapshot incomplete (catalog uses an older complete one, if any); pending: not curated yet. */
  status: 'complete' | 'incomplete' | 'pending';
  version: number | null;
  /** Version the catalog uses (latest complete), if any. */
  catalogVersion: number | null;
  createdAt: string | null;
  topN: number;
  songs: DashSong[];
}

/** Health page, per language (docs/11-music/charts-health.md §4.3). */
export interface DashLanguageHealth {
  /** Label uploads mirrored → read as film songs (tagged with a film, not excluded) → ranked → in the catalog. */
  funnel: { mirrored: number; filmSongs: number; ranked: number; catalog: number };
  /** Excluded tags by reason, most first; every `not_listed:YYYY` counts as `not_listed`. */
  exclusions: { reason: string; count: number }[];
  /** Track lists by verification (composer_match, exact_year, rejected, not_found). */
  tracklists: Record<string, number>;
  /** Catalog songs whose video was removed, or is blocked in the US. */
  playback: { removed: number; blockedUs: number };
  /** When the views of ranked songs' videos were last checked. */
  views: { oldest: string | null; newest: string | null };
  /**
   * Weekly view history (chart-playlists.md §6): the latest collection cycle, whether it is still fresh, how many
   * catalog songs it read, and how many songs each list has this week.
   */
  history: { cycle: string | null; fresh: boolean; read: number; of: number; trending: number; newHits: number; newHitsBasis: NewHits['basis'] };
  /** JioSaavn tags (jiosaavn-tags.md §7): one line per configured tag. */
  tags: DashTagHealth[];
  /** Mood corrections (mood-corrections-and-tag-moods.md A.7); null when user.db is unavailable. */
  corrections: DashCorrectionsHealth | null;
}

export interface DashCorrectionsHealth {
  /** Stored corrections, and those matching no shown song (kept, unused). */
  stored: number;
  unmatched: number;
  /** Claude's mood → yours, counting only corrections that differ from Claude's current tag; most first. */
  overrules: { from: string; to: string; count: number }[];
  /** The ten most recent, newest first (`from` null: the song is not shown now). */
  latest: { song: string | null; film: string | null; from: string | null; to: string; at: string }[];
}

export interface DashTagHealth {
  tag: string;
  lastSuccessAt: string | null;
  /** Stored members, and those that resolve to no shown song by key or video (they wait for the next refresh). */
  songs: number;
  notFound: number;
  /** From the last successful refresh. */
  joined: number;
  left: number;
  missing: number;
  ambiguous: number;
  /** The latest attempt failed: since the first failure after the last success, and why. */
  failing: { since: string; note: string | null } | null;
  /** No successful refresh for TAG_STALE_DAYS (worked out from the build time), or none ever. */
  stale: boolean;
  never: boolean;
}

export interface DashLanguage {
  language: string;
  years: DashYear[];
  collections: CatalogCollection[];
  /** Artist ID → artist, for every artist credited on a ranked song. */
  artists: Record<string, DashArtist>;
  /** Configured songs per year for this language (`languages.<l>.songsPerYear`, else `ranking.songsPerYear`). */
  songsPerYear: { from: number; songs: number }[];
  /** Share of ranked songs with singer / music-director credits. */
  coverage: { songs: number; withSingers: number; withComposers: number; kept: number; keptWithSingers: number; keptWithComposers: number };
  /** New hits: This Year songs by last week's gain; `basis: 'day'` is the views-per-day fallback (chart-playlists.md §4.3). */
  newHits: NewHits;
  /** Trending this week: catalog songs by momentum; null when no song qualifies (§4.2). */
  trending: Trending | null;
  /** Every This Year song in New hits order (last week's gain, else views per day): Home's New hits × mood tiles. */
  newHitsOrder: string[];
  /** Charts page (charts-weekly.md): every shown song's weekly gains by week, and this week's milestone crossings. */
  weeks: WeekGains;
  /** Home's Moods and Eras ranges (docs/11-music/home-moods-eras.md §3): from the calendar, never from catalog contents. */
  home: HomeRanges;
  /** Home's New albums: album keys ("<year>|<film>") in order (home-new-albums.md); empty hides the row. */
  newAlbums: string[];
  /** JioSaavn tags (jiosaavn-tags.md §7): tag → members as stored (song key, video at refresh); Home's tag tiles. */
  tags: Record<string, { key: string; videoId: string }[]>;
  health: DashLanguageHealth;
  /** A preview language (config `dashboard.previewLanguages`): in the switch and chips, with no catalog yet. */
  preview?: true;
}

/** A preview language as the dashboard sends it: every year pending, no songs, lists, artists or tags. */
export function previewLanguage(cfg: MusicConfig, language: string, now: string, home: HomeRanges): DashLanguage {
  const first = cfg.ranking.songsPerYear[0]!.from, thisYear = Number(now.slice(0, 4));
  const years: DashYear[] = [];
  for (let year = thisYear; year >= first; year--) years.push({ year, status: 'pending', version: null, catalogVersion: null, createdAt: null, topN: songsForYear(cfg, year), songs: [] });
  const hits = newHits([], new Map(), null, now);
  return {
    language, years, collections: [], artists: {}, songsPerYear: cfg.ranking.songsPerYear.map((x) => ({ from: x.from, songs: x.songs })),
    coverage: { songs: 0, withSingers: 0, withComposers: 0, kept: 0, keptWithSingers: 0, keptWithComposers: 0 },
    newHits: hits, trending: null, newHitsOrder: [], weeks: { cycles: [], since: null, gains: {}, crossed: [], from: null, joined: [] }, home, newAlbums: [], tags: {},
    health: {
      funnel: { mirrored: 0, filmSongs: 0, ranked: 0, catalog: 0 }, exclusions: [], tracklists: {}, playback: { removed: 0, blockedUs: 0 }, views: { oldest: null, newest: null },
      history: { cycle: null, fresh: false, read: 0, of: 0, trending: 0, newHits: 0, newHitsBasis: hits.basis }, tags: [], corrections: null,
    },
    preview: true,
  };
}

/** Moods' floor in calendar years (home-moods-eras.md §7, decided 2026-12-06). */
export const HOME_MOODS_FLOOR = 3;
export interface HomeEra { label: string; from: number; to: number }
export interface HomeRanges { moods: { from: number; to: number }; eras: HomeEra[] }

/**
 * Home's Moods and Eras ranges for the calendar year `year` (home-moods-eras.md §3). Moods: the current decade up to last
 * year (this year's songs are on New hits), at least `floor` calendar years (borrowed from the previous decade). Eras:
 * each earlier decade from the first catalog year on, newest first, trimmed by Moods; the newest of them splits into
 * halves ("2015–19", "2010–14"), older ones stay whole ("2000s"). An empty range is left out. Every year from
 * `firstYear` to `year − 1` is in exactly one range.
 */
export function homeRanges(year: number, firstYear: number, floor = HOME_MOODS_FLOOR): HomeRanges {
  const decade = Math.floor(year / 10) * 10;
  const moods = { from: Math.min(decade, year - floor), to: year - 1 }; // this year's songs are on New hits
  const eras: HomeEra[] = [];
  const push = (label: string | null, lo: number, hi: number) => {
    const from = Math.max(lo, firstYear), to = Math.min(hi, moods.from - 1);
    if (from <= to) eras.push({ label: label ?? (from === to ? `${from}` : `${from}–${String(to).slice(2)}`), from, to });
  };
  for (let d = decade - 10; d + 9 >= firstYear; d -= 10) {
    if (d === decade - 10) { push(null, d + 5, d + 9); push(null, d, d + 4); } // the newest past decade, in halves
    else push(`${d}s`, d, d + 9);
  }
  return { moods, eras };
}

/** Home's New albums row (home-new-albums.md §3, decided 2026-12-06). */
export const NEW_ALBUMS = { days: 183, minSongs: 2, size: 12 } as const;

/** A shown-ranking song as New albums reads it: the ranking's own views and upload date (the most-viewed upload). */
export type NewAlbumSong = Pick<RankedSong, 'film' | 'releaseDate' | 'views' | 'scorePublishedAt' | 'videoId'> & { year: number };
export interface NewAlbum {
  /** The album page's key, "<year>|<film>". */
  key: string;
  releaseDate: string;
  /** Views a week: the sum of each song's valid fresh weekly gain, else its estimate. */
  score: number;
  songs: number;
  /** Songs counted by their weekly gain, and the part of the score that came from estimates. */
  measured: number;
  estimated: number;
}

/**
 * Home's New albums (home-new-albums.md §3): albums of films released in the last `days` days (release ≤ today) with
 * at least `minSongs` songs. The top `size` by score are picked (ties: newer release, then key), then shown newest
 * release first (ties: higher score, then key; user 2026-12-06). `songs` are the
 * language's shown rankings in page order, grouped as the album page groups them ("<year>|<film>", one entry per
 * video, the first kept), so song counts match the album page. A song counts its valid fresh weekly gain (read by its
 * played `videoId`), else 7 × views ÷ max(7, days since upload) from the ranking's views and `scorePublishedAt`.
 */
export function newAlbums(songs: NewAlbumSong[], history: Map<string, Reading[]>, cycle: string | null, now: string, o: { days: number; minSongs: number; size: number } = NEW_ALBUMS): NewAlbum[] {
  const nowMs = Date.parse(now), today = now.slice(0, 10), t = Date.parse(today);
  const albums = new Map<string, { releaseDate: string; seen: Set<string>; songs: NewAlbumSong[] }>();
  for (const s of songs) {
    const key = `${s.year}|${s.film}`;
    const a = albums.get(key) ?? albums.set(key, { releaseDate: s.releaseDate, seen: new Set(), songs: [] }).get(key)!;
    if (a.seen.has(s.videoId)) continue;
    a.seen.add(s.videoId);
    a.songs.push(s);
  }
  const out: NewAlbum[] = [];
  for (const [key, a] of albums) {
    if (a.releaseDate > today || (t - Date.parse(a.releaseDate)) / DAY_MS >= o.days || a.songs.length < o.minSongs) continue;
    let score = 0, measured = 0, estimated = 0;
    for (const s of a.songs) {
      const w = weekly(history.get(s.videoId) ?? [], cycle);
      if (w) { score += w.current.gain; measured++; continue; }
      const e = (7 * s.views) / Math.max(7, (nowMs - Date.parse(s.scorePublishedAt)) / DAY_MS);
      score += e;
      estimated += e;
    }
    out.push({ key, releaseDate: a.releaseDate, score: Math.round(score), songs: a.songs.length, measured, estimated: Math.round(estimated) });
  }
  return out.sort((x, y) => y.score - x.score || y.releaseDate.localeCompare(x.releaseDate) || x.key.localeCompare(y.key)).slice(0, o.size)
    .sort((x, y) => y.releaseDate.localeCompare(x.releaseDate) || y.score - x.score || x.key.localeCompare(y.key));
}

/** A music run in the last 7 days that did not finish `ok` (unfinished runs have no status). */
export interface DashProblem {
  step: string;
  language: string | null;
  year: number | null;
  startedAt: string;
  finishedAt: string | null;
  status: string | null;
  youtubeUnits: number;
}

export interface DashboardData {
  generatedAt: string;
  thisYear: { minViewsPerDay: number | null; minAgeDays: number; size: number | null };
  /** Tagged mood → published playlist mood (config `moods`). */
  moods: Record<string, string>;
  languages: DashLanguage[];
  problems: DashProblem[];
  health: {
    /** The newest `pnpm music weekly` run that covered each configured language (null: none yet). */
    weekly: { language: string; startedAt: string | null; finishedAt: string | null; status: string | null }[];
    /** Label channel listings (uploads and recovery playlists) of every configured channel. */
    mirror: { lists: number; unfinished: number; oldestComplete: string | null; newestComplete: string | null };
  };
  /** `limit` is what music may use today: `budget` minus the sports reserve (`reserveUntil`: a temporary override's end). */
  quota: { day: string; used: number; limit: number; budget: number; reserve: number; reserveUntil: string | null };
}

const PROBLEM_DAYS = 7;
const DAY_MS = 86_400_000;

/**
 * Numbers are current; ranks are as of the year's ranking (chart-playlists.md §6): a song's views become its
 * `music_videos` count when that was read after the snapshot. Membership, rank, kept and order are untouched.
 */
function currentViews(store: Store, videoIds: string[]): Map<string, { views: number; at: string }> {
  const rows = store.db.prepare(
    'SELECT video_id, view_count, views_checked_at FROM music_videos WHERE view_count IS NOT NULL AND views_checked_at IS NOT NULL AND video_id IN (SELECT value FROM json_each(?))',
  ).all(JSON.stringify(videoIds)) as { video_id: string; view_count: number; views_checked_at: string }[];
  return new Map(rows.map((r) => [r.video_id, { views: r.view_count, at: r.views_checked_at }]));
}
const overlaid = (cur: Map<string, { views: number; at: string }>, videoId: string, views: number, snapshotAt: string | undefined) => {
  const c = cur.get(videoId);
  return c && snapshotAt !== undefined && c.at > snapshotAt ? c.views : views;
};

const json = (xs: string[]) => JSON.stringify(xs);

/**
 * Tag membership and Health lines of one language. Configured tags, plus any tag that still has stored songs.
 * `shown` holds the keys and videos of the songs the page can play: an entry matching neither is "not found".
 */
export function languageTags(store: Store, cfg: MusicConfig, language: string, shown: { keys: Set<string>; videos: Set<string> }, refresh: TagRefreshRow[], now: string): { tags: DashLanguage['tags']; health: DashTagHealth[] } {
  const tags: DashLanguage['tags'] = {};
  const health: DashTagHealth[] = [];
  for (const tag of SAAVN_TAGS) {
    const members = tagMembers(store, language, tag);
    const configured = tagLists(cfg, tag, language).length > 0;
    if (!configured && !members.length) continue;
    if (members.length) tags[tag] = members.map((m) => ({ key: m.songKey, videoId: m.videoId }));
    const row = refresh.find((r) => r.language === language && r.tag === tag);
    const w = tagWarnings(row, now);
    const sum = row?.summary;
    health.push({
      tag, lastSuccessAt: row?.lastSuccessAt ?? null, songs: members.length,
      notFound: members.filter((m) => !shown.keys.has(m.songKey) && !shown.videos.has(m.videoId)).length,
      joined: sum?.joined ?? 0, left: sum?.left ?? 0, missing: sum?.missing ?? 0, ambiguous: sum?.ambiguous ?? 0,
      failing: w.failing ? { since: row!.failingSince ?? row!.lastAttemptAt, note: row!.lastAttemptNote } : null, stale: w.stale, never: w.never,
    });
  }
  return { tags, health };
}

/** Health → Moods (A.7): corrections by direction, Claude's current published mood → the listener's, and the latest ten. */
export function correctionsHealth(list: MoodCorrection[], shown: RankedSong[], moods: Record<string, string>): DashCorrectionsHealth {
  const byKey = new Map<string, RankedSong>(), byVideo = new Map<string, RankedSong>();
  for (const s of shown) { if (!byKey.has(s.key)) byKey.set(s.key, s); if (!byVideo.has(s.videoId)) byVideo.set(s.videoId, s); }
  const dirs = new Map<string, number>();
  let unmatched = 0;
  const rows = list.map((c) => {
    const s = byKey.get(c.songKey) ?? byVideo.get(c.videoId);
    if (!s) unmatched++;
    const from = s ? moods[s.mood] ?? s.mood : null;
    if (from && from !== c.mood) dirs.set(`${from}\u0000${c.mood}`, (dirs.get(`${from}\u0000${c.mood}`) ?? 0) + 1);
    return { song: s?.song ?? null, film: s?.film ?? null, from, to: c.mood, at: c.correctedAt };
  });
  const overrules = [...dirs].map(([k, count]) => { const [from, to] = k.split('\u0000') as [string, string]; return { from, to, count }; })
    .sort((a, b) => b.count - a.count || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  return { stored: list.length, unmatched, overrules, latest: rows.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10) };
}

function languageHealth(store: Store, cfg: MusicConfig, language: string, ranked: string[], catalog: Set<string>, history: DashLanguageHealth['history'], tags: DashTagHealth[], corrections: DashCorrectionsHealth | null): DashLanguageHealth {
  const db = store.db;
  const channels = json(musicChannels(cfg, language).map((c) => c.id));
  const mirrored = (db.prepare('SELECT COUNT(*) AS n FROM music_videos WHERE channel_id IN (SELECT value FROM json_each(?))').get(channels) as { n: number }).n;
  const filmSongs = (db.prepare('SELECT COUNT(*) AS n FROM music_tags WHERE language = ? AND excluded_reason IS NULL AND tmdb_id IS NOT NULL').get(language) as { n: number }).n;
  const exclusions = (db.prepare(
    `SELECT CASE WHEN excluded_reason LIKE 'not_listed%' THEN 'not_listed' ELSE excluded_reason END AS reason, COUNT(*) AS count
     FROM music_tags WHERE language = ? AND excluded_reason IS NOT NULL GROUP BY 1 ORDER BY 2 DESC, 1`,
  ).all(language) as { reason: string; count: number }[]).map((r) => ({ reason: r.reason, count: r.count }));
  const tracklists = Object.fromEntries(
    (db.prepare('SELECT verification, COUNT(*) AS n FROM music_tracklists WHERE language = ? GROUP BY 1').all(language) as { verification: string; n: number }[]).map((r) => [r.verification, r.n]),
  );
  const pb = db.prepare(
    'SELECT COALESCE(SUM(available = 0), 0) AS removed, COALESCE(SUM(available = 1 AND playable_us = 0), 0) AS blocked FROM music_videos WHERE video_id IN (SELECT value FROM json_each(?))',
  ).get(json([...catalog])) as { removed: number; blocked: number };
  const views = db.prepare('SELECT MIN(views_checked_at) AS oldest, MAX(views_checked_at) AS newest FROM music_videos WHERE video_id IN (SELECT value FROM json_each(?))')
    .get(json(ranked)) as { oldest: string | null; newest: string | null };
  return {
    funnel: { mirrored, filmSongs, ranked: ranked.length, catalog: catalog.size },
    exclusions, tracklists, playback: { removed: pb.removed, blockedUs: pb.blocked }, views: { oldest: views.oldest, newest: views.newest }, history, tags, corrections,
  };
}

/**
 * `corrections` (mood-corrections-and-tag-moods.md A.3, A.5): given a language and the songs the page can play, keeps
 * the listener's corrections matched to them and returns them; they are applied to every song array sent. Absent (tests,
 * no user.db): no corrections, Health shows none.
 */
/** Milliseconds per named step, summed over repeats (performance-optimizations.md P0). */
export type Timings = Map<string, number>;

/** Runs `fn`, adding its time to `name` in `t`; with no `t`, just runs it. */
export function timed<T>(t: Timings | undefined, name: string, fn: () => T): T {
  if (!t) return fn();
  const start = performance.now();
  try {
    return fn();
  } finally {
    t.set(name, (t.get(name) ?? 0) + performance.now() - start);
  }
}

/** "a 12, b 3" from timings, largest first; steps under 1 ms left out. */
export function formatTimings(t: Timings): string {
  return [...t].filter(([, ms]) => ms >= 1).sort((a, b) => b[1] - a[1]).map(([k, ms]) => `${k} ${Math.round(ms)}`).join(', ');
}

export function dashboardData(store: Store, cfg: MusicConfig, now: string, o: { dailyBudgetUnits: number; corrections?: (language: string, playable: PlayableSong[]) => MoodCorrection[]; timings?: Timings }): DashboardData {
  const tm = <T>(name: string, fn: () => T): T => timed(o.timings, name, fn);
  const first = cfg.ranking.songsPerYear[0]!.from;
  const thisYear = Number(now.slice(0, 4));
  const perYear = (y: number, language: string) => songsForYear(cfg, y, language);
  const today = now.slice(0, 10);
  const home = homeRanges(Number(localDay(new Date(now)).slice(0, 4)), first); // the server's local year, as the Daily Mix day
  const cycleAll = tm('cycle', () => latestCycle(store));
  const cycle = freshCycle(cycleAll, now);
  const tagRefresh = tm('tags', () => tagRefreshRows(store));

  const languages = Object.keys(cfg.languages).map((language): DashLanguage => {
    const complete = tm('rankings', () => latestCompleteRankings<RankedSong>(store, language));
    const completeByYear = new Map(complete.map((r) => [r.year, r]));
    // Browse what the catalog uses; else the incomplete one.
    const shownByYear = tm('rankings', () => new Map(shownRankings<RankedSong>(store, language, first, thisYear, complete).map((y) => [y.year, y])));
    const credits = tm('credits', () => creditsIndex(store, language, [...shownByYear.values()].flatMap((y) => y.shown?.songs ?? [])));
    // Mood corrections: reconciled against the playable songs first (as favorites are), then applied everywhere below.
    const shownSongsAll = [...shownByYear.values()].flatMap((y) => y.shown?.songs ?? []);
    const correctionList = tm('corrections', () => o.corrections ? o.corrections(language, shownSongsAll.map((s) => ({ tmdbId: s.tmdbId, songKey: s.key, videoId: s.videoId }))) : null);
    const fixes = moodCorrections(correctionList ?? []);
    const cur = tm('views', () => currentViews(store, [...new Set([...shownByYear.values()].flatMap((y) => y.shown?.songs.map((s) => s.videoId) ?? []))]));
    const artists: Record<string, DashArtist> = {};
    const coverage = { songs: 0, withSingers: 0, withComposers: 0, kept: 0, keptWithSingers: 0, keptWithComposers: 0 };
    const credit = (a: { id: string; name: string }, year: number, role: 'sung' | 'composed', kept: boolean) => {
      const x = (artists[a.id] ??= { id: a.id, name: a.name, sung: 0, sungKept: 0, composed: 0, composedKept: 0, firstYear: year, lastYear: year });
      x[role]++;
      if (kept) x[role === 'sung' ? 'sungKept' : 'composedKept']++;
      x.firstYear = Math.min(x.firstYear, year);
      x.lastYear = Math.max(x.lastYear, year);
    };
    const years: DashYear[] = [];
    tm('songs', () => { for (let year = thisYear; year >= first; year--) {
      const { latest, shown } = shownByYear.get(year)!;
      const used = completeByYear.get(year);
      const topN = perYear(year, language);
      years.push({
        year, status: !latest ? 'pending' : latest.complete ? 'complete' : 'incomplete', version: latest?.version ?? null, catalogVersion: used?.version ?? null,
        createdAt: latest?.createdAt ?? null, topN,
        songs: (shown?.songs ?? []).map((s) => {
          const inWindow = s.releaseDate <= today && today < anniversary(s.releaseDate);
          const kept = !inWindow && s.releaseDate <= today && s.rank <= topN;
          const c = credits.get(s.key)!;
          coverage.songs++;
          if (c.singers.length) coverage.withSingers++;
          if (c.composers.length) coverage.withComposers++;
          if (kept) {
            coverage.kept++;
            if (c.singers.length) coverage.keptWithSingers++;
            if (c.composers.length) coverage.keptWithComposers++;
          }
          for (const a of c.singers) credit(a, year, 'sung', kept);
          for (const a of c.composers) credit(a, year, 'composed', kept);
          for (const a of c.lyricists) artists[a.id] ??= { id: a.id, name: a.name, sung: 0, sungKept: 0, composed: 0, composedKept: 0, firstYear: year, lastYear: year };
          const m = correctedMood(s, cfg.moods, fixes);
          return {
            rank: s.rank, songKey: s.key, song: s.song, film: s.film, tmdbId: s.tmdbId, releaseDate: s.releaseDate, mood: s.mood,
            playlist: m.mood ?? s.mood, claudeMood: m.claudeMood ?? s.mood, corrected: m.corrected, views: overlaid(cur, s.videoId, s.views, shown?.createdAt),
            videoId: s.videoId, kind: s.kind, kept, inWindow,
            singers: c.singers.map((a) => a.id), composers: c.composers.map((a) => a.id), lyricists: c.lyricists.map((a) => a.id), creditSource: c.source,
          };
        }),
      });
    } });
    const catalog = tm('catalog', () => {
      const built = buildCatalog({
        now, collections: cfg.collections.filter((c) => c.language === language), moods: cfg.moods, songsPerYear: perYear,
        thisYear: { minViewsPerDay: cfg.ranking.thisYearMinViewsPerDay, minAgeDays: cfg.ranking.thisYearMinAgeDays, size: cfg.ranking.thisYearSize },
        rankings: complete.map((r) => ({ language, year: r.year, version: r.version, createdAt: r.createdAt, songs: r.songs })),
        corrections: { [language]: fixes },
      });
      // Membership comes from the snapshots (built above); only the shown counts are current.
      return { ...built, collections: built.collections.map((c) => ({ ...c, songs: c.songs.map((s) => ({ ...s, views: overlaid(cur, s.videoId, s.views, completeByYear.get(s.year)?.createdAt) })) })) };
    });
    const songsPerYear = (cfg.languages[language]?.songsPerYear ?? cfg.ranking.songsPerYear).map((x) => ({ from: x.from, songs: x.songs }));
    const inCatalog = new Set(catalog.collections.flatMap((c) => c.songs.map((s) => s.videoId)));
    const ranked = [...new Set(complete.flatMap((r) => r.songs.map((s) => s.videoId)))];
    // Shown songs in page order (newest year first, ranking order), straight from the rankings: before the view overlay.
    const shownSongs: NewAlbumSong[] = [...shownByYear].flatMap(([year, y]) => (y.shown?.songs ?? []).map((s) => ({ ...s, year })));
    const history = tm('history', () => viewHistory(store, new Set([...inCatalog, ...shownSongs.map((s) => s.videoId)]), now));
    const thisYearSongs = catalog.collections.find((c) => c.kind === 'this_year')?.songs ?? [];
    const { hits, newHitsOrder, trend, weeks } = tm('charts', () => {
      const hits = newHits(thisYearSongs, history, cycle, now);
      // The whole This Year list in New hits order: songs with a weekly gain first, by gain; the rest by views per day.
      const byGain = newHits(thisYearSongs, history, cycle, now, Infinity).songs.map((x) => x.videoId);
      const newHitsOrder = [...new Set([...byGain, ...newHits(thisYearSongs, new Map(), null, now, Infinity).songs.map((x) => x.videoId)])];
      return { hits, newHitsOrder, trend: trending(history, inCatalog, cycle), weeks: weekGains(history, history.keys(), cycle) };
    });
    const shownAll = shownSongsAll;
    const shownKeys = { keys: new Set(shownAll.map((s) => s.key)), videos: new Set(shownAll.map((s) => s.videoId)) };
    const tagged = tm('tags', () => languageTags(store, cfg, language, shownKeys, tagRefresh, now));
    const read = cycleAll ? [...inCatalog].filter((id) => history.get(id)?.some((r) => r.checkedOn === cycleAll)).length : 0;
    const albums = tm('albums', () => newAlbums(shownSongs, history, cycle, now).map((a) => a.key));
    const health = tm('health', () => languageHealth(store, cfg, language, ranked, inCatalog, {
      cycle: cycleAll, fresh: cycle !== null, read, of: inCatalog.size, trending: trend?.songs.length ?? 0, newHits: hits.basis === 'week' ? hits.songs.length : 0, newHitsBasis: hits.basis,
    }, tagged.health, correctionList ? correctionsHealth(correctionList, shownAll, cfg.moods) : null));
    return {
      language, years, collections: catalog.collections, artists, songsPerYear, coverage,
      newHits: hits,
      trending: trend,
      newHitsOrder,
      weeks,
      home,
      newAlbums: albums,
      tags: tagged.tags,
      health,
    };
  });

  tm('preview', () => { for (const p of cfg.dashboard.previewLanguages) if (!(p in cfg.languages)) languages.push(previewLanguage(cfg, p, now, home)); });

  const day = quotaDay(now);
  const reserve = sportsReserveAt(cfg, now);
  const override = cfg.budget.sportsReserveOverride;
  return tm('summary', () => ({
    generatedAt: now, thisYear: { minViewsPerDay: cfg.ranking.thisYearMinViewsPerDay, minAgeDays: cfg.ranking.thisYearMinAgeDays, size: cfg.ranking.thisYearSize },
    moods: cfg.moods,
    languages,
    problems: problems(store, now),
    health: { weekly: Object.keys(cfg.languages).map((language) => ({ language, ...lastWeekly(store, language) })), mirror: mirrorHealth(store, cfg) },
    quota: {
      day, used: unitsUsedOn(store, day).total, limit: o.dailyBudgetUnits - reserve, budget: o.dailyBudgetUnits, reserve,
      reserveUntil: override && now < override.until ? override.until : null,
    },
  }));
}

/** Music runs started in the last `PROBLEM_DAYS` days whose status is not `ok` (unfinished: no status), newest first. */
function problems(store: Store, now: string): DashProblem[] {
  const since = new Date(Date.parse(now) - PROBLEM_DAYS * DAY_MS).toISOString();
  const rows = store.db.prepare(
    `SELECT step, language, year, started_at, finished_at, status, youtube_units FROM music_runs
     WHERE started_at >= ? AND (status IS NULL OR status <> 'ok') ORDER BY started_at DESC LIMIT 100`,
  ).all(since) as { step: string; language: string | null; year: number | null; started_at: string; finished_at: string | null; status: string | null; youtube_units: number }[];
  return rows.map((r) => ({ step: r.step, language: r.language, year: r.year, startedAt: r.started_at, finishedAt: r.finished_at, status: r.status, youtubeUnits: r.youtube_units }));
}

/** `pnpm music weekly` records one run whose language is the comma-separated list it covered. */
function lastWeekly(store: Store, language: string): { startedAt: string | null; finishedAt: string | null; status: string | null } {
  const r = store.db.prepare(
    `SELECT started_at, finished_at, status FROM music_runs WHERE step = 'weekly' AND (',' || COALESCE(language, '') || ',') LIKE ('%,' || ? || ',%')
     ORDER BY started_at DESC LIMIT 1`,
  ).get(language) as { started_at: string; finished_at: string | null; status: string | null } | undefined;
  return { startedAt: r?.started_at ?? null, finishedAt: r?.finished_at ?? null, status: r?.status ?? null };
}

function mirrorHealth(store: Store, cfg: MusicConfig): DashboardData['health']['mirror'] {
  const r = store.db.prepare(
    `SELECT COUNT(*) AS lists, COALESCE(SUM(completed_at IS NULL OR phase <> 'done'), 0) AS unfinished, MIN(completed_at) AS oldest, MAX(completed_at) AS newest
     FROM music_mirror_progress WHERE channel_id IN (SELECT value FROM json_each(?))`,
  ).get(json(musicChannels(cfg).map((c) => c.id))) as { lists: number; unfinished: number; oldest: string | null; newest: string | null };
  return { lists: r.lists, unfinished: r.unfinished, oldestComplete: r.oldest, newestComplete: r.newest };
}

const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dashboard.html');
const ICONS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'icons');
const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const MOVIEZ_PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'moviez', 'moviez.html');

// ---- The page's files (p4a-module-split.md): the shell (dashboard.html) and these, under /assets/<page version>/ ----

/** The stylesheets, in cascade order (§3): the shell links them in this order. */
export const PAGE_CSS = ['tokens.css', 'sizes.css', 'base.css', 'ui/chip.css', 'ui/box.css', 'ui/row.css', 'ui/tile.css', 'ui/menu.css', 'ui/nav.css', 'ui/gate.css', 'shell.css', 'pages.css', 'ui/player.css', 'narrow.css', 'phone.css', 'home-people.css'] as const;
/** The modules (§4); main.js starts the page. Each is preloaded from the shell, so the import graph downloads in one round. */
export const PAGE_MODULES = [
  'ui/html.js', 'ui/icons.js', 'ui/chip.js', 'ui/box.js', 'ui/row.js', 'ui/tile.js', 'ui/menu.js', 'ui/screen.js', 'ui/apps.js', 'ui/signin.js', 'util.js', 'state.js', 'songrow.js', 'core/mood.js', 'core/person.js', 'core/listener.js', 'core/listen.js', 'core/history.js', 'core/charts.js',
  'core/copy.js', 'stored.js', 'data.js', 'router.js', 'lists.js', 'pages/mixer.js', 'pages/search.js', 'pages/history.js', 'pages/albums.js', 'favorites.js',
  'pages/home.js', 'pages/artists.js', 'pages/charts.js', 'pages/health.js', 'menu.js', 'player.js', 'player-phone.js', 'events.js',
  'layout.js', 'remote.js', 'pages/people.js', 'signin.js', 'main.js',
] as const;
/** Moviez's frame (kapps-paths.md §4): its stylesheets and modules, shared parts only plus its own folder. Served under
 *  the same /assets/<page version>/ route; the one version covers both shells and every file. */
export const MOVIEZ_CSS = ['tokens.css', 'sizes.css', 'base.css', 'ui/box.css', 'ui/nav.css', 'ui/gate.css', 'moviez/moviez.css'] as const;
export const MOVIEZ_MODULES = ['ui/html.js', 'ui/icons.js', 'ui/box.js', 'ui/screen.js', 'ui/apps.js', 'ui/signin.js', 'moviez/main.js'] as const;
/** Only these names are served from /assets/; the URL never names a path on disk (§1 Security). */
export const PAGE_FILES: readonly string[] = [...new Set<string>([...PAGE_CSS, ...PAGE_MODULES, ...MOVIEZ_CSS, ...MOVIEZ_MODULES])];

// ---- The apps of KAPZ (kapps-paths.md): each at /<id>/; / forwards to the last one used on this device ----

/** The app ids, in the order of web/ui/apps.js's APPS (a test keeps the two equal). The forward page accepts only these. */
export const KAPPS = ['muzic', 'moviez'] as const;
/** Where the forward page reads the last app; web/ui/apps.js writes it. */
const LAST_APP_KEY = 'kapps.app';
/** The page at /: no catalog, no identity. A hash means an old Muzic link (only Muzic ever lived at /), so it goes to
 *  Muzic; a bare / goes to the last app on this device, Muzic when there is none. The query (?screen=tv) is kept. */
export const FORWARD_PAGE = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>KAPZ</title><meta name="theme-color" content="#0E0F13"><link rel="manifest" href="/manifest.webmanifest">
<style>html{background:#0E0F13}</style>
<script>(function () {
  var apps = ${JSON.stringify(KAPPS)}, app = apps[0];
  if (!location.hash) { try { var l = localStorage.getItem('${LAST_APP_KEY}'); if (apps.indexOf(l) >= 0) app = l; } catch (e) { /* storage off: the first app */ } }
  location.replace('/' + app + '/' + location.search + location.hash);
})();</script>
</head><body></body></html>
`;

// ---- Home-screen install (dashboard-install.md §3): the manifest and icons, read-only and the same for everyone ----

/** The web app manifest: full screen from the home screen, dark like the page. */
export const MANIFEST = {
  name: 'KAPZ', // the install's name, for the whole platform (kapps-paths.md §4); the tab title stays the app's own
  short_name: 'KAPZ',
  start_url: '/', // where it opens follows dashboard-home.md §9 (§3.6)
  scope: '/',
  display: 'standalone',
  background_color: '#0E0F13',
  theme_color: '#0E0F13',
  icons: [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
} as const;

/** Only these files are served from icons/; the URL never names a path on disk. */
export const ICON_FILES: ReadonlySet<string> = new Set(['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'favicon-32.png']);

/** The install files for a request path, or null when the path is not one of them. */
export function installAsset(pathname: string): { type: string; cache: string; body: () => Buffer | string } | null {
  if (pathname === '/manifest.webmanifest') {
    return { type: 'application/manifest+json', cache: 'no-cache', body: () => JSON.stringify(MANIFEST) };
  }
  const file = /^\/icons\/([a-z0-9-]+\.png)$/.exec(pathname)?.[1];
  if (file && ICON_FILES.has(file)) {
    return { type: 'image/png', cache: 'public, max-age=604800', body: () => fs.readFileSync(path.join(ICONS, file)) };
  }
  if (pathname === '/favicon.ico') return installAsset('/icons/favicon-32.png'); // browsers ask for it unprompted
  return null;
}

/**
 * A film's synopsis for the Now playing column (/api/film?id=<tmdbId>): read from TMDB on first request and kept in
 * memory for the life of the server, never written to the database. No token, or TMDB failing, answers an empty
 * overview so the page simply leaves the section out.
 */
export function filmOverviews(tmdb: Transport | null, log: (line: string) => void): (id: number) => Promise<string> {
  const cache = new Map<number, Promise<string>>();
  return (id) => {
    if (!tmdb) return Promise.resolve('');
    let p = cache.get(id);
    if (!p) {
      p = fetchOverview(tmdb, id).catch((err: Error) => {
        log(`dashboard: TMDB overview for ${id} failed (${err.message})`);
        cache.delete(id); // try again on a later request
        return '';
      });
      cache.set(id, p);
    }
    return p;
  };
}

// ---- Listener data: favorites and the Daily Mix (dashboard-home.md §5, §6), from the dashboard's own store ----------

/** What one language's pages need from user.db. */
export interface DashUser {
  /** Every stored favorite, newest first; the page hides one whose song no longer plays. */
  favorites: Omit<Favorite, 'language'>[];
  /** Today's mix (server's local date), frozen once made; null when nothing could be made or stored. */
  dailyMix: { date: string; songs: Omit<MixEntry, 'position'>[] } | null;
  /** Recent queues, newest first, at most 12 (listener-data.md §4.4). */
  recent: Omit<RecentQueue, 'language'>[];
  /** Plays of the last PLAYS_SENT_DAYS days, newest first; the page cuts to its local 7-day window (§9.1). */
  plays: Omit<Play, 'language'>[];
}

/** Number of top songs per mood in All-time hits (Home) and the Daily Mix's all-time pool. */
export const ALL_TIME_PER_MOOD = 50;

/**
 * What one language's per-person data needs from a catalog (performance-optimizations.md P1): the Daily Mix's New hits
 * and all-time pools, and every playable song by `tmdbId\u0000songKey` for the favorites pool. Small next to the
 * catalog, so the catalog worker sends this to the main thread instead of the catalog itself.
 */
export interface KitLanguage { language: string; newHits: MixSong[]; allTime: MixSong[]; byKey: Map<string, MixSong> }
/** Every language's kit, Claude's published mood per `language|songKey` (for /api/mood), and the catalog's clock. */
export interface PersonKit { generatedAt: string; languages: KitLanguage[]; claudeMoods: Map<string, string> }

/** A language's kit (§5.1): the songs the dashboard plays now. */
export function mixKit(L: DashLanguage): KitLanguage {
  const byVideo = new Map<string, DashSong>(), byKey = new Map<string, MixSong>();
  const mix = (s: DashSong): MixSong => ({ tmdbId: s.tmdbId, songKey: s.songKey, videoId: s.videoId, film: s.film, views: s.views });
  for (const y of L.years) for (const s of y.songs) {
    if (!byVideo.has(s.videoId)) byVideo.set(s.videoId, s);
    const k = `${s.tmdbId}\u0000${s.songKey}`;
    if (!byKey.has(k)) byKey.set(k, mix(s));
  }
  const songsOf = (c: CatalogCollection) => [...new Map(c.songs.map((x) => [x.videoId, byVideo.get(x.videoId)])).values()].filter((x): x is DashSong => !!x);
  const thisYear = L.collections.find((c) => c.kind === 'this_year');
  const allTime = L.collections.filter((c) => c.kind === 'mood')
    .flatMap((c) => songsOf(c).sort((a, b) => b.views - a.views || a.songKey.localeCompare(b.songKey)).slice(0, ALL_TIME_PER_MOOD));
  return { language: L.language, newHits: thisYear ? songsOf(thisYear).map(mix) : [], allTime: allTime.map(mix), byKey };
}

/** The kit of a whole catalog. */
export function personKit(data: DashboardData): PersonKit {
  const claudeMoods = new Map<string, string>();
  for (const L of data.languages) for (const y of L.years) for (const s of y.songs) claudeMoods.set(`${L.language}|${s.songKey}`, s.claudeMood);
  return { generatedAt: data.generatedAt, languages: data.languages.map(mixKit), claudeMoods };
}

/** The three Daily Mix pools for a language, from the songs the dashboard plays now (§5.1). */
export function mixPools(L: DashLanguage | KitLanguage, favorites: Omit<Favorite, 'language'>[]): { newHits: MixSong[]; favorites: MixSong[]; allTime: MixSong[] } {
  const k = 'byKey' in L ? L : mixKit(L);
  return { newHits: k.newHits, favorites: favorites.map((f) => k.byKey.get(`${f.tmdbId}\u0000${f.songKey}`)).filter((x): x is MixSong => !!x), allTime: k.allTime };
}

/**
 * One person's favorites, Recent, plays and today's Daily Mix for every language (sharing-phase-3-per-person.md §5).
 * Everyone's favorites are kept matched to the catalog once per catalog, before it is served (P1), not here. The mix is
 * made the first time that person asks on a day, from their yesterday's mix and today's pools (their favorites), and
 * stored in one transaction; later requests, from any of their devices, read the stored copy, even after the weekly run
 * changes the catalog that day. `at` (default the kit's clock) dates the plays window. Throws for an unknown or removed
 * person.
 */
export function userData(user: UserStore, personId: string, kit: PersonKit, today: string, random?: () => number, timings?: Timings, at = kit.generatedAt): Record<string, DashUser> {
  const tm = <T>(name: string, fn: () => T): T => timed(timings, name, fn);
  const out: Record<string, DashUser> = {};
  const playsSince = new Date(Date.parse(at) - PLAYS_SENT_DAYS * 86_400_000).toISOString();
  const mine = user.of(personId);
  for (const L of kit.languages) {
    const favorites = tm('reads', () => mine.favorites(L.language).map(({ language: _l, ...f }) => f));
    let mix = tm('reads', () => mine.dailyMix(L.language, today));
    if (!mix) {
      mix = tm('mix', () => {
        const yesterday = new Set((mine.dailyMix(L.language, addDays(today, -1)) ?? []).map((e) => e.songKey));
        const made = makeDailyMix({ ...mixPools(L, favorites), yesterday, random });
        return made.length ? mine.saveDailyMix(L.language, today, made).entries : null;
      });
    }
    out[L.language] = tm('reads', () => ({
      favorites, dailyMix: mix ? { date: today, songs: mix.map(({ position: _p, ...e }) => e) } : null,
      recent: mine.recent(L.language).map(({ language: _l, ...r }) => r),
      plays: mine.plays(L.language, playsSince).map(({ language: _l, ...p }) => p),
    }));
  }
  return out;
}

// ---- Writes: favorites over HTTP, checked against cross-site requests (§6.3) ---------------------------------------

/**
 * Writes are accepted only with a JSON body and an Origin on the allowlist, so another web page open in the same browser
 * cannot post to the dashboard. The allowlist is the local address and the configured Tailscale origin (through
 * `tailscale serve` the phone's Origin is the tailnet hostname); never taken from the request.
 */
export function allowedOrigins(port: number, extra: (string | undefined)[]): Set<string> {
  const out = new Set([`http://localhost:${port}`, `http://127.0.0.1:${port}`]);
  for (const o of extra) if (o) out.add(new URL(o).origin);
  return out;
}

export type WriteRequest = { method: string; contentType: string | undefined; origin: string | undefined; body: string };
export type WriteRefusal = { ok: false; status: number; error: string };

/** Who a listener write must name (sharing-phase-3-per-person.md §5.1): the session's person. */
export type WriteGate = { origins: Set<string>; languages: string[]; person?: string };

/**
 * The checks every listener-data write shares (listener-data.md §4.3): an allowed method, an Origin on the allowlist,
 * a JSON content type, JSON that parses to an object, and a configured language. Returns the parsed body.
 *
 * With `person` (every listener route passes the session's), the body must carry `as`: the person the page loaded
 * with (sharing-phase-3-per-person.md §5.1). A different one is `409 person changed`; none (a page from before Phase 3)
 * is `409 reload`. `as` never chooses whose data is written: it only refuses a mismatch. 409 is temporary to every page,
 * old ones included, so plays wait in the outbox and nothing is lost.
 */
export function checkWriteRequest(
  req: WriteRequest,
  o: WriteGate & { methods: readonly string[] },
): { ok: true; body: Record<string, unknown>; language: string } | WriteRefusal {
  if (!o.methods.includes(req.method)) return { ok: false, status: 405, error: 'method not allowed' };
  if (!req.origin || !o.origins.has(req.origin)) return { ok: false, status: 403, error: 'origin not allowed' };
  if (!/^application\/json(\s*;|$)/i.test(req.contentType ?? '')) return { ok: false, status: 415, error: 'JSON only' };
  let b: unknown;
  try { b = JSON.parse(req.body); } catch { return { ok: false, status: 400, error: 'bad JSON' }; }
  const body = (b && typeof b === 'object' && !Array.isArray(b) ? b : {}) as Record<string, unknown>;
  if (o.person !== undefined) {
    if (typeof body.as !== 'string' || !body.as) return { ok: false, status: 409, error: 'reload' };
    if (body.as !== o.person) return { ok: false, status: 409, error: 'person changed' };
  }
  const language = typeof body.language === 'string' ? body.language : '';
  if (!o.languages.includes(language)) return { ok: false, status: 400, error: 'unknown language' };
  return { ok: true, body, language };
}

/** A song's identity as favorites, mood corrections and plays carry it; null with the reason when it is not valid. */
function checkSong(x: Record<string, unknown>, needVideo: boolean): { tmdbId: number; songKey: string; videoId: string } | { error: string } {
  const tmdbId = Number(x.tmdbId), songKey = typeof x.songKey === 'string' ? x.songKey : '', videoId = typeof x.videoId === 'string' ? x.videoId : '';
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) return { error: 'bad tmdbId' };
  if (!songKey || songKey.length > 400 || !songKey.startsWith(`${tmdbId}|`)) return { error: 'bad songKey' };
  if (needVideo && !VIDEO_ID.test(videoId)) return { error: 'bad videoId' };
  return { tmdbId, songKey, videoId };
}
const VIDEO_ID = /^[\w-]{6,20}$/;

export type FavoriteWrite = { op: 'add' | 'remove'; language: string; tmdbId: number; songKey: string; videoId: string };

/** Validate a favorites write. Returns the write, or an error status and message. */
export function checkFavoriteWrite(
  req: WriteRequest,
  o: WriteGate,
): { ok: true; write: FavoriteWrite } | WriteRefusal {
  const c = checkWriteRequest(req, { ...o, methods: ['POST', 'DELETE'] });
  if (!c.ok) return c;
  const s = checkSong(c.body, req.method === 'POST');
  if ('error' in s) return { ok: false, status: 400, error: s.error };
  return { ok: true, write: { op: req.method === 'POST' ? 'add' : 'remove', language: c.language, ...s } };
}

/** Recipe kinds the page makes (listener-data.md §5.4). `mix` and `history` are never kept in Recent. */
export const RECIPE_KINDS: ReadonlySet<string> = new Set(['listen', 'year', 'artist', 'album', 'search', 'chart', 'era', 'home', 'fav', 'mix', 'history']);
const NOT_RECENT: ReadonlySet<string> = new Set(['mix', 'history']);
const RECIPE_MAX_BYTES = 1024;

export type RecentWrite = { language: string; recipe: Record<string, unknown>; label: string; color: string; shuffle: boolean };

/**
 * Validate a Recent write (§4.3): the shared checks, then a recipe of a known kind other than `mix` and `history`, for
 * the same language, with only flat values (string, number, boolean, null), at most 1 KB as JSON; a label of 1–200
 * characters and a `#RRGGBB` colour.
 */
export function checkRecentWrite(req: WriteRequest, o: WriteGate): { ok: true; write: RecentWrite } | WriteRefusal {
  const c = checkWriteRequest(req, { ...o, methods: ['POST'] });
  if (!c.ok) return c;
  const bad = (error: string): WriteRefusal => ({ ok: false, status: 400, error });
  const r = c.body.recipe;
  if (!r || typeof r !== 'object' || Array.isArray(r)) return bad('bad recipe');
  const recipe = r as Record<string, unknown>;
  if (typeof recipe.kind !== 'string' || !RECIPE_KINDS.has(recipe.kind)) return bad('unknown recipe kind');
  if (NOT_RECENT.has(recipe.kind)) return bad('not kept in Recent');
  if (recipe.lang !== c.language) return bad('recipe language differs');
  if (!Object.values(recipe).every((v) => v === null || ['string', 'number', 'boolean'].includes(typeof v))) return bad('nested recipe value');
  if (Buffer.byteLength(JSON.stringify(recipe), 'utf8') > RECIPE_MAX_BYTES) return bad('recipe too large');
  const label = c.body.label, color = c.body.color;
  if (typeof label !== 'string' || label.length < 1 || label.length > 200) return bad('bad label');
  if (typeof color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(color)) return bad('bad colour');
  return { ok: true, write: { language: c.language, recipe, label, color, shuffle: c.body.shuffle === true } };
}

/** Plays per POST (§4.3); the page batches by count and size (§5.3). */
export const PLAYS_PER_POST = 40;
/** The longest a play is credited: a song looping for an hour (§6). */
export const MAX_HEARD_S = 3600;
const FUTURE_SLACK_MS = 5 * 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PlaysWrite = { language: string; accepted: Play[]; rejected: { playId: string | null; reason: string }[] };

/**
 * Validate a plays write (§4.3). The envelope (the shared checks, a `plays` array of 1–40) fails the whole request;
 * then each play is checked on its own, so one bad play never fails the others. `heardS` over an hour is clamped, a
 * `playedAt` more than 5 minutes ahead is clamped to `now`, one past the 90-day retention is rejected. A late play is
 * kept with its real time.
 */
export function checkPlaysWrite(req: WriteRequest, o: WriteGate, now: string): { ok: true; write: PlaysWrite } | WriteRefusal {
  const c = checkWriteRequest(req, { ...o, methods: ['POST'] });
  if (!c.ok) return c;
  const list = c.body.plays;
  if (!Array.isArray(list) || list.length < 1 || list.length > PLAYS_PER_POST) return { ok: false, status: 400, error: `plays must be 1–${PLAYS_PER_POST}` };
  const nowMs = Date.parse(now), oldest = Date.parse(playsCutoff(now));
  const accepted: Play[] = [], rejected: PlaysWrite['rejected'] = [];
  for (const item of list) {
    const x = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const playId = typeof x.playId === 'string' ? x.playId : null;
    const reject = (reason: string) => rejected.push({ playId, reason });
    if (!playId || !UUID.test(playId)) { reject('bad playId'); continue; }
    const s = checkSong(x, true);
    if ('error' in s) { reject(s.error); continue; }
    const heard = x.heardS;
    if (typeof heard !== 'number' || !Number.isInteger(heard) || heard < 1) { reject('bad heardS'); continue; }
    const at = typeof x.playedAt === 'string' ? Date.parse(x.playedAt) : NaN;
    if (!Number.isFinite(at)) { reject('bad playedAt'); continue; }
    if (at < oldest) { reject('past retention'); continue; }
    accepted.push({
      playId: playId.toLowerCase(), language: c.language, ...s,
      playedAt: new Date(at > nowMs + FUTURE_SLACK_MS ? nowMs : at).toISOString(),
      heardS: Math.min(heard, MAX_HEARD_S),
    });
  }
  return { ok: true, write: { language: c.language, accepted, rejected } };
}

export type MoodWrite = { op: 'set' | 'reset'; language: string; tmdbId: number; songKey: string; videoId: string; mood: string | null };

/**
 * Validate a mood correction write (mood-corrections-and-tag-moods.md A.6): the favorites checks (JSON only, an allowed
 * Origin, a configured language, valid IDs), plus, for POST, a mood from the published set. DELETE goes back to
 * Claude's choice.
 */
export function checkMoodWrite(
  req: WriteRequest,
  o: { origins: Set<string>; languages: string[]; moods: string[] },
): { ok: true; write: MoodWrite } | WriteRefusal {
  const c = checkFavoriteWrite(req, o);
  if (!c.ok) return c;
  const { language, tmdbId, songKey, videoId } = c.write;
  if (videoId && !/^[\w-]{6,20}$/.test(videoId)) return { ok: false, status: 400, error: 'bad videoId' };
  if (c.write.op === 'remove') return { ok: true, write: { op: 'reset', language, tmdbId, songKey, videoId, mood: null } };
  const mood = (JSON.parse(req.body) as Record<string, unknown>).mood;
  if (typeof mood !== 'string' || !o.moods.includes(mood)) return { ok: false, status: 400, error: 'bad mood' };
  return { ok: true, write: { op: 'set', language, tmdbId, songKey, videoId, mood } };
}

/** Body caps per route (§4.3): favorites, mood and Recent 8 KB; plays 32 KB (the page batches under 24 KB). */
export const MAX_BODY = 8 * 1024;
export const MAX_PLAYS_BODY = 32 * 1024;
export class BodyTooLarge extends Error {}
/** Reads a request body up to `cap` bytes. Past it the rest is drained unread and the read fails with BodyTooLarge (a 413). */
function readBody(req: http.IncomingMessage, cap = MAX_BODY): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > cap * 16) { req.destroy(); return; } // not a page: stop reading
      if (size <= cap) parts.push(c);
    });
    req.on('end', () => (size > cap ? reject(new BodyTooLarge('body too large')) : resolve(Buffer.concat(parts).toString('utf8'))));
    req.on('error', reject);
    req.on('close', () => { if (size > cap * 16) reject(new BodyTooLarge('body too large')); });
  });
}

/** Open user.db for the server. A store that will not open leaves favorites empty; the page still loads. */
export function openUserStore(file: string, backupDir: string | null, log: (line: string) => void, now?: () => Date): UserStore | null {
  try {
    const user = new UserStore(file, { backupDir, log, now });
    try {
      const b = user.backup();
      if (b) log(`dashboard: backed up user.db to ${b}`);
    } catch (err) {
      log(`dashboard: user.db backup failed (${(err as Error).message})`);
    }
    try {
      const n = user.trimPlays(new Date().toISOString()); // a quiet month still trims (§4.2)
      if (n) log(`dashboard: trimmed ${n} plays older than the 90-day log`);
    } catch (err) {
      log(`dashboard: plays trim failed (${(err as Error).message})`);
    }
    return user;
  } catch (err) {
    log(`dashboard: user.db unavailable (${(err as Error).message}); nobody can sign in until it opens`);
    return null;
  }
}

// ---- Fit for a public link (sharing-and-profiles.md §5) ------------------------------------------------------------

/**
 * Sent with every answer (§5.3). Scripts and styles come from this server ('self', /assets/) or inline (the shell's recovery
 * handler, style attributes), so the policy's value is in naming the
 * only outside hosts: the YouTube player, its thumbnails and Google Fonts. The referrer policy is the browser default,
 * stated: the YouTube embed refuses to play without the page's origin as referrer.
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'content-security-policy': [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://www.youtube.com https://s.ytimg.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: https://i.ytimg.com",
    "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
    "connect-src 'self'",
    "media-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

/** Answers smaller than this go uncompressed: not worth the CPU. */
const COMPRESS_MIN_BYTES = 1024;

/** The encoding to answer with, from the request's Accept-Encoding: Brotli, then gzip, else none. */
export function pickEncoding(accept: string | undefined): 'br' | 'gzip' | null {
  const offered = new Map((accept ?? '').split(',').map((part) => {
    const [name, ...params] = part.trim().toLowerCase().split(';');
    const q = params.map((x) => /^\s*q=([\d.]+)/.exec(x)?.[1]).find(Boolean);
    return [name!.trim(), q === undefined ? 1 : Number(q)] as const;
  }));
  const ok = (n: string) => (offered.get(n) ?? offered.get('*') ?? 0) > 0;
  return ok('br') ? 'br' : ok('gzip') ? 'gzip' : null;
}

/** The body as sent: compressed when it is big enough and the client accepts it. Brotli at quality 5: the 7 MB
 *  catalog compresses in well under a second, about as small as gzip at its best. */
export function encodeBody(body: string | Buffer, accept: string | undefined): { body: Buffer; encoding: 'br' | 'gzip' | null } {
  const raw = typeof body === 'string' ? Buffer.from(body) : body;
  const enc = raw.length < COMPRESS_MIN_BYTES ? null : pickEncoding(accept);
  if (enc === 'br') return { body: zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }), encoding: 'br' };
  if (enc === 'gzip') return { body: zlib.gzipSync(raw, { level: 6 }), encoding: 'gzip' };
  return { body: raw, encoding: null };
}

/**
 * The catalog's version (§5.1): a hash of everything /api/data sends except its clock and the listener's own data.
 * The page sends it back as `?have=`; while it matches, the answer carries only the listener's data and the clock, a few
 * KB instead of the whole catalog. It changes when the catalog does (a weekly run, a mood correction, a new day's
 * windows, Health's quota line).
 */
export function catalogTag(data: DashboardData): string {
  return createHash('sha256').update(JSON.stringify({ ...data, generatedAt: '' })).digest('base64url').slice(0, 22);
}

/** Where the shell names its version (in every asset address); the server writes it in when serving. */
const PAGE_VERSION_MARK = '__MZ_PAGE_VERSION__';
/** Where the shell's identity block goes, written per request (p2-instant-open.md slice 1). */
const IDENTITY_MARK = '<!--mz:me-->';
/** Who the page is for, as the page answer says it (p2-instant-open.md slice 1): a person, signed out, or unknown (the
 *  server cannot tell: sign-in unavailable, an error, an invite link). The page asks /api/me only when unknown. */
export type PageIdentity = { person: { id: string; role: string } } | { person: null } | { unknown: true };
/** The identity as a JSON data block the browser does not run; `<` is escaped so no value can end the element. */
export function identityBlock(id: PageIdentity): string {
  return `<script id="mz-me" type="application/json">${JSON.stringify(id).replace(/</g, '\\u003c')}</script>`;
}
/** The shell with this request's identity written in; a shell without the mark (tests) is served as it is. */
export function pageWithIdentity(body: Buffer, id: PageIdentity): Buffer {
  const text = body.toString('utf8');
  return text.includes(IDENTITY_MARK) ? Buffer.from(text.replace(IDENTITY_MARK, identityBlock(id))) : body;
}
/** Where the shell's stylesheet and module preload links go, written from PAGE_FILES. */
const ASSETS_MARK = '<!--mz:assets-->';
/** One served file of the set, compressed up front in production (§1: once at start). */
interface PageFile { type: string; raw: Buffer; br?: Buffer; gzip?: Buffer }
/** The page as served (p4a-module-split.md §1, §6): the shell with its version and links written in, and the files under
 *  /assets/<version>/. The version is a hash over every file, the shell included: any edit makes every address new. */
export interface PageSet { body: Buffer; moviez: Buffer; version: string; files: ReadonlyMap<string, PageFile> }
const typeOf = (name: string) => (name.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8');
/** The shell as served and its version. A shell without the marks (tests) is served as it is. */
export function versionedPage(shell: Buffer, files: ReadonlyMap<string, Buffer> = new Map(), moviez: Buffer = Buffer.alloc(0)): { body: Buffer; moviez: Buffer; version: string } {
  const h = createHash('sha256').update(shell).update('\0moviez\0').update(moviez);
  for (const [name, b] of files) h.update(`\0${name}\0`).update(b);
  const version = h.digest('base64url').slice(0, 12);
  const write = (b: Buffer, css: readonly string[], modules: readonly string[]) => {
    const links = [...css.map((n) => `<link rel="stylesheet" href="/assets/${version}/${n}">`),
      ...modules.map((n) => `<link rel="modulepreload" href="/assets/${version}/${n}">`)].join('\n');
    const text = b.toString('utf8');
    if (!text.includes(PAGE_VERSION_MARK) && !text.includes(ASSETS_MARK)) return b;
    return Buffer.from(text.replace(ASSETS_MARK, links).replaceAll(PAGE_VERSION_MARK, version));
  };
  return { body: write(shell, PAGE_CSS, PAGE_MODULES), moviez: write(moviez, MOVIEZ_CSS, MOVIEZ_MODULES), version };
}
/** Read the shell and every listed file; `compress` (production) compresses each file once, here. */
export function readPageSet(shellFile: string, webDir: string, compress: boolean, moviezFile: string = MOVIEZ_PAGE): PageSet {
  const raw = new Map(PAGE_FILES.map((n) => [n, fs.readFileSync(path.join(webDir, n))] as const));
  const { body, moviez, version } = versionedPage(fs.readFileSync(shellFile), raw, fs.readFileSync(moviezFile));
  const files = new Map([...raw].map(([n, b]) => [n, {
    type: typeOf(n), raw: b,
    ...(compress ? {
      br: zlib.brotliCompressSync(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: b.length } }),
      gzip: zlib.gzipSync(b, { level: 9 }),
    } : {}),
  }] as const));
  return { body, moviez, version, files };
}
/** `/assets/<version>/<name>`: the version and the listed name, or null for any other path. */
export function assetPath(pathname: string): { version: string; name: string } | null {
  const m = /^\/assets\/([A-Za-z0-9_-]{12})\/((?:core\/|pages\/|ui\/|moviez\/)?[a-z0-9-]+\.(?:js|css))$/.exec(pathname);
  return m && PAGE_FILES.includes(m[2]!) ? { version: m[1]!, name: m[2]! } : null;
}
const brotli = promisify(zlib.brotliCompress), gzip = promisify(zlib.gzip);

/** What Health shows about the server itself (§4): up since, and how often it started in the last 7 days. */
export interface DashServer {
  startedAt: string;
  startsLast7Days: number;
  backup: BackupStatus | null;
  /** Failed invite redemptions on the server's day (sharing-phase-2-login.md §9); amber on Health above 100. */
  failedSignInsToday?: number;
}
/** The off-laptop backup's last result (§4.1), as `user-backup.ts` records it. */
export interface BackupStatus {
  lastAttemptAt: string | null;
  lastPushedAt: string | null;
  error: string | null;
}

export function serveDashboard(o: {
  /** null: no user.db backups (the dev server, whose user.db is a throwaway copy of production's). */
  dbFile: string; userDbFile: string; backupDir: string | null; cfg: () => MusicConfig; dailyBudgetUnits: number; port: number;
  tmdb: Transport | null; tailscaleOrigin?: string; log: (line: string) => void;
  /** Health's server line (§4); read on every owner /api/state. */
  server?: () => DashServer;
  /** The clock for sessions, invites and renewals (tests run a year in a second). */
  now?: () => Date;
  /** The session cookie's name: `mz_session`, or `mz_dev_session` for the dev server (auth.ts DEV_COOKIE). */
  cookieName?: string;
  /** Production: serve the page as it was when the server started, so page edits go live only with `pnpm music prod`
   *  (owner, 2026-12-09). Off (dev, tests): the file is read on every load, and a reload shows an edit. */
  pageAtStart?: boolean;
  /** The page shell (tests); default dashboard.html beside this module. */
  pageFile?: string;
  /** The page's files (tests); default engine/src/web. */
  webDir?: string;
  /** Moviez's shell (tests); default engine/src/moviez/moviez.html. */
  moviezPageFile?: string;
  /** Config files whose change rebuilds the catalog (performance-optimizations.md P1); none in tests. */
  configFiles?: string[];
  /** Tests: every catalog build takes this long (P1's concurrency tests). */
  buildDelayMs?: number;
  /** Build the catalog at once (the services); otherwise on the first request that needs it (tests). */
  buildAtStart?: boolean;
}): http.Server {
  const cookie = o.cookieName ?? COOKIE;
  const pageFile = o.pageFile ?? PAGE;
  const webDir = o.webDir ?? WEB;
  const moviezFile = o.moviezPageFile ?? MOVIEZ_PAGE;
  const pageCopy = o.pageAtStart ? readPageSet(pageFile, webDir, true, moviezFile) : null;
  /** The page as served, shell and files, with its version written in; production keeps the copy from the start, dev and
   *  tests read the files on every request, so a reload shows an edit (p4a-module-split.md §1). */
  const page = () => pageCopy ?? readPageSet(pageFile, webDir, false, moviezFile);
  const overview = filmOverviews(o.tmdb, o.log);
  const clock = o.now ?? (() => new Date());
  const user = openUserStore(o.userDbFile, o.backupDir, o.log, clock);
  const sessions = user ? new Sessions(user.people, clock) : null;
  const limiter = new RedeemLimiter(clock, (d) => localDay(d));
  /** Invite links name this host: the tailnet (later Funnel) origin when set, else this laptop (§4). */
  const linkOrigin = o.tailscaleOrigin ? new URL(o.tailscaleOrigin).origin : `http://localhost:${o.port}`;
  const housekeep = () => {
    if (!user) return;
    try {
      const h = user.people.housekeeping();
      if (h.invites || h.pairCodes) o.log(`dashboard: housekeeping removed ${h.invites} old invites, ${h.pairCodes} pair codes`);
    } catch (err) {
      o.log(`dashboard: housekeeping failed (${(err as Error).message})`);
    }
  };
  housekeep();
  const daily = setInterval(housekeep, 86_400_000);
  daily.unref();
  const origins = allowedOrigins(o.port, [o.tailscaleOrigin]);
  /** With `t`, the JSON and compression times are added to it (P0) and every step goes out as Server-Timing. */
  const send = (res: http.ServerResponse, status: number, body: unknown, t?: Timings) => {
    const json = timed(t, 'json', () => JSON.stringify(body));
    const out = timed(t, 'compress', () => encodeBody(json, res.req?.headers['accept-encoding']));
    const timing = t ? { 'server-timing': [...t].map(([k, ms]) => `${k};dur=${ms.toFixed(1)}`).join(', ') } : {};
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'Accept-Encoding', ...timing, ...(out.encoding ? { 'content-encoding': out.encoding } : {}) });
    res.end(out.body);
    return { raw: Buffer.byteLength(json), sent: out.body.length, encoding: out.encoding };
  };
  /** A write that failed before or while being stored: 413 for an oversized body, else 500; logged either way. */
  const writeFailed = (res: http.ServerResponse, what: string) => (err: Error) => {
    o.log(`dashboard: ${what} write failed (${err.message})`);
    if (!res.headersSent) send(res, err instanceof BodyTooLarge ? 413 : 500, { error: err.message });
  };
  /** A refused write. A refused Origin is a setting to fix (the Tailscale origin), so it is logged with the origin (§5.3). */
  const refuse = (res: http.ServerResponse, req: http.IncomingMessage, what: string, c: WriteRefusal) => {
    if (c.status === 403) o.log(`dashboard: ${what} write refused: origin ${req.headers.origin ?? '(none)'} is not allowed`);
    if (c.status === 409) o.log(`dashboard: ${what} write refused: ${c.error} (phase 3 §5.1)`);
    send(res, c.status, { error: c.error });
  };
  const writeReq = (req: http.IncomingMessage, body: string): WriteRequest => ({ method: req.method ?? '', contentType: req.headers['content-type'], origin: req.headers.origin, body });
  // The catalog (performance-optimizations.md P1): built in a worker, one generation at a time. Before a generation is
  // served, this thread writes the reconciles it was built with, so a person's favorites are never read against a
  // catalog they were not reconciled with, and only this thread writes user.db.
  const cache = new CatalogCache({
    dbFile: o.dbFile, userDbFile: user ? o.userDbFile : null, cfg: o.cfg, dailyBudgetUnits: o.dailyBudgetUnits, log: o.log,
    configFiles: o.configFiles, buildDelayMs: o.buildDelayMs, buildAtStart: o.buildAtStart,
    reconcile: (playable) => {
      if (!user) return;
      for (const [language, songs] of Object.entries(playable)) {
        try {
          user.reconcileCorrections(language, songs);
          user.reconcileAll(language, songs);
        } catch (err) {
          o.log(`dashboard: reconcile ${language} failed (${(err as Error).message})`);
        }
      }
    },
  });
  /** A person's reload right after their own mood correction waits for the rebuild it started (the build's number). */
  const moodWaits = new Map<string, number>();
  const MOOD_WAIT_MS = 30_000;
  /**
   * What every answer about the catalog shares (P1): wait for the first build after a start, or for this person's own
   * mood rebuild; then their data from the generation's person kit. Null when no catalog could be built (a 503).
   */
  const personal = async (me: Session, t: Timings): Promise<{ gen: Generation; role: 'owner' | 'listener'; body: Record<string, unknown> } | null> => {
    cache.check();
    const w0 = performance.now();
    const wait = moodWaits.get(me.person.id);
    if (wait !== undefined) {
      await Promise.race([cache.until(wait), new Promise((r) => setTimeout(r, MOOD_WAIT_MS).unref())]);
      if (moodWaits.get(me.person.id) === wait) moodWaits.delete(me.person.id);
    }
    const gen = await cache.ready();
    if (performance.now() - w0 >= 1) t.set('wait', performance.now() - w0);
    if (!gen) return null;
    const role = me.person.role === 'owner' ? 'owner' : 'listener';
    const at = new Date().toISOString();
    let users: Record<string, DashUser> = {};
    if (user) {
      try {
        users = timed(t, 'user', () => userData(user, me.person.id, gen.kit, localDay(), undefined, undefined, at));
      } catch (err) {
        o.log(`dashboard: user data failed (${(err as Error).message})`);
      }
    }
    // Whose data this is, in every answer (sharing-phase-3-per-person.md §6.2): the page compares it with the person it
    // loaded as before applying anything. A listener gets no server line (phase 2 §6.1).
    const base = role === 'owner' ? o.server?.() ?? null : undefined;
    const server = base === undefined ? {} : { server: base ? { ...base, failedSignInsToday: limiter.failedSignInsToday() } : null };
    return { gen, role, body: { generatedAt: at, ...server, person: me.person.id, user: users } };
  };
  const timing = (t: Timings) => ({ 'server-timing': [...t].map(([k, ms]) => `${k};dur=${ms.toFixed(1)}`).join(', ') });
  const kb = (n: number) => n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.round(n / 1000)} KB`;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    try {
      // Every /api/ route but redeem needs a session (sharing-phase-2-login.md §2.3); the page and install files do not.
      let me: Session | null = null;
      if (url.pathname.startsWith('/api/') && !isPublicRoute(req.method ?? 'GET', url.pathname, (p) => installAsset(p) !== null)) {
        if (!user || !sessions) { send(res, 503, { error: 'sign-in is unavailable' }); return; }
        const token = readSessionCookie(req.headers.cookie, cookie);
        const r = sessions.resolve(token);
        if (!r) { send(res, 401, { error: 'signed out' }); return; }
        if (r.renewed && token) res.setHeader('set-cookie', sessionCookie(token, cookie)); // a fresh year in the browser too (§4)
        me = r.session;
        // Owner-only routes answer the owner alone (§5.3); loopback is never trusted as owner (Funnel arrives from it).
        if (isOwnerOnly(url.pathname) && me.person.role !== 'owner') { send(res, 403, { error: 'owner only' }); return; }
      }
      const app = /^\/(muzic|moviez)(\/?)$/.exec(url.pathname);
      if (url.pathname === '/') {
        // The forward page (kapps-paths.md §3): picks the app in the browser, since only the page sees the hash.
        const out = encodeBody(Buffer.from(FORWARD_PAGE), req.headers['accept-encoding']);
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', vary: 'Accept-Encoding', ...(out.encoding ? { 'content-encoding': out.encoding } : {}) });
        res.end(out.body);
      } else if (app && !app[2]) {
        res.writeHead(301, { location: `/${app[1]}/${url.search}`, 'cache-control': 'no-store' });
        res.end();
      } else if (app || INVITE_PATH.test(url.pathname)) {
        // Muzic at /muzic/, Moviez's frame at /moviez/; an invite link is Muzic's page, whose script redeems the token
        // (§2.2). Never cached; invite links never indexed.
        // The page says who it is for (p2-instant-open.md slice 1), from the cookie on this same request, so the page
        // needs no /api/me. Invite links and a server that cannot tell say "unknown", and the page asks /api/me.
        let id: PageIdentity = { unknown: true };
        if (app && user && sessions) {
          try {
            const token = readSessionCookie(req.headers.cookie, cookie);
            const r = sessions.resolve(token);
            if (r?.renewed && token) res.setHeader('set-cookie', sessionCookie(token, cookie));
            id = r ? { person: { id: r.session.person.id, role: r.session.person.role } } : { person: null };
          } catch (e) { o.log(`dashboard: page identity unknown: ${(e as Error).message}`); }
        }
        const set = page();
        const out = encodeBody(pageWithIdentity(app?.[1] === 'moviez' ? set.moviez : set.body, id), req.headers['accept-encoding']);
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', vary: 'Accept-Encoding',
          ...(!app ? { 'x-robots-tag': 'noindex' } : {}),
          ...(out.encoding ? { 'content-encoding': out.encoding } : {}),
        });
        res.end(out.body);
      } else if (url.pathname.startsWith('/assets/')) {
        // The page's files (p4a-module-split.md §6): a listed name at the current version, cached for a year; anything
        // else, an old version included, is 404 (the shell then reloads once by itself).
        const a = assetPath(url.pathname), set = a ? page() : null, f = a && set && a.version === set.version ? set.files.get(a.name) : undefined;
        if (!f) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }); res.end('not found'); return; }
        const enc = f.raw.length < COMPRESS_MIN_BYTES ? null : pickEncoding(req.headers['accept-encoding']);
        const body = enc === 'br' ? f.br ?? zlib.brotliCompressSync(f.raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } })
          : enc === 'gzip' ? f.gzip ?? zlib.gzipSync(f.raw, { level: 6 }) : f.raw;
        res.writeHead(200, {
          'content-type': f.type, 'cache-control': 'public, max-age=31536000, immutable', vary: 'Accept-Encoding',
          ...(enc ? { 'content-encoding': enc } : {}),
        });
        res.end(body);
      } else if (installAsset(url.pathname)) {
        const a = installAsset(url.pathname)!;
        res.writeHead(200, { 'content-type': a.type, 'cache-control': a.cache });
        res.end(a.body());
      } else if (url.pathname === '/api/state') {
        // The person's side of an open or a poll (P1): small, built per request, never cached. `etag` names the catalog
        // this answer belongs to; the page fetches /api/catalog only when it holds another one, and applies both together.
        const t0 = performance.now(), t: Timings = new Map(), m = me!;
        void personal(m, t).then((p) => {
          if (!p) { send(res, 503, { error: 'the catalog is not ready' }); return; }
          send(res, 200, { etag: p.gen[p.role].etag, page: page().version, ...p.body }, t);
          o.log(`dashboard: /api/state ${p.role} ${Math.round(performance.now() - t0)} ms${t.size ? ` (${formatTimings(t)})` : ''}`);
        }).catch(writeFailed(res, 'state'));
      } else if (url.pathname === '/api/catalog') {
        // The catalog of the session's role, as stored bytes (P1): no build, no personal data. The role comes from the
        // session, never the URL; a version that is not the current one for that role (a swap since /api/state, or the
        // other role's) is 409, and the page starts over from /api/state.
        const t0 = performance.now();
        const gen = cache.current(), role = me!.person.role === 'owner' ? 'owner' : 'listener';
        const r = gen?.[role];
        if (!r || url.searchParams.get('v') !== r.etag) {
          o.log(`dashboard: /api/catalog ${role} 409 (asked ${url.searchParams.get('v') ?? '-'}, current ${r?.etag ?? 'none'})`);
          send(res, 409, { error: 'catalog changed' });
          return;
        }
        const enc = pickEncoding(req.headers['accept-encoding']);
        const body = enc === 'br' ? r.br : enc === 'gzip' ? r.gzip : r.raw;
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'Accept-Encoding', ...(enc ? { 'content-encoding': enc } : {}) });
        res.end(body);
        o.log(`dashboard: /api/catalog ${role} ${Math.round(performance.now() - t0)} ms · ${kb(r.raw.length)}${enc ? ` → ${kb(body.length)} ${enc}` : ''}`);
      } else if (url.pathname === '/api/data') {
        // Pages opened before P1 (sharing-and-profiles.md §5.1), until they reload: the same answers as before, from the
        // current generation. Its etag is the catalog's version, so a `have=` poll is answered without a build; a full
        // answer splices the person's fields into the stored JSON (a repeated key: the last, the real clock, wins) and is
        // compressed off this thread. Remove one release after the log shows no calls for a week (P1).
        const t0 = performance.now(), t: Timings = new Map(), m = me!;
        void personal(m, t).then(async (p) => {
          if (!p) { send(res, 503, { error: 'the catalog is not ready' }); return; }
          const r = p.gen[p.role];
          const same = url.searchParams.get('have') === r.etag;
          let sent: { raw: number; sent: number; encoding: string | null };
          if (same) sent = send(res, 200, { same: true, etag: r.etag, ...p.body }, t);
          else {
            const extra = JSON.stringify(p.body);
            const raw = Buffer.concat([r.raw.subarray(0, r.raw.lastIndexOf(0x7d)), Buffer.from(`,${extra.slice(1)}`)]);
            const enc = pickEncoding(req.headers['accept-encoding']);
            const c0 = performance.now();
            const body = enc === 'br' ? await brotli(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } })
              : enc === 'gzip' ? await gzip(raw, { level: 6 }) : raw;
            t.set('compress', performance.now() - c0);
            res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'Accept-Encoding', ...timing(t), ...(enc ? { 'content-encoding': enc } : {}) });
            res.end(body);
            sent = { raw: raw.length, sent: body.length, encoding: enc };
          }
          o.log(`dashboard: /api/data ${p.role} ${same ? 'same' : 'full'} ${Math.round(performance.now() - t0)} ms${t.size ? ` (${formatTimings(t)})` : ''}`
            + ` · ${kb(sent.raw)}${sent.encoding ? ` → ${kb(sent.sent)} ${sent.encoding}` : ''} (a page from before P1)`);
        }).catch(writeFailed(res, 'data'));
      } else if (url.pathname === '/api/auth/redeem') {
        // Sign in with an invite (§2.2, §5.1). The page's script posts here; a GET of /i/<token> never consumes it.
        void readBody(req).then((body) => {
          if (req.headers.origin === undefined || !origins.has(req.headers.origin)) { refuse(res, req, 'redeem', { ok: false, status: 403, error: 'origin not allowed' }); return; }
          if (!/^application\/json(\s*;|$)/i.test(req.headers['content-type'] ?? '')) { send(res, 415, { error: 'JSON only' }); return; }
          if (!user || !sessions) { send(res, 503, { error: 'sign-in is unavailable' }); return; }
          const addr = clientAddress(req);
          if (limiter.blocked(addr)) { o.log('rate limited: redeem'); send(res, 429, { error: 'too many tries' }); return; }
          let token = '';
          try { const b = JSON.parse(body) as { token?: unknown }; token = typeof b?.token === 'string' ? b.token : ''; } catch { /* a bad body is a failed try */ }
          // A browser already signed in changes person: its old device is removed first (§7.2).
          const current = sessions.resolve(readSessionCookie(req.headers.cookie, cookie));
          const r = TOKEN_RE.test(token) ? user.people.redeem(token, deviceLabel(req.headers['user-agent']), current?.session.device.id ?? null) : { ok: false as const, reason: 'unknown' as const, inviteId: null };
          if (!r.ok) {
            limiter.fail(addr);
            o.log(`signin failed: ${r.reason}${r.inviteId ? ` (invite ${r.inviteId})` : ''}`);
            send(res, 410, { error: 'expired' }); // one answer for every reason: it reveals nothing
            return;
          }
          sessions.clear();
          o.log(`signin: ${r.person.name} on ${r.device.label} (device ${r.device.id}, invite ${r.inviteId})${r.replaced ? `; replaced device ${r.replaced}` : ''}`);
          res.setHeader('set-cookie', sessionCookie(r.sessionToken, cookie));
          send(res, 200, { person: { name: r.person.name, role: r.person.role } });
        }).catch(writeFailed(res, 'redeem'));
      } else if (url.pathname === '/api/me') {
        const m = me!;
        send(res, 200, { person: { id: m.person.id, name: m.person.name, role: m.person.role }, device: { id: m.device.id, label: m.device.label } });
      } else if (url.pathname.startsWith('/api/admin/')) {
        // People (§5.3): the owner only (checked above); writes keep the JSON + Origin checks.
        const run = (body: Record<string, unknown>) => {
          const a = adminRequest({ method: req.method ?? 'GET', pathname: url.pathname, body, me: me!, user: user!, linkOrigin, log: o.log, now: clock() });
          if (a.changed) sessions!.clear();
          send(res, a.status, a.body);
        };
        if (req.method === 'GET') { run({}); return; }
        void readBody(req).then((body) => {
          if (req.headers.origin === undefined || !origins.has(req.headers.origin)) { refuse(res, req, 'admin', { ok: false, status: 403, error: 'origin not allowed' }); return; }
          if (!/^application\/json(\s*;|$)/i.test(req.headers['content-type'] ?? '')) { send(res, 415, { error: 'JSON only' }); return; }
          let b: unknown;
          try { b = body.trim() ? JSON.parse(body) : {}; } catch { send(res, 400, { error: 'bad JSON' }); return; }
          run(b && typeof b === 'object' && !Array.isArray(b) ? b as Record<string, unknown> : {});
        }).catch(writeFailed(res, 'admin'));
      } else if (url.pathname === '/api/favorites') {
        if (req.method === 'GET') {
          const lang = url.searchParams.get('lang') ?? undefined;
          send(res, 200, { favorites: user ? user.of(me!.person.id).favorites(lang) : [] });
          return;
        }
        void readBody(req).then((body) => {
          const c = checkFavoriteWrite(writeReq(req, body), { origins, languages: Object.keys(o.cfg().languages), person: me!.person.id });
          if (!c.ok) { refuse(res, req, 'favorites', c); return; }
          if (!user) { send(res, 503, { error: 'favorites are unavailable' }); return; }
          const w = c.write, mine = user.of(me!.person.id);
          if (w.op === 'add') send(res, 200, { favorite: mine.addFavorite({ language: w.language, tmdbId: w.tmdbId, songKey: w.songKey, videoId: w.videoId }, new Date().toISOString()) });
          else send(res, 200, { removed: mine.removeFavorite(w) });
        }).catch(writeFailed(res, 'favorites'));
      } else if (url.pathname === '/api/mood') {
        void readBody(req).then((body) => {
          const cfg = o.cfg();
          const c = checkMoodWrite(writeReq(req, body), { origins, languages: Object.keys(cfg.languages), moods: [...new Set(Object.values(cfg.moods))] });
          if (!c.ok) { refuse(res, req, 'mood', c); return; }
          if (!user) { send(res, 503, { error: 'mood corrections are unavailable' }); return; }
          const w = c.write;
          // Claude's published mood, from the current catalog: a POST naming it removes the correction (A.3), and a
          // reply can name the song's mood after a reset.
          const claude = cache.current()?.kit.claudeMoods.get(`${w.language}|${w.songKey}`) ?? null;
          if (w.op === 'set' && w.mood !== claude) user.setCorrection({ language: w.language, tmdbId: w.tmdbId, songKey: w.songKey, videoId: w.videoId, mood: w.mood! }, new Date().toISOString());
          else user.removeCorrection({ language: w.language, tmdbId: w.tmdbId, songKey: w.songKey, videoId: w.videoId || undefined });
          // The page reloads next; that reload waits for this rebuild, so the correction shows (P1).
          moodWaits.set(me!.person.id, cache.trigger('mood'));
          send(res, 200, w.op === 'set' && w.mood !== claude ? { mood: w.mood, corrected: true } : { mood: claude, corrected: false });
        }).catch(writeFailed(res, 'mood'));
      } else if (url.pathname === '/api/recent') {
        void readBody(req).then((body) => {
          const c = checkRecentWrite(writeReq(req, body), { origins, languages: Object.keys(o.cfg().languages), person: me!.person.id });
          if (!c.ok) { refuse(res, req, 'Recent', c); return; }
          if (!user) { send(res, 503, { error: 'Recent is unavailable' }); return; }
          const list = user.of(me!.person.id).rememberRecent(c.write, new Date().toISOString());
          send(res, 200, { recent: list.map(({ language: _l, ...r }) => r) });
        }).catch(writeFailed(res, 'Recent'));
      } else if (url.pathname === '/api/plays') {
        void readBody(req, MAX_PLAYS_BODY).then((body) => {
          const now = new Date().toISOString();
          const c = checkPlaysWrite(writeReq(req, body), { origins, languages: Object.keys(o.cfg().languages), person: me!.person.id }, now);
          if (!c.ok) { refuse(res, req, 'plays', c); return; }
          if (!user) { send(res, 503, { error: 'plays are unavailable' }); return; }
          // Stored as this person, from this device; a play ID another person's play holds is refused (phase 3 §4.3).
          const r = user.of(me!.person.id).recordPlays(c.write.accepted, me!.device.id, now);
          const rejected = [...c.write.rejected, ...r.rejected];
          for (const x of rejected) o.log(`dashboard: play ${x.playId ?? '(no id)'} refused (${x.reason})`);
          send(res, 200, { stored: r.stored, rejected });
        }).catch(writeFailed(res, 'plays'));
      } else if (url.pathname === '/api/film') {
        const id = Number(url.searchParams.get('id'));
        if (!Number.isInteger(id) || id <= 0) { res.writeHead(400).end('bad id'); return; }
        void overview(id).then((text) => {
          res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'private, max-age=86400' });
          res.end(JSON.stringify({ overview: text, url: `https://www.themoviedb.org/movie/${id}` }));
        });
      } else {
        res.writeHead(404).end('not found');
      }
    } catch (err) {
      o.log(`dashboard error: ${(err as Error).message}`);
      res.writeHead(500, { 'content-type': 'text/plain' }).end((err as Error).message);
    }
  });
  server.on('close', () => { clearInterval(daily); user?.close(); });
  // Closing finishes once the catalog worker has exited too, so nothing keeps the database files open afterwards.
  const closeHttp = server.close.bind(server);
  server.close = ((done?: (err?: Error) => void) => {
    closeHttp((err) => { void cache.close().then(() => done?.(err)); });
    return server;
  }) as typeof server.close;
  server.listen(o.port, '127.0.0.1', () => o.log(`Music dashboard: http://localhost:${o.port}${o.tailscaleOrigin ? `; writes also from ${o.tailscaleOrigin}` : ''}`));
  return server;
}
