import { $, cap, compact, esc, initials, moodColor, thumb } from '../util.js';
import { S, SECS, lang } from '../state.js';
import { clearSearch, renderBrowse, setRestoreNext } from '../router.js';
import { albumMusic, credit, hl, lastTab, mkView, moodCell, moreBtn, mountRows, playRow, searchData, selCard, setView, titleBand, yearsOf } from '../lists.js';
import { favBtn } from '../favorites.js';
import { nSongs, renderHome } from './home.js';
import { isPhone } from '../layout.js';
import { focusEl } from '../remote.js';


/** Search (dashboard-list-box.md §5.2; dashboard-fixes-2026-12-10.md F4/F5): the query as the page title → an Artists
 *  box and an Albums box, each one list across all languages (the current one first, the others tagged), 5 rows and
 *  "Show all N" → Songs in the current language (Play, Shuffle) → a box for each other language with matches: its first
 *  songs and "See all N →", which switches language and keeps the query. With two or more song boxes each title names
 *  its language ("Hindi songs", "Telugu songs"); alone it is "Songs". No chips: a lookup. */
const SEARCH_OTHER_ROWS = 5;
const SEARCH_MATCH_ROWS = 5;
/** Which match boxes are expanded ("Show all"), for one query in one language. Kept outside S.sc.search, which
 *  clearSearch resets when a result opens; a page opened from the results carries a copy and Back puts it back. */
export let searchOpen = { id: '', artists: false, albums: false };
export function setSearchOpen(v) { searchOpen = v; }
const searchOpenFor = (id) => (searchOpen.id === id ? searchOpen : (searchOpen = { id, artists: false, albums: false }));
export function showAllMatches(kind) {
  searchOpen[kind] = true;
  renderBrowse(true);
  const rows = $('screen').querySelectorAll(`[data-sec="search:${kind}"] .row .play`);
  focusEl(rows[SEARCH_MATCH_ROWS] ?? rows[rows.length - 1]); // the first row the button was hiding
}
/** The phone Search tab before anything is typed: the field above, nothing else (user, 2026-12-08). Wider screens have
 *  the field in the top bar on every page, so a Search place left from a phone opens Home there. */
export function renderSearchStart() {
  if (!isPhone()) { S.place = 'home'; renderHome(); return; }
  setView({});
  $('screen').innerHTML = '';
}
export function renderSearch() {
  const L = lang();
  const d = searchData(L, S.q, 'all', 'all');
  const songs = d.songs, q = S.q.toLowerCase();
  setView({ list: songs, label: d.title, color: moodColor('all'), grouped: true, recipe: { kind: 'search', lang: S.lang, q: S.q, mood: 'all', era: 'all' } });
  const langs = [L, ...S.data.languages.filter((o) => o.language !== L.language)];
  const so = searchOpenFor(`${S.lang}|${S.q}`);
  const tagOf = (x) => (x.lang === L.language ? '' : ` · ${esc(cap(x.lang))}`);
  const alangOf = (x) => (x.lang === L.language ? '' : ` data-alang="${esc(x.lang)}"`);
  // Artists: singers and music directors of every language, the current language first, then most catalog songs. A row
  // opens the artist in their main role; its focus key carries type, language and id (ids repeat across languages).
  const roleOf = (a) => (a.sungCat >= a.composedCat ? 'sung' : 'composed');
  const artists = langs.flatMap((o) => Object.values(o.stats).filter((a) => a.sungCat + a.composedCat > 0 && a.name.toLowerCase().includes(q)).map((a) => ({ ...a, lang: o.language })))
    .sort((a, b) => (b.lang === L.language) - (a.lang === L.language) || (b.sungCat + b.composedCat) - (a.sungCat + a.composedCat) || (b.sung + b.composed) - (a.sung + a.composed));
  const artistRow = (a, i) => {
    const r = roleOf(a), n = r === 'sung' ? a.sungCat : a.composedCat, at = `data-artist="${esc(a.id)}" data-role="${r}"${alangOf(a)}`;
    const roles = a.sungCat && a.composedCat ? 'Singer · Music director' : r === 'sung' ? 'Singer' : 'Music director';
    return `<div class="row g-artists" ${at}><span class="avatar sm">${esc(initials(a.name))}</span>
      <div class="tt"><button class="play" ${at} data-fk="sa:${esc(a.lang)}:${esc(a.id)}"${i ? '' : ' data-boxentry'}>${hl(a.name)}</button><div class="sub">${roles}${tagOf(a)}</div></div>
      <span class="num">${nSongs(n)}</span><span class="sec num">${yearsOf(a, r)}</span></div>`;
  };
  // Albums: every language, the current language first, then most viewed.
  const albums = langs.flatMap((o) => [...o.albums.values()].filter((a) => a.film.toLowerCase().includes(q)).map((a) => ({ ...a, lang: o.language })))
    .sort((a, b) => (b.lang === L.language) - (a.lang === L.language) || b.views - a.views);
  const albumRow = (a, i) => {
    const m = albumMusic(a), n = nSongs(a.songs.length), at = `data-album="${esc(a.key)}"${alangOf(a)}`;
    return `<div class="row g-albums" ${at}><span class="n num">${i + 1}</span>${thumb(a.songs[0].videoId)}
      <div class="tt"><button class="play" ${at} data-fk="sb:${esc(a.lang)}:${esc(a.key)}"${i ? '' : ' data-boxentry'}>${hl(a.film)}</button><div class="sub">${a.year}${tagOf(a)}</div></div>
      <div class="cr">${m ? esc(m) : '<span class="nomus">—</span>'}<span class="pn">${m ? ' · ' : ''}${n}</span></div><span class="vw num">${a.songs.length}</span><span class="vw">${compact(a.views)}</span></div>`;
  };
  const matches = [['artists', 'Artists', 'artist', artists, artistRow], ['albums', 'Albums', 'album', albums, albumRow]];
  const matchBox = ([kind, label, one, list, rowOf]) => {
    if (!list.length) return '';
    const open = so[kind] || list.length <= SEARCH_MATCH_ROWS, n = list.length.toLocaleString('en');
    return selCard(null, titleBand({ t: label, tag: 'h2', meta: `${n} ${one}${list.length === 1 ? '' : 's'}` }),
      `<div class="rows" id="m-${kind}">${open ? '' : list.slice(0, SEARCH_MATCH_ROWS).map(rowOf).join('')}</div>${open ? '' : `<button class="linkbtn showall" data-sall="${kind}">Show all ${n}</button>`}`,
      { cls: 'csec', attrs: ` data-sec="search:${kind}" aria-label="${label}"` });
  };
  // `yr`: the other languages' short lists have no year headings, so the year rides in the film line.
  const row = (s, i, yr = false) => `<div class="row g-search" data-i="${i}" data-v="${esc(s.videoId)}" style="--c:${moodColor(s.mood)}">${thumb(s.videoId)}
      <div class="tt"><button class="play" data-i="${i}">${hl(s.song)}</button><div class="sub">${hl(s.film)}${yr ? ` · ${s.year}` : ''}</div></div>
      <div class="cr">${hl(credit(s))}</div>
      ${moodCell(s)}<span class="vw">${compact(s.views)}</span>${favBtn(s)}${moreBtn(i)}</div>`;
  // Each other language with matches: its own box and view (a row plays all its matches from there), newest year first.
  const otherBoxes = langs.slice(1).map((o) => {
    const od = searchData(o, S.q, 'all', 'all');
    if (!od.songs.length) return '';
    const sec = `search:${o.language}`, name = cap(o.language);
    SECS[sec] = mkView({ list: od.songs, label: `${od.title} · ${name}`, color: moodColor('all'), grouped: true, recipe: { kind: 'search', lang: o.language, q: S.q, mood: 'all', era: 'all' } });
    const more = od.songs.length > SEARCH_OTHER_ROWS ? `<button class="linkbtn" data-lang="${esc(o.language)}" data-keepq>See all ${od.songs.length.toLocaleString('en')} →</button>` : '';
    return selCard(null, titleBand({ t: `${name} songs`, tag: 'h2', meta: `${nSongs(od.songs.length)}${more ? ` · ${more}` : ''}` }),
      `<div class="rows">${od.songs.slice(0, SEARCH_OTHER_ROWS).map((x, i) => row(x, i, true)).join('')}</div>`, { cls: 'csec', attrs: ` data-sec="${sec}" aria-label="${esc(name)} songs"` });
  }).join('');
  // “query” → Artists → Albums → Songs (this language): title, Play → results → In <other language>
  $('screen').innerHTML = `<h1 class="qtitle">“${esc(S.q)}”</h1>
    ${matches.map(matchBox).join('')}
    ${songs.length || !otherBoxes ? selCard(null, `${titleBand({ t: otherBoxes ? `${cap(L.language)} songs` : 'Songs', tag: 'h2' })}${playRow(songs.length, songs.length > 1 ? 'newest year first' : '')}`,
    '<div class="rows" id="rows"></div>', { attrs: ` aria-label="${otherBoxes ? `${esc(cap(L.language))} songs` : 'Songs'}"` }) : ''}
    ${otherBoxes}`; // a language with no matches shows no box, unless no language has any ("No matches")
  for (const [kind, , , list, rowOf] of matches) // an expanded box (or one of 5 or fewer) loads in chunks, on its own
    if (list.length && (so[kind] || list.length <= SEARCH_MATCH_ROWS)) mountRows($(`m-${kind}`), list.map(rowOf), `search|${S.lang}|${S.q}|${kind}`);
  if (!songs.length) { if ($('rows')) $('rows').innerHTML = '<div class="empty">No matches</div>'; return; }
  const entries = [];
  let year = null;
  songs.forEach((s, i) => {
    if (s.year !== year) { entries.push(`<div class="ghead line${year === null ? ' first' : ''}">${s.year}</div>`); year = s.year; }
    entries.push(row(s, i));
  });
  mountRows($('rows'), entries, `search|${S.lang}|${S.q}|songs`);
}
/** The page the Search tab was opened from: the search ‹ and phone Back return there, at its scroll position. */
let searchReturn = null;
export function setSearchReturn(v) { searchReturn = v; }
export function leaveSearch() {
  const r = searchReturn;
  S.focusNext = 'memo';
  if (S.place !== 'search') { clearSearch(); return; } // a search opened elsewhere (Recent, See all): back to that page
  searchReturn = null;
  clearSearch(false);
  Object.assign(S, r ?? { place: lastTab, home: null, from: null, artist: null, album: null });
  setRestoreNext(true);
  renderBrowse();
}
export function start1() {
$('qBack').addEventListener('click', leaveSearch);
}
