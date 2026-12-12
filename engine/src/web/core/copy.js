// The stored catalog copy's rules (p2-instant-open.md slice 2, §5): whose copy it is, whether it is current, and whether
// its catalog is one the page can draw. Pure: the storage itself is stored.js.

/** The copy is this page's: same person, role and page version. Decides whether its catalog is read at all; a copy that
 *  isn't is deleted unread. */
export function copyFor(desc, me, version) {
  return !!desc && !!me && typeof desc.person === 'string' && desc.person === me.id && desc.role === me.role && desc.version === version;
}

/** The copy is the catalog /api/state names: decides whether a read catalog is used. */
export function copyCurrent(desc, etag) {
  return !!desc && typeof etag === 'string' && etag !== '' && desc.etag === etag;
}

/** The least the page needs to draw a catalog (what derive() walks), carrying the same etag. Valid JSON such as `{}`
 *  does not pass, so a broken copy is replaced instead of failing the load again on every retry. */
export function catalogValid(cat, etag) {
  if (!cat || typeof cat !== 'object' || cat.etag !== etag || !cat.moods || typeof cat.moods !== 'object') return false;
  const langs = cat.languages;
  if (!Array.isArray(langs) || !langs.length) return false;
  return langs.every((L) => L && typeof L.language === 'string' && L.artists && typeof L.artists === 'object'
    && Array.isArray(L.years) && L.years.every((y) => y && Array.isArray(y.songs))
    && Array.isArray(L.collections) && L.collections.every((c) => c && Array.isArray(c.songs)));
}
