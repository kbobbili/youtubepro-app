import type { Session } from './auth.ts';
import { cleanName, PeopleError, type People, type PersonEntry } from './people.ts';

/**
 * Owner-only server rules (docs/11-music/sharing-phase-2-login.md §5.3, §6): which routes only the owner may use, the
 * listener view of /api/data, and the People endpoints under /api/admin/. Hiding things in the page is tidiness; these
 * are the protection.
 */

/** Routes a listener gets 403 on. */
export function isOwnerOnly(pathname: string): boolean {
  return pathname === '/api/mood' || pathname.startsWith('/api/admin/');
}

/** Top-level /api/data fields only the owner gets (§6.1), and the per-language one. */
export const OWNER_ONLY_FIELDS = ['health', 'quota', 'problems', 'server'] as const;
export const OWNER_ONLY_LANGUAGE_FIELDS = ['health'] as const;

/** /api/data as a listener gets it: no Health, quota, problems, per-language health or server line (§6.1). */
export function listenerView<T extends { languages: object[] }>(data: T): Omit<T, (typeof OWNER_ONLY_FIELDS)[number]> {
  const out: Record<string, unknown> = { ...data };
  for (const k of OWNER_ONLY_FIELDS) delete out[k];
  out.languages = data.languages.map((L) => {
    const l: Record<string, unknown> = { ...L };
    for (const k of OWNER_ONLY_LANGUAGE_FIELDS) delete l[k];
    return l;
  });
  return out as Omit<T, (typeof OWNER_ONLY_FIELDS)[number]>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** People as the People page reads them (§5.3): never a token or hash. */
export function peopleJson(list: PersonEntry[], me: Session) {
  return {
    you: { personId: me.person.id, deviceId: me.device.id },
    people: list.map((p) => ({
      id: p.id, name: p.name, role: p.role, createdAt: p.createdAt,
      devices: p.devices.map((d) => ({ id: d.id, label: d.label, createdVia: d.createdVia, createdAt: d.createdAt, lastSeenAt: d.lastSeenAt })),
      invites: p.invites.map((i) => ({ id: i.id, createdAt: i.createdAt, expiresAt: i.expiresAt })),
    })),
  };
}

export type AdminAnswer = { status: number; body: unknown; changed?: boolean };

/**
 * One /api/admin/ request, after the session, owner and write checks. `changed`: something that a cached session may
 * depend on changed (a removal or rename), so the server clears its session cache.
 */
export function adminRequest(o: {
  method: string; pathname: string; body: Record<string, unknown>; me: Session; people: People; linkOrigin: string; log: (line: string) => void;
}): AdminAnswer {
  const { method, pathname, body, me, people, log } = o;
  const who = `by ${me.person.name}`;
  try {
    if (pathname === '/api/admin/people') {
      if (method !== 'GET') return { status: 405, body: { error: 'method not allowed' } };
      return { status: 200, body: peopleJson(people.list(), me) };
    }
    if (method !== 'POST') return { status: 405, body: { error: 'method not allowed' } };
    if (pathname === '/api/admin/invites') {
      let made;
      if (typeof body.personId === 'string') {
        if (!UUID.test(body.personId)) return { status: 404, body: { error: 'no such person' } };
        const inv = people.createInvite(body.personId);
        made = { ...inv, person: people.person(body.personId)! };
      } else {
        const name = cleanName(body.name);
        if (!name) return { status: 400, body: { error: 'a name is 1–40 characters' } };
        made = people.inviteNew(name);
      }
      log(`invite created: ${made.person.name} (invite ${made.invite.id}) ${who}`);
      return { status: 200, body: { inviteId: made.invite.id, link: `${o.linkOrigin}/i/${made.token}`, expiresAt: made.invite.expiresAt, person: { id: made.person.id, name: made.person.name } } };
    }
    const m = /^\/api\/admin\/(invites|devices|people)\/([^/]+)\/(revoke|remove|rename)$/.exec(pathname);
    if (!m) return { status: 404, body: { error: 'not found' } };
    const [, kind, id, action] = m as unknown as [string, string, string, string];
    if (!UUID.test(id)) return { status: 404, body: { error: 'not found' } };
    if (kind === 'invites' && action === 'revoke') {
      people.revokeInvite(id);
      log(`invite revoked: invite ${id} ${who}`);
      return { status: 200, body: { ok: true } };
    }
    if (kind === 'devices' && action === 'remove') {
      const d = people.removeDevice(id);
      log(`device removed: ${d.label} (device ${id}) ${who}`);
      return { status: 200, body: { ok: true }, changed: true };
    }
    if (kind === 'devices' && action === 'rename') {
      const d = people.renameDevice(id, String(body.label ?? ''));
      log(`device renamed: device ${id} → ${d.label} ${who}`);
      return { status: 200, body: { label: d.label }, changed: true };
    }
    if (kind === 'people' && action === 'rename') {
      const p = people.renamePerson(id, String(body.name ?? ''));
      log(`person renamed: ${id} → ${p.name} ${who}`);
      return { status: 200, body: { name: p.name }, changed: true };
    }
    if (kind === 'people' && action === 'remove') {
      const p = people.removePerson(id);
      log(`person removed: ${p.name} (${id}) ${who}`);
      return { status: 200, body: { ok: true }, changed: true };
    }
    return { status: 404, body: { error: 'not found' } };
  } catch (err) {
    if (err instanceof PeopleError) return { status: err.status, body: { error: err.message, code: err.code } };
    throw err;
  }
}
