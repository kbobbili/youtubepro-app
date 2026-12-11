import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Search's Artists and Albums boxes, the per-list row loaders, Back to the results, the Mixer header and the open
// player's wheel (dashboard-fixes-2026-12-10.md). The page script is checked as source: its behaviour was verified in
// a browser on the dev server.

const PAGE = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'music', 'dashboard.html'), 'utf8');
const between = (a: string, b: string) => {
  const i = PAGE.indexOf(a), j = PAGE.indexOf(b, i);
  expect(i).toBeGreaterThan(-1);
  expect(j).toBeGreaterThan(i);
  return PAGE.slice(i, j);
};

describe('search results (F4/F5)', () => {
  const fn = between('function renderSearch() {', '\n}\n');

  it('draws an Artists box and an Albums box across all languages, never Top matches or Also matching', () => {
    expect(fn).toContain("['artists', 'Artists', 'artist', artists, artistRow], ['albums', 'Albums', 'album', albums, albumRow]");
    expect(fn).toContain('const langs = [L, ...S.data.languages.filter((o) => o.language !== L.language)]');
    expect(PAGE).not.toMatch(/Top matches|Also matching|artistcard|tmatch/);
  });

  it('shows 5 rows, then Show all N; an expanded box loads in chunks under its own key', () => {
    expect(PAGE).toContain('const SEARCH_MATCH_ROWS = 5;');
    expect(fn).toContain('data-sall="${kind}">Show all ${n}</button>');
    expect(fn).toContain('mountRows($(`m-${kind}`), list.map(rowOf), `search|${S.lang}|${S.q}|${kind}`)');
    expect(fn).toContain('`search|${S.lang}|${S.q}|songs`');
  });

  it('keys each row by type, language and id, so the same id in two languages stays apart', () => {
    expect(fn).toContain('data-fk="sa:${esc(a.lang)}:${esc(a.id)}"');
    expect(fn).toContain('data-fk="sb:${esc(a.lang)}:${esc(a.key)}"');
  });

  it('keeps Show all outside S.sc.search, so opening a result cannot reset it; a new query or language starts collapsed', () => {
    expect(PAGE).toContain("const searchOpenFor = (id) => (searchOpen.id === id ? searchOpen : (searchOpen = { id, artists: false, albums: false }));");
    expect(fn).toContain('const so = searchOpenFor(`${S.lang}|${S.q}`);');
  });

  it('a page opened from the results carries them, and Back draws them again as they were', () => {
    expect(PAGE).toContain('const homeFrom = () => (S.q ? searchFrom() :');
    const back = between('function backHome() {', '\n}\n');
    expect(back).toContain('if (f?.search)');
    expect(back).toContain('searchOpen = { ...o.open };');
    expect(back).toContain("memo.set('search', o.fk)");
  });

  it('first focus is the first Artists row, then Albums, then Play; Back in a box goes to its first row', () => {
    expect(PAGE).toContain('if (S.q) el = q(\'[data-sec="search:artists"] .row .play\') ?? q(\'[data-sec="search:albums"] .row .play\') ?? q(\'.actrow [data-entry]\');');
    expect(between('function goBack() {', '\n}\n')).toContain("box.querySelector('[data-boxentry]')");
  });
});

describe('row loaders', () => {
  it('one loader per list; the old single loader is gone', () => {
    expect(PAGE).not.toMatch(/lastMount|mountObs/);
    expect(PAGE).toContain('const mountMore = (el) =>');
  });

  it('Down, scroll return and Go to list each reach the right list', () => {
    expect(PAGE).toContain('mountMore(row)) n = nextRow(row, dir)');
    expect(between('function restoreY() {', '\n}\n')).toContain('mountMore()');
    expect(between('function scrollToPlaying(sec) {', '\n}\n')).toContain('owner.more()');
  });
});

describe('Mixer and player (F1, F3)', () => {
  it('the Mixer header has no top singer or music director', () => {
    expect(PAGE).not.toMatch(/yearFacts|yfacts/);
  });

  it('the wheel sets the volume on the open player too, but leaves its list to scroll', () => {
    expect(PAGE).toContain("if (isPhone() || !Q.items.length || (P.open && e.target.closest?.('#pList'))) return;");
  });
});
