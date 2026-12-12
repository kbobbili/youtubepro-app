import { $, ACCENT, esc } from './util.js';
import { LS, P, Q, S, SECS, V } from './state.js';
import { applyRoute, navBack, renderBrowse, routeOf, saveY } from './router.js';
import { leaveSearch } from './pages/search.js';
import { backHome } from './pages/home.js';
import { closeMenu } from './menu.js';
import { closeList, closePlayer, openPlayer, renderNow, renderQueueList, renderSide, scrollListToCurrent } from './player.js';
import { M, mRest } from './player-phone.js';
import { focusables, keyNav } from './remote.js';

/** Video preview (laptop): on unless turned off; the choice is remembered. */
function setPip(on) {
  document.body.classList.toggle('pip', on);
  $('mPip').setAttribute('aria-pressed', String(on));
  try { localStorage.setItem(LS.pip, on ? '1' : '0'); } catch { /* best-effort */ }
}
export function start1() {
setPip(localStorage.getItem(LS.pip) !== '0');
$('mPip').addEventListener('click', () => setPip(!document.body.classList.contains('pip')));
$('pipHide').addEventListener('click', (e) => { e.stopPropagation(); setPip(false); });
$('pipOpen').addEventListener('click', (e) => { e.stopPropagation(); openPlayer(); });
}
export function toggleFs() {
  if (document.fullscreenElement) { document.exitFullscreen?.().catch(() => {}); return; }
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
    .then(() => { if (isPhone()) screen.orientation?.lock?.('landscape').catch(() => {}); }) // Android Chrome; elsewhere turning the phone works
    .catch(() => {});
}
export function start2() {
document.addEventListener('fullscreenchange', () => {
  document.querySelectorAll('[data-act=fs]').forEach((b) => b.setAttribute('aria-label', document.fullscreenElement ? 'Exit full screen' : 'Full screen'));
  if (!document.fullscreenElement) try { screen.orientation?.unlock?.(); } catch { /* not supported */ }
});
}
export function openMore() {
  if (!$('moreSheet').hidden) return;
  closeMenu();
  $('moreSheet').hidden = false; $('moreScrim').hidden = false;
  $('app').inert = true; // the page, the tabs and the mini bar stay visible but take no taps and are not announced
  $('tabs').querySelector('[data-tab=more]').setAttribute('aria-expanded', 'true');
  document.documentElement.classList.add('lock');
  pushLayer('more');
  $('moreSheet').querySelector('button').focus({ preventScroll: true, focusVisible: keyNav });
}
export function closeMore(refocus = true) {
  if ($('moreSheet').hidden) return;
  $('moreSheet').hidden = true; $('moreScrim').hidden = true;
  $('app').inert = false;
  $('tabs').querySelector('[data-tab=more]').setAttribute('aria-expanded', 'false');
  if (!P.open) document.documentElement.classList.remove('lock');
  dropLayer('more');
  if (refocus) $('tabs').querySelector('[data-tab=more]').focus({ preventScroll: true, focusVisible: keyNav });
}
export function start3() {
$('moreScrim').addEventListener('click', () => closeMore(true));
// Focus stays inside the open sheet.
$('moreSheet').addEventListener('keydown', (e) => {
  if (e.key !== 'Tab') return;
  const b = focusables($('moreSheet')), i = b.indexOf(document.activeElement);
  e.preventDefault();
  b[(i + (e.shiftKey ? -1 : 1) + b.length) % b.length]?.focus();
});
}

// ---- Back on phones (dashboard-mobile.md §3.2): each open layer is one history entry; the device Back closes the top
// one. Entries only mark layers; the URL's page (ROUTES) is replaced on each render, never pushed. ----
export const layers = []; // open layers, oldest first: 'page' (Year / Artist), 'search', 'player', 'list', 'more', 'menu'
const popIgnore = { n: 0, at: 0 };
let lastNav = null, pageReturn = null;
export function setLastNav(v) { lastNav = v; }
let pendingBack = 0; // entries to take off the history once the current tap is handled
export function pushLayer(name) {
  if (!isPhone()) return;
  layers.push(name);
  // One layer replacing another in the same tap (a ⋯ menu pick opening an Artist page) reuses the closed layer's
  // entry: a history.back() queued before a pushState can land on the wrong entry.
  history.scrollRestoration = 'manual'; // per history entry on some browsers: set it on each one (dashboard-scroll-return.md)
  if (pendingBack > 0) { pendingBack--; history.replaceState({ mcDepth: layers.length }, ''); }
  else history.pushState({ mcDepth: layers.length }, '');
  history.scrollRestoration = 'manual';
}
/** A layer closed from the page (✕, scrim, swipe, a pick): take its entry back off the history too. */
export function dropLayer(name) {
  const i = layers.lastIndexOf(name);
  if (i < 0) return;
  layers.splice(i, 1);
  if (!pendingBack++) setTimeout(() => {
    const n = pendingBack;
    pendingBack = 0;
    if (!n) return;
    popIgnore.n++; popIgnore.at = Date.now();
    history.go(-n);
  }, 0);
}
function closeLayer(name) {
  if (name === 'menu') closeMenu(true);
  else if (name === 'more') closeMore(true);
  else if (name === 'list') closeList(true);
  else if (name === 'player') closePlayer();
  else if (name === 'search') leaveSearch();
  else if (name === 'page') closePage();
}
/** Back from an Artist page: to the page it was opened from, at the scroll position it was left at. */
function closePage() {
  const r = pageReturn;
  pageReturn = null;
  if (S.from && S.place !== 'home') { backHome(); return; } // a page opened from Home or Charts → back there
  if (S.place === 'home' && S.home) { S.home = null; navBack(); return; } // a Home page → Home
  if (r && !(r.place === 'artists' && r.artist) && !(r.place === 'albums' && r.album)) Object.assign(S, { place: r.place, artist: null, album: null });
  else { S.artist = null; S.album = null; }
  navBack();
}
export function start4() {
addEventListener('popstate', (e) => {
  history.scrollRestoration = 'manual';
  saveY();
  if (popIgnore.n > 0 && Date.now() - popIgnore.at < 1500) { popIgnore.n--; return; }
  popIgnore.n = 0;
  // A URL typed or pasted into this tab (no marker), or desktop Back/Forward between such URLs: open its page.
  if (!e.state || !isPhone()) {
    const target = location.hash;
    if (target !== routeOf() && target.length > 2) {
      // overlays close; the page and search layers are replaced by the new page, not walked back
      while (layers.length) { const l = layers.pop(); if (l !== 'page' && l !== 'search') closeLayer(l); }
      if (!applyRoute(target)) Object.assign(S, { place: 'home', home: null, artist: null, album: null, from: null });
      if (!e.state) history.replaceState({ mcDepth: 0 }, '');
      S.focusNext = 'initial'; renderBrowse();
    } else if (!e.state) history.replaceState({ mcDepth: layers.length }, '');
    return;
  }
  const d = e.state?.mcDepth ?? 0;
  // Close the layers open when Back was pressed, no more: going back to a Home list re-opens its own 'page' layer, which
  // the next Back closes (a forward step, or a stale entry after a reload, changes nothing).
  for (let n = layers.length - d; n > 0 && layers.length; n--) closeLayer(layers.pop());
});
history.replaceState({ mcDepth: 0 }, '', location.hash || undefined);
}
/** Year / Artist pages and search results are layers too: kept in step with S after every render. */
export function syncLayers() {
  if (!isPhone()) return;
  const detail = (S.place === 'artists' && !!S.artist) || (S.place === 'albums' && !!S.album) || (S.place === 'home' && !!S.home) || (!!S.from && S.place !== 'home');
  if (detail && !layers.includes('page')) { pageReturn = lastNav; pushLayer('page'); }
  else if (!detail) dropLayer('page');
  const searching = !!S.q || S.place === 'search'; // the Search tab too, so phone Back leaves it
  if (searching && !layers.includes('search')) pushLayer('search');
  else if (!searching) dropLayer('search');
}

// ---- Sticky slim bar: once a box's action row scrolls away, its title, Shuffle and Play N stay at the top ----
// Albums (no Play row) shows it once the year chips go; Charts follows the box on screen, each with its own Play.
// Searching has none: the search line itself stays at the top.
let actScroll = null, actOn = null;
export function watchActRow() {
  if (actScroll) { removeEventListener('scroll', actScroll); removeEventListener('resize', actScroll); actScroll = null; }
  actOn = null;
  const bar = $('sticky');
  bar.hidden = true; bar.removeAttribute('data-sec');
  if (!isPhone() || S.q) return;
  const sc = $('screen'), rows = sc.querySelectorAll('.actrow');
  let items = [];
  if (S.place === 'charts') items = [...sc.querySelectorAll('.selcard')].map((card) => ({ card, a: card.querySelector('.schead')?.lastElementChild })).filter((x) => x.a);
  else if (rows.length === 1 && rows[0].querySelector('.acts')) items = [{ card: rows[0].closest('.selcard') ?? sc, a: rows[0] }];
  else if (!rows.length && S.place === 'albums' && !S.album) { const a = sc.querySelector('.selcard .schead .narrow'); if (a) items = [{ card: a.closest('.selcard'), a }]; }
  if (!items.length) return;
  const show = (it) => {
    // The box's name, then what its chips select (dashboard-list-box.md: the Play row has no title of its own).
    const head = it.a.closest('.schead'), t = head?.querySelector('.tband :is(h1, h2)')?.textContent ?? '', parts = t.split(' · ');
    const meta = [...(head?.querySelectorAll('.nrow [aria-pressed=true]') ?? [])].map((c) => [...c.childNodes].find((n) => n.nodeType === 3)?.textContent ?? '').filter((x) => x && !parts.includes(x)).join(' · '); // the year chip repeats the title
    const ob = $('fback').firstElementChild, acts = head?.querySelector('.actrow .acts'), sec = it.card.dataset?.sec;
    const color = S.place !== 'charts' ? V.color : (sec && SECS[sec]?.color) || getComputedStyle(it.card).getPropertyValue('--c').trim() || ACCENT;
    bar.innerHTML = `${ob ? ob.outerHTML : ''}<span class="dot" style="background:${esc(color)}"></span><div class="at"><b>${esc(t)}</b>${meta ? `<small>${esc(meta)}</small>` : ''}</div>${acts ? acts.outerHTML.replace(' data-entry', '') : ''}`;
    if (sec) bar.dataset.sec = sec; else bar.removeAttribute('data-sec'); // its Play and Shuffle play that box's list (viewOf)
  };
  let raf = 0;
  const update = () => {
    raf = 0;
    const h = bar.hidden ? 60 : bar.offsetHeight;
    const it = items.findLast((x) => x.a.getBoundingClientRect().bottom < 0 && x.card.getBoundingClientRect().bottom > h) ?? null;
    if (it !== actOn) { actOn = it; if (it) show(it); }
    bar.hidden = !it;
  };
  actScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
  addEventListener('scroll', actScroll, { passive: true }); addEventListener('resize', actScroll);
  update();
}

// ---- Screen class (p4b-tokens-sizes.md §3): exactly one of body.web, body.phone, body.tv, set here only ----
// TV: the WebView shell adds KappsTV/1 to its user agent (§3.1); ?screen=tv tries it in a desktop browser for the rest
// of the tab (hash routes and reloads keep it), ?screen=auto goes back. Phone: below 600 px wide, or a phone turned
// sideways (dashboard-mobile.md §3.1). Web: everything else, tablets and touch laptops included.
const PHONE_MQ = matchMedia('(max-width: 599px), (max-height: 500px) and (pointer: coarse)');
const LAND_MQ = matchMedia('(orientation: landscape)');
const TV_UA = 'KappsTV/1';
function tvAsked() {
  const q = new URLSearchParams(location.search).get('screen');
  try {
    if (q === 'tv') sessionStorage.setItem('mz-screen', 'tv');
    else if (q === 'auto') sessionStorage.removeItem('mz-screen');
    return navigator.userAgent.includes(TV_UA) || sessionStorage.getItem('mz-screen') === 'tv';
  } catch { return navigator.userAgent.includes(TV_UA) || q === 'tv'; } // storage blocked: the address alone
}
const TV = tvAsked(); // fixed for the page's life: a TV never becomes a phone
export function isPhone() { return document.body.classList.contains('phone'); }
export function isTV() { return document.body.classList.contains('tv'); }
export function screenClass() { return TV ? 'tv' : PHONE_MQ.matches ? 'phone' : 'web'; }
export function portraitPlayer() { return isPhone() && !document.body.classList.contains('land'); }
function applyLayout() {
  if (M.on || M.d) mRest(); // rotation mid-motion: jump to the target, no portrait transforms left behind (§4.5)
  const was = isPhone(), screen = screenClass(), phone = screen === 'phone', land = phone && LAND_MQ.matches;
  for (const c of ['web', 'phone', 'tv']) document.body.classList.toggle(c, c === screen);
  document.body.classList.toggle('land', land);
  document.body.classList.toggle('can-fs', !!document.documentElement.requestFullscreen);
  $('pBack').setAttribute('aria-label', phone ? 'Minimise the player' : 'Back');
  if (portraitPlayer() && P.list) closeList(false); // rotation: the strip becomes the queue under the video
  if (S.data && was !== phone) { renderBrowse(true); if (Q.items.length) { renderQueueList(); renderNow(); } }
  if (typeof applySide === 'function' && was !== phone) applySide();
  if (P.open && portraitPlayer()) requestAnimationFrame(scrollListToCurrent); // CSS only: the YouTube player is never re-created
}
export function start5() {
PHONE_MQ.addEventListener('change', applyLayout);
}
/** Wide windows (1600 px) get the Now playing column. */
const WIDE_MQ = matchMedia('(min-width: 1600px)');
function applySide() {
  const on = !isPhone() && WIDE_MQ.matches;
  if (on === document.body.classList.contains('side')) return;
  document.body.classList.toggle('side', on);
  renderSide();
}
export function start6() {
WIDE_MQ.addEventListener('change', applySide);
LAND_MQ.addEventListener('change', applyLayout);
applyLayout();
applySide();
}
