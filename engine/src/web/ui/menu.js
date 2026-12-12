import { esc } from './html.js';
import { ICON_CHECK } from './icons.js';

// The menu and the sheet (p4c-shared-components.md §3.5): mechanics only. Which entries a menu holds, when it opens
// and what Back does stay with the app; so do a sheet's history layer and what unlocks scrolling behind it.

/** A menu's heading (phones): a bold first line, then grey lines; text. */
export const menuHead = (title, lines) => `<div class="mhd" role="presentation"><b>${esc(title)}</b>${lines.map((l) => `<span>${esc(l)}</span>`).join('')}</div>`;
/** An entry: `attrs` (what the delegated handler reads, written as is), `label` (text), `small` (a grey line above it).
 *  A choice among several (`checked` true or false) is a radio entry led by a `dot` colour, ticked when checked.
 *  `disabled` while it can't be picked. */
export function menuItem(o) {
  const dis = o.disabled ? ' disabled' : '';
  if (o.checked !== undefined) return `<button class="mi" role="menuitemradio" aria-checked="${o.checked}" ${o.attrs}${dis}><span class="dot" style="background:${o.dot}"></span>${esc(o.label)}${o.checked ? ICON_CHECK : ''}</button>`;
  if (o.small === undefined) return `<button class="mi" role="menuitem" ${o.attrs}${dis}>${esc(o.label)}</button>`;
  return `<button role="menuitem" ${o.attrs}${dis}><small>${esc(o.small)}</small>${esc(o.label)}</button>`;
}
/** A line of status inside a menu (a save that failed). */
export const menuNote = (text) => `<div class="mns" role="status">${esc(text)}</div>`;
/** Show `menu` next to the button that opened it: under it, right edges aligned, kept 8 px inside the window. */
export function placeMenu(menu, btn) {
  menu.hidden = false;
  const r = btn.getBoundingClientRect();
  menu.style.top = `${Math.max(8, Math.min(r.bottom + 4, innerHeight - menu.offsetHeight - 8))}px`;
  menu.style.left = `${Math.max(8, r.right - menu.offsetWidth)}px`;
}
/** Open a sheet over the page: the sheet and its `scrim` show, and `behind` stays visible but takes no taps and is
 *  not announced (inert). */
export function openSheet(sheet, scrim, behind) {
  sheet.hidden = false; scrim.hidden = false;
  behind.inert = true;
}
/** Close it again; `behind` takes taps again. */
export function closeSheet(sheet, scrim, behind) {
  sheet.hidden = true; scrim.hidden = true;
  behind.inert = false;
}
/** Keep Tab and Shift+Tab inside `sheet`, cycling through what `focusables(sheet)` lists; `onClose` runs on a scrim
 *  tap. Run once. */
export function wireSheet(sheet, scrim, focusables, onClose) {
  scrim.addEventListener('click', onClose);
  sheet.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const b = focusables(sheet), i = b.indexOf(document.activeElement);
    e.preventDefault();
    b[(i + (e.shiftKey ? -1 : 1) + b.length) % b.length]?.focus();
  });
}
