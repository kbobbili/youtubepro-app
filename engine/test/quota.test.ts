import { describe, expect, it } from 'vitest';
import { markQuotaExhausted, quotaDay, quotaExhausted, quotaUsageRecorder, unitsUsedOn } from '../src/quota.ts';
import { Store } from '../src/store.ts';
import { QuotaLedger } from '../src/youtube/client.ts';

describe('quota day', () => {
  it('an exhausted quota stops YouTube work for the rest of the Pacific day and resumes automatically after midnight Pacific', () => {
    const store = new Store(':memory:');
    markQuotaExhausted(store, '2026-10-04T02:00:00.000Z', 'publish'); // Oct 3, 7 PM Pacific
    expect(quotaExhausted(store, '2026-10-04T06:59:00.000Z')).toMatchObject({ day: '2026-10-03', source: 'publish' });
    expect(quotaExhausted(store, '2026-10-04T07:00:00.000Z')).toBeUndefined(); // midnight Pacific: new quota day
    expect(quotaDay('2026-10-04T07:00:00.000Z')).toBe('2026-10-04');
  });
});

/** A finished discovery run that used `units` YouTube units. */
function discoveryRun(store: Store, id: string, startedAt: string, units: number | undefined): void {
  store.startRun({ id, sport: 'nfl', cohort: 'personal', kind: 'prospective', startedAt, window: { start: startedAt, end: startedAt }, config: {} });
  store.finishRun(id, startedAt, 'ok', [], units === undefined ? {} : { calls: {}, estimatedUnits: units });
}

function publishRun(store: Store, id: string, startedAt: string, units: number): void {
  store.startPublishRun({ id, startedAt, quotaDay: quotaDay(startedAt), mode: 'apply' });
  store.recordPublishCalls(id, {}, units);
}

function musicRun(store: Store, id: string, day: string, units: number): void {
  store.db.prepare('INSERT INTO music_runs (id, step, started_at, quota_day, youtube_units) VALUES (?,?,?,?,?)').run(id, 'mirror', `${day}T12:00:00.000Z`, day, units);
}

describe('quota ledger', () => {
  it('sums every component once, on the Pacific day it ran', () => {
    const store = new Store(':memory:');
    // 2026-12-04 Pacific = 2026-12-04T08:00Z .. 2026-12-05T08:00Z (PST).
    discoveryRun(store, 'd-before', '2026-12-04T07:59:00.000Z', 1000); // Dec 3 Pacific
    discoveryRun(store, 'd1', '2026-12-04T08:00:00.000Z', 30);
    discoveryRun(store, 'd2', '2026-12-05T07:59:00.000Z', 12); // still Dec 4 Pacific, next UTC day
    discoveryRun(store, 'd-unfinished', '2026-12-04T09:00:00.000Z', undefined); // records units only when it finishes
    discoveryRun(store, 'd-after', '2026-12-05T08:00:00.000Z', 500);
    publishRun(store, 'p1', '2026-12-04T10:00:00.000Z', 340);
    publishRun(store, 'p-other-day', '2026-12-05T09:00:00.000Z', 99);
    musicRun(store, 'm1', '2026-12-04', 700);
    store.recordQuotaUsage({ component: 'catalog', runId: 'c1', quotaDay: '2026-12-04', units: 4, at: 'x' });
    store.recordQuotaUsage({ component: 'catalog', runId: 'c2', quotaDay: '2026-12-04', units: 2, at: 'x' });

    expect(unitsUsedOn(store, '2026-12-04')).toEqual({
      day: '2026-12-04', total: 30 + 12 + 340 + 700 + 6, byComponent: { discovery: 42, publish: 340, music: 700, catalog: 6 },
    });
    expect(unitsUsedOn(store, '2026-12-03').byComponent.discovery).toBe(1000);
    expect(unitsUsedOn(store, '2026-12-05').total).toBe(500 + 99);
  });

  it('catalog revalidation persists its units before each call, so a crashed run still counts', () => {
    const store = new Store(':memory:');
    let t = '2026-12-04T20:00:00.000Z';
    const ledger = new QuotaLedger(quotaUsageRecorder(store, 'catalog', 'c1', () => t));
    ledger.record('videos');
    ledger.record('videos');
    t = '2026-12-05T09:00:00.000Z'; // crosses midnight Pacific mid-run: the run stays on the day it started
    ledger.record('videos');
    expect(store.quotaUsageOn('2026-12-04')).toEqual({ catalog: 3 });
    expect(unitsUsedOn(store, '2026-12-05').total).toBe(0);
  });
});
