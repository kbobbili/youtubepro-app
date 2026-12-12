import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { MOVIEZ_MODULES, PAGE_FILES, PAGE_MODULES as MUZIC_MODULES } from '../src/music/dashboard.ts';

/** Both apps' modules (kapps-paths.md §4): Moviez's frame is checked like Muzic's page. */
const PAGE_MODULES = [...new Set<string>([...MUZIC_MODULES, ...MOVIEZ_MODULES])];

// The module guard (p4a-module-split.md §7): the page's modules are plain browser JavaScript that no compiler checks, so
// this reads them with TypeScript's checker. Every name a module uses is declared, imported or a browser global; every
// import exists; no module assigns another's binding; every module is served; and top-level initialisers follow §5's
// loop rule (they read only their own module, util.js, state.js and the shared components under ui/). It prints the
// import loops. A module under ui/ imports only ui/ (p4c-shared-components.md §7.3), so Moviez can share the folder.

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'web');
const SAFE = new Set(['util.js', 'state.js', ...PAGE_MODULES.filter((m) => m.startsWith('ui/'))]);
/** Globals from other scripts on the page: the YouTube iframe API. */
const PAGE_GLOBALS = new Set(['YT']);
/** Checker messages that mean a module would fail in the browser; type complaints about untyped JavaScript are ignored. */
const FATAL = new Set([
  2304, // Cannot find name
  2552, // Cannot find name. Did you mean
  2305, // Module has no exported member
  2724, // Module has no exported member. Did you mean
  2307, // Cannot find module
  2300, // Duplicate identifier
  2451, // Cannot redeclare block-scoped variable
  2440, // Import declaration conflicts with local declaration
  2588, // Cannot assign to a constant
  2632, // Cannot assign to an import
  2539, // Cannot assign because it is not a variable
  2448, // Block-scoped variable used before its declaration
  1308, 1378, // await outside async
]);

const listed = PAGE_MODULES.map((m) => path.join(WEB, m));
function program() {
  const options: ts.CompilerOptions = {
    allowJs: true, checkJs: true, noEmit: true, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
    moduleResolution: ts.ModuleResolutionKind.Bundler, lib: ['lib.es2023.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    types: [], skipLibCheck: true, strict: false,
  };
  return ts.createProgram(listed, options);
}

describe('the page modules (p4a-module-split.md §7)', () => {
  it('every file in engine/src/web is on the served list and every listed file exists', () => {
    const onDisk = (dir: string, pre = ''): string[] => fs.readdirSync(dir, { withFileTypes: true })
      .flatMap((e) => (e.isDirectory() ? onDisk(path.join(dir, e.name), `${pre}${e.name}/`) : [`${pre}${e.name}`]));
    expect(onDisk(WEB).sort()).toEqual([...PAGE_FILES].sort());
  });

  const p = program();
  const checker = p.getTypeChecker();
  const sources = listed.map((f) => p.getSourceFile(f)!);
  const rel = (sf: ts.SourceFile) => path.relative(WEB, sf.fileName).replace(/\\/g, '/');

  it('every name is declared or imported, every import exists, and no module assigns another module\'s binding', () => {
    const bad = sources.flatMap((sf) => [...p.getSyntacticDiagnostics(sf), ...p.getSemanticDiagnostics(sf).filter((d) => FATAL.has(d.code))])
      .filter((d) => !(d.code === 2304 && PAGE_GLOBALS.has(/'(\w+)'/.exec(ts.flattenDiagnosticMessageText(d.messageText, ' '))?.[1] ?? '')))
      .map((d) => `${rel(d.file!)}:${d.file!.getLineAndCharacterOfPosition(d.start!).line + 1} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
    expect(bad).toEqual([]);
  }, 120_000);

  /** The module that declares what an identifier names (through an import), or null for a global or a local. */
  const fileOf = (id: ts.Identifier): string | null => {
    let sym = checker.getSymbolAtLocation(id);
    if (!sym) return null;
    if (sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym);
    const d = sym.declarations?.[0];
    if (!d) return null;
    const sf = d.getSourceFile();
    if (!sf.fileName.startsWith(WEB.replace(/\\/g, '/')) && !path.resolve(sf.fileName).startsWith(WEB)) return null;
    // only top-level declarations matter
    let n: ts.Node = d;
    while (n.parent && n.parent !== sf) n = n.parent;
    return n.parent === sf ? rel(sf) : null;
  };

  it('top-level initialisers read only their own module, util.js and state.js (the loop rule, §5)', () => {
    const bad: string[] = [];
    for (const sf of sources) {
      const me = rel(sf);
      for (const st of sf.statements) {
        if (!ts.isVariableStatement(st)) continue;
        const walk = (n: ts.Node) => {
          if (ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isMethodDeclaration(n) || ts.isGetAccessor(n) || ts.isSetAccessor(n)) {
            // a function runs later, unless it is invoked right here
            const call = n.parent && ts.isParenthesizedExpression(n.parent) ? n.parent.parent : n.parent;
            if (!(call && ts.isCallExpression(call) && (call.expression === n || call.expression === n.parent))) return;
          }
          if (ts.isIdentifier(n)) {
            const f = fileOf(n);
            if (f && f !== me && !SAFE.has(f)) bad.push(`${me}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1} reads ${n.text} from ${f}`);
          }
          ts.forEachChild(n, walk);
        };
        for (const d of st.declarationList.declarations) if (d.initializer) walk(d.initializer);
      }
    }
    expect(bad).toEqual([]);
  });

  it('util.js imports only ui/, state.js only util.js, the core modules nothing, ui/ only ui/ (never in a loop, §5)', () => {
    const imports = (name: string) => sources.find((sf) => rel(sf) === name)!.statements
      .filter((st) => ts.isImportDeclaration(st) || (ts.isExportDeclaration(st) && !!st.moduleSpecifier)).map((d) => ((d as ts.ImportDeclaration).moduleSpecifier as ts.StringLiteral).text);
    expect(imports('util.js')).toEqual(['./ui/html.js']);
    expect(imports('state.js')).toEqual(['./util.js']);
    for (const m of PAGE_MODULES.filter((x) => x.startsWith('core/'))) expect(imports(m), m).toEqual([]);
    // ui/ is shared with Moviez: Muzic's palette, state and pages come in as arguments, never as imports.
    for (const m of PAGE_MODULES.filter((x) => x.startsWith('ui/'))) for (const i of imports(m)) expect(path.posix.join('ui', i), `${m} imports ${i}`).toMatch(/^ui\//);
  });

  it('prints the import loops', () => {
    const graph = new Map(sources.map((sf) => [rel(sf), sf.statements.filter(ts.isImportDeclaration)
      .map((d) => path.posix.join(path.posix.dirname(rel(sf)), (d.moduleSpecifier as ts.StringLiteral).text))]));
    let i = 0; const stack: string[] = []; const on = new Set<string>(); const ix = new Map<string, number>(); const low = new Map<string, number>(); const loops: string[][] = [];
    const visit = (v: string) => {
      ix.set(v, i); low.set(v, i); i++; stack.push(v); on.add(v);
      for (const w of graph.get(v) ?? []) {
        if (!ix.has(w)) { visit(w); low.set(v, Math.min(low.get(v)!, low.get(w)!)); } else if (on.has(w)) low.set(v, Math.min(low.get(v)!, ix.get(w)!));
      }
      if (low.get(v) === ix.get(v)) { const c: string[] = []; let w: string; do { w = stack.pop()!; on.delete(w); c.push(w); } while (w !== v); if (c.length > 1) loops.push(c.sort()); }
    };
    for (const m of graph.keys()) if (!ix.has(m)) visit(m);
    console.log(`import loops (functions only cross them, §5):\n${loops.map((l) => `  ${l.join(' ↔ ')}`).join('\n') || '  none'}`);
    for (const l of loops) for (const m of SAFE) expect(l).not.toContain(m);
  });
});
