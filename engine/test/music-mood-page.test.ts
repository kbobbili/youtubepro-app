import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadMusicConfig } from '../src/music/config.ts';
import { dashboardData, type DashboardData, type DashLanguage } from '../src/music/dashboard.ts';
import type { RankedSong } from '../src/music/rank.ts';
import { saveRanking } from '../src/music/store.ts';
import { Store } from '../src/store.ts';
import { UserStore } from '../src/music/user-store.ts';

// The page's mood-correction core (mood-corrections-and-tag-moods.md A.6), run on its own: the block between the
// mood-core markers in dashboard.html, against /api/data as the server builds it.

const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'music', 'dashboard.html');
type Gate = { begin(): number; current(n: number): boolean; written(): void };
type Move = (d: DashboardData, lang: string, key: string, vid: string, mood: string, corrected: boolean) => boolean;
const core = (): { loadGate: Gate; moveMood: Move } => {
  const html = fs.readFileSync(PAGE, 'utf8');
  const block = /\/\* mood-core:begin[^\n]*\n([\s\S]*?)\/\* mood-core:end \*\//.exec(html)?.[1];
  if (!block) throw new Error('mood-core block not found in dashboard.html');
  return new Function(`${block}\nreturn { loadGate, moveMood };`)() as { loadGate: Gate; moveMood: Move };
};

const NOW = '2026-12-05T20:00:00.000Z';
const cfg = loadMusicConfig();
const conf = { ...cfg, ranking: { ...cfg.ranking, thisYearMinViewsPerDay: 1, thisYearMinAgeDays: 1 } };
const ranked = (rank: number, year: number, o: Partial<RankedSong> = {}): RankedSong => ({
  rank, key: `${year * 1000 + rank}|song ${rank}`, tmdbId: year * 1000 + rank, film: `Film ${year} ${rank}`, releaseDate: `${year}-06-01`, song: `Song ${year} ${rank}`,
  mood: ['party', 'romantic', 'feel_good'][rank % 3]!, views: 100_000_000 - rank * 100_000, scorePublishedAt: `${year}-06-01`,
  videoId: `v${year}-${rank}`, kind: 'full_video', videoTitle: 't', channelId: 'UC', videos: 1, ...o,
});

/** Telugu: 2012–2023 rankings (180 songs each; 50 a year in the catalog), plus Ganga Theme in This Year (Romantic). */
const payload = (u?: UserStore): DashboardData => {
  const s = new Store(':memory:');
  for (let year = 2012; year <= 2023; year++) saveRanking(s, { language: 'telugu', year, complete: true, issues: [], createdAt: NOW, songs: Array.from({ length: 180 }, (_, i) => ranked(i + 1, year)) });
  saveRanking(s, { language: 'telugu', year: 2026, complete: true, issues: [], createdAt: NOW,
    songs: [ranked(1, 2026, { key: '501|ganga theme', tmdbId: 501, film: 'Bhogi', song: 'Ganga Theme', mood: 'romantic', videoId: 'vganga', releaseDate: '2026-01-10', scorePublishedAt: '2026-01-10' })] });
  const d = dashboardData(s, conf, NOW, { dailyBudgetUnits: 10_000, ...(u ? { corrections: (l: string, p: Parameters<UserStore['reconcileCorrections']>[1]) => { u.reconcileCorrections(l, p); return u.corrections(l); } } : {}) });
  return JSON.parse(JSON.stringify(d)) as DashboardData; // as the page receives it
};
const telugu = (d: DashboardData) => d.languages.find((l) => l.language === 'telugu')!;
/** What Home's tiles show, by the page's rules (homeData): Moods = the mood playlist within the Moods range; All-time =
 *  its 50 most viewed; New hits = This Year songs of that mood. */
const tiles = (L: DashLanguage, mood: string) => {
  const list = L.collections.find((c) => c.mood === mood)!.songs;
  const moodOf = new Map(L.years.flatMap((y) => y.songs).map((s) => [s.videoId, s.playlist]));
  return {
    moods: list.filter((s) => s.year >= L.home.moods.from && s.year <= L.home.moods.to).map((s) => s.videoId),
    allTime: [...list].sort((a, b) => b.views - a.views).slice(0, 50).map((s) => s.videoId),
    newHits: L.collections.find((c) => c.kind === 'this_year')!.songs.filter((s) => moodOf.get(s.videoId) === mood).map((s) => s.videoId),
    count: list.length,
  };
};

describe('page: a saved correction moves the song at once (A.6)', () => {
  it('a Romantic song corrected to Soulful leaves the Romantic lists and joins the Soulful ones; counts and All-time top 50 follow; the server agrees', () => {
    const { moveMood } = core();
    const d = payload(), L = telugu(d);
    // 2023's most viewed song, Romantic: once moved it enters Soulful's All-time top 50.
    const before = { r: tiles(L, 'romantic'), s: tiles(L, 'soulful') };
    const song = L.years.find((y) => y.year === 2023)!.songs.find((x) => x.playlist === 'romantic' && x.rank === 1)!;
    expect(before.r.allTime).toContain(song.videoId);
    expect(before.s.allTime).not.toContain(song.videoId);
    const queue = L.collections.find((c) => c.mood === 'romantic')!.songs.map((x) => x.videoId); // a queue built from Romantic

    expect(moveMood(d, 'telugu', song.songKey, song.videoId, 'soulful', true)).toBe(true);
    const after = { r: tiles(L, 'romantic'), s: tiles(L, 'soulful') };
    expect(after.r.count).toBe(before.r.count - 1);
    expect(after.s.count).toBe(before.s.count + 1);
    expect(after.r.moods).not.toContain(song.videoId);
    expect(after.s.moods).toContain(song.videoId);
    expect(after.r.allTime).not.toContain(song.videoId);
    expect(after.s.allTime).toContain(song.videoId); // it pushed Soulful's 50th out
    expect(after.s.allTime).toHaveLength(50);
    expect(after.r.allTime).toHaveLength(50); // Romantic's 51st moved up
    expect(L.years.find((y) => y.year === 2023)!.songs.find((x) => x.songKey === song.songKey)).toMatchObject({ playlist: 'soulful', corrected: true });
    // The queue is a snapshot: the move never touches it.
    expect(queue).toContain(song.videoId);

    // The server's answer after the write is the same lists, in the same order.
    const u = new UserStore(':memory:');
    u.setCorrection({ language: 'telugu', tmdbId: song.tmdbId, songKey: song.songKey, videoId: song.videoId, mood: 'soulful' }, NOW);
    const server = telugu(payload(u));
    for (const m of ['party', 'romantic', 'soulful']) {
      expect(L.collections.find((c) => c.mood === m)!.songs.map((x) => x.videoId), m).toEqual(server.collections.find((c) => c.mood === m)!.songs.map((x) => x.videoId));
    }
  });

  it('a New hit (Ganga Theme, Bhogi) moves from New hits × Romantic to × Soulful and stays in This Year', () => {
    const { moveMood } = core();
    const d = payload(), L = telugu(d);
    expect(tiles(L, 'romantic').newHits).toEqual(['vganga']);
    moveMood(d, 'telugu', '501|ganga theme', 'vganga', 'soulful', true);
    expect(tiles(L, 'romantic').newHits).toEqual([]);
    expect(tiles(L, 'soulful').newHits).toEqual(['vganga']);
    expect(L.collections.find((c) => c.kind === 'this_year')!.songs.map((x) => x.videoId)).toContain('vganga');
    // Back to Claude's choice.
    moveMood(d, 'telugu', '501|ganga theme', 'vganga', 'romantic', false);
    expect(tiles(L, 'romantic').newHits).toEqual(['vganga']);
    expect(L.years.find((y) => y.year === 2026)!.songs[0]).toMatchObject({ playlist: 'romantic', corrected: false });
  });

  it('a poll begun before the write and answering after it is dropped; one begun after applies', () => {
    const { loadGate } = core();
    const poll = loadGate.begin(); // the one-minute refresh, in flight (it read the old mood)
    loadGate.written(); // the correction is saved
    expect(loadGate.current(poll)).toBe(false); // its answer would put the old mood back: dropped
    const reload = loadGate.begin(); // the reload after the write
    expect(loadGate.current(reload)).toBe(true);
    const older = loadGate.begin(), newer = loadGate.begin();
    expect([loadGate.current(older), loadGate.current(newer)]).toEqual([false, true]); // as before: only the newest load
  });
});
