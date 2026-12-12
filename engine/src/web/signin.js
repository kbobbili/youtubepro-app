import { $ } from './util.js';
import { P, Q } from './state.js';
import { load } from './data.js';
import { saveQueue, toast } from './player.js';
import { clearCopy } from './stored.js';


// ---- Signing in (sharing-phase-2-login.md §7.1–7.2) ----
/** The signed-out screen: whenever the server answers 401 (first visit, device removed, a year unused). Playback stops;
 *  the queue stays saved on this device. No form, no button: nothing can be done without a link. `keepCopy`: an
 *  expired invite link, where the browser may still be signed in, keeps the stored catalog (p2-instant-open.md §5). */
export function signedOut(line = 'Ask for an invite link.', keepCopy = false) {
  $('gateLine').textContent = line;
  $('gateSpin').hidden = true;
  $('gate').hidden = false;
  if (signedOut.on) return;
  signedOut.on = true;
  clearTimeout(load.retry);
  if (!keepCopy) void clearCopy(); // the stored catalog (p2-instant-open.md §5): the owner's holds Health and quota, never left on a removed device
  try { if (Q.items.length) saveQueue(); P.yt?.pauseVideo?.(); } catch { /* no player yet */ }
  document.body.classList.add('signed-out');
}
/** An invite link (`/i/<token>`): the page posts the token (a link-preview robot fetching the page never runs this),
 *  then reloads at / signed in, so the token leaves the address bar and history. */
async function redeemLink(token) {
  document.body.classList.add('signed-out');
  $('gate').hidden = false; $('gateLine').textContent = ''; $('gateSpin').hidden = false;
  let r = null;
  try { r = await fetch('/api/auth/redeem', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) }); } catch { /* offline */ }
  if (r?.ok) {
    try { sessionStorage.setItem('mz.hello', (await r.json()).person.name); } catch { /* the toast is a nicety */ }
    await clearCopy(); // the last person's stored catalog, gone before the new person's first open (§5; 500 ms at most)
    location.replace('/');
    return;
  }
  if (!r) { $('gateSpin').hidden = true; $('gateLine').textContent = "Can't reach Muzic. Trying again…"; setTimeout(() => redeemLink(token), 5000); return; }
  history.replaceState(null, '', '/');
  signedOut('This link has expired. Ask for a new one.', true);
}
export const INVITE = /^\/i\/([A-Za-z0-9_-]{43})$/.exec(location.pathname);
export function start1() {
if (INVITE) redeemLink(INVITE[1]);
else {
  try { const hi = sessionStorage.getItem('mz.hello'); if (hi) { sessionStorage.removeItem('mz.hello'); toast(`Signed in as ${hi}`); } } catch { /* storage off */ }
  load();
}
}
