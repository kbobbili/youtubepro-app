import { $ } from './util.js';
import { P, Q, S } from './state.js';
import { clearSearch, holdY, navBack, renderBrowse, saveY, startFocused } from './router.js';
import { mountMore, viewOf } from './lists.js';
import { backHome } from './pages/home.js';
import { zoomOf } from './ui/tile.js';
import { closeMenu, openMenu } from './menu.js';
import { activity, closeList, closePlayer, muteToggle, openList, pageStrip, seekBy, step, toggle, volBy } from './player.js';
import { qT } from './events.js';
import { closeMore, isPhone } from './layout.js';


// =====================================================================================================================
// Remote (D-pad): spatial navigation, focus memory, Back and the collapsible menu (dashboard-remote.md §3–§4).
// Arrows move focus to the nearest control in that direction; OK/Enter activates; moving focus never changes a list.
// =====================================================================================================================
const FOCUSABLE = 'button:not(:disabled):not([tabindex="-1"]), input:not(:disabled):not([type=hidden]), select:not(:disabled), a[href], [tabindex="0"]';
const visible = (el) => el.getClientRects().length > 0;
export const focusables = (root) => [...root.querySelectorAll(FOCUSABLE)].filter(visible);
/** A stable name for a control, so the same control is found again after a redraw (rows by video, chips by value). */
export function fkey(el) {
  if (!el || el === document.body || !el.matches) return null;
  if (el.dataset.fk) return el.dataset.fk;
  if (el.id) return `#${el.id}`;
  const row = el.classList.contains('play') && el.closest('.row');
  // Charts has one Play, Shuffle and row list per section, and a song can be in two sections: keys carry the section.
  const sec = el.closest('[data-sec]')?.dataset.sec, pre = sec ? `${sec}:` : '';
  if (row) return `row:${pre}${row.dataset.v ?? row.dataset.album ?? row.dataset.artist ?? row.dataset.qi ?? ''}`;
  const ds = Object.entries(el.dataset).map(([k, v]) => `${k}=${v}`).join('&');
  return ds ? `${pre}${el.tagName}?${ds}` : null;
}
export function byKey(key, root = document) {
  if (!key) return null;
  return [...root.querySelectorAll(FOCUSABLE)].find((el) => fkey(el) === key && visible(el)) ?? null;
}
/** A stepper button that became disabled (end of the range) hands focus to its partner. */
export const swapStep = (k) => (k && /-(prev|next)$/.test(k) ? k.replace(/-(prev|next)$/, (m, w) => (w === 'prev' ? '-next' : '-prev')) : null);
const screenKey = () => (S.q ? 'search' : S.place === 'home' ? (S.home ? `home:${S.home.kind}:${S.home.key ?? `${S.home.mood ?? ''}|${S.home.era ?? ''}`}` : 'home') : S.place === 'artists' ? (S.artist ? 'artist' : 'artists') : S.place === 'albums' ? (S.album ? 'album' : 'albums') : S.place);

export let keyNav;
export function start1() {
keyNav = !isPhone(); // rings follow the input: shown for keys (and on a cold load, except on phones), not after a mouse click or tap
addEventListener('pointerdown', () => { keyNav = false; }, true);
// A row's heart is a mouse target outside the focus order (tabindex -1): a click must not move focus onto it. Otherwise
// a page that redraws after the click (an Artist page's heart count) cannot find the focused heart again, falls back to
// the page's first control and scrolls to the top.
document.addEventListener('mousedown', (e) => { if (e.target.closest?.('.fav[tabindex="-1"]')) e.preventDefault(); });
}
/** Geometry of a control: a row's single stop stands for the whole row; the search input for its box. */
function rectOf(el) {
  const host = el.classList.contains('play') ? el.closest('.row') : el.id === 'q' ? el.closest('.search') : null;
  return (host ?? el).getBoundingClientRect();
}
export function focusEl(el, scroll = true) {
  if (!el) return;
  el.focus({ preventScroll: true, focusVisible: keyNav });
  if (!scroll || !$('main').contains(el)) return;
  const host = el.classList.contains('play') ? el.closest('.row') ?? el : el;
  if (host.getBoundingClientRect().top + scrollY < 320) scrollTo({ top: 0 });
  else host.scrollIntoView({ block: 'nearest' });
  // Recent's pages snap whole: bring the focused card's page into view, not just the card.
  const page = el.closest('.rpages > .rgrid');
  if (page) { const r = page.parentElement; r.scrollTo({ left: r.scrollLeft + (page.getBoundingClientRect().left - r.getBoundingClientRect().left) / zoomOf($('main').querySelector('.wrap')) - 4, behavior: 'smooth' }); }
}

/** The nearest focusable in a direction. Vertical moves go to the nearest line first (so a wide row never jumps
 *  ahead of the action row), then to the closest control on that line; horizontal moves stay on the same line. */
function pick(cur, dir, list) {
  const r = rectOf(cur), rcx = (r.left + r.right) / 2, rcy = (r.top + r.bottom) / 2;
  const cands = [];
  for (const el of list) {
    if (el === cur) continue;
    const c = rectOf(el);
    if (!c.width || !c.height) continue;
    const ccx = (c.left + c.right) / 2, ccy = (c.top + c.bottom) / 2;
    let main, cross;
    if (dir === 'down' || dir === 'up') {
      if (dir === 'down' ? !(c.top >= r.top + 4 && ccy > rcy + 4) : !(c.bottom <= r.bottom - 4 && ccy < rcy - 4)) continue;
      main = dir === 'down' ? Math.max(0, c.top - r.bottom) : Math.max(0, r.top - c.bottom);
      cross = Math.max(0, c.left - r.right, r.left - c.right);
    } else {
      if (c.bottom <= r.top + 2 || c.top >= r.bottom - 2) continue;
      if (dir === 'right' ? !(ccx > rcx + 4 && c.left >= r.left + 4) : !(ccx < rcx - 4 && c.right <= r.right - 4)) continue;
      main = dir === 'right' ? Math.max(0, c.left - r.right) : Math.max(0, r.left - c.right);
      cross = Math.abs(ccy - rcy);
    }
    cands.push({ el, main, cross });
  }
  if (!cands.length) return null;
  const vertical = dir === 'down' || dir === 'up', line = Math.min(...cands.map((c) => c.main));
  const pool = vertical ? cands.filter((c) => c.main <= line + 8) : cands;
  pool.sort((a, b) => (vertical ? a.cross - b.cross || a.main - b.main : a.main + a.cross * 2 - (b.main + b.cross * 2)));
  return pool[0].el;
}
/** Entering a band (tiles, a chip row, the action row) lands on its current choice: Play, or the selected chip. */
function enterBand(cur, n) {
  const band = n.closest('[data-band]');
  if (!band || band.contains(cur)) return n;
  return [...band.querySelectorAll('[data-entry], [aria-pressed=true]')].find((x) => x.matches(FOCUSABLE) && visible(x)) ?? n;
}
function nextRow(row, dir) {
  for (let r = dir === 'down' ? row.nextElementSibling : row.previousElementSibling; r; r = dir === 'down' ? r.nextElementSibling : r.previousElementSibling)
    if (r.classList.contains('row') && r.querySelector('.play')) return r;
  return null;
}
function navigate(dir) {
  const a = document.activeElement;
  const cur = a && a !== document.body && a.matches?.(FOCUSABLE) && visible(a) ? a : null;
  if (!cur) { focusPage('memo'); return; }
  if ($('rail').contains(cur)) {
    const n = pick(cur, dir, focusables($('rail')));
    if (n) focusEl(enterBand(cur, n), false); else if (dir === 'right') closeRail(true);
    return;
  }
  if (!$('main').contains(cur)) return;
  const row = cur.classList.contains('play') ? cur.closest('#screen .row') : null;
  if (row) {
    if (dir === 'right') { const m = row.querySelector('.more'); if (m) openMenu(m, viewOf(m).list[Number(m.dataset.more)]); return; }
    if (dir === 'up' || dir === 'down') {
      let n = nextRow(row, dir);
      if (!n && dir === 'down' && mountMore(row)) n = nextRow(row, dir); // chunked rows: render the next chunk of this row's list first
      if (n) { focusEl(n.querySelector('.play')); return; }
    }
  }
  // Home (dashboard-home.md §9): Up / Down move between its rows of tiles, to the tile nearest across; a row below the
  // fold is reached before the mini bar. Up from the first row and Down from the last fall through to the nearest control.
  const hrow = !S.q && S.place === 'home' && !S.home && (dir === 'up' || dir === 'down') ? cur.closest('#screen .home [data-band]') : null;
  // Recent's 2 × 2 page: up/down stays on the page while there is a card above or below.
  const rpage = hrow && cur.closest('.rpages > .rgrid'), inPage = rpage && pick(cur, dir, focusables(rpage));
  if (inPage) { focusEl(inPage); return; }
  if (hrow) {
    // The next line of rows above or below, by position, not page order: on wide windows Made for you and Recent sit
    // side by side, and neither is "below" the other. Both rows of that line are candidates; the nearest across wins.
    const hr = hrow.getBoundingClientRect(), gap = (b) => { const c = b.getBoundingClientRect(); return c.height ? (dir === 'down' ? c.top - hr.bottom : hr.top - c.bottom) : -1; };
    const ahead = [...$('screen').querySelectorAll('.home [data-band]')].filter((b) => gap(b) >= -4);
    const line = Math.min(...ahead.map(gap)), nbs = ahead.filter((b) => gap(b) <= line + 8);
    const r = cur.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    const d = (el) => { const c = el.getBoundingClientRect(); return [Math.abs((c.left + c.right) / 2 - cx), Math.abs((c.top + c.bottom) / 2 - cy)]; };
    const best = nbs.flatMap((b) => focusables(b)).map((el) => [el, ...d(el)]).sort((x, y) => x[1] - y[1] || x[2] - y[2])[0]?.[0];
    if (best) { focusEl(best); return; }
    if (!ahead.length) { // past the first or last line: leave Home's rows (never sideways into the row beside)
      const n = pick(cur, dir, focusables($('main')).filter((el) => !el.closest('#screen .home [data-band]')));
      if (n) { focusEl(enterBand(cur, n)); return; }
    }
  }
  const n = pick(cur, dir, focusables($('main')));
  if (n) focusEl(enterBand(cur, n));
  else if (dir === 'left') openRail();
}

// ---- Focus memory and initial focus: each page remembers its last focus; opening a page focuses its current choice ----
export const memo = new Map();
export function start2() {
$('screen').addEventListener('focusin', (e) => { const k = fkey(e.target); if (k) memo.set(screenKey(), k); });
}
function initialFocus() {
  const sc = $('screen'), q = (sel) => [...sc.querySelectorAll(sel)].find((el) => el.matches(FOCUSABLE) && visible(el));
  let el;
  if (S.q) el = q('[data-sec="search:artists"] .row .play') ?? q('[data-sec="search:albums"] .row .play') ?? q('.actrow [data-entry]');
  else if (S.place === 'home') el = S.home ? q('.actrow [data-entry]') ?? q('.nrow [aria-pressed=true]') : q('.htile') ?? q('.hart');
  else if (S.place === 'listen') el = q('[data-listen][aria-pressed=true]') ?? q('[data-listen]');
  else if (S.place === 'history') el = q('.hwk [aria-pressed=true]') ?? q('.hwd');
  else if (S.place === 'albums') el = S.album ? q('.actrow [data-entry]') ?? q('.nrow [aria-pressed=true]') : q('[data-ayear][aria-pressed=true],[data-aera][aria-pressed=true]') ?? q('[data-ayear]');
  else if (S.place === 'artists') el = S.artist ? q('.actrow [data-entry]') ?? q('.nrow [aria-pressed=true]') : q('.nrow [aria-pressed=true]');
  else if (S.place === 'charts') el = q('[data-act=play-all]'); // Rising now's Play
  else el = q('.card button') ?? null; // Health is read-only: nothing to focus but the page
  return el ?? q(FOCUSABLE);
}
export function focusPage(mode = 'initial', quiet = false) {
  const el = (mode === 'memo' ? byKey(memo.get(screenKey()), $('screen')) : null) ?? initialFocus();
  if (el) { if (quiet) focusQuiet(el); else focusEl(el); }
}
/** Focus without moving the page (a return keeps its restored position). With the remote's D-pad, a focused element
 *  left off screen is brought into view, so TV focus is never hidden. */
export function focusQuiet(el) {
  focusEl(el, false);
  if (!keyNav || !$('main').contains(el)) return;
  const r = el.getBoundingClientRect();
  if (r.top < 0 || r.bottom > innerHeight) { el.scrollIntoView({ block: 'nearest' }); if (holdY) holdY.y = scrollY; } // the hold keeps this instead
}

// ---- Menu: Left from the leftmost control expands it, pushing the page; Right or Back closes it and returns focus ----
let railReturn = null;
function openRail() {
  const a = document.activeElement;
  railReturn = a && $('main').contains(a) ? { el: a, key: fkey(a) } : null;
  document.body.classList.add('rail-open');
  focusEl($('rail').querySelector('.places [aria-current=page]') ?? $('langs').querySelector('[aria-pressed=true]') ?? $('rail').querySelector('.places button'), false);
}
function closeRail(back) {
  document.body.classList.remove('rail-open');
  if (!back) return;
  const r = railReturn;
  railReturn = null;
  const el = r && (document.contains(r.el) && visible(r.el) ? r.el : byKey(r.key, $('main')));
  if (el) focusEl(el); else focusPage('memo');
}
export function start3() {
$('rail').addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) document.body.classList.add('rail-open'); }); // keyboard focus; no hover expand
// A click on the closed strip opens it (a click on a place's icon or an app in the switch still goes straight there).
$('rail').addEventListener('click', (e) => { if (!e.target.closest('button, a')) document.body.classList.add('rail-open'); });
$('rail').addEventListener('focusout', () => setTimeout(() => { if (!railPress && !$('rail').contains(document.activeElement)) document.body.classList.remove('rail-open'); }, 0));
}
// A click or tap outside an open menu closes it (it no longer has a scrim to click). Closing reflows the page, so it
// waits for the click: closing on press would move the target from under the pointer before the release.
let railPress = false;
export function start4() {
document.addEventListener('pointerdown', (e) => { railPress = document.body.classList.contains('rail-open') && !$('rail').contains(e.target); }, true);
document.addEventListener('click', () => { if (railPress) { railPress = false; closeRail(false); } }, true);
document.addEventListener('pointerup', () => setTimeout(() => { if (railPress) { railPress = false; closeRail(false); } }, 0), true);
// The wheel over the menu (or its scrim) never scrolls the page behind it.
$('rail').addEventListener('wheel', (e) => { const r = $('rail'); if (r.scrollHeight <= r.clientHeight) e.preventDefault(); }, { passive: false });
$('scrim').addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
// Keep the menu's Now playing footer exactly as tall as the mini bar (it wraps to two lines in narrow windows).
new ResizeObserver(() => { const h = $('mini').offsetHeight; if (h) document.documentElement.style.setProperty('--mini-h', `${h}px`); }).observe($('mini'));
try { localStorage.removeItem('mc.pin'); } catch { /* the retired menu pin */ }
}

/** Back: row → action row; on a Year page → the Years map; otherwise → the menu. */
function goBack() {
  const a = document.activeElement;
  if (document.body.classList.contains('rail-open') || $('rail').contains(a)) { closeRail(true); return; }
  if (a?.closest?.('#screen .row')) { // to the action row of the row's own list (a Charts section has its own)
    // Search's Artists and Albums boxes have no Play row: their first row; Back there goes on as Back on the page.
    const box = a.closest('[data-sec]') ?? $('screen'), p = box.querySelector('.actrow [data-entry]') ?? box.querySelector('[data-boxentry]');
    if (p !== a) { if (p) focusEl(p); else focusPage('initial'); return; }
  }
  if (S.place === 'people' && S.person && !S.q) { S.person = null; navBack(); return; } // a person → People
  if (isPhone()) return; // no rail on phones
  if (S.place === 'home' && S.home && !S.q) { S.home = null; navBack(); return; } // a Home page → Home
  if (S.from && !S.q) { backHome(); return; } // a page opened from Home or Charts → back there
  openRail();
}

/** Remote / keyboard in the control deck (dashboard-player.md §3.3). With focus on a deck control, Up / Down move
 *  between its rows (⌄ Back → queue chip → scrubber → transport, Mute, Full screen → Up next), Left / Right move along
 *  a row; on the scrubber they seek 10 s, in the strip they move tile by tile and page at its edges. While the deck is
 *  hidden, Left / Right seek and Up / Down only bring it back. With nothing focused the player's own keys apply.
 *  Returns true when it handled the key. */
function deckKey(e, t, wasIdle) {
  const k = e.key, deck = t.closest?.('#pTop, #pBottom');
  if (!deck || !DIRS[k] || e.shiftKey) {
    if (deck && t.id === 'pScrub' && (k === 'Enter' || k === ' ')) { e.preventDefault(); toggle(); return true; }
    return false;
  }
  e.preventDefault();
  const dir = DIRS[k];
  if (wasIdle) { if (dir === 'left' || dir === 'right') seekBy(dir === 'left' ? -10 : 10); return true; }
  const stops = focusables($('player')).filter((el) => el.dataset.frow && el.closest('#pTop, #pBottom'));
  const row = Number(t.dataset.frow ?? -1);
  if (dir === 'left' || dir === 'right') {
    const d = dir === 'left' ? -1 : 1;
    if (t.id === 'pScrub') { seekBy(10 * d); return true; }
    if (t.classList.contains('sitem')) {
      const qi = Number(t.dataset.qi) + d;
      if (qi < 0 || qi >= Q.items.length) return true;
      if ($('pStrip').querySelector(`[data-qi="${qi}"]`)) focusEl($('pStrip').querySelector(`[data-qi="${qi}"]`), false);
      else pageStrip(d, qi);
      return true;
    }
    const line = stops.filter((el) => Number(el.dataset.frow) === row).sort((a, b) => rectOf(a).left - rectOf(b).left);
    const n = line[line.indexOf(t) + d];
    if (n) focusEl(n, false);
    return true;
  }
  const rows = [...new Set(stops.map((el) => Number(el.dataset.frow)))].sort((a, b) => a - b);
  const to = rows[rows.indexOf(row) + (dir === 'up' ? -1 : 1)];
  if (to === undefined) return true;
  const r = rectOf(t), cx = (r.left + r.right) / 2;
  const cand = stops.filter((el) => Number(el.dataset.frow) === to);
  const dist = (el) => { const c = rectOf(el); return Math.abs((c.left + c.right) / 2 - cx); };
  const best = cand.sort((a, b) => dist(a) - dist(b))[0];
  focusEl(to === 3 && t.id === 'pScrub' ? $('pPlay') : best, false); // down from the scrubber lands on Play / Pause
  return true;
}
const DIRS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
const isBack = (k) => k === 'Escape' || k === 'Backspace' || k === 'GoBack' || k === 'BrowserBack';
export function start5() {
document.addEventListener('keydown', (e) => {
  keyNav = true;
  saveY();
  const t = e.target, k = e.key;
  // Remote media keys work on every page and in the player.
  if (k === 'MediaPlayPause') { e.preventDefault(); toggle(); return; }
  if (k === 'MediaTrackNext' || k === 'MediaTrackPrevious') { e.preventDefault(); step(k === 'MediaTrackNext' ? 1 : -1); return; }
  if (k === 'MediaPause' || k === 'MediaStop') { e.preventDefault(); if (P.playing) toggle(); return; }
  const typing = t.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select, [contenteditable]');
  if (typing) { // keys type normally in text fields; the search box lets Down (or Enter) leave it
    if (t.id === 'q') {
      if (k === 'Escape' || k === 'GoBack' || k === 'BrowserBack') { e.preventDefault(); S.focusNext = 'memo'; clearSearch(); }
      else if (k === 'ArrowDown' || k === 'Enter') {
        e.preventDefault();
        if (S.q !== t.value.trim()) { clearTimeout(qT); S.q = t.value.trim(); renderBrowse(); }
        focusPage('initial');
      } else if (k === 'ArrowRight' && t.selectionStart === t.value.length && t.selectionEnd === t.value.length) {
        // Right past the end of the text reaches the language switch beside it (a remote has no Tab).
        const b = [...$('langs').querySelectorAll('button')].sort((x, y) => (y.getAttribute('aria-pressed') === 'true') - (x.getAttribute('aria-pressed') === 'true')).find(visible);
        if (b) { e.preventDefault(); focusEl(b, false); }
      }
    }
    return;
  }
  const back = isBack(k);
  if (!$('moreSheet').hidden) { if (back) { e.preventDefault(); closeMore(true); } return; }
  if (!$('menu').hidden) { // the row's ⋯ menu: Up/Down move, OK picks, Back or Left closes
    const items = focusables($('menu')), i = items.indexOf(document.activeElement);
    if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); items[Math.max(0, Math.min(items.length - 1, i + (k === 'ArrowDown' ? 1 : -1)))]?.focus(); }
    else if (back || k === 'ArrowLeft') { e.preventDefault(); closeMenu(true); }
    else if (k === 'ArrowRight') e.preventDefault();
    return;
  }
  if (P.open) { // the player keeps its own keys
    const wasIdle = $('player').classList.contains('idle');
    activity();
    if (!isPhone() && !e.ctrlKey && !e.metaKey && !e.altKey) { // volume (laptops and monitors)
      if (k === 'm' || k === 'M') { e.preventDefault(); muteToggle(); return; }
      if (e.shiftKey && (k === 'ArrowUp' || k === 'ArrowDown')) { e.preventDefault(); volBy(k === 'ArrowUp' ? 10 : -10); return; }
    }
    if (!P.list && !isPhone() && deckKey(e, t, wasIdle)) return;
    if (k === ' ' || (k === 'Enter' && t === document.body)) { e.preventDefault(); toggle(); }
    else if (k === 'ArrowLeft') { e.preventDefault(); e.shiftKey ? step(-1) : seekBy(-10); }
    else if (k === 'ArrowRight') { e.preventDefault(); e.shiftKey ? step(1) : seekBy(10); }
    else if (k === 'ArrowUp') { e.preventDefault(); openList(); }
    else if (k === 'ArrowDown') { e.preventDefault(); closeList(true); }
    else if (back) { e.preventDefault(); if (P.list) closeList(true); else closePlayer(); }
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (k === '/') { e.preventDefault(); $('q').focus(); }
  else if (!isPhone() && Q.items.length && (k === 'm' || k === 'M')) { e.preventDefault(); muteToggle(); } // volume with the player closed too
  else if (!isPhone() && Q.items.length && e.shiftKey && (k === 'ArrowUp' || k === 'ArrowDown')) { e.preventDefault(); volBy(k === 'ArrowUp' ? 10 : -10); }
  else if ((k === 'MediaPlay' || k === 'p' || k === 'P') && startFocused(t)) e.preventDefault();
  else if (k === 'MediaPlay') { e.preventDefault(); if (!P.playing) toggle(); }
  else if (k === ' ' && Q.items.length && !t.closest?.('button, a, input, [role=tab]')) { e.preventDefault(); toggle(); }
  else if (e.shiftKey && Q.items.length && (k === 'ArrowLeft' || k === 'ArrowRight')) { e.preventDefault(); step(k === 'ArrowLeft' ? -1 : 1); }
  else if (DIRS[k] && !e.shiftKey) { e.preventDefault(); navigate(DIRS[k]); }
  else if (back) { e.preventDefault(); goBack(); }
  else if (k === 'Enter' && t.matches?.('input[type=checkbox]')) { e.preventDefault(); t.click(); }
});
}
