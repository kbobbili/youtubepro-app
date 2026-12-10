import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The People page (sharing-phase-2-login.md §7.3) is the owner's: its entries start hidden and only the owner sees
// them; a listener sent to #/people lands on Home. The server refuses /api/admin/* anyway (music-auth.test.ts).

const PAGE = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'music', 'dashboard.html'), 'utf8');

describe('People page entries (§7.3)', () => {
  it('the rail and More entries start hidden and follow the owner role', () => {
    expect(PAGE).toMatch(/<button data-place="people" aria-label="People" hidden>/);
    expect(PAGE).toMatch(/<button class="mitem" data-place="people" hidden>/);
    expect(PAGE).toContain("b.hidden = !isOwner();");
  });
  it('Health sits beside People in the rail and More, hidden until the owner role shows them; Charts has no foot links', () => {
    expect(PAGE).toMatch(/<button data-place="health" aria-label="Health" hidden>/);
    expect(PAGE).toMatch(/<button class="mitem" data-place="health" hidden>/);
    expect(PAGE).toContain(`document.querySelectorAll(':is([data-place="people"], [data-place="health"]):is(#rail button, #moreSheet button)').forEach((b) => { b.hidden = !isOwner(); });`);
    expect(PAGE).not.toContain('class="chealth"');
    expect(PAGE).toMatch(/<hr class="rdiv" id="rdiv" hidden>\s*<button data-place="health"/);
    expect(PAGE).toContain("$('rdiv').hidden = !isOwner();");
  });
  it('a listener on #/people or #/health goes Home', () => {
    expect(PAGE).toContain("if ((S.place === 'health' || S.place === 'people') && !isOwner()) S.place = 'home';");
  });
  it('the page has no sign-out (§7.4)', () => {
    expect(PAGE).not.toMatch(/sign out|log out/i);
  });
});

// People's classes carry a `ppl-` prefix so they cannot hit other pages: `.prow` once styled People's rows as a grid
// and squeezed every song list's Play/Shuffle row (`.actrow.prow`).
describe('People page classes stay its own', () => {
  const between = (a: string, b: string) => { const i = PAGE.indexOf(a), j = PAGE.indexOf(b, i); expect(i).toBeGreaterThan(-1); expect(j).toBeGreaterThan(i); return PAGE.slice(i, j); };
  const CSS = between('/* People (sharing-phase-2-login.md §7.3', '/* Signed out (sharing-phase-2-login.md');
  const JS = between('// People (sharing-phase-2-login.md §7.3; canvas', '// ---- Signing in (sharing-phase-2-login.md');
  // Shared app classes People builds on (body.phone, buttons, the title row, the sheet's grab bar) and two modifiers under ppl- parents.
  const SHARED = new Set(['btn', 'ghost', 'tbrow', 'tband', 'linkbtn', 'plain', 'pghead', 'vh', 'grab', 'link', 'solid', 'phone']);
  const foreign = (names: string[]) => [...new Set(names)].filter((n) => !n.startsWith('ppl-') && !SHARED.has(n));

  it('the People CSS selects only ppl- classes', () => {
    const css = CSS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{[^}]*\}/g, '{}');
    expect(foreign([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]!))).toEqual([]);
  });
  it('the People JS uses only ppl- classes', () => {
    const inAttrs = [...JS.matchAll(/class="([^"]*)"/g)].flatMap((m) => [...m[1]!.matchAll(/(?:^|[\s'])([a-z][\w-]*)(?=$|[\s'$])/g)].map((t) => t[1]!));
    const inSelectors = [...JS.matchAll(/'\.([a-z][\w-]*)'/g)].map((m) => m[1]!);
    expect(inAttrs.length).toBeGreaterThan(20);
    expect(foreign([...inAttrs, ...inSelectors])).toEqual([]);
    expect(PAGE).toContain(':scope > .tbrow > .ppl-end, :scope > .ppl-end');
  });
  it('only the action row rules select .prow', () => {
    const styles = [...PAGE.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]!).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = styles.split('}').map((chunk) => { const parts = chunk.split('{'); return parts.length > 1 ? parts[parts.length - 2]! : ''; })
      .flatMap((sel) => sel.split(',')).map((s) => s.trim().replace(/\s+/g, ' ')).filter((s) => /\.prow(?![\w-])/.test(s));
    expect(new Set(selectors)).toEqual(new Set(['.actrow.prow', '.prow .pmeta', 'body.phone .actrow.prow', 'body.phone .prow .pmeta']));
  });
});
