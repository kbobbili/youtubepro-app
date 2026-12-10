import type { Session } from './auth.ts';
import { cleanName, DAY_MS, PeopleError, type PersonEntry } from './people.ts';
import { PLAYS_KEPT_DAYS, PLAYS_SENT_DAYS, type AdminPlayRef, type UserStore } from './user-store.ts';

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

export type PersonActivitySummary = { recent: AdminPlayRef[]; last: AdminPlayRef[] };

/**
 * People as the People page reads them (§5.3): never a token or hash. `activity` (sharing-phase-6-admin-view.md §4.1):
 * per person, the plays of the last 8 days and their newest 10, each with the song's identity so the page can leave
 * out songs gone from the catalog; empty lists for someone with none.
 */
export function peopleJson(list: PersonEntry[], me: Session, activity: Map<string, PersonActivitySummary> = new Map()) {
  return {
    you: { personId: me.person.id, deviceId: me.device.id },
    people: list.map((p) => ({
      id: p.id, name: p.name, role: p.role, createdAt: p.createdAt, removedAt: p.removedAt,
      devices: p.devices.map((d) => ({ id: d.id, label: d.label, createdVia: d.createdVia, createdAt: d.createdAt, lastSeenAt: d.lastSeenAt })),
      invites: p.invites.map((i) => ({ id: i.id, createdAt: i.createdAt, expiresAt: i.expiresAt })),
      activity: activity.get(p.id) ?? { recent: [], last: [] },
    })),
  };
}

export type AdminAnswer = { status: number; body: unknown; changed?: boolean };

/**
 * One /api/admin/ request, after the session, owner and write checks. `changed`: something that a cached session may
 * depend on changed (a removal or rename), so the server clears its session cache.
 */
export function adminRequest(o: {
  method: string; pathname: string; body: Record<string, unknown>; me: Session; user: UserStore; linkOrigin: string; log: (line: string) => void;
  /** The server's clock: the 8-day and 90-day windows of the admin reads. */
  now: Date;
}): AdminAnswer {
  const { method, pathname, body, me, user, log } = o;
  const people = user.people;
  const who = `by ${me.person.name}`;
  const ago = (days: number) => new Date(o.now.getTime() - days * DAY_MS).toISOString();
  try {
    if (pathname === '/api/admin/people') {
      if (method !== 'GET') return { status: 405, body: { error: 'method not allowed' } };
      // Live people, then every removed person not yet deleted (sharing-phase-6-admin-view.md §4.1).
      const summary = user.admin.summary(ago(PLAYS_SENT_DAYS), ago(PLAYS_KEPT_DAYS));
      return { status: 200, body: peopleJson([...people.list(), ...people.listRemoved()], me, summary) };
    }
    const act = /^\/api\/admin\/people\/([^/]+)\/activity$/.exec(pathname);
    if (act) {
      // A person's page (§4.2): their plays over 90 days in every language, favorites, every device (removed ones too).
      if (method !== 'GET') return { status: 405, body: { error: 'method not allowed' } };
      const id = act[1]!;
      const p = UUID.test(id) ? people.person(id) : null;
      if (!p) return { status: 404, body: { error: 'no such person' } };
      return { status: 200, body: { person: { id: p.id, name: p.name, role: p.role, createdAt: p.createdAt, removedAt: p.removedAt }, ...user.admin.activity(id, ago(PLAYS_KEPT_DAYS)) } };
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
    const m = /^\/api\/admin\/(invites|devices|people)\/([^/]+)\/(revoke|remove|rename|delete)$/.exec(pathname);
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
    if (kind === 'people' && action === 'delete') {
      // A removed listener's data, outright (§4.3). Copies made before this stay in backups (accepted).
      const d = user.admin.deletePerson(id);
      const counts = Object.entries(d.counts).map(([t, n]) => `${t} ${n}`).join(', ');
      log(`person deleted: ${d.name} (${id}) ${who}; rows: ${counts}`);
      return { status: 200, body: { ok: true } };
    }
    return { status: 404, body: { error: 'not found' } };
  } catch (err) {
    if (err instanceof PeopleError) return { status: err.status, body: { error: err.message, code: err.code } };
    throw err;
  }
}
