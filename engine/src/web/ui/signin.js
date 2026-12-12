import { esc } from './html.js';
import { BADGE } from './icons.js';

// ---- Signing in, shared by Muzic and Moviez (sharing-phase-2-login.md §7.1–7.2; kapps-paths.md §4) ----
// The signed-out screen and its markup, redeeming an invite link, and reading the identity the page carries. What an
// app does around them (Muzic: save the queue, clear the stored catalog, load) comes in as hooks; Moviez passes none.

const $ = (id) => document.getElementById(id);
/** The app's steps: { name, home, signedOut(keepCopy), redeemed(), hello(name) }, each optional. */
let hooks = {};
export function signinHooks(h) { hooks = h; }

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
/** This page's identity block, read. */
export const myIdentity = () => pageIdentity(document.getElementById('mz-me')?.textContent);

/** The signed-out screen's markup (#gate): the badge, the app's name, a line and a spinner. Muzic's shell carries the
 *  same markup for its asset-failure screen; a page without one gets it here. */
function gate() {
  if (!$('gate')) {
    const name = esc(hooks.name ?? 'KAPZ'), i = name.search(/z/i);
    const html = i < 0 ? name : `${name.slice(0, i)}<span class="z">${name[i]}</span>${name.slice(i + 1)}`;
    document.body.insertAdjacentHTML('beforeend', `<div id="gate" hidden><div class="gbox">${BADGE(88, 'mkg')}<span class="pname">${html}</span><p id="gateLine"></p><div class="gspin" id="gateSpin" hidden></div></div></div>`);
  }
  return $('gate');
}

/** The signed-out screen: whenever the server answers 401 (first visit, device removed, a year unused). No form, no
 *  button: nothing can be done without a link. `keepCopy`: an expired invite link, where the browser may still be
 *  signed in, keeps the app's stored data (p2-instant-open.md §5). */
export function signedOut(line = 'Ask for an invite link.', keepCopy = false) {
  gate();
  $('gateLine').textContent = line;
  $('gateSpin').hidden = true;
  $('gate').hidden = false;
  if (signedOut.on) return;
  signedOut.on = true;
  hooks.signedOut?.(keepCopy);
  document.body.classList.add('signed-out');
}
/** An invite link (`/i/<token>`): the page posts the token (a link-preview robot fetching the page never runs this),
 *  then goes to /, signed in, which forwards to the last app; the token leaves the address bar and history. */
async function redeemLink(token) {
  document.body.classList.add('signed-out');
  gate().hidden = false; $('gateLine').textContent = ''; $('gateSpin').hidden = false;
  let r = null;
  try { r = await fetch('/api/auth/redeem', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) }); } catch { /* offline */ }
  if (r?.ok) {
    try { sessionStorage.setItem('mz.hello', (await r.json()).person.name); } catch { /* the toast is a nicety */ }
    await hooks.redeemed?.();
    location.replace('/');
    return;
  }
  if (!r) { $('gateSpin').hidden = true; $('gateLine').textContent = `Can't reach ${hooks.name ?? 'KAPZ'}. Trying again…`; setTimeout(() => redeemLink(token), 5000); return; }
  history.replaceState(null, '', hooks.home ?? '/');
  signedOut('This link has expired. Ask for a new one.', true);
}
export const INVITE = typeof location === 'undefined' ? null : /^\/i\/([A-Za-z0-9_-]{43})$/.exec(location.pathname);
/** Start: redeem an invite link, or greet a fresh sign-in and run the app's `load`. */
export function startSignin(load) {
  if (INVITE) { redeemLink(INVITE[1]); return; }
  try { const hi = sessionStorage.getItem('mz.hello'); if (hi) { sessionStorage.removeItem('mz.hello'); hooks.hello?.(hi); } } catch { /* storage off */ }
  load();
}
