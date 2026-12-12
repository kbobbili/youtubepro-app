export const MILESTONES = [1e8, 5e8, ...Array.from({ length: 20 }, (_, i) => (i + 1) * 1e9)];
/** One week's places: items with a gain in week `k`, most first (ties by id), the top `size`: id → place. */
export function weekPlaces(items, k, size) {
  return new Map(items.filter((x) => x.gains[k] != null).sort((a, b) => b.gains[k] - a.gains[k] || (a.id < b.id ? -1 : 1)).slice(0, size).map((x, i) => [x.id, i + 1]));
}
/** A weekly chart over items { id, gains } (gains[0]: the newest week): this week's top `size` with each one's gain, last
 *  week's place, weeks on the chart and best place in the weeks kept. `moves` is false while there is no earlier week. */
export function weeklyChart(items, size) {
  const W = items.reduce((n, x) => Math.max(n, x.gains.length), 0);
  if (!W) return { rows: [], moves: false };
  const weeks = Array.from({ length: W }, (_, k) => weekPlaces(items, k, size)), byId = new Map(items.map((x) => [x.id, x]));
  const rows = [...weeks[0]].map(([id, place]) => {
    const on = weeks.map((w) => w.get(id)).filter(Boolean);
    return { id, place, gain: byId.get(id).gains[0], last: weeks[1]?.get(id) ?? null, weeks: on.length, best: Math.min(...on) };
  });
  return { rows, moves: W > 1 };
}
/** ▲n / ▼n / = / NEW (first week on the chart) / BACK (on it before, not last week): [class, label]; null without moves. */
export function moveOf(r, moves) {
  if (!moves) return null;
  if (r.last == null) return r.weeks > 1 ? ['back', 'BACK'] : ['new', 'NEW'];
  const d = r.last - r.place;
  return d > 0 ? ['up', `▲${d}`] : d < 0 ? ['down', `▼${-d}`] : ['same', '='];
}
/** An album's weekly gains: each week, the sum over its songs with a gain that week (null when none had one). */
export function albumGains(songs, gains) {
  const W = songs.reduce((n, s) => Math.max(n, gains[s.videoId]?.length ?? 0), 0);
  return Array.from({ length: W }, (_, k) => songs.reduce((t, s) => { const g = gains[s.videoId]?.[k]; return g == null ? t : (t ?? 0) + g; }, null));
}
/** Last 3 months: items by their total gain over every week kept, most first (ties by id), the top `size`; each with
 *  that total, its weeks on the weekly chart and its best weekly place (null if never on it). No movement. */
export function windowChart(items, size) {
  const W = items.reduce((n, x) => Math.max(n, x.gains.length), 0);
  if (!W) return { rows: [], moves: false };
  const weeks = Array.from({ length: W }, (_, k) => weekPlaces(items, k, size));
  const rows = items.map((x) => ({ id: x.id, gain: x.gains.reduce((t, g) => (g == null ? t : t + g), 0), n: x.gains.filter((g) => g != null).length }))
    .filter((x) => x.n).sort((a, b) => b.gain - a.gain || (a.id < b.id ? -1 : 1)).slice(0, size)
    .map((x, i) => { const on = weeks.map((w) => w.get(x.id)).filter(Boolean); return { id: x.id, place: i + 1, gain: x.gain, last: null, weeks: on.length, best: on.length ? Math.min(...on) : null }; });
  return { rows, moves: false };
}
/** Recent 1B club: songs over a billion that joined in the history kept (`joined`: { videoId, on }), latest first, then
 *  the rest, newest release first (ties: more views). Each as { s, on } (on: null for the rest). */
export function recentClub(songs, joined) {
  const on = new Map(joined.map((j) => [j.videoId, j.on])), over = songs.filter((s) => s.views >= 1e9);
  const recent = over.filter((s) => on.has(s.videoId)).sort((a, b) => on.get(b.videoId).localeCompare(on.get(a.videoId)) || b.views - a.views);
  const rest = over.filter((s) => !on.has(s.videoId)).sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '') || b.views - a.views);
  return [...recent.map((s) => ({ s, on: on.get(s.videoId) })), ...rest.map((s) => ({ s, on: null }))];
}
export const nextMilestone = (v) => MILESTONES.find((m) => m > v) ?? null;
export const markLabel = (m) => (m >= 1e9 ? `${m / 1e9}B` : `${m / 1e6}M`);
/** Whole weeks to a milestone at this week's gain: "Within a week", "About a week", "About N weeks", "Months away". */
export function etaText(remaining, gain) {
  if (!(gain > 0)) return '';
  const w = remaining / gain;
  return w <= 1 ? 'Within a week' : w < 1.5 ? 'About a week' : w <= 26 ? `About ${Math.round(w)} weeks` : 'Months away';
}
/** The songs nearest their next milestone, by share of the way there (ties: more views), up to `n`. */
export function nextToCross(songs, gains, n) {
  return songs.map((s) => { const m = nextMilestone(s.views); return m && { s, mark: m, share: s.views / m, eta: etaText(m - s.views, gains[s.videoId]?.[0]) }; })
    .filter(Boolean).sort((a, b) => b.share - a.share || b.s.views - a.s.views).slice(0, n);
}
