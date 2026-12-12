import { copyFor } from './core/copy.js';

// The stored catalog copy (p2-instant-open.md slice 2): one copy per browser in IndexedDB, as a description
// { person, role, version, etag, savedAt } and the catalog text as a Blob (the fastest read on the owner's phone, §9).
// Never personal data. Nothing here throws: with storage off, missing or full, every call resolves empty and the page
// works as before.

const DB = 'muzic', META = 'meta', BODY = 'body', KEY = 'copy';
const CLEAR_MS = 500;

/** One connection per page, opened on first use; null when IndexedDB is unavailable or refuses. */
let dbP = null;
function db() {
  dbP ??= new Promise((ok) => {
    try {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(META); r.result.createObjectStore(BODY); };
      r.onsuccess = () => { const d = r.result; d.onversionchange = () => { d.close(); dbP = null; }; ok(d); };
      r.onerror = () => ok(null);
      r.onblocked = () => ok(null);
    } catch { ok(null); }
  });
  return dbP;
}
/** One request's result, or null on any failure. */
async function get(store) {
  const d = await db();
  if (!d) return null;
  return new Promise((ok) => {
    try {
      const r = d.transaction(store).objectStore(store).get(KEY);
      r.onsuccess = () => ok(r.result ?? null);
      r.onerror = () => ok(null);
    } catch { ok(null); }
  });
}
/** A write transaction over both stores; resolves true once committed, false on any failure. */
async function both(fn) {
  const d = await db();
  if (!d) return false;
  return new Promise((ok) => {
    try {
      const tx = d.transaction([META, BODY], 'readwrite');
      fn(tx.objectStore(META), tx.objectStore(BODY));
      tx.oncomplete = () => ok(true);
      tx.onerror = () => ok(false);
      tx.onabort = () => ok(false);
    } catch { ok(false); }
  });
}

/** Delete the copy. Resolves when the delete has committed, or after 500 ms (a stuck delete never blocks sign-in). */
export function clearCopy() {
  return Promise.race([both((m, b) => { m.delete(KEY); b.delete(KEY); }), new Promise((ok) => setTimeout(() => ok(false), CLEAR_MS))]);
}

/** Replace the copy in one transaction: description and catalog together or not at all. */
export function writeCopy(desc, text) {
  return both((m, b) => { b.put(new Blob([text], { type: 'application/json' }), KEY); m.put(desc, KEY); });
}

/**
 * Start reading this page's copy, at once and without waiting on anything (§3): the description first, the catalog only
 * when the copy is this person's, role's and page version's; a copy that isn't is deleted unread. The answer's fields
 * fill in as the read goes, and `done` tells the loader whether it is back yet; the loader never waits for it.
 * `found`: a copy existed (for the speed record: none, miss, late, invalid, hit).
 */
export function readCopy(me, version) {
  const r = { done: false, found: false, desc: null, text: null };
  (async () => {
    const desc = await get(META);
    if (!desc) return;
    r.found = true;
    if (!copyFor(desc, me, version)) { void clearCopy(); return; }
    const blob = await get(BODY);
    if (!(blob instanceof Blob)) return;
    r.text = await blob.text();
    r.desc = desc;
  })().catch(() => {}).finally(() => { r.done = true; });
  return r;
}
