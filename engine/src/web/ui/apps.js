import { esc } from './html.js';

// The apps of KAPZ (kapps-paths.md §4): one list. The switch in the rail and the phone header is drawn from it, and the
// forward page at / accepts only these ids (dashboard.ts KAPPS; a test keeps the two equal). A third app is one entry.

const icon = (d) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const APPS = [
  { id: 'muzic', name: 'Muzic', path: '/muzic/', icon: icon('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>') },
  { id: 'moviez', name: 'Moviez', path: '/moviez/', icon: icon('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M17 9h4M3 15h4M17 15h4"/>') },
];
/** Where the forward page at / reads the last app used on this device. */
export const LAST_APP = 'kapps.app';
/** Opening an app records it, so a bare / comes back here. */
export function rememberApp(id) {
  try { localStorage.setItem(LAST_APP, id); } catch { /* storage off: / opens the first app */ }
}
/** The switch: plain links, so D-pad focus reaches them like any rail entry. The rail lists every app with the current
 *  one marked; the phone header (`others`) shows only the other apps, as round icons. */
export function appSwitch(current, others = false) {
  return APPS.filter((a) => !others || a.id !== current).map((a) =>
    `<a href="${esc(a.path)}" aria-label="${esc(a.name)}"${a.id === current ? ' aria-current="page"' : ''}>${a.icon}<span class="lbl">${esc(a.name)}</span></a>`).join('');
}
