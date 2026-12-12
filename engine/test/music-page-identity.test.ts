import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadMusicConfig } from '../src/music/config.ts';
import { identityBlock, serveDashboard } from '../src/music/dashboard.ts';
import { UserStore } from '../src/music/user-store.ts';
import { Store } from '../src/store.ts';
import { seedPerson } from './music-auth-helpers.ts';
import { pathToFileURL } from 'node:url';
import { WEB_DIR } from './page-files.ts';

// docs/11-music/p2-instant-open.md slice 1: the page answer says who it is for, from the cookie on the same request, in
// one of three states: a person, signed out, or unknown (the page then asks /api/me, as before).

const cfg = loadMusicConfig();
const tmps: string[] = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mz-pageid-')); tmps.push(d); return d; };
afterEach(() => { for (const d of tmps.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

async function startServer(o: { now?: () => Date; userStoreBroken?: boolean } = {}) {
  const dir = tmp(), dbFile = path.join(dir, 'mediacenter.db');
  // A directory where user.db should be: the user store cannot open, so sign-in is unavailable (/api/me answers 503).
  const userDbFile = o.userStoreBroken ? dir : path.join(dir, 'user.db');
  Store.migrateFile(dbFile, path.join(dir, 'backups'), '2026-12-11T09:00:00.000Z');
  const seeded = o.userStoreBroken ? null : seedPerson(userDbFile);
  const port = 40000 + Math.floor(Math.random() * 2000);
  const server = serveDashboard({ dbFile, userDbFile, backupDir: null, cfg: () => cfg, dailyBudgetUnits: 10_000, port, tmdb: null, log: () => {}, now: o.now });
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${port}`, origin = `http://localhost:${port}`;
  const page = (cookie?: string, p = '/muzic/') => fetch(`${base}${p}`, { headers: cookie ? { cookie } : {} });
  return { base, origin, userDbFile, cookie: seeded?.cookie ?? '', personId: seeded?.personId ?? '', page, close: () => new Promise((r) => server.close(r)) };
}
/** The identity block's JSON, as the page reads it. */
const identityOf = (html: string) => {
  const m = /<script id="mz-me" type="application\/json">([^<]*)<\/script>/.exec(html);
  return m ? JSON.parse(m[1]!) : undefined;
};

describe('identity in the page (p2-instant-open.md slice 1)', () => {
  it('names the signed-in person and role; never cached', async () => {
    const s = await startServer();
    try {
      const r = await s.page(s.cookie);
      expect(r.headers.get('cache-control')).toBe('no-store');
      const html = await r.text();
      expect(identityOf(html)).toEqual({ person: { id: s.personId, role: 'owner' } });
      expect(html).not.toContain('<!--mz:me-->');
      expect(html.indexOf('id="mz-me"')).toBeLessThan(html.indexOf('/main.js" onerror')); // before the page's script
    } finally { await s.close(); }
  }, 20_000);

  it('says signed out with no cookie, an unknown or malformed one, or a device that was replaced', async () => {
    const s = await startServer();
    try {
      for (const c of [undefined, 'mz_session=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'mz_session=garbage']) {
        expect(identityOf(await (await s.page(c)).text()), String(c)).toEqual({ person: null });
      }
      // Another person's link redeemed in this browser removes its old device: the old cookie now reads as signed out.
      const u = new UserStore(s.userDbFile, { backupDir: null });
      const inv = (() => { try { return u.people.inviteNew('Ravi'); } finally { u.close(); } })();
      const r = await fetch(`${s.base}/api/auth/redeem`, { method: 'POST', headers: { 'content-type': 'application/json', origin: s.origin, cookie: s.cookie }, body: JSON.stringify({ token: inv.token }) });
      expect(r.status).toBe(200);
      expect(identityOf(await (await s.page(s.cookie)).text())).toEqual({ person: null });
      const ravi = /mz_session=([A-Za-z0-9_-]{43})/.exec(r.headers.get('set-cookie')!)![1];
      expect(identityOf(await (await s.page(`mz_session=${ravi}`)).text())).toEqual({ person: { id: inv.person.id, role: 'listener' } });
    } finally { await s.close(); }
  }, 20_000);

  it('renews the session as the API does (cookie sent again after a day), and says signed out after a year unused', async () => {
    const clock = { t: Date.now() };
    const s = await startServer({ now: () => new Date(clock.t) });
    try {
      const same = await s.page(s.cookie);
      expect(same.headers.get('set-cookie')).toBeNull();
      clock.t += 86_400_000 + 1000;
      const renewed = await s.page(s.cookie);
      expect(renewed.headers.get('set-cookie')).toContain(s.cookie.split('=')[1]);
      expect(identityOf(await renewed.text())).toMatchObject({ person: { id: s.personId } });
      clock.t += 366 * 86_400_000;
      expect(identityOf(await (await s.page(s.cookie)).text())).toEqual({ person: null });
    } finally { await s.close(); }
  }, 20_000);

  it('says unknown on an invite link and when sign-in is unavailable, never signed out', async () => {
    const s = await startServer();
    try {
      expect(identityOf(await (await s.page(s.cookie, `/i/${'A'.repeat(43)}`)).text())).toEqual({ unknown: true });
    } finally { await s.close(); }
    const b = await startServer({ userStoreBroken: true });
    try {
      expect(identityOf(await (await b.page('mz_session=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')).text())).toEqual({ unknown: true });
      expect((await fetch(`${b.base}/api/me`)).status).toBe(503); // the page's fallback, which shows "Can't reach Muzic"
    } finally { await b.close(); }
  }, 20_000);

  it('escapes < so no value can end the element', () => {
    const block = identityBlock({ person: { id: '</script><script>alert(1)</script>', role: 'owner' } });
    expect(block.match(/<\/script>/g)).toHaveLength(1);
    expect(JSON.parse(/>([^<]*)<\/script>$/.exec(block)![1]!)).toEqual({ person: { id: '</script><script>alert(1)</script>', role: 'owner' } });
  });
});

describe('the page reads its identity (ui/signin.js pageIdentity)', () => {
  it('a person, signed out, or unknown for anything else', async () => {
    const { pageIdentity } = (await import(pathToFileURL(path.join(WEB_DIR, 'ui', 'signin.js')).href)) as { pageIdentity: (t: string | null | undefined) => unknown };
    expect(pageIdentity('{"person":{"id":"p1","role":"owner"}}')).toEqual({ kind: 'person', person: { id: 'p1', role: 'owner' } });
    expect(pageIdentity('{"person":null}')).toEqual({ kind: 'signed-out' });
    for (const t of ['{"unknown":true}', '', null, undefined, 'not json', '{}', '{"person":{"id":""}}', '{"person":{"id":"p1"}}', '{"person":7}', 'null']) {
      expect(pageIdentity(t), String(t)).toEqual({ kind: 'unknown' });
    }
  });
});
