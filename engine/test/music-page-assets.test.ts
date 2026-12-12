import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { loadMusicConfig } from '../src/music/config.ts';
import { assetPath, PAGE_CSS, PAGE_FILES, PAGE_MODULES, serveDashboard } from '../src/music/dashboard.ts';
import { Store } from '../src/store.ts';
import { SHELL_FILE, WEB_DIR } from './page-files.ts';

// docs/11-music/p4a-module-split.md §1, §6: the page is a short shell plus its files under /assets/<page version>/. One
// version for the whole set; files cached for a year; only listed names served; an old version is 404 and the shell
// recovers by itself.

const NOW = '2026-12-11T09:00:00.000Z';
const cfg = loadMusicConfig();
const tmps: string[] = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mz-assets-')); tmps.push(d); return d; };
afterEach(() => { for (const d of tmps.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

/** A server on copies of the shell and its files, so a test can edit them. */
async function startServer(o: { pageAtStart?: boolean } = {}) {
  const dir = tmp(), dbFile = path.join(dir, 'mediacenter.db'), userDbFile = path.join(dir, 'user.db');
  const webDir = path.join(dir, 'web'), pageFile = path.join(dir, 'dashboard.html');
  fs.cpSync(WEB_DIR, webDir, { recursive: true });
  fs.copyFileSync(SHELL_FILE, pageFile);
  Store.migrateFile(dbFile, path.join(dir, 'backups'), NOW);
  const port = 44000 + Math.floor(Math.random() * 2000);
  const server = serveDashboard({ dbFile, userDbFile, backupDir: null, cfg: () => cfg, dailyBudgetUnits: 10_000, port, tmdb: null, log: () => {}, pageFile, webDir, pageAtStart: o.pageAtStart });
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${port}`;
  const shell = async () => (await fetch(`${base}/muzic/`)).text();
  const versionOf = (html: string) => /\/assets\/([\w-]{12})\/main\.js/.exec(html)![1]!;
  return { base, webDir, pageFile, shell, versionOf, close: () => new Promise((r) => server.close(r)) };
}

describe('the page files (p4a-module-split.md §6)', () => {
  it('assetPath takes only listed names; nothing else maps to a file', () => {
    expect(assetPath('/assets/abcdefghijkl/main.js')).toEqual({ version: 'abcdefghijkl', name: 'main.js' });
    expect(assetPath('/assets/abcdefghijkl/pages/home.js')).toEqual({ version: 'abcdefghijkl', name: 'pages/home.js' });
    expect(assetPath('/assets/abcdefghijkl/tokens.css')).toEqual({ version: 'abcdefghijkl', name: 'tokens.css' });
    for (const p of ['/assets/abcdefghijkl/nope.js', '/assets/abcdefghijkl/../music/dashboard.ts', '/assets/abcdefghijkl/%2e%2e/x.js',
      '/assets/abcdefghijkl/pages/../main.js', '/assets/short/main.js', '/assets/abcdefghijkl/core/../../x.js', '/assets/abcdefghijkl/main.ts']) expect(assetPath(p), p).toBeNull();
  });

  it('the shell links every stylesheet in order and preloads every module, all at its own version', async () => {
    const s = await startServer();
    try {
      const html = await s.shell();
      const v = s.versionOf(html);
      expect([...html.matchAll(/<link rel="stylesheet" href="\/assets\/([\w-]+)\/([^"]+)">/g)].map((m) => [m[1], m[2]])).toEqual(PAGE_CSS.map((n) => [v, n]));
      expect([...html.matchAll(/<link rel="modulepreload" href="\/assets\/([\w-]+)\/([^"]+)">/g)].map((m) => [m[1], m[2]])).toEqual(PAGE_MODULES.map((n) => [v, n]));
      expect(html).toContain(`<script type="module" src="/assets/${v}/main.js" onerror="mzAssetsFailed()"></script>`);
      expect(html).not.toContain('__MZ_PAGE_VERSION__');
      expect(html).not.toContain('<!--mz:assets-->');
      expect(html.length).toBeLessThan(40_000); // a short shell: head, markup, the recovery handler
    } finally { await s.close(); }
  }, 20_000);

  it('serves every listed file at the current version, byte for byte, cached for a year; compressed when asked', async () => {
    const s = await startServer();
    try {
      const v = s.versionOf(await s.shell());
      for (const name of PAGE_FILES) {
        const r = await fetch(`${s.base}/assets/${v}/${name}`, { headers: { 'accept-encoding': 'identity' } });
        expect(r.status, name).toBe(200);
        expect(r.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
        expect(r.headers.get('content-type')).toBe(name.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8');
        expect(r.headers.get('x-content-type-options')).toBe('nosniff');
        expect(Buffer.from(await r.arrayBuffer()).equals(fs.readFileSync(path.join(s.webDir, name))), name).toBe(true);
      }
      const r = await fetch(`${s.base}/assets/${v}/player.js`, { headers: { 'accept-encoding': 'br' } });
      expect(r.headers.get('content-encoding')).toBe('br');
      expect(r.headers.get('vary')).toBe('Accept-Encoding');
    } finally { await s.close(); }
  }, 30_000);

  it('unknown names, climbing paths and old versions are 404, never cached', async () => {
    const s = await startServer();
    try {
      const v = s.versionOf(await s.shell());
      for (const p of [`/assets/${v}/nope.js`, `/assets/${v}/../music/dashboard.ts`, `/assets/${v}/%2e%2e%2fmusic%2fdashboard.ts`, `/assets/${v}/dashboard.html`,
        '/assets/AAAAAAAAAAAA/main.js', `/assets/${v}`, '/assets/']) { // (fetch itself resolves ../ before sending; assetPath's test covers it)
        const r = await fetch(`${s.base}${p}`);
        expect(r.status, p).toBe(404);
        expect(r.headers.get('cache-control')).toBe('no-store');
      }
    } finally { await s.close(); }
  }, 20_000);

  it('the version is a hash over the whole set: an edit to any file, or the shell, changes every address', async () => {
    const s = await startServer();
    try {
      const v1 = s.versionOf(await s.shell());
      fs.appendFileSync(path.join(s.webDir, 'core/charts.js'), '\n// edited\n');
      const v2 = s.versionOf(await s.shell());
      expect(v2).not.toBe(v1);
      fs.appendFileSync(path.join(s.webDir, 'tokens.css'), '\n/* edited */\n');
      const v3 = s.versionOf(await s.shell());
      expect(v3).not.toBe(v2);
      fs.writeFileSync(s.pageFile, fs.readFileSync(s.pageFile, 'utf8').replace('<title>Muzic</title>', '<title>Muzic </title>'));
      const v4 = s.versionOf(await s.shell());
      expect(v4).not.toBe(v3);
      const st = await fetch(`${s.base}/assets/${v4}/core/charts.js`);
      expect(await st.text()).toContain('// edited');
    } finally { await s.close(); }
  }, 20_000);

  it('a release between the shell and its files: the old version is 404 and the shell carries the recovery handler', async () => {
    const s = await startServer();
    try {
      const html = await s.shell(); // the shell arrives…
      const old = s.versionOf(html);
      fs.appendFileSync(path.join(s.webDir, 'router.js'), '\n// the next release\n'); // …a release lands…
      expect((await fetch(`${s.base}/assets/${old}/router.js`)).status).toBe(404); // …its files are gone
      expect((await fetch(`${s.base}/assets/${old}/main.js`)).status).toBe(404);
      // The handler runs outside the module graph: an inline script before the module tag, which names it.
      const inline = html.indexOf('function mzAssetsFailed()'), tag = html.indexOf('onerror="mzAssetsFailed()"');
      expect(inline).toBeGreaterThan(-1);
      expect(inline).toBeLessThan(tag);
      expect(html).toMatch(/sessionStorage\.setItem\(key, String\(now\)\); location\.reload\(\)/); // one reload, marked
      expect(html).toContain("b.textContent = 'Reload';");
    } finally { await s.close(); }
  }, 20_000);

  it('production serves the set as it was at start: shell and files keep their start-up copy and version', async () => {
    const s = await startServer({ pageAtStart: true });
    try {
      const v = s.versionOf(await s.shell());
      const before = await (await fetch(`${s.base}/assets/${v}/util.js`)).text();
      fs.appendFileSync(path.join(s.webDir, 'util.js'), '\n// edited while running\n');
      fs.appendFileSync(s.pageFile, '\n<!-- edited -->\n');
      expect(s.versionOf(await s.shell())).toBe(v);
      expect(await s.shell()).not.toContain('<!-- edited -->');
      const r = await fetch(`${s.base}/assets/${v}/util.js`, { headers: { 'accept-encoding': 'gzip' } });
      expect(r.headers.get('content-encoding')).toBe('gzip');
      const text = await r.text(); // fetch decodes
      expect(text).toBe(before);
      expect(zlib.gzipSync(Buffer.from(text)).length).toBeGreaterThan(0);
    } finally { await s.close(); }
  }, 20_000);
});
