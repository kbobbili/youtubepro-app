import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The Charts page's weekly charts and milestones (charts-weekly.md §3), run on their own: the block between the
// charts-core markers in dashboard.html.

const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'music', 'dashboard.html');
type Item = { id: string; gains: (number | null)[] };
type Row = { id: string; place: number; gain: number; last: number | null; weeks: number; best: number };
type Song = { videoId: string; views: number };
const core = (() => {
  const html = fs.readFileSync(PAGE, 'utf8');
  const block = /\/\* charts-core:begin[^\n]*\n([\s\S]*?)\/\* charts-core:end \*\//.exec(html)?.[1];
  if (!block) throw new Error('charts-core block not found in dashboard.html');
  return new Function(`${block}\nreturn { weeklyChart, moveOf, albumGains, nextMilestone, markLabel, etaText, nextToCross };`)() as {
    weeklyChart: (items: Item[], size: number) => { rows: Row[]; moves: boolean };
    moveOf: (r: Row, moves: boolean) => [string, string] | null;
    albumGains: (songs: { videoId: string }[], gains: Record<string, (number | null)[]>) => (number | null)[];
    nextMilestone: (v: number) => number | null;
    markLabel: (m: number) => string;
    etaText: (remaining: number, gain: number | undefined) => string;
    nextToCross: (songs: Song[], gains: Record<string, (number | null)[]>, n: number) => { s: Song; mark: number; share: number; eta: string }[];
  };
})();

describe('weekly chart: places, movement, weeks on the chart, best place', () => {
  it('ranks this week by gain; ties by id; only items with a gain this week; capped at size', () => {
    const c = core.weeklyChart([{ id: 'b', gains: [5] }, { id: 'a', gains: [5] }, { id: 'c', gains: [9] }, { id: 'd', gains: [null] }], 2);
    expect(c.rows.map((r) => [r.id, r.place, r.gain])).toEqual([['c', 1, 9], ['a', 2, 5]]);
    expect(c.moves).toBe(false); // one week: nothing to move against
    expect(core.moveOf(c.rows[0]!, c.moves)).toBeNull();
  });

  it('compares with last week: up, down, same, NEW on a first week, BACK after a week off', () => {
    const items: Item[] = [
      { id: 'up', gains: [10, 1, null] }, // 3rd last week (of 3 shown: up, same, down above it)
      { id: 'same', gains: [8, 8, null] },
      { id: 'down', gains: [6, 9, null] },
      { id: 'new', gains: [5, null, null] },
      { id: 'back', gains: [4, null, 7] },
    ];
    const c = core.weeklyChart(items, 5);
    expect(c.moves).toBe(true);
    const by = Object.fromEntries(c.rows.map((r) => [r.id, r]));
    expect(by.up).toMatchObject({ place: 1, last: 3, weeks: 2, best: 1 });
    expect(core.moveOf(by.up!, true)).toEqual(['up', '▲2']);
    expect(core.moveOf(by.same!, true)).toEqual(['same', '=']);
    expect(core.moveOf(by.down!, true)).toEqual(['down', '▼2']);
    expect(core.moveOf(by.new!, true)).toEqual(['new', 'NEW']);
    expect(by.back).toMatchObject({ last: null, weeks: 2, best: 1 }); // 1st two weeks ago (alone that week)
    expect(core.moveOf(by.back!, true)).toEqual(['back', 'BACK']);
  });

  it('weeks on the chart count only weeks inside the top `size`', () => {
    const items: Item[] = [{ id: 'a', gains: [3, 1, 1] }, { id: 'b', gains: [2, 5, 5] }, { id: 'c', gains: [1, 4, 4] }];
    const c = core.weeklyChart(items, 2);
    expect(c.rows.find((r) => r.id === 'a')).toMatchObject({ place: 1, last: null, weeks: 1 }); // 3rd before: off a top 2
    expect(c.rows.find((r) => r.id === 'b')).toMatchObject({ place: 2, last: 1, weeks: 3, best: 1 });
  });

  it('an album sums its songs week by week; a week where none had a gain is null', () => {
    expect(core.albumGains([{ videoId: 'x' }, { videoId: 'y' }, { videoId: 'z' }], { x: [1, null, null], y: [2, 3, null] })).toEqual([3, 3, null]);
    expect(core.albumGains([{ videoId: 'z' }], {})).toEqual([]);
  });
});

describe('milestones', () => {
  it('marks: 100M, 500M, then every billion', () => {
    expect([99e6, 100e6, 499e6, 994.8e6, 1e9, 1.2e9].map(core.nextMilestone)).toEqual([1e8, 5e8, 5e8, 1e9, 2e9, 2e9]);
    expect([1e8, 5e8, 1e9, 2e9].map(core.markLabel)).toEqual(['100M', '500M', '1B', '2B']);
  });

  it('time to the next mark at this week\'s gain; nothing without a gain', () => {
    expect(core.etaText(5e6, 6e6)).toBe('Within a week');
    expect(core.etaText(7e6, 5e6)).toBe('About a week');
    expect(core.etaText(30e6, 5e6)).toBe('About 6 weeks');
    expect(core.etaText(500e6, 1e6)).toBe('Months away');
    expect(core.etaText(5e6, undefined)).toBe('');
  });

  it('next to cross: nearest share of the way first, up to n', () => {
    const songs: Song[] = [{ videoId: 'a', views: 994.8e6 }, { videoId: 'b', views: 99.9e6 }, { videoId: 'c', views: 450e6 }, { videoId: 'd', views: 10e6 }];
    const xs = core.nextToCross(songs, { a: [3e6] }, 3);
    expect(xs.map((x) => [x.s.videoId, x.mark])).toEqual([['b', 1e8], ['a', 1e9], ['c', 5e8]]);
    expect(xs[1]!.eta).toBe('About 2 weeks');
  });
});
