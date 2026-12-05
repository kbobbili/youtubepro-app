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

export interface CatalogSong {
  videoId: string;
  song: string;
  film: string;
  year: number;
  releaseDate: string;
  mood: string;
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

export interface CatalogInput {
  now: string;
  collections: MusicCollection[];
  /** Tagged mood → published mood (ADR-022). */
  moods: Record<string, string>;
  songsPerYear: (year: number) => number;
  thisYear: { minViewsPerDay: number | null; minAgeDays: number };
  /** Latest complete snapshot per language and year. */
  rankings: { language: string; year: number; version: number; createdAt: string; songs: RankedSong[] }[];
}

export function buildCatalog(i: CatalogInput): MusicCatalog {
  const today = i.now.slice(0, 10);
  const nowMs = Date.parse(i.now);
  const issues: string[] = [];
  const years: MusicCatalog['years'] = {};
  for (const r of i.rankings) (years[r.language] ??= []).push({ year: r.year, version: r.version, createdAt: r.createdAt, songs: r.songs.length });
  for (const list of Object.values(years)) list.sort((a, b) => b.year - a.year);

  const thisYearSongs = new Map<string, (RankedSong & { year: number; viewsPerDay: number })[]>();
  const moodSongs = new Map<string, (RankedSong & { year: number })[]>(); // key: language|published mood
  for (const r of i.rankings) {
    const topN = i.songsPerYear(r.year);
    for (const s of r.songs) {
      if (s.releaseDate > today) continue; // not released yet
      const published = i.moods[s.mood];
      if (!published) {
        issues.push(`${r.language} ${r.year}: song "${s.song}" has unmapped mood ${s.mood}`);
        continue;
      }
      const inWindow = today < anniversary(s.releaseDate);
      let inMood = !inWindow && s.rank <= topN;
      if (inWindow && i.thisYear.minViewsPerDay !== null) {
        const ageDays = (nowMs - Date.parse(s.scorePublishedAt)) / DAY;
        const viewsPerDay = s.views / Math.max(1, ageDays);
        if (ageDays >= i.thisYear.minAgeDays && viewsPerDay >= i.thisYear.minViewsPerDay) {
          (thisYearSongs.get(r.language) ?? thisYearSongs.set(r.language, []).get(r.language)!).push({ ...s, year: r.year, viewsPerDay });
          inMood = true;
        }
      }
      if (inMood) {
        const k = `${r.language}|${published}`;
        (moodSongs.get(k) ?? moodSongs.set(k, []).get(k)!).push({ ...s, year: r.year });
      }
    }
  }

  const toSong = (s: RankedSong & { year: number; viewsPerDay?: number }): CatalogSong => ({
    videoId: s.videoId, song: s.song, film: s.film, year: s.year, releaseDate: s.releaseDate, mood: s.mood, views: s.views,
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
