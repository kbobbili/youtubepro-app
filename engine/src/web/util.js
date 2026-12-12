import { esc, thumb, thumbUrl } from './ui/html.js';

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
export { esc, thumb, thumbUrl }; // ui/html.js (p4c-shared-components.md §2): every page's import stays as it was
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
const VIEWS = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }); // one formatter: building one per row was the top cost of long lists (p5-lighter-drawing.md slice 1)
export const compact = (n) => VIEWS.format(n);
export const fmtT = (t) => { t = Math.max(0, Math.floor(t || 0)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
export const moodColor = (m) => MOODC[m] ?? ACCENT;
export const initials = (name) => name.split(/[\s&+,\-–]+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase();
export const shuffled = (a) => { const x = a.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };
export const yearSpan = (songs) => { if (!songs.length) return ''; const ys = songs.map((s) => s.year); const lo = Math.min(...ys), hi = Math.max(...ys); return lo === hi ? `${lo}` : `${lo}–${hi}`; };
