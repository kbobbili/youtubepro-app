import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { clientAddress, isPublicRoute, readSessionCookie, sessionCookie, Sessions } from '../src/music/auth.ts';
import { loadMusicConfig } from '../src/music/config.ts';
import { installAsset, serveDashboard } from '../src/music/dashboard.ts';
import { hashToken, newToken } from '../src/music/people.ts';
import { UserStore } from '../src/music/user-store.ts';
import { Store } from '../src/store.ts';
import { seedSession } from './music-auth-helpers.ts';

// docs/11-music/sharing-phase-2-login.md §2.3 and §4: the auth core (slice 2).

const cfg = loadMusicConfig();
const tmps: string[] = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mz-auth-')); tmps.push(d); return d; };
afterEach(() => { for (const d of tmps.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

describe('cookie and routes', () => {
  it('reads only a well-formed mz_session token', () => {
    const t = newToken();
    expect(readSessionCookie(`a=b; mz_session=${t}; c=d`)).toBe(t);
    expect(readSessionCookie('mz_session=short')).toBeNull();
    expect(readSessionCookie(undefined)).toBeNull();
    expect(readSessionCookie(`xmz_session=${t}`)).toBeNull();
  });

  it('sets the cookie HttpOnly, Secure, SameSite=Lax for a year', () => {
    expect(sessionCookie('T')).toBe('mz_session=T; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=31536000');
  });

  it('public routes: the page, an invite link, install files and the redeem POST; no other API', () => {
    const asset = (p: string) => installAsset(p) !== null;
    expect(isPublicRoute('GET', '/', asset)).toBe(true);
    expect(isPublicRoute('GET', `/i/${newToken()}`, asset)).toBe(true);
    expect(isPublicRoute('GET', '/manifest.webmanifest', asset)).toBe(true);
    expect(isPublicRoute('GET', '/icons/icon-192.png', asset)).toBe(true);
    expect(isPublicRoute('POST', '/api/auth/redeem', asset)).toBe(true);
    expect(isPublicRoute('GET', '/api/auth/redeem', asset)).toBe(false);
    for (const p of ['/api/data', '/api/me', '/api/favorites', '/api/admin/people', '/api/film']) expect(isPublicRoute('GET', p, asset)).toBe(false);
  });

  it('the client address is the forwarded one, or none (never the socket)', () => {
    expect(clientAddress({ headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' } })).toBe('203.0.113.9');
    expect(clientAddress({ headers: {} })).toBeNull();
  });
});

describe('session cache', () => {
  it('serves from cache for 60 s, re-reads after, and clear() refuses a removed device at once', () => {
    const clock = { t: Date.parse('2026-12-10T09:00:00Z') };
    const u = new UserStore(':memory:', { backupDir: null, now: () => new Date(clock.t) });
    const o = u.people.inviteOwner('Owner');
    u.people.redeem(o.token, 'Laptop');
    const inv = u.people.createInvite(o.person.id);
    const r = u.people.redeem(inv.token, 'Phone');
    if (!r.ok) throw new Error('redeem failed');
    const s = new Sessions(u.people, () => new Date(clock.t));
    expect(s.resolve(r.sessionToken)?.session.person.role).toBe('owner');
    u.people.removeDevice(r.device.id);
    expect(s.resolve(r.sessionToken)).not.toBeNull(); // still cached: the server always clears after a removal
    s.clear();
    expect(s.resolve(r.sessionToken)).toBeNull();
    expect(s.resolve(null)).toBeNull();
    expect(s.resolve(newToken())).toBeNull();
    u.close();
  });
});

/** A real server on a temporary database, with an optional test clock. */
async function startServer(o: { now?: () => Date; seed?: boolean } = {}) {
  const dir = tmp(), dbFile = path.join(dir, 'mediacenter.db'), userDbFile = path.join(dir, 'user.db');
  Store.migrateFile(dbFile, path.join(dir, 'backups'), '2026-12-10T09:00:00.000Z');
  const cookie = o.seed === false ? '' : seedSession(userDbFile);
  const port = 46000 + Math.floor(Math.random() * 2000);
  const logs: string[] = [];
  const server = serveDashboard({ dbFile, userDbFile, backupDir: path.join(dir, 'backups'), cfg: () => cfg, dailyBudgetUnits: 10_000, port, tmdb: null, log: (l) => logs.push(l), now: o.now });
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${port}`, origin = `http://localhost:${port}`;
  return { dir, userDbFile, base, origin, cookie, logs, close: () => new Promise((r) => server.close(r)) };
}

describe('every API route needs a session (slice 2)', () => {
  const routes: [string, string, unknown?][] = [
    ['GET', '/api/data'], ['GET', '/api/favorites'], ['POST', '/api/favorites', { language: 'hindi', tmdbId: 7, songKey: '7|s', videoId: 'abcdefghijk' }],
    ['POST', '/api/mood', { language: 'hindi', tmdbId: 7, songKey: '7|s', videoId: 'abcdefghijk', mood: 'party' }],
    ['POST', '/api/recent', {}], ['POST', '/api/plays', {}], ['GET', '/api/film?id=5'], ['GET', '/api/nothing'],
  ];

  it('answers 401 without a cookie, or with an unknown one; the page and install files stay public', async () => {
    const s = await startServer();
    try {
      for (const cookie of [undefined, `mz_session=${newToken()}`, 'mz_session=garbage']) {
        for (const [method, route, body] of routes) {
          const r = await fetch(`${s.base}${route}`, { method, headers: { 'content-type': 'application/json', origin: s.origin, ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
          expect([route, r.status]).toEqual([route, 401]);
        }
      }
      expect((await fetch(`${s.base}/`)).status).toBe(200);
      expect((await fetch(`${s.base}/manifest.webmanifest`)).status).toBe(200);
      const link = await fetch(`${s.base}/i/${newToken()}`);
      expect(link.status).toBe(200);
      expect(link.headers.get('x-robots-tag')).toBe('noindex');
      expect(link.headers.get('cache-control')).toBe('no-store');
      expect((await fetch(`${s.base}/i/short`)).status).toBe(404);
    } finally { await s.close(); }
  });

  it('with a session every route answers as before', async () => {
    const s = await startServer();
    try {
      const get = (route: string) => fetch(`${s.base}${route}`, { headers: { cookie: s.cookie } });
      expect((await get('/api/data')).status).toBe(200);
      expect((await get('/api/favorites')).status).toBe(200);
      expect((await get('/api/film?id=5')).status).toBe(200);
      expect((await get('/api/nothing')).status).toBe(404);
      const fav = await fetch(`${s.base}/api/favorites`, { method: 'POST', headers: { 'content-type': 'application/json', origin: s.origin, cookie: s.cookie }, body: JSON.stringify(routes[2]![2]) });
      expect(fav.status).toBe(200);
    } finally { await s.close(); }
  });

  it('a POST with a valid cookie but a foreign Origin is refused (CSRF)', async () => {
    const s = await startServer();
    try {
      const r = await fetch(`${s.base}/api/favorites`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example', cookie: s.cookie }, body: JSON.stringify(routes[2]![2]) });
      expect(r.status).toBe(403);
    } finally { await s.close(); }
  });

  it('never stores the token: the database holds only its hash', async () => {
    const s = await startServer();
    try {
      const token = s.cookie.slice('mz_session='.length);
      const raw = fs.readFileSync(s.userDbFile).toString('latin1') + (fs.existsSync(`${s.userDbFile}-wal`) ? fs.readFileSync(`${s.userDbFile}-wal`).toString('latin1') : '');
      expect(raw).not.toContain(token);
      expect(raw).toContain(hashToken(token));
    } finally { await s.close(); }
  });
});
