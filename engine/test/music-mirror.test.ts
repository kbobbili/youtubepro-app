import { describe, expect, it } from 'vitest';
import type { JsonResponse, Transport } from '../src/http.ts';
import { classifyStop, musicYouTube, MusicStop } from '../src/music/budget.ts';
import type { MusicChannel } from '../src/music/config.ts';
import { mirrorChannels, type MirrorSummary } from '../src/music/mirror.ts';
import { channelVideoStats, mirrorProgress, startMusicRun } from '../src/music/store.ts';
import { quotaDay, quotaExhausted, unitsUsedOn } from '../src/quota.ts';
import { Store } from '../src/store.ts';

const NOW = '2026-12-04T20:00:00.000Z'; // 12:00 Pacific, quota day 2026-12-04
const CH = 'UCaaaaaaaaaaaaaaaaaaaaaa';
const OTHER = 'UCbbbbbbbbbbbbbbbbbbbbbb';
const channel: MusicChannel = { id: CH, name: 'Label', language: 'hindi' };

interface FakeVideo { id: string; channelId: string; publishedAt: string; views: number; blockedUs?: boolean }

/** In-memory YouTube Data API (key-based reads): channels, playlists, playlistItems, videos. Page size 3. */
class FakeYouTube {
  videos = new Map<string, FakeVideo>();
  /** playlist ID → video IDs in playlist order (uploads: newest first). */
  lists = new Map<string, string[]>();
  channelPlaylists: { id: string; title: string }[] = [];
  requests: URL[] = [];
  quotaExceededAfter?: number;
  pageSize = 3;
  /** Channel video count when it differs from the uploads list (the 20,000-cap case). */
  videoCount?: number;

  constructor() {
    this.lists.set('UUaaaa', []);
  }

  upload(id: string, publishedAt: string, views = 1000, channelId = CH): void {
    this.videos.set(id, { id, channelId, publishedAt, views });
    if (channelId === CH) this.lists.get('UUaaaa')!.unshift(id); // newest first
  }

  calls(endpoint: string): number {
    return this.requests.filter((u) => u.pathname.endsWith(`/${endpoint}`)).length;
  }

  transport: Transport = async (url): Promise<JsonResponse> => {
    this.requests.push(url);
    if (this.quotaExceededAfter !== undefined && this.requests.length > this.quotaExceededAfter) {
      return { status: 403, body: { error: { errors: [{ reason: 'quotaExceeded' }] } } };
    }
    const q = url.searchParams;
    const ep = url.pathname.split('/').pop();
    const page = <T>(all: T[]) => {
      const start = Number(q.get('pageToken') ?? 0);
      const end = start + this.pageSize;
      return { items: all.slice(start, end), ...(end < all.length ? { nextPageToken: String(end) } : {}) };
    };
    if (ep === 'channels') {
      const ids = q.get('id')!.split(',');
      return { status: 200, body: { items: ids.filter((i) => i === CH).map((id) => ({ id, snippet: { title: 'Label' }, contentDetails: { relatedPlaylists: { uploads: 'UUaaaa' } }, statistics: { videoCount: String(this.videoCount ?? this.lists.get('UUaaaa')!.length) } })) } };
    }
    if (ep === 'playlists') return { status: 200, body: page(this.channelPlaylists.map((p) => ({ id: p.id, snippet: { title: p.title } }))) };
    if (ep === 'playlistItems') {
      const ids = this.lists.get(q.get('playlistId')!) ?? [];
      return {
        status: 200,
        body: page(ids.map((id) => ({ snippet: { title: `t-${id}`, channelId: CH }, contentDetails: { videoId: id, videoPublishedAt: this.videos.get(id)?.publishedAt } }))),
      };
    }
    if (ep === 'videos') {
      const items = q.get('id')!.split(',').flatMap((id) => {
        const v = this.videos.get(id);
        if (!v) return [];
        return [{
          id, snippet: { title: `Song ${id}`, channelId: v.channelId, publishedAt: v.publishedAt },
          contentDetails: { duration: 'PT4M10S', ...(v.blockedUs ? { regionRestriction: { blocked: ['US'] } } : {}) }, statistics: { viewCount: String(v.views) },
        }];
      });
      return { status: 200, body: { items } };
    }
    return { status: 404, body: {} };
  };
}

let seq = 0;
function setup(store: Store, yt: FakeYouTube, o: { maxUnits?: number; dailyBudgetUnits?: number; sportsReserve?: number; now?: string } = {}) {
  const runId = `run-${++seq}`;
  const now = () => o.now ?? NOW;
  startMusicRun(store, { id: runId, step: 'mirror', startedAt: now(), quotaDay: quotaDay(now()) });
  const { youtube, budget } = musicYouTube({ store, transport: yt.transport, apiKey: 'k', runId, now, dailyBudgetUnits: o.dailyBudgetUnits ?? 10_000, sportsReserve: o.sportsReserve ?? 3000, maxUnits: o.maxUnits });
  return { ctx: { store, youtube, now }, budget, runId };
}

const emptySummary = (): MirrorSummary => ({ channels: [], refreshed: 0, issues: [] });
const REFRESH_BEFORE = '2026-11-01T00:00:00.000Z';
const run = (ctx: ReturnType<typeof setup>['ctx'], o: { playlistMatch?: (t: string) => boolean; refreshBefore?: string } = {}) =>
  mirrorChannels(ctx, [channel], { refreshBefore: o.refreshBefore ?? REFRESH_BEFORE, playlistMatch: o.playlistMatch }, emptySummary());

/** n uploads, v1 oldest … vn newest, one day apart from 2026-01-01. */
function uploads(yt: FakeYouTube, n: number, from = 1): void {
  for (let i = from; i < from + n; i++) yt.upload(`v${i}`, new Date(Date.parse('2026-01-01T00:00:00Z') + i * 86_400_000).toISOString(), i * 100);
}

describe('music mirror', () => {
  it('mirrors every upload with views, duration and US playability; private and other-channel videos are skipped', async () => {
    const store = new Store(':memory:');
    const yt = new FakeYouTube();
    uploads(yt, 7);
    yt.videos.get('v3')!.blockedUs = true;
    yt.lists.get('UUaaaa')!.splice(1, 0, 'gone'); // listed but private/deleted: absent from videos.list
    const { ctx } = setup(store, yt);
    const s = await run(ctx);
    expect(s.channels[0]).toMatchObject({ uploads: { complete: true, pages: 3, listed: 8, added: 7 } });
    const row = store.db.prepare("SELECT * FROM music_videos WHERE video_id = 'v3'").get() as Record<string, unknown>;
    expect(row).toMatchObject({ channel_id: CH, duration_seconds: 250, view_count: 300, playable_us: 0, found_via: 'uploads', available: 1 });
    expect(mirrorProgress(store, CH, '')).toMatchObject({ phase: 'done', newestPublishedAt: yt.videos.get('v7')!.publishedAt });
  });

  it('a run stopped mid-listing resumes from the saved page without repeating any page', async () => {
    const store = new Store(':memory:');
    const yt = new FakeYouTube();
    uploads(yt, 10); // 4 pages of 3
    // channels 1 + (page 1 + videos 1) + (page 2 + videos 1) = 5; the 6th call is refused by the run cap.
    const first = setup(store, yt, { maxUnits: 5 });
    await expect(run(first.ctx)).rejects.toBeInstanceOf(MusicStop);
    expect(mirrorProgress(store, CH, '')).toMatchObject({ phase: 'listing', pages: 2, pageToken: '6' });
    expect(channelVideoStats(store, CH).videos).toBe(6);
    const tokensBefore = yt.requests.filter((u) => u.pathname.endsWith('/playlistItems')).map((u) => u.searchParams.get('pageToken'));

    const second = setup(store, yt);
    const s = await run(second.ctx);
    const tokensAfter = yt.requests.filter((u) => u.pathname.endsWith('/playlistItems')).map((u) => u.searchParams.get('pageToken')).slice(tokensBefore.length);
    expect(tokensBefore).toEqual([null, '3']);
    expect(tokensAfter).toEqual(['6', '9']);
    expect(s.channels[0]!.uploads).toMatchObject({ complete: true, pages: 2, added: 4 });
    expect(channelVideoStats(store, CH).videos).toBe(10);
  });

  it('later runs are incremental: they stop at the first whole page already covered by the last complete pass', async () => {
    const store = new Store(':memory:');
    const yt = new FakeYouTube();
    uploads(yt, 9);
    await run(setup(store, yt).ctx);
    uploads(yt, 2, 10); // v10, v11 are new
    const before = yt.calls('playlistItems');
    const s = await run(setup(store, yt).ctx);
    // Page 1 = v11 v10 v9 (has new), page 2 = v8 v7 v6 (all at or before v9): stop.
    expect(yt.calls('playlistItems') - before).toBe(2);
    expect(s.channels[0]!.uploads).toMatchObject({ complete: true, added: 2 });
    expect(mirrorProgress(store, CH, '')!.newestPublishedAt).toBe(yt.videos.get('v11')!.publishedAt);
  });

  it('reads matching channel playlists once, keeping only the label\'s own uploads (20,000-cap workaround)', async () => {
    const store = new Store(':memory:');
    const yt = new FakeYouTube();
    uploads(yt, 2);
    yt.videos.set('old1', { id: 'old1', channelId: CH, publishedAt: '2012-05-01T00:00:00Z', views: 9e7 });
    yt.videos.set('old2', { id: 'old2', channelId: CH, publishedAt: '2012-06-01T00:00:00Z', views: 5e7 });
    yt.videos.set('foreign', { id: 'foreign', channelId: OTHER, publishedAt: '2012-06-01T00:00:00Z', views: 1e9 });
    yt.lists.set('PLagnee', ['old1', 'foreign', 'old2', 'v1']);
    yt.lists.set('PLother', ['old1']);
    yt.channelPlaylists = [{ id: 'PLagnee', title: 'Agneepath (2012) Full Songs' }, { id: 'PLother', title: 'Bhakti Songs' }];
    const match = (t: string) => t.toLowerCase().includes('agneepath');
    const s = await run(setup(store, yt).ctx, { playlistMatch: match });
    expect(s.channels[0]).toMatchObject({ playlistIndex: { total: 2, matched: 1 }, playlists: [{ listId: 'PLagnee', complete: true, added: 2 }] });
    expect(channelVideoStats(store, CH)).toMatchObject({ videos: 4, viaPlaylists: 2 });
    expect(store.db.prepare("SELECT 1 FROM music_videos WHERE video_id = 'foreign'").get()).toBeUndefined();

    const before = yt.calls('playlistItems');
    await run(setup(store, yt).ctx, { playlistMatch: match });
    expect(yt.calls('playlistItems') - before).toBe(1); // only the uploads page; the finished playlist is not re-read
  });

  it('refreshes stored rows before the 30-day policy limit and marks confirmed removals unavailable', async () => {
    const store = new Store(':memory:');
    const yt = new FakeYouTube();
    uploads(yt, 4);
    await run(setup(store, yt, { now: '2026-11-01T00:00:00.000Z' }).ctx);
    yt.videos.get('v2')!.views = 999_999;
    yt.videos.delete('v4');
    const s = await run(setup(store, yt).ctx, { refreshBefore: '2026-11-10T00:00:00.000Z' });
    expect(s.refreshed).toBe(4);
    const row = (id: string) => store.db.prepare('SELECT view_count, available, refreshed_at FROM music_videos WHERE video_id = ?').get(id) as { view_count: number; available: number; refreshed_at: string };
    expect(row('v2')).toMatchObject({ view_count: 999_999, available: 1, refreshed_at: NOW });
    expect(row('v4')).toMatchObject({ available: 0 });
  });
});

describe('music budget guard', () => {
  it('stops before the project total would eat the sports reserve, counting sports usage and its own calls', async () => {
    const store = new Store(':memory:');
    const yt = new FakeYouTube();
    uploads(yt, 30);
    store.recordQuotaUsage({ component: 'catalog', runId: 'c', quotaDay: '2026-12-04', units: 6990, at: NOW }); // sports used 6,990
    const { ctx, runId, budget } = setup(store, yt); // limit 10,000 − 3,000 = 7,000 → 10 units for music
    expect(budget).toEqual({ day: '2026-12-04', usedAtStart: 6990, limit: 7000 });
    const err = await run(ctx).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MusicStop);
    expect((err as MusicStop).message).toMatch(/Music budget reached .*7,?000|7000/);
    expect(yt.requests).toHaveLength(10);
    expect(unitsUsedOn(store, '2026-12-04')).toMatchObject({ total: 7000, byComponent: { music: 10 } });
    expect(store.db.prepare('SELECT youtube_units FROM music_runs WHERE id = ?').get(runId)).toEqual({ youtube_units: 10 });
    expect(classifyStop(store, err, NOW)).toMatchObject({ status: 'budget_limited' });
    expect(quotaExhausted(store, NOW)).toBeUndefined(); // our own budget never marks the shared quota day
  });

  it('YouTube quotaExceeded marks the shared quota day, and later music calls stop before reaching YouTube', async () => {
    const store = new Store(':memory:');
    const yt = new FakeYouTube();
    uploads(yt, 9);
    yt.quotaExceededAfter = 2;
    const err = await run(setup(store, yt).ctx).catch((e: unknown) => e);
    expect(classifyStop(store, err, NOW)).toMatchObject({ status: 'quota_exhausted' });
    expect(quotaExhausted(store, NOW)).toMatchObject({ source: 'music' });
    const count = yt.requests.length;
    const again = await run(setup(store, yt).ctx).catch((e: unknown) => e);
    expect(again).toBeInstanceOf(MusicStop);
    expect((again as MusicStop).reason).toBe('quota');
    expect(yt.requests).toHaveLength(count); // nothing sent
  });

  it('an unknown channel is reported, not fatal', async () => {
    const store = new Store(':memory:');
    const yt = new FakeYouTube();
    const s = await mirrorChannels(setup(store, yt).ctx, [{ id: OTHER, name: 'Ghost', language: 'hindi' }], { refreshBefore: REFRESH_BEFORE }, emptySummary());
    expect(s.issues).toEqual([`Ghost (${OTHER}): channel not found; skipped`]);
  });
});
