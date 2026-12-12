// =====================================================================================================================
// Shared components (p4c-shared-components.md): the parts every page is drawn from, for Muzic and Moviez alike. A
// module under ui/ imports only ui/ (the module guard checks it). A component is a function from plain data to HTML
// text: every value through esc(), no listeners, no state; behaviour stays in the page's delegated handlers.
// =====================================================================================================================
/** Text made safe for HTML: element content and attribute values alike. */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** A YouTube video's thumbnail (mqdefault, 320 × 180). */
export const thumbUrl = (v) => `https://i.ytimg.com/vi/${encodeURIComponent(v)}/mqdefault.jpg`;
/** The thumbnail as a row's picture (64 × 36, loaded as it scrolls into view). */
export const thumb = (v) => `<img class="th" loading="lazy" src="${thumbUrl(v)}" alt="">`;
