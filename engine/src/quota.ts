import { createHash } from 'node:crypto';
import type { Store } from './store.ts';

/**
 * Project-wide YouTube quota day (user decision 2026-10-03): the publisher may use the project's full daily
 * quota. Once YouTube reports the quota exhausted (from discovery, catalog refresh or publishing), YouTube work
 * stops for the rest of that Pacific-time day and resumes after midnight Pacific, when the quota resets.
 * Nothing is lost: discovery scans back to the oldest event it is still searching for.
 */

const KEY = 'quota_exhausted_day';
const PROJECT_KEY = 'quota_project';

/**
 * The Google Cloud project whose quota the ledger counts, identified by a fingerprint of its API key (never the key).
 * Quota is per project, so when the key changes (user, 2026-12-05: a newly approved key), usage recorded under the old
 * key no longer counts: the ledger counts only runs started at or after `since`, and an exhaustion mark set before it
 * is ignored. One key is in use at a time (ADR-017).
 */
export interface QuotaProject {
  fingerprint: string;
  /** When this key was first seen; '' for the key in use before projects were tracked (all history counts). */
  since: string;
}

export const keyFingerprint = (apiKey: string): string => createHash('sha256').update(apiKey).digest('hex').slice(0, 12);

export function currentQuotaProject(store: Store): QuotaProject | undefined {
  const raw = store.getMeta(PROJECT_KEY);
  return raw ? (JSON.parse(raw) as QuotaProject) : undefined;
}

/**
 * Record the API key in use. The first key recorded keeps all history (`since` ''); a different key starts a new
 * project at `now`. Call before any YouTube request is counted.
 */
export function noteQuotaProject(store: Store, apiKey: string, now: string): QuotaProject {
  const fingerprint = keyFingerprint(apiKey);
  const cur = currentQuotaProject(store);
  if (cur?.fingerprint === fingerprint) return cur;
  const next: QuotaProject = { fingerprint, since: cur ? now : '' };
  store.setMeta(PROJECT_KEY, JSON.stringify(next));
  return next;
}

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
    .filter((r) => quotaDay(r.startedAt) === day && r.startedAt >= (currentQuotaProject(store)?.since ?? ''))
    .reduce((n, r) => n + r.units, 0);
  const since = currentQuotaProject(store)?.since ?? '';
  const byComponent: Record<string, number> = { discovery, publish: store.publishUnitsOn(day, since), music: store.musicUnitsOn(day, since) };
  for (const [component, units] of Object.entries(store.quotaUsageOn(day, since))) byComponent[component] = (byComponent[component] ?? 0) + units;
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
  if (r.at < (currentQuotaProject(store)?.since ?? '')) return undefined; // marked under a previous key's project
  return r.day === quotaDay(now) ? r : undefined;
}
