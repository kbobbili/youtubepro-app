import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

// docs/11-music/sharing-phase-6-admin-view.md slices 3-4: a person's page (Listening §5.3, History §5.4, Favorites
// §5.5). The counting runs from the page's history-core block on its own (no DOM), in a time zone with daylight saving.

const TZ0 = process.env.TZ;
process.env.TZ = 'America/New_York'; // DST 2026: starts Sun 8 Mar, ends Sun 1 Nov
afterAll(() => { process.env.TZ = TZ0; });

const PAGE = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'music', 'dashboard.html'), 'utf8');

type Song = { lang: string; songKey: string; videoId: string; song: string; mood: string; artists: { id: string; name: string }[] };
type Play = { language: string; songKey: string; videoId: string; playedAt: string; heardS: number; deviceId: string | null; playId?: string };
type Fav = { language: string; songKey: string; videoId: string; addedAt: string };
type Matched = { play: Play; song: Song; t: number };
type Bar = { first: string; last: string; start: number; n: number };
type Listening = {
  songs: number; heardS: number; bars: Bar[]; moods: { key: string; value: number; pct: number }[];
  topSongs: { song: Song; times: number }[]; topArtists: { id: string; name: string; times: number }[]; mostlyOn: string | null;
};
type Week = { week: number; days: { key: string; start: number; n: number }[]; total: number; sel: string | null; groups: { day: string; rows: (Matched & { day: string })[] }[]; older: boolean; newer: boolean };

const core = (() => {
  const block = /\/\* history-core:begin[^\n]*\n([\s\S]*?)\/\* history-core:end \*\//.exec(PAGE)?.[1];
  if (!block) throw new Error('history-core block not found in dashboard.html');
  return new Function(`${block}\nreturn { adminMatch, adminFavorites, adminListening, adminWeek, sharePct, historyView, peopleWeek, heardClock, localDays };`)() as {
    adminMatch: (plays: Play[], songOf: (p: Play) => Song | null) => Matched[];
    adminFavorites: (f: Fav[], songOf: (p: Fav) => Song | null) => { fav: Fav; song: Song }[];
    adminListening: (m: Matched[], now: number, range: number, o: { artistsOf: (s: Song) => { id: string; name: string }[] }) => Listening;
    adminWeek: (m: Matched[], now: number, week: number, day: string | null) => Week;
    sharePct: (v: Record<string, number>) => { key: string; value: number; pct: number }[];
    historyView: (plays: unknown[], now: number, songOf: (p: Play) => Song | null, sel: unknown) => { total: { plays: number }; days: { moods: Record<string, number> }[] };
    peopleWeek: (a: { recent: Play[]; last: Play[] }, now: number, songOf: (p: Play) => Song | null) => { total: number };
    heardClock: (s: number) => string;
    localDays: (now: number, n: number) => { key: string; start: number; end: number }[];
  };
})();

const at = (y: number, mo: number, d: number, h = 12, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const ARIJIT = { id: 'a1', name: 'Arijit Singh' }, PRITAM = { id: 'a2', name: 'Pritam' }, SID = { id: 't1', name: 'Sid Sriram' };
const CAT: Song[] = [
  { lang: 'hindi', songKey: 'h|1', videoId: 'vh1', song: 'Kesariya', mood: 'romantic', artists: [ARIJIT, PRITAM] },
  { lang: 'hindi', songKey: 'h|2', videoId: 'vh2', song: 'Badtameez Dil', mood: 'party', artists: [PRITAM, PRITAM] },
  // A singer who is also the album's music director: still one count per song heard.
  { lang: 'hindi', songKey: 'h|3', videoId: 'vh3', song: 'Channa Mereya', mood: 'soulful', artists: [ARIJIT, ARIJIT, PRITAM] },
  { lang: 'telugu', songKey: 't|1', videoId: 'vt1', song: 'Samajavaragamana', mood: 'romantic', artists: [SID] },
];
const songOf = (p: { language: string; songKey: string; videoId: string }) =>
  CAT.find((s) => s.lang === p.language && (s.songKey === p.songKey || s.videoId === p.videoId)) ?? null;
const artistsOf = (s: Song) => s.artists;
let ids = 0;
const play = (key: string, t: number, heardS = 200, deviceId: string | null = 'dev-phone'): Play => {
  const s = CAT.find((x) => x.songKey === key);
  return { language: s?.lang ?? 'hindi', songKey: key, videoId: s?.videoId ?? 'gone', playedAt: new Date(t).toISOString(), heardS, deviceId, playId: `p${++ids}` };
};
const listening = (plays: Play[], now: number, range: number) => core.adminListening(core.adminMatch(plays, songOf), now, range, { artistsOf });

describe('Listening ranges (§5.3): today plus the days before it, local midnight', () => {
  it('7, 30 and 90 days cut at local midnight; a play exactly at the edge is in, one a minute before is out', () => {
    const now = at(2026, 12, 9, 21);
    for (const range of [7, 30, 90]) {
      const edge = core.localDays(now, range)[0]!.start;
      const v = listening([play('h|1', edge), play('h|1', edge - 60_000)], now, range);
      expect(v.songs).toBe(1);
    }
  });

  it('a week across the autumn change is still seven local days (25-hour Sunday)', () => {
    const now = at(2026, 11, 2, 23, 59);
    const days = core.localDays(now, 7);
    expect(days[0]!.key).toBe('2026-10-27');
    const early = play('h|1', at(2026, 10, 27, 0, 30)); // more than 7 × 24 h back, but on the window's first day
    expect(now - Date.parse(early.playedAt)).toBeGreaterThan(7 * 24 * 3_600_000);
    expect(listening([early], now, 7).songs).toBe(1);
  });

  it('7 and 30 days draw one bar a day; 90 days draws 13 week bars ending today, the oldest partial', () => {
    const now = at(2026, 12, 9, 21);
    expect(listening([], now, 7).bars).toHaveLength(7);
    expect(listening([], now, 30).bars).toHaveLength(30);
    const v = listening([play('h|1', at(2026, 12, 9, 8)), play('h|1', at(2026, 12, 3, 8)), play('h|2', at(2026, 12, 2, 8))], now, 90);
    expect(v.bars).toHaveLength(13);
    expect(v.bars[12]!.last).toBe('2026-12-09');
    expect(v.bars[12]!.first).toBe('2026-12-03');
    expect(v.bars[12]!.n).toBe(2);
    expect(v.bars[11]!.n).toBe(1);
    expect(v.bars[0]!.first).toBe(core.localDays(now, 90)[0]!.key); // 90 = 12 × 7 + 6
    expect(v.bars.reduce((a, b) => a + b.n, 0)).toBe(v.songs);
  });
});

describe('Listening blocks (§5.3)', () => {
  const now = at(2026, 12, 9, 21);

  it('Moods are shares of time heard, add up to 100, and match History for the same 7 days', () => {
    const plays = [play('h|1', at(2026, 12, 9, 8), 100), play('h|2', at(2026, 12, 8, 8), 100), play('h|3', at(2026, 12, 7, 8), 100), play('t|1', at(2026, 12, 6, 8), 40)];
    const v = listening(plays, now, 7);
    expect(v.moods.reduce((a, m) => a + m.pct, 0)).toBe(100);
    expect(v.moods[0]!.key).toBe('romantic'); // 140 s of 340
    const h = core.historyView(plays, now, songOf, { day: null, mood: 'all', fav: false, repeats: false, isFav: () => false });
    const hist: Record<string, number> = {};
    for (const d of h.days) for (const [m, s] of Object.entries(d.moods)) hist[m] = (hist[m] ?? 0) + s;
    expect(Object.fromEntries(v.moods.map((m) => [m.key, m.value]))).toEqual(hist);
    expect(core.sharePct({ a: 1, b: 1, c: 1 }).map((x) => x.pct).reduce((a, b) => a + b, 0)).toBe(100);
    expect(core.sharePct({})).toEqual([]);
  });

  it('Top songs: most played first, ties to the most recently played; songs across languages stay apart', () => {
    const plays = [play('h|2', at(2026, 12, 9, 10)), play('h|1', at(2026, 12, 9, 9)), play('h|1', at(2026, 12, 8, 9)), play('h|3', at(2026, 12, 8, 7)), play('h|3', at(2026, 12, 7, 7)), play('t|1', at(2026, 12, 6, 7))];
    const v = listening(plays, now, 7);
    expect(v.topSongs.map((s) => [s.song.song, s.times])).toEqual([['Kesariya', 2], ['Channa Mereya', 2], ['Badtameez Dil', 1], ['Samajavaragamana', 1]]);
  });

  it('Top artists: singers and the music director, each artist once per song heard', () => {
    const v = listening([play('h|1', at(2026, 12, 9, 9)), play('h|2', at(2026, 12, 9, 8)), play('h|3', at(2026, 12, 9, 7))], now, 7);
    expect(v.topArtists.map((a) => [a.name, a.times])).toEqual([['Pritam', 3], ['Arijit Singh', 2]]);
  });

  it('Mostly on: the device with the most songs; songs from before profiles never win', () => {
    const plays = [play('h|1', at(2026, 12, 9, 9), 60, null), play('h|1', at(2026, 12, 9, 8), 60, null), play('h|1', at(2026, 12, 9, 7), 60, null), play('h|2', at(2026, 12, 8, 7), 60, 'dev-tv')];
    expect(listening(plays, now, 7).mostlyOn).toBe('dev-tv');
    expect(listening(plays.filter((p) => !p.deviceId), now, 7).mostlyOn).toBeNull();
  });

  it('no songs in the range: zeros and empty blocks; the Favorites count does not depend on the range', () => {
    const v = listening([play('h|1', at(2026, 10, 1, 9))], now, 7);
    expect(v).toMatchObject({ songs: 0, heardS: 0, moods: [], topSongs: [], topArtists: [], mostlyOn: null });
    const favs = core.adminFavorites([{ language: 'hindi', songKey: 'h|1', videoId: 'vh1', addedAt: '2026-01-01T00:00:00Z' }], songOf);
    expect(favs).toHaveLength(1);
  });

  it('Favorites tile = Favorites tab: a favorite whose song left the catalog is in neither; newest heart first', () => {
    const favs = core.adminFavorites([
      { language: 'hindi', songKey: 'h|1', videoId: 'vh1', addedAt: '2026-12-01T00:00:00Z' },
      { language: 'hindi', songKey: 'gone', videoId: 'gone', addedAt: '2026-12-05T00:00:00Z' },
      { language: 'telugu', songKey: 't|1', videoId: 'vt1', addedAt: '2026-12-08T00:00:00Z' },
    ], songOf);
    expect(favs.map((f) => f.song.song)).toEqual(['Samajavaragamana', 'Kesariya']);
  });
});

describe('One count everywhere (§8, review §13.1)', () => {
  it('a week with matched and missing songs gives the same count on the People row, the History tab and the 7-day tile', () => {
    const now = at(2026, 12, 9, 21);
    const plays = [play('h|1', at(2026, 12, 9, 8)), play('gone', at(2026, 12, 8, 8)), play('t|1', at(2026, 12, 5, 8)), play('h|2', at(2026, 12, 3, 0, 0)), play('gone', at(2026, 12, 4, 8)), play('h|3', at(2026, 12, 2, 23, 59))];
    const row = core.peopleWeek({ recent: plays, last: [] }, now, songOf).total;
    const week = core.adminWeek(core.adminMatch(plays, songOf), now, 0, null).total;
    const tile = listening(plays, now, 7).songs;
    expect([row, week, tile]).toEqual([3, 3, 3]);
  });
});

describe('History tab (§5.4)', () => {
  const now = at(2026, 12, 9, 21);
  const m = (plays: Play[]) => core.adminMatch(plays, songOf);

  it('the newest week ends today and cannot step later; stepping back stops at 90 days, the oldest week partial', () => {
    const w0 = core.adminWeek(m([]), now, 0, null);
    expect(w0.days.map((d) => d.key)).toEqual(core.localDays(now, 7).map((d) => d.key));
    expect([w0.newer, w0.older]).toEqual([false, true]);
    const last = core.adminWeek(m([]), now, 99, null);
    expect(last.week).toBe(12);
    expect(last.older).toBe(false);
    expect(last.days).toHaveLength(6);
    expect(last.days[0]!.key).toBe(core.localDays(now, 90)[0]!.key);
  });

  it('a day narrows the list to that day, null shows the week; groups newest first; Hindi and Telugu in one list', () => {
    const plays = [play('h|1', at(2026, 12, 9, 9)), play('t|1', at(2026, 12, 9, 8)), play('h|2', at(2026, 12, 7, 8))];
    const week = core.adminWeek(m(plays), now, 0, null);
    expect(week.groups.map((g) => [g.day, g.rows.length])).toEqual([['2026-12-09', 2], ['2026-12-07', 1]]);
    expect(week.groups[0]!.rows.map((r) => r.song.lang)).toEqual(['hindi', 'telugu']);
    const day = core.adminWeek(m(plays), now, 0, '2026-12-07');
    expect(day.sel).toBe('2026-12-07');
    expect(day.groups.map((g) => g.day)).toEqual(['2026-12-07']);
    expect(day.total).toBe(3); // the label counts the whole week
    expect(day.days.map((d) => d.n)).toEqual([0, 0, 0, 0, 1, 0, 2]);
    expect(core.adminWeek(m(plays), now, 0, '2026-11-01').sel).toBeNull(); // a day of another week shows the week
  });

  it('a week back holds the seven days before this week', () => {
    const w = core.adminWeek(m([play('h|1', at(2026, 12, 2, 9)), play('h|1', at(2026, 12, 3, 9))]), now, 1, null);
    expect(w.days[6]!.key).toBe('2026-12-02');
    expect(w.total).toBe(1);
  });

  it('time heard reads as a clock', () => {
    expect(core.heardClock(262)).toBe('4:22');
    expect(core.heardClock(59)).toBe('0:59');
  });
});

describe('the person page in the page script', () => {
  const between = (a: string, b: string) => { const i = PAGE.indexOf(a), j = PAGE.indexOf(b, i); expect(i).toBeGreaterThan(-1); expect(j).toBeGreaterThan(i); return PAGE.slice(i, j); };

  it('says songs, never plays, in its labels (code only; data field names left out)', () => {
    const code = between("// ---- A person's page", '// ---- The dialog: invite')
      .replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\b(d|r|e)\.(data\.)?plays\b|\.play\.|r\.play\b|adminMatch|data-pplay|playedAt/g, '');
    expect(code).not.toMatch(/\bplays?\b/i);
    for (const w of ["'Songs'", "'Listening'", "'Favorites'", "'Mostly on'", 'Songs by ', '>Moods<', 'Top songs', 'Top artists', '<span>Times</span>']) expect(code).toContain(w);
  });

  it('the tab is in the URL after the person id; the router reads it back; Listening is the default', () => {
    expect(PAGE).toContain("const PTABS = ['listening', 'history', 'favorites', 'devices'];");
    expect(PAGE).toContain("parts.push('people', S.person, ...(PTABS.includes(S.ptab) && S.ptab !== 'listening' ? [S.ptab] : []))");
    expect(PAGE).toContain("st.ptab = PTABS.includes(b) ? b : 'listening';");
  });

  it('albums keep their music directors\' ids beside the names (§5.3.1)', () => {
    expect(PAGE).toMatch(/a\.musicIds = \(main\.length \? main : ranked\.slice\(0, 2\)\)\.map\(\(\[id\]\) => id\)/);
    expect(PAGE).toContain('L.albums.get(albumKey(s))?.musicIds');
  });

  it('the old "‹ People" row is the round back in the box title (hoistBack), and Devices keeps today\'s page', () => {
    const fn = between('function renderPerson(p) {', '\n}\n');
    expect(fn).toContain('data-place="people" aria-label="Back to People"');
    expect(between('function personDevices(p) {', '\n}\n')).toContain('data-premove');
  });

  it('the page script still compiles', () => {
    const scripts = [...PAGE.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map((x) => x[1]!);
    for (const js of scripts) expect(() => new Function(js)).not.toThrow();
  });
});
