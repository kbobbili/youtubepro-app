import { ACCENT } from './util.js';

export const LS = { lang: 'mc.lang', scope: 'mc.scope', pip: 'mc.pip', vol: 'mc.vol' }; // the device's; the saved queue is the person's (person-core)
/** Opening the app (dashboard-home.md §9): the URL names the page (`#/hindi/eras/romantic/2015-2019`), so a reload
 *  or a copied link opens it; the bare address opens Home. Session storage keeps what the link leaves out (the scroll,
 *  the "‹ Home" return) for a reload of the same tab. See ROUTES below. */
export const SS_PAGE = 'mc.page';
export const PAGE_KEYS = ['place', 'from', 'home', 'listen', 'role', 'artist', 'ayear', 'aera', 'album', 'plang', 'hday', 'q', 'person', 'ptab', 'pweek', 'pday'];
/** A person's tabs (sharing-phase-6-admin-view.md §5.2), in the URL after the person's id; the first is the default. */
export const PTABS = ['listening', 'history', 'favorites', 'devices'];
export const reloaded = (() => { try { return JSON.parse(sessionStorage.getItem(SS_PAGE) || 'null'); } catch { return null; } })();
export function start1() {
localStorage.removeItem('mc.place'); // the old "last tab while a queue is kept" rule
}
/** Who is signed in (sharing-phase-2-login.md §5.2): { id, role } from the page answer, or { id, name, role } from /api/me
 *  when the page could not tell (p2-instant-open.md slice 1). Owner-only things (Health, People,
 *  mood corrections) show for the owner alone; the server refuses them to listeners whatever the page shows (§6.2). */
export let ME = null;
export function setME(v) { ME = v; }
export const isOwner = () => ME?.role === 'owner';
export const S = {
  data: null, lang: localStorage.getItem(LS.lang), place: 'home',
  from: null, // a page opened from Home (or one of its lists): { home, y }; Back and its "←" link return there
  home: null, favMood: 'all', // Home's own pages: { kind: 'list', key } | { kind: 'fav' } | { kind: 'mix' }; the Favorites mood
  listen: null, role: 'sung', artist: null, // artist: { id, role } when an artist page is open
  ayear: null, aera: null, album: null, // Albums: the chosen film year or era; album: "<year>|<film>" when an album page is open
  person: null, // People: the person whose page is open (their ID), or null for the list
  ptab: 'listening', pweek: 0, pday: 'auto', // a person's tab (PTABS); their History week back (0 = this week) and day ('auto': today on the newest week, null: the whole week)
  plang: 'all', // History: 'all' or one language (the language chips); every visit starts on 'all'
  hday: null, // History: the chosen local day ("YYYY-MM-DD"), or null for all 7 days; never saved (a day goes stale)
  q: '', customOpen: false,
  focusNext: 'initial', // after the next render: 'initial' (the page's current choice), 'memo' (its last focus) or a focus key
};
export function start2() {
if (S.place === 'years') S.place = 'listen'; // the Years page joined the Mixer (user, 2026-12-08)
if (!['home', 'listen', 'search', 'history', 'albums', 'artists', 'charts', 'health', 'people'].includes(S.place)) S.place = 'home';
}
/** The active queue: a snapshot taken when playback starts; data polls never touch it (spec §4 Queue rules). */
export const Q = { items: [], index: -1, label: '', color: ACCENT, shuffle: false, grouped: false, recipe: null }; // recipe: the page it came from
export const P = { yt: null, ytReady: false, want: null, open: false, list: false, playing: false, started: false, savedPos: 0, fails: 0, idleT: 0, sOff: null };
export let V = { list: [], play: [], label: '', color: ACCENT, grouped: false, recipe: null, onPlay: null }; // what the current Browse screen would play
export function setV(v) { V = v; }
export let vidIndex = new Map(); // videoId → song, every language (queue restore)
export function setVidIndex(v) { vidIndex = v; }
export const lang = () => S.data?.languages.find((l) => l.language === S.lang);
/** Charts has one playable list per section (`data-sec`): its Play, Shuffle, rows and ⋯ use that section's view. */
export let SECS = {};
export function setSECS(v) { SECS = v; }
export const FAV = new Map();  // language → Map(song key → { tmdbId, songKey, videoId, addedAt }): what the hearts show
