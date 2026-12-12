import { esc } from './html.js';

// The box (p4c-shared-components.md §3.1; dashboard-list-box.md): one per list. A header tinted with the box's colour
// (title band → chip rows → action row, a sticker peeking from its edge), then its body (the rows).

/** A box. `color`: the header's tint (--c), or none for the neutral box. `head`, `body`, `peek`: HTML. `plain` drops
 *  the header. `cls` adds classes; `sec` is the box's key (the D-pad keeps focus keys per box, and a page with several
 *  lists finds each one's view by it); `label` names it for screen readers. */
export function box(o) {
  return `<section class="selcard${o.color ? '' : ' neutral'}${o.plain ? ' plain' : ''}${o.cls ? ` ${o.cls}` : ''}"${o.color ? ` style="--c:${o.color}"` : ''}${o.sec ? ` data-sec="${esc(o.sec)}"` : ''}${o.label ? ` aria-label="${esc(o.label)}"` : ''}>`
    + `<div class="schead">${o.peek ?? ''}${o.head ?? ''}</div><div class="scbody">${o.body ?? ''}</div></section>`;
}
/** The box's first band: its name `t` (in a `tag`, h1 by default), led by `icon` and painted `color`, with short `meta`
 *  beside it (under it on phones); `accent` ({ t, c }) adds a last part in its own colour ("Mixer · 2023 · Romantic").
 *  Or an identity: `pic` (a picture or avatar, HTML), `role` above the name, `sub` under it; `wide` for a 16:9 picture.
 *  `meta` and `sub` are HTML; `t`, `role` and the accent are text. */
export function titleBand(o) {
  const tag = o.tag ?? 'h1';
  if (o.pic) return `<div class="tband ident${o.wide ? ' alb' : ''}">${o.pic}<div class="tbx"><div class="role">${esc(o.role)}</div><${tag}>${esc(o.t)}</${tag}><div class="meta">${o.sub ?? ''}</div></div></div>`;
  const acc = o.accent?.t ? `${o.t ? ' · ' : ''}<span class="tmood" style="color:${o.accent.c}">${esc(o.accent.t)}</span>` : '';
  return `<div class="tband"><${tag}${o.color ? ` style="color:${o.color}"` : ''}>${o.icon ?? ''}<span>${esc(o.t)}${acc}</span></${tag}>${o.meta ? `<span class="tmeta">${o.meta}</span>` : ''}</div>`;
}
/** The action row, one D-pad band: a `primary` button (the box's first stop, data-entry) and a `secondary` beside it
 *  (its label may hide on narrow screens: it keeps an aria-label), each { label, icon, attrs, cls }, then grey `meta`
 *  (HTML). A secondary shows only with a primary; with neither and no meta the row is left out. */
export function actionRow(o) {
  const p = o.primary, s = o.secondary;
  const btns = p ? `<div class="acts"><button class="btn${p.cls ? ` ${p.cls}` : ''}" ${p.attrs} data-entry>${p.icon ?? ''}${esc(p.label)}</button>${s ? `<button class="btn ghost${s.cls ? ` ${s.cls}` : ''}" ${s.attrs} aria-label="${esc(s.label)}">${s.icon ?? ''}<span class="slbl">${esc(s.label)}</span></button>` : ''}</div>` : '';
  return btns || o.meta ? `<div class="actrow prow" data-band>${btns}${o.meta ? `<span class="pmeta">${o.meta}</span>` : ''}</div>` : '';
}
/** The header's sticker slot: an SVG drawing (`svg`, 210 × 140 view box) in the header's colour, rising from its
 *  bottom-right edge; `at` 'top' hangs it from the top-right corner, 'lift' raises it (an app may add its own). */
export const peek = (svg, at = '') => `<div class="peek${at ? ` ${at}` : ''}" aria-hidden="true"><svg viewBox="0 0 210 140">${svg}</svg></div>`;
