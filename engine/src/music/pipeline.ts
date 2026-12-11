import type { Transport } from '../http.ts';
import type { Store } from '../store.ts';
import { QuotaExceededError, type YouTubeClient } from '../youtube/client.ts';
import { classifyStop, MusicStop } from './budget.ts';
import { musicChannels, songsForYear, type MusicConfig } from './config.ts';
import { curateYear, musicCatalog, type CurateReport } from './curate.ts';
import { refreshFilms, type FilmsReport } from './films.ts';
import { listChannelPlaylists, mirrorChannelPlaylists, mirrorChannels, type MirrorSummary, type PlaylistIndex } from './mirror.ts';
import { rollOvers, suggestThreshold, thinFilms, thisYearScores, windowYears, type MusicCatalog, type RankedSong, type RollOver, type ThinFilm } from './rank.ts';
import { TmdbAuthError } from './sources/tmdb.ts';
import { collectViews, newViewsReport, trackedVideoIds, type ViewsReport } from './views.ts';
import {
  countFirstSeenAfter, filmsFor, latestCompleteRankings, latestRanking, mirrorProgress, recoveryListId, saveMirrorProgress, uploadsCoverage, type MusicRunStatus,
} from './store.ts';
import { ClaudeNeedsUser, loadTracklists, yearCandidates, type ClaudeClient } from './tag.ts';
import { norm } from './text.ts';
import { refreshTags, type TagRefreshReport } from './tags-saavn.ts';
import type { PlaylistRead } from './sources/jiosaavn.ts';

/**
 * Multi-step music runs (docs/11-music/plan.md §5.7, §5.9 Slice 8): `backfill`, `recent` and `weekly`. Each is an
 * ordered list of the single steps (films, mirror, playlist recovery, curate, catalog), every one already resumable
 * and idempotent, so a run that stops anywhere is completed by running it again.
 *
 * - A budget or quota stop, a credentials problem or a failure halts the run: no later YouTube or Claude step runs.
 *   The catalog is still rebuilt, because it reads only complete snapshots (year-level last-known-good).
 * - A degraded step (JioSaavn errors, skipped Claude chunks) is reported and the run continues.
 * - Nothing is published to YouTube (owner decision 2026-12-11): the catalog is built in memory for the run's report.
 */

export interface RecoverReport {
  /** Channels whose uploads listing does not reach the year, and that were searched through their playlists. */
  channels: string[];
  playlistsRead: number;
  added: number;
}

/** The single steps a run is made of. Live implementations in `liveSteps`; tests pass fakes. */
export interface PipelineSteps {
  films(language: string, year: number): Promise<FilmsReport>;
  mirror(language: string): Promise<MirrorSummary>;
  /** Read capped channels' playlists that name one of the year's films (the 20,000-upload listing cap, plan §3). */
  recover(language: string, year: number, mirror: MirrorSummary): Promise<RecoverReport>;
  curate(language: string, year: number): Promise<CurateReport>;
  catalog(): MusicCatalog;
  /** Weekly view history (chart-playlists.md §4): re-read the tracked songs' views and keep one reading per cycle. */
  views(languages: string[]): Promise<ViewsReport>;
  /** JioSaavn editorial tags of one language (jiosaavn-tags.md §5.1): reads JioSaavn only, never YouTube. */
  tags(language: string): Promise<TagRefreshReport[]>;
}

export interface StepRecord {
  step: string;
  language?: string;
  year?: number;
  status: MusicRunStatus | 'skipped';
  note?: string;
}

export interface ThisYearReport {
  language: string;
  years: number[];
  /** Released songs inside the rolling window, and how many are old enough to be judged. */
  inWindow: number;
  oldEnough: number;
  threshold: number | null;
  /** This Year size (top N above the floor), or null for every song above it. */
  size: number | null;
  /** Songs at or above the current threshold. */
  qualifying: number | null;
  /** T that would admit about 100, 125 and 150 songs (null: not enough songs old enough yet). */
  suggestions: { target: number; threshold: number | null }[];
  top: { song: string; film: string; viewsPerDay: number }[];
}

export interface PipelineReport {
  command: 'backfill' | 'recent' | 'weekly';
  status: MusicRunStatus;
  steps: StepRecord[];
  issues: string[];
  /** Why the run halted early, if it did. The next run continues. */
  halted?: string;
  thinFilms: { language: string; year: number; films: ThinFilm[] }[];
  thisYear: ThisYearReport[];
  rollOvers: RollOver[];
  catalog?: { collections: { id: string; songs: number }[] };
  views?: ViewsReport;
  tags?: TagRefreshReport[];
}

// Worst first: a degraded run that later hits the budget still exits 3, so its issues are seen.
const SEVERITY: MusicRunStatus[] = ['failed', 'needs_user', 'degraded', 'quota_exhausted', 'budget_limited', 'ok'];
const worse = (a: MusicRunStatus, b: MusicRunStatus): MusicRunStatus => (SEVERITY.indexOf(a) <= SEVERITY.indexOf(b) ? a : b);

export interface PipelineContext {
  store: Store;
  cfg: MusicConfig;
  steps: PipelineSteps;
  now: () => string;
  log?: (line: string) => void;
}

/** Runs steps in order, records each, and halts on a stop. */
class Run {
  readonly report: PipelineReport;
  constructor(
    private readonly ctx: PipelineContext,
    command: PipelineReport['command'],
  ) {
    this.report = { command, status: 'ok', steps: [], issues: [], thinFilms: [], thisYear: [], rollOvers: [] };
  }

  get halted(): boolean {
    return this.report.halted !== undefined;
  }

  log(line: string): void {
    this.ctx.log?.(line);
  }

  degrade(issues: string[], where: string): void {
    if (!issues.length) return;
    this.report.issues.push(...issues.map((i) => `${where}: ${i}`));
    this.report.status = worse(this.report.status, 'degraded');
  }

  skip(step: string, language: string | undefined, year: number | undefined, note: string): void {
    this.report.steps.push({ step, language, year, status: 'skipped', note });
    this.log(`· ${step}${language ? ` ${language}` : ''}${year ? ` ${year}` : ''}: skipped (${note})`);
  }

  /** Run one step. On a stop, record it, halt the run and return undefined. */
  async step<T>(step: string, language: string | undefined, year: number | undefined, fn: () => Promise<T> | T): Promise<T | undefined> {
    if (this.halted) return undefined;
    const where = [step, language, year].filter(Boolean).join(' ');
    this.log(`▸ ${where}`);
    try {
      const out = await fn();
      this.report.steps.push({ step, language, year, status: 'ok' });
      return out;
    } catch (err) {
      let status: MusicRunStatus;
      let message = (err as Error).message;
      const stop = err instanceof MusicStop || err instanceof QuotaExceededError ? classifyStop(this.ctx.store, err, this.ctx.now()) : undefined;
      if (stop) {
        status = stop.status;
        message = stop.message;
      } else if (err instanceof TmdbAuthError || err instanceof ClaudeNeedsUser) {
        status = 'needs_user';
      } else {
        status = 'failed';
      }
      this.report.steps.push({ step, language, year, status, note: message });
      this.report.status = worse(this.report.status, status);
      this.report.halted = `${where}: ${message}`;
      this.log(`${status === 'failed' ? 'FAILED' : status === 'needs_user' ? 'NEEDS USER' : 'STOPPED'} ${where}: ${message}`);
      return undefined;
    }
  }

  /** The catalog reads only complete snapshots, so it is rebuilt even after a halt (but not after a crash). */
  async catalog(): Promise<MusicCatalog | undefined> {
    if (this.report.status === 'failed') return undefined;
    const halted = this.report.halted;
    this.report.halted = undefined;
    const c = await this.step('catalog', undefined, undefined, () => this.ctx.steps.catalog());
    this.report.halted ??= halted;
    if (c) {
      this.report.catalog = { collections: c.collections.map((col) => ({ id: col.id, songs: col.songs.length })) };
      this.degrade(c.issues, 'catalog');
    }
    return c;
  }

  /**
   * JioSaavn tags, on the catalog's terms (jiosaavn-tags.md §5.1): they need only finished rankings and JioSaavn, so they
   * run even after a budget, quota or credentials stop, but not after a crash. A failed tag keeps its songs (degraded).
   */
  async tags(languages: string[]): Promise<void> {
    if (this.report.status === 'failed') return;
    const halted = this.report.halted;
    this.report.halted = undefined;
    for (const language of languages) {
      const r = await this.step('tags', language, undefined, () => this.ctx.steps.tags(language));
      if (!r) break;
      (this.report.tags ??= []).push(...r);
      this.degrade(r.filter((t) => t.status === 'failed').map((t) => `${t.tag}: kept the previous songs (${t.note})`), `tags ${language}`);
    }
    this.report.halted ??= halted;
  }

  finish(): PipelineReport {
    if (!this.halted) this.report.steps.push({ step: 'publish', status: 'skipped', note: 'deferred until the YouTube quota increase (plan §5.9)' });
    return this.report;
  }
}

/** Curate one year and record the result; a Claude outage stops the run's remaining curation (degraded). */
async function curate(run: Run, ctx: PipelineContext, language: string, year: number, thinSince: string): Promise<boolean> {
  const c = await run.step('curate', language, year, () => ctx.steps.curate(language, year));
  if (!c) return false;
  run.log(`  ranking v${c.version} ${c.complete ? 'complete' : 'INCOMPLETE'}: ${c.songs} songs${c.incomplete.length ? ` (${c.incomplete.join('; ')})` : ''}`);
  run.degrade(c.tag?.issues ?? [], `curate ${language} ${year}`);
  if (!c.complete) run.degrade(c.incomplete.map((i) => `incomplete: ${i}; the catalog keeps this year's last complete snapshot`), `curate ${language} ${year}`);
  const snap = latestRanking<RankedSong>(ctx.store, language, year);
  // Only films with music: a composer credit or a verified track list (TMDB popularity alone surfaces OTT films with no songs).
  const films = filmsFor(ctx.store, language, year);
  const tracklists = loadTracklists(ctx.store, language, films);
  const withMusic = films.filter((f) => f.composers.length > 0 || ['composer_match', 'exact_year'].includes(tracklists.get(f.tmdbId)?.verification ?? ''));
  const thin = thinFilms(withMusic, snap?.songs ?? [], thinSince, ctx.cfg.weekly.thinFilms);
  if (thin.length) run.report.thinFilms.push({ language, year, films: thin });
  if (c.tag?.stopped === 'unavailable') {
    run.report.halted = `curate ${language} ${year}: Claude unavailable; the next run continues`;
    return false;
  }
  return true;
}

/** Why a past year needs curating again, or undefined when its latest snapshot is complete and nothing new arrived. */
export function curateReason(store: Store, cfg: MusicConfig, language: string, year: number): string | undefined {
  const latest = latestRanking(store, language, year);
  if (!latest) return 'not curated yet';
  if (!latest.complete) return 'last snapshot incomplete';
  const films = filmsFor(store, language, year);
  const candidates = yearCandidates(
    { store, channelIds: musicChannels(cfg, language).map((c) => c.id), year, duration: cfg.ranking.durationSeconds },
    films, loadTracklists(store, language, films),
  );
  const fresh = countFirstSeenAfter(store, candidates.map((c) => c.videoId), latest.createdAt);
  return fresh ? `${fresh} candidate video(s) mirrored since the last snapshot` : undefined;
}

/**
 * `backfill --lang --from --to`: newest year first (plan §1: playlists fill from the top, no moves). The mirror runs
 * first (incremental, resumes an unfinished first pass); then per year: films if none are stored, playlist recovery
 * for capped channels, and curation unless the year's latest snapshot is complete with nothing new since (`redo`
 * curates anyway). Stops at the budget; the next run continues with the first unfinished step.
 */
export async function backfill(ctx: PipelineContext, o: { language: string; from: number; to: number; redo?: boolean }): Promise<PipelineReport> {
  const run = new Run(ctx, 'backfill');
  const { language } = o;
  const mirror = await run.step('mirror', language, undefined, () => ctx.steps.mirror(language));
  if (mirror) run.degrade(mirror.issues, `mirror ${language}`);
  for (let year = o.to; year >= o.from && !run.halted; year--) {
    if (!filmsFor(ctx.store, language, year).length) {
      const f = await run.step('films', language, year, () => ctx.steps.films(language, year));
      if (f) run.degrade(f.issues, `films ${language} ${year}`);
    }
    if (!mirror) break;
    const rec = await run.step('recover', language, year, () => ctx.steps.recover(language, year, mirror));
    if (rec?.channels.length) run.log(`  playlists of ${rec.channels.join(', ')}: ${rec.playlistsRead} read, ${rec.added} new video(s)`);
    if (run.halted) break;
    const reason = o.redo ? 'redo' : curateReason(ctx.store, ctx.cfg, language, year);
    if (!reason) {
      run.skip('curate', language, year, 'latest snapshot complete, nothing new');
      continue;
    }
    run.log(`  curating: ${reason}`);
    await curate(run, ctx, language, year, ctx.now());
  }
  await run.catalog();
  return run.finish();
}

/**
 * `recent --lang`: re-curate the film years that still have films inside the rolling 12-month window (fresh views,
 * new uploads), then score This Year. Fetches films only for a window year with none stored (weekly refreshes them).
 */
export async function recent(ctx: PipelineContext, o: { language: string }): Promise<PipelineReport> {
  const run = new Run(ctx, 'recent');
  await recentSteps(run, ctx, o.language, false);
  await run.catalog();
  return run.finish();
}

async function recentSteps(run: Run, ctx: PipelineContext, language: string, filmsDone: boolean): Promise<void> {
  const years = windowYears(ctx.now());
  // A film released in the last two weeks has had little time to gather uploads: not a gap yet.
  const thinSince = new Date(Date.parse(ctx.now()) - 14 * 86_400_000).toISOString();
  for (const year of years) {
    if (!filmsDone && !filmsFor(ctx.store, language, year).length) {
      const f = await run.step('films', language, year, () => ctx.steps.films(language, year));
      if (f) run.degrade(f.issues, `films ${language} ${year}`);
    }
    if (run.halted || !(await curate(run, ctx, language, year, thinSince))) break;
  }
  run.report.thisYear.push(thisYearReport(ctx, language, years));
}

/** This Year scoring from the latest complete snapshots, and the threshold T that would admit 100, 125 and 150 songs. */
export function thisYearReport(ctx: Pick<PipelineContext, 'store' | 'cfg' | 'now'>, language: string, years: number[]): ThisYearReport {
  const rankings = latestCompleteRankings<RankedSong>(ctx.store, language)
    .filter((r) => years.includes(r.year))
    .map((r) => ({ language, year: r.year, version: r.version, createdAt: r.createdAt, songs: r.songs }));
  const scores = thisYearScores(rankings, ctx.now(), ctx.cfg.ranking.thisYearMinAgeDays);
  const t = ctx.cfg.ranking.thisYearMinViewsPerDay;
  const judged = scores.filter((s) => s.oldEnough);
  return {
    language, years, inWindow: scores.length, oldEnough: judged.length, threshold: t, size: ctx.cfg.ranking.thisYearSize,
    qualifying: t === null ? null : judged.filter((s) => s.viewsPerDay >= t).length,
    suggestions: [100, 125, 150].map((target) => ({ target, threshold: suggestThreshold(scores, target) ?? null })),
    top: judged.slice(0, 10).map((s) => ({ song: s.song, film: s.film, viewsPerDay: Math.round(s.viewsPerDay) })),
  };
}

/**
 * `weekly` (plan §5.7): views first (chart-playlists.md §4: one reading every week, before the expensive steps can
 * spend the budget; the mirror refresh then skips the rows it just read) → per weekly language, films and track lists
 * for the window years → mirror (new uploads, view refresh) → recent (re-curate window years); then the catalog,
 * which applies roll-over at each film's anniversary, and the JioSaavn tags (after a halt too, as the catalog). `since`
 * is when the previous weekly run finished, for the roll-over report. Nothing is published (YouTube publishing dropped 2026-12-11).
 */
export async function weekly(ctx: PipelineContext, o: { languages: string[]; since?: string }): Promise<PipelineReport> {
  const run = new Run(ctx, 'weekly');
  const years = windowYears(ctx.now());
  const v = await run.step('views', undefined, undefined, () => ctx.steps.views(o.languages));
  if (v) run.report.views = v;
  for (const language of o.languages) {
    if (run.halted) break;
    for (const year of years) {
      const f = await run.step('films', language, year, () => ctx.steps.films(language, year));
      if (f) run.degrade(f.issues, `films ${language} ${year}`);
    }
    const m = await run.step('mirror', language, undefined, () => ctx.steps.mirror(language));
    if (m) run.degrade(m.issues, `mirror ${language}`);
    if (run.halted) break;
    await recentSteps(run, ctx, language, true);
  }
  await run.catalog();
  await run.tags(o.languages);
  if (o.since) {
    run.report.rollOvers = rollOvers(
      o.languages.flatMap((language) => latestCompleteRankings<RankedSong>(ctx.store, language).map((r) => ({ language, year: r.year, version: r.version, createdAt: r.createdAt, songs: r.songs }))),
      o.since, ctx.now(), (y, l) => songsForYear(ctx.cfg, y, l),
    );
  }
  return run.finish();
}

// ---- Live steps ---------------------------------------------------------------------------

/** A channel's uploads listing is capped when YouTube reports this many more videos than the listing stored. */
const CAP_SLACK = 500;

export function liveSteps(o: {
  store: Store;
  cfg: MusicConfig;
  runId: string;
  now: () => string;
  log?: (line: string) => void;
  youtube: YouTubeClient;
  claude: ClaudeClient;
  tmdb: Transport;
  saavn: Transport;
  /** The run's start: view readings carry its quota day (one cycle even across midnight). */
  runStartedAt?: string;
}): PipelineSteps {
  const { store, cfg, now, log } = o;
  const mirrorCtx = { store, youtube: o.youtube, now, log };
  const indexes = new Map<string, PlaylistIndex>(); // listed once per channel per run
  const playlists = new Map<string, PlaylistRead>(); // JioSaavn lists read once per run
  return {
    films: (language, year) => refreshFilms({ store, language, year, tmdbLanguage: cfg.languages[language]!.tmdbLanguage, now, tracklists: true, tmdb: o.tmdb, saavn: o.saavn, log }),

    mirror: async (language) => {
      const summary: MirrorSummary = { channels: [], refreshed: 0, issues: [] };
      await mirrorChannels(mirrorCtx, musicChannels(cfg, language), { refreshBefore: new Date(Date.parse(now()) - cfg.mirror.refreshAfterDays * 86_400_000).toISOString() }, summary);
      return summary;
    },

    recover: async (language, year, mirror) => {
      const report: RecoverReport = { channels: [], playlistsRead: 0, added: 0 };
      const since = `${year - 1}-06-01`; // candidates start here (soundtracks arrive before films)
      const names = [...new Set(filmsFor(store, language, year).flatMap((f) => [f.title, ...(f.altTitles ?? [])].map(norm)))].filter((n) => n.length >= 4);
      const match = (title: string) => {
        const t = ` ${norm(title)} `;
        return t.includes(` ${year} `) || names.some((n) => t.includes(` ${n} `));
      };
      for (const ch of musicChannels(cfg, language)) {
        const info = mirror.channels.find((c) => c.channelId === ch.id);
        const cov = uploadsCoverage(store, ch.id);
        const capped = info?.videoCount !== undefined && info.videoCount - cov.stored > CAP_SLACK;
        if (!capped || (cov.oldest !== null && cov.oldest <= since)) continue;
        const marker = recoveryListId(year);
        if (mirrorProgress(store, ch.id, marker)?.phase === 'done') continue;
        report.channels.push(ch.name);
        let index = indexes.get(ch.id);
        if (!index) indexes.set(ch.id, (index = await listChannelPlaylists(mirrorCtx, ch.id)));
        const r = await mirrorChannelPlaylists(mirrorCtx, ch, match, [], index);
        report.playlistsRead += r.lists.length;
        report.added += r.lists.reduce((n, l) => n + l.added, 0);
        const at = now();
        store.tx(() =>
          saveMirrorProgress(store, {
            channelId: ch.id, listId: marker, phase: 'done', pageToken: null, pages: 0, items: r.index.matched, newestPublishedAt: null, startedAt: at, updatedAt: at, completedAt: at,
          }),
        );
      }
      return report;
    },

    curate: (language, year) =>
      curateYear({
        store, claude: o.claude, runId: o.runId, language, year, channelIds: musicChannels(cfg, language).map((c) => c.id), duration: cfg.ranking.durationSeconds,
        model: cfg.claude.parse.model, effort: cfg.claude.parse.effort, moodModel: cfg.claude.mood.model, moodEffort: cfg.claude.mood.effort, now, log, cfg,
      }),

    catalog: () => musicCatalog(store, cfg, now()),

    tags: (language) => refreshTags({ store, cfg, transport: o.saavn, language, now, log, cache: playlists }),

    views: (languages) => collectViews({ store, youtube: o.youtube, now, log }, trackedVideoIds(store, cfg, now(), languages), newViewsReport(o.runStartedAt ?? now())),
  };
}
