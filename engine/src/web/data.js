import { $, cap } from './util.js';
import { ME, P, Q, S, setME, setVidIndex, vidIndex } from './state.js';
import { loadGate } from './core/mood.js';
import { moveLegacyQueue, pageIdentity, personReload } from './core/person.js';
import { renderBrowse, savePage } from './router.js';
import { albumKey } from './lists.js';
import { LISTEN, syncFavs } from './favorites.js';
import { restoreQueue, saveQueue } from './player.js';
import { INVITE, signedOut } from './signin.js';
import { catalogValid, copyCurrent } from './core/copy.js';
import { clearCopy, readCopy, writeCopy } from './stored.js';


// =====================================================================================================================
// Data: /api/state (the person's side) and, when it changed, /api/catalog; polled every 60 s; derives songs with
// credits and catalog membership
// =====================================================================================================================
/** Requests take seconds and can overlap (a slow poll): only the newest one may update the screens. A saved mood
 *  correction also advances the counter, so a load started before it cannot put the old mood back (A.6). */
export async function load(kind = load.done ? 'poll' : 'open') {
  const seq = loadGate.begin(), listenToken = LISTEN.beginLoad(), pf = PERF.begin(kind);
  try {
    // The catalog comes only when ours is out of date (sharing-and-profiles.md §5.1): `have` names our copy, and a
    // matching answer carries just the clock, Health's server line and the listener's data.
    // Who is signed in comes first (sharing-phase-3-per-person.md §6.2): nothing in storage is read, adopted or sent
    // until it is known, and the saved queue and outbox are this person's.
    // The page answer says who it is for (p2-instant-open.md slice 1); /api/me only when it could not tell.
    if (!ME) {
      const id = pageIdentity(document.getElementById('mz-me')?.textContent);
      if (id.kind === 'signed-out') { signedOut(); return; }
      if (id.kind === 'person') { setME(id.person); load.pageMe = true; }
      else {
        const m = await fetch('/api/me', { cache: 'no-store' });
        if (m.status === 401) { signedOut(); return; }
        if (!m.ok) throw new Error(await m.text());
        setME((await m.json()).person);
      }
      LISTEN.setPerson(ME.id, ME.role === 'owner');
      if (ME.role === 'owner') moveLegacyQueue(localStorage, ME.id);
      pf.step('me');
    }
    if (personChanged.on) return;
    // The stored catalog copy (p2-instant-open.md slice 2): read alongside /api/state on the page's first load, only for
    // the person the page answer named (never after an /api/me fallback). The loader never waits for it: if it isn't
    // back when /api/state answers, the catalog comes from the network as before and the copy is ignored.
    const copy = kind === 'open' && !S.data && load.pageMe ? readCopy(ME, PAGE_VERSION) : null;
    let copyState = copy ? 'none' : null, catText = null, derived = false;
    // The person's side first (performance-optimizations.md P1): `etag` names the catalog it belongs to. Only when ours
    // is another does the catalog come too, and the two are applied together, never one without the other. A 409 means
    // the catalog changed between the two calls: the pair starts over (three tries; until then the screen keeps what
    // it has, and the next poll tries again).
    let st, cat = null;
    for (let tries = 1; ; tries++) {
      const r = await fetch('/api/state', { cache: 'no-store' });
      if (r.status === 401) { signedOut(); return; }
      if (!r.ok) throw new Error(await r.text());
      st = await r.json();
      if (!loadGate.current(seq)) return;
      // Every answer names whose data it is; another person's is never applied (the browser changed person, §6.2).
      if (st.person !== ME.id) { personChanged(); return; }
      if (S.data?.etag === st.etag) { pf.step('wait'); break; }
      pf.step('state');
      if (copy && tries === 1) {
        copyState = !copy.done ? 'late' : !copy.found ? 'none' : copy.text && copyCurrent(copy.desc, st.etag) ? 'hit' : 'miss';
        if (copyState === 'hit') {
          // Parsed, checked and derived here, so a broken copy is replaced in this same load, never retried.
          try {
            const c = JSON.parse(copy.text);
            if (!catalogValid(c, st.etag)) throw new Error('invalid stored catalog');
            c.generatedAt = st.generatedAt; c.server = st.server; c.user = st.user; c.person = st.person;
            derive(c);
            cat = c; derived = true;
            pf.step('stored');
            break;
          } catch {
            copyState = 'invalid';
            void clearCopy();
          }
        }
      }
      const c = await fetch(`/api/catalog?v=${encodeURIComponent(st.etag)}`, { cache: 'no-store' });
      if (c.status === 401) { signedOut(); return; }
      if (c.status === 409 && tries < 3) continue;
      if (!c.ok) throw new Error((await c.text()) || `catalog ${c.status}`);
      pf.step('wait');
      const text = await c.text();
      pf.step('download');
      cat = JSON.parse(text);
      catText = text;
      pf.step('parse');
      break;
    }
    if (!loadGate.current(seq)) return;
    const d = cat ?? S.data;
    d.generatedAt = st.generatedAt; d.server = st.server; d.user = st.user; d.person = st.person;
    if (cat) {
      if (!derived) derive(d);
      S.data = d;
      pf.step('derive');
    } else {
      for (const L of d.languages) L.user = d.user?.[L.language] ?? { favorites: [], dailyMix: null };
    }
    pageVersionCheck(st.page);
    LISTEN.applyLoad(d.user, d.languages.map((L) => L.language), listenToken); // also sends what is waiting
    syncFavs();
    load.okAt = Date.now();
    load.failSince = 0;
    $('err').hidden = true;
    if (!S.lang || !d.languages.some((l) => l.language === S.lang)) S.lang = d.languages[0]?.language;
    // A refresh that changes nothing on screen skips the redraw (p5-lighter-drawing.md slice 3): same catalog, same
    // personal data, same day (Charts reads the server's UTC day, History and Favorites the local one). The answer's
    // clock and Health's server line are left out; Health and People (live per-minute data) always redraw.
    const seen = `${st.etag}|${st.generatedAt.slice(0, 10)}|${new Date().toDateString()}|${JSON.stringify([st.person, st.user])}`;
    if (cat || seen !== load.seen || S.place === 'health' || S.place === 'people') renderBrowse(true);
    load.seen = seen;
    pf.step('render');
    if (copyState) pf.note('copy', copyState);
    pf.done(!cat || copyState === 'hit');
    if (catText && load.pageMe) saveCopy(st.etag, catText);
    if (!load.done) { load.done = true; restoreQueue(); }
  } catch (e) {
    if (!loadGate.current(seq)) return;
    console.warn('Music data refresh failed:', e);
    // With songs on screen a failed refresh stays silent (a phone waking from lock has no network for a moment);
    // the banner shows only with nothing to show, or after LOAD_QUIET_MS of failing while visible.
    load.failSince ||= Date.now();
    if (!S.data || Date.now() - load.failSince >= LOAD_QUIET_MS) {
      $('err').textContent = "Can't reach Muzic. Trying again…";
      $('err').hidden = false;
    }
    clearTimeout(load.retry);
    // a run writing the database can lock it for a moment; a hidden page waits until it is shown again
    if (!document.hidden) load.retry = setTimeout(() => load(), 5000);
  }
}
/**
 * Store a catalog that came from the network, after the first paint when the page is idle (p2-instant-open.md slice 2).
 * One check before writing: skip if the page signed out or changed person since. Any other leftover is deleted unread
 * by the next open (§5).
 */
function saveCopy(etag, text) {
  const me = ME;
  const run = () => {
    if (signedOut.on || personChanged.on || ME !== me) return;
    void writeCopy({ person: me.id, role: me.role, version: PAGE_VERSION, etag, savedAt: new Date().toISOString() }, text);
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 2000 }); else setTimeout(run, 500);
}
/** This page's version, written in by the server (performance-optimizations.md P1). */
const PAGE_VERSION = new URL(import.meta.url).pathname.split('/').at(-2); // /assets/<version>/data.js (p4a-module-split.md §1)
const SS_PAGE_RELOAD = 'mz.pageReload';
/**
 * The server serves a newer page than this one (a deploy while this tab stayed open): reload at a quiet moment, hidden
 * or not playing, so the page and the server always speak the same protocol. At most one reload a minute.
 */
function pageVersionCheck(v) {
  if (!v || v === PAGE_VERSION || PAGE_VERSION.startsWith('__')) return;
  pageVersionCheck.stale = true;
  pageReloadIfQuiet();
}
function pageReloadIfQuiet() {
  if (!pageVersionCheck.stale || (!document.hidden && P.playing) || personChanged.on) return;
  let last = 0;
  try { last = Number(sessionStorage.getItem(SS_PAGE_RELOAD)) || 0; } catch { /* storage off */ }
  if (Date.now() - last < 60_000) return;
  try { sessionStorage.setItem(SS_PAGE_RELOAD, String(Date.now())); } catch { /* storage off */ }
  if (Q.items.length) saveQueue();
  savePage();
  location.reload();
}
export function start1() {
document.addEventListener('visibilitychange', () => { if (document.hidden) pageReloadIfQuiet(); });
}
const LOAD_QUIET_MS = 10 * 60_000;
export const POLL_MS = 60_000;
/** The page is shown again: time away does not count as failing; refresh once the network is back (a phone waking
 *  from lock reconnects after a moment), unless the data is still fresh. */
function loadOnReturn() {
  if (signedOut.on) return;
  load.failSince = 0;
  clearTimeout(load.retry);
  LISTEN.resume(); // listener writes that waited (listener-data.md §5.4)
  if (load.okAt && Date.now() - load.okAt < POLL_MS) return;
  if (navigator.onLine === false) return; // the 'online' event refreshes
  load.retry = setTimeout(() => load('return'), 1500);
}
/**
 * Where an open's time goes (performance-optimizations.md P0). Opens and returns to the page are timed step by step;
 * background polls are not. Each record joins the browser's own timings for the page and /api/state or /api/catalog, and the server's
 * steps (Server-Timing). The last few stay on this device for Health's Speed card, and go to the console.
 */
export const PERF = {
  KEY: 'mc.perf', KEEP: 10,
  begin(kind) {
    const t0 = performance.now(), steps = {}, notes = {};
    let last = t0;
    // Thumbnails fill the browser's timing buffer (250 entries) within minutes; start each timed load with room.
    if (kind !== 'poll') performance.clearResourceTimings();
    return {
      step(name) { const n = performance.now(); steps[name] = Math.round(n - last); last = n; },
      /** A fact about this open, kept in its record (the stored copy: hit, miss, late, invalid, none). */
      note(k, v) { notes[k] = v; },
      // The first frame after drawing: two animation frames later the screen has been painted.
      done(same) {
        if (kind === 'poll') return;
        requestAnimationFrame(() => requestAnimationFrame(() => { steps.paint = Math.round(performance.now() - last); PERF.save(kind, same, t0, steps, notes); }));
      },
    };
  },
  save(kind, same, t0, steps, notes = {}) {
    const ms = (x) => Math.round(x);
    const rec = { at: new Date().toISOString(), kind, same, total: ms(performance.now() - t0), steps, ...notes };
    if (kind === 'open') {
      rec.sinceStart = ms(performance.now()); // from the tap (navigation start) to Home painted
      const nav = performance.getEntriesByType('navigation')[0], script = performance.getEntriesByName('mz:script')[0];
      // frame: the browser's first contentful paint, when the tabs and header first show (p2-instant-open.md slice 3).
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      if (nav) rec.page = { connect: ms(nav.connectEnd - nav.startTime), firstByte: ms(nav.responseStart - nav.startTime), downloaded: ms(nav.responseEnd - nav.startTime), script: script ? ms(script.startTime) : null, ready: ms(nav.domInteractive - nav.startTime), frame: fcp ? ms(fcp.startTime) : null, kb: ms((nav.transferSize || 0) / 1000) };
    }
    const res = performance.getEntriesByType('resource').filter((e) => e.name.includes(same ? '/api/state' : '/api/catalog')).pop();
    if (res) {
      rec.data = { server: ms(res.responseStart - res.requestStart), download: ms(res.responseEnd - res.responseStart), kb: ms((res.transferSize || res.encodedBodySize) / 1000), mb: Math.round(res.decodedBodySize / 1e5) / 10 };
      rec.server = Object.fromEntries((res.serverTiming ?? []).map((x) => [x.name, ms(x.duration)]));
    }
    console.info('Muzic speed', JSON.stringify(rec));
    try { localStorage.setItem(PERF.KEY, JSON.stringify([rec, ...PERF.list()].slice(0, PERF.KEEP))); } catch { /* storage full or off */ }
  },
  list() { try { return JSON.parse(localStorage.getItem(PERF.KEY) ?? '[]'); } catch { return []; } },
};
/** One song shape for every screen and the queue. Playlist songs carry no credits: joined from the year songs by video ID. */
function norm(d, L, s, year) {
  const names = (ids) => (ids ?? []).map((id) => L.artists[id]?.name).filter(Boolean);
  const singers = names(s.singers), composers = names(s.composers), lyricists = names(s.lyricists);
  return {
    videoId: s.videoId, songKey: s.songKey, song: s.song, film: s.film, tmdbId: s.tmdbId, year, releaseDate: s.releaseDate, views: s.views, rank: s.rank, inWindow: !!s.inWindow, lang: L.language,
    mood: s.playlist ?? d.moods[s.mood] ?? s.mood,
    // Claude's published mood and whether the listener corrected it (A.6): the mood menu checks `mood` and offers
    // "Claude's choice" only when corrected.
    claudeMood: s.claudeMood ?? s.playlist ?? d.moods[s.mood] ?? s.mood, corrected: !!s.corrected,
    singers, composers, lyricists, singerIds: s.singers ?? [], composerIds: s.composers ?? [],
    hay: `${s.song} ${s.film} ${singers.join(' ')} ${composers.join(' ')} ${lyricists.join(' ')}`.toLowerCase(),
  };
}

/** The reload guard's memory: when this tab last reloaded for a change of person. */
const SS_PERSON_RELOAD = 'mz.personReload';
/**
 * The person-change step (§6.2): an /api/state answer named another person, or a write was refused with 409. Stop
 * writing and polling, keep the outbox as it is (stamped with this person), save the queue under this person, pause,
 * and reload: the reloaded page is the cookie's person and ignores this one's items. A second change within a minute
 * shows the load error instead (a server bug must not loop the page); the next poll after that tries again.
 */
export function personChanged() {
  if (personChanged.on) return;
  personChanged.on = true;
  clearTimeout(load.retry);
  LISTEN.halt();
  try { if (Q.items.length) saveQueue(); P.yt?.pauseVideo?.(); } catch { /* no player yet */ }
  let last = 0;
  try { last = Number(sessionStorage.getItem(SS_PERSON_RELOAD)) || 0; } catch { /* storage off */ }
  if (personReload(last, Date.now()) === 'stuck') {
    console.warn('The signed-in person changed again within a minute; not reloading');
    $('err').textContent = "Can't reach Muzic. Trying again…";
    $('err').hidden = false;
    personChanged.on = false; // writes stay stopped; the next poll checks again
    return;
  }
  try { sessionStorage.setItem(SS_PERSON_RELOAD, String(Date.now())); } catch { /* storage off */ }
  location.reload();
}

export function derive(d) {
  setVidIndex(new Map());
  for (const L of d.languages) {
    L.all = []; L.byVid = new Map(); L.byKey = new Map(); // byKey: song key → song (favorites, the Daily Mix)
    for (const y of L.years) for (const s of y.songs) {
      const n = norm(d, L, s, y.year);
      L.all.push(n);
      if (!L.byVid.has(n.videoId)) L.byVid.set(n.videoId, n);
      if (n.songKey && !L.byKey.has(n.songKey)) L.byKey.set(n.songKey, n);
    }
    L.user = d.user?.[L.language] ?? { favorites: [], dailyMix: null };
    // "In the catalog" (spec §5): in at least one collection of the language in the catalog.
    L.cat = new Set(L.collections.flatMap((c) => c.songs.map((s) => s.videoId)));
    for (const n of L.all) n.inCat = L.cat.has(n.videoId);
    L.lists = L.collections.map((c) => ({
      id: c.id, kind: c.kind, key: c.kind === 'this_year' ? 'this_year' : c.mood, title: c.kind === 'this_year' ? 'This Year' : cap(c.mood),
      songs: c.songs.map((s) => L.byVid.get(s.videoId) ?? Object.assign(norm(d, L, s, s.year), { inCat: true })),
    }));
    const order = ['this_year', 'party', 'romantic', 'soulful'];
    L.lists.sort((a, b) => (order.indexOf(a.key) + 1 || 99) - (order.indexOf(b.key) + 1 || 99));
    // Albums (dashboard-albums.md): every ranked song of a film, playlist or not, one video each; keyed "<year>|<film>".
    L.albums = new Map();
    for (const n of L.all) {
      const k = albumKey(n);
      const a = L.albums.get(k) ?? L.albums.set(k, { key: k, film: n.film, year: n.year, songs: [], seen: new Set(), views: 0 }).get(k);
      if (a.seen.has(n.videoId)) continue;
      a.seen.add(n.videoId); a.songs.push(n); a.views += n.views;
    }
    for (const a of L.albums.values()) {
      a.songs.sort((x, y) => y.views - x.views);
      const c = new Map();
      for (const x of a.songs) for (const id of x.composerIds) c.set(id, (c.get(id) ?? 0) + 1);
      // Music director: names on at least half the songs (some credit sources list singers as composers too); else
      // the two most credited, "+N" for the others on two or more songs.
      const ranked = [...c.entries()].sort((x, y) => y[1] - x[1]), name = ([id]) => L.artists[id]?.name;
      const main = ranked.filter(([, n]) => n * 2 >= a.songs.length).slice(0, 2);
      a.musicIds = (main.length ? main : ranked.slice(0, 2)).map(([id]) => id).filter((id) => L.artists[id]); // the admin view's Top artists join on ids (sharing-phase-6-admin-view.md §5.3.1)
      a.music = a.musicIds.map((id) => name([id])).filter(Boolean);
      a.musicMore = main.length ? 0 : ranked.slice(2).filter(([, n]) => n >= 2).length;
      delete a.seen;
    }
    // Catalog songs once each (any collection), for Charts.
    L.catByVid = new Map();
    for (const l of L.lists) for (const s of l.songs) if (!L.catByVid.has(s.videoId)) L.catByVid.set(s.videoId, s);
    L.catSongs = [...L.catByVid.values()];
    L.stats = {};
    const seen = new Set();
    for (const n of L.all) {
      if (seen.has(n.videoId)) continue;
      seen.add(n.videoId);
      const bump = (ids, role) => { for (const id of ids) {
        const a = (L.stats[id] ??= { id, name: L.artists[id]?.name ?? id, sung: 0, sungCat: 0, composed: 0, composedCat: 0, sungFirst: Infinity, sungLast: -Infinity, composedFirst: Infinity, composedLast: -Infinity });
        a[role]++;
        if (n.inCat) { a[role + 'Cat']++; a[role + 'First'] = Math.min(a[role + 'First'], n.year); a[role + 'Last'] = Math.max(a[role + 'Last'], n.year); }
      } };
      bump(n.singerIds, 'sung'); bump(n.composerIds, 'composed');
    }
    for (const n of L.all) if (!vidIndex.has(n.videoId)) vidIndex.set(n.videoId, n);
    for (const l of L.lists) for (const s of l.songs) if (!vidIndex.has(s.videoId)) vidIndex.set(s.videoId, s);
  }
}
export function start2() {
// Updates the screens only; the queue and playback are left alone. No polling while the page is hidden or signed out.
setInterval(() => { if (!INVITE && !signedOut.on && !document.hidden && Date.now() - (load.okAt ?? 0) >= POLL_MS - 1000) load(); }, POLL_MS);
document.addEventListener('visibilitychange', () => { if (document.hidden) clearTimeout(load.retry); else if (!INVITE) loadOnReturn(); });
window.addEventListener('online', () => { if (!INVITE && !signedOut.on && !document.hidden) { clearTimeout(load.retry); load(); } });
}
