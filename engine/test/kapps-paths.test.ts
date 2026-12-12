import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { loadMusicConfig } from '../src/music/config.ts';
import { FORWARD_PAGE, KAPPS, MOVIEZ_CSS, MOVIEZ_MODULES, serveDashboard } from '../src/music/dashboard.ts';
import { Store } from '../src/store.ts';
import { seedPerson } from './music-auth-helpers.ts';
import { WEB_DIR } from './page-files.ts';

// docs/kapps-paths.md §3, §5: Muzic at /muzic/, Moviez's frame at /moviez/, a forward page at /, invite links unchanged.

const cfg = loadMusicConfig();
const tmps: string[] = [];
afterEach(() => { for (const d of tmps.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

async function startServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kapps-paths-')); tmps.push(dir);
  const dbFile = path.join(dir, 'mediacenter.db'), userDbFile = path.join(dir, 'user.db');
  Store.migrateFile(dbFile, path.join(dir, 'backups'), '2026-12-12T09:00:00.000Z');
  const { cookie, personId } = seedPerson(userDbFile);
  const port = 46000 + Math.floor(Math.random() * 2000);
  const server = serveDashboard({ dbFile, userDbFile, backupDir: null, cfg: () => cfg, dailyBudgetUnits: 10_000, port, tmdb: null, log: () => {} });
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${port}`;
  const get = (p: string, c?: string) => fetch(`${base}${p}`, { redirect: 'manual', headers: c ? { cookie: c } : {} });
  return { base, cookie, personId, get, close: () => new Promise((r) => server.close(r)) };
}
const identityOf = (html: string) => {
  const m = /<script id="mz-me" type="application\/json">([^<]*)<\/script>/.exec(html);
  return m ? JSON.parse(m[1]!) : undefined;
};

/** Runs the forward page's script against a fake address and storage; returns where it sends the browser. */
function forward(o: { hash?: string; search?: string; stored?: string | null; storageOff?: boolean }): string {
  const js = /<script>([\s\S]*?)<\/script>/.exec(FORWARD_PAGE)![1]!;
  let to = '';
  const location = { hash: o.hash ?? '', search: o.search ?? '', replace: (u: string) => { to = u; } };
  const localStorage = { getItem: () => { if (o.storageOff) throw new Error('off'); return o.stored ?? null; } };
  new Function('location', 'localStorage', js)(location, localStorage);
  return to;
}

describe('the paths (kapps-paths.md §3)', () => {
  it('each path answers its page: / forwards, /muzic/ and /moviez/ carry the identity, the bare names redirect', async () => {
    const s = await startServer();
    try {
      const root = await s.get('/', s.cookie);
      expect(root.status).toBe(200);
      expect(root.headers.get('cache-control')).toBe('no-store');
      const fwd = await root.text();
      expect(fwd).not.toContain('mz-me'); // no identity
      expect(fwd).not.toContain('/assets/'); // no catalog, no page files
      expect(fwd).toContain('location.replace');

      const muzic = await (await s.get('/muzic/', s.cookie)).text();
      expect(identityOf(muzic)).toEqual({ person: { id: s.personId, role: 'owner' } });
      expect(muzic).toMatch(/\/assets\/[\w-]{12}\/main\.js" onerror/);

      const moviez = await s.get('/moviez/', s.cookie);
      expect(moviez.headers.get('cache-control')).toBe('no-store');
      const mhtml = await moviez.text();
      expect(identityOf(mhtml)).toEqual({ person: { id: s.personId, role: 'owner' } });
      const v = /\/assets\/([\w-]{12})\/moviez\/main\.js" onerror/.exec(mhtml)![1]!;
      expect(muzic).toContain(`/assets/${v}/`); // one page version for both apps
      expect([...mhtml.matchAll(/<link rel="stylesheet" href="\/assets\/[\w-]+\/([^"]+)">/g)].map((m) => m[1])).toEqual([...MOVIEZ_CSS]);
      expect([...mhtml.matchAll(/<link rel="modulepreload" href="\/assets\/[\w-]+\/([^"]+)">/g)].map((m) => m[1])).toEqual([...MOVIEZ_MODULES]);
      for (const n of [...MOVIEZ_CSS, ...MOVIEZ_MODULES]) expect((await s.get(`/assets/${v}/${n}`)).status, n).toBe(200);
      expect(mhtml).not.toContain('/api/catalog');
      expect(identityOf(await (await s.get('/moviez/')).text())).toEqual({ person: null }); // signed out, as Muzic says it

      for (const [from, to] of [['/muzic', '/muzic/'], ['/moviez?screen=tv', '/moviez/?screen=tv']] as const) {
        const r = await s.get(from);
        expect(r.status, from).toBe(301);
        expect(r.headers.get('location')).toBe(to);
      }
      expect((await s.get('/muzic/x')).status).not.toBe(200);
    } finally { await s.close(); }
  }, 20_000);

  it('an invite link is unchanged: Muzic\'s page, identity unknown, never indexed', async () => {
    const s = await startServer();
    try {
      const r = await s.get(`/i/${'A'.repeat(43)}`, s.cookie);
      expect(r.status).toBe(200);
      expect(r.headers.get('x-robots-tag')).toBe('noindex');
      const html = await r.text();
      expect(identityOf(html)).toEqual({ unknown: true });
      expect(html).toMatch(/\/assets\/[\w-]{12}\/main\.js" onerror/);
    } finally { await s.close(); }
  }, 20_000);

  it('the forward page: a hash is an old Muzic link; a bare / follows the last app, only from the list; the query is kept', () => {
    expect(forward({ hash: '#/hindi/mixer', stored: 'moviez' })).toBe('/muzic/#/hindi/mixer');
    expect(forward({ stored: 'moviez' })).toBe('/moviez/');
    expect(forward({ stored: null })).toBe('/muzic/');
    expect(forward({ stored: 'evil/../x' })).toBe('/muzic/');
    expect(forward({ storageOff: true })).toBe('/muzic/');
    expect(forward({ search: '?screen=tv', stored: 'moviez' })).toBe('/moviez/?screen=tv');
    expect(forward({ search: '?screen=tv', hash: '#/telugu' })).toBe('/muzic/?screen=tv#/telugu');
  });

  it('the switch and the forward page name the same apps', async () => {
    const { APPS } = (await import(pathToFileURL(path.join(WEB_DIR, 'ui', 'apps.js')).href)) as { APPS: { id: string; path: string }[] };
    expect(APPS.map((a) => a.id)).toEqual([...KAPPS]);
    for (const a of APPS) expect(a.path).toBe(`/${a.id}/`);
  });
});
