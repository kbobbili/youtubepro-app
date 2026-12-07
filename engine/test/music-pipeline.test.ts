import { describe, expect, it } from 'vitest';
import type { JsonResponse, Transport } from '../src/http.ts';
import { musicYouTube, MusicStop } from '../src/music/budget.ts';
import { loadMusicConfig } from '../src/music/config.ts';
import type { CurateReport } from '../src/music/curate.ts';
import type { FilmsReport } from '../src/music/films.ts';
import type { MirrorSummary } from '../src/music/mirror.ts';
import { backfill, curateReason, liveSteps, recent, weekly, type PipelineSteps, type RecoverReport } from '../src/music/pipeline.ts';
import { rollOvers, suggestThreshold, thinFilms, thisYearScores, windowYears, type MusicCatalog, type RankedSong } from '../src/music/rank.ts';
import { mirrorProgress, recoveryListId, replaceFilms, saveRanking, startMusicRun, upsertMusicVideo, type FilmRow } from '../src/music/store.ts';
import { ClaudeNeedsUser, type ClaudeClient, type TagReport } from '../src/music/tag.ts';
import { quotaDay, quotaExhausted } from '../src/quota.ts';
import { Store } from '../src/store.ts';
import { QuotaExceededError } from '../src/youtube/client.ts';

const NOW = '2026-12-05T20:00:00.000Z';
const cfg = loadMusicConfig();
const TS = cfg.languages.hindi!.channels[0]!.id; // T-Series

const filmRow = (tmdbId: number, title: string, releaseDate: string, popularity = 1): Omit<FilmRow, 'language' | 'fetchedAt'> => ({
  tmdbId, title, originalTitle: null, releaseDate, year: Number(releaseDate.slice(0, 4)), composers: [], popularity,
});

const song = (rank: number, tmdbId: number, releaseDate: string, o: Partial<RankedSong> = {}): RankedSong => ({
  rank, key: `${tmdbId}|s${rank}`, tmdbId, film: `Film ${tmdbId}`, releaseDate, song: `Song ${rank}`, mood: 'romantic', views: 1000, scorePublishedAt: releaseDate,
  videoId: `v${tmdbId}-${rank}`, kind: 'full_video', videoTitle: 't', channelId: TS, videos: 1, ...o,
});

const emptyCatalog = (): MusicCatalog => ({ version: 1, generatedAt: NOW, years: {}, collections: [], issues: [] });
const tagReport = (o: Partial<TagReport> = {}): TagReport => ({
  language: 'hindi', year: 0, films: 0, candidates: 0, alreadyTagged: 0, tagged: 0, songs: 0, skippedVideos: 0, skippedChunks: 0,
  merge: { films: 0, calls: 0, namesMerged: 0, skippedFilms: 0 }, mood: { songs: 0, decided: 0, copied: 0, calls: 0, skippedSongs: 0, notFilmSongs: [] },
  usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 }, issues: [], ...o,
});

/** Fake steps that record their calls. Films store one film per year; curate saves a complete snapshot. */
function fakeSteps(store: Store, o: { mirror?: () => never; views?: () => never; tags?: () => never; recover?: (year: number) => void; curate?: (year: number) => Partial<CurateReport> | never } = {}) {
  const calls: string[] = [];
  const steps: PipelineSteps = {
    films: async (language, year) => {
      calls.push(`films ${year}`);
      replaceFilms(store, language, year, [filmRow(year, `Film ${year}`, `${year}-03-01`)], NOW);
      return { language, year, films: 1, filmsFromStore: false, tracklists: { kept: 0, fetched: 0, composer_match: 0, exact_year: 0, not_found: 0, rejected: 0, errors: 0, skipped: 0 }, issues: [] } satisfies FilmsReport;
    },
    mirror: async (language) => {
      calls.push(`mirror ${language}`);
      o.mirror?.();
      return { channels: [], refreshed: 0, issues: [] } satisfies MirrorSummary;
    },
    recover: async (_language, year) => {
      calls.push(`recover ${year}`);
      o.recover?.(year);
      return { channels: [], playlistsRead: 0, added: 0 } satisfies RecoverReport;
    },
    curate: async (language, year) => {
      calls.push(`curate ${year}`);
      const extra = o.curate?.(year) ?? {};
      const complete = extra.complete ?? true;
      const version = saveRanking(store, { language, year, complete, songs: [song(1, year, `${year}-03-01`)], issues: [], createdAt: NOW });
      return { tag: tagReport(), version, complete, songs: 1, topN: 100, incomplete: [], droppedSongs: 0, ...extra };
    },
    catalog: () => {
      calls.push('catalog');
      return emptyCatalog();
    },
    views: async (languages) => {
      calls.push(`views ${languages.join(',')}`);
      o.views?.();
      return { checkedOn: '2026-12-05', tracked: 0, read: 0, removed: 0 };
    },
    tags: async (language) => {
      calls.push(`tags ${language}`);
      o.tags?.();
      return [{ language, tag: 'dance', status: 'ok', matched: 1, joined: 1, left: 0 }];
    },
  };
  return { steps, calls };
}

const ctx = (store: Store, steps: PipelineSteps, now = NOW) => ({ store, cfg, steps, now: () => now });

describe('weekly (plan §5.7)', () => {
  it('runs views first, then films for the window years → mirror → recent (re-curate window years) → catalog; publishing is deferred', async () => {
    const store = new Store(':memory:');
    const { steps, calls } = fakeSteps(store);
    const r = await weekly(ctx(store, steps), { languages: ['hindi'] });
    expect(calls).toEqual(['views hindi', 'films 2026', 'films 2025', 'mirror hindi', 'curate 2026', 'curate 2025', 'catalog', 'tags hindi']);
    expect(r.tags).toMatchObject([{ language: 'hindi', tag: 'dance', status: 'ok' }]);
    expect(r.views).toMatchObject({ checkedOn: '2026-12-05' });
    expect(r.status).toBe('ok');
    expect(r.halted).toBeUndefined();
    expect(r.steps.at(-1)).toMatchObject({ step: 'publish', status: 'skipped' });
    expect(r.thisYear[0]).toMatchObject({ language: 'hindi', years: [2026, 2025] });
  });

  it('stops cleanly at the music budget: no later YouTube or Claude step runs, the catalog is still rebuilt', async () => {
    const store = new Store(':memory:');
    const { steps, calls } = fakeSteps(store, { mirror: () => { throw new MusicStop('budget', 'Music budget reached'); } });
    const r = await weekly(ctx(store, steps), { languages: ['hindi'] });
    expect(calls).toEqual(['views hindi', 'films 2026', 'films 2025', 'mirror hindi', 'catalog', 'tags hindi']);
    expect(r.status).toBe('budget_limited');
    expect(r.halted).toMatch(/mirror hindi: Music budget reached/);
    expect(r.steps.some((s) => s.step === 'publish')).toBe(false);
  });

  it('a budget stop in views halts the run before any other YouTube or Claude step; the catalog is still rebuilt', async () => {
    const store = new Store(':memory:');
    const { steps, calls } = fakeSteps(store, { views: () => { throw new MusicStop('budget', 'Music budget reached'); } });
    const r = await weekly(ctx(store, steps), { languages: ['hindi', 'telugu'] });
    expect(calls).toEqual(['views hindi,telugu', 'catalog', 'tags hindi', 'tags telugu']);
    expect(r.status).toBe('budget_limited');
    expect(r.halted).toMatch(/^views: Music budget reached/);
  });

  it("JioSaavn tags run on the catalog's terms: after a quota stop yes, after a crash no (jiosaavn-tags.md §5.1)", async () => {
    const store = new Store(':memory:');
    const quota = fakeSteps(store, { mirror: () => { throw new QuotaExceededError('quotaExceeded'); } });
    const q = await weekly(ctx(store, quota.steps), { languages: ['hindi'] });
    expect(quota.calls.slice(-2)).toEqual(['catalog', 'tags hindi']);
    expect(q.status).toBe('quota_exhausted');
    expect(q.halted).toMatch(/^mirror hindi/);

    const crash = fakeSteps(new Store(':memory:'), { mirror: () => { throw new Error('boom'); } });
    const c = await weekly(ctx(store, crash.steps), { languages: ['hindi'] });
    expect(c.status).toBe('failed');
    expect(crash.calls).not.toContain('catalog');
    expect(crash.calls).not.toContain('tags hindi');
  });

  it('a tag that failed to refresh degrades the run and is reported; the run still finishes', async () => {
    const store = new Store(':memory:');
    const { steps } = fakeSteps(store);
    const r = await weekly(ctx(store, { ...steps, tags: async (language) => [{ language, tag: 'workout', status: 'failed', note: 'list 1 read short: 3 of 9 songs' }] }), { languages: ['hindi'] });
    expect(r.status).toBe('degraded');
    expect(r.issues).toContain('tags hindi: workout: kept the previous songs (list 1 read short: 3 of 9 songs)');
    expect(r.steps.at(-1)).toMatchObject({ step: 'publish' });
  });

  it("YouTube's quotaExceeded marks the shared quota day (sports stops too) and halts the run", async () => {
    const store = new Store(':memory:');
    const { steps } = fakeSteps(store, { mirror: () => { throw new QuotaExceededError('quotaExceeded'); } });
    const r = await weekly(ctx(store, steps), { languages: ['hindi'] });
    expect(r.status).toBe('quota_exhausted');
    expect(quotaExhausted(store, NOW)).toMatchObject({ source: 'music' });
  });

  it('reports roll-overs since the previous catalog', async () => {
    const store = new Store(':memory:');
    const { steps } = fakeSteps(store);
    // A 2025 film released 2025-12-01 reached its anniversary on 2026-12-01, inside (since, now].
    saveRanking(store, { language: 'hindi', year: 2024, complete: true, songs: [song(1, 7, '2024-12-01')], issues: [], createdAt: NOW });
    saveRanking(store, { language: 'hindi', year: 2025, complete: true, songs: [song(1, 9, '2025-12-01'), song(150, 9, '2025-12-01')], issues: [], createdAt: NOW });
    const r = await weekly(ctx(store, { ...steps, curate: async () => ({ version: 0, complete: true, songs: 0, topN: 100, incomplete: [], droppedSongs: 0 }) }), { languages: ['hindi'], since: '2026-11-28T00:00:00Z' });
    expect(r.rollOvers).toEqual([{ language: 'hindi', year: 2025, film: 'Film 9', anniversary: '2026-12-01', kept: ['Song 1'], dropped: ['Song 150'] }]);
  });
});

describe('backfill (plan §5.9 Slice 8)', () => {
  it('goes newest year first and resumes after a budget stop without redoing finished years', async () => {
    const store = new Store(':memory:');
    let stopAt: number | undefined = 2024;
    const { steps, calls } = fakeSteps(store, { recover: (y) => { if (y === stopAt) throw new MusicStop('budget', 'Music budget reached'); } });
    const first = await backfill(ctx(store, steps), { language: 'hindi', from: 2023, to: 2025 });
    expect(calls).toEqual(['mirror hindi', 'films 2025', 'recover 2025', 'curate 2025', 'films 2024', 'recover 2024', 'catalog']);
    expect(first.status).toBe('budget_limited');

    calls.length = 0;
    stopAt = undefined;
    const second = await backfill(ctx(store, steps), { language: 'hindi', from: 2023, to: 2025 });
    // 2025 has a complete snapshot and nothing new; 2024's films are already stored.
    expect(calls).toEqual(['mirror hindi', 'recover 2025', 'recover 2024', 'curate 2024', 'films 2023', 'recover 2023', 'curate 2023', 'catalog']);
    expect(second.steps.find((s) => s.step === 'curate' && s.year === 2025)).toMatchObject({ status: 'skipped' });
    expect(second.status).toBe('ok');
  });

  it('re-curates a finished year when a new candidate video was mirrored after its snapshot, or with redo', async () => {
    const store = new Store(':memory:');
    replaceFilms(store, 'hindi', 2012, [filmRow(1, 'Agneepath', '2012-01-26')], NOW);
    saveRanking(store, { language: 'hindi', year: 2012, complete: true, songs: [], issues: [], createdAt: '2026-12-01T00:00:00Z' });
    expect(curateReason(store, cfg, 'hindi', 2012)).toBeUndefined();
    upsertMusicVideo(store, { videoId: 'new', channelId: TS, title: 'Chikni Chameli | Agneepath', publishedAt: '2011-12-20T00:00:00Z', durationSeconds: 240, views: 9, playableUs: true, foundVia: 'playlist' }, NOW);
    expect(curateReason(store, cfg, 'hindi', 2012)).toMatch(/1 candidate video/);

    const { steps, calls } = fakeSteps(store);
    saveRanking(store, { language: 'hindi', year: 2012, complete: true, songs: [], issues: [], createdAt: NOW });
    await backfill(ctx(store, steps), { language: 'hindi', from: 2012, to: 2012 });
    expect(calls).not.toContain('curate 2012');
    await backfill(ctx(store, steps), { language: 'hindi', from: 2012, to: 2012, redo: true });
    expect(calls).toContain('curate 2012');
  });

  it('a Claude credentials problem halts at once (needs the user); an outage stops curation as degraded', async () => {
    const store = new Store(':memory:');
    const a = fakeSteps(store, { curate: () => { throw new ClaudeNeedsUser('credit balance too low'); } });
    const r = await backfill(ctx(store, a.steps), { language: 'hindi', from: 2023, to: 2025 });
    expect(r.status).toBe('needs_user');
    expect(a.calls).toEqual(['mirror hindi', 'films 2025', 'recover 2025', 'curate 2025', 'catalog']);

    const store2 = new Store(':memory:');
    const b = fakeSteps(store2, { curate: () => ({ complete: false, incomplete: ['tagging stopped early (unavailable)'], tag: tagReport({ stopped: 'unavailable', issues: ['Claude overloaded'] }) }) });
    const r2 = await backfill(ctx(store2, b.steps), { language: 'hindi', from: 2023, to: 2025 });
    expect(r2.status).toBe('degraded');
    expect(r2.halted).toMatch(/Claude unavailable/);
    expect(b.calls).toEqual(['mirror hindi', 'films 2025', 'recover 2025', 'curate 2025', 'catalog']);
  });
});

describe('recent', () => {
  it('curates only the window years, fetching films only where none are stored', async () => {
    const store = new Store(':memory:');
    replaceFilms(store, 'hindi', 2026, [filmRow(1, 'X', '2026-05-01')], NOW);
    const { steps, calls } = fakeSteps(store);
    const r = await recent(ctx(store, steps), { language: 'hindi' });
    expect(calls).toEqual(['curate 2026', 'films 2025', 'curate 2025', 'catalog']);
    expect(r.thisYear[0]!.suggestions.map((s) => s.target)).toEqual([100, 125, 150]);
  });
});

/** Minimal YouTube Data API for playlist recovery: channel playlists, playlist items, video details. */
function playlistApi(playlists: Record<string, { title: string; videos: { id: string; channelId: string }[] }>) {
  const requests: URL[] = [];
  const transport: Transport = async (url): Promise<JsonResponse> => {
    requests.push(url);
    const q = url.searchParams;
    const ep = url.pathname.split('/').pop();
    if (ep === 'playlists') return { status: 200, body: { items: Object.entries(playlists).map(([id, p]) => ({ id, snippet: { title: p.title } })) } };
    if (ep === 'playlistItems') {
      const p = playlists[q.get('playlistId')!]!;
      return { status: 200, body: { items: p.videos.map((v) => ({ snippet: { title: v.id, channelId: v.channelId }, contentDetails: { videoId: v.id, videoPublishedAt: '2011-12-01T00:00:00Z' } })) } };
    }
    if (ep === 'videos') {
      const all = Object.values(playlists).flatMap((p) => p.videos);
      const items = q.get('id')!.split(',').map((id) => all.find((v) => v.id === id)!).map((v) => ({
        id: v.id, snippet: { title: `${v.id} | Agneepath`, channelId: v.channelId, publishedAt: '2011-12-01T00:00:00Z' }, contentDetails: { duration: 'PT4M' }, statistics: { viewCount: '100' },
      }));
      return { status: 200, body: { items } };
    }
    return { status: 404, body: {} };
  };
  return { transport, requests };
}

describe('playlist recovery for capped channels (plan §3, the 20,000-upload cap)', () => {
  it("reads only a capped channel's playlists naming a film or the year, once per year", async () => {
    const store = new Store(':memory:');
    replaceFilms(store, 'hindi', 2012, [filmRow(1, 'Agneepath', '2012-01-26')], NOW);
    replaceFilms(store, 'hindi', 2017, [filmRow(2, 'Raees', '2017-01-25')], NOW);
    // T-Series's uploads listing reaches back only to 2016-01-01.
    upsertMusicVideo(store, { videoId: 'u1', channelId: TS, title: 'x', publishedAt: '2016-01-01T00:00:00Z', durationSeconds: 240, views: 1, playableUs: true, foundVia: 'uploads' }, NOW);
    const api = playlistApi({
      PL1: { title: 'Agneepath (Full Album)', videos: [{ id: 'a', channelId: TS }, { id: 'foreign', channelId: 'UCzzzzzzzzzzzzzzzzzzzzzz' }] },
      PL2: { title: 'Romantic Hits', videos: [{ id: 'c', channelId: TS }] },
      PL3: { title: 'Bollywood 2012 Top Songs', videos: [{ id: 'b', channelId: TS }] },
    });
    startMusicRun(store, { id: 'r', step: 'backfill', startedAt: NOW, quotaDay: quotaDay(NOW) });
    const { youtube } = musicYouTube({ store, transport: api.transport, apiKey: 'k', runId: 'r', now: () => NOW, dailyBudgetUnits: 10_000, sportsReserve: 3000 });
    const none = (() => Promise.reject(new Error('unused'))) as unknown as Transport;
    const steps = liveSteps({ store, cfg, runId: 'r', now: () => NOW, youtube, claude: {} as ClaudeClient, tmdb: none, saavn: none, catalogFile: 'unused.json' });
    const mirror: MirrorSummary = { channels: [{ channelId: TS, name: 'T-Series', language: 'hindi', videoCount: 27_669, playlists: [], notes: [] }], refreshed: 0, issues: [] };

    expect(await steps.recover('hindi', 2012, mirror)).toEqual({ channels: ['T-Series'], playlistsRead: 2, added: 2 });
    expect(store.db.prepare("SELECT video_id FROM music_videos WHERE found_via = 'playlist' ORDER BY video_id").all()).toEqual([{ video_id: 'a' }, { video_id: 'b' }]);
    expect(mirrorProgress(store, TS, recoveryListId(2012))).toMatchObject({ phase: 'done' });

    const before = api.requests.length;
    expect(await steps.recover('hindi', 2012, mirror)).toEqual({ channels: [], playlistsRead: 0, added: 0 });
    // 2017 is covered by the uploads listing (oldest upload 2016-01-01 ≤ 2016-06-01): no playlists needed.
    expect(await steps.recover('hindi', 2017, mirror)).toEqual({ channels: [], playlistsRead: 0, added: 0 });
    expect(api.requests.length).toBe(before);
  });
});

describe('This Year scoring, gap and roll-over reports', () => {
  it('window years run from the year 12 months ago to this year', () => {
    expect(windowYears('2026-12-05T00:00:00Z')).toEqual([2026, 2025]);
    expect(windowYears('2027-01-01T00:00:00Z')).toEqual([2027, 2026]);
  });

  it('scores released in-window songs by views per day; T for a target counts only uploads at least 7 days old', () => {
    const rankings = [{
      language: 'hindi', year: 2026, version: 1, createdAt: NOW, songs: [
        song(1, 1, '2026-11-05', { views: 3_000_000, scorePublishedAt: '2026-11-05T20:00:00Z' }), // 30 days: 100,000/day
        song(2, 1, '2026-11-05', { views: 600_000, scorePublishedAt: '2026-11-25T20:00:00Z' }), // 10 days: 60,000/day
        song(3, 2, '2026-12-01', { views: 900_000, scorePublishedAt: '2026-12-02T20:00:00Z' }), // 3 days: too young
        song(4, 3, '2026-12-20', { views: 1, scorePublishedAt: '2026-12-01T00:00:00Z' }), // not released yet
        song(5, 4, '2025-11-01', { views: 1, scorePublishedAt: '2025-11-01T00:00:00Z' }), // past its anniversary
      ],
    }];
    const s = thisYearScores(rankings, NOW, 7);
    expect(s.map((x) => [x.song, Math.round(x.viewsPerDay), x.oldEnough])).toEqual([['Song 1', 100_000, true], ['Song 3', 300_000, false], ['Song 2', 60_000, true]].sort((a, b) => (b[1] as number) - (a[1] as number)));
    expect(suggestThreshold(s, 1)).toBe(100_000);
    expect(suggestThreshold(s, 2)).toBe(60_000);
    expect(suggestThreshold(s, 3)).toBeUndefined();
  });

  it('thin films: the most popular released films with fewer than the minimum songs', () => {
    const films = [filmRow(1, 'Big', '2025-01-01', 50), filmRow(2, 'Covered', '2025-02-01', 40), filmRow(3, 'Small', '2025-03-01', 1), filmRow(4, 'Unreleased', '2026-12-30', 99)]
      .map((f) => ({ ...f, language: 'hindi', fetchedAt: NOW }));
    const songs = [{ tmdbId: 1 }, { tmdbId: 2 }, { tmdbId: 2 }, { tmdbId: 2 }];
    expect(thinFilms(films, songs, NOW, { top: 2, minSongs: 3 })).toEqual([{ tmdbId: 1, title: 'Big', releaseDate: '2025-01-01', popularity: 50, songs: 1 }]);
  });

  it('roll-over report: a song stays in its mood playlist only if it ranks in the whole film year top N', () => {
    const rankings = [{ language: 'hindi', year: 2025, version: 1, createdAt: NOW, songs: [song(3, 1, '2025-12-02'), song(101, 1, '2025-12-02'), song(1, 2, '2025-12-20')] }];
    expect(rollOvers(rankings, '2026-11-28T00:00:00Z', NOW, () => 100)).toEqual([{ language: 'hindi', year: 2025, film: 'Film 1', anniversary: '2026-12-02', kept: ['Song 3'], dropped: ['Song 101'] }]);
  });
});
