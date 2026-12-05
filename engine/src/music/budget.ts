import type { Transport } from '../http.ts';
import { markQuotaExhausted, noteQuotaProject, quotaDay, quotaExhausted, unitsUsedOn } from '../quota.ts';
import type { Store } from '../store.ts';
import { EndpointDailyLimitError, QuotaExceededError, QuotaLedger, YouTubeClient } from '../youtube/client.ts';
import { recordMusicCalls, type MusicRunStatus } from './store.ts';

/** A clean stop: the music budget is spent, or the project's quota is exhausted for the day. The next run continues. */
export class MusicStop extends Error {
  constructor(
    readonly reason: 'budget' | 'quota',
    message: string,
  ) {
    super(message);
  }
}

export interface MusicBudget {
  day: string;
  /** Project units used today when the run started (quota ledger). */
  usedAtStart: number;
  /** Music stops before the project's total usage today would pass this. */
  limit: number;
}

/**
 * The only way music reaches YouTube (docs/11-music/plan.md §5.4). Before every call the guard reads the quota ledger
 * (sports and music, including this run's attempted calls) and stops at `dailyBudgetUnits − sportsReserve`, or at
 * once if any component has marked today's quota exhausted. Each attempted call is persisted to `music_runs` before
 * it is sent, so the ledger always includes it.
 */
export function musicYouTube(o: {
  store: Store;
  transport: Transport;
  apiKey: string;
  runId: string;
  now: () => string;
  dailyBudgetUnits: number;
  sportsReserve: number;
  /** Optional cap on this run's own units (e.g. a short test run). */
  maxUnits?: number;
}): { youtube: YouTubeClient; budget: MusicBudget } {
  const { store } = o;
  const day = quotaDay(o.now());
  // A new key is a new project: earlier usage stops counting (quota.ts). The switch is dated at this run's own start,
  // so the run that first uses the new key counts toward it.
  const runStart = (store.db.prepare('SELECT started_at FROM music_runs WHERE id = ?').get(o.runId) as { started_at: string } | undefined)?.started_at;
  noteQuotaProject(store, o.apiKey, runStart ?? o.now());
  const usedAtStart = unitsUsedOn(store, day).total;
  const projectLimit = o.dailyBudgetUnits - o.sportsReserve;
  const limit = o.maxUnits === undefined ? projectLimit : Math.min(projectLimit, usedAtStart + o.maxUnits);
  const ledger = new QuotaLedger(
    (units, calls) => recordMusicCalls(store, o.runId, calls, units),
    (endpoint, cost) => {
      const exhausted = quotaExhausted(store, o.now());
      if (exhausted) throw new MusicStop('quota', `YouTube quota exhausted for ${exhausted.day} (by ${exhausted.source}); music resumes after midnight Pacific`);
      const used = unitsUsedOn(store, day).total;
      if (used + cost > limit) {
        throw new MusicStop(
          'budget',
          limit < projectLimit
            ? `Run cap reached before ${endpoint}: ${used - usedAtStart} units this run (--max-units ${o.maxUnits})`
            : `Music budget reached before ${endpoint}: ${used} of ${projectLimit} units used today (${o.dailyBudgetUnits} − sports reserve ${o.sportsReserve}); continues tomorrow`,
        );
      }
    },
  );
  return { youtube: new YouTubeClient(o.transport, o.apiKey, ledger), budget: { day, usedAtStart, limit } };
}

/**
 * Map a stop to a run status. YouTube's own quota signal marks the shared quota day, so sports and music both stop
 * until midnight Pacific. Returns undefined for errors that are real failures.
 */
export function classifyStop(store: Store, err: unknown, now: string): { status: MusicRunStatus; message: string } | undefined {
  if (err instanceof MusicStop) return { status: err.reason === 'quota' ? 'quota_exhausted' : 'budget_limited', message: err.message };
  // Only this endpoint is capped for the day: a clean stop, without marking the shared quota day exhausted.
  if (err instanceof EndpointDailyLimitError) return { status: 'budget_limited', message: `${err.message}; continues after midnight Pacific` };
  if (err instanceof QuotaExceededError) {
    markQuotaExhausted(store, now, 'music');
    return { status: 'quota_exhausted', message: `${err.message}; YouTube work stops until midnight Pacific` };
  }
  return undefined;
}
