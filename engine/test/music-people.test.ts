import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanName, DAY_MS, deviceLabel, hashToken, newToken, PeopleError, TOKEN_RE } from '../src/music/people.ts';
import { USER_MIGRATIONS, UserStore } from '../src/music/user-store.ts';
import { buildFromExport, exportUserDb, readExportDir } from '../src/music/user-backup.ts';

// docs/11-music/sharing-phase-2-login.md §3 (data model, rules, backup) and §4 (tokens, sessions), slice 1.

const START = Date.parse('2026-12-10T09:00:00.000Z');
const tmps: string[] = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mz-people-')); tmps.push(d); return d; };
afterEach(() => { for (const d of tmps.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

/** A store on a test clock that the test moves forward. */
function store(file = ':memory:') {
  const clock = { t: START };
  const u = new UserStore(file, { backupDir: null, now: () => new Date(clock.t) });
  return { u, p: u.people, clock, advance: (ms: number) => { clock.t += ms; } };
}

describe('tokens and names', () => {
  it('tokens are 43 base64url characters, hashed as SHA-256 hex', () => {
    const t = newToken();
    expect(t).toMatch(TOKEN_RE);
    expect(newToken()).not.toBe(t);
    expect(hashToken(t)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('names are trimmed, 1–40 characters, without control characters', () => {
    expect(cleanName('  Ravi  ')).toBe('Ravi');
    expect(cleanName('a  b')).toBe('a b');
    expect(cleanName('')).toBeNull();
    expect(cleanName('   ')).toBeNull();
    expect(cleanName('x'.repeat(41))).toBeNull();
    expect(cleanName('x'.repeat(40))).toBe('x'.repeat(40));
    expect(cleanName('bad\u0007')).toBeNull();
    expect(cleanName(3)).toBeNull();
  });

  it('labels a device from its User-Agent', () => {
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36')).toBe('Android · Chrome');
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')).toBe('iPhone · Safari');
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0')).toBe('Windows · Edge');
    expect(deviceLabel(undefined)).toBe('Browser');
  });
});

describe('user store v4: migration', () => {
  it('v3 → v4 keeps listener data, makes the v3 copy, and creates the four tables', () => {
    const dir = tmp(), file = path.join(dir, 'user.db'), backups = path.join(dir, 'backups');
    const db = new DatabaseSync(file);
    db.exec('CREATE TABLE meta (schema_version INTEGER NOT NULL); INSERT INTO meta VALUES (3);');
    for (const m of USER_MIGRATIONS.slice(0, 3)) db.exec(m as string);
    db.prepare('INSERT INTO favorites VALUES (?,?,?,?,?)').run('hindi', 1, '1|a', 'va', '2026-12-01T00:00:00Z');
    db.close();
    const u = new UserStore(file, { backupDir: backups, now: () => new Date(START) });
    expect(u.of(u.people.owner()!.id).favorites().map((f) => f.songKey)).toEqual(['1|a']); // v5 made the owner
    const tables = (u.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name);
    expect(tables).toEqual(expect.arrayContaining(['people', 'devices', 'invites', 'pair_codes']));
    expect(u.people.list().map((x) => [x.name, x.role])).toEqual([['Owner', 'owner']]);
    u.close();
    expect(fs.readdirSync(backups)).toEqual(['user-v3-20261210T090000.db']);
  });
});

describe('people: the owner rule', () => {
  it('allows one owner; invite --owner again makes a new link for the same owner, never a second owner', () => {
    const { p } = store();
    const first = p.inviteOwner('Owner');
    expect(first.created).toBe(true);
    expect(first.person.role).toBe('owner');
    const again = p.inviteOwner('Someone else');
    expect(again.created).toBe(false);
    expect(again.person.id).toBe(first.person.id);
    expect(again.token).not.toBe(first.token);
    expect(() => p.createPerson('Second', 'owner')).toThrow(PeopleError);
    expect(p.list().filter((x) => x.role === 'owner')).toHaveLength(1);
  });

  it('the partial unique index refuses a second owner even past the store', () => {
    const { u, p } = store();
    p.createPerson('Owner', 'owner');
    expect(() => u.db.prepare("INSERT INTO people VALUES ('x', 'Two', 'owner', '2026', NULL)").run()).toThrow(/UNIQUE/);
  });

  it('the owner cannot be removed; their last device cannot be removed; another of theirs can', () => {
    const { p } = store();
    const o = p.inviteOwner('Owner');
    const a = p.redeem(o.token, 'Laptop');
    if (!a.ok) throw new Error('redeem failed');
    expect(() => p.removePerson(o.person.id)).toThrow(/owner cannot be removed/);
    expect(() => p.removeDevice(a.device.id)).toThrow(/last device/);
    const b = p.redeem(p.createInvite(o.person.id).token, 'Phone');
    if (!b.ok) throw new Error('redeem failed');
    expect(p.removeDevice(a.device.id).removedAt).not.toBeNull();
    expect(() => p.removeDevice(b.device.id)).toThrow(/last device/);
  });
});

describe('people: invites and redemption', () => {
  it('a valid link signs in once; a replay, a revoked or an expired link is refused with its reason', () => {
    const { p, advance } = store();
    const r = p.inviteNew('Ravi');
    const ok = p.redeem(r.token, 'Android · Chrome');
    expect(ok).toMatchObject({ ok: true, person: { name: 'Ravi', role: 'listener' }, device: { label: 'Android · Chrome', createdVia: 'invite' }, inviteId: r.invite.id });
    expect(p.redeem(r.token, 'x')).toEqual({ ok: false, reason: 'used', inviteId: r.invite.id });
    expect(p.redeem(newToken(), 'x')).toEqual({ ok: false, reason: 'unknown', inviteId: null });
    expect(p.redeem('not-a-token', 'x')).toEqual({ ok: false, reason: 'unknown', inviteId: null });

    const rv = p.createInvite(r.person.id);
    p.revokeInvite(rv.invite.id);
    expect(p.redeem(rv.token, 'x')).toMatchObject({ ok: false, reason: 'revoked' });

    const ex = p.createInvite(r.person.id);
    advance(7 * DAY_MS);
    expect(p.redeem(ex.token, 'x')).toMatchObject({ ok: false, reason: 'expired' });
  });

  it('a link for a removed person is refused, and removing a person signs out every device and revokes open links', () => {
    const { p } = store();
    p.inviteOwner('Owner');
    const r = p.inviteNew('Ravi');
    const a = p.redeem(r.token, 'Phone');
    if (!a.ok) throw new Error('redeem failed');
    const open = p.createInvite(r.person.id);
    p.removePerson(r.person.id);
    expect(p.session(hashToken(a.sessionToken))).toBeNull();
    expect(p.redeem(open.token, 'x')).toMatchObject({ ok: false, reason: 'revoked' });
    expect(p.list().map((x) => x.name)).toEqual(['Owner']);
    expect(() => p.createInvite(r.person.id)).toThrow(/removed/);
  });

  it('opening a link on a browser already signed in removes that browser’s old device first', () => {
    const { p } = store();
    const r = p.inviteNew('Ravi'), m = p.inviteNew('Meera');
    const a = p.redeem(r.token, 'Shared laptop');
    if (!a.ok) throw new Error('redeem failed');
    const b = p.redeem(m.token, 'Shared laptop', a.device.id);
    expect(b).toMatchObject({ ok: true, person: { name: 'Meera' }, replaced: a.device.id });
    expect(p.session(hashToken(a.sessionToken))).toBeNull();
  });

  it('stores only hashes: no token appears in the database', () => {
    const { u, p } = store();
    const r = p.inviteNew('Ravi');
    const a = p.redeem(r.token, 'Phone');
    if (!a.ok) throw new Error('redeem failed');
    const dump = JSON.stringify([u.db.prepare('SELECT * FROM invites').all(), u.db.prepare('SELECT * FROM devices').all()]);
    expect(dump).not.toContain(r.token);
    expect(dump).not.toContain(a.sessionToken);
    expect(dump).toContain(hashToken(a.sessionToken));
  });
});

describe('people: session lifetime (test clock)', () => {
  const signedIn = () => {
    const s = store();
    const r = s.p.inviteNew('Ravi');
    const a = s.p.redeem(r.token, 'Phone');
    if (!a.ok) throw new Error('redeem failed');
    return { ...s, hash: hashToken(a.sessionToken) };
  };
  /** One signed-in request, as the server makes it: look up, then touch. */
  const request = (s: ReturnType<typeof signedIn>) => {
    const found = s.p.session(s.hash);
    if (found) s.p.touch(found.device);
    return found;
  };

  it('continuous use for 400 days stays signed in, renewed about once a day', () => {
    const s = signedIn();
    let renewals = 0;
    for (let day = 1; day <= 400; day++) {
      s.advance(DAY_MS);
      const found = s.p.session(s.hash);
      expect(found).not.toBeNull();
      if (s.p.touch(found!.device).renewed) renewals++;
    }
    expect(renewals).toBe(400);
  });

  it('unused for 366 days: signed out, whatever the browser still holds', () => {
    const s = signedIn();
    s.advance(366 * DAY_MS);
    expect(request(s)).toBeNull();
  });

  it('activity alone never extends the expiry: many requests within a day do not renew', () => {
    const s = signedIn();
    const before = s.p.session(s.hash)!.device.expiresAt;
    for (let i = 0; i < 20; i++) { s.advance(60 * 60_000); request(s); } // 20 hours of use
    const d = s.p.session(s.hash)!.device;
    expect(d.expiresAt).toBe(before);
    expect(Date.parse(d.lastSeenAt)).toBe(START + 20 * 60 * 60_000);
    s.advance(5 * 60 * 60_000); // past a day since the last renewal
    request(s);
    expect(Date.parse(s.p.session(s.hash)!.device.expiresAt)).toBeGreaterThan(Date.parse(before));
  });

  it('last seen is written at most every 5 minutes', () => {
    const s = signedIn();
    s.advance(60_000);
    request(s);
    expect(Date.parse(s.p.session(s.hash)!.device.lastSeenAt)).toBe(START);
    s.advance(5 * 60_000);
    request(s);
    expect(Date.parse(s.p.session(s.hash)!.device.lastSeenAt)).toBe(START + 6 * 60_000);
  });

  it('a removed device is signed out at once', () => {
    const s = signedIn();
    s.p.removeDevice(s.p.session(s.hash)!.device.id);
    expect(request(s)).toBeNull();
  });
});

describe('people: renames, listing, housekeeping', () => {
  it('renames people and devices with validation', () => {
    const { p } = store();
    const r = p.inviteNew('Ravi');
    const a = p.redeem(r.token, 'Phone');
    if (!a.ok) throw new Error('redeem failed');
    expect(p.renamePerson(r.person.id, ' Ravi K ').name).toBe('Ravi K');
    expect(p.renameDevice(a.device.id, "Ravi's phone").label).toBe("Ravi's phone");
    expect(() => p.renameDevice(a.device.id, '')).toThrow(PeopleError);
    expect(() => p.renamePerson('00000000-0000-4000-8000-000000000000', 'x')).toThrow(/no such person/);
  });

  it('lists the owner first with live devices and open invites only', () => {
    const { p, advance } = store();
    const o = p.inviteOwner('Zed');
    p.redeem(o.token, 'Laptop');
    const amma = p.inviteNew('Amma');
    advance(60_000);
    const ravi = p.inviteNew('Ravi');
    p.redeem(amma.token, 'Phone');
    const l = p.list();
    expect(l.map((x) => [x.name, x.devices.length, x.invites.length])).toEqual([['Zed', 1, 0], ['Amma', 1, 0], ['Ravi', 0, 1]]);
    expect(l[2]!.invites[0]!.id).toBe(ravi.invite.id);
    advance(8 * DAY_MS);
    expect(p.list()[2]!.invites).toEqual([]);
  });

  it('deletes invites used or expired more than 30 days ago, and expired pair codes', () => {
    const { u, p, advance } = store();
    const r = p.inviteNew('Ravi');
    p.redeem(r.token, 'Phone');
    p.createInvite(r.person.id);
    u.db.prepare("INSERT INTO pair_codes VALUES ('c', 'p', ?, ?, NULL, NULL)").run(new Date(START).toISOString(), new Date(START + 600_000).toISOString());
    advance(20 * DAY_MS);
    expect(p.housekeeping()).toEqual({ invites: 0, pairCodes: 1 });
    advance(20 * DAY_MS);
    expect(p.housekeeping()).toEqual({ invites: 2, pairCodes: 0 });
  });
});

describe('backup with people (§3, Codex review §16.1)', () => {
  it('export → restore → start → invite --owner → redeem: four tables, devices signed out, no secrets in the export', () => {
    const dir = tmp(), file = path.join(dir, 'user.db'), out = path.join(dir, 'export');
    const s = store(file);
    const o = s.p.inviteOwner('Owner');
    const od = s.p.redeem(o.token, 'Laptop');
    const ravi = s.p.inviteNew('Ravi');
    const rd1 = s.p.redeem(ravi.token, 'Phone');
    const rd2 = s.p.redeem(s.p.createInvite(ravi.person.id).token, 'Tablet');
    const open = s.p.createInvite(ravi.person.id);
    if (!od.ok || !rd1.ok || !rd2.ok) throw new Error('redeem failed');
    s.u.close();

    exportUserDb(file, out);
    const files = fs.readdirSync(out).sort();
    expect(files).toEqual(expect.arrayContaining(['schema.sql', 'people.sql', 'devices.sql']));
    expect(files).not.toContain('invites.sql');
    expect(files).not.toContain('pair_codes.sql');
    const text = files.map((f) => fs.readFileSync(path.join(out, f), 'utf8')).join('\n');
    for (const secret of [o.token, ravi.token, open.token, od.sessionToken, rd1.sessionToken, rd2.sessionToken]) {
      expect(text).not.toContain(secret);
      expect(text).not.toContain(hashToken(secret));
    }
    expect(text).toContain('CREATE TABLE invites');
    expect(text).toContain('CREATE TABLE pair_codes');
    expect(text).toContain(`'signed-out:${od.device.id}'`);
    // stable from day to day
    const devicesBefore = fs.readFileSync(path.join(out, 'devices.sql'), 'utf8');
    exportUserDb(file, out);
    expect(fs.readFileSync(path.join(out, 'devices.sql'), 'utf8')).toBe(devicesBefore);

    const restored = path.join(dir, 'restored.db');
    buildFromExport(readExportDir(out), restored, '2026-12-11T00:00:00.000Z');
    const r = store(restored);
    const tables = (r.u.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((x) => x.name);
    expect(tables).toEqual(expect.arrayContaining(['people', 'devices', 'invites', 'pair_codes']));
    expect(r.u.db.prepare('SELECT COUNT(*) AS n FROM devices WHERE removed_at IS NULL').get()).toEqual({ n: 0 });
    expect(r.u.db.prepare('SELECT COUNT(*) AS n FROM devices').get()).toEqual({ n: 3 });
    expect(r.p.session(hashToken(od.sessionToken))).toBeNull();
    expect(r.p.list().map((x) => [x.name, x.devices.length])).toEqual([['Owner', 0], ['Ravi', 0]]);

    const again = r.p.inviteOwner('ignored');
    expect(again.created).toBe(false);
    expect(again.person.id).toBe(o.person.id);
    const back = r.p.redeem(again.token, 'Laptop');
    expect(back.ok).toBe(true);
    if (back.ok) expect(r.p.session(hashToken(back.sessionToken))?.person.role).toBe('owner');
    r.u.close();
  });
});
