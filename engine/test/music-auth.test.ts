import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { clientAddress, DEV_COOKIE, isPublicRoute, readSessionCookie, sessionCookie, Sessions } from '../src/music/auth.ts';
import { loadMusicConfig } from '../src/music/config.ts';
import { installAsset, serveDashboard } from '../src/music/dashboard.ts';
import { hashToken, newToken } from '../src/music/people.ts';
import { UserStore } from '../src/music/user-store.ts';
import { Store } from '../src/store.ts';
import { seedPerson, seedSession } from './music-auth-helpers.ts';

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
async function startServer(o: { now?: () => Date; seed?: boolean; cookieName?: string; pageAtStart?: boolean; pageFile?: string } = {}) {
  const dir = tmp(), dbFile = path.join(dir, 'mediacenter.db'), userDbFile = path.join(dir, 'user.db');
  Store.migrateFile(dbFile, path.join(dir, 'backups'), '2026-12-10T09:00:00.000Z');
  const seeded = o.seed === false ? null : seedPerson(userDbFile);
  const cookie = seeded?.cookie ?? '', personId = seeded?.personId ?? '';
  const port = 46000 + Math.floor(Math.random() * 2000);
  const logs: string[] = [];
  const server = serveDashboard({ dbFile, userDbFile, backupDir: path.join(dir, 'backups'), cfg: () => cfg, dailyBudgetUnits: 10_000, port, tmdb: null, log: (l) => logs.push(l), now: o.now, cookieName: o.cookieName, pageAtStart: o.pageAtStart, pageFile: o.pageFile });
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${port}`, origin = `http://localhost:${port}`;
  return { dir, userDbFile, base, origin, cookie, personId, logs, close: () => new Promise((r) => server.close(r)) };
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
      const fav = await fetch(`${s.base}/api/favorites`, { method: 'POST', headers: { 'content-type': 'application/json', origin: s.origin, cookie: s.cookie }, body: JSON.stringify({ ...(routes[2]![2] as object), as: s.personId }) });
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

/** A new invite written straight into user.db, as the CLI does while the service runs. */
function invite(userDbFile: string, name = 'Ravi', now?: () => Date): { token: string; inviteId: string; personId: string } {
  const u = new UserStore(userDbFile, { backupDir: null, now });
  try {
    const r = u.people.inviteNew(name);
    return { token: r.token, inviteId: r.invite.id, personId: r.person.id };
  } finally { u.close(); }
}

describe('the page production serves (pnpm music prod)', () => {
  it('production keeps the page from its start; dev reads every load', async () => {
    const page = path.join(tmp(), 'page.html');
    for (const pageAtStart of [true, false]) {
      fs.writeFileSync(page, '<!DOCTYPE html><p>one');
      const s = await startServer({ pageAtStart, pageFile: page });
      try {
        fs.writeFileSync(page, '<!DOCTYPE html><p>two');
        expect(await (await fetch(`${s.base}/muzic/`)).text()).toBe(pageAtStart ? '<!DOCTYPE html><p>one' : '<!DOCTYPE html><p>two');
      } finally { await s.close(); }
    }
  });
});

describe('the dev server cookie (pnpm music dev)', () => {
  it('reads and sets only its own cookie, so a dev sign-in never replaces the production session', async () => {
    const s = await startServer({ cookieName: DEV_COOKIE });
    try {
      const token = s.cookie.split('=')[1]!;
      const me = (cookie: string) => fetch(`${s.base}/api/me`, { headers: { cookie } }).then((r) => r.status);
      expect(await me(`mz_session=${token}`)).toBe(401); // production's cookie name means nothing here
      expect(await me(`mz_dev_session=${token}`)).toBe(200);
      const inv = invite(s.userDbFile);
      const r = await fetch(`${s.base}/api/auth/redeem`, { method: 'POST', headers: { 'content-type': 'application/json', origin: s.origin }, body: JSON.stringify({ token: inv.token }) });
      expect(r.status).toBe(200);
      expect(r.headers.get('set-cookie')).toMatch(/^mz_dev_session=[A-Za-z0-9_-]{43}; HttpOnly; Secure/);
    } finally { await s.close(); }
  });

  it('readSessionCookie and sessionCookie take the name', () => {
    const t = newToken();
    expect(readSessionCookie(`mz_session=x; mz_dev_session=${t}`, DEV_COOKIE)).toBe(t);
    expect(readSessionCookie(`mz_session=${t}`, DEV_COOKIE)).toBeNull();
    expect(sessionCookie('T', DEV_COOKIE)).toMatch(/^mz_dev_session=T; /);
  });
});

describe('redeem and me (slice 3)', () => {
  const redeem = (s: { base: string; origin: string }, token: string, headers: Record<string, string> = {}) =>
    fetch(`${s.base}/api/auth/redeem`, { method: 'POST', headers: { 'content-type': 'application/json', origin: s.origin, 'user-agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36', ...headers }, body: JSON.stringify({ token }) });
  const cookieOf = (r: Response) => /mz_session=([A-Za-z0-9_-]{43})/.exec(r.headers.get('set-cookie') ?? '')?.[1];

  it('a link signs in once with a Secure HttpOnly cookie; /api/me names the person; a replay is 410', async () => {
    const s = await startServer();
    try {
      const inv = invite(s.userDbFile);
      // Preview robots: fetching the link (any number of times) never uses it up.
      for (let i = 0; i < 3; i++) expect((await fetch(`${s.base}/i/${inv.token}`)).status).toBe(200);
      const r = await redeem(s, inv.token);
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual({ person: { name: 'Ravi', role: 'listener' } });
      const set = r.headers.get('set-cookie')!;
      expect(set).toMatch(/HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=31536000/);
      const token = cookieOf(r)!;
      const me = await (await fetch(`${s.base}/api/me`, { headers: { cookie: `mz_session=${token}` } })).json() as { person: { name: string; role: string }; device: { label: string } };
      expect(me).toMatchObject({ person: { name: 'Ravi', role: 'listener' }, device: { label: 'Android · Chrome' } });
      const again = await redeem(s, inv.token);
      expect(again.status).toBe(410);
      expect(await again.json()).toEqual({ error: 'expired' });
      expect(again.headers.get('set-cookie')).toBeNull();
      expect(s.logs.some((l) => l.startsWith('signin: Ravi on Android · Chrome (device ') && l.includes(`invite ${inv.inviteId}`))).toBe(true);
      expect(s.logs.some((l) => l === `signin failed: used (invite ${inv.inviteId})`)).toBe(true);
      // Secrets never in a log line.
      expect(s.logs.join('\n')).not.toContain(inv.token);
      expect(s.logs.join('\n')).not.toContain(token);
      expect(s.logs.join('\n')).not.toContain(hashToken(token));
    } finally { await s.close(); }
  });

  it('redeem keeps the write checks: a foreign Origin is 403, a non-JSON body 415, a bad token 410', async () => {
    const s = await startServer();
    try {
      const inv = invite(s.userDbFile);
      expect((await redeem(s, inv.token, { origin: 'https://evil.example' })).status).toBe(403);
      expect((await redeem(s, inv.token, { 'content-type': 'text/plain' })).status).toBe(415);
      expect((await redeem(s, 'nonsense')).status).toBe(410);
      expect((await redeem(s, inv.token)).status).toBe(200); // still unused after the refusals
    } finally { await s.close(); }
  });

  it('a browser already signed in that opens another link becomes that person; its old device is removed', async () => {
    const s = await startServer();
    try {
      const a = invite(s.userDbFile, 'Ravi'), b = invite(s.userDbFile, 'Meera');
      const first = cookieOf(await redeem(s, a.token))!;
      const second = await redeem(s, b.token, { cookie: `mz_session=${first}` });
      expect(await second.json()).toEqual({ person: { name: 'Meera', role: 'listener' } });
      expect((await fetch(`${s.base}/api/me`, { headers: { cookie: `mz_session=${first}` } })).status).toBe(401);
      expect((await fetch(`${s.base}/api/me`, { headers: { cookie: `mz_session=${cookieOf(second)}` } })).status).toBe(200);
    } finally { await s.close(); }
  });

  it('session lifetime over HTTP: renewed (cookie sent again) after a day of use; 401 after a year unused', async () => {
    const clock = { t: Date.now() };
    const s = await startServer({ now: () => new Date(clock.t) });
    try {
      const inv = invite(s.userDbFile, 'Ravi', () => new Date(clock.t));
      const token = cookieOf(await redeem(s, inv.token))!;
      const get = () => fetch(`${s.base}/api/me`, { headers: { cookie: `mz_session=${token}` } });
      const same = await get();
      expect(same.status).toBe(200);
      expect(same.headers.get('set-cookie')).toBeNull(); // not renewed within a day
      clock.t += 86_400_000 + 1000;
      const renewed = await get();
      expect(renewed.status).toBe(200);
      expect(cookieOf(renewed)).toBe(token); // the same token, a fresh Max-Age
      clock.t += 366 * 86_400_000;
      expect((await get()).status).toBe(401); // the browser would still send it; the server refuses
    } finally { await s.close(); }
  });

  it('rate limit: the 11th failure in a minute from one address is 429; another address still signs in; no address, no penalty', async () => {
    const s = await startServer();
    try {
      const flood = { 'x-forwarded-for': '203.0.113.7' };
      for (let i = 0; i < 10; i++) expect((await redeem(s, newToken(), flood)).status).toBe(410);
      const inv = invite(s.userDbFile);
      expect((await redeem(s, inv.token, flood)).status).toBe(429); // its own client is penalised, even with a valid token
      expect(s.logs).toContain('rate limited: redeem');
      expect((await redeem(s, inv.token, { 'x-forwarded-for': '198.51.100.2' })).status).toBe(200);
      for (let i = 0; i < 15; i++) expect((await redeem(s, newToken())).status).toBe(410); // no forwarded address
      const other = invite(s.userDbFile, 'Meera');
      expect((await redeem(s, other.token)).status).toBe(200);
      const data = await (await fetch(`${s.base}/api/data`, { headers: { cookie: s.cookie } })).json() as { server: unknown };
      expect(data.server).toBeNull(); // no server line configured in tests; the count rides on it when there is one
    } finally { await s.close(); }
  });
});

describe('redeem limiter (§9)', () => {
  it('counts failed sign-ins per day for Health, penalises one address for 15 minutes, and forgets old failures', async () => {
    const { RedeemLimiter } = await import('../src/music/auth.ts');
    const clock = { t: Date.parse('2026-12-10T09:00:00Z') };
    const l = new RedeemLimiter(() => new Date(clock.t));
    for (let i = 0; i < 9; i++) l.fail('a');
    clock.t += 61_000; // the nine fall out of the minute
    l.fail('a');
    expect(l.blocked('a')).toBe(false);
    for (let i = 0; i < 9; i++) l.fail('a');
    expect(l.blocked('a')).toBe(true);
    expect(l.blocked('b')).toBe(false);
    expect(l.blocked(null)).toBe(false);
    clock.t += 15 * 60_000;
    expect(l.blocked('a')).toBe(false);
    expect(l.failedSignInsToday()).toBe(19);
    clock.t += 86_400_000;
    expect(l.failedSignInsToday()).toBe(0);
  });
});

describe('owner rules (slice 4)', () => {
  /** Every key anywhere in a JSON value. */
  const keysDeep = (v: unknown, out = new Set<string>()): Set<string> => {
    if (Array.isArray(v)) for (const x of v) keysDeep(x, out);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); keysDeep(x, out); }
    return out;
  };

  it('a listener gets no Health data at any depth, a different catalog version, and a small poll; the owner is unchanged', async () => {
    const s = await startServer();
    try {
      const { cookie: listener, personId: listenerId } = seedPerson(s.userDbFile, 'listener');
      const owner = await (await fetch(`${s.base}/api/data`, { headers: { cookie: s.cookie } })).json() as Record<string, unknown> & { etag: string; languages: Record<string, unknown>[] };
      expect(owner).toHaveProperty('health');
      expect(owner).toHaveProperty('quota');
      expect(owner).toHaveProperty('problems');
      expect(owner.languages[0]).toHaveProperty('health');
      const res = await fetch(`${s.base}/api/data`, { headers: { cookie: listener } });
      const view = await res.json() as Record<string, unknown> & { etag: string };
      const keys = keysDeep(view);
      for (const k of ['health', 'quota', 'problems', 'server', 'funnel', 'exclusions', 'tracklists', 'mirror', 'weekly', 'corrections', 'overrules']) expect([k, keys.has(k)]).toEqual([k, false]);
      expect(view.languages).toBeTruthy();
      expect(view.etag).not.toBe(owner.etag);
      const poll = await fetch(`${s.base}/api/data?have=${view.etag}`, { headers: { cookie: listener } });
      const small = await poll.json() as Record<string, unknown>;
      expect(small.same).toBe(true);
      expect(keysDeep(small).has('server')).toBe(false);
      // the owner's version never answers a listener's poll, and the other way round
      expect(((await (await fetch(`${s.base}/api/data?have=${owner.etag}`, { headers: { cookie: listener } })).json()) as { same?: boolean }).same).toBeUndefined();
      expect(((await (await fetch(`${s.base}/api/data?have=${owner.etag}`, { headers: { cookie: s.cookie } })).json()) as { same?: boolean }).same).toBe(true);
    } finally { await s.close(); }
  });

  it('no request builds the catalog: one logged build; /api/data (pages from before P1) answers full and same from it, with Server-Timing (performance P0, P1)', async () => {
    const s = await startServer();
    try {
      const full = await fetch(`${s.base}/api/data`, { headers: { cookie: s.cookie } });
      const steps = (full.headers.get('server-timing') ?? '').split(', ').map((x) => x.split(';')[0]);
      for (const k of ['user', 'compress']) expect(steps).toContain(k);
      expect(steps).not.toContain('build');
      const { etag } = await full.json() as { etag: string };
      const same = await fetch(`${s.base}/api/data?have=${etag}`, { headers: { cookie: s.cookie } });
      expect(same.headers.get('server-timing')).toContain('user;dur=');
      const builds = s.logs.filter((l) => l.startsWith('dashboard: catalog built '));
      expect(builds).toHaveLength(1);
      expect(builds[0]).toMatch(/^dashboard: catalog built \(start\) in \d+ ms \(build \d+.*\) · main thread \d+ ms \(kit \d+, reconcile \d+\) · build: .* · owner \d+ KB → \d+ KB br/);
      const lines = s.logs.filter((l) => l.startsWith('dashboard: /api/data '));
      expect(lines[0]).toMatch(/^dashboard: \/api\/data owner full \d+ ms \(.*\) · \d+ KB → \d+ KB (br|gzip) \(a page from before P1\)/);
      expect(lines[1]).toMatch(/^dashboard: \/api\/data owner same \d+ ms/);
    } finally { await s.close(); }
  });

  it('a listener gets 403 on mood corrections and every admin route; the owner does not', async () => {
    const s = await startServer();
    try {
      const { cookie: listener, personId: listenerId } = seedPerson(s.userDbFile, 'listener');
      const call = (cookie: string, method: string, route: string, body?: unknown) =>
        fetch(`${s.base}${route}`, { method, headers: { 'content-type': 'application/json', origin: s.origin, cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
      const mood = { language: 'hindi', tmdbId: 7, songKey: '7|s', videoId: 'abcdefghijk', mood: 'party' };
      expect((await call(listener, 'POST', '/api/mood', mood)).status).toBe(403);
      expect((await call(listener, 'DELETE', '/api/mood', mood)).status).toBe(403);
      const uuid = '00000000-0000-4000-8000-000000000001';
      for (const [method, route, body] of [['GET', '/api/admin/people'], ['POST', '/api/admin/invites', { name: 'X' }], ['POST', `/api/admin/devices/${uuid}/remove`, {}],
        ['POST', `/api/admin/people/${uuid}/remove`, {}], ['POST', `/api/admin/invites/${uuid}/revoke`, {}]] as [string, string, unknown?][]) {
        expect([route, (await call(listener, method, route, body)).status]).toEqual([route, 403]);
      }
      expect((await call(s.cookie, 'POST', '/api/mood', mood)).status).toBe(200);
      expect((await call(s.cookie, 'GET', '/api/admin/people')).status).toBe(200);
      // listener data routes still work for a listener
      expect((await call(listener, 'POST', '/api/favorites', { language: 'hindi', tmdbId: 7, songKey: '7|s', videoId: 'abcdefghijk', as: listenerId })).status).toBe(200);
    } finally { await s.close(); }
  });

  it('People over HTTP: invite → redeem → listed; rename; remove device (401 at once); remove person; owner protected', async () => {
    const s = await startServer();
    try {
      const call = (method: string, route: string, body?: unknown, o: { origin?: string } = {}) =>
        fetch(`${s.base}${route}`, { method, headers: { 'content-type': 'application/json', origin: o.origin ?? s.origin, cookie: s.cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
      const created = await (await call('POST', '/api/admin/invites', { name: '  Amma ', role: 'owner' })).json() as { inviteId: string; link: string; expiresAt: string; person: { id: string; name: string } };
      expect(created.person.name).toBe('Amma');
      expect(created.link).toMatch(new RegExp(`^http://localhost:\\d+/i/[A-Za-z0-9_-]{43}$`));
      const token = created.link.split('/i/')[1]!;
      let list = await (await call('GET', '/api/admin/people')).json() as { you: { personId: string; deviceId: string }; people: { id: string; name: string; role: string; devices: { id: string; label: string }[]; invites: { id: string }[] }[] };
      expect(list.people.map((p) => [p.name, p.role, p.devices.length, p.invites.length])).toEqual([['Owner', 'owner', 1, 0], ['Amma', 'listener', 0, 1]]);
      expect(JSON.stringify(list)).not.toMatch(/token|hash/i);
      expect(list.people[0]!.devices[0]!.id).toBe(list.you.deviceId);

      const r = await fetch(`${s.base}/api/auth/redeem`, { method: 'POST', headers: { 'content-type': 'application/json', origin: s.origin }, body: JSON.stringify({ token }) });
      const amma = `mz_session=${/mz_session=([^;]+)/.exec(r.headers.get('set-cookie')!)![1]}`;
      expect((await fetch(`${s.base}/api/me`, { headers: { cookie: amma } })).status).toBe(200);
      list = await (await call('GET', '/api/admin/people')).json() as typeof list;
      const ammaP = list.people.find((p) => p.name === 'Amma')!;
      expect(ammaP.devices).toHaveLength(1);
      expect(ammaP.invites).toHaveLength(0);

      expect(await (await call('POST', `/api/admin/devices/${ammaP.devices[0]!.id}/rename`, { label: "Amma's phone" })).json()).toEqual({ label: "Amma's phone" });
      expect(await (await call('POST', `/api/admin/people/${ammaP.id}/rename`, { name: 'Amma K' })).json()).toEqual({ name: 'Amma K' });
      expect((await call('POST', `/api/admin/people/${ammaP.id}/rename`, { name: '' })).status).toBe(400);
      expect((await call('POST', `/api/admin/devices/${ammaP.devices[0]!.id}/remove`, {}, { origin: 'https://evil.example' })).status).toBe(403);

      // removing her device signs her out at once (the 60 s cache is cleared)
      expect((await call('POST', `/api/admin/devices/${ammaP.devices[0]!.id}/remove`, {})).status).toBe(200);
      expect((await fetch(`${s.base}/api/me`, { headers: { cookie: amma } })).status).toBe(401);

      // another link for her, then remove her: the open link is revoked
      const second = await (await call('POST', '/api/admin/invites', { personId: ammaP.id })).json() as { link: string; inviteId: string };
      expect((await call('POST', `/api/admin/people/${ammaP.id}/remove`, {})).status).toBe(200);
      const late = await fetch(`${s.base}/api/auth/redeem`, { method: 'POST', headers: { 'content-type': 'application/json', origin: s.origin }, body: JSON.stringify({ token: second.link.split('/i/')[1] }) });
      expect(late.status).toBe(410);

      // owner safety: not removable; the last device not removable; no second owner via any route
      const owner = list.people.find((p) => p.role === 'owner')!;
      expect((await call('POST', `/api/admin/people/${owner.id}/remove`, {})).status).toBe(409);
      expect((await call('POST', `/api/admin/devices/${owner.devices[0]!.id}/remove`, {})).status).toBe(409);
      expect((await fetch(`${s.base}/api/me`, { headers: { cookie: s.cookie } })).status).toBe(200);
      list = await (await call('GET', '/api/admin/people')).json() as typeof list;
      expect(list.people.filter((p) => p.role === 'owner')).toHaveLength(1);
      // a removed person stays listed for the admin view until their data is deleted (sharing-phase-6-admin-view.md §4.1)
      expect(list.people.map((p) => [p.name, !!(p as { removedAt?: string | null }).removedAt])).toEqual([['Owner', false], ['Amma K', true]]);

      // unknown or malformed IDs
      expect((await call('POST', '/api/admin/devices/not-a-uuid/remove', {})).status).toBe(404);
      expect((await call('POST', '/api/admin/devices/00000000-0000-4000-8000-000000000009/remove', {})).status).toBe(404);
      expect((await call('POST', '/api/admin/invites', { personId: '00000000-0000-4000-8000-000000000009' })).status).toBe(404);
      expect(s.logs.some((l) => l.startsWith('invite created: Amma'))).toBe(true);
      expect(s.logs.some((l) => l.startsWith('device removed: '))).toBe(true);
      expect(s.logs.some((l) => l.startsWith('person removed: Amma K'))).toBe(true);
    } finally { await s.close(); }
  });

  it('CLI recovery works after every owner device is gone', () => {
    const u = new UserStore(':memory:', { backupDir: null });
    const o = u.people.inviteOwner('Owner');
    const a = u.people.redeem(o.token, 'Laptop');
    if (!a.ok) throw new Error('redeem failed');
    u.db.prepare('UPDATE devices SET removed_at = ?').run(new Date().toISOString()); // e.g. after a restore
    const again = u.people.inviteOwner('Owner');
    const b = u.people.redeem(again.token, 'Laptop');
    expect(b.ok && b.person.id).toBe(o.person.id);
    u.close();
  });
});
