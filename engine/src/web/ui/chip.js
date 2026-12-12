import { esc } from './html.js';
import { ICON_L, ICON_R } from './icons.js';

// Chips (p4c-shared-components.md §3.2): a filter chip, a row of them (one D-pad band), a divider, a stepper.

/** A filter chip. `attrs`: what the delegated handler reads, as a [name, value] pair (the value escaped) or a string
 *  written as is. `on` is aria-pressed. A chip with a `count` of 0 is disabled unless pressed (the remote skips it);
 *  `disabled` overrides. `dot` is a colour; `icon` HTML before the label; `aria` labels a chip without text. `dashed`
 *  (an open choice), `open` (the group whose options show), `cls` (an app's own variant) style it. */
export function chip(o) {
  const attrs = Array.isArray(o.attrs) ? `${o.attrs[0]}="${esc(o.attrs[1])}"` : o.attrs;
  const off = o.disabled ?? (o.count === 0 && !o.on);
  return `<button class="chip${o.cls ? ` ${o.cls}` : ''}${o.dashed ? ' dashed' : ''}${o.open ? ' open' : ''}" ${attrs} aria-pressed="${o.on}"${o.aria ? ` aria-label="${esc(o.aria)}"` : ''}${off ? ' disabled' : ''}>`
    + `${o.dot ? `<span class="dot" style="background:${o.dot}"></span>` : ''}${o.icon ?? ''}${esc(o.label ?? '')}${o.count !== undefined ? `<span class="cn">${o.count}</span>` : ''}</button>`;
}
/** One band of chips: a group for screen readers, one stop row for the D-pad (Up and Down enter at its pressed chip).
 *  `cls` adds an app's class in front. */
export const chipBand = (label, html, cls = '') => `<div class="${cls ? `${cls} ` : ''}nrow" role="group" aria-label="${esc(label)}" data-band>${html}</div>`;
/** Chip bands stacked in one group (`rows`: [label, chips HTML] pairs); `label` names the group. */
export const chipRows = (rows, label = 'Narrow') => `<div class="narrow" role="group" aria-label="${esc(label)}">${rows.map(([l, html]) => chipBand(l, html)).join('')}</div>`;
/** A single band in its own group. */
export const chipRow = (label, html) => chipRows([[label, html]]);
/** A thin line between two groups of chips in one band. */
export const divider = () => '<span class="ndiv" aria-hidden="true"></span>';
/** ◀ value ▶, with ◀ and ▶ as their own buttons (Right moves onto ▶, OK steps). `prev` / `next`: each button's
 *  attributes, or null at the end of the range (disabled). `fk` names the buttons "<fk>-prev" and "<fk>-next", so
 *  focus stays on the same end after a step and moves to the partner when its end disables. `small`: the compact size. */
export function stepper(o) {
  const b = (attr, fk, label, icon) => `<button class="sbtn" data-fk="${fk}" ${attr ?? 'disabled'} aria-label="${esc(label ?? '')}">${icon}</button>`;
  const n = o.small ? 14 : 22;
  return `<span class="stepper${o.small ? ' sm' : ''}" role="group" aria-label="${esc(o.label)}">${b(o.prev, `${o.fk}-prev`, o.prevLabel, ICON_L(n))}<span class="sval">${o.value}</span>${b(o.next, `${o.fk}-next`, o.nextLabel, ICON_R(n))}</span>`;
}
