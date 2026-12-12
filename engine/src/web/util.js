// =====================================================================================================================
// Utilities and colours (the top of the old page's State section; state.js holds the state)
// =====================================================================================================================
export const MOODC = { this_year: '#A6D84A', party: '#F5A524', romantic: '#F0719B', soulful: '#5DB7F0' };
export const ACCENT = '#FF7A59';
// Page colours (dashboard-list-box.md §5.5): a Years, Albums or Artists box header with no mood chosen (Any mood).
export const PAGEC = { years: '#8C93FF', albums: '#E9C46A', artists: '#5ED39A' };
// JioSaavn tags (jiosaavn-tags.md §7): Home's All-time tiles after the moods, one fixed colour each, apart from the moods.
export const TAGS = ['dance', 'workout', 'road_trip'];
export const TAG_NAME = { dance: 'Dance', workout: 'Workout', road_trip: 'Road trip' };
export const TAGC = { dance: '#B48CFF', workout: '#FF5470', road_trip: '#35CDB0' };

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
export const compact = (n) => Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
export const fmtT = (t) => { t = Math.max(0, Math.floor(t || 0)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
export const moodColor = (m) => MOODC[m] ?? ACCENT;
export const initials = (name) => name.split(/[\s&+,\-–]+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase();
export const thumbUrl = (v) => `https://i.ytimg.com/vi/${encodeURIComponent(v)}/mqdefault.jpg`;
export const thumb = (v) => `<img class="th" loading="lazy" src="${thumbUrl(v)}" alt="">`;
export const shuffled = (a) => { const x = a.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };
export const yearSpan = (songs) => { if (!songs.length) return ''; const ys = songs.map((s) => s.year); const lo = Math.min(...ys), hi = Math.max(...ys); return lo === hi ? `${lo}` : `${lo}–${hi}`; };
export const ICON_MORE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>';
export const ICON_SHUF = '<svg class="shic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>';
export const ICON_PLAY = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>';
