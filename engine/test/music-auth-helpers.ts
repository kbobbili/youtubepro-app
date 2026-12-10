import { UserStore, type PersonData } from '../src/music/user-store.ts';

/**
 * Signs a test in (sharing-phase-2-login.md §2.3): opens `user.db`, makes a person of `role` with a redeemed invite, and
 * returns the Cookie header value. Run before the server starts, or while it runs (SQLite handles both writers).
 */
export function seedSession(userDbFile: string, role: 'owner' | 'listener' = 'owner', name = role === 'owner' ? 'Owner' : 'Listener'): string {
  return seedPerson(userDbFile, role, name).cookie;
}

/** As `seedSession`, with the person's ID: listener writes must name it as `as` (sharing-phase-3-per-person.md §5.1). */
export function seedPerson(userDbFile: string, role: 'owner' | 'listener' = 'owner', name = role === 'owner' ? 'Owner' : 'Listener'): { cookie: string; personId: string; deviceId: string } {
  const u = new UserStore(userDbFile, { backupDir: null });
  try {
    const inv = role === 'owner' ? u.people.inviteOwner(name) : u.people.inviteNew(name);
    const r = u.people.redeem(inv.token, 'Test browser');
    if (!r.ok) throw new Error(`seed redeem failed: ${r.reason}`);
    return { cookie: `mz_session=${r.sessionToken}`, personId: r.person.id, deviceId: r.device.id };
  } finally {
    u.close();
  }
}

/**
 * A person on an open store and their listener data (sharing-phase-3-per-person.md §4): the owner by default (made if
 * missing), or a new listener.
 */
export function personOf(u: UserStore, role: 'owner' | 'listener' = 'owner', name = role === 'owner' ? 'Owner' : 'Listener'): PersonData {
  const p = role === 'owner' ? (u.people.owner() ?? u.people.createPerson(name, 'owner')) : u.people.createPerson(name, 'listener');
  return u.of(p.id);
}
