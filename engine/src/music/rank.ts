import type { MusicCollection } from './config.ts';
import type { FilmRow, MusicTag, VideoState } from './store.ts';
import { songKeyOf } from './tag.ts';

/**
 * Ranking and catalog rules (docs/11-music/plan.md §2 Ranking rules, §1 Playlist order). Pure: no I/O.
 *
 * - A song is a film + merged song name. Its score is its most-viewed eligible official video; its published video is
 *   the best kind (full video > lyric video > audio), then most views. Eligible = still available, playable in the US,
 *   within the duration bounds.
 * - A year's ranking orders every eligible song of the year's films by score, including films still inside the rolling
 *   12-month window, so roll-over compares against the whole film year.
 * - Catalog: a film past its 12-month anniversary contributes its songs ranked within the year's top N to their mood
 *   playlist. A film inside the window contributes to This Year (views per day ≥ T, scored upload at least N days old),
 *   and those songs also appear in their mood playlist.
 */

export const KIND_ORDER: Record<string, number> = { full_video: 0, lyrical: 1, audio: 2 };

export interface RankedSong {
  rank: number;
  key: string;
  tmdbId: number;
  film: string;
  /** TMDB film release date: the song's release date (year, rolling window, roll-over). */
  releaseDate: string;
  song: string;
  /** Tagged mood (four moods); the playlist comes from config `moods`. */
  mood: string;
  /** Score: views of the most-viewed eligible video. */
  views: number;
  /** The scored (most-viewed) video's upload date, for views per day. */
  scorePublishedAt: string;
  /** The published video. */
  videoId: string;
  kind: string;
  videoTitle: string;
  channelId: string;
  /** Eligible official videos found for the song. */
  videos: number;
}

export interface YearRanking {
  songs: RankedSong[];
  /** Songs whose videos are all ineligible (removed, region-blocked, too short or long). */
  droppedSongs: number;
  /** Usable song tags still waiting for a mood (the year is then not complete). */
  songsWithoutMood: number;
}

export function rankYear(i: { films: FilmRow[]; tags: MusicTag[]; videos: Map<string, VideoState>; duration: { min: number; max: number } }): YearRanking {
  const films = new Map(i.films.map((f) => [f.tmdbId, f]));
  const groups = new Map<string, MusicTag[]>();
  for (const t of i.tags) {
    if (t.excludedReason !== null || !t.song || t.tmdbId === null || !films.has(t.tmdbId) || !t.kind || !(t.kind in KIND_ORDER)) continue;
    const k = songKeyOf(t);
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(t);
  }
  const eligible = (v: VideoState | undefined): v is VideoState & { views: number } =>
    !!v && v.available && v.playableUs && v.views !== null && v.durationSeconds !== null && v.durationSeconds >= i.duration.min && v.durationSeconds <= i.duration.max;

  const songs: Omit<RankedSong, 'rank'>[] = [];
  let droppedSongs = 0;
  let songsWithoutMood = 0;
  for (const [key, tags] of groups) {
    const moods = tags.map((t) => t.mood).filter((m): m is string => !!m);
    if (moods.length < tags.length) songsWithoutMood++;
    const vids = tags.map((t) => ({ t, v: i.videos.get(t.videoId) })).filter((x): x is { t: MusicTag; v: VideoState & { views: number } } => eligible(x.v));
    if (!vids.length) {
      droppedSongs++;
      continue;
    }
    if (!moods.length) continue;
    const scored = [...vids].sort((a, b) => b.v.views - a.v.views || a.v.videoId.localeCompare(b.v.videoId))[0]!;
    const best = [...vids].sort((a, b) => KIND_ORDER[a.t.kind!]! - KIND_ORDER[b.t.kind!]! || b.v.views - a.v.views || a.v.videoId.localeCompare(b.v.videoId))[0]!;
    const film = films.get(tags[0]!.tmdbId!)!;
    songs.push({
      key, tmdbId: film.tmdbId, film: film.title, releaseDate: film.releaseDate, song: tags[0]!.song!, mood: majority(moods),
      views: scored.v.views, scorePublishedAt: scored.v.publishedAt, videoId: best.v.videoId, kind: best.t.kind!, videoTitle: best.v.title,
      channelId: best.v.channelId, videos: vids.length,
    });
  }
  songs.sort((a, b) => b.views - a.views || a.key.localeCompare(b.key));
  return { songs: songs.map((s, n) => ({ rank: n + 1, ...s })), droppedSongs, songsWithoutMood };
}

/** Most frequent value; ties break alphabetically so the result is stable. */
function majority(values: string[]): string {
  const c = new Map<string, number>();
  for (const v of values) c.set(v, (c.get(v) ?? 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];
}

// ---- Catalog ----------------------------------------------------------------------------

const DAY = 86_400_000;

/** The film's 12-month anniversary (YYYY-MM-DD). 29 February rolls to 1 March. */
export function anniversary(releaseDate: string): string {
  const d = new Date(`${releaseDate.slice(0, 10)}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

/** Age in days of the scored upload, and its views per day (age floored at one day). */
export function dailyViews(s: Pick<RankedSong, 'views' | 'scorePublishedAt'>, nowMs: number): { ageDays: number; viewsPerDay: number } {
  const ageDays = (nowMs - Date.parse(s.scorePublishedAt)) / DAY;
  return { ageDays, viewsPerDay: s.views / Math.max(1, ageDays) };
}

/**
 * Film-release years that can still have films inside the rolling 12-month window: from the year 12 months ago to this
 * year. Weekly runs refresh and re-rank these; a year that leaves this range keeps its last snapshot for good.
 */
export function windowYears(now: string): number[] {
  const y = Number(now.slice(0, 4));
  const start = Number(anniversaryBack(now.slice(0, 10)).slice(0, 4));
  return Array.from({ length: y - start + 1 }, (_, n) => y - n);
}

/** The date 12 months before `date` (YYYY-MM-DD). */
function anniversaryBack(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() - 1);
  return d.toISOString().slice(0, 10);
}

// ---- This Year scoring and weekly reports ------------------------------------------------

export interface ThisYearScore {
  language: string;
  year: number;
  song: string;
  film: string;
  releaseDate: string;
  views: number;
  ageDays: number;
  viewsPerDay: number;
  /** The scored upload is old enough (thisYearMinAgeDays) to be judged. */
  oldEnough: boolean;
}

/** Every released song inside the rolling window, scored by views per day of its scored upload, highest first. */
export function thisYearScores(rankings: CatalogInput['rankings'], now: string, minAgeDays: number): ThisYearScore[] {
  const today = now.slice(0, 10);
  const nowMs = Date.parse(now);
  const out: ThisYearScore[] = [];
  for (const r of rankings) {
    for (const s of r.songs) {
      if (s.releaseDate > today || today >= anniversary(s.releaseDate)) continue;
      const { ageDays, viewsPerDay } = dailyViews(s, nowMs);
      out.push({ language: r.language, year: r.year, song: s.song, film: s.film, releaseDate: s.releaseDate, views: s.views, ageDays, viewsPerDay, oldEnough: ageDays >= minAgeDays });
    }
  }
  return out.sort((a, b) => b.viewsPerDay - a.viewsPerDay || a.song.localeCompare(b.song));
}

/**
 * The threshold T that admits about `target` songs: the target-th highest views per day among songs old enough to be
 * judged, rounded down. Undefined when fewer songs than the target are old enough (T cannot be tuned yet).
 */
export function suggestThreshold(scores: ThisYearScore[], target: number): number | undefined {
  const judged = scores.filter((s) => s.oldEnough);
  return judged.length >= target ? Math.floor(judged[target - 1]!.viewsPerDay) : undefined;
}

export interface ThinFilm { tmdbId: number; title: string; releaseDate: string; popularity: number; songs: number }

/**
 * Gap report (plan §3, §8): among a year's released films, the `top` most popular on TMDB that have fewer than
 * `minSongs` ranked songs. Usually their popular uploads sit on an unconfigured channel or past a listing cap.
 */
export function thinFilms(films: FilmRow[], songs: Pick<RankedSong, 'tmdbId'>[], now: string, o: { top: number; minSongs: number }): ThinFilm[] {
  const today = now.slice(0, 10);
  const count = new Map<number, number>();
  for (const s of songs) count.set(s.tmdbId, (count.get(s.tmdbId) ?? 0) + 1);
  return films
    .filter((f) => f.releaseDate <= today)
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0) || a.tmdbId - b.tmdbId)
    .slice(0, o.top)
    .map((f) => ({ tmdbId: f.tmdbId, title: f.title, releaseDate: f.releaseDate, popularity: f.popularity ?? 0, songs: count.get(f.tmdbId) ?? 0 }))
    .filter((f) => f.songs < o.minSongs);
}

export interface RollOver { language: string; year: number; film: string; anniversary: string; kept: string[]; dropped: string[] }

/**
 * Films whose 12-month anniversary fell in (since, now]: their songs left This Year. Each stays in its mood playlist
 * only if it ranks in the top N of the whole film year (plan §2 roll-over). Report only: the catalog applies the rule.
 */
export function rollOvers(rankings: CatalogInput['rankings'], since: string, now: string, songsPerYear: (year: number, language: string) => number): RollOver[] {
  const from = since.slice(0, 10);
  const today = now.slice(0, 10);
  const out = new Map<string, RollOver>();
  for (const r of rankings) {
    const topN = songsPerYear(r.year, r.language);
    for (const s of r.songs) {
      const a = anniversary(s.releaseDate);
      if (!(a > from && a <= today)) continue;
      const k = `${r.language}|${s.tmdbId}`;
      const ro = out.get(k) ?? out.set(k, { language: r.language, year: r.year, film: s.film, anniversary: a, kept: [], dropped: [] }).get(k)!;
      (s.rank <= topN ? ro.kept : ro.dropped).push(s.song);
    }
  }
  return [...out.values()].sort((a, b) => a.anniversary.localeCompare(b.anniversary) || a.film.localeCompare(b.film));
}

export interface CatalogSong {
  videoId: string;
  song: string;
  film: string;
  year: number;
  releaseDate: string;
  /** Tagged mood (Claude's). */
  mood: string;
  /** Published mood: the playlist the song is in, with the listener's correction applied (A.5). */
  playlist: string;
  views: number;
  /** This Year only: views per day of the scored upload. */
  viewsPerDay?: number;
}

export interface CatalogCollection {
  id: string;
  title: string;
  language: string;
  kind: MusicCollection['kind'];
  mood?: string;
  songs: CatalogSong[];
  issues: string[];
}

export interface MusicCatalog {
  version: 1;
  generatedAt: string;
  /** Per language: the snapshot used for each curated year (year-level last-known-good). */
  years: Record<string, { year: number; version: number; createdAt: string; songs: number }[]>;
  collections: CatalogCollection[];
  issues: string[];
}

/**
 * The listener's mood corrections for one language (mood-corrections-and-tag-moods.md A.5), by song key and, as a
 * fallback, by video. Values are published moods.
 */
export interface MoodCorrections { byKey: Map<string, string>; byVideo: Map<string, string> }

export function moodCorrections(list: { songKey: string; videoId: string; mood: string }[]): MoodCorrections {
  const out: MoodCorrections = { byKey: new Map(), byVideo: new Map() };
  for (const c of list) { out.byKey.set(c.songKey, c.mood); out.byVideo.set(c.videoId, c.mood); }
  return out;
}

/**
 * A song's published mood (A.5): the listener's correction when one applies, else the mood Claude's tag maps to.
 * `claudeMood` is the latter either way (undefined when the tagged mood is unmapped). A correction naming a mood that is
 * not published (the config changed) is ignored. The one place every published mood the dashboard sends comes from.
 */
export function correctedMood(s: { key: string; videoId: string; mood: string }, moods: Record<string, string>, c?: MoodCorrections): { mood: string | undefined; claudeMood: string | undefined; corrected: boolean } {
  const claudeMood = moods[s.mood];
  const fix = c?.byKey.get(s.key) ?? c?.byVideo.get(s.videoId);
  if (fix && Object.values(moods).includes(fix)) return { mood: fix, claudeMood, corrected: true };
  return { mood: claudeMood, claudeMood, corrected: false };
}

export interface CatalogInput {
  now: string;
  collections: MusicCollection[];
  /** Tagged mood → published mood (ADR-022). */
  moods: Record<string, string>;
  songsPerYear: (year: number, language: string) => number;
  /**
   * This Year (user 2026-12-05): the `size` songs with the most views per day among those at or above the floor
   * `minViewsPerDay` and at least `minAgeDays` old. `size` null keeps every song above the floor.
   */
  thisYear: { minViewsPerDay: number | null; minAgeDays: number; size?: number | null };
  /** Latest complete snapshot per language and year. */
  rankings: { language: string; year: number; version: number; createdAt: string; songs: RankedSong[] }[];
  /**
   * The listener's mood corrections by language (A.5): the dashboard passes them; the weekly run passes none. A
   * correction only changes a song's published mood, never which songs are in or their order.
   */
  corrections?: Record<string, MoodCorrections>;
}

export function buildCatalog(i: CatalogInput): MusicCatalog {
  const today = i.now.slice(0, 10);
  const nowMs = Date.parse(i.now);
  const issues: string[] = [];
  const years: MusicCatalog['years'] = {};
  for (const r of i.rankings) (years[r.language] ??= []).push({ year: r.year, version: r.version, createdAt: r.createdAt, songs: r.songs.length });
  for (const list of Object.values(years)) list.sort((a, b) => b.year - a.year);

  const thisYearSongs = new Map<string, (RankedSong & { year: number; viewsPerDay: number; published: string })[]>();
  const moodSongs = new Map<string, (RankedSong & { year: number; published: string })[]>(); // key: language|published mood
  const addMood = (language: string, published: string, s: RankedSong & { year: number; published: string }) => {
    const k = `${language}|${published}`;
    (moodSongs.get(k) ?? moodSongs.set(k, []).get(k)!).push(s);
  };
  for (const r of i.rankings) {
    const topN = i.songsPerYear(r.year, r.language);
    for (const s of r.songs) {
      if (s.releaseDate > today) continue; // not released yet
      const published = correctedMood(s, i.moods, i.corrections?.[r.language]).mood;
      if (!published) {
        issues.push(`${r.language} ${r.year}: song "${s.song}" has unmapped mood ${s.mood}`);
        continue;
      }
      const inWindow = today < anniversary(s.releaseDate);
      if (!inWindow) {
        if (s.rank <= topN) addMood(r.language, published, { ...s, year: r.year, published });
      } else if (i.thisYear.minViewsPerDay !== null) {
        const { ageDays, viewsPerDay } = dailyViews(s, nowMs);
        if (ageDays >= i.thisYear.minAgeDays && viewsPerDay >= i.thisYear.minViewsPerDay) {
          (thisYearSongs.get(r.language) ?? thisYearSongs.set(r.language, []).get(r.language)!).push({ ...s, year: r.year, viewsPerDay, published });
        }
      }
    }
  }
  // Keep the `size` songs with the most views per day; only they also join the mood playlists (as before: a window
  // song is in a mood playlist only while it is in This Year, until it rolls over at its anniversary).
  for (const [language, list] of thisYearSongs) {
    list.sort((a, b) => b.viewsPerDay - a.viewsPerDay || a.key.localeCompare(b.key));
    const size = i.thisYear.size;
    if (size !== undefined && size !== null && list.length > size) list.length = size;
    for (const s of list) addMood(language, s.published, s);
  }

  const toSong = (s: RankedSong & { year: number; published: string; viewsPerDay?: number }): CatalogSong => ({
    videoId: s.videoId, song: s.song, film: s.film, year: s.year, releaseDate: s.releaseDate, mood: s.mood, playlist: s.published, views: s.views,
    ...(s.viewsPerDay !== undefined ? { viewsPerDay: Math.round(s.viewsPerDay) } : {}),
  });
  const collections = i.collections.map((c): CatalogCollection => {
    const colIssues: string[] = [];
    let songs: CatalogSong[];
    if (c.kind === 'mood') {
      // Release year descending (newest at the top), then views within a year.
      songs = (moodSongs.get(`${c.language}|${c.mood}`) ?? []).sort((a, b) => b.year - a.year || b.views - a.views || a.key.localeCompare(b.key)).map(toSong);
    } else {
      if (i.thisYear.minViewsPerDay === null) colIssues.push('This Year threshold T (ranking.thisYearMinViewsPerDay) is not set yet; tuned in Slice 8');
      // Newest release first, so each week's new songs are at the top.
      songs = (thisYearSongs.get(c.language) ?? []).sort((a, b) => b.releaseDate.localeCompare(a.releaseDate) || b.viewsPerDay - a.viewsPerDay || a.key.localeCompare(b.key)).map(toSong);
    }
    if (!years[c.language]?.length) colIssues.push(`No curated years for ${c.language} yet`);
    return { id: c.id, title: c.title, language: c.language, kind: c.kind, ...(c.kind === 'mood' ? { mood: c.mood } : {}), songs, issues: colIssues };
  });
  return { version: 1, generatedAt: i.now, years, collections, issues };
}
