// The icons the components and pages draw (p4c-shared-components.md §3.6), one copy each. Inline SVG in currentColor,
// hidden from screen readers: the button around an icon carries its label. The shell's own markup keeps its inline SVGs.
export const ICON_MORE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>';
export const ICON_SHUF = '<svg class="shic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>';
export const ICON_PLAY = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>';
export const ICON_CHECK = '<svg class="ck" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>';
/** Chevrons ‹ and › at `n` px; `round` joins the stroke round (a Home row's scroll arrows). */
const chevron = (d) => (n, round = false) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"${round ? ' stroke-linejoin="round"' : ''} aria-hidden="true"><path d="${d}"/></svg>`;
export const ICON_L = chevron('M15 6l-6 6 6 6');
export const ICON_R = chevron('M9 6l6 6-6 6');
/** The heart: its path (also drawn by the Favorites sticker), outlined (a row's toggle) or filled in a colour. */
export const HEART_PATH = 'M12 21s-7.5-4.6-9.5-9.2C1.2 8.6 3.3 5 6.8 5c2 0 3.4 1.1 4.2 2.4h2C13.8 6.1 15.2 5 17.2 5c3.5 0 5.6 3.6 4.3 6.8C19.5 16.4 12 21 12 21z';
export const ICON_HEART = (n = 20) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="${HEART_PATH}"/></svg>`;
export const ICON_HEART_FILL = (n, c) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="${c}" aria-hidden="true"><path d="${HEART_PATH}"/></svg>`;
/** The family badge (dashboard-install.md §3.2): the round gradient tile; `gid` names its gradient, unique on the page. */
export const BADGE = (n, gid) => `<svg class="mark" width="${n}" height="${n}" viewBox="0 0 160 160" aria-hidden="true" style="flex:none"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFB27D"/><stop offset=".55" stop-color="#FA6E4E"/><stop offset="1" stop-color="#B8245E"/></linearGradient></defs><circle cx="80" cy="80" r="80" fill="url(#${gid})"/><g transform="translate(80 81) scale(.78) translate(-80 -81)"><g fill="none" stroke="#17120F" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"><rect x="28" y="34" width="104" height="72" rx="12"/><path d="M60 128h40M80 106v22"/></g><path d="M70 54v32l26-16z" fill="#17120F" stroke="#17120F" stroke-width="6" stroke-linejoin="round"/></g></svg>`;
