/**
 * A browser that changes person (sharing-phase-3-per-person.md §6): someone opens another person's invite link in it.
 * Everything a person owns on the device names them, so a tab still open as the old person never mixes with the new.
 */
export const LEGACY_QUEUE = 'mc.queue';
/** The saved queue's key: one per person on this device. */
export const queueKeyOf = (personId) => `mc.queue.${personId}`;
/**
 * The owner's tab, on every start: a queue saved by a page from before Phase 3 (`mc.queue`, only the owner then) is
 * imported only when the owner has no queue of their own yet (it carries no time, so it can never replace a newer one),
 * and removed either way (an old tab still open keeps rewriting it). `store` is localStorage's getItem/setItem/removeItem.
 */
export function moveLegacyQueue(store, ownerId) {
  try {
    const legacy = store.getItem(LEGACY_QUEUE);
    if (legacy === null) return;
    if (store.getItem(queueKeyOf(ownerId)) === null) store.setItem(queueKeyOf(ownerId), legacy);
    store.removeItem(LEGACY_QUEUE);
  } catch { /* storage blocked: nothing to move */ }
}
/** Reloads after a change of person are at most one a minute: one reload settles it unless the server keeps disagreeing. */
export const PERSON_RELOAD_MS = 60_000;
/** What the person-change step does now: 'reload', or 'stuck' (a reload under a minute ago: show the load error instead). */
export const personReload = (lastReloadMs, nowMs) => (lastReloadMs && nowMs - lastReloadMs < PERSON_RELOAD_MS ? 'stuck' : 'reload');
/**
 * Who the page answer says it is for (p2-instant-open.md slice 1): the text of its `mz-me` data block. A person (id and
 * role), signed out, or unknown: the server could not tell, the block is missing or unreadable. Only unknown asks /api/me.
 */
export function pageIdentity(text) {
  let v;
  try { v = JSON.parse(text ?? ''); } catch { return { kind: 'unknown' }; }
  if (v && typeof v === 'object' && 'person' in v) {
    const p = v.person;
    if (p === null) return { kind: 'signed-out' };
    if (p && typeof p.id === 'string' && p.id && typeof p.role === 'string' && p.role) return { kind: 'person', person: { id: p.id, role: p.role } };
  }
  return { kind: 'unknown' };
}
