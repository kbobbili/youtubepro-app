import { UserStore } from '../src/music/user-store.ts';

/**
 * Signs a test in (sharing-phase-2-login.md §2.3): opens `user.db`, makes a person of `role` with a redeemed invite, and
 * returns the Cookie header value. Run before the server starts, or while it runs (SQLite handles both writers).
 */
export function seedSession(userDbFile: string, role: 'owner' | 'listener' = 'owner', name = role === 'owner' ? 'Owner' : 'Listener'): string {
  const u = new UserStore(userDbFile, { backupDir: null });
  try {
    const inv = role === 'owner' ? u.people.inviteOwner(name) : u.people.inviteNew(name);
    const r = u.people.redeem(inv.token, 'Test browser');
    if (!r.ok) throw new Error(`seed redeem failed: ${r.reason}`);
    return `mz_session=${r.sessionToken}`;
  } finally {
    u.close();
  }
}
