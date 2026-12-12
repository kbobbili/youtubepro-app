import { describe, expect, it } from 'vitest';
import { esc, thumbUrl } from '../src/web/ui/html.js';
import * as icons from '../src/web/ui/icons.js';

// The shared components' focus markup (p4c-shared-components.md §4, §7.2): what the D-pad reads, which the before/after
// capture can't see (attributes, not styles). Looks are proven by the capture, never here.

/** The buttons a Tab or the D-pad can reach (not tabindex -1). */
const focusable = (h: string) => [...h.matchAll(/<button\b[^>]*>/g)].filter((m) => !/tabindex="-1"/.test(m[0]));
const HOSTILE = '<img src=x onerror="alert(1)"> & \'q\'';

describe('ui/html.js', () => {
  it('escapes text for element content and attribute values', () => {
    expect(esc(HOSTILE)).toBe('&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;q&#39;');
    expect(esc(null)).toBe('');
  });
  it('builds a thumbnail address from a video id, encoded', () => {
    expect(thumbUrl('a b')).toBe('https://i.ytimg.com/vi/a%20b/mqdefault.jpg');
  });
});

describe('ui/icons.js', () => {
  it('every icon is hidden from screen readers (its button carries the label)', () => {
    const all = Object.entries(icons).filter(([k]) => k.startsWith('ICON_')).map(([k, v]) => [k, typeof v === 'function' ? v(16, '#fff') : v]);
    expect(all.length).toBeGreaterThan(5);
    for (const [k, svg] of all) expect(svg, k).toMatch(/^<svg [^>]*aria-hidden="true"/);
  });
});

describe('ui/chip.js (§4: a chip\'s state, a band of chips)', () => {
  it('writes aria-pressed, disables an empty chip unless pressed, and escapes its value and label', async () => {
    const { chip } = await import('../src/web/ui/chip.js');
    expect(chip({ attrs: ['data-x', HOSTILE], on: true, label: HOSTILE, count: 0 })).toBe(`<button class="chip" data-x="${esc(HOSTILE)}" aria-pressed="true">${esc(HOSTILE)}<span class="cn">0</span></button>`);
    expect(chip({ attrs: 'data-y', on: false, label: 'A', count: 0 })).toMatch(/aria-pressed="false" disabled>/);
    expect(chip({ attrs: 'data-y', on: false, label: 'A', count: 0, disabled: false })).not.toMatch(/disabled/);
    expect(chip({ attrs: 'data-y', on: false, label: 'A' })).not.toMatch(/disabled/); // no count: never disabled
  });
  it('a chip row is one D-pad band, labelled for screen readers', async () => {
    const { chipRow, chipRows, chipBand } = await import('../src/web/ui/chip.js');
    expect(chipRow('Mood', 'X')).toBe('<div class="narrow" role="group" aria-label="Narrow"><div class="nrow" role="group" aria-label="Mood" data-band>X</div></div>');
    expect(chipRows([['A', '1'], ['B', '2']], 'Years').match(/data-band/g)).toHaveLength(2);
    expect(chipBand('L', '', 'plrow')).toMatch(/^<div class="plrow nrow" role="group" aria-label="L" data-band>/);
  });
  it('a stepper names its ends for focus and disables an end with no step', async () => {
    const { stepper } = await import('../src/web/ui/chip.js');
    const h = stepper({ label: 'From', fk: 'era-from', value: 2010, prev: null, next: 'data-step="1"', small: true });
    expect(h).toMatch(/data-fk="era-from-prev" disabled/);
    expect(h).toMatch(/data-fk="era-from-next" data-step="1"/);
  });
});

describe('ui/box.js (§4: a box\'s key and first stop)', () => {
  it('a box carries its key and label, escaped; neutral without a colour', async () => {
    const { box } = await import('../src/web/ui/box.js');
    expect(box({ color: null, head: 'H', body: 'B', sec: 's"1', label: HOSTILE })).toBe(`<section class="selcard neutral" data-sec="s&quot;1" aria-label="${esc(HOSTILE)}"><div class="schead">H</div><div class="scbody">B</div></section>`);
    expect(box({ color: '#123456', head: '', body: '', cls: 'csec', peek: 'P' })).toBe('<section class="selcard csec" style="--c:#123456"><div class="schead">P</div><div class="scbody"></div></section>');
  });
  it('the action row is one band whose primary button is the box\'s first stop', async () => {
    const { actionRow } = await import('../src/web/ui/box.js');
    const h = actionRow({ primary: { label: 'Play 3', attrs: 'data-act="play-all"' }, secondary: { label: 'Shuffle', attrs: 'data-act="shuffle"', cls: 'shuf' }, meta: 'm' });
    expect(h).toMatch(/^<div class="actrow prow" data-band>/);
    expect(h.match(/data-entry/g)).toHaveLength(1);
    expect(h).toMatch(/<button class="btn" data-act="play-all" data-entry>Play 3<\/button>/);
    expect(h).toMatch(/<button class="btn ghost shuf" data-act="shuffle" aria-label="Shuffle">/);
    expect(actionRow({})).toBe('');
    expect(actionRow({ meta: 'Dec 1 – Dec 7' })).toBe('<div class="actrow prow" data-band><span class="pmeta">Dec 1 – Dec 7</span></div>');
  });
  it('the title band escapes its text; meta stays HTML', async () => {
    const { titleBand } = await import('../src/web/ui/box.js');
    expect(titleBand({ t: HOSTILE, meta: '<b>m</b>' })).toBe(`<div class="tband"><h1><span>${esc(HOSTILE)}</span></h1><span class="tmeta"><b>m</b></span></div>`);
    expect(titleBand({ t: 'Mixer', accent: { t: 'Romantic', c: '#F0719B' }, tag: 'h2' })).toContain('<span>Mixer · <span class="tmood" style="color:#F0719B">Romantic</span></span></h2>');
  });
});

describe('ui/row.js (§4: one stop per row, its key in its place)', () => {
  it('a row has exactly one focusable button, the .play; row keys on the row, data-fk on the .play', async () => {
    const { row } = await import('../src/web/ui/row.js');
    const h = row({ grid: 'g-albums', key: { album: '2015|A"b' }, title: 'A', titleAttrs: 'data-album="x"', more: 'data-more="0"' });
    expect(focusable(h).map((m) => m[0])).toEqual(['<button class="play" data-album="x">']);
    expect(h).toMatch(/^<div class="row g-albums" data-album="2015\|A&quot;b">/);
    const f = row({ grid: 'g-artists', key: { artist: 'a1', role: 'sung', fk: 'sa:hindi:a1' }, title: 'N' });
    expect(f).toMatch(/^<div class="row g-artists" data-artist="a1" data-role="sung">/);
    expect(f).toContain('<button class="play" data-fk="sa:hindi:a1">');
    expect(f.match(/data-fk/g)).toHaveLength(1);
  });
  it('the title is escaped; titleHtml only when passed', async () => {
    const { row } = await import('../src/web/ui/row.js');
    expect(row({ grid: 'g', key: { qi: 1 }, title: HOSTILE })).toContain(`>${esc(HOSTILE)}</button>`);
    expect(row({ grid: 'g', key: { qi: 1 }, title: HOSTILE, titleHtml: 'a<mark>b</mark>' })).toContain('>a<mark>b</mark></button>');
  });
  it('a list writes its header cells and its chunk host', async () => {
    const { rowList, groupHead } = await import('../src/web/ui/row.js');
    expect(rowList('g-x', [{ label: '#' }, {}, { label: 'V<', right: true }], '', { host: 'rows' }))
      .toBe('<div class="rows"><div class="rhead g-x"><span>#</span><span></span><span style="text-align:right">V&lt;</span></div><div id="rows"></div></div>');
    expect(groupHead('2024', { cls: 'line', first: true })).toBe('<div class="ghead line first">2024</div>');
  });
});

describe('songrow.js: the assembled Muzic song row', () => {
  it('heart, mood button and ⋯ are out of the tab order: the row is one stop', async () => {
    const mem = () => { const m = new Map(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) }; };
    Object.assign(globalThis, { localStorage: mem(), sessionStorage: mem() });
    const { songRow } = await import('../src/web/songrow.js');
    const { setME } = await import('../src/web/state.js');
    setME({ id: 'o', role: 'owner' }); // the owner's mood cell is a button
    const s = { videoId: 'v1', song: HOSTILE, film: 'F', year: 2024, mood: 'party', views: 1200, singers: ['S'], composers: ['C'], songKey: 'k1', lang: 'hindi' };
    const h = songRow(s, 3, { mood: true, fk: 'hplay:9' });
    expect(h).toMatch(/data-moodbtn/);
    expect(h).toMatch(/class="fav"/);
    expect(focusable(h).map((m) => m[0])).toEqual(['<button class="play" data-i="3" data-fk="hplay:9">']);
    expect(h).toMatch(/^<div class="row g-listen" data-v="v1" data-i="3" style="--c:#F5A524">/);
    expect(h).toContain(`>${esc(HOSTILE)}</button>`);
  });
});

describe('ui/tile.js (§4: a tile is one stop, a row of tiles one band)', () => {
  it('each tile is one focusable button with an escaped label; the row is a band', async () => {
    const { tile, circle, card, tileRow, circleRow, cardPages, section } = await import('../src/web/ui/tile.js');
    const t = tile({ size: 'big', attrs: 'data-home="x"', color: '#fff', label: HOSTILE, pic: 'u', title: HOSTILE, lines: [HOSTILE] });
    expect(focusable(t)).toHaveLength(1);
    expect(t).not.toContain('<img src=x');
    for (const h of [tile({ size: 'big', framed: true, attrs: 'data-album="a"', label: 'A', pic: 'u', title: 'A', lines: ['1', { t: 'm', cls: 'mu' }] }),
      tile({ size: 'era', attrs: 'data-hera="e"', label: 'E', title: 'E', tag: 'T', stack: ['u', 'v'] }),
      circle({ attrs: 'data-artist="a"', color: '#fff', label: 'A', initials: 'A', name: 'A', line: '1' }),
      card({ attrs: 'data-recent="r"', color: '#fff', label: 'R', pics: ['u'], title: 'R', line: 'x' })]) expect(focusable(h)).toHaveLength(1);
    expect(tileRow('c5', [t])).toMatch(/^<div class="hrow c5" role="group" data-band>/);
    expect(circleRow(['x'])).toMatch(/data-band>/);
    expect(cardPages(['a', 'b', 'c', 'd', 'e'], 4).match(/class="rgrid"/g)).toHaveLength(2);
    // The scroll arrows are mouse targets only: no focus stop in a section's header.
    expect(focusable(section('S', '', 'body'))).toHaveLength(0);
    expect(tileRow('c5', [])).toBe('');
  });
});

describe('ui/menu.js (§3.5: menu entries)', () => {
  it('writes menu items, radio choices with aria-checked, disabled entries, and escapes text', async () => {
    const { menuItem, menuHead } = await import('../src/web/ui/menu.js');
    expect(menuItem({ attrs: 'data-x="1"', small: 'Album', label: HOSTILE })).toBe(`<button role="menuitem" data-x="1"><small>Album</small>${esc(HOSTILE)}</button>`);
    const r = menuItem({ attrs: 'data-setmood="a"', label: 'A', checked: true, dot: '#fff', disabled: true });
    expect(r).toMatch(/^<button class="mi" role="menuitemradio" aria-checked="true" data-setmood="a" disabled>/);
    expect(r).toContain('class="ck"');
    expect(menuItem({ attrs: 'data-setmood="b"', label: 'B', checked: false, dot: '#fff' })).not.toMatch(/class="ck"|disabled/);
    expect(menuHead(HOSTILE, ['x'])).not.toContain('<img src=x');
  });
});

describe('util.js compact() (p5-lighter-drawing.md slice 1: one shared formatter, same output)', () => {
  it('writes view counts as before', async () => {
    const { compact } = await import('../src/web/util.js');
    expect([999, 1234, 1_500_000, 2_100_000_000].map(compact)).toEqual(['999', '1.2K', '1.5M', '2.1B']);
  });
});
