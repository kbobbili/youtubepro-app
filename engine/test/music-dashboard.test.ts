import { describe, expect, it } from 'vitest';
import { loadMusicConfig, musicChannels } from '../src/music/config.ts';
import { dashboardData, filmOverviews, ICON_FILES, installAsset, MANIFEST } from '../src/music/dashboard.ts';
import type { Transport } from '../src/http.ts';
import type { RankedSong } from '../src/music/rank.ts';
import { finishMusicRun, saveMirrorProgress, saveRanking, startMusicRun, upsertMusicVideo } from '../src/music/store.ts';
import { Store } from '../src/store.ts';

const NOW = '2026-12-05T20:00:00.000Z';
const cfg = loadMusicConfig();

const song = (rank: number, releaseDate: string, mood = 'romantic'): RankedSong => ({
  rank, key: `k${rank}`, tmdbId: 1, film: 'Film', releaseDate, song: `Song ${rank}`, mood, views: 1000 - rank, scorePublishedAt: releaseDate,
  videoId: `v${releaseDate.slice(0, 4)}-${rank}`, kind: 'full_video', videoTitle: 't', channelId: 'UC', videos: 1,
});
const songs = (n: number, releaseDate: string) => Array.from({ length: n }, (_, i) => song(i + 1, releaseDate, i % 2 ? 'party' : 'feel_good'));
const hindiOf = (d: ReturnType<typeof dashboardData>) => d.languages.find((l) => l.language === 'hindi')!;

describe('music dashboard data', () => {
  it('shows every year from the first configured year to now: curated, incomplete or pending; kept songs follow the cut', () => {
    const store = new Store(':memory:');
    saveRanking(store, { language: 'hindi', year: 2012, complete: true, songs: songs(80, '2012-06-01'), issues: [], createdAt: NOW });
    saveRanking(store, { language: 'hindi', year: 2020, complete: true, songs: songs(120, '2020-06-01'), issues: [], createdAt: NOW });
    saveRanking(store, { language: 'hindi', year: 2020, complete: false, songs: [], issues: ['x'], createdAt: NOW });

    const d = dashboardData(store, cfg, NOW, { dailyBudgetUnits: 10_000 });
    const hindi = hindiOf(d);
    expect(hindi.years.map((y) => y.year)).toEqual(Array.from({ length: 2026 - 2005 + 1 }, (_, i) => 2026 - i));
    const y2012 = hindi.years.find((y) => y.year === 2012)!;
    const y2020 = hindi.years.find((y) => y.year === 2020)!;
    expect(y2012).toMatchObject({ status: 'complete', topN: 100 });
    expect(y2012.songs.filter((s) => s.kept)).toHaveLength(80); // every ranked song of a year with fewer than 100
    expect(y2012.songs[0]).toMatchObject({ playlist: 'soulful', mood: 'feel_good' }); // feel_good publishes in Soulful
    // Latest snapshot incomplete: browse the complete one the catalog uses.
    expect(y2020).toMatchObject({ status: 'incomplete', version: 2, catalogVersion: 1, topN: 100 });
    expect(y2020.songs).toHaveLength(120);
    expect(hindi.years.find((y) => y.year === 2019)!.status).toBe('pending');
    const total = (c: { songs: unknown[] }[]) => c.filter((x) => (x as { kind?: string }).kind !== 'this_year').reduce((n, x) => n + x.songs.length, 0);
    expect(total(hindi.collections)).toBe(180);
    expect(d).not.toHaveProperty('preview'); // the playlist-size preview is gone (charts-health.md §2)
    expect(d).not.toHaveProperty('runs');
  });

  it('sends a preview language last, empty: every year pending, no lists, songs or artists', () => {
    const d = dashboardData(new Store(':memory:'), cfg, NOW, { dailyBudgetUnits: 10_000 });
    expect(d.languages.map((l) => l.language)).toEqual(['hindi', 'telugu', 'english']);
    const en = d.languages[2]!;
    expect(en).toMatchObject({ preview: true, collections: [], artists: {}, newAlbums: [], trending: null, tags: {} });
    expect(en.years).toHaveLength(2026 - 2005 + 1);
    expect(en.years.every((y) => y.status === 'pending' && y.songs.length === 0)).toBe(true);
    expect(d.languages[0]).not.toHaveProperty('preview');
    expect(d.health.weekly.map((w) => w.language)).toEqual(['hindi', 'telugu']);
  });

  it('reports each language its own configured size: Hindi 100 a year, Telugu 50', () => {
    const store = new Store(':memory:');
    saveRanking(store, { language: 'telugu', year: 2012, complete: true, songs: songs(80, '2012-06-01'), issues: [], createdAt: NOW });
    const d = dashboardData(store, cfg, NOW, { dailyBudgetUnits: 10_000 });
    const by = (l: string) => d.languages.find((x) => x.language === l)!;
    expect(by('hindi').songsPerYear).toEqual([{ from: 2005, songs: 100 }]);
    expect(by('telugu').songsPerYear).toEqual([{ from: 2005, songs: 50 }]);
    expect(by('telugu').years.find((y) => y.year === 2012)!.topN).toBe(50);
    expect(by('hindi').years.find((y) => y.year === 2012)!.topN).toBe(100);
  });

  it('marks songs still in the rolling window, which are not judged by the year cut', () => {
    const store = new Store(':memory:');
    saveRanking(store, { language: 'hindi', year: 2026, complete: true, songs: [song(1, '2026-06-01'), song(2, '2026-12-25')], issues: [], createdAt: NOW });
    const y = dashboardData(store, cfg, NOW, { dailyBudgetUnits: 10_000 }).languages[0]!.years.find((x) => x.year === 2026)!;
    expect(y.songs.map((s) => [s.inWindow, s.kept])).toEqual([[true, false], [false, false]]); // second: not released yet
  });
});

describe('charts data', () => {
  const hist = (store: Store, id: string, rows: [string, number][]) => {
    for (const [d, v] of rows) store.db.prepare('INSERT INTO music_view_history (video_id, checked_on, view_count) VALUES (?,?,?)').run(id, d, v);
  };

  it('numbers are current, ranks are as of the ranking: a newer music_videos count replaces the snapshot views everywhere', () => {
    const store = new Store(':memory:');
    saveRanking(store, { language: 'hindi', year: 2012, complete: true, songs: [{ ...song(1, '2012-06-01'), views: 900 }, { ...song(2, '2012-06-01'), views: 800 }], issues: [], createdAt: '2026-11-01T00:00:00.000Z' });
    const video = (id: string, views: number, at: string) =>
      upsertMusicVideo(store, { videoId: id, channelId: 'UC', title: id, publishedAt: '2012-06-01T00:00:00Z', durationSeconds: 200, views, playableUs: true, foundVia: 'uploads' }, at);
    video('v2012-1', 950, '2026-12-05T08:00:00.000Z'); // read after the snapshot: shown
    video('v2012-2', 5000, '2026-10-01T00:00:00.000Z'); // read before the snapshot: the snapshot stays
    const h = hindiOf(dashboardData(store, cfg, NOW, { dailyBudgetUnits: 10_000 }));
    const y = h.years.find((x) => x.year === 2012)!;
    expect(y.songs.map((s) => [s.rank, s.videoId, s.views])).toEqual([[1, 'v2012-1', 950], [2, 'v2012-2', 800]]); // rank and order unchanged
    const inCollections = h.collections.flatMap((c) => c.songs).filter((s) => s.videoId === 'v2012-1');
    expect(inCollections.length).toBeGreaterThan(0);
    expect(inCollections.every((s) => s.views === 950)).toBe(true);
  });

  it('New hits falls back to views per day without history; Trending is null', () => {
    const store = new Store(':memory:');
    saveRanking(store, { language: 'hindi', year: 2026, complete: true, songs: [{ ...song(1, '2026-06-01'), views: 50_000_000 }], issues: [], createdAt: NOW });
    const h = hindiOf(dashboardData(store, { ...cfg, ranking: { ...cfg.ranking, thisYearMinViewsPerDay: 1, thisYearMinAgeDays: 1 } }, NOW, { dailyBudgetUnits: 10_000 }));
    expect(h.newHits.basis).toBe('day');
    expect(h.newHits.songs).toEqual([{ videoId: 'v2026-1', perDay: Math.round(50_000_000 / 187) }]);
    expect(h.trending).toBeNull();
    expect(h.weeks).toEqual({ cycles: [], since: null, gains: {}, crossed: [], from: null, joined: [] });
    expect(h.health.history).toMatchObject({ cycle: null, fresh: false, read: 0, newHitsBasis: 'day' });
  });

  it('New hits by last week gain and Trending by momentum once history exists; health reports the cycle and coverage', () => {
    const store = new Store(':memory:');
    saveRanking(store, { language: 'hindi', year: 2026, complete: true, songs: [{ ...song(1, '2026-06-01'), views: 50_000_000 }, { ...song(2, '2026-06-01'), views: 40_000_000 }], issues: [], createdAt: NOW });
    saveRanking(store, { language: 'hindi', year: 2012, complete: true, songs: [song(1, '2012-06-01'), song(2, '2012-06-01')], issues: [], createdAt: NOW });
    hist(store, 'v2026-1', [['2026-11-21', 48_000_000], ['2026-11-28', 49_000_000], ['2026-12-05', 50_000_000]]); // +1M, usual 1M
    hist(store, 'v2026-2', [['2026-11-21', 37_000_000], ['2026-11-28', 37_500_000], ['2026-12-05', 40_000_000]]); // +2.5M, 5× usual
    hist(store, 'v2012-1', [['2026-11-21', 10_000_000], ['2026-11-28', 10_200_000], ['2026-12-05', 11_600_000]]); // +1.4M, 7× usual
    const h = hindiOf(dashboardData(store, { ...cfg, ranking: { ...cfg.ranking, thisYearMinViewsPerDay: 1, thisYearMinAgeDays: 1 } }, NOW, { dailyBudgetUnits: 10_000 }));
    expect(h.newHits).toEqual({ basis: 'week', songs: [{ videoId: 'v2026-2', gain: 2_500_000 }, { videoId: 'v2026-1', gain: 1_000_000 }] });
    expect(h.trending!.songs.map((s) => [s.videoId, s.momentum])).toEqual([['v2012-1', 7], ['v2026-2', 5]]); // the 1× song never appears
    expect(h.trending).toMatchObject({ since: '2026-11-28', until: '2026-12-05' });
    expect(h.health.history).toMatchObject({ cycle: '2026-12-05', fresh: true, read: 3, trending: 2, newHits: 2, newHitsBasis: 'week' });
    expect(h.weeks).toMatchObject({ cycles: ['2026-12-05', '2026-11-28'], since: '2026-11-28', gains: { 'v2026-2': [2_500_000, 500_000], 'v2012-1': [1_400_000, 200_000] } }); // Charts page (charts-weekly.md §3)
  });
});

describe('health data', () => {
  it('problems: runs of the last 7 days that are not ok, unfinished included, newest first', () => {
    const store = new Store(':memory:');
    const run = (id: string, step: string, startedAt: string, status?: 'ok' | 'budget_limited' | 'failed') => {
      startMusicRun(store, { id, step, language: 'hindi', startedAt, quotaDay: startedAt.slice(0, 10) });
      if (status) finishMusicRun(store, id, startedAt, status, {});
    };
    run('a', 'curate', '2026-12-05T10:00:00.000Z', 'ok');
    run('b', 'recover-search', '2026-12-05T11:00:00.000Z', 'budget_limited');
    run('c', 'backfill', '2026-12-04T09:00:00.000Z');
    run('d', 'mirror', '2026-11-20T09:00:00.000Z', 'failed'); // older than 7 days
    const p = dashboardData(store, cfg, NOW, { dailyBudgetUnits: 10_000 }).problems;
    expect(p.map((r) => [r.step, r.status])).toEqual([['recover-search', 'budget_limited'], ['backfill', null]]);
  });

  it('weekly: the newest weekly run that covered each language', () => {
    const store = new Store(':memory:');
    startMusicRun(store, { id: 'w1', step: 'weekly', language: 'hindi,telugu', startedAt: '2026-11-28T08:00:00.000Z', quotaDay: '2026-11-28' });
    finishMusicRun(store, 'w1', '2026-11-28T09:00:00.000Z', 'ok', {});
    startMusicRun(store, { id: 'w2', step: 'weekly', language: 'hindi', startedAt: '2026-12-05T08:00:00.000Z', quotaDay: '2026-12-05' });
    finishMusicRun(store, 'w2', '2026-12-05T09:00:00.000Z', 'budget_limited', {});
    const w = dashboardData(store, cfg, NOW, { dailyBudgetUnits: 10_000 }).health.weekly;
    expect(w.find((x) => x.language === 'hindi')).toMatchObject({ startedAt: '2026-12-05T08:00:00.000Z', status: 'budget_limited' });
    expect(w.find((x) => x.language === 'telugu')).toMatchObject({ startedAt: '2026-11-28T08:00:00.000Z', status: 'ok' });
    expect(dashboardData(new Store(':memory:'), cfg, NOW, { dailyBudgetUnits: 10_000 }).health.weekly.every((x) => x.startedAt === null)).toBe(true);
  });

  it('funnel, exclusion reasons, track lists, playback and the mirror, per language', () => {
    const store = new Store(':memory:');
    const ch = musicChannels(cfg, 'hindi')[0]!.id;
    const video = (id: string, o: { playable?: boolean; channel?: string } = {}) =>
      upsertMusicVideo(store, { videoId: id, channelId: o.channel ?? ch, title: id, publishedAt: '2012-06-01T00:00:00Z', durationSeconds: 200, views: 1, playableUs: o.playable ?? true, foundVia: 'uploads' }, NOW);
    saveRanking(store, { language: 'hindi', year: 2012, complete: true, songs: songs(3, '2012-06-01'), issues: [], createdAt: NOW });
    video('v2012-1'); video('v2012-2', { playable: false }); video('v2012-3'); video('x1'); video('other', { channel: 'UCnot-a-music-channel' });
    store.db.prepare('UPDATE music_videos SET available = 0 WHERE video_id = ?').run('v2012-3');
    const tag = (id: string, tmdb: number | null, reason: string | null) =>
      store.db.prepare('INSERT INTO music_tags (video_id, language, tmdb_id, excluded_reason, prompt_version, model, tagged_at) VALUES (?,?,?,?,1,?,?)').run(id, 'hindi', tmdb, reason, 'm', NOW);
    tag('v2012-1', 1, null); tag('v2012-2', 1, null); tag('t3', 1, 'not_listed:2012'); tag('t4', 1, 'not_listed:2013'); tag('t5', null, 'not_song'); tag('t6', 1, 'remix');
    const tl = (tmdb: number, v: string) => store.db.prepare('INSERT INTO music_tracklists (language, tmdb_id, source, verification, fetched_at) VALUES (?,?,?,?,?)').run('hindi', tmdb, 'jiosaavn', v, NOW);
    tl(1, 'composer_match'); tl(2, 'composer_match'); tl(3, 'rejected');
    saveMirrorProgress(store, { channelId: ch, listId: '', phase: 'done', pageToken: null, pages: 1, items: 1, newestPublishedAt: null, startedAt: NOW, updatedAt: NOW, completedAt: '2026-12-04T00:00:00.000Z' });
    saveMirrorProgress(store, { channelId: ch, listId: 'PL1', phase: 'listing', pageToken: 'p', pages: 1, items: 1, newestPublishedAt: null, startedAt: NOW, updatedAt: NOW, completedAt: null });

    const d = dashboardData(store, cfg, NOW, { dailyBudgetUnits: 10_000 });
    const h = hindiOf(d).health;
    expect(h.funnel).toEqual({ mirrored: 4, filmSongs: 2, ranked: 3, catalog: 3 });
    expect(h.exclusions).toEqual([{ reason: 'not_listed', count: 2 }, { reason: 'not_song', count: 1 }, { reason: 'remix', count: 1 }]);
    expect(h.tracklists).toEqual({ composer_match: 2, rejected: 1 });
    expect(h.playback).toEqual({ removed: 1, blockedUs: 1 });
    expect(h.views).toEqual({ oldest: NOW, newest: NOW });
    expect(h.history).toMatchObject({ cycle: null, read: 0, of: 3 });
    expect(d.health.mirror).toEqual({ lists: 2, unfinished: 1, oldestComplete: '2026-12-04T00:00:00.000Z', newestComplete: '2026-12-04T00:00:00.000Z' });
  });
});

describe('film synopses (Now playing column)', () => {
  it('reads a film once from TMDB and serves later requests from memory; no token answers empty', async () => {
    const urls: string[] = [];
    const tmdb: Transport = async (url) => { urls.push(url.pathname); return { status: 200, body: { overview: ' A war film. ' } }; };
    const overview = filmOverviews(tmdb, () => {});
    expect(await overview(42)).toBe('A war film.');
    expect(await overview(42)).toBe('A war film.');
    expect(urls).toEqual(['/3/movie/42']);
    expect(await filmOverviews(null, () => {})(42)).toBe('');
  });

  it('a TMDB failure answers empty, is logged, and is retried on the next request', async () => {
    let calls = 0;
    const logs: string[] = [];
    const tmdb: Transport = async () => (++calls === 1 ? { status: 404, body: {} } : { status: 200, body: { overview: 'Found.' } });
    const overview = filmOverviews(tmdb, (l) => logs.push(l));
    expect(await overview(7)).toBe('');
    expect(logs).toHaveLength(1);
    expect(await overview(7)).toBe('Found.');
  });
});

describe('home-screen install (dashboard-install.md §3)', () => {
  it('serves the manifest as JSON with the manifest content type', () => {
    const a = installAsset('/manifest.webmanifest')!;
    expect(a.type).toBe('application/manifest+json');
    const m = JSON.parse(a.body() as string);
    expect(m).toMatchObject({ display: 'standalone', start_url: '/', scope: '/', name: 'KAPZ', short_name: 'KAPZ' });
    expect(m.icons.map((i: { purpose: string }) => i.purpose)).toEqual(['any', 'any', 'maskable']);
  });

  it('serves every listed icon as a PNG, including the ones the manifest names', () => {
    for (const f of ICON_FILES) {
      const a = installAsset(`/icons/${f}`)!;
      expect(a.type).toBe('image/png');
      expect((a.body() as Buffer).subarray(1, 4).toString('latin1')).toBe('PNG');
    }
    for (const i of MANIFEST.icons) expect(ICON_FILES.has(i.src.replace('/icons/', ''))).toBe(true);
    expect(installAsset('/favicon.ico')?.type).toBe('image/png');
  });

  it('answers nothing for other paths, so no file outside the list can be read', () => {
    for (const p of ['/icons/make-icons.py', '/icons/../dashboard.ts', '/icons/%2e%2e%2fdashboard.html', '/icons/other.png', '/manifest.json', '/']) {
      expect(installAsset(p)).toBeNull();
    }
  });
});
