import { describe, expect, it } from 'vitest';
import type { JsonResponse, Transport } from '../src/http.ts';
import { classifyStop, musicYouTube } from '../src/music/budget.ts';
import { loadMusicConfig } from '../src/music/config.ts';
import type { RankedSong } from '../src/music/rank.ts';
import { saveRanking, startMusicRun, staleMusicVideoIds, upsertMusicVideo } from '../src/music/store.ts';
import {
  collectViews, freshCycle, intervals, newHits, newViewsReport, trackedVideoIds, trending, TREND, weekGains, weekly, type Reading,
} from '../src/music/views.ts';
import { quotaDay } from '../src/quota.ts';
import { Store } from '../src/store.ts';

const NOW = '2026-12-05T20:00:00.000Z'; // quota day 2026-12-05
const cfg = loadMusicConfig();
const R = (...xs: [string, number][]): Reading[] => xs.map(([checkedOn, views]) => ({ checkedOn, views }));

// ---- Sampling (§4.1) -------------------------------------------------------------------------------------------

describe('weekly gains: non-overlapping intervals', () => {
  it('no history or one reading: no gain; three readings a week apart: this week and one prior gain', () => {
    expect(weekly([], '2026-12-05')).toBeNull();
    expect(weekly(R(['2026-12-05', 100]), '2026-12-05')).toBeNull();
    expect(weekly(R(['2026-11-21', 100], ['2026-11-28', 200], ['2026-12-05', 500]), '2026-12-05')).toMatchObject({ current: { gain: 300, days: 7 }, prior: [100] });
  });

  it('a mid-week rerun does not add an interval; it is skipped until a reading at least 6 days older', () => {
    const iv = intervals(R(['2026-11-28', 1000], ['2026-12-02', 1500], ['2026-12-05', 1700]));
    expect(iv).toHaveLength(1);
    expect(iv[0]).toMatchObject({ from: '2026-11-28', to: '2026-12-05', days: 7, gain: 700 });
  });

  it('normalises every interval to 7 days: 6 and 13 days alike; a gap over 14 days ends the chain', () => {
    expect(intervals(R(['2026-11-29', 0], ['2026-12-05', 600]))[0]).toMatchObject({ days: 6, gain: 700 });
    expect(intervals(R(['2026-11-22', 0], ['2026-12-05', 1300]))[0]).toMatchObject({ days: 13, gain: 700 });
    expect(intervals(R(['2026-11-15', 0], ['2026-12-05', 2000]))).toEqual([]);
    expect(intervals(R(['2026-11-01', 0], ['2026-11-21', 10], ['2026-11-28', 20], ['2026-12-05', 40]))).toHaveLength(2); // stops at the 20-day gap
  });

  it('a zero or negative interval is never used and invalidates the next one: a frozen count then catch-up does not count', () => {
    const iv = intervals(R(['2026-11-21', 100], ['2026-11-28', 100], ['2026-12-05', 900]));
    expect(iv.map((x) => x.valid)).toEqual([false, false]);
    expect(weekly(R(['2026-11-21', 100], ['2026-11-28', 100], ['2026-12-05', 900]), '2026-12-05')).toBeNull();
    // A correction (negative) before valid weeks: excluded from the baseline, and the week after it too.
    const w = weekly(R(['2026-10-31', 500], ['2026-11-07', 400], ['2026-11-14', 450], ['2026-11-21', 500], ['2026-11-28', 600], ['2026-12-05', 900]), '2026-12-05')!;
    expect(w.prior).toEqual([100, 50]); // 11-21→28 and 11-14→21; 11-07→14 follows the correction; the correction itself
  });

  it('baseline: up to the 4 newest valid prior gains; the fifth is not used', () => {
    const w = weekly(R(['2026-10-24', 0], ['2026-10-31', 10_000], ['2026-11-07', 11_000], ['2026-11-14', 13_000], ['2026-11-21', 16_000], ['2026-11-28', 20_000], ['2026-12-05', 30_000]), '2026-12-05')!;
    expect(w.current.gain).toBe(10_000);
    expect(w.prior).toEqual([4000, 3000, 2000, 1000]); // 10,000 (the oldest) is the fifth
  });

  it('freshness: only the latest cycle, and only while it is at most 9 days old', () => {
    expect(freshCycle('2026-11-28', NOW)).toBe('2026-11-28');
    expect(freshCycle('2026-11-25', NOW)).toBeNull(); // 10 days: collection stopped
    expect(freshCycle(null, NOW)).toBeNull();
    // A partial run missed this song: its newest reading is a week old, so it sits out even though that is within 9 days.
    expect(weekly(R(['2026-11-21', 0], ['2026-11-28', 1000]), '2026-12-05')).toBeNull();
  });
});

// ---- Trending (§4.2) --------------------------------------------------------------------------------------------

describe('Trending this week: momentum', () => {
  const week = (usual: number, gain: number, base = 1_000_000_000): Reading[] =>
    R(['2026-11-21', base], ['2026-11-28', base + usual], ['2026-12-05', base + usual + gain]);

  it('ranks by momentum: an old song at 7× usual beats a 1B song at its usual pace, which never appears', () => {
    const h = new Map([['big', week(5_000_000, 5_000_000)], ['old', week(200_000, 1_400_000, 10_000_000)], ['mid', week(500_000, 1_500_000, 50_000_000)]]);
    const t = trending(h, h.keys(), '2026-12-05')!;
    expect(t.songs).toEqual([
      { videoId: 'old', gain: 1_400_000, usual: 200_000, momentum: 7 },
      { videoId: 'mid', gain: 1_500_000, usual: 500_000, momentum: 3 },
    ]);
    expect(t).toMatchObject({ since: '2026-11-28', until: '2026-12-05' });
  });

  it('eligibility is separate from order: under 100k gained or under 2× is dropped; none eligible is null', () => {
    const h = new Map([['small', week(10_000, 90_000)], ['slow', week(1_000_000, 1_900_000)]]);
    expect(trending(h, h.keys(), '2026-12-05')).toBeNull();
    expect(TREND.MIN_GAIN).toBe(100_000);
  });

  it('ties by gain; fewer than 25 eligible gives a shorter list; a stale cycle gives null', () => {
    const h = new Map([['a', week(100_000, 300_000)], ['b', week(200_000, 600_000)]]);
    expect(trending(h, h.keys(), '2026-12-05')!.songs.map((s) => s.videoId)).toEqual(['b', 'a']);
    expect(trending(h, h.keys(), null)).toBeNull();
  });

  it('needs two valid weekly gains: one gain alone (no baseline) never trends', () => {
    const h = new Map([['new', R(['2026-11-28', 0], ['2026-12-05', 5_000_000])]]);
    expect(trending(h, h.keys(), '2026-12-05')).toBeNull();
  });
});

// ---- New hits (§4.3) --------------------------------------------------------------------------------------------

describe('New hits: last week gain among This Year songs', () => {
  const ty = [
    { videoId: 'a', views: 9_000_000, releaseDate: '2026-06-01' },
    { videoId: 'b', views: 3_000_000, releaseDate: '2026-11-01' },
    { videoId: 'c', views: 1_000_000, releaseDate: '2026-11-20' },
  ];

  it('ranks by last week gain, no threshold; songs without a fresh interval are left out', () => {
    const h = new Map([['a', R(['2026-11-28', 8_900_000], ['2026-12-05', 9_000_000])], ['b', R(['2026-11-28', 2_000_000], ['2026-12-05', 3_000_000])]]);
    expect(newHits(ty, h, '2026-12-05', NOW)).toEqual({ basis: 'week', songs: [{ videoId: 'b', gain: 1_000_000 }, { videoId: 'a', gain: 100_000 }] });
  });

  it('falls back to views per day when no song has a fresh weekly gain', () => {
    const r = newHits(ty, new Map(), '2026-12-05', NOW);
    expect(r.basis).toBe('day');
    expect(r.songs[0]).toEqual({ videoId: 'b', perDay: 88_235 }); // 3M over 34 days
  });
});

// ---- Collection (§4) -------------------------------------------------------------------------------------------

interface Vid { id: string; views: number }
function fakeYouTube(videos: Vid[], o: { failAfter?: number } = {}) {
  const map = new Map(videos.map((v) => [v.id, v]));
  let calls = 0;
  const transport: Transport = async (url): Promise<JsonResponse> => {
    calls++;
    if (o.failAfter !== undefined && calls > o.failAfter) return { status: 403, body: { error: { errors: [{ reason: 'quotaExceeded' }] } } };
    const items = url.searchParams.get('id')!.split(',').flatMap((id) => {
      const v = map.get(id);
      return v ? [{ id, snippet: { title: id, channelId: 'UC', publishedAt: '2012-06-01T00:00:00Z' }, contentDetails: { duration: 'PT4M' }, statistics: { viewCount: String(v.views) } }] : [];
    });
    return { status: 200, body: { items } };
  };
  return { transport, calls: () => calls };
}
function client(store: Store, transport: Transport, now = () => NOW) {
  const runId = `run-${Math.random()}`;
  startMusicRun(store, { id: runId, step: 'views', startedAt: now(), quotaDay: quotaDay(now()) });
  return musicYouTube({ store, transport, apiKey: 'k', runId, now, dailyBudgetUnits: 10_000, sportsReserve: 3000 }).youtube;
}
const rows = (store: Store) => store.db.prepare('SELECT video_id, checked_on, view_count FROM music_view_history ORDER BY video_id').all() as { video_id: string; checked_on: string; view_count: number }[];
const song = (rank: number, year: number): RankedSong => ({
  rank, key: `k${year}-${rank}`, tmdbId: year, film: 'F', releaseDate: `${year}-03-01`, song: `S${rank}`, mood: 'romantic', views: 1000, scorePublishedAt: `${year}-03-01`,
  videoId: `v${year}-${rank}`, kind: 'full_video', videoTitle: 't', channelId: 'UC', videos: 1,
});

describe('views step', () => {
  it('tracks catalog songs plus every song in the re-ranked years latest snapshot, below the cut too', () => {
    const store = new Store(':memory:');
    saveRanking(store, { language: 'telugu', year: 2012, complete: true, songs: [song(1, 2012), song(51, 2012)], issues: [], createdAt: NOW }); // Telugu keeps 50
    saveRanking(store, { language: 'telugu', year: 2025, complete: true, songs: [song(1, 2025), song(400, 2025)], issues: [], createdAt: NOW });
    expect(trackedVideoIds(store, cfg, NOW, ['telugu'])).toEqual(['v2012-1', 'v2025-1', 'v2025-400']); // v2012-51 is below an old year's cut
  });

  it('writes one row per song per quota day; a same-day rerun overwrites; removed videos are marked; refreshed rows skip the mirror refresh', async () => {
    const store = new Store(':memory:');
    for (const id of ['a', 'b', 'gone']) upsertMusicVideo(store, { videoId: id, channelId: 'UC', title: id, publishedAt: '2012-06-01T00:00:00Z', durationSeconds: 240, views: 1, playableUs: true, foundVia: 'playlist' }, '2026-10-01T00:00:00.000Z');
    const yt = fakeYouTube([{ id: 'a', views: 100 }, { id: 'b', views: 200 }]);
    const r = await collectViews({ store, youtube: client(store, yt.transport), now: () => NOW }, ['a', 'b', 'gone'], newViewsReport(NOW));
    expect(r).toEqual({ checkedOn: '2026-12-05', tracked: 3, read: 2, removed: 1 });
    expect(rows(store)).toEqual([{ video_id: 'a', checked_on: '2026-12-05', view_count: 100 }, { video_id: 'b', checked_on: '2026-12-05', view_count: 200 }]);
    expect(store.db.prepare("SELECT available, found_via FROM music_videos WHERE video_id = 'gone'").get()).toEqual({ available: 0, found_via: 'playlist' });
    expect(staleMusicVideoIds(store, ['UC'], '2026-11-01T00:00:00.000Z', 10)).toEqual([]); // the mirror refresh will not read them again

    const later = '2026-12-05T23:00:00.000Z';
    await collectViews({ store, youtube: client(store, fakeYouTube([{ id: 'a', views: 150 }, { id: 'b', views: 260 }]).transport, () => later), now: () => later }, ['a', 'b'], newViewsReport(later));
    expect(rows(store).map((x) => x.view_count)).toEqual([150, 260]);
  });

  it('a run that crosses Pacific midnight writes one checked_on: the day it started on', async () => {
    const store = new Store(':memory:');
    const started = '2026-12-06T07:50:00.000Z'; // 23:50 Pacific, 12-05
    const ids = Array.from({ length: 60 }, (_, i) => `v${i}`);
    let t = 0;
    const clock = () => (t++ < 1 ? started : '2026-12-06T08:10:00.000Z'); // the second batch runs after midnight
    const r = await collectViews({ store, youtube: client(store, fakeYouTube(ids.map((id) => ({ id, views: 5 }))).transport, () => started), now: clock }, ids, newViewsReport(started));
    expect(r.read).toBe(60);
    expect([...new Set(rows(store).map((x) => x.checked_on))]).toEqual(['2026-12-05']);
  });

  it('a budget or quota stop keeps every finished batch (partial rows), and the run reports how far it got', async () => {
    const store = new Store(':memory:');
    const ids = Array.from({ length: 120 }, (_, i) => `v${String(i).padStart(3, '0')}`);
    const yt = fakeYouTube(ids.map((id) => ({ id, views: 7 })), { failAfter: 2 });
    const report = newViewsReport(NOW);
    const err = await collectViews({ store, youtube: client(store, yt.transport), now: () => NOW }, ids, report).catch((e: unknown) => e);
    expect(classifyStop(store, err, NOW)?.status).toBe('quota_exhausted');
    expect(report).toMatchObject({ tracked: 120, read: 100 });
    expect(rows(store)).toHaveLength(100);
  });
});

// ---- Charts page: gains by week, milestones (charts-weekly.md §3) ---------------------------------------------

describe('week gains for the Charts page', () => {
  it('no fresh cycle or a single reading: no weeks', () => {
    expect(weekGains(new Map([['a', R(['2026-12-05', 100])]]), ['a'], '2026-12-05')).toEqual({ cycles: [], since: null, gains: {}, crossed: [], from: null, joined: [] });
    expect(weekGains(new Map(), [], null).cycles).toEqual([]);
  });

  it('chains weeks back from the cycle; each song gets its valid gain per week; songs with none are left out', () => {
    const h = new Map([
      ['a', R(['2026-11-21', 100], ['2026-11-28', 300], ['2026-12-05', 600])],
      ['b', R(['2026-11-28', 1000], ['2026-12-05', 1700])], // joined a week later
      ['c', R(['2026-12-05', 50])], // first reading only
      ['d', R(['2026-11-28', 500], ['2026-12-05', 500])], // frozen: invalid
    ]);
    const w = weekGains(h, h.keys(), '2026-12-05');
    expect(w.cycles).toEqual(['2026-12-05', '2026-11-28']);
    expect(w.since).toBe('2026-11-28');
    expect(w.gains).toEqual({ a: [300, 200], b: [700, null] });
  });

  it('milestones crossed in the newest week, highest mark only, biggest first', () => {
    const h = new Map([
      ['a', R(['2026-11-28', 99_500_000], ['2026-12-05', 100_400_000])],
      ['b', R(['2026-11-28', 990_000_000], ['2026-12-05', 1_003_000_000])],
      ['c', R(['2026-11-28', 120_000_000], ['2026-12-05', 130_000_000])], // no mark between
      ['d', R(['2026-11-28', 450_000_000], ['2026-12-05', 1_100_000_000])], // passes 500M and 1B: 1B
    ]);
    expect(weekGains(h, h.keys(), '2026-12-05').crossed).toEqual([
      { videoId: 'd', mark: 1_000_000_000, views: 1_100_000_000 },
      { videoId: 'b', mark: 1_000_000_000, views: 1_003_000_000 },
      { videoId: 'a', mark: 100_000_000, views: 100_400_000 },
    ]);
  });

  it('the oldest week start, and songs that joined the 1B club within the history kept, latest first', () => {
    const h = new Map([
      ['a', R(['2026-11-21', 980_000_000], ['2026-11-28', 1_010_000_000], ['2026-12-05', 1_020_000_000])],
      ['b', R(['2026-11-21', 990_000_000], ['2026-11-28', 995_000_000], ['2026-12-05', 1_001_000_000])],
      ['c', R(['2026-11-21', 1_500_000_000], ['2026-11-28', 1_510_000_000], ['2026-12-05', 1_520_000_000])], // over before the history: not joined
    ]);
    const w = weekGains(h, h.keys(), '2026-12-05');
    expect(w.from).toBe('2026-11-21');
    expect(w.joined).toEqual([{ videoId: 'b', on: '2026-12-05' }, { videoId: 'a', on: '2026-11-28' }]);
  });
});
