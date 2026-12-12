import { describe, expect, it } from 'vitest';
import { esc, thumbUrl } from '../src/web/ui/html.js';
import * as icons from '../src/web/ui/icons.js';

// The shared components' focus markup (p4c-shared-components.md §4, §7.2): what the D-pad reads, which the before/after
// capture can't see (attributes, not styles). Looks are proven by the capture, never here.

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
