import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

/**
 * People, devices and invites (docs/11-music/sharing-phase-2-login.md §3–§4): who may use Muzic, on which browsers.
 * Lives in `user.db` (migration v4, `USER_MIGRATIONS`). Secrets are stored only as SHA-256 hashes: a copy of the
 * database cannot sign anyone in. Every time comes from the injected clock, so tests can run a year in a second.
 */

export const DAY_MS = 86_400_000;
/** An invite link lives 7 days and signs in one device (§4). */
export const INVITE_DAYS = 7;
/** A session lives a year from its last renewal (§4). */
export const SESSION_DAYS = 365;
/** A session is renewed (new expiry, cookie sent again) at most once a day. */
export const RENEW_EVERY_MS = DAY_MS;
/** `last_seen_at` is written at most every 5 minutes. */
export const SEEN_EVERY_MS = 5 * 60_000;
/** Used or expired invites are deleted this long after (§3 housekeeping). */
export const INVITES_KEPT_DAYS = 30;

export type Role = 'owner' | 'listener';

export interface Person { id: string; name: string; role: Role; createdAt: string; removedAt: string | null }
export interface Device {
  id: string; personId: string; label: string; createdVia: 'invite' | 'pair';
  createdAt: string; lastSeenAt: string; renewedAt: string; expiresAt: string; removedAt: string | null;
}
export interface Invite { id: string; personId: string; createdAt: string; expiresAt: string; usedAt: string | null; usedDevice: string | null; revokedAt: string | null }

/** A refused change, with the HTTP status the server answers. */
export class PeopleError extends Error {
  constructor(readonly code: 'not_found' | 'owner_exists' | 'owner_protected' | 'last_owner_device' | 'removed' | 'not_removed' | 'bad_name' | 'bad_label', readonly status: number, message: string) {
    super(message);
  }
}

/** 32 random bytes, base64url (43 characters): an invite or session token. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}
/** How a token is stored and looked up: SHA-256, hex. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
/** A token as the server accepts it: exactly the 43 base64url characters `newToken` makes. */
export const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** A person's name or a device label: trimmed, 1–40 characters, no control characters (§5.4); null when not valid. */
export function cleanName(x: unknown): string | null {
  if (typeof x !== 'string') return null;
  const s = x.trim().replace(/\s+/g, ' ');
  if (!s || [...s].length > 40 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(s)) return null;
  return s;
}

/** "Android · Chrome", "iPhone · Safari", "Windows · Edge": a starting label from the User-Agent, renamed later if wanted. */
export function deviceLabel(ua: string | undefined): string {
  const u = ua ?? '';
  const os = /Android/i.test(u) ? 'Android' : /iPhone/i.test(u) ? 'iPhone' : /iPad/i.test(u) ? 'iPad' : /CrOS/i.test(u) ? 'Chromebook'
    : /Windows/i.test(u) ? 'Windows' : /Mac OS X|Macintosh/i.test(u) ? 'Mac' : /Linux/i.test(u) ? 'Linux' : '';
  const browser = /Edg\//.test(u) ? 'Edge' : /OPR\//.test(u) ? 'Opera' : /SamsungBrowser/.test(u) ? 'Samsung Internet' : /Firefox\/|FxiOS/.test(u) ? 'Firefox'
    : /Chrome\/|CriOS/.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : '';
  return [os, browser].filter(Boolean).join(' · ') || 'Browser';
}

type PersonRow = { person_id: string; name: string; role: Role; created_at: string; removed_at: string | null };
type DeviceRow = { device_id: string; person_id: string; label: string; created_via: 'invite' | 'pair'; created_at: string; last_seen_at: string; renewed_at: string; expires_at: string; removed_at: string | null };
type InviteRow = { invite_id: string; person_id: string; created_at: string; expires_at: string; used_at: string | null; used_device: string | null; revoked_at: string | null };
const person = (r: PersonRow): Person => ({ id: r.person_id, name: r.name, role: r.role, createdAt: r.created_at, removedAt: r.removed_at });
const device = (r: DeviceRow): Device => ({
  id: r.device_id, personId: r.person_id, label: r.label, createdVia: r.created_via, createdAt: r.created_at,
  lastSeenAt: r.last_seen_at, renewedAt: r.renewed_at, expiresAt: r.expires_at, removedAt: r.removed_at,
});
const invite = (r: InviteRow): Invite => ({ id: r.invite_id, personId: r.person_id, createdAt: r.created_at, expiresAt: r.expires_at, usedAt: r.used_at, usedDevice: r.used_device, revokedAt: r.revoked_at });

/** Why a redemption failed. The server answers the same `410` for all of them (§5.1); the log names the reason. */
export type RedeemFailure = 'unknown' | 'used' | 'expired' | 'revoked' | 'person_removed';
export type RedeemResult =
  | { ok: true; person: Person; device: Device; sessionToken: string; inviteId: string; replaced: string | null }
  | { ok: false; reason: RedeemFailure; inviteId: string | null };

/** A person as People lists them: live devices, newest seen first, and open invites. */
export interface PersonEntry extends Person { devices: Device[]; invites: Invite[] }

export class People {
  constructor(private readonly db: DatabaseSync, private readonly clock: () => Date = () => new Date()) {}

  private now(): Date { return this.clock(); }
  private iso(offsetMs = 0): string { return new Date(this.now().getTime() + offsetMs).toISOString(); }

  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  // ---- People ----------------------------------------------------------------------------------------------------

  person(id: string): Person | null {
    const r = this.db.prepare('SELECT * FROM people WHERE person_id = ?').get(id) as PersonRow | undefined;
    return r ? person(r) : null;
  }

  /** The owner who is not removed, if any. */
  owner(): Person | null {
    const r = this.db.prepare("SELECT * FROM people WHERE role = 'owner' AND removed_at IS NULL").get() as PersonRow | undefined;
    return r ? person(r) : null;
  }

  /** A new person. A second owner is refused (also by the partial unique index). */
  createPerson(name: string, role: Role): Person {
    const n = cleanName(name);
    if (!n) throw new PeopleError('bad_name', 400, 'a name is 1–40 characters');
    if (role === 'owner' && this.owner()) throw new PeopleError('owner_exists', 409, 'there is already an owner');
    const p: Person = { id: randomUUID(), name: n, role, createdAt: this.iso(), removedAt: null };
    this.db.prepare('INSERT INTO people (person_id, name, role, created_at) VALUES (?,?,?,?)').run(p.id, p.name, p.role, p.createdAt);
    return p;
  }

  renamePerson(id: string, name: string): Person {
    const n = cleanName(name);
    if (!n) throw new PeopleError('bad_name', 400, 'a name is 1–40 characters');
    const p = this.livePerson(id);
    this.db.prepare('UPDATE people SET name = ? WHERE person_id = ?').run(n, id);
    return { ...p, name: n };
  }

  /** Removes a listener: the person, every device and every open invite, in one transaction. The owner is refused. */
  removePerson(id: string): Person {
    return this.tx(() => {
      const p = this.livePerson(id);
      if (p.role === 'owner') throw new PeopleError('owner_protected', 409, 'the owner cannot be removed');
      const at = this.iso();
      this.db.prepare('UPDATE people SET removed_at = ? WHERE person_id = ?').run(at, id);
      this.db.prepare('UPDATE devices SET removed_at = ? WHERE person_id = ? AND removed_at IS NULL').run(at, id);
      this.db.prepare('UPDATE invites SET revoked_at = ? WHERE person_id = ? AND used_at IS NULL AND revoked_at IS NULL').run(at, id);
      return { ...p, removedAt: at };
    });
  }

  private livePerson(id: string): Person {
    const p = this.person(id);
    if (!p) throw new PeopleError('not_found', 404, 'no such person');
    if (p.removedAt) throw new PeopleError('removed', 409, 'that person was removed');
    return p;
  }

  // ---- Invites ---------------------------------------------------------------------------------------------------

  /** A new one-time link for a person who is not removed. The token is returned once and never stored. */
  createInvite(personId: string): { invite: Invite; token: string } {
    this.livePerson(personId);
    const token = newToken();
    const inv: Invite = { id: randomUUID(), personId, createdAt: this.iso(), expiresAt: this.iso(INVITE_DAYS * DAY_MS), usedAt: null, usedDevice: null, revokedAt: null };
    this.db.prepare('INSERT INTO invites (invite_id, token_hash, person_id, created_at, expires_at) VALUES (?,?,?,?,?)')
      .run(inv.id, hashToken(token), personId, inv.createdAt, inv.expiresAt);
    return { invite: inv, token };
  }

  /** A new person and their first link (People ▸ Invite, `pnpm music invite --name`). */
  inviteNew(name: string): { person: Person; invite: Invite; token: string } {
    return this.tx(() => {
      const p = this.createPerson(name, 'listener');
      return { person: p, ...this.createInvite(p.id) };
    });
  }

  /**
   * `pnpm music invite --owner` (§8): the first run creates the owner; later runs make a new link for the existing owner
   * (recovery after losing every device). Never a second owner: `name` is ignored once an owner exists.
   */
  inviteOwner(name: string): { person: Person; invite: Invite; token: string; created: boolean } {
    return this.tx(() => {
      const existing = this.owner();
      const p = existing ?? this.createPerson(name, 'owner');
      return { person: p, ...this.createInvite(p.id), created: !existing };
    });
  }

  revokeInvite(id: string): Invite {
    const r = this.db.prepare('SELECT * FROM invites WHERE invite_id = ?').get(id) as InviteRow | undefined;
    if (!r) throw new PeopleError('not_found', 404, 'no such invite');
    if (r.used_at || r.revoked_at) return invite(r);
    const at = this.iso();
    this.db.prepare('UPDATE invites SET revoked_at = ? WHERE invite_id = ?').run(at, id);
    return { ...invite(r), revokedAt: at };
  }

  /**
   * Signs a browser in with an invite token (§2.2), in one transaction: the invite must exist, be unused, unexpired and
   * not revoked, and its person not removed. Makes a device and its session, marks the invite used. `replaceDevice`:
   * the browser's current device (already signed in as someone), removed first (§7.2).
   */
  redeem(token: string, label: string, replaceDevice: string | null = null): RedeemResult {
    if (!TOKEN_RE.test(token)) return { ok: false, reason: 'unknown', inviteId: null };
    return this.tx((): RedeemResult => {
      const r = this.db.prepare('SELECT * FROM invites WHERE token_hash = ?').get(hashToken(token)) as InviteRow | undefined;
      if (!r) return { ok: false, reason: 'unknown', inviteId: null };
      const now = this.iso();
      if (r.used_at) return { ok: false, reason: 'used', inviteId: r.invite_id };
      if (r.revoked_at) return { ok: false, reason: 'revoked', inviteId: r.invite_id };
      if (r.expires_at <= now) return { ok: false, reason: 'expired', inviteId: r.invite_id };
      const p = this.person(r.person_id);
      if (!p || p.removedAt) return { ok: false, reason: 'person_removed', inviteId: r.invite_id };
      let replaced: string | null = null;
      if (replaceDevice && Number(this.db.prepare('UPDATE devices SET removed_at = ? WHERE device_id = ? AND removed_at IS NULL').run(now, replaceDevice).changes)) replaced = replaceDevice;
      const sessionToken = newToken();
      const d: Device = {
        id: randomUUID(), personId: p.id, label: cleanName(label) ?? 'Browser', createdVia: 'invite', createdAt: now,
        lastSeenAt: now, renewedAt: now, expiresAt: this.iso(SESSION_DAYS * DAY_MS), removedAt: null,
      };
      this.db.prepare('INSERT INTO devices (device_id, person_id, token_hash, label, created_via, created_at, last_seen_at, renewed_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(d.id, d.personId, hashToken(sessionToken), d.label, d.createdVia, d.createdAt, d.lastSeenAt, d.renewedAt, d.expiresAt);
      this.db.prepare('UPDATE invites SET used_at = ?, used_device = ? WHERE invite_id = ?').run(now, d.id, r.invite_id);
      return { ok: true, person: p, device: d, sessionToken, inviteId: r.invite_id, replaced };
    });
  }

  // ---- Sessions --------------------------------------------------------------------------------------------------

  /**
   * The device and person a session token hash belongs to, or null when unknown, removed (device or person) or past its
   * server-side expiry (§4: whatever the browser still holds).
   */
  session(tokenHash: string): { person: Person; device: Device } | null {
    const r = this.db.prepare(
      `SELECT d.*, p.name, p.role, p.created_at AS p_created_at, p.removed_at AS p_removed_at
       FROM devices d JOIN people p ON p.person_id = d.person_id WHERE d.token_hash = ?`,
    ).get(tokenHash) as (DeviceRow & { name: string; role: Role; p_created_at: string; p_removed_at: string | null }) | undefined;
    if (!r || r.removed_at || r.p_removed_at || r.expires_at <= this.iso()) return null;
    return {
      device: device(r),
      person: { id: r.person_id, name: r.name, role: r.role, createdAt: r.p_created_at, removedAt: null },
    };
  }

  /**
   * A signed-in request (§4): `last_seen_at` at most every 5 minutes; if the last renewal is over a day old, renew
   * (`renewed_at` = now, `expires_at` = now + a year) and say so, so the server sends the cookie again. Activity alone
   * never moves `expires_at`.
   */
  touch(d: Pick<Device, 'id' | 'lastSeenAt' | 'renewedAt'>): { lastSeenAt: string; renewedAt: string; expiresAt: string | null; renewed: boolean } {
    const nowMs = this.now().getTime(), now = this.iso();
    const renew = nowMs - Date.parse(d.renewedAt) >= RENEW_EVERY_MS;
    const seen = nowMs - Date.parse(d.lastSeenAt) >= SEEN_EVERY_MS;
    if (renew) {
      const expiresAt = this.iso(SESSION_DAYS * DAY_MS);
      this.db.prepare('UPDATE devices SET last_seen_at = ?, renewed_at = ?, expires_at = ? WHERE device_id = ? AND removed_at IS NULL').run(now, now, expiresAt, d.id);
      return { lastSeenAt: now, renewedAt: now, expiresAt, renewed: true };
    }
    if (seen) this.db.prepare('UPDATE devices SET last_seen_at = ? WHERE device_id = ? AND removed_at IS NULL').run(now, d.id);
    return { lastSeenAt: seen ? now : d.lastSeenAt, renewedAt: d.renewedAt, expiresAt: null, renewed: false };
  }

  // ---- Devices ---------------------------------------------------------------------------------------------------

  device(id: string): Device | null {
    const r = this.db.prepare('SELECT * FROM devices WHERE device_id = ?').get(id) as DeviceRow | undefined;
    return r ? device(r) : null;
  }

  /** The person's devices that are signed in (not removed, not expired). */
  liveDevices(personId: string): Device[] {
    return (this.db.prepare('SELECT * FROM devices WHERE person_id = ? AND removed_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC, device_id').all(personId, this.iso()) as DeviceRow[]).map(device);
  }

  /** Signs a device out. The owner's last signed-in device is refused (§3), so the owner cannot lock themselves out from the app. */
  removeDevice(id: string): Device {
    return this.tx(() => {
      const d = this.device(id);
      if (!d) throw new PeopleError('not_found', 404, 'no such device');
      if (d.removedAt) return d;
      const p = this.person(d.personId)!;
      if (p.role === 'owner' && !p.removedAt && this.liveDevices(p.id).every((x) => x.id === id)) {
        throw new PeopleError('last_owner_device', 409, "the owner's last device cannot be removed");
      }
      const at = this.iso();
      this.db.prepare('UPDATE devices SET removed_at = ? WHERE device_id = ?').run(at, id);
      return { ...d, removedAt: at };
    });
  }

  renameDevice(id: string, label: string): Device {
    const l = cleanName(label);
    if (!l) throw new PeopleError('bad_label', 400, 'a label is 1–40 characters');
    const d = this.device(id);
    if (!d || d.removedAt) throw new PeopleError('not_found', 404, 'no such device');
    this.db.prepare('UPDATE devices SET label = ? WHERE device_id = ?').run(l, id);
    return { ...d, label: l };
  }

  // ---- Listing and housekeeping ----------------------------------------------------------------------------------

  /**
   * Removed people not yet deleted (sharing-phase-6-admin-view.md §4.1), most recently removed first, with no devices
   * or invites: every one stays listed until the owner deletes their data, whatever data they have left.
   */
  listRemoved(): PersonEntry[] {
    return (this.db.prepare('SELECT * FROM people WHERE removed_at IS NOT NULL ORDER BY removed_at DESC, name COLLATE NOCASE').all() as PersonRow[])
      .map((r) => ({ ...person(r), devices: [], invites: [] }));
  }

  /** People not removed, owner first then by name, each with live devices and open invites (unused, unrevoked, unexpired). */
  list(): PersonEntry[] {
    const now = this.iso();
    const people = (this.db.prepare("SELECT * FROM people WHERE removed_at IS NULL ORDER BY role = 'owner' DESC, name COLLATE NOCASE, created_at").all() as PersonRow[]).map(person);
    const invites = (this.db.prepare('SELECT * FROM invites WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC').all(now) as InviteRow[]).map(invite);
    return people.map((p) => ({ ...p, devices: this.liveDevices(p.id), invites: invites.filter((i) => i.personId === p.id) }));
  }

  /** At start and daily (§3): invites used or expired more than 30 days ago, and pair codes past expiry, are deleted. */
  housekeeping(): { invites: number; pairCodes: number } {
    const cutoff = this.iso(-INVITES_KEPT_DAYS * DAY_MS), now = this.iso();
    const invites = Number(this.db.prepare('DELETE FROM invites WHERE (used_at IS NOT NULL AND used_at < ?) OR (used_at IS NULL AND expires_at < ?)').run(cutoff, cutoff).changes);
    const pairCodes = Number(this.db.prepare('DELETE FROM pair_codes WHERE expires_at < ?').run(now).changes);
    return { invites, pairCodes };
  }
}
