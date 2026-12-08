import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

// The History page's numbers (listener-data.md §9, §9.1), run on their own: the block between the history-core markers
// in dashboard.html. "Last 7 days" is local calendar days, so these run in a time zone with daylight saving.

const TZ0 = process.env.TZ;
process.env.TZ = 'America/New_York'; // DST 2026: starts Sun 8 Mar, ends Sun 1 Nov
afterAll(() => { process.env.TZ = TZ0; });

const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'music', 'dashboard.html');
type Song = { songKey: string; videoId: string; mood: string; song: string };
type Play = { playId: string; songKey: string; videoId: string; playedAt: string; heardS: number; language?: string };
type Sel = { day: string | null; mood: string; fav: boolean; repeats: boolean; isFav: (s: Song) => boolean; lang?: string };
type Row = { play: Play; song: Song; day: string; times: number; qi: number };
type View = {
  days: { key: string; start: number; end: number; plays: number; heardS: number; moods: Record<string, number> }[];
  total: { plays: number; heardS: number };
  rows: Row[];
  groups: { day: string; rows: Row[]; heardS: number }[];
  queue: Song[];
  counts: { mood: Record<string, number>; fav: number; repeats: number; anyFav: boolean };
  langs: Record<string, number>;
  heardS: number;
};
const core = (() => {
  const html = fs.readFileSync(PAGE, 'utf8');
  const block = /\/\* history-core:begin[^\n]*\n([\s\S]*?)\/\* history-core:end \*\//.exec(html)?.[1];
  if (!block) throw new Error('history-core block not found in dashboard.html');
  return new Function(`${block}\nreturn { historyDays, historyView, listenedLabel, dayKeyOf };`)() as {
    historyDays: (now: number) => { key: string; start: number; end: number }[];
    historyView: (plays: Play[], now: number, songOf: (p: Play) => Song | null, sel: Sel) => View;
    listenedLabel: (s: number) => string;
    dayKeyOf: (t: number) => string;
  };
})();

/** Local wall-clock time in the test's time zone. */
const at = (y: number, mo: number, d: number, h = 12, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const SONGS: Record<string, Song> = {
  a: { songKey: '1|a', videoId: 'vidaaaaaaaa', mood: 'romantic', song: 'A' },
  b: { songKey: '2|b', videoId: 'vidbbbbbbbb', mood: 'party', song: 'B' },
  c: { songKey: '3|c', videoId: 'vidcccccccc', mood: 'soulful', song: 'C' },
};
let ids = 0;
const play = (song: string, t: number, heardS = 200): Play => ({ playId: `p${++ids}`, songKey: SONGS[song]!.songKey, videoId: SONGS[song]!.videoId, playedAt: new Date(t).toISOString(), heardS });
const songOf = (p: Play) => Object.values(SONGS).find((s) => s.songKey === p.songKey) ?? null;
const FAVS = new Set(['1|a']);
const sel = (o: Partial<Sel> = {}): Sel => ({ day: null, mood: 'all', fav: false, repeats: false, isFav: (s) => FAVS.has(s.songKey), ...o });
const view = (plays: Play[], now: number, o: Partial<Sel> = {}) => core.historyView(plays, now, songOf, sel(o));

describe('the 7-day window (§9.1: local calendar days)', () => {
  it('is today plus the six days before it, oldest first, each from local midnight', () => {
    const days = core.historyDays(at(2026, 12, 7, 10));
    expect(days.map((d) => d.key)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07']);
    expect(days[0]!.start).toBe(at(2026, 12, 1, 0));
    expect(days[6]!.end).toBe(at(2026, 12, 8, 0));
  });

  it('at 23:59 on the day after the autumn change, the oldest day is complete (more than 168 hours back)', () => {
    const now = at(2026, 11, 2, 23, 59);
    const early = play('a', at(2026, 10, 27, 0, 30)); // 169 h 29 m before now: a 7 × 24 h cutoff would drop it
    const v = view([early], now);
    expect(v.days[0]!.key).toBe('2026-10-27');
    expect(v.days[0]!.start).toBe(at(2026, 10, 27, 0));
    expect(now - Date.parse(early.playedAt)).toBeGreaterThan(168 * 3_600_000);
    expect(v.total.plays).toBe(1);
    expect(v.days[0]!.plays).toBe(1);
    expect(v.days.find((d) => d.key === '2026-11-01')!.end - v.days.find((d) => d.key === '2026-11-01')!.start).toBe(25 * 3_600_000);
  });

  it('after the spring change, a play late on the eighth day back stays out (less than 168 hours back)', () => {
    const now = at(2026, 3, 9, 23, 59);
    const late = play('a', at(2026, 3, 2, 23, 30)); // 167 h 29 m before now, but on 2 March: outside the window
    expect(now - Date.parse(late.playedAt)).toBeLessThan(168 * 3_600_000);
    const v = view([late, play('b', at(2026, 3, 3, 0, 1))], now);
    expect(v.days[0]!.key).toBe('2026-03-03');
    expect(v.total.plays).toBe(1);
    expect(v.rows.map((r) => r.song.song)).toEqual(['B']);
  });

  it('a play at 23:59 seven days ago is outside every count', () => {
    const now = at(2026, 12, 7, 10);
    const old = play('a', at(2026, 11, 30, 23, 59));
    const v = view([old, play('b', at(2026, 12, 1, 0, 0))], now, {});
    expect(v.total).toEqual({ plays: 1, heardS: 200 });
    expect(v.days.reduce((n, d) => n + d.plays, 0)).toBe(1);
    expect(v.rows.map((r) => r.play.playId)).toEqual([v.rows[0]!.play.playId]);
    expect(v.rows[0]!.song.song).toBe('B');
    expect(v.counts.mood).toEqual({ all: 1, party: 1 });
    expect(v.counts.fav).toBe(0);
    expect(v.counts.anyFav).toBe(false); // the only favorite was the old play
    expect(v.counts.repeats).toBe(0);
    expect(v.queue.map((s) => s.song)).toEqual(['B']);
  });

  it('keeps a play later today (a slightly fast clock) and drops one after today', () => {
    const now = at(2026, 12, 7, 10);
    const v = view([play('a', at(2026, 12, 7, 10, 3)), play('b', at(2026, 12, 8, 0, 1))], now);
    expect(v.rows.map((r) => r.song.song)).toEqual(['A']);
  });
});

describe('the strip, the box and the rows', () => {
  const now = at(2026, 12, 7, 21, 50);
  const plays = [
    play('a', at(2026, 12, 7, 21, 41), 240), play('b', at(2026, 12, 7, 21, 37), 180), play('a', at(2026, 12, 7, 8, 5), 60),
    play('c', at(2026, 12, 6, 23, 12), 300), play('a', at(2026, 12, 6, 23, 8), 200), play('b', at(2026, 12, 4, 19, 40), 100),
  ];

  it('totals each day by time heard, stacked by mood, and the whole week', () => {
    const v = view(plays, now);
    expect(v.total).toEqual({ plays: 6, heardS: 1080 });
    const today = v.days[6]!, sun = v.days[5]!, thu = v.days[2]!;
    expect(today).toMatchObject({ key: '2026-12-07', plays: 3, heardS: 480, moods: { romantic: 300, party: 180 } });
    expect(sun).toMatchObject({ plays: 2, heardS: 500, moods: { soulful: 300, romantic: 200 } });
    expect(thu.plays).toBe(0);
  });

  it('lists plays newest first under day headers, with each day header totalling its rows', () => {
    const v = view(plays, now);
    expect(v.rows.map((r) => r.play.playedAt)).toEqual([...plays].map((p) => p.playedAt).sort().reverse());
    expect(v.groups.map((g) => [g.day, g.rows.length, g.heardS])).toEqual([['2026-12-07', 3, 480], ['2026-12-06', 2, 500], ['2026-12-04', 1, 100]]);
  });

  it('marks ×N on a repeated song’s newest row only, and queues each song once, newest play first', () => {
    const v = view(plays, now);
    expect(v.rows.map((r) => r.times)).toEqual([3, 2, 0, 0, 0, 0]);
    expect(v.queue.map((s) => s.song)).toEqual(['A', 'B', 'C']);
    expect(v.rows.map((r) => r.qi)).toEqual([0, 1, 0, 2, 0, 1]); // every row plays the queue from its own song
  });

  it('a chosen day narrows rows, meta and repeats to that day', () => {
    const v = view(plays, now, { day: '2026-12-07' });
    expect(v.rows.length).toBe(3);
    expect(v.heardS).toBe(480);
    expect(v.queue.map((s) => s.song)).toEqual(['A', 'B']);
    expect(v.rows[0]!.times).toBe(2); // A twice today
    expect(v.counts.repeats).toBe(2);
    expect(v.total.plays).toBe(6); // the strip and All 7 days keep the week
  });

  it('Played 2+ times keeps every play of a repeated song', () => {
    const v = view(plays, now, { repeats: true });
    expect(v.rows.map((r) => r.song.song)).toEqual(['A', 'B', 'A', 'A', 'B']);
    expect(v.counts.mood).toEqual({ all: 5, romantic: 3, party: 2 });
  });

  it('mood and ♥ narrow the rows; each chip counts what it would show with the others as they are', () => {
    const v = view(plays, now, { mood: 'romantic' });
    expect(v.rows.every((r) => r.song.mood === 'romantic')).toBe(true);
    expect(v.counts.mood).toEqual({ all: 6, romantic: 3, party: 2, soulful: 1 });
    expect(v.counts.fav).toBe(3);
    expect(v.counts.repeats).toBe(3);
    const f = view(plays, now, { fav: true });
    expect(f.rows.map((r) => r.song.song)).toEqual(['A', 'A', 'A']);
    expect(f.counts.mood).toEqual({ all: 3, romantic: 3 });
    expect(f.counts.anyFav).toBe(true);
    expect(view(plays, now, { mood: 'party' }).counts.fav).toBe(0);
  });

  it('hides a play whose song has left the catalog, from every count', () => {
    const gone = { ...play('a', at(2026, 12, 7, 9)), songKey: '9|gone', videoId: 'vidgonegone' };
    const v = view([...plays, gone], now);
    expect(v.total.plays).toBe(6);
    expect(v.rows.some((r) => r.play.playId === gone.playId)).toBe(false);
  });

  it('an empty week has seven empty days and no rows', () => {
    const v = view([], now);
    expect(v.days.length).toBe(7);
    expect(v.days.every((d) => d.plays === 0 && d.heardS === 0)).toBe(true);
    expect(v.total).toEqual({ plays: 0, heardS: 0 });
    expect(v.rows).toEqual([]);
    expect(v.queue).toEqual([]);
  });
});

describe('the language chips (History spans languages, decision 2026-12-07)', () => {
  const now = at(2026, 12, 7, 21, 50);
  const tag = (p: Play, language: string): Play => ({ ...p, language });
  const plays = [
    tag(play('a', at(2026, 12, 7, 21, 41), 240), 'hindi'), tag(play('b', at(2026, 12, 7, 21, 37), 180), 'telugu'),
    tag(play('a', at(2026, 12, 6, 8, 5), 60), 'hindi'), tag(play('c', at(2026, 12, 5, 23, 12), 300), 'english'),
    tag(play('b', at(2026, 11, 29, 9), 100), 'telugu'), // outside the window
  ];

  it('All (or no language given) mixes every language, newest first', () => {
    const v = view(plays, now, { lang: 'all' });
    expect(v.rows.map((r) => r.play.language)).toEqual(['hindi', 'telugu', 'hindi', 'english']);
    expect(view(plays, now).total).toEqual(v.total);
    expect(v.total).toEqual({ plays: 4, heardS: 780 });
  });

  it('one language narrows everything: strip, totals, rows, chips and the queue', () => {
    const v = view(plays, now, { lang: 'hindi' });
    expect(v.total).toEqual({ plays: 2, heardS: 300 });
    expect(v.days[6]).toMatchObject({ plays: 1, heardS: 240 });
    expect(v.rows.every((r) => r.play.language === 'hindi')).toBe(true);
    expect(v.counts.mood).toEqual({ all: 2, romantic: 2 });
    expect(v.queue.map((s) => s.song)).toEqual(['A']);
    expect(v.rows[0]!.times).toBe(2);
  });

  it('counts the window’s plays per language, whatever language, day or mood is chosen', () => {
    const want = { hindi: 2, telugu: 1, english: 1 };
    expect(view(plays, now).langs).toEqual(want);
    expect(view(plays, now, { lang: 'telugu', day: '2026-12-06', mood: 'party' }).langs).toEqual(want);
  });
});

describe('time listened', () => {
  it('reads as hours and minutes', () => {
    expect(core.listenedLabel(0)).toBe('0 m');
    expect(core.listenedLabel(38 * 60 + 59)).toBe('38 m');
    expect(core.listenedLabel(78 * 60)).toBe('1 h 18 m');
    expect(core.listenedLabel(9 * 3600 + 20 * 60)).toBe('9 h 20 m');
  });
});
