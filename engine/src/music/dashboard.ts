import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { quotaDay, unitsUsedOn } from '../quota.ts';
import { Store } from '../store.ts';
import { songsForYear, sportsReserveAt, type MusicConfig } from './config.ts';
import { anniversary, buildCatalog, type CatalogCollection, type RankedSong } from './rank.ts';
import { latestCompleteRankings, latestRanking, recentMusicRuns } from './store.ts';
import { creditsIndex, type SongCredits } from './credits.ts';

/**
 * Local, read-only catalog browser (`pnpm music dashboard`). Serves one page and a JSON endpoint built from the live
 * database on every request, so playlists appear as the backfill curates years. Never writes and never takes a lock:
 * SQLite WAL lets it read while a music run writes. Listens on 127.0.0.1 only.
 */

export interface DashSong {
  rank: number;
  song: string;
  film: string;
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
}

export interface DashboardData {
  generatedAt: string;
  /** Active playlist-size preview, if any (one language, a year range); every other year and language follows config. */
  preview: Preview | null;
  thisYear: { minViewsPerDay: number | null; minAgeDays: number; size: number | null };
  /** Tagged mood → published playlist mood (config `moods`). */
  moods: Record<string, string>;
  languages: DashLanguage[];
  runs: { step: string; year: number | null; language: string | null; startedAt: string; status: string | null; youtubeUnits: number; claudeCostUsd: number }[];
  /** `limit` is what music may use today: `budget` minus the sports reserve (`reserveUntil`: a temporary override's end). */
  quota: { day: string; used: number; limit: number; budget: number; reserve: number; reserveUntil: string | null };
}

/**
 * Playlist-size preview (Health page): `size` songs a year for `language`, only for film years in `from`..`until`
 * (either bound optional). Read-only: config is never written.
 */
export type Preview = { language: string; size: number; from?: number; until?: number };

export function dashboardData(store: Store, cfg: MusicConfig, now: string, o: { preview?: Preview; dailyBudgetUnits: number }): DashboardData {
  const first = cfg.ranking.songsPerYear[0]!.from;
  const thisYear = Number(now.slice(0, 4));
  const pv = o.preview && cfg.languages[o.preview.language] ? o.preview : undefined;
  const perYear = (y: number, language: string) =>
    pv && language === pv.language && (pv.from === undefined || y >= pv.from) && (pv.until === undefined || y <= pv.until) ? pv.size : songsForYear(cfg, y, language);
  const today = now.slice(0, 10);

  const languages = Object.keys(cfg.languages).map((language): DashLanguage => {
    const complete = latestCompleteRankings<RankedSong>(store, language);
    const completeByYear = new Map(complete.map((r) => [r.year, r]));
    const shownByYear = new Map<number, { latest?: ReturnType<typeof latestRanking<RankedSong>>; shown?: ReturnType<typeof latestRanking<RankedSong>> }>();
    for (let year = thisYear; year >= first; year--) {
      const latest = latestRanking<RankedSong>(store, language, year);
      shownByYear.set(year, { latest, shown: completeByYear.get(year) ?? latest }); // browse what the catalog uses; else the incomplete one
    }
    const credits = creditsIndex(store, language, [...shownByYear.values()].flatMap((y) => y.shown?.songs ?? []));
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
            rank: s.rank, song: s.song, film: s.film, releaseDate: s.releaseDate, mood: s.mood, playlist: cfg.moods[s.mood as keyof typeof cfg.moods] ?? s.mood, views: s.views,
            videoId: s.videoId, kind: s.kind, kept, inWindow,
            singers: c.singers.map((a) => a.id), composers: c.composers.map((a) => a.id), lyricists: c.lyricists.map((a) => a.id), creditSource: c.source,
          };
        }),
      });
    }
    const catalog = buildCatalog({
      now, collections: cfg.collections.filter((c) => c.language === language), moods: cfg.moods, songsPerYear: perYear,
      thisYear: { minViewsPerDay: cfg.ranking.thisYearMinViewsPerDay, minAgeDays: cfg.ranking.thisYearMinAgeDays, size: cfg.ranking.thisYearSize },
      rankings: complete.map((r) => ({ language, year: r.year, version: r.version, createdAt: r.createdAt, songs: r.songs })),
    });
    const songsPerYear = (cfg.languages[language]?.songsPerYear ?? cfg.ranking.songsPerYear).map((x) => ({ from: x.from, songs: x.songs }));
    return { language, years, collections: catalog.collections, artists, songsPerYear, coverage };
  });

  const day = quotaDay(now);
  const reserve = sportsReserveAt(cfg, now);
  const override = cfg.budget.sportsReserveOverride;
  return {
    generatedAt: now, preview: pv ?? null, thisYear: { minViewsPerDay: cfg.ranking.thisYearMinViewsPerDay, minAgeDays: cfg.ranking.thisYearMinAgeDays, size: cfg.ranking.thisYearSize },
    moods: cfg.moods,
    languages,
    runs: recentMusicRuns(store, 8).map((r) => ({ step: r.step, year: r.year, language: r.language, startedAt: r.startedAt, status: r.status, youtubeUnits: r.youtubeUnits, claudeCostUsd: r.claudeCostUsd })),
    quota: {
      day, used: unitsUsedOn(store, day).total, limit: o.dailyBudgetUnits - reserve, budget: o.dailyBudgetUnits, reserve,
      reserveUntil: override && now < override.until ? override.until : null,
    },
  };
}

/** Parse `?lang=hindi&size=75&from=2015` (or `&until=2014`); undefined unless `lang` and a positive whole `size` are given. */
export function parsePreview(params: URLSearchParams): Preview | undefined {
  const language = params.get('lang');
  const size = Number(params.get('size'));
  if (!language || !Number.isInteger(size) || size < 1) return undefined;
  const year = (k: string) => {
    const v = params.get(k);
    const n = Number(v);
    return v !== null && v !== '' && Number.isInteger(n) && n > 0 ? n : undefined;
  };
  const from = year('from'), until = year('until');
  return { language, size, ...(from !== undefined ? { from } : {}), ...(until !== undefined ? { until } : {}) };
}

const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dashboard.html');

export function serveDashboard(o: { dbFile: string; cfg: () => MusicConfig; dailyBudgetUnits: number; port: number; log: (line: string) => void }): http.Server {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    try {
      if (url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(fs.readFileSync(PAGE, 'utf8'));
      } else if (url.pathname === '/api/data') {
        const store = new Store(o.dbFile);
        try {
          const data = dashboardData(store, o.cfg(), new Date().toISOString(), { preview: parsePreview(url.searchParams), dailyBudgetUnits: o.dailyBudgetUnits });
          res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
          res.end(JSON.stringify(data));
        } finally {
          store.close();
        }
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
