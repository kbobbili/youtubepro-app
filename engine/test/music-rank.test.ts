import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadMusicConfig } from '../src/music/config.ts';
import { curateYear, writeCatalog } from '../src/music/curate.ts';
import { anniversary, buildCatalog, rankYear, type CatalogInput, type RankedSong } from '../src/music/rank.ts';
import { latestCompleteRankings, rankingStatus, replaceFilms, saveTags, upsertMusicVideo, videoStates, type FilmRow, type MusicTag, type VideoState } from '../src/music/store.ts';
import { tagPromptVersion, type ClaudeClient } from '../src/music/tag.ts';
import { Store } from '../src/store.ts';

const NOW = '2026-12-04T20:00:00.000Z';
const CH = 'UCaaaaaaaaaaaaaaaaaaaaaa';
const DUR = { min: 120, max: 600 };

const film = (tmdbId: number, title: string, releaseDate: string): FilmRow => ({
  language: 'hindi', tmdbId, title, originalTitle: null, releaseDate, year: Number(releaseDate.slice(0, 4)), composers: [], popularity: 1, fetchedAt: NOW,
});
const tag = (videoId: string, tmdbId: number, song: string, o: Partial<MusicTag> = {}): MusicTag => ({
  videoId, language: 'hindi', tmdbId, song, kind: 'full_video', mood: 'romantic', excludedReason: null, promptVersion: tagPromptVersion('hindi'), model: 'm', taggedAt: NOW, ...o,
});
const video = (videoId: string, views: number, o: Partial<VideoState> = {}): VideoState => ({
  videoId, channelId: CH, title: videoId, publishedAt: '2012-05-01T00:00:00Z', durationSeconds: 240, views, playableUs: true, available: true, ...o,
});

describe('rankYear (plan §2 ranking rules)', () => {
  const films = [film(1, 'Ghost', '2012-10-12'), film(2, 'Barfi', '2012-09-14')];

  it('scores a song by its most-viewed eligible video and publishes the best kind (full > lyric > audio, then views)', () => {
    const r = rankYear({
      films, duration: DUR,
      tags: [tag('full', 1, 'Tu Hi Hai'), tag('lyric', 1, 'Tu Hi Hai', { kind: 'lyrical' }), tag('audio', 1, 'Tu Hi Hai', { kind: 'audio' }), tag('b', 2, 'Ala Barfi')],
      videos: new Map([['full', video('full', 10)], ['lyric', video('lyric', 900)], ['audio', video('audio', 50)], ['b', video('b', 500)]].map(([k, v]) => [k as string, v as VideoState])),
    });
    expect(r.songs.map((s) => [s.rank, s.song, s.views, s.videoId, s.kind, s.videos])).toEqual([
      [1, 'Tu Hi Hai', 900, 'full', 'full_video', 3],
      [2, 'Ala Barfi', 500, 'b', 'full_video', 1],
    ]);
    expect(r.songs[0]).toMatchObject({ film: 'Ghost', releaseDate: '2012-10-12', mood: 'romantic' });
  });

  it('uses only eligible videos: available, US-playable, 2–10 minutes; a song with none is dropped', () => {
    const r = rankYear({
      films, duration: DUR,
      tags: [tag('gone', 1, 'A'), tag('blocked', 1, 'A'), tag('short', 1, 'A'), tag('long', 1, 'A'), tag('ok', 1, 'A', { kind: 'audio' }), tag('x', 2, 'B')],
      videos: new Map([
        ['gone', video('gone', 9e6, { available: false })], ['blocked', video('blocked', 8e6, { playableUs: false })], ['short', video('short', 7e6, { durationSeconds: 90 })],
        ['long', video('long', 6e6, { durationSeconds: 700 })], ['ok', video('ok', 100)], ['x', video('x', 5e6, { available: false })],
      ]),
    });
    expect(r.songs.map((s) => [s.song, s.videoId, s.views])).toEqual([['A', 'ok', 100]]);
    expect(r.droppedSongs).toBe(1);
  });

  it('skips exclusions, other films and non-songs; same name (normalized) is one song; majority mood', () => {
    const r = rankYear({
      films, duration: DUR,
      tags: [
        tag('a', 1, 'Tu Hi Hai'), tag('b', 1, 'tu hi hai!', { mood: 'soulful' }), tag('c', 1, 'Tu Hi Hai', { kind: 'lyrical' }),
        tag('rmx', 1, 'Remix', { excludedReason: 'remix' }), tag('dev', 1, 'Bhajan', { excludedReason: 'devotional' }), tag('o', 99, 'Other Film'), tag('k', 1, 'Clip', { kind: 'other' }),
      ],
      videos: new Map(['a', 'b', 'c', 'rmx', 'dev', 'o', 'k'].map((id) => [id, video(id, 10)])),
    });
    expect(r.songs.map((s) => [s.song, s.videos, s.mood])).toEqual([['Tu Hi Hai', 3, 'romantic']]);
  });

  it('counts songs still waiting for a mood (the year is then incomplete)', () => {
    const r = rankYear({ films, duration: DUR, tags: [tag('a', 1, 'A', { mood: null }), tag('b', 2, 'B')], videos: new Map([['a', video('a', 1)], ['b', video('b', 2)]]) });
    expect(r.songsWithoutMood).toBe(1);
    expect(r.songs.map((s) => s.song)).toEqual(['B']);
  });
});

describe('buildCatalog (plan §1 playlist order, §2 roll-over and This Year)', () => {
  const cfg = loadMusicConfig();
  const song = (rank: number, s: Partial<RankedSong> & { releaseDate: string }): RankedSong => ({
    rank, key: `k${rank}-${s.song ?? ''}`, tmdbId: 1, film: 'F', song: `S${rank}`, mood: 'romantic', views: 1000 - rank, scorePublishedAt: s.releaseDate + 'T00:00:00Z',
    videoId: `v${rank}-${s.releaseDate}`, kind: 'full_video', videoTitle: '', channelId: CH, videos: 1, ...s,
  });
  const input = (o: Partial<CatalogInput>): CatalogInput => ({
    now: NOW, collections: cfg.collections.filter((c) => c.language === 'hindi'), moods: cfg.moods, songsPerYear: () => 2,
    thisYear: { minViewsPerDay: null, minAgeDays: 7 }, rankings: [], ...o,
  });
  const col = (c: ReturnType<typeof buildCatalog>, id: string) => c.collections.find((x) => x.id === id)!;

  it('mood playlists: top N per year, release year descending, then views; feel_good publishes in Soulful', () => {
    const c = buildCatalog(input({
      rankings: [
        { language: 'hindi', year: 2012, version: 3, createdAt: NOW, songs: [song(1, { releaseDate: '2012-03-01', views: 900 }), song(2, { releaseDate: '2012-04-01', mood: 'feel_good', views: 800 }), song(3, { releaseDate: '2012-05-01', views: 700 })] },
        { language: 'hindi', year: 2013, version: 1, createdAt: NOW, songs: [song(1, { releaseDate: '2013-03-01', views: 50 }), song(2, { releaseDate: '2013-04-01', views: 40, mood: 'party' })] },
      ],
    }));
    expect(col(c, 'music-hindi-romantic').songs.map((s) => [s.year, s.views])).toEqual([[2013, 50], [2012, 900]]); // rank 3 of 2012 is outside top 2
    expect(col(c, 'music-hindi-soulful').songs.map((s) => [s.year, s.mood])).toEqual([[2012, 'feel_good']]);
    expect(col(c, 'music-hindi-party').songs).toHaveLength(1);
    expect(c.years.hindi!.map((y) => [y.year, y.version])).toEqual([[2013, 1], [2012, 3]]);
  });

  it('roll-over: an in-window song leaves This Year at the film anniversary and stays in its mood playlist only if it ranks in the whole film year', () => {
    // 2025 ranking, N = 2: A (film inside the window, rank 1), B (older film, rank 2), C (inside the window, rank 3).
    const rankings = [{
      language: 'hindi', year: 2025, version: 1, createdAt: NOW, songs: [
        song(1, { song: 'A', releaseDate: '2025-12-15', scorePublishedAt: '2025-11-20T00:00:00Z', views: 9_000_000 }),
        song(2, { song: 'B', releaseDate: '2025-01-10', views: 8_000_000 }),
        song(3, { song: 'C', releaseDate: '2025-12-15', scorePublishedAt: '2025-11-20T00:00:00Z', views: 7_000_000 }),
      ],
    }];
    const thisYear = { minViewsPerDay: 1000, minAgeDays: 7 };
    const before = buildCatalog(input({ now: '2026-12-10T12:00:00Z', thisYear, rankings }));
    expect(col(before, 'music-hindi-this-year').songs.map((s) => s.song)).toEqual(['A', 'C']);
    expect(col(before, 'music-hindi-romantic').songs.map((s) => s.song)).toEqual(['A', 'B', 'C']); // This Year songs are in their mood playlist too

    expect(anniversary('2025-12-15')).toBe('2026-12-15');
    const after = buildCatalog(input({ now: '2026-12-15T12:00:00Z', thisYear, rankings }));
    expect(col(after, 'music-hindi-this-year').songs).toEqual([]);
    expect(col(after, 'music-hindi-romantic').songs.map((s) => s.song)).toEqual(['A', 'B']); // C ranks 3rd across all of 2025
  });

  it('This Year: released films only, scored upload at least 7 days old and at or above T, newest release first', () => {
    const rankings = [{
      language: 'hindi', year: 2026, version: 1, createdAt: NOW, songs: [
        song(1, { song: 'new-upload', releaseDate: '2026-11-01', scorePublishedAt: '2026-12-01T00:00:00Z', views: 10_000_000 }), // 3 days old
        song(2, { song: 'slow', releaseDate: '2026-10-01', scorePublishedAt: '2026-06-07T00:00:00Z', views: 1_000 }), // below T
        song(3, { song: 'older-release', releaseDate: '2026-03-01', scorePublishedAt: '2026-02-01T00:00:00Z', views: 5_000_000 }),
        song(4, { song: 'newer-release', releaseDate: '2026-09-01', scorePublishedAt: '2026-08-01T00:00:00Z', views: 2_000_000 }),
        song(5, { song: 'unreleased', releaseDate: '2027-01-20', scorePublishedAt: '2026-10-01T00:00:00Z', views: 9_000_000 }),
      ],
    }];
    const c = buildCatalog(input({ thisYear: { minViewsPerDay: 1000, minAgeDays: 7 }, rankings }));
    expect(col(c, 'music-hindi-this-year').songs.map((s) => s.song)).toEqual(['newer-release', 'older-release']);
    expect(col(c, 'music-hindi-this-year').songs[0]!.viewsPerDay).toBeGreaterThan(1000);
  });

  it('This Year keeps the top `size` songs by views per day above the floor; the rest stay out of moods too', () => {
    const rankings = [{
      language: 'hindi', year: 2026, version: 1, createdAt: NOW, songs: [
        song(1, { song: 'hit', releaseDate: '2026-03-01', scorePublishedAt: '2026-03-01T00:00:00Z', views: 50_000_000 }),
        song(2, { song: 'mid', releaseDate: '2026-09-01', scorePublishedAt: '2026-09-01T00:00:00Z', views: 9_000_000 }),
        song(3, { song: 'weak', releaseDate: '2026-10-01', scorePublishedAt: '2026-10-01T00:00:00Z', views: 500_000 }),
        song(4, { song: 'below-floor', releaseDate: '2026-11-01', scorePublishedAt: '2026-06-01T00:00:00Z', views: 1_000 }),
      ],
    }];
    const c = buildCatalog(input({ thisYear: { minViewsPerDay: 1000, minAgeDays: 7, size: 2 }, rankings }));
    expect(col(c, 'music-hindi-this-year').songs.map((s) => s.song)).toEqual(['mid', 'hit']); // newest release first
    expect(col(c, 'music-hindi-romantic').songs.map((s) => s.song).sort()).toEqual(['hit', 'mid']);
    const uncapped = buildCatalog(input({ thisYear: { minViewsPerDay: 1000, minAgeDays: 7, size: null }, rankings }));
    expect(col(uncapped, 'music-hindi-this-year').songs.map((s) => s.song)).toEqual(['weak', 'mid', 'hit']);
  });

  it('without a threshold T, This Year is empty and says so', () => {
    const c = buildCatalog(input({ rankings: [{ language: 'hindi', year: 2026, version: 1, createdAt: NOW, songs: [song(1, { releaseDate: '2026-06-01' })] }] }));
    expect(col(c, 'music-hindi-this-year').songs).toEqual([]);
    expect(col(c, 'music-hindi-this-year').issues.join()).toMatch(/threshold T/);
    expect(col(c, 'music-hindi-romantic').songs).toEqual([]); // inside the window and not in This Year
  });
});

describe('snapshots and the catalog file (year-level last-known-good)', () => {
  const cfg = loadMusicConfig();
  const noClaude: ClaudeClient = { parse: () => Promise.reject(new Error('no Claude in this test')) };

  function seed() {
    const store = new Store(':memory:');
    replaceFilms(store, 'hindi', 2012, [{ tmdbId: 1, title: 'Ghost', originalTitle: null, releaseDate: '2012-10-12', year: 2012, composers: [], popularity: 1 }], NOW);
    const add = (id: string, title: string, views: number) =>
      upsertMusicVideo(store, { videoId: id, channelId: cfg.languages.hindi!.channels[0]!.id, title, publishedAt: '2012-06-01T00:00:00Z', durationSeconds: 240, views, playableUs: true, foundVia: 'uploads' }, NOW);
    add('a', 'Tu Hi Hai | Ghost', 500);
    add('b', 'Second Song | Ghost', 300);
    saveTags(store, [tag('a', 1, 'Tu Hi Hai'), tag('b', 1, 'Second Song', { mood: 'party' })]);
    return { store, add };
  }
  const curate = (store: Store) => curateYear({
    store, claude: noClaude, runId: 'r', language: 'hindi', year: 2012, channelIds: cfg.languages.hindi!.channels.map((c) => c.id), duration: DUR,
    model: 'h', effort: 'low', moodModel: 'o', moodEffort: 'low', now: () => NOW, cfg, skipTag: true,
  });

  it('a fully tagged year gives a complete snapshot; a partly tagged one is saved incomplete and the catalog keeps the last complete one', async () => {
    const { store, add } = seed();
    expect(await curate(store)).toMatchObject({ version: 1, complete: true, songs: 2, incomplete: [] });

    // A new upload arrives and is not tagged yet: the year's next snapshot is incomplete.
    add('c', 'Third Song | Ghost', 9_000);
    const r2 = await curate(store);
    expect(r2).toMatchObject({ version: 2, complete: false });
    expect(r2.incomplete.join()).toMatch(/1 candidate video\(s\) not tagged/);
    expect(latestCompleteRankings(store, 'hindi').map((r) => r.version)).toEqual([1]);
    expect(rankingStatus(store)[0]).toMatchObject({ year: 2012, latestVersion: 2, latestComplete: false, completeVersion: 1 });

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'music-cat-'));
    const file = path.join(dir, 'music-catalog.json');
    const cat = writeCatalog(store, cfg, file, NOW);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual(JSON.parse(JSON.stringify(cat)));
    expect(cat.years.hindi).toEqual([{ year: 2012, version: 1, createdAt: NOW, songs: 2 }]);
    expect(cat.collections.find((c) => c.id === 'music-hindi-romantic')!.songs.map((s) => s.videoId)).toEqual(['a']);
    expect(cat.collections.find((c) => c.id === 'music-hindi-party')!.songs.map((s) => s.videoId)).toEqual(['b']);
    expect(cat.collections.find((c) => c.id === 'music-telugu-party')!.issues.join()).toMatch(/No curated years for telugu/);
    expect(fs.existsSync(`${file}.tmp`)).toBe(false);
  });

  it('a year that never completed is absent from the catalog', async () => {
    const { store } = seed();
    store.db.prepare('UPDATE music_tags SET mood = NULL WHERE video_id = ?').run('b');
    const r = await curate(store);
    expect(r.complete).toBe(false);
    expect(r.incomplete.join()).toMatch(/1 song\(s\) without a mood/);
    const cat = writeCatalog(store, cfg, path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'music-cat-')), 'c.json'), NOW);
    expect(cat.years.hindi).toBeUndefined();
    expect(videoStates(store, ['a', 'zz']).size).toBe(1);
  });
});
