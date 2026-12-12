import { esc, thumb } from './html.js';
import { ICON_MORE } from './icons.js';

// The list row (p4c-shared-components.md §3.3): every list is rows of one skeleton with different cells,
//   [lead] [pic] [title + sub] [credit] [cells …] [fav] [more]
// and each row is one D-pad stop (its .play button; the heart, ⋯ and other buttons are mouse and touch targets with
// tabindex -1). The row's key lets the D-pad find it again after a redraw (§4).

const sp = (a) => (a ? ` ${a}` : '');
/** A cell: HTML as is, or { cls, html, right } as a span (`right` keeps the old inline right alignment). */
const cell = (c) => (typeof c === 'string' ? c : `<span${c.cls ? ` class="${c.cls}"` : ''}${c.right ? ' style="text-align:right"' : ''}>${c.html ?? esc(c.label ?? '')}</span>`);
/** The ⋯ button: `attrs` name what it opens on. */
export const moreButton = (attrs) => `<button class="more" ${attrs} tabindex="-1" aria-label="More" aria-haspopup="menu">${ICON_MORE}</button>`;
/** An avatar with initials; `ring` (a CSS background) draws a coloured ring around it. */
export const avatar = (initials, ring) => (ring
  ? `<span class="avatar sm ring" style="--ring:${ring}"><span>${esc(initials)}</span></span>`
  : `<span class="avatar sm">${esc(initials)}</span>`);

/** A row. `grid`: its column layout (a g-* class and variants, row.css and the page's file). `key`: what the row is,
 *  so focus returns to it after a redraw: `v` (a video), `album`, `artist` + `role` or `qi` (a queue place) go on the
 *  row; `fk` (a key qualified past the row's own data) goes on its .play button, where the D-pad reads it first.
 *  `attrs`: other data on the row; `state`: classes such as `on` or `past`; `color`: its --c.
 *  `lead`: a number (place) or HTML; `pic`: { video }, { initials, ring } or HTML.
 *  `title`: text, always escaped (`titleHtml`: already escaped, for search highlighting only); `badge`: HTML after it
 *  inside the button; `titleAttrs`: on the .play button. `sub`: HTML under the title. `credit`: HTML (the .cr cell).
 *  `cells`: what follows (§ cell). `fav`: HTML. `more`: the ⋯ button's attributes, or none. */
export function row(o) {
  const k = o.key, lead = o.lead == null ? '' : typeof o.lead === 'number' ? `<span class="n num">${o.lead}</span>` : o.lead;
  const keyAt = k.v !== undefined ? ` data-v="${esc(k.v)}"` : k.album !== undefined ? ` data-album="${esc(k.album)}"`
    : k.artist !== undefined ? ` data-artist="${esc(k.artist)}" data-role="${esc(k.role)}"` : k.qi !== undefined ? ` data-qi="${esc(k.qi)}"` : '';
  const pic = !o.pic ? '' : typeof o.pic === 'string' ? o.pic : o.pic.video !== undefined ? thumb(o.pic.video) : avatar(o.pic.initials, o.pic.ring);
  return `<div class="row ${o.grid}${sp(o.state)}"${keyAt}${sp(o.attrs)}${o.color ? ` style="--c:${o.color}"` : ''}>${lead}${pic}`
    + `<div class="tt"><button class="play"${sp(o.titleAttrs)}${k.fk !== undefined ? ` data-fk="${esc(k.fk)}"` : ''}>${o.titleHtml ?? esc(o.title)}${o.badge ?? ''}</button>${o.sub ?? ''}</div>`
    + `${o.credit !== undefined ? `<div class="cr">${o.credit}</div>` : ''}${(o.cells ?? []).map(cell).join('')}${o.fav ?? ''}${o.more ? moreButton(o.more) : ''}</div>`;
}
/** A list's column header: cells { label, cls, right }, in the rows' grid. */
export const rowHead = (grid, cells) => `<div class="rhead ${grid}">${cells.map(cell).join('')}</div>`;
/** A list: its column header (`headCells`, or none), then `body` (rows' HTML, or empty when they load in chunks into
 *  `o.host`, an inner element with that id); `o.id` names the list itself. */
export const rowList = (grid, headCells, body = '', o = {}) => `<div class="rows"${o.id ? ` id="${esc(o.id)}"` : ''}>${headCells ? rowHead(grid, headCells) : ''}${body}${o.host ? `<div id="${esc(o.host)}"></div>` : ''}</div>`;
/** A group heading in a list (a year, a day): `html`, already escaped; `cls` adds classes, `first` for the list's first. */
export const groupHead = (html, o = {}) => `<div class="ghead${sp(o.cls)}${o.first ? ' first' : ''}">${html}</div>`;
