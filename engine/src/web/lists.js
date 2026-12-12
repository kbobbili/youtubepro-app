import { ACCENT, ICON_MORE, ICON_PLAY, ICON_SHUF, PAGEC, TAGC, TAG_NAME, cap, compact, esc, moodColor, shuffled, thumb } from './util.js';
import { LS, S, SECS, V, isOwner, setSECS, setV } from './state.js';
import { RECENT_KEPT } from './core/listener.js';
import { histColor, histLabel, histSel, historyData, plangsOf } from './pages/history.js';
import { FAVC, HEART_PATH, ICON_HEART_FILL, LISTEN, favBtn, favData, isFav } from './favorites.js';
import { homeQueue } from './pages/home.js';
import { chartData } from './pages/charts.js';
import { moodBusy, moodK, moodNotSaved } from './menu.js';
import { markPlaying, startQueue } from './player.js';

export const pageTint = (mood, fav, page) => favTint(tint(mood), fav) ?? page;

// ---- Chunked row rendering: long lists (900+ songs) render 200 rows at a time as you scroll. One loader per list: a
// page can hold several (Search's Artists, Albums and Songs boxes), each with its own observer and count
// (dashboard-fixes-2026-12-10.md F4/F5). ----
const mountCounts = new Map(); // list key → rows shown, so a refresh redraws as many as were there
export let mounts = []; // the page's loaders, top to bottom
/** A new page: drop every loader; a refresh (`keepCounts`) keeps each list's count for its redraw. */
export function resetMounts(keepCounts) {
  for (const m of mounts) m.obs.disconnect();
  mounts = [];
  if (!keepCounts) mountCounts.clear();
}
export function mountRows(host, entries, key) {
  mounts = mounts.filter((m) => { const gone = m.host === host || !m.host.isConnected; if (gone) m.obs.disconnect(); return !gone; });
  const keep = mountCounts.get(key) ?? 0;
  let shown = 0;
  const sentinel = document.createElement('div');
  sentinel.className = 'sentinel';
  const more = (n) => {
    const end = Math.min(entries.length, shown + n);
    sentinel.remove();
    host.insertAdjacentHTML('beforeend', entries.slice(shown, end).join(''));
    shown = end;
    mountCounts.set(key, shown);
    if (shown < entries.length) host.appendChild(sentinel);
    markPlaying();
  };
  more(Math.max(200, keep));
  const m = { host, entries, more: () => { if (shown >= entries.length) return false; more(200); return true; } };
  m.obs = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) more(200); }, { rootMargin: '1200px' });
  m.obs.observe(sentinel);
  mounts.push(m);
  mounts.sort((a, b) => (a.host.compareDocumentPosition(b.host) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}
/** Render the next chunk now: of the list `el` (a row) is in, or with no `el` of the first list on the page that has
 *  rows left. False when there is nothing more to render. */
export const mountMore = (el) => (el ? mounts.find((m) => m.host.contains(el))?.more() ?? false : mounts.some((m) => m.more()));
export const credit = (s) => {
  const sung = s.singers.join(', '), music = s.composers.join(', ');
  return sung && music ? `${sung} · ${music}` : sung || (music ? `Music: ${music}` : '—');
};
export function hl(text) {
  const t = esc(text);
  if (!S.q) return t;
  const q = esc(S.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return t.replace(new RegExp(q, 'gi'), (m) => `<mark>${m}</mark>`);
}
/** A song's mood: dot and name, as on Years and Search. Hidden on phones. A button that opens the mood menu (A.1); a
 *  mouse target like the heart (the remote and phones use ⋯ → Mood). */
export const moodCell = (s) => (s.songKey && isOwner()
  ? `<button class="pl moodb${moodNotSaved(s) ? ' ns' : ''}" data-moodbtn data-mk="${esc(moodK(s))}" tabindex="-1" aria-haspopup="menu" aria-label="Mood: ${esc(moodName(s.mood))}"${moodBusy(s) ? ' disabled' : ''}><span class="dot" style="background:${moodColor(s.mood)}"></span><span class="mt">${esc(moodNotSaved(s) ? 'Not saved' : moodName(s.mood))}</span></button>`
  : `<span class="pl"><span class="dot" style="background:${moodColor(s.mood)}"></span>${esc(moodName(s.mood))}</span>`);
export function listenRow(s, i, n, md) {
  return `<div class="row g-listen${md ? ' md' : ''}" data-i="${i}" data-v="${esc(s.videoId)}" style="--c:${moodColor(s.mood)}">
    <span class="n num">${n}</span>${thumb(s.videoId)}
    <div class="tt"><button class="play" data-i="${i}">${esc(s.song)}</button>${filmYear(s)}</div>
    <div class="cr">${esc(credit(s))}</div>${md ? moodCell(s) : ''}<span class="vw">${compact(s.views)}</span>
    ${favBtn(s)}${moreBtn(i)}</div>`;
}
/** Film · year: the film name takes the ellipsis, the year always shows (dashboard-mobile.md §3.3). */
export const filmYear = (s) => `<div class="sub subflex"><span class="ell">${esc(s.film)}</span><span class="yr">&nbsp;· ${s.year}</span></div>`;
export const moreBtn = (i) => `<button class="more" data-more="${i}" tabindex="-1" aria-label="More" aria-haspopup="menu">${ICON_MORE}</button>`;
// ---- Scope: mood × years × artist, one narrowing bar on every song list (dashboard-redesign.md §9) ----
export const SC0 = { listen: { era: 'all', fav: false }, album: { mood: 'all', fav: false }, artist: { mood: 'all', era: 'all' }, search: { mood: 'all', era: 'all' }, history: { mood: 'all', fav: false, repeats: false },
  charts: { top: 'all', alb: 'week', mile: 'week', wfav: false, mfav: false, year: null, role: 'sung', win: 'all', yfav: false } }; // charts (charts-weekly.md): Top 25's and Top 10's chips, Milestones' view, Artists on top (year, yfav: Year in songs, retired)
export function start1() {
S.sc = (() => {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(LS.scope) || '{}') || {}; } catch { saved = {}; }
  return Object.fromEntries(Object.entries(SC0).map(([k, v]) => [k, Object.fromEntries(Object.keys(v).map((f) => [f, saved[k]?.[f] ?? v[f]]))]));
})();
}
export const saveScope = () => { try { localStorage.setItem(LS.scope, JSON.stringify(S.sc)); } catch { /* best-effort */ } };
export const byViews = (a, b) => b.views - a.views;
const byNewest = (a, b) => b.year - a.year || b.views - a.views;
export const title = (...parts) => parts.filter(Boolean).join(' · ');
export const moodKeys = (L) => L.lists.filter((l) => l.kind === 'mood').map((l) => l.key);
/** Eras: the newest from 2020 to now ("2020s"), then five-year spans back to the first year ("2015–19"). Keys are "from-to". */
export function eraBuckets(L) {
  const ys = L.years.map((y) => y.year), max = Math.max(...ys), min = Math.min(...ys);
  const out = [];
  let hi = max, lo = Math.max(min, Math.min(2020, max));
  out.push({ key: `${lo}-${hi}`, label: lo % 10 === 0 && hi - lo < 10 ? `${lo}s` : `${lo}–${String(hi).slice(2)}` });
  for (hi = lo - 1; hi >= min; hi = lo - 1) {
    lo = Math.max(min, hi - 4);
    out.push({ key: `${lo}-${hi}`, label: lo === hi ? `${lo}` : `${lo}–${String(hi).slice(2)}` });
  }
  return out;
}
/** The Mixer's "Last 12 months" (the This Year list): not a year range, so every range helper treats it as none. */
export const LAST12 = 'last12';
export const eraRange = (era) => (era && era !== 'all' && era !== LAST12 ? era.split('-').map(Number) : null);
export const inEra = (era) => { const r = eraRange(era); return r ? (s) => s.year >= r[0] && s.year <= r[1] : () => true; };
export function eraLabel(L, era) {
  const r = eraRange(era);
  if (!r) return '';
  return eraBuckets(L).find((b) => b.key === era)?.label ?? (r[0] === r[1] ? `${r[0]}` : `${r[0]}–${r[1]}`);
}
/** An artist's film years in a role: "2006–2026". */
export const yearsOf = (a, role) => { const f = a[`${role}First`], l = a[`${role}Last`]; return f === l ? `${f}` : `${f}–${l}`; };
export const moodName = (m) => (m === 'this_year' ? 'This Year' : cap(m));

// ---- The lists every screen and "Recent" play: one builder per way in ----
/** The Mixer (dashboard-mixer.md): a mood or all moods × years, all years or the last 12 months.
 *  Years: the mood playlists in their YouTube order (newest film year first, most viewed within a year), all moods
 *  merged in that order. Last 12 months: the This Year list in its order, cut to the mood. null: no such mood. */
export function mixerData(L, mood, era) {
  const moods = L.lists.filter((l) => l.kind === 'mood' && (mood === 'all' || l.key === mood));
  if (!moods.length) return null;
  let songs, grouped = true;
  if (era === LAST12) {
    songs = (L.lists.find((l) => l.kind === 'this_year')?.songs ?? []).filter((s) => mood === 'all' || s.mood === mood);
    grouped = false;
  } else if (mood !== 'all') songs = moods[0].songs.filter(inEra(era));
  else {
    const seen = new Set();
    songs = moods.flatMap((l) => l.songs).filter((s) => inEra(era)(s) && !seen.has(s.videoId) && seen.add(s.videoId)).sort(byNewest);
  }
  const r = eraRange(era);
  if (r && r[0] === r[1]) grouped = false; // one year (the Mixer's Year chips): most viewed first, no year heading
  const t = title(mood === 'all' ? '' : moodName(mood), era === LAST12 ? 'Last 12 months' : eraLabel(L, era)) || 'All moods';
  return { songs, title: t, color: mood === 'all' ? null : moodColor(mood), grouped, allMoods: mood === 'all' };
}
/** Older Mixer selections (This Year, the chart tiles) and Years-map links, in the Mixer's terms. */
export function mixerKey(L, mood, era) {
  if (mood === 'this_year') return { mood: 'all', era: era && era !== 'all' ? era : LAST12 };
  if (mood !== 'all' && !moodKeys(L).includes(mood)) return { mood: moodKeys(L).includes('romantic') ? 'romantic' : 'all', era: 'all' };
  return { mood, era: era ?? 'all' };
}
/** A year's or an era's songs (catalog), in one mood or all. A year: most viewed first. An era: newest year first, most
 *  viewed within a year (the mood playlists' order), with year headings. `sel` is { year } or { era }. */
function yearsData(L, sel, mood) {
  const [lo, hi] = sel.era ? eraRange(sel.era) : [sel.year, sel.year];
  const seen = new Set(), all = [];
  for (const y of L.years) if (y.year >= lo && y.year <= hi) for (const x of y.songs) {
    const s = L.byVid.get(x.videoId);
    if (s?.inCat && !seen.has(s.videoId)) { seen.add(s.videoId); all.push(s); }
  }
  const songs = all.filter((s) => mood === 'all' || s.mood === mood).sort(sel.era ? byNewest : byViews);
  const name = sel.era ? eraLabel(L, sel.era) : String(sel.year);
  return { all, songs, title: title(name, mood === 'all' ? '' : moodName(mood)), grouped: !!sel.era };
}
/** An artist's catalog songs, most viewed first. With `fav`, only the artist's favorites, album-only songs included
 *  (filtered by the mood their row shows). `base` is the catalog list, `favs` every favorite. */
export function artistData(L, id, role, mood, era, fav = false) {
  const key = role === 'sung' ? 'singerIds' : 'composerIds';
  const seenC = new Set(), seenF = new Set();
  const mine = L.all.filter((s) => s[key].includes(id));
  const base = mine.filter((s) => s.inCat && !seenC.has(s.videoId) && seenC.add(s.videoId));
  const favs = mine.filter((s) => isFav(s) && !seenF.has(s.songKey) && seenF.add(s.songKey));
  const all = fav ? favs : base;
  const songs = all.filter((s) => artistMoodOk(s, mood) && inEra(era)(s)).sort(byViews);
  const a = L.stats[id];
  return { a, base, favs, all, songs, title: title(a?.name, fav ? 'Favorites' : '', mood === 'all' ? '' : moodName(mood), eraLabel(L, era)), grouped: false };
}
export const artistMoodOk = (s, mood) => mood === 'all' || s.mood === mood; // album-only favorites: the mood their row shows
export const albumKey = (s) => `${s.year}|${s.film}`;
/** "Pritam" or "Manan Bhardwaj, Vishal Mishra +4". */
export const albumMusic = (a) => (a.music.length ? `${a.music.join(', ')}${a.musicMore ? ` +${a.musicMore}` : ''}` : '');
/** On the album's own page the title drops "(From "<film>")": the page already names the film. */
export const albumSong = (s) => s.song.replace(/\s*[([]\s*from\s+["“'][^"”']*["”']\s*[)\]]\s*$/i, '') || s.song;
/** An album's songs: the film's whole soundtrack as found on the label channels, most viewed first. */
export function albumData(L, key, mood) {
  const a = L.albums.get(key);
  const all = a ? a.songs : [];
  const songs = all.filter((s) => mood === 'all' || s.mood === mood);
  return { a, all, songs, title: title(a?.film, mood === 'all' ? '' : moodName(mood)) };
}
function searchIn(L, q, below) {
  q = q.toLowerCase();
  const seen = new Set();
  return L.all.filter((s) => (below || s.inCat) && s.hay.includes(q) && !seen.has(s.videoId) && seen.add(s.videoId)).sort(byNewest);
}
export function searchData(L, q, mood, era) {
  const found = searchIn(L, q, false); // listener pages show the catalog only (old Recent entries may carry below: true)
  const songs = found.filter((s) => (mood === 'all' || s.mood === mood) && inEra(era)(s));
  return { found, songs, title: title(`Search “${q}”`, mood === 'all' ? '' : moodName(mood), eraLabel(L, era)) };
}

// ---- Recent: the last queues you started (your own history, not suggestions); one tap restarts. Shown on Home, beside
// Made for you (dashboard-mixer.md §3). The Daily Mix is never kept: it sits on Home already (user, 2026-12-06). ----
export let RECENT_PAGE, RECENT_MAX;
export function start2() {
RECENT_PAGE = 4; RECENT_MAX = RECENT_KEPT; // per language: up to three 2 × 2 pages that scroll sideways, never a history page
// Recent lives on the dashboard server, shared by every device (listener-data.md §5.4); the list each browser kept before
// is dropped unsent. Identity is the recipe, so two lists sharing a label stay apart and Shuffle and plain are one card.
try { localStorage.removeItem('mc.recent'); } catch { /* storage off */ }
}
export const recentOf = (lang) => LISTEN.recent(lang);
export const remember = (recipe, label, color, shuffle) => LISTEN.startRecent(recipe, label, color, shuffle);
export function fromRecipe(r) {
  // History spans languages: `lang` is 'all' or one language (the language chips). Favorites is one language; an
  // older queue's 'all' still plays every language's.
  if (r.kind === 'history') { const sel = histSel(r), v = historyData(r.lang ?? 'all', sel); return { songs: v.queue, label: histLabel(sel, r.lang), color: histColor(sel) }; }
  if (r.kind === 'fav') { const d = favData(plangsOf(r.lang ?? 'all'), r.mood ?? 'all', r.lang); return { songs: d.songs, label: d.title, color: d.color }; }
  const L = S.data.languages.find((l) => l.language === r.lang);
  if (!L) return null;
  const fav = !!r.fav; // the ♥ filter, on any list but Favorites and the Daily Mix
  if (r.kind === 'listen') { const k = mixerKey(L, r.mood, r.era), d = mixerData(L, k.mood, k.era); return d && { songs: favOnly(d.songs, fav), label: favName(d.title, fav), color: favTint(d.color, fav) ?? moodColor('all'), grouped: d.grouped }; }
  if (r.kind === 'year') { const d = yearsData(L, r.era ? { era: r.era } : { year: r.year }, r.mood); return { songs: favOnly(d.songs, fav), label: favName(d.title, fav), color: pageTint(r.mood, fav, PAGEC.years), grouped: d.grouped }; }
  if (r.kind === 'artist') { const d = artistData(L, r.id, r.role, r.mood, r.era, !!r.fav); return d.a && { songs: d.songs, label: d.title, color: pageTint(r.mood, r.fav, PAGEC.artists), grouped: d.grouped }; }
  if (r.kind === 'album') { const d = albumData(L, r.key, r.mood); return d.a && { songs: favOnly(d.songs, fav), label: favName(d.title, fav), color: pageTint(r.mood, fav, PAGEC.albums) }; }
  if (r.kind === 'search') { const d = searchData(L, r.q, r.mood, r.era); return { songs: d.songs, label: d.title, color: moodColor(r.mood), grouped: true }; }
  if (r.kind === 'chart') { const d = chartData(L, r); return d && { songs: d.songs, label: d.label, color: d.color }; }
  if (r.kind === 'era') { const d = mixerData(L, r.mood, r.era); return d && { songs: favOnly(d.songs, fav), label: favName(d.title, fav), color: d.color ?? (fav ? FAVC : moodColor(r.mood)), grouped: d.grouped }; }
  if (r.kind === 'home' || r.kind === 'mix') {
    const d = homeQueue(L, r.kind === 'mix' ? 'mix' : r.key, r.kind === 'home' && fav);
    return d && { songs: d.songs, label: d.label, color: d.color };
  }
  return null;
}
export function playRecipe(r, shuffle) {
  const d = fromRecipe(r);
  if (!d?.songs.length) return;
  startQueue(shuffle ? shuffled(d.songs) : d.songs, 0, { label: d.label, color: d.color, grouped: d.grouped, shuffle, recipe: r });
}

/** What the current Browse screen plays: `list` is what rows index into, `play` what Play and Shuffle start. */
export const mkView = (o) => {
  const v = { list: o.list ?? [], play: o.play ?? o.list ?? [], label: o.label ?? '', color: o.color ?? ACCENT, grouped: !!o.grouped, recipe: o.recipe ?? null, onPlay: null };
  v.onPlay = o.onPlay ?? ((i) => startQueue(v.list, i, { label: v.label, color: v.color, grouped: v.grouped, recipe: v.recipe }));
  return v;
};
export function setView(o) {
  setV(mkView(o)); setSECS({});
  // The top glow follows a mood list's colour; Home itself and neutral lists keep the warm default.
  if (!document.body.classList.contains('home-root') && /^#[0-9a-f]{6}$/i.test(o.color ?? '') && o.color.toUpperCase() !== '#8A8F9C') document.body.style.setProperty('--wash', o.color);
}
export const viewOf = (el) => SECS[el?.closest?.('[data-sec]')?.dataset.sec] ?? V;

// ---- The narrowing bar: mood and years chips with counts, the same on every song list ----
export function chip(attr, val, on, label, n, dot) {
  return `<button class="chip" ${attr}="${esc(val)}" aria-pressed="${on}"${n === 0 && !on ? ' disabled' : ''}>${dot ? `<span class="dot" style="background:${dot}"></span>` : ''}${esc(label)}${n !== undefined ? `<span class="cn">${n}</span>` : ''}</button>`;
}
export const ICON_L = (n) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>`;
/** The tab pages (phone bottom bar, More aside) and the one a More page's back arrow returns to: the last one shown. */
export const TAB_PLACES = ['home', 'listen', 'search', 'albums'];
export let lastTab = 'home';
export function setLastTab(v) { lastTab = v; }
const TAB_NAME = { home: 'Home', listen: 'Mixer', search: 'Search', albums: 'Albums' };
/** A More page's back arrow (phones only; desktop has the menu). */
/** A More page's way back on phones (its place has no tab): "‹ Home", the tab it was opened from, styled like a detail
 *  page's back link. Hidden on wider screens, where the rail lists every place. */
export const moreBack = () => `<button class="linkbtn plain hback" data-moreback aria-label="Back to ${TAB_NAME[lastTab]}">${ICON_L(16)}${esc(TAB_NAME[lastTab])}</button>`;
const ICON_R = (n) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>`;
/** ◀ value ▶ with ◀ and ▶ as separate buttons (Right moves onto ▶, OK steps). `prev`/`next` are the attrs of each
 *  button, or null at the end of the range; `fk` names them so focus stays on the same button after the step. */
function stepper(o) {
  const b = (attr, fk, label, icon) => `<button class="sbtn" data-fk="${fk}" ${attr ?? 'disabled'} aria-label="${esc(label ?? '')}">${icon}</button>`;
  return `<span class="stepper${o.sm ? ' sm' : ''}" role="group" aria-label="${esc(o.label)}">${b(o.prev, `${o.fk}-prev`, o.prevLabel, ICON_L(o.sm ? 14 : 22))}<span class="sval">${o.value}</span>${b(o.next, `${o.fk}-next`, o.nextLabel, ICON_R(o.sm ? 14 : 22))}</span>`;
}
export function narrowBar(L, o) {
  const rows = [];
  if (o.moods) {
    const { sel, count } = o.moods, attr = o.moods.attr ?? 'data-nmood', pre = o.moods.pre ?? '';
    rows.push(['Mood', `${chip(attr, `${pre}all`, sel === 'all', 'Any mood', count('all'))}${(o.moods.keys ?? moodKeys(L)).map((m) => chip(attr, `${pre}${m}`, sel === m, moodName(m), count(m), moodColor(m))).join('')}`]);
  }
  if (o.eras) {
    const { sel, count } = o.eras;
    const buckets = eraBuckets(L);
    const years = L.years.map((y) => y.year), lo = Math.min(...years), hi = Math.max(...years);
    // `years` (the Mixer, user 2026-12-08): a third row, the open era's years. A chosen year is one of them, not "From – to".
    const r0 = eraRange(sel), oneYear = !!o.eras.years && !!r0 && r0[0] === r0[1] && years.includes(r0[0]);
    const custom = sel !== 'all' && sel !== LAST12 && !buckets.some((b) => b.key === sel) && !oneYear;
    const open = o.eras.years ? buckets.find((b) => b.key === sel) ?? (oneYear ? buckets.find((b) => { const [a, z] = eraRange(b.key); return r0[0] >= a && r0[0] <= z; }) : null) : null;
    const [f, t] = eraRange(sel) ?? [lo, hi];
    // "From – to" opens two year steppers in place of the chip (no dropdowns).
    const range = S.customOpen
      ? `<span class="range" role="group" aria-label="From – to" aria-pressed="${custom}">${stepper({ sm: true, label: 'From', fk: 'era-from', value: f,
          prev: f > lo ? 'data-erstep="from:-1"' : null, prevLabel: String(f - 1), next: f < hi ? 'data-erstep="from:1"' : null, nextLabel: String(f + 1) })}<span class="to">to</span>${stepper({ sm: true, label: 'To', fk: 'era-to', value: t,
          prev: t > lo ? 'data-erstep="to:-1"' : null, prevLabel: String(t - 1), next: t < hi ? 'data-erstep="to:1"' : null, nextLabel: String(t + 1) })}</span>`
      : `<button class="chip dashed" data-ecustom aria-pressed="${custom}">${custom ? esc(eraLabel(L, sel)) : 'From – to'}</button>`;
    const eraChip = (b) => { const c = chip('data-nera', b.key, sel === b.key, b.label, count(b.key)); return b === open && sel !== b.key ? c.replace('class="chip"', 'class="chip open"') : c; };
    rows.push(['Years', `${o.eras.last12 ? chip('data-nera', LAST12, sel === LAST12, 'Last 12 months', count(LAST12)) : ''}${chip('data-nera', 'all', sel === 'all', 'All years', count('all'))}${buckets.map(eraChip).join('')}${range}`]);
    const [oa, oz] = open ? eraRange(open.key) : [0, 0];
    if (open && oz > oa) rows.push(['Year', years.filter((y) => y >= oa && y <= oz).sort((a, b) => b - a).map((y) => chip('data-nera', `${y}-${y}`, sel === `${y}-${y}`, String(y), count(`${y}-${y}`))).join('')]);
  }
  if (o.lead) { if (rows.length) rows[0][1] = o.lead + rows[0][1]; else rows.push(['Favorites', o.lead]); }
  if (!rows.length) return '';
  if (o.extra && rows.length) rows[rows.length - 1][1] += `<span class="grow"></span>${o.extra}`;
  return `<div class="narrow" role="group" aria-label="Narrow">${rows.map(([label, r]) => `<div class="nrow" role="group" aria-label="${label}" data-band>${r}</div>`).join('')}</div>`;
}
/** The list box's first band (dashboard-list-box.md §4): the list's name, with short meta beside it (under it on phones);
 *  or an identity (`pic`: the album picture or artist avatar, `role`, `sub` under the name). `icon` leads the name,
 *  `color` paints it. `meta` and `sub` are HTML. `mood` ({ t, c }): the "Place · year · mood" titles end in the mood's
 *  name, in its colour (dashboard-phone-compact.md §4.4). */
export function titleBand(o) {
  const tag = o.tag ?? 'h1';
  if (o.pic) return `<div class="tband ident${o.alb ? ' alb' : ''}">${o.pic}<div class="tbx"><div class="role">${esc(o.role)}</div><${tag}>${esc(o.t)}</${tag}><div class="meta">${o.sub ?? ''}</div></div></div>`;
  const mw = o.mood?.t ? `${o.t ? ' · ' : ''}<span class="tmood" style="color:${o.mood.c}">${esc(o.mood.t)}</span>` : '';
  return `<div class="tband"><${tag}${o.color ? ` style="color:${o.color}"` : ''}>${o.icon ?? ''}<span>${esc(o.t)}${mw}</span></${tag}>${o.meta ? `<span class="tmeta">${o.meta}</span>` : ''}</div>`;
}
/** A box title's mood part: a mood or JioSaavn tag key → its name and colour; "all" (Any mood) → none. */
export const titleMood = (m) => (!m || m === 'all' ? null : TAG_NAME[m] ? { t: TAG_NAME[m], c: TAGC[m] } : { t: moodName(m), c: moodColor(m) });
/** The Play row (§3.2, option B): Play N, Shuffle, then grey facts neither says (a year span; never an obvious order). No title,
 *  and the song count is never repeated: Play N gives it. `extra` is HTML. */
export function playRow(n, extra = '', shuffle = true) {
  const btns = n ? `<div class="acts"><button class="btn" data-act="play-all" data-entry>${ICON_PLAY}Play ${n}</button>${shuffle ? `<button class="btn ghost shuf" data-act="shuffle" aria-label="Shuffle">${ICON_SHUF}<span class="slbl">Shuffle</span></button>` : ''}</div>` : '';
  return btns || extra ? `<div class="actrow prow" data-band>${btns}${extra ? `<span class="pmeta">${extra}</span>` : ''}</div>` : '';
}
/** A thin divider between two chip groups in one row (moods | JioSaavn tags; role | window). */
export const CHIP_DIV = '<span class="ndiv" aria-hidden="true"></span>';
/** One chip row inside a box, for chips that are not the shared Mood / Years rows. */
export const chipRow = (label, html) => `<div class="narrow" role="group" aria-label="Narrow"><div class="nrow" role="group" aria-label="${esc(label)}" data-band>${html}</div></div>`;
/** The ♥ filter (first on the Artist page, now on every song list but Favorites and the Daily Mix): only the list's
 *  favorites. It leads the box's first chip row, shows once the page has a favorite (`any`) or while on, and counts the
 *  favorites the other chips select (`n`: Play N once pressed). `attr` says whose it is. */
export function favFilter(attr, on, n, any) {
  if (!on && !any) return '';
  return `<button class="chip afav" ${attr} aria-pressed="${on}" aria-label="Favorites, ${n}"${!on && !n ? ' disabled' : ''}>${ICON_HEART_FILL(16, on ? '#111216' : FAVC)}<span class="cn">${n}</span></button>`;
}
export const favOnly = (songs, fav) => (fav ? songs.filter(isFav) : songs);
export const favCount = (songs) => songs.reduce((n, s) => n + (isFav(s) ? 1 : 0), 0);
/** A list's queue name and recipe with the ♥ filter on. */
export const favName = (t, fav) => (fav ? title(t, 'Favorites') : t);
export const favR = (fav) => (fav ? { fav: true } : {});
/** A list's colour with the ♥ filter: Favorites pink where the list would otherwise be neutral (Any mood), as on Artist. */
export const favTint = (c, fav) => c ?? (fav ? FAVC : null);
/** The selection card (dashboard-look.md §3.3): narrowing chips, title and Play in a header tinted with `color` (null:
 *  neutral), the rows below. `o.plain` drops the header; `o.cls` / `o.attrs` decorate the section. */
export function selCard(color, head, body, o = {}) {
  const cls = `selcard${color ? '' : ' neutral'}${o.plain ? ' plain' : ''}${o.cls ? ` ${o.cls}` : ''}`;
  return `<section class="${cls}"${color ? ` style="--c:${color}"` : ''}${o.attrs ?? ''}><div class="schead">${o.peek ?? ''}${head}</div><div class="scbody">${body}</div></section>`;
}
/** Peek stickers (dashboard-peek-art.md, "Box header peek art" canvas, B · Sticker): one picture per box, drawn in
 *  currentColor (the header's --c) so it follows the page or mood colour, whatever those colours become. */
const PEEK = {
  years: (big, small) => `<g transform="rotate(-9 105 90)" font-family="Space Grotesk, sans-serif" font-weight="700"><text x="50" y="46" font-size="44" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="1.5">${small}</text><text x="8" y="134" font-size="100" fill="currentColor" fill-opacity=".3">${big}</text></g>`,
  albums: () => '<rect x="14" y="34" width="118" height="118" rx="8" transform="rotate(-10 73 93)" fill="currentColor" fill-opacity=".16" stroke="currentColor" stroke-opacity=".4" stroke-width="1.5"/><circle cx="148" cy="112" r="66" fill="currentColor" fill-opacity=".3"/><circle cx="148" cy="112" r="46" fill="none" stroke="currentColor" stroke-opacity=".35"/><circle cx="148" cy="112" r="20" fill="currentColor" fill-opacity=".45"/><circle class="hole" cx="148" cy="112" r="7"/><path class="shine" d="M106 72 A60 60 0 0 1 150 50"/>',
  singer: () => '<g transform="rotate(14 140 80)"><rect x="112" y="14" width="60" height="92" rx="30" fill="currentColor" fill-opacity=".3"/><path d="M118 40h48M114 56h56M114 72h56M118 88h48" stroke="currentColor" stroke-opacity=".5" stroke-width="2"/><rect x="104" y="104" width="76" height="12" rx="6" fill="currentColor" fill-opacity=".45"/><rect x="134" y="116" width="16" height="44" fill="currentColor" fill-opacity=".35"/></g><g transform="translate(0 0)"><path d="M44 92V44l34-8v48" fill="none" stroke="currentColor" stroke-opacity=".5" stroke-width="3" stroke-linejoin="round"/><circle cx="36" cy="93" r="9" fill="currentColor" fill-opacity=".45"/><circle cx="70" cy="85" r="9" fill="currentColor" fill-opacity=".45"/></g>',
  composer: () => '<g transform="rotate(-10 130 105)"><rect x="40" y="50" width="180" height="110" rx="10" fill="currentColor" fill-opacity=".2" stroke="currentColor" stroke-opacity=".4" stroke-width="1.5"/><path d="M62.5 50v110M85 50v110M107.5 50v110M130 50v110M152.5 50v110M175 50v110M197.5 50v110" stroke="currentColor" stroke-opacity=".35" stroke-width="1.5"/><rect x="55.5" y="50" width="14" height="58" rx="2" fill="currentColor" fill-opacity=".55"/><rect x="78" y="50" width="14" height="58" rx="2" fill="currentColor" fill-opacity=".55"/><rect x="123" y="50" width="14" height="58" rx="2" fill="currentColor" fill-opacity=".55"/><rect x="145.5" y="50" width="14" height="58" rx="2" fill="currentColor" fill-opacity=".55"/><rect x="168" y="50" width="14" height="58" rx="2" fill="currentColor" fill-opacity=".55"/></g><g transform="translate(-14 -30)"><path d="M44 92V44l34-8v48" fill="none" stroke="currentColor" stroke-opacity=".5" stroke-width="3" stroke-linejoin="round"/><circle cx="36" cy="93" r="9" fill="currentColor" fill-opacity=".45"/><circle cx="70" cy="85" r="9" fill="currentColor" fill-opacity=".45"/></g>',
  moods: () => '<g transform="translate(-2 -46) rotate(-22 130 130)"><path d="M66 122A64 64 0 0 1 194 122" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="9" stroke-linecap="round"/><rect x="50" y="102" width="32" height="56" rx="13" fill="currentColor" fill-opacity=".4"/><rect x="178" y="102" width="32" height="56" rx="13" fill="currentColor" fill-opacity=".4"/><rect x="60" y="112" width="12" height="36" rx="6" fill="currentColor" fill-opacity=".35"/><rect x="188" y="112" width="12" height="36" rx="6" fill="currentColor" fill-opacity=".35"/><path d="M36 112Q28 130 36 148M22 102Q10 130 22 158" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="4" stroke-linecap="round"/></g>',
  favorites: () => `<g transform="translate(20 0) scale(1.3)"><path d="${HEART_PATH}" fill="none" stroke="currentColor" stroke-opacity=".55" stroke-width="1.3"/></g><g transform="translate(46 20) rotate(-14 28 28) scale(2.4)"><path d="${HEART_PATH}" fill="currentColor" fill-opacity=".22"/></g><g transform="translate(96 40) scale(5)"><path d="${HEART_PATH}" fill="currentColor" fill-opacity=".32"/></g>`,
  trending: () => '<rect x="30" y="100" width="28" height="60" rx="5" fill="currentColor" fill-opacity=".2"/><rect x="70" y="76" width="28" height="84" rx="5" fill="currentColor" fill-opacity=".26"/><rect x="110" y="52" width="28" height="108" rx="5" fill="currentColor" fill-opacity=".32"/><rect x="150" y="28" width="28" height="132" rx="5" fill="currentColor" fill-opacity=".38"/><path d="M18 92 72 58l32 16 74-56M152 16h28v28" fill="none" stroke="currentColor" stroke-opacity=".75" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>',
  newhits: () => '<g transform="rotate(-12 138 104)"><path d="M138 44L149.1 55.3L164 49.9L169.2 64.9L184.9 66.6L183 82.3L196.5 90.6L188 104L196.5 117.4L183 125.7L184.9 141.4L169.2 143.1L164 158.1L149.1 152.7L138 164L126.9 152.7L112 158.1L106.8 143.1L91.1 141.4L93 125.7L79.5 117.4L88 104L79.5 90.6L93 82.3L91.1 66.6L106.8 64.9L112 49.9L126.9 55.3Z" fill="currentColor" fill-opacity=".3"/><circle cx="138" cy="104" r="40" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="1.5"/><path d="M138 78Q138 104 164 104Q138 104 138 130Q138 104 112 104Q138 104 138 78Z" fill="currentColor" fill-opacity=".7"/></g><path d="M46 32Q46 46 60 46Q46 46 46 60Q46 46 32 46Q46 46 46 32Z" fill="currentColor" fill-opacity=".55"/><path d="M66 83Q66 92 75 92Q66 92 66 101Q66 92 57 92Q66 92 66 83Z" fill="currentColor" fill-opacity=".4"/>',
  alltime: () => '<circle cx="140" cy="118" r="72" fill="currentColor" fill-opacity=".3"/><circle cx="140" cy="118" r="60" fill="none" stroke="currentColor" stroke-opacity=".3"/><circle cx="140" cy="118" r="49" fill="none" stroke="currentColor" stroke-opacity=".3"/><circle cx="140" cy="118" r="26" fill="currentColor" fill-opacity=".5"/><circle class="hole" cx="140" cy="118" r="6"/><path d="M52 22l7 15 16 2-12 11 3 16-14-8-14 8 3-16-12-11 16-2z" fill="currentColor" fill-opacity=".55"/><path d="M52 22l7 15 16 2-12 11 3 16-14-8-14 8 3-16-12-11 16-2z" transform="translate(68 -2) scale(.55) rotate(14 52 44)" fill="currentColor" fill-opacity=".42"/>',
  mixer: () => '<path d="M44 12v150M88 12v150M132 12v150M176 12v150" stroke="currentColor" stroke-opacity=".24" stroke-width="3" stroke-linecap="round"/><rect x="31" y="97" width="26" height="13" rx="3.5" fill="currentColor" fill-opacity=".46"/><rect x="75" y="41" width="26" height="13" rx="3.5" fill="currentColor" fill-opacity=".46"/><rect x="119" y="71" width="26" height="13" rx="3.5" fill="currentColor" fill-opacity=".46"/><rect x="163" y="111" width="26" height="13" rx="3.5" fill="currentColor" fill-opacity=".46"/>',
  history: () => '<g transform="rotate(-8 120 100)"><rect x="34" y="34" width="180" height="116" rx="12" fill="currentColor" fill-opacity=".2" stroke="currentColor" stroke-opacity=".45" stroke-width="1.5"/><rect class="hole" x="58" y="56" width="132" height="44" rx="22" style="fill-opacity:.45"/><circle cx="84" cy="78" r="14" fill="currentColor" fill-opacity=".5"/><circle cx="164" cy="78" r="14" fill="currentColor" fill-opacity=".5"/><circle class="hole" cx="84" cy="78" r="5"/><circle class="hole" cx="164" cy="78" r="5"/><path d="M74 150l12-26h76l12 26" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="1.5"/></g>',
  calendar: () => '<g transform="rotate(-9 140 100)"><rect x="74" y="26" width="124" height="140" rx="10" fill="currentColor" fill-opacity=".16" stroke="currentColor" stroke-opacity=".42" stroke-width="1.5"/><path d="M84 26h104a10 10 0 0 1 10 10v20H74V36a10 10 0 0 1 10-10z" fill="currentColor" fill-opacity=".38"/><rect x="102" y="14" width="8" height="24" rx="4" fill="currentColor" fill-opacity=".6"/><rect x="162" y="14" width="8" height="24" rx="4" fill="currentColor" fill-opacity=".6"/><rect x="88" y="70" width="13" height="11" rx="2" fill="currentColor" fill-opacity=".2"/><rect x="109" y="70" width="13" height="11" rx="2" fill="currentColor" fill-opacity=".2"/><rect x="130" y="70" width="13" height="11" rx="2" fill="currentColor" fill-opacity=".2"/><rect x="88" y="90" width="13" height="11" rx="2" fill="currentColor" fill-opacity=".2"/><rect x="109" y="90" width="13" height="11" rx="2" fill="currentColor" fill-opacity=".2"/><rect x="130" y="90" width="13" height="11" rx="2" fill="currentColor" fill-opacity=".2"/><rect x="172" y="90" width="13" height="11" rx="2" fill="currentColor" fill-opacity=".2"/><rect x="88" y="110" width="13" height="11" rx="2" fill="currentColor" fill-opacity=".2"/><rect x="109" y="110" width="13" height="11" rx="2" fill="currentColor" fill-opacity=".2"/><rect x="130" y="110" width="13" height="11" rx="2" fill="currentColor" fill-opacity=".2"/><rect x="151" y="110" width="13" height="11" rx="2" fill="currentColor" fill-opacity=".2"/><rect x="172" y="110" width="13" height="11" rx="2" fill="currentColor" fill-opacity=".2"/><rect x="88" y="130" width="13" height="11" rx="2" fill="currentColor" fill-opacity=".2"/><rect x="109" y="130" width="13" height="11" rx="2" fill="currentColor" fill-opacity=".2"/><rect x="130" y="130" width="13" height="11" rx="2" fill="currentColor" fill-opacity=".2"/><rect x="151" y="130" width="13" height="11" rx="2" fill="currentColor" fill-opacity=".2"/><rect x="172" y="130" width="13" height="11" rx="2" fill="currentColor" fill-opacity=".2"/><path d="M159 86V67l12-3v17" fill="none" stroke="currentColor" stroke-opacity=".75" stroke-width="2.5" stroke-linejoin="round"/><circle cx="155" cy="87" r="4.5" fill="currentColor" fill-opacity=".7"/><circle cx="167" cy="82" r="4.5" fill="currentColor" fill-opacity=".7"/></g>',
  summit: () => '<path d="M8 160 60 92 84 118 138 44 206 160Z" fill="currentColor" fill-opacity=".24"/><path d="M138 44 120 70l10-4 8 10 9-9 9 5z" fill="currentColor" fill-opacity=".45"/><path d="M30 154Q70 140 92 124T138 50" fill="none" stroke="currentColor" stroke-opacity=".6" stroke-width="3" stroke-dasharray="2 7" stroke-linecap="round"/><path d="M138 46V8" stroke="currentColor" stroke-opacity=".75" stroke-width="3" stroke-linecap="round"/><path d="M139 9h34l-9 10 9 10h-34z" fill="currentColor" fill-opacity=".6"/>',
  mix: () => '<circle cx="140" cy="128" r="56" fill="currentColor" fill-opacity=".32"/><path d="M140 60V36M92 80 76 64M188 80l16-16M81 94l-19-11" stroke="currentColor" stroke-opacity=".55" stroke-width="5" stroke-linecap="round"/>',
};
export const peek = (kind, ...a) => peekAt('', kind, ...a);
/** `at` 'top': hangs from the top-right corner instead, for a header whose chip rows reach the bottom-right (Albums);
 *  'lift': bottom-right but raised, so more of it shows (Album page, Home tile pages).  */
export const peekAt = (at, kind, ...a) => `<div class="peek${at ? ` ${at}` : ''}" aria-hidden="true"><svg viewBox="0 0 210 140">${PEEK[kind](...a)}</svg></div>`;
/** Years and Era: the year (or an era's last year) big, the one before (or the era's first year) in outline behind. */
export const peekYears = (lo, hi) => peek('years', hi, lo === hi ? hi - 1 : lo);
/** A mood's colour for a card header; "All moods" has none. */
export const tint = (m) => (m && m !== 'all' ? moodColor(m) : null);
export const songsHead = (md, cr = 'Singers · Music') => `<div class="rhead g-listen${md ? ' md' : ''}"><span>#</span><span></span><span>Song</span><span class="cr">${cr}</span>${md ? '<span class="mh">Mood</span>' : ''}<span style="text-align:right">Views</span><span></span><span></span></div>`;
/** Rows with a year heading wherever the year changes (playlist order), or plain (most viewed). */
export function groupedRows(songs, grouped, row) {
  const out = [];
  let year = null;
  songs.forEach((s, i) => {
    if (grouped && s.year !== year) { out.push(`<div class="ghead">${s.year}</div>`); year = s.year; }
    out.push(row(s, i));
  });
  return out;
}
