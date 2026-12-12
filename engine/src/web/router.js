import { $, TAGS, cap, esc, moodColor } from './util.js';
import { LS, P, PAGE_KEYS, PTABS, Q, S, SS_PAGE, isOwner, lang, reloaded } from './state.js';
import { SC0, TAB_PLACES, albumData, eraRange, mixerData, mountMore, mounts, playRecipe, recentOf, resetMounts, saveScope, setLastTab } from './lists.js';
import { renderListen } from './pages/mixer.js';
import { renderSearch, renderSearchStart, setSearchOpen, setSearchReturn } from './pages/search.js';
import { histSel, renderHistory } from './pages/history.js';
import { renderAlbum, renderAlbums } from './pages/albums.js';
import { drawHomeBg } from './favorites.js';
import { fromLabel, homeQueue, renderHome } from './pages/home.js';
import { renderArtist, renderArtists, setBubSeen } from './pages/artists.js';
import { CHART_ALIAS, chartData, renderCharts } from './pages/charts.js';
import { renderHealth } from './pages/health.js';
import { closeMenu } from './menu.js';
import { closePlayer, markPlaying, renderSide, startQueue } from './player.js';
import { closeMore, isPhone, syncLayers, watchActRow } from './layout.js';
import { byKey, fkey, focusEl, focusPage, focusQuiet, swapStep } from './remote.js';
import { renderPeople } from './pages/people.js';
import { ICON_L } from './ui/icons.js';

export function start1() {

// =====================================================================================================================
// Screens: rail, Listen, Search, Years, Artists, Health
// =====================================================================================================================
// ---- Back returns to where you were (dashboard-scroll-return.md): one scroll position per page, saved when you leave it
// (at the start of every click, key, Back and search), put back when you return to it. Programmatic scrolls are never
// recorded. Kept until reload; the browser's own restoration is off so it cannot write over ours. ----
history.scrollRestoration = 'manual';
}
const ymem = new Map(); // scroll identity → scrollY
let shownId = null, restoreNext = false;
export function setRestoreNext(v) { restoreNext = v; }
/** Which page this is: language + place + the item it shows. Chips and filters are not part of it (they redraw in place). */
function scrollId() {
  const l = S.lang;
  if (S.q) return `${l}|search|${S.q}`;
  if (S.place === 'home') return S.home ? `${l}|home|${S.home.kind}|${S.home.key ?? ''}|${S.home.mood ?? ''}|${S.home.era ?? ''}` : `${l}|home`;
  if (S.place === 'artists') return S.artist ? `${l}|artist|${S.artist.id}|${S.artist.role}` : `${l}|artists`;
  if (S.place === 'albums') return S.album ? `${l}|album|${S.album}` : `${l}|albums`;
  return `${l}|${S.place}`;
}
/** Rows that scroll sideways (Home's rows, Recent's pages): how far each was scrolled, by its section and place in it. */
const H_ROWS = '.hrow, .harts, .rpages';
const hRowKey = (r) => { const sec = r.closest('section'); return `${sec?.getAttribute('aria-label') ?? ''}|${sec ? [...sec.querySelectorAll(H_ROWS)].indexOf(r) : 0}`; };
const xmem = new Map(); // scroll identity → { row key → scrollLeft }
export function saveY() {
  if (!shownId) return;
  ymem.set(shownId, scrollY);
  const x = {};
  for (const r of $('screen').querySelectorAll(H_ROWS)) if (r.scrollLeft > 0) x[hRowKey(r)] = r.scrollLeft;
  xmem.set(shownId, x);
}
function forgetY(id) { ymem.delete(id); xmem.delete(id); }
/** The page on screen, for a reload (SS_PAGE): what S says plus its scroll. Saved after each render and as the page
 *  goes away (a reload fires pagehide), so the scroll is the last one. */
export function savePage() {
  if (!S.data || !shownId) return;
  saveY();
  const route = routeOf();
  if (location.hash !== route) history.replaceState(history.state, '', route); // the entry keeps its Back marker
  const o = { route, id: shownId, y: ymem.get(shownId) ?? 0, x: xmem.get(shownId) ?? {} };
  for (const k of PAGE_KEYS) o[k] = S[k];
  try { sessionStorage.setItem(SS_PAGE, JSON.stringify(o)); } catch { /* best-effort */ }
}
export function start2() {
addEventListener('pagehide', savePage);
document.addEventListener('visibilitychange', () => { if (document.hidden) savePage(); });
}

/** Put back the position saved for the page just drawn (top if none), drawing lazy rows down to it first. Android
 *  Chrome can still apply its own restoration a moment after Back, even with `scrollRestoration` manual (measured on
 *  the user's phone, 2026-12-08: restored to 1,281 px, then the browser moved it to 0 about 100 ms later), so the
 *  position is held for half a second: put back if something else moves it, released as soon as the user touches,
 *  scrolls or presses a key. */
export let holdY = null;
function restoreY() {
  const y = ymem.get(scrollId()) ?? 0;
  while (document.documentElement.scrollHeight < y + innerHeight && mountMore());
  scrollTo({ top: y, behavior: 'instant' });
  const x = xmem.get(scrollId()) ?? {};
  for (const r of $('screen').querySelectorAll(H_ROWS)) { const l = x[hRowKey(r)]; if (l) r.scrollTo({ left: l, behavior: 'instant' }); }
  const h = holdY = { y };
  const check = () => { if (holdY === h && Math.abs(scrollY - h.y) > 2) scrollTo({ top: h.y, behavior: 'instant' }); };
  requestAnimationFrame(check);
  for (const ms of [50, 150, 300, 500]) setTimeout(check, ms);
  setTimeout(() => { if (holdY === h) holdY = null; }, 600);
}
export function start3() {
['pointerdown', 'touchstart', 'wheel', 'keydown'].forEach((ev) => addEventListener(ev, () => { holdY = null; }, { capture: true, passive: true }));
}
export function renderBrowse(refresh = false) {
  if (!S.data) return;
  if ((S.place === 'health' || S.place === 'people') && !isOwner()) S.place = 'home'; // owner-only pages (§6.2)
  // Focus survives re-renders and the 60 s poll: remember what had it, redraw, then put it back (dashboard-remote.md §4.3).
  const a = document.activeElement;
  const keepRail = !!a && $('rail').contains(a), keep = a && (keepRail || $('screen').contains(a)) ? fkey(a) : null;
  localStorage.setItem(LS.lang, S.lang);
  renderRail();
  $('q').placeholder = 'Songs, albums, artists';
  document.body.dataset.place = S.q ? 'search' : S.place;
  document.body.classList.toggle('personal', !S.q && S.place === 'history');
  const homeRoot = !S.q && S.place === 'home' && !S.home;
  document.body.classList.toggle('home-root', homeRoot);
  document.body.style.setProperty('--wash', '#FF7A59'); // a mood list's setView recolours it
  if (homeRoot) drawHomeBg();
  $('qBack').hidden = !(isPhone() && (S.q || S.place === 'search')); // ‹ beside the field: back to the page before search (user, 2026-12-08)
  $('qClear').hidden = !S.q;
  $('qKey').hidden = !!S.q;
  resetMounts(refresh);
  // A refresh redraws the same page: a page that measures its layout before its rows are back (Years keeps the selected
  // year chip in view) lets the browser clamp the scroll to the short page. Put the scroll back once the rows are in.
  const keepY = refresh ? scrollY : null;
  if (S.q || S.place !== 'artists' || S.artist) setBubSeen(''); // coming back to Artists pops the bubbles in again
  if (S.q) renderSearch();
  else if (S.place === 'home') renderHome();
  else if (S.place === 'listen') renderListen();
  else if (S.place === 'search') renderSearchStart();
  else if (S.place === 'history') renderHistory();
  else if (S.place === 'albums') S.album ? renderAlbum() : renderAlbums();
  else if (S.place === 'artists') S.artist ? renderArtist() : renderArtists();
  else if (S.place === 'charts') renderCharts();
  else if (S.place === 'people') renderPeople();
  else renderHealth();
  if (S.from && !S.q && S.place !== 'home') { // opened from Home: its "←" link returns there, replacing the page's own
    const html = `<div><button class="linkbtn plain" data-backhome>${ICON_L(16)}${esc(fromLabel(S.from))}</button></div>`;
    const own = $('screen').firstElementChild?.querySelector(':scope > .linkbtn[data-place]');
    if (own) own.parentElement.outerHTML = html; else $('screen').insertAdjacentHTML('afterbegin', html);
  }
  hoistBack();
  // Phones scroll each chip row sideways: keep the selected chip in view (a Home list opened on Workout, say).
  for (const r of $('screen').querySelectorAll('.nrow')) {
    const on = r.querySelector('[aria-pressed=true]');
    if (on && r.scrollWidth > r.clientWidth && on.offsetLeft + on.offsetWidth > r.clientWidth) r.scrollLeft = Math.max(0, on.offsetLeft - r.offsetLeft - 24);
  }
  if (keepY !== null && scrollY !== keepY) scrollTo({ top: keepY, behavior: 'instant' });
  const back = restoreNext;
  restoreNext = false;
  if (back) restoreY();
  shownId = scrollId();
  savePage();
  markPlaying();
  renderSide();
  syncLayers();
  watchActRow();
  const want = S.focusNext;
  S.focusNext = null;
  if (want === 'initial' || want === 'memo') focusPage(want, back);
  else if (want === 'visible') { // a reload: focus the first row on screen, so the restored scroll stays (Play may be far above)
    const el = (S.q || S.place === 'home' && !S.home) ? null : [...$('screen').querySelectorAll('.row .play')].find((e) => e.getBoundingClientRect().top >= 0);
    if (el) focusQuiet(el); else focusPage('initial', back);
  }
  else if (want) { const el = byKey(want, $('main')); if (el) { if (back) focusQuiet(el); else focusEl(el); } else focusPage('initial', back); }
  else if (keep && (!document.activeElement || document.activeElement === document.body)) {
    const root = keepRail ? $('rail') : $('main');
    const el = byKey(keep, root) ?? byKey(swapStep(keep), root);
    if (el) focusEl(el, false); else if (!keepRail) focusPage('memo');
  }
}
/** Back in the box title (user, 2026-12-08; canvas "Muzic: Mixer years, search button, overlay back"): a page's "‹ Home"
 *  / "‹ Artists" row goes, and a round ‹ with the same target leads the first box's title (or its first chip row), so the
 *  list starts a row higher. On phones a copy floats top-left once that one scrolls away (#fback); the slim bar carries
 *  its own. A page with no box (Health) keeps its link. */
let backObs = null;
function hoistBack() {
  backObs?.disconnect(); backObs = null;
  $('fback').hidden = true; $('fback').replaceChildren();
  const sc = $('screen');
  const b = sc.querySelector(':scope > div > .linkbtn.plain:is([data-place], [data-backhome]), :scope > .pghead > .hback');
  const head = sc.querySelector('.selcard .schead');
  if (!b || !head) return;
  const btn = document.createElement('button');
  for (const a of b.attributes) if (a.name.startsWith('data-')) btn.setAttribute(a.name, a.value);
  btn.className = `oback${b.classList.contains('hback') ? ' hback' : ''}`; // hback: a More page's way back, phones only
  btn.setAttribute('aria-label', b.getAttribute('aria-label') ?? `Back to ${b.textContent.trim()}`);
  btn.innerHTML = ICON_L(20);
  const pg = b.parentElement;
  if (!pg.classList.contains('pghead')) pg.remove();
  else { b.remove(); if (!pg.querySelector('.htot')) pg.replaceWith(...pg.childNodes); } // History keeps its total; elsewhere no empty row
  const band = head.querySelector(':scope > .tband');
  if (band) { const row = document.createElement('div'); row.className = 'tbrow'; band.before(row); row.append(btn, band); const end = head.querySelector(':scope > .tbrow > .ppl-end, :scope > .ppl-end'); if (end && end.parentElement !== row) row.append(end); }
  else (head.querySelector('.nrow') ?? head).prepend(btn);
  btn.dataset.fk = 'oback';
  if (!isPhone()) return;
  const f = btn.cloneNode(true);
  f.removeAttribute('data-fk'); f.tabIndex = -1; // the one in the title takes focus; this is for the thumb
  $('fback').append(f);
  backObs = new IntersectionObserver(([en]) => { $('fback').hidden = en.isIntersecting || en.boundingClientRect.top > 0; });
  backObs.observe(btn);
}
/** The language switch in native script (हि / తె), never "Hi" / "Te"; the name shows when the menu is expanded. */
export const GLYPH = { hindi: 'हि', telugu: 'తె', english: 'En' };
/** The web switch in the top-right corner spells the language out in its own script. */
export const NATIVE = { hindi: 'हिंदी', telugu: 'తెలుగు', english: 'English' };
function renderRail() {
  const d = S.data, L = lang();
  // The switch lists English first, then the others in the data's order (user, 2026-12-08).
  const switchLangs = [...d.languages].sort((a, b) => (b.language === 'english') - (a.language === 'english'));
  const langKey = switchLangs.map((l) => l.language).join('|');
  if ($('langs').dataset.k !== langKey) { // built once: a poll must not replace a focused button
    $('langs').dataset.k = langKey;
    $('langs').innerHTML = switchLangs.map((l) =>
      `<button data-lang="${esc(l.language)}" aria-label="${esc(cap(l.language))}"><span class="gl-${esc(l.language)}">${esc(NATIVE[l.language] ?? cap(l.language))}</span></button>`).join('');
  }
  if ($('plangs').dataset.k !== langKey) {
    $('plangs').dataset.k = langKey;
    $('plangs').innerHTML = switchLangs.map((l) => `<button data-lang="${esc(l.language)}" aria-label="${esc(cap(l.language))}"><span class="gl-${esc(l.language)}" aria-hidden="true">${esc(GLYPH[l.language] ?? cap(l.language).slice(0, 2))}</span></button>`).join('');
  }
  document.querySelectorAll('#langs button, #plangs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === S.lang)));
  document.querySelectorAll(':is([data-place="people"], [data-place="health"]):is(#rail button, #moreSheet button)').forEach((b) => { b.hidden = !isOwner(); });
  $('rdiv').hidden = !isOwner(); // the line between History and the owner's two pages
  const tab = S.q ? 'search' : ['artists', 'charts', 'history', 'health', 'people'].includes(S.place) ? 'more' : S.place;
  if (!S.q && TAB_PLACES.includes(S.place) && S.place !== 'search') setLastTab(S.place); // a More page's ‹ never lands on the empty Search tab
  document.querySelectorAll('#tabs [data-tab]').forEach((b) => { if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  document.querySelectorAll('.places button').forEach((b) => { if (!S.q && b.dataset.place === S.place) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
}
// ---- ROUTES: the page in the URL (user, 2026-12-08), for reloads and links to copy. Written with replaceState after
// every render, never pushed: phone Back keeps its own layer entries. `#/<language>/<page>[/…]`; a mood last when one
// is chosen ("any" where the page needs one). Chips that only narrow (♥) stay out. ----
const HOME_ROW = { new: 'new-hits', mood: 'moods', moodtag: 'moods', all: 'all-time', tag: 'all-time' };
const seg = (x) => encodeURIComponent(String(x).replace(/_/g, '-'));
const unseg = (x) => decodeURIComponent(x ?? '').replace(/-/g, '_');
const moodSeg = (m) => (m && m !== 'all' ? [seg(m)] : []);
export function routeOf() {
  const h = S.home, parts = [S.lang];
  if (S.q) parts.push('search', encodeURIComponent(S.q));
  else if (S.place === 'home') {
    if (h?.kind === 'fav') parts.push('favorites');
    else if (h?.kind === 'mix') parts.push('daily-mix');
    else if (h?.kind === 'chart') parts.push(h.key === 'albums' ? 'top-10' : 'top-25');
    else if (h?.kind === 'era') parts.push('eras', h.mood === 'all' ? 'any' : seg(h.mood), h.era);
    else if (h?.kind === 'list') { const [k, sub] = h.key.split(':'); parts.push(HOME_ROW[k] ?? k, sub === 'all' ? 'any' : seg(sub)); }
  } else if (S.place === 'listen') { // the years as their chip writes them: a year, an era, last12 or all (Years joined the Mixer)
    const r = eraRange(S.sc.listen.era);
    parts.push('mixer', r && r[0] === r[1] ? r[0] : S.sc.listen.era, S.listen && S.listen !== 'all' ? seg(S.listen) : 'any');
  } else if (S.place === 'search') parts.push('search');
  else if (S.place === 'albums') {
    if (S.album) { const i = S.album.indexOf('|'); parts.push('album', S.album.slice(0, i), encodeURIComponent(S.album.slice(i + 1)), ...moodSeg(S.sc.album.mood)); }
    else parts.push('albums', S.aera ?? S.ayear);
  } else if (S.place === 'artists') { if (S.artist) parts.push('artist', S.artist.role, encodeURIComponent(S.artist.id), ...moodSeg(S.sc.artist.mood)); else parts.push('artists'); }
  else if (S.place === 'people' && S.person) parts.push('people', S.person, ...(PTABS.includes(S.ptab) && S.ptab !== 'listening' ? [S.ptab] : [])); // a person's tab (phase 6 §5.2)
  else parts.push(S.place);
  return `#/${parts.filter((x) => x != null && x !== '').join('/')}`;
}
/** Open the page a URL names. False for an empty or unknown one (the caller keeps Home). Values are checked by the
 *  pages themselves: an album or year that is gone falls back to its list, as it does today. */
export function applyRoute(hash) {
  const p = (hash || '').replace(/^#\/?/, '').split('/').filter(Boolean);
  if (!p.length) return false;
  if (p[0] === 'people' || p[0] === 'health') p.unshift(S.lang ?? ''); // the owner pages' bare URLs: #/people, #/health
  const [lng, page, a, b, c] = p;
  const span = (x) => (/^\d{4}-\d{4}$/.test(x ?? '') ? { era: x, year: null } : /^\d{4}$/.test(x ?? '') ? { era: null, year: Number(x) } : null);
  const st = { place: 'home', home: null, from: null, artist: null, album: null, q: '' };
  if (!page) { /* the language's Home */ }
  else if (page === 'favorites') st.home = { kind: 'fav' };
  else if (page === 'daily-mix') st.home = { kind: 'mix' };
  else if (page === 'top-25' || page === 'top-10') st.home = { kind: 'chart', key: page === 'top-10' ? 'albums' : 'week' };
  else if (page === 'eras' && span(b)?.era) st.home = { kind: 'era', mood: a === 'any' ? 'all' : unseg(a), era: b };
  else if (['new-hits', 'moods', 'all-time'].includes(page)) {
    const sub = !a || a === 'any' ? 'all' : unseg(a), tag = TAGS.includes(sub);
    const k = page === 'new-hits' ? 'new' : page === 'moods' ? (tag ? 'moodtag' : 'mood') : (tag ? 'tag' : 'all');
    st.home = { kind: 'list', key: `${k}:${sub}` };
  } else if (page === 'mixer' || page === 'years') { // old Years links open the Mixer on that year or era
    st.place = 'listen';
    const y = span(a);
    if (y) S.sc.listen.era = y.era ?? `${y.year}-${y.year}`; else if (a === 'all' || a === 'last12') S.sc.listen.era = a; // LAST12, not yet defined here
    if (b) st.listen = b === 'any' ? 'all' : unseg(b); else if (page === 'years') st.listen = 'all';
  } else if (page === 'search' && !a) st.place = 'search';
  else if (page === 'albums') { const y = span(a); st.place = 'albums'; if (y) { st.ayear = y.year; st.aera = y.era; } }
  else if (page === 'album' && span(a)?.year && b) { st.place = 'albums'; st.album = `${a}|${decodeURIComponent(b)}`; st.ayear = Number(a); st.aera = null; S.sc.album.mood = c ? unseg(c) : 'all'; }
  else if (page === 'artists') st.place = 'artists';
  else if (page === 'artist' && b) { st.place = 'artists'; st.artist = { id: decodeURIComponent(b), role: a === 'composed' ? 'composed' : 'sung' }; st.role = st.artist.role; S.sc.artist.mood = c ? unseg(c) : 'all'; }
  else if (page === 'search' && a) st.q = decodeURIComponent(a);
  else if (['charts', 'history', 'health'].includes(page)) st.place = page;
  else if (page === 'people') { st.place = 'people'; st.person = /^[0-9a-f-]{36}$/i.test(a ?? '') ? a : null; st.ptab = PTABS.includes(b) ? b : 'listening'; }
  else return false;
  if (lng) S.lang = lng;
  Object.assign(S, st);
  $('q').value = S.q;
  return true;
}
export function start4() {
// Opening: a reload of the same page takes everything back from session storage, with its scroll; another URL (a
// copied link) opens its page from the top; no URL opens Home.
if (reloaded?.route && reloaded.route === location.hash) {
  for (const k of PAGE_KEYS) if (k in reloaded) S[k] = reloaded[k];
  applyRoute(location.hash); // the moods the link names
  for (const k of ['from', 'plang', 'hday']) if (k in reloaded) S[k] = reloaded[k];
  if (reloaded.id) { ymem.set(reloaded.id, reloaded.y ?? 0); xmem.set(reloaded.id, reloaded.x ?? {}); restoreNext = true; if ((reloaded.y ?? 0) > 200) S.focusNext = 'visible'; }
} else applyRoute(location.hash);
if (S.place === 'years') S.place = 'listen'; // the Years page joined the Mixer (user, 2026-12-08)
if (!['home', 'listen', 'search', 'history', 'albums', 'artists', 'charts', 'health', 'people'].includes(S.place)) S.place = 'home';
}
const scopeKey = () => (S.q ? 'search' : S.place === 'listen' ? 'listen' : S.place === 'history' ? 'history' : S.place === 'albums' ? 'album' : S.place === 'charts' ? 'charts' : 'artist');

// =====================================================================================================================
// Events
// =====================================================================================================================
/** Open a page: scroll to the top, draw it, then focus its current choice ('initial') or its last focus ('memo'). */
export function nav(focus = 'initial') { S.focusNext = focus; scrollTo(0, 0); renderBrowse(); }
/** Go back to a page (dashboard-scroll-return.md): draw it, then put back the scroll position it was left at. */
export function navBack(focus = 'memo') { S.focusNext = focus; restoreNext = true; renderBrowse(); }
/** A tab, rail or More place, or a page's "‹" link: back at the place's position. The place you are already on (its
 *  top level) goes to its top and forgets the position, as phone apps do. */
export function go(place) {
  if (place === 'search' && S.place !== 'search' && !S.q) setSearchReturn({ place: S.place, home: S.home, from: S.from, artist: S.artist, album: S.album });
  else if (place !== 'search') setSearchReturn(null);
  const again = !S.q && S.place === place && !S.home && !S.from && !S.artist && !S.album && !S.person;
  closeMore(false); if (place === 'history') S.plang = 'all'; S.place = place; S.home = null; S.from = null; S.artist = null; S.album = null; S.person = null; S.customOpen = false; clearSearch(false);
  if (again) { forgetY(scrollId()); for (const r of $('screen').querySelectorAll(H_ROWS)) r.scrollLeft = 0; nav('memo'); } else navBack(); // again: rows back to their start too (Home keeps them across its own redraws)
}
/** Leave search; drawn (`render`), the page under it comes back at its position. */
export function clearSearch(render = true) { S.q = ''; $('q').value = ''; S.sc.search = { ...SC0.search }; setSearchOpen({ id: '', artists: false, albums: false }); S.customOpen = false; if (render) { restoreNext = true; renderBrowse(); } }
/** Change the current list's scope (mood or years) and redraw it. */
export function setScope(patch) { Object.assign(S.sc[scopeKey()], patch); saveScope(); renderBrowse(); }
export function openListen(key, era) { clearSearch(false); S.place = 'listen'; S.listen = key; S.sc.listen.era = era; S.customOpen = false; saveScope(); nav(); }
/** Go to list: open the page the playing queue came from, as it was set (language, mood, years), scrolled so the
 *  playing song is row 5 (dashboard-player-polish.md §4.6). */
export function openQueuePage() {
  const r = Q.recipe;
  if (!r || !S.data) return;
  closeMenu(); closeMore(false);
  if (P.open) closePlayer(); // the phone player's list chip: down to the mini bar, the song plays on
  let chart = r.kind === 'chart' ? CHART_ALIAS[r.chart] ?? r.chart : null;
  if (r.kind === 'history') S.plang = r.lang ?? 'all'; // History: the language chip, never the global switch
  else if (r.lang && r.lang !== 'all' && r.lang !== S.lang) S.lang = r.lang;
  clearSearch(false);
  Object.assign(S, { from: null, home: null, artist: null, album: null, customOpen: false });
  const fav = !!r.fav;
  if (r.kind === 'listen') { S.place = 'listen'; S.listen = r.mood; S.sc.listen.era = r.era; S.sc.listen.fav = fav; }
  else if (r.kind === 'year') { S.place = 'listen'; S.listen = r.mood ?? 'all'; S.sc.listen.era = r.era ?? `${r.year}-${r.year}`; S.sc.listen.fav = fav; } // a Years queue kept in Recent
  else if (r.kind === 'artist') { S.place = 'artists'; S.artist = { id: r.id, role: r.role, fav: !!r.fav }; S.role = r.role; Object.assign(S.sc.artist, { mood: r.mood, era: r.era }); }
  else if (r.kind === 'album') { S.place = 'albums'; S.album = r.key; S.sc.album.mood = r.mood; S.sc.album.fav = fav; }
  else if (r.kind === 'search') { S.q = r.q; $('q').value = r.q; Object.assign(S.sc.search, { mood: r.mood, era: r.era }); }
  // New hits and All time hits left Charts (charts-weekly.md §1): their Recent queues go to Home's lists of the same mood.
  else if (chart === 'new_hits' || chart === 'alltime') { S.place = 'home'; S.home = { kind: 'list', key: `${chart === 'new_hits' ? 'new' : 'all'}:${r.mood ?? 'all'}`, fav }; chart = null; }
  // Year in songs left Charts too (user, 2026-12-08): its Recent queues open the Mixer on that year.
  else if (chart === 'year') { S.place = 'listen'; S.listen = 'all'; S.sc.listen.era = `${r.year}-${r.year}`; S.sc.listen.fav = fav; chart = null; }
  else if (chart) {
    S.place = 'charts';
    if (chart === 'week') Object.assign(S.sc.charts, { top: r.span === 'q' ? 'q' : 'all', wfav: fav });
    if (chart === 'trending') { Object.assign(S.sc.charts, { top: 'jumps', wfav: fav }); chart = 'week'; }
    if (chart === 'miles') Object.assign(S.sc.charts, { mile: r.mile === 'club' ? 'club' : 'week', mfav: fav });
  }
  else if (r.kind === 'home') { S.place = 'home'; S.home = { kind: 'list', key: r.key, fav }; }
  else if (r.kind === 'fav') { S.place = 'home'; S.home = { kind: 'fav' }; S.favMood = r.mood; }
  else if (r.kind === 'mix') { S.place = 'home'; S.home = { kind: 'mix' }; }
  else if (r.kind === 'era') { S.place = 'home'; S.home = { kind: 'era', mood: r.mood, era: r.era, fav }; }
  else if (r.kind === 'history') { const h = histSel(r); S.place = 'history'; S.hday = h.day; Object.assign(S.sc.history, { mood: h.mood, fav: h.fav, repeats: h.repeats }); }
  else return;
  saveScope();
  nav();
  scrollToPlaying(chart);
}
/** Scroll the page so the playing song's row sits fifth (four rows of room above it); songs 1–4 leave the list at its
 *  top. Rows not yet mounted are mounted first. `sec`: a Charts section to look in. */
function scrollToPlaying(sec) {
  const v = Q.items[Q.index]?.videoId, host = sec ? $('screen').querySelector(`[data-sec="${sec}"]`) : $('screen');
  if (!v || !host) return;
  const find = () => host.querySelector(`.row[data-v="${CSS.escape(v)}"]`);
  let row = find();
  const owner = !sec && !row ? mounts.find((m) => m.entries.some((e) => e.includes(`data-v="${esc(v)}"`))) : null; // the list that holds it
  while (!row && owner && owner.more()) row = find();
  if (!row) { if (sec) scrollTo({ top: Math.max(0, host.getBoundingClientRect().top + scrollY - 16), behavior: 'instant' }); return; }
  const top = row.getBoundingClientRect().top + scrollY - 4 * (row.offsetHeight || 56) - 8; // 56: only before a row is measured
  scrollTo({ top: Math.max(0, top), behavior: 'instant' });
}
/** The Mixer on one year (a row's ⋯ menu, a Charts mood column): Years joined the Mixer (user, 2026-12-08). */
export function openYear(year, mood) { openListen(mood ?? S.listen ?? 'all', `${year}-${year}`); }
/** "From – to" steppers: move one end by a year; the other end follows so the range never inverts. */
export function stepEra(end, by) {
  const L = lang(), years = L.years.map((y) => y.year), lo = Math.min(...years), hi = Math.max(...years);
  let [f, t] = eraRange(S.sc[scopeKey()].era) ?? [lo, hi];
  if (end === 'from') { f = Math.min(hi, Math.max(lo, f + by)); t = Math.max(t, f); } else { t = Math.min(hi, Math.max(lo, t + by)); f = Math.min(f, t); }
  setScope({ era: `${f}-${t}` });
}
/** Remote ▶ (or P) on a focused tile or Recent card starts it without opening the list first. */
export function startFocused(t) {
  const tile = t.closest?.('#screen [data-listen]');
  if (tile) {
    const L = lang(), key = tile.dataset.listen;
    let era = S.sc.listen.era, d = mixerData(L, key, era);
    if (d && !d.songs.length) { era = 'all'; d = mixerData(L, key, era); }
    if (d?.songs.length) startQueue(d.songs, 0, { label: d.title, color: d.color ?? moodColor('all'), grouped: d.grouped, recipe: { kind: 'listen', lang: S.lang, mood: key, era } });
    return true;
  }
  const ht = t.closest?.('#screen [data-home]');
  if (ht) { const d = homeQueue(lang(), ht.dataset.home); if (d?.songs.length) startQueue(d.songs, 0, { label: d.label, color: d.color, recipe: d.recipe }); return true; }
  const hct = t.closest?.('#screen [data-hchart="week"]');
  if (hct) { const r = { kind: 'chart', lang: S.lang, chart: 'week' }, d = chartData(lang(), r); if (d?.songs.length) startQueue(d.songs, 0, { label: d.label, color: d.color, recipe: r }); return true; }
  const he = t.closest?.('#screen [data-hera]');
  if (he) {
    const [mood, era] = he.dataset.hera.split('|'), d = mixerData(lang(), mood, era);
    if (d?.songs.length) startQueue(d.songs, 0, { label: d.title, color: d.color ?? moodColor(mood), grouped: d.grouped, recipe: { kind: 'era', lang: S.lang, mood, era } });
    return true;
  }
  const at = t.closest?.('#screen .htile[data-album]');
  if (at) {
    const key = at.dataset.album, d = albumData(lang(), key, 'all');
    if (d.songs.length) startQueue(d.songs, 0, { label: d.title, color: moodColor('all'), recipe: { kind: 'album', lang: S.lang, key, mood: 'all' } });
    return true;
  }
  const rc = t.closest?.('#screen [data-recent]');
  if (rc) { const r = recentOf(S.lang).find((x) => x.rkey === rc.dataset.recent); if (r) playRecipe(r, r.shuffle); return true; }
  return false;
}
