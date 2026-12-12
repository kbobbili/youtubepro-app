import { esc, thumbUrl } from './html.js';
import { ICON_L, ICON_PLAY, ICON_R } from './icons.js';

// Tiles (p4c-shared-components.md §3.4; dashboard-home.md §4): big pictures that open a list, in sections of one line
// each that scroll sideways. A tile is one D-pad stop (a button); a row of tiles is one band.

const img = (url) => `<img loading="lazy" src="${url}" alt="">`;
/** A tile. `size`: 'big', 'mid' or 'era' (the short one with a picture stack); `attrs`: what the delegated handler
 *  reads (written as is: escape values); `color`: --c; `label`: its aria-label. Three layouts:
 *  - a picture filling the tile (`pic`, one URL) under the title (`title`, led by `icon` HTML) and `lines` (text); no
 *    `pic` leaves the plain coloured card;
 *  - `framed`: the picture (`pic`) above the title and `lines`, on a neutral card (lines: text, or { t, cls });
 *  - `stack`: a few pictures (URLs) leaning in the corner, with the title and a `tag` line led by a dot. */
export function tile(o) {
  const head = (inner) => `<button class="htile ${o.size}${inner}" ${o.attrs}${o.color ? ` style="--c:${o.color}"` : ''} aria-label="${esc(o.label)}">`;
  const lines = (o.lines ?? []).map((l) => (typeof l === 'string' ? `<span class="tc">${esc(l)}</span>` : `<span class="tc ${l.cls}">${esc(l.t)}</span>`)).join('');
  if (o.framed) return `${head(' alb')}<span class="th">${img(o.pic)}</span><span class="tl">${esc(o.title)}</span>${lines}</button>`;
  if (o.stack) return `${head('')}<span class="tl">${esc(o.title)}</span><span class="md"><span class="dot"></span>${esc(o.tag)}</span><span class="st" aria-hidden="true">${o.stack.map(img).join('')}</span></button>`;
  return `${head(o.pic ? ' pic' : '')}${o.pic ? `<span class="hero" aria-hidden="true">${img(o.pic)}</span>` : ''}<span class="tx"><span class="tl">${o.icon ?? ''}${esc(o.title)}</span>${lines}</span></button>`;
}
/** A round tile: `initials` in a circle tinted `color`, the `name` and a `line` under it. */
export const circle = (o) => `<button class="hart" ${o.attrs} style="--c:${o.color}" aria-label="${esc(o.label)}"><span class="c" aria-hidden="true">${esc(o.initials)}</span><span class="n">${esc(o.name)}</span><span class="k">${esc(o.line)}</span></button>`;
/** A short card: up to four pictures (`pics`, URLs; `one` shows the first alone) under a play mark, a bold `title`
 *  and a `line`, in `color`. */
export const card = (o) => `<button class="rcard" ${o.attrs} style="--c:${esc(o.color)}" aria-label="${esc(o.label)}"><span class="rth${o.one ? ' one' : ''}" aria-hidden="true">${o.pics.map(img).join('')}<span class="rp">${ICON_PLAY}</span></span><span class="rtx"><b>${esc(o.title)}</b><span>${esc(o.line)}</span></span></button>`;

/** ‹ › for a row wider than the page (phones swipe). Mouse targets only: the D-pad scrolls a row by moving focus along
 *  it, so they never take a stop. wire() shows them only while the row overflows. */
const ARROWS = `<span class="hscroll" hidden><button class="hsb" data-hscroll="-1" tabindex="-1" aria-label="Scroll left">${ICON_L(18, true)}</button><button class="hsb" data-hscroll="1" tabindex="-1" aria-label="Scroll right">${ICON_R(18, true)}</button></span>`;
/** A section: its heading `name`, grey `meta` beside it, the scroll arrows, then `body` (a row); none without a body. */
export const section = (name, meta, body) => (body ? `<section class="hsect" aria-label="${esc(name)}"><div class="hsh"><h2>${esc(name)}</h2>${meta ? `<span class="m">${esc(meta)}</span>` : ''}${ARROWS}</div>${body}</section>` : '');
/** A row of tiles, one D-pad band; `cls` sets how many are in view (the page's CSS). None when empty. */
export const tileRow = (cls, tiles) => (tiles.length ? `<div class="hrow ${cls}" role="group" data-band>${tiles.join('')}</div>` : '');
/** A row of round tiles, one band. */
export const circleRow = (circles) => (circles.length ? `<div class="harts" role="group" data-band>${circles.join('')}</div>` : '');
/** Cards in pages of `per` (a 2 × 2 grid), one page in view; one band. */
export const cardPages = (cards, per) => `<div class="rpages" role="group" data-band>${Array.from({ length: Math.ceil(cards.length / per) }, (_, p) => `<div class="rgrid">${cards.slice(p * per, (p + 1) * per).join('')}</div>`).join('')}</div>`;

/** The part of a section that scrolls sideways. */
export const scroller = (sec) => sec.querySelector('.hrow, .harts, .rpages');
/** An element's CSS zoom (a screen's size knob): screen measurements inside it divide by this to become its pixels. */
export const zoomOf = (el) => parseFloat(getComputedStyle(el).zoom) || 1;
function sync(sec) {
  const r = scroller(sec), box = sec.querySelector('.hscroll');
  if (!r || !box) return;
  const over = r.scrollWidth > r.clientWidth + 1;
  box.hidden = !over;
  if (!over) return;
  const [l, rt] = box.querySelectorAll('.hsb');
  l.disabled = r.scrollLeft <= 1;
  rt.disabled = r.scrollLeft + r.clientWidth >= r.scrollWidth - 1;
}
/** Scroll a section's row by the tiles in view (whole tiles: the row snaps to a tile's start); `zoomRoot` is the
 *  element whose zoom scales the row. */
export function pageRow(sec, dir, zoomRoot) {
  const r = scroller(sec), first = r?.firstElementChild;
  if (!r || !first) return;
  const step = first.getBoundingClientRect().width / zoomOf(zoomRoot) + parseFloat(getComputedStyle(r).columnGap || '0');
  r.scrollBy({ left: dir * Math.max(step, Math.floor((r.clientWidth + 1) / step) * step), behavior: 'smooth' });
}
let ro = null;
/** Keep the scroll arrows of every section in `root` in step with its row (scrolled, resized). Run after each draw;
 *  it lets go of the previous draw's sections. */
export function wire(root) {
  ro?.disconnect();
  const secs = [...root.querySelectorAll('.hsect')];
  ro = new ResizeObserver(() => secs.forEach(sync));
  for (const sec of secs) {
    const r = scroller(sec);
    if (!r) continue;
    r.addEventListener('scroll', () => sync(sec), { passive: true });
    ro.observe(r);
    sync(sec);
  }
}
