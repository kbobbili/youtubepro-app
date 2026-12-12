import { $, esc, moodColor } from './util.js';
import { FAV, Q, S } from './state.js';
import { makeListener } from './core/listener.js';
import { makePlayCounter } from './core/listen.js';
import { personChanged } from './data.js';
import { renderBrowse } from './router.js';
import { moodName, title } from './lists.js';
import { langPart } from './pages/history.js';
import { RM_MQ, toast } from './player.js';
import { signedOut } from './signin.js';


// =====================================================================================================================
// Favorites (dashboard-home.md §6): one list per person on the dashboard server, shared by every device of theirs
// (sharing-phase-3-per-person.md). Hearts change at once; a write that fails puts the heart back and says so. A pending
// write survives the 60 s poll.
// =====================================================================================================================
/** The listener layer (listener-data.md §5): favorites and Recent, server snapshot plus this tab's unsaved changes. */
async function listenSend(path, method, body, keepalive = false) {
  try {
    const r = await fetch(path, { method, keepalive, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 401) signedOut();
    let j = null;
    try { j = await r.json(); } catch { /* an error page */ }
    return { status: r.status, body: j };
  } catch { return { status: 0, body: null }; }
}
/** Storage for the plays outbox: one key per person and tab (listener-data.md §5.3, sharing-phase-3-per-person.md §6.2). */
const LISTEN_STORE = {
  get: (k) => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v), remove: (k) => localStorage.removeItem(k),
  keys: () => { const out = []; for (let i = 0; i < localStorage.length; i++) out.push(localStorage.key(i)); return out.filter(Boolean); },
};
/** A random UUID. `crypto.randomUUID` exists only on HTTPS and localhost; `getRandomValues` works everywhere (a TV
 *  WebView or a plain-HTTP address; sharing-and-profiles.md §5.2). */
function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80; // version 4, RFC 4122 variant
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
export let LISTEN;
/** The play counter (listener-data.md §6): the player's events in, plays out to the outbox. */
export let COUNTER;
export function start1() {
LISTEN = makeListener({
  send: listenSend, now: () => Date.now(), log: (t) => console.warn(t), store: LISTEN_STORE, tabId: uuid(), personChanged: () => personChanged(),
  changed(kind, l) {
    if (!S.data) return;
    if (kind === 'favorites') { syncFavs(); afterFav(); return; }
    if (kind === 'plays') { if (!S.q && S.place === 'history' && (S.plang === 'all' || l === S.plang)) renderBrowse(true); return; } // a play counted, grew or was saved
    if (!S.q && S.place === 'home' && !S.home) renderBrowse(true); // Recent sits on Home's root
  },
});
COUNTER = makePlayCounter({ now: () => Date.now(), uuid, record: (p) => LISTEN.recordPlay(p), log: (t) => console.info(t) });
}
export const FAVC = '#FF9DB8'; // Favorites' own colour (boards)
export const HEART_PATH = 'M12 21s-7.5-4.6-9.5-9.2C1.2 8.6 3.3 5 6.8 5c2 0 3.4 1.1 4.2 2.4h2C13.8 6.1 15.2 5 17.2 5c3.5 0 5.6 3.6 4.3 6.8C19.5 16.4 12 21 12 21z';
const ICON_HEART = (n = 20) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="${HEART_PATH}"/></svg>`;
export const ICON_HEART_FILL = (n, c) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="${c}" aria-hidden="true"><path d="${HEART_PATH}"/></svg>`;
const BURST_COLORS = ['#FF7A59', '#F0719B', '#FFB199', '#F591B3'];
/** Adding a favorite from a heart: it pops and four hearts bubble up from it, side by side, leaving almost together. */
export function heartBurst(btn) {
  if (RM_MQ.matches) return;
  const r = btn.getBoundingClientRect();
  if (!r.width) return;
  const box = document.createElement('div');
  box.className = 'hburst';
  box.style.left = `${r.left + r.width / 2}px`;
  box.style.top = `${r.top + r.height / 2}px`;
  box.innerHTML = BURST_COLORS.map((c, j) => {
    const s = Math.round(11 + Math.random() * 9), dx = Math.round((j / 3 - 0.5) * 64 + (Math.random() - 0.5) * 14);
    const dy = -Math.round(52 + Math.random() * 34), d = Math.round(780 + Math.random() * 220), w = Math.round(Math.random() * 90);
    return `<i style="width:${s}px;height:${s}px;margin:${-s / 2}px 0 0 ${-s / 2}px;color:${c};--dx:${dx}px;--dy:${dy}px;animation-duration:${d}ms;animation-delay:${w}ms">${ICON_HEART_FILL(s, 'currentColor')}</i>`;
  }).join('');
  document.body.append(box);
  setTimeout(() => box.remove(), 1400);
  btn.classList.remove('pop');
  void btn.offsetWidth; // restart the pop on a quick second add
  btn.classList.add('pop');
}
/** Home's background contours: large uneven loops around a point far above the top-right corner, so on screen they
 *  are long, gentle arcs, never tight curves; drawn once. Each loop shares
 *  the same slowly drifting wobble, so they read as map lines, not rings. */
export function drawHomeBg() {
  const host = $('homeBg').firstElementChild;
  if (host.firstChild) return;
  const W = 1600, H = 560, cx = W * 1.08, cy = -H * 1.3;
  const wob = (a, i) => Math.sin(a * 3 + 1.3) * 0.05 + Math.sin(a * 5 + i * 0.35 + 0.7) * 0.025 + Math.sin(a * 2 - i * 0.2 + 2.1) * 0.06;
  const paths = [];
  for (let i = 1; i < 9; i++) {
    const r = 620 + i * 105 + Math.sin(i * 1.7) * 18, pts = [];
    for (let k = 0; k <= 96; k++) { const a = (k / 96) * Math.PI * 2, rr = r * (1 + wob(a, i)); pts.push([cx + Math.cos(a) * rr * 1.25, cy + Math.sin(a) * rr]); }
    let d = `M${pts[0][0].toFixed(0)} ${pts[0][1].toFixed(0)}`;
    for (let k = 1; k < pts.length; k++) {
      const [x0, y0] = pts[k - 1], [x1, y1] = pts[k];
      d += ` Q${x0.toFixed(0)} ${y0.toFixed(0)} ${((x0 + x1) / 2).toFixed(0)} ${((y0 + y1) / 2).toFixed(0)}`;
    }
    paths.push(`<path d="${d}"/>`);
  }
  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMaxYMin slice" fill="none" stroke="#fff" stroke-opacity=".035" stroke-width="1">${paths.join('').replaceAll('<path ', '<path vector-effect="non-scaling-stroke" ')}</svg>`;
}
/** The hearts' view: the layer's favorites (snapshot merged with pending writes) for every language. */
export function syncFavs() {
  FAV.clear();
  for (const L of S.data?.languages ?? []) FAV.set(L.language, LISTEN.favorites(L.language));
}
export const isFav = (s) => !!s?.songKey && !!FAV.get(s.lang)?.has(s.songKey);
const favLabel = (on) => (on ? 'Remove from favorites' : 'Add to favorites');
/** A row's heart: a mouse target (the remote and phones use ⋯). */
export const favBtn = (s) => (s.songKey
  ? `<button class="fav" data-fav="${esc(s.songKey)}" data-flang="${esc(s.lang)}" tabindex="-1" aria-pressed="${isFav(s)}" aria-label="${favLabel(isFav(s))}">${ICON_HEART()}</button>`
  : '<span></span>');
/** The song a heart stands for: the playing song (player surfaces, `data-cur`) or the row's. */
export function favSong(el) {
  if (el.dataset.cur !== undefined) return Q.items[Q.index];
  return S.data?.languages.find((l) => l.language === el.dataset.flang)?.byKey.get(el.dataset.fav) ?? null;
}
/** Every heart on screen shows the current state (rows, mini bar, deck, Now playing). */
export function paintHearts() {
  document.querySelectorAll('[data-fav]').forEach((b) => {
    if (b.closest('#menu')) return;
    const s = b.dataset.cur !== undefined ? Q.items[Q.index] : { lang: b.dataset.flang, songKey: b.dataset.fav };
    const on = isFav(s);
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', favLabel(on));
    if (b.dataset.cur !== undefined) b.hidden = !s?.songKey;
  });
  document.querySelectorAll('#lRows .row[data-qi]').forEach((r) => r.classList.toggle('isfav', isFav(Q.items[Number(r.dataset.qi)])));
}
/** Lists built from favorites redraw; elsewhere only the hearts change. */
function afterFav() {
  // Every song list carries the ♥ filter and its count (Search has none): redraw the page, keeping focus and rows.
  if (!S.q && ['home', 'listen', 'history', 'albums', 'artists', 'charts'].includes(S.place)) renderBrowse(true);
  paintHearts();
}
export async function toggleFav(s) {
  if (!s?.songKey || !S.data) return;
  const on = !isFav(s);
  const fav = { tmdbId: s.tmdbId, songKey: s.songKey, videoId: s.videoId, addedAt: new Date().toISOString() };
  // The heart flips at once (the layer redraws); a failed write puts it back and says so.
  if (!(await LISTEN.setFavorite(s.lang, fav, on))) toast(on ? 'Could not add to favorites' : 'Could not remove from favorites');
}
/** A favorite's mood is its playlist mood (read from the catalog, never stored); album-only songs have none (§6.2). */
export const favMood = (s) => (s.inCat ? s.mood : null);
/** Favorites that play now, newest hearted first (a favorite whose song is gone stays stored, hidden). */
function favSongs(L) {
  return [...(FAV.get(L.language)?.values() ?? [])].sort((a, b) => b.addedAt.localeCompare(a.addedAt) || a.songKey.localeCompare(b.songKey))
    .map((f) => { const s = L.byKey.get(f.songKey); return s ? { ...s, addedAt: f.addedAt } : null; }).filter(Boolean);
}
/** Favorites from one or more languages (`Ls`), newest hearted first; `k` names the language chip for the title. */
export function favData(Ls, mood, k) {
  const all = Ls.flatMap(favSongs).sort((a, b) => b.addedAt.localeCompare(a.addedAt) || a.songKey.localeCompare(b.songKey));
  const songs = mood === 'all' ? all : all.filter((s) => favMood(s) === mood);
  return { all, songs, title: title('Favorites', langPart(k), mood === 'all' ? '' : moodName(mood)), color: mood === 'all' ? FAVC : moodColor(mood) };
}
