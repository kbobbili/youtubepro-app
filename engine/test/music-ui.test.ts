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
