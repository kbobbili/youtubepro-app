import { describe, expect, it } from 'vitest';
import { loadMusicConfig } from '../src/music/config.ts';
import { dashboardData, parseCut } from '../src/music/dashboard.ts';
import type { RankedSong } from '../src/music/rank.ts';
import { saveRanking } from '../src/music/store.ts';
import { Store } from '../src/store.ts';

const NOW = '2026-12-05T20:00:00.000Z';
const cfg = loadMusicConfig();

const song = (rank: number, releaseDate: string, mood = 'romantic'): RankedSong => ({
  rank, key: `k${rank}`, tmdbId: 1, film: 'Film', releaseDate, song: `Song ${rank}`, mood, views: 1000 - rank, scorePublishedAt: releaseDate,
  videoId: `v${releaseDate.slice(0, 4)}-${rank}`, kind: 'full_video', videoTitle: 't', channelId: 'UC', videos: 1,
});
const songs = (n: number, releaseDate: string) => Array.from({ length: n }, (_, i) => song(i + 1, releaseDate, i % 2 ? 'party' : 'feel_good'));

describe('music dashboard data', () => {
  it('shows every year from the first configured year to now: curated, incomplete or pending; kept songs follow the cut', () => {
    const store = new Store(':memory:');
    saveRanking(store, { language: 'hindi', year: 2012, complete: true, songs: songs(80, '2012-06-01'), issues: [], createdAt: NOW });
    saveRanking(store, { language: 'hindi', year: 2020, complete: true, songs: songs(120, '2020-06-01'), issues: [], createdAt: NOW });
    saveRanking(store, { language: 'hindi', year: 2020, complete: false, songs: [], issues: ['x'], createdAt: NOW });

    const d = dashboardData(store, cfg, NOW, { dailyBudgetUnits: 10_000 });
    const hindi = d.languages.find((l) => l.language === 'hindi')!;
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
    expect(d.cut).toMatchObject({ recent: 100, older: 100, fromConfig: true });

    // What-if cut: 30 every year.
    const w = dashboardData(store, cfg, NOW, { dailyBudgetUnits: 10_000, cut: { split: 2015, recent: 30, older: 30 } });
    const wh = w.languages.find((l) => l.language === 'hindi')!;
    expect(total(wh.collections)).toBe(60);
    expect(wh.years.find((y) => y.year === 2020)!.songs.filter((s) => s.kept)).toHaveLength(30);
    expect(w.cut.fromConfig).toBe(false);
  });

  it('marks songs still in the rolling window, which are not judged by the year cut', () => {
    const store = new Store(':memory:');
    saveRanking(store, { language: 'hindi', year: 2026, complete: true, songs: [song(1, '2026-06-01'), song(2, '2026-12-25')], issues: [], createdAt: NOW });
    const y = dashboardData(store, cfg, NOW, { dailyBudgetUnits: 10_000 }).languages[0]!.years.find((x) => x.year === 2026)!;
    expect(y.songs.map((s) => [s.inWindow, s.kept])).toEqual([[true, false], [false, false]]); // second: not released yet
  });

  it('accepts a what-if cut only when all three numbers are valid', () => {
    expect(parseCut(new URLSearchParams('split=2015&recent=50&older=30'))).toEqual({ split: 2015, recent: 50, older: 30 });
    expect(parseCut(new URLSearchParams('split=2015&recent=50'))).toBeUndefined();
    expect(parseCut(new URLSearchParams('split=2015&recent=-1&older=3'))).toBeUndefined();
  });
});
