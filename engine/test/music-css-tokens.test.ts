import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB_DIR } from './page-files.ts';

// The token check (p4b-tokens-sizes.md §6): stops net growth of fixed sizes and literal colours in the page's CSS.
// tokens.css (the values) and sizes.css (the size blocks) are exempt. A file whose count rises fails; a file that loses
// some lowers its number here in the same commit; a file not listed (a new P4c component file) starts at zero, so new
// styles use tokens. It can't prove each new declaration uses tokens (one literal added, one removed), only that the
// count never rises while P4c brings it down.
//
// Counted, in declaration values only: px lengths (not 0, 1px hairlines or 999px pills) and colours (#hex, rgb(),
// rgba(), hsl(), hsla(), white, black). Not counted: percentages, em, fr, viewport units, env(safe-area-*), and the
// media-query widths (selectors and @media conditions are never read).
const STORED: Record<string, { px: number; colours: number }> = {
  'base.css': { px: 22, colours: 0 },
  'shell.css': { px: 155, colours: 7 },
  'pages.css': { px: 302, colours: 20 },
  'home-people.css': { px: 486, colours: 38 },
  'phone.css': { px: 267, colours: 28 },
  'player.css': { px: 374, colours: 52 },
};
const EXEMPT = new Set(['tokens.css', 'sizes.css']);

/** The declaration values of a stylesheet: the innermost { } bodies, without comments, selectors or @media conditions. */
function values(css: string): string[] {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...bare.matchAll(/\{([^{}]*)\}/g)].flatMap((m) => m[1]!.split(';')).map((d) => d.slice(d.indexOf(':') + 1)).filter((v) => v.trim());
}
export function literals(css: string): { px: number; colours: number } {
  let px = 0, colours = 0;
  for (const v of values(css)) {
    for (const [, n] of v.matchAll(/(?<![\w.#-])-?(\d*\.?\d+)px\b/g)) if (!['0', '1', '999'].includes(String(Number(n)))) px++;
    colours += (v.match(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(|\b(?:white|black)\b/g) ?? []).length;
  }
  return { px, colours };
}

function cssFiles(dir: string, base = ''): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? cssFiles(path.join(dir, e.name), `${base}${e.name}/`) : e.name.endsWith('.css') ? [`${base}${e.name}`] : []));
}

describe('CSS token check (p4b-tokens-sizes.md §6)', () => {
  const files = cssFiles(WEB_DIR).filter((f) => !EXEMPT.has(f));
  it.each(files)('%s gains no fixed size or literal colour', (f) => {
    const got = literals(fs.readFileSync(path.join(WEB_DIR, f), 'utf8'));
    const want = STORED[f] ?? { px: 0, colours: 0 };
    if (got.px < want.px || got.colours < want.colours) {
      throw new Error(`${f} lost literals (px ${want.px} → ${got.px}, colours ${want.colours} → ${got.colours}): lower its stored count in this test to match`);
    }
    expect(got, `${f}: new styles use tokens (tokens.css) and size blocks (sizes.css), not literals`).toEqual(want);
  });
  it('every stored file still exists', () => {
    expect(Object.keys(STORED).filter((f) => !files.includes(f))).toEqual([]);
  });
  it('counts what §6 says and skips what it exempts', () => {
    const css = `/* 12px #fff */ @media (max-width: 1000px) { .a { width: 12px; margin: 0 1px -4px 0; border-radius: 999px; padding: 0px; } }
      #fab .b:hover { color: #FFF; background: rgba(0,0,0,.5); box-shadow: 0 2px 4px black; width: calc(100% - 2.5px); height: 2em; inset: env(safe-area-inset-top); }`;
    expect(literals(css)).toEqual({ px: 5, colours: 3 });
  });
});
