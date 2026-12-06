import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { quotaDay, unitsUsedOn } from '../quota.ts';
import { Store } from '../store.ts';
import { musicChannels, songsForYear, sportsReserveAt, type MusicConfig } from './config.ts';
import { anniversary, buildCatalog, type CatalogCollection, type CatalogSong, type RankedSong } from './rank.ts';
import { latestCompleteRankings, latestRanking, type RankingSnapshot } from './store.ts';
import { creditsIndex, type SongCredits } from './credits.ts';
import { fetchOverview } from './sources/tmdb.ts';
import type { Transport } from '../http.ts';
import { freshCycle, latestCycle, newHits, trending, viewHistory, type NewHits, type Trending } from './views.ts';

/**
 * Local, read-only catalog browser (`pnpm music dashboard`). Serves one page and a JSON endpoint built from the live
 * database on every request, so playlists appear as the backfill curates years. Never writes and never takes a lock:
 * SQLite WAL lets it read while a music run writes. Listens on 127.0.0.1 only.
 */

export interface DashSong {
  rank: number;
  song: string;
  film: string;
  /** TMDB film ID: the dashboard reads the film's synopsis through /api/film on demand. */
  tmdbId: number;
  releaseDate: string;
  mood: string;
  /** Published playlist mood (config `moods`). */
  playlist: string;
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
  health: DashLanguageHealth;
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

function languageHealth(store: Store, cfg: MusicConfig, language: string, ranked: string[], catalog: Set<string>, history: DashLanguageHealth['history']): DashLanguageHealth {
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
    exclusions, tracklists, playback: { removed: pb.removed, blockedUs: pb.blocked }, views: { oldest: views.oldest, newest: views.newest }, history,
  };
}

export function dashboardData(store: Store, cfg: MusicConfig, now: string, o: { dailyBudgetUnits: number }): DashboardData {
  const first = cfg.ranking.songsPerYear[0]!.from;
  const thisYear = Number(now.slice(0, 4));
  const perYear = (y: number, language: string) => songsForYear(cfg, y, language);
  const today = now.slice(0, 10);
  const cycleAll = latestCycle(store);
  const cycle = freshCycle(cycleAll, now);

  const languages = Object.keys(cfg.languages).map((language): DashLanguage => {
    const complete = latestCompleteRankings<RankedSong>(store, language);
    const completeByYear = new Map(complete.map((r) => [r.year, r]));
    const shownByYear = new Map<number, { latest?: ReturnType<typeof latestRanking<RankedSong>>; shown?: ReturnType<typeof latestRanking<RankedSong>> }>();
    for (let year = thisYear; year >= first; year--) {
      const latest = latestRanking<RankedSong>(store, language, year);
      shownByYear.set(year, { latest, shown: completeByYear.get(year) ?? latest }); // browse what the catalog uses; else the incomplete one
    }
    const credits = creditsIndex(store, language, [...shownByYear.values()].flatMap((y) => y.shown?.songs ?? []));
    const cur = currentViews(store, [...new Set([...shownByYear.values()].flatMap((y) => y.shown?.songs.map((s) => s.videoId) ?? []))]);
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
    for (let year = thisYear; year >= first; year--) {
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
          return {
            rank: s.rank, song: s.song, film: s.film, tmdbId: s.tmdbId, releaseDate: s.releaseDate, mood: s.mood, playlist: cfg.moods[s.mood as keyof typeof cfg.moods] ?? s.mood, views: overlaid(cur, s.videoId, s.views, shown?.createdAt),
            videoId: s.videoId, kind: s.kind, kept, inWindow,
            singers: c.singers.map((a) => a.id), composers: c.composers.map((a) => a.id), lyricists: c.lyricists.map((a) => a.id), creditSource: c.source,
          };
        }),
      });
    }
    const built = buildCatalog({
      now, collections: cfg.collections.filter((c) => c.language === language), moods: cfg.moods, songsPerYear: perYear,
      thisYear: { minViewsPerDay: cfg.ranking.thisYearMinViewsPerDay, minAgeDays: cfg.ranking.thisYearMinAgeDays, size: cfg.ranking.thisYearSize },
      rankings: complete.map((r) => ({ language, year: r.year, version: r.version, createdAt: r.createdAt, songs: r.songs })),
    });
    // Membership comes from the snapshots (built above); only the shown counts are current.
    const catalog = { ...built, collections: built.collections.map((c) => ({ ...c, songs: c.songs.map((s) => ({ ...s, views: overlaid(cur, s.videoId, s.views, completeByYear.get(s.year)?.createdAt) })) })) };
    const songsPerYear = (cfg.languages[language]?.songsPerYear ?? cfg.ranking.songsPerYear).map((x) => ({ from: x.from, songs: x.songs }));
    const inCatalog = new Set(catalog.collections.flatMap((c) => c.songs.map((s) => s.videoId)));
    const ranked = [...new Set(complete.flatMap((r) => r.songs.map((s) => s.videoId)))];
    const history = viewHistory(store, inCatalog, now);
    const hits = newHits(catalog.collections.find((c) => c.kind === 'this_year')?.songs ?? [], history, cycle, now);
    const trend = trending(history, inCatalog, cycle);
    const read = cycleAll ? [...inCatalog].filter((id) => history.get(id)?.some((r) => r.checkedOn === cycleAll)).length : 0;
    return {
      language, years, collections: catalog.collections, artists, songsPerYear, coverage,
      newHits: hits,
      trending: trend,
      health: languageHealth(store, cfg, language, ranked, inCatalog, {
        cycle: cycleAll, fresh: cycle !== null, read, of: inCatalog.size, trending: trend?.songs.length ?? 0, newHits: hits.basis === 'week' ? hits.songs.length : 0, newHitsBasis: hits.basis,
      }),
    };
  });

  const day = quotaDay(now);
  const reserve = sportsReserveAt(cfg, now);
  const override = cfg.budget.sportsReserveOverride;
  return {
    generatedAt: now, thisYear: { minViewsPerDay: cfg.ranking.thisYearMinViewsPerDay, minAgeDays: cfg.ranking.thisYearMinAgeDays, size: cfg.ranking.thisYearSize },
    moods: cfg.moods,
    languages,
    problems: problems(store, now),
    health: { weekly: Object.keys(cfg.languages).map((language) => ({ language, ...lastWeekly(store, language) })), mirror: mirrorHealth(store, cfg) },
    quota: {
      day, used: unitsUsedOn(store, day).total, limit: o.dailyBudgetUnits - reserve, budget: o.dailyBudgetUnits, reserve,
      reserveUntil: override && now < override.until ? override.until : null,
    },
  };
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

export function serveDashboard(o: { dbFile: string; cfg: () => MusicConfig; dailyBudgetUnits: number; port: number; tmdb: Transport | null; log: (line: string) => void }): http.Server {
  const overview = filmOverviews(o.tmdb, o.log);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    try {
      if (url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(fs.readFileSync(PAGE, 'utf8'));
      } else if (url.pathname === '/api/data') {
        const store = new Store(o.dbFile);
        try {
          const data = dashboardData(store, o.cfg(), new Date().toISOString(), { dailyBudgetUnits: o.dailyBudgetUnits });
          res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
          res.end(JSON.stringify(data));
        } finally {
          store.close();
        }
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
  server.listen(o.port, '127.0.0.1', () => o.log(`Music dashboard: http://localhost:${o.port}  (read-only; Ctrl+C to stop)`));
  return server;
}
