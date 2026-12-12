import { cap, compact, esc, moodColor } from './util.js';
import { FAV, isOwner } from './state.js';
import { row } from './ui/row.js';
import { ICON_HEART } from './ui/icons.js';

// Muzic's song row (p4c-shared-components.md §3.3, §7.2): ui/row.js filled from a song, with the parts every song row
// shares: film · year, credit, the mood cell, views, the heart and ⋯. Imports only util.js, state.js and ui/, so the
// focus test can build a real row without a browser. lists.js, favorites.js and menu.js re-export what was theirs.

export const credit = (s) => {
  const sung = s.singers.join(', '), music = s.composers.join(', ');
  return sung && music ? `${sung} · ${music}` : sung || (music ? `Music: ${music}` : '—');
};
export const moodName = (m) => (m === 'this_year' ? 'This Year' : cap(m));
/** Film · year: the film name takes the ellipsis, the year always shows (dashboard-mobile.md §3.3). */
export const filmYear = (s) => `<div class="sub subflex"><span class="ell">${esc(s.film)}</span><span class="yr">&nbsp;· ${s.year}</span></div>`;

// Mood corrections in flight (menu.js writes them): a song's mood controls are disabled while its write is out, and
// show "Not saved" for a few seconds after one fails.
export const MOODW = new Set(); // songs with a write in flight
export const MOODNS = new Map(); // songs whose last write failed → when
export const moodK = (s) => `${s.lang}\n${s.songKey}`;
export const moodBusy = (s) => !!s?.songKey && MOODW.has(moodK(s));
export const moodNotSaved = (s) => !!s?.songKey && MOODNS.has(moodK(s));
/** A song's mood: dot and name, as on Years and Search. Hidden on phones. A button that opens the mood menu (A.1); a
 *  mouse target like the heart (the remote and phones use ⋯ → Mood). */
export const moodCell = (s) => (s.songKey && isOwner()
  ? `<button class="pl moodb${moodNotSaved(s) ? ' ns' : ''}" data-moodbtn data-mk="${esc(moodK(s))}" tabindex="-1" aria-haspopup="menu" aria-label="Mood: ${esc(moodName(s.mood))}"${moodBusy(s) ? ' disabled' : ''}><span class="dot" style="background:${moodColor(s.mood)}"></span><span class="mt">${esc(moodNotSaved(s) ? 'Not saved' : moodName(s.mood))}</span></button>`
  : `<span class="pl"><span class="dot" style="background:${moodColor(s.mood)}"></span>${esc(moodName(s.mood))}</span>`);

export const isFav = (s) => !!s?.songKey && !!FAV.get(s.lang)?.has(s.songKey);
export const favLabel = (on) => (on ? 'Remove from favorites' : 'Add to favorites');
/** A row's heart: a mouse target (the remote and phones use ⋯). */
export const favBtn = (s) => (s.songKey
  ? `<button class="fav" data-fav="${esc(s.songKey)}" data-flang="${esc(s.lang)}" tabindex="-1" aria-pressed="${isFav(s)}" aria-label="${favLabel(isFav(s))}">${ICON_HEART()}</button>`
  : '<span></span>');

/** A song as a row: `i` its place in the page's view (Play and ⋯ act on it). `o`: `grid` (g-listen by default),
 *  `lead` (the place shown, i + 1 by default; null for none, or HTML), `title` (the song by default) or `titleHtml`,
 *  `badge`, `sub` (film · year by default), `credit` (HTML; the song's credit by default), `mood` (a mood cell before
 *  the other cells), `cells` (views by default), `fk` (a focus key on the .play button). */
export const songRow = (s, i, o = {}) => row({
  grid: o.grid ?? 'g-listen', key: o.fk === undefined ? { v: s.videoId } : { v: s.videoId, fk: o.fk }, attrs: `data-i="${i}"`, color: moodColor(s.mood),
  lead: o.lead === undefined ? i + 1 : o.lead, pic: { video: s.videoId },
  title: o.title ?? s.song, titleHtml: o.titleHtml, badge: o.badge, titleAttrs: `data-i="${i}"`,
  sub: o.sub ?? filmYear(s), credit: o.credit ?? esc(credit(s)),
  cells: [...(o.mood ? [moodCell(s)] : []), ...(o.cells ?? [{ cls: 'vw', html: compact(s.views) }])],
  fav: favBtn(s), more: `data-more="${i}"`,
});
