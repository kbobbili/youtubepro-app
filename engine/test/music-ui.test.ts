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
