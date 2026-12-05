import type { Store } from './store.ts';

/**
 * Project-wide YouTube quota day (user decision 2026-10-03): the publisher may use the project's full daily
 * quota. Once YouTube reports the quota exhausted (from discovery, catalog refresh or publishing), YouTube work
 * stops for the rest of that Pacific-time day and resumes after midnight Pacific, when the quota resets.
 * Nothing is lost: discovery scans back to the oldest event it is still searching for.
 */

const KEY = 'quota_exhausted_day';

/** Pacific-time quota day (YouTube resets quota at midnight Pacific). */
export function quotaDay(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

export function markQuotaExhausted(store: Store, now: string, source: string): void {
  store.setMeta(KEY, JSON.stringify({ day: quotaDay(now), at: now, source }));
}

export interface QuotaUsage {
  day: string;
  total: number;
  /** discovery, publish (sports and music publisher runs), music (music steps), plus each `quota_usage` component (e.g. catalog). */
  byComponent: Record<string, number>;
}

/**
 * Quota ledger (docs/11-music/plan.md §5.4): YouTube units used on one Pacific quota day by every component
 * that shares the project's quota. Discovery runs count on the day they started, from the quota they record when
 * they finish; publisher, music and `quota_usage` rows count attempted calls as they are made.
 */
export function unitsUsedOn(store: Store, day: string): QuotaUsage {
  // A Pacific day lies within [day 00:00Z, day+2 00:00Z); filter precisely by quotaDay().
  const start = `${day}T00:00:00.000Z`;
  const end = new Date(Date.parse(start) + 2 * 86_400_000).toISOString();
  const discovery = store
    .discoveryRunsStartedBetween(start, end)
    .filter((r) => quotaDay(r.startedAt) === day)
    .reduce((n, r) => n + r.units, 0);
  const byComponent: Record<string, number> = { discovery, publish: store.publishUnitsOn(day), music: store.musicUnitsOn(day) };
  for (const [component, units] of Object.entries(store.quotaUsageOn(day))) byComponent[component] = (byComponent[component] ?? 0) + units;
  return { day, total: Object.values(byComponent).reduce((a, b) => a + b, 0), byComponent };
}

/**
 * Persist a component run's attempted units to `quota_usage` as each call is made (pass as a QuotaLedger
 * listener). The quota day is fixed when the run starts, matching how publisher runs are counted.
 */
export function quotaUsageRecorder(store: Store, component: string, runId: string, now: () => string): (units: number) => void {
  const day = quotaDay(now());
  return (units) => store.recordQuotaUsage({ component, runId, quotaDay: day, units, at: now() });
}

/** The exhaustion record for the current quota day, if YouTube quota already ran out today. */
export function quotaExhausted(store: Store, now: string): { day: string; at: string; source: string } | undefined {
  const raw = store.getMeta(KEY);
  if (!raw) return undefined;
  const r = JSON.parse(raw) as { day: string; at: string; source: string };
  return r.day === quotaDay(now) ? r : undefined;
}
