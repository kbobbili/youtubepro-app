import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { PAGE_FILES } from '../src/music/dashboard.ts';

// The page after P4a (p4a-module-split.md §7): a shell (dashboard.html) and its files in engine/src/web.

export const SHELL_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'music', 'dashboard.html');
export const WEB_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'web');

/** The shell and every served file joined in the served order, for tests that search the page's text. Evidence only: it
 *  says nothing about the modules working together (the module guard and the browser check do). */
export function pageText(): string {
  return [SHELL_FILE, ...PAGE_FILES.map((f) => path.join(WEB_DIR, f))].map((f) => fs.readFileSync(f, 'utf8')).join('\n');
}

/** A core module (engine/src/web/core/<name>.js), imported as the browser imports it: plain JavaScript, typed by the caller. */
export async function coreModule<T>(name: string): Promise<T> {
  return (await import(pathToFileURL(path.join(WEB_DIR, 'core', `${name}.js`)).href)) as T;
}

/** Syntax errors in the page: the shell's inline scripts (run as classic scripts) and every module. Empty when it parses. */
export function pageSyntaxErrors(): string[] {
  const shell = fs.readFileSync(SHELL_FILE, 'utf8');
  const errors: string[] = [];
  for (const [, js] of shell.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)) {
    try { new Function(js!); } catch (err) { errors.push(`dashboard.html: ${(err as Error).message}`); }
  }
  for (const f of PAGE_FILES.filter((x) => x.endsWith('.js'))) {
    const out = ts.transpileModule(fs.readFileSync(path.join(WEB_DIR, f), 'utf8'), { reportDiagnostics: true, fileName: f, compilerOptions: { allowJs: true, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
    for (const d of out.diagnostics ?? []) errors.push(`${f}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
  }
  return errors;
}

/** Every stylesheet joined in cascade order (what the old page's one <style> block held). */
export function pageCss(): string {
  return PAGE_FILES.filter((f) => f.endsWith('.css')).map((f) => fs.readFileSync(path.join(WEB_DIR, f), 'utf8')).join('\n');
}
