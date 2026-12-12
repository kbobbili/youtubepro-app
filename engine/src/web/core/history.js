/**
 * The History page's numbers (listener-data.md §9, §9.1). "Last 7 days" is today plus the six local calendar days
 * before it: from local midnight six days ago until the end of today, in the browser's time zone. One cutoff for
 * everything on the page: the strip, the totals, the box meta, the chip counts, Played 2+ times, the rows and the queue.
 * The server sends 8 days so that this window is always covered (daylight saving, time zones); the page cuts.
 */
export const HISTORY_DAYS = 7;
export const pad2 = (n) => String(n).padStart(2, '0');
/** A local calendar day as "YYYY-MM-DD". */
export const dayKeyOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
/** The window's days, oldest first: { key, start, end } in ms, each from local midnight to the next local midnight
 *  (23 or 25 hours across a daylight-saving change). The last is today. */
export function historyDays(now) { return localDays(now, HISTORY_DAYS); }
/** The last `n` local calendar days, oldest first, the last one today (the admin view's 7, 30 and 90 days too). */
export function localDays(now, n) {
  const d = new Date(now), y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
  return Array.from({ length: n }, (_, i) => {
    const start = new Date(y, m, day - (n - 1) + i).getTime(), end = new Date(y, m, day - (n - 2) + i).getTime();
    return { key: dayKeyOf(start), start, end };
  });
}
/**
 * Everything the page shows, from the merged plays (any order) at time `now`.
 * - `songOf(play)` → the song as the page knows it today (by song key, then video), or null: a play whose song has
 *   left the catalog is hidden, not counted.
 * - `sel` = { day: "YYYY-MM-DD" | null, mood: 'all' | mood, fav: bool, repeats: bool, isFav(song) → bool, lang }.
 *   `lang` ('all' when left out) keeps one language's plays (a play carries its `language`): it narrows everything,
 *   the strip and totals too. `langs` counts the window's plays per language whatever the other choices are.
 * A song is one song by its key (else its video). Repeats are counted within the chosen day (or the whole window), before
 * the mood, ♥ and Played 2+ times filters. Each chip counts the rows it would show with the other chips as they are.
 */
export function historyView(plays, now, songOf, sel) {
  const days = historyDays(now).map((d) => ({ ...d, plays: 0, heardS: 0, moods: {} }));
  const from = days[0].start, to = days[days.length - 1].end;
  const idOf = (s) => s.songKey || s.videoId;
  const all = [], langs = {}, lang = sel.lang ?? 'all';
  for (const p of plays) {
    const t = Date.parse(p.playedAt);
    if (!(t >= from && t < to)) continue;
    const song = songOf(p);
    if (!song) continue;
    langs[p.language] = (langs[p.language] ?? 0) + 1;
    if (lang !== 'all' && p.language !== lang) continue;
    const day = days.find((d) => t >= d.start && t < d.end);
    day.plays++; day.heardS += p.heardS;
    day.moods[song.mood] = (day.moods[song.mood] ?? 0) + p.heardS;
    all.push({ play: p, song, t, day: day.key });
  }
  all.sort((a, b) => b.t - a.t || (a.play.playId < b.play.playId ? -1 : 1));
  const total = { plays: all.length, heardS: all.reduce((n, r) => n + r.play.heardS, 0) };
  const scoped = sel.day ? all.filter((r) => r.day === sel.day) : all;
  const times = new Map();
  for (const r of scoped) times.set(idOf(r.song), (times.get(idOf(r.song)) ?? 0) + 1);
  const okMood = (r, m) => m === 'all' || r.song.mood === m, okFav = (r, f) => !f || !!sel.isFav(r.song), okRep = (r, on) => !on || times.get(idOf(r.song)) >= 2;
  const rows = scoped.filter((r) => okMood(r, sel.mood) && okFav(r, sel.fav) && okRep(r, sel.repeats));
  const counts = { mood: {}, fav: 0, repeats: 0, anyFav: false }; // anyFav: the ♥ chip shows once the chosen days hold a favorite
  for (const r of scoped) {
    if (sel.isFav(r.song)) counts.anyFav = true;
    if (okFav(r, sel.fav) && okRep(r, sel.repeats)) { counts.mood.all = (counts.mood.all ?? 0) + 1; counts.mood[r.song.mood] = (counts.mood[r.song.mood] ?? 0) + 1; }
    if (okMood(r, sel.mood) && okRep(r, sel.repeats) && sel.isFav(r.song)) counts.fav++;
    if (okMood(r, sel.mood) && okFav(r, sel.fav) && times.get(idOf(r.song)) >= 2) counts.repeats++;
  }
  // ×N on a repeated song's newest row; the queue holds each song once, newest play first.
  const at = new Map(), queue = [], out = [];
  for (const r of rows) {
    const id = idOf(r.song), first = !at.has(id);
    if (first) { at.set(id, queue.length); queue.push(r.song); }
    out.push({ ...r, times: first && times.get(id) >= 2 ? times.get(id) : 0, qi: at.get(id) });
  }
  const groups = [];
  for (const r of out) {
    const g = groups[groups.length - 1];
    if (g?.day === r.day) { g.rows.push(r); g.heardS += r.play.heardS; } else groups.push({ day: r.day, start: days.find((d) => d.key === r.day).start, rows: [r], heardS: r.play.heardS });
  }
  return { days, total, rows: out, groups, queue, counts, langs, heardS: out.reduce((n, r) => n + r.play.heardS, 0) };
}
/** Time listened: "1 h 18 m", "38 m", "0 m". */
export function listenedLabel(s) {
  const m = Math.floor(s / 60), h = Math.floor(m / 60);
  return h ? `${h} h ${m % 60} m` : `${m} m`;
}
/**
 * A People row's numbers (sharing-phase-6-admin-view.md §5.1), from the person's `activity` as /api/admin/people sends
 * it ({ recent: 8 days of plays, last: their newest 10 }). History's rules: the same 7 local days, and a play whose song
 * has left the catalog (`songOf` → null) is not counted. `days`: songs per day, oldest first, today last; `last`: the
 * newest of `last` still in the catalog, or null.
 */
export function peopleWeek(activity, now, songOf) {
  const days = historyDays(now), counts = days.map(() => 0);
  const from = days[0].start, to = days[days.length - 1].end;
  for (const p of activity?.recent ?? []) {
    const t = Date.parse(p.playedAt);
    if (!(t >= from && t < to) || !songOf(p)) continue;
    counts[days.findIndex((d) => t >= d.start && t < d.end)]++;
  }
  let last = null;
  for (const p of activity?.last ?? []) { last = songOf(p); if (last) break; }
  return { days: counts, total: counts.reduce((a, b) => a + b, 0), last };
}
/**
 * A person's page (sharing-phase-6-admin-view.md §5.3–5.5), from GET /api/admin/people/<id>/activity: the server sends
 * raw rows, the page counts. Every count follows History's rules: a play is matched to today's catalog (`songOf`, by
 * song key, then video) and one whose song is gone is left out; days are local calendar days. Every language together.
 */
export const ADMIN_DAYS = 90; // plays are kept 90 days: the longest range, and as far back as the History tab goes
/** The plays matched to the catalog, newest first: { play, song, t }. Run once per answer, not per draw. */
export function adminMatch(plays, songOf) {
  const out = [];
  for (const p of plays ?? []) { const song = songOf(p); if (song) out.push({ play: p, song, t: Date.parse(p.playedAt) }); }
  return out.sort((a, b) => b.t - a.t);
}
/** One song across languages: its language, then its key (else its video). */
export const adminSongId = (s) => `${s.lang ?? ''}|${s.songKey || s.videoId}`;
/** Favorites still in the catalog, newest heart first: { fav, song }. The Favorites tile and tab both count these. */
export function adminFavorites(favorites, songOf) {
  const out = [];
  for (const f of favorites ?? []) { const song = songOf(f); if (song) out.push({ fav: f, song }); }
  return out.sort((a, b) => (a.fav.addedAt < b.fav.addedAt ? 1 : a.fav.addedAt > b.fav.addedAt ? -1 : 0));
}
/** Whole percentages that add up to 100 (largest remainder), biggest first: [{ key, value, pct }]. */
export function sharePct(values) {
  const total = Object.values(values).reduce((a, b) => a + b, 0);
  const rows = Object.entries(values).filter(([, v]) => v > 0).map(([key, value]) => ({ key, value, raw: total ? (value * 100) / total : 0 }));
  rows.forEach((r) => { r.pct = Math.floor(r.raw); });
  let left = total ? 100 - rows.reduce((a, r) => a + r.pct, 0) : 0;
  for (const r of [...rows].sort((a, b) => (b.raw - b.pct) - (a.raw - a.pct))) { if (left <= 0) break; r.pct++; left--; }
  return rows.sort((a, b) => b.value - a.value).map(({ key, value, pct }) => ({ key, value, pct }));
}
/**
 * The Listening tab over the last `range` local days (7, 30 or 90) from the matched plays.
 * - `bars`: one per day for 7 and 30 days; one per week for 90 (13 bars, counted back from today, the oldest partial).
 *   Each { first, last (day keys), start, n }.
 * - `moods`: share of time heard (heardS), as the owner's History weighs moods: [{ key: mood, value: s, pct }].
 * - `topSongs` / `topArtists`: five each by times played, ties to the most recently played. An artist is a song's
 *   singers plus its album's music directors (`o.artistsOf(song)` → [{ id, name }]), each artist once per play.
 * - `mostlyOn`: the device id with the most plays in the range (plays from before profiles have none and never win),
 *   ties to the most recent; null when none.
 */
export function adminListening(matched, now, range, o) {
  const days = localDays(now, range), from = days[0].start, to = days[days.length - 1].end;
  const at = new Map(days.map((d, i) => [d.key, i])), perDay = days.map(() => 0);
  const rows = matched.filter((r) => r.t >= from && r.t < to);
  const moodS = {}, songs = new Map(), artists = new Map(), devices = new Map();
  let heardS = 0;
  for (const r of rows) { // newest first: the first time a key is seen is its most recent play
    perDay[at.get(dayKeyOf(r.t))]++;
    heardS += r.play.heardS;
    moodS[r.song.mood] = (moodS[r.song.mood] ?? 0) + r.play.heardS;
    const sk = adminSongId(r.song);
    (songs.get(sk) ?? songs.set(sk, { song: r.song, times: 0, t: r.t }).get(sk)).times++;
    const once = new Set();
    for (const a of o.artistsOf(r.song)) {
      if (once.has(a.id)) continue;
      once.add(a.id);
      (artists.get(a.id) ?? artists.set(a.id, { id: a.id, name: a.name, times: 0, t: r.t }).get(a.id)).times++;
    }
    if (r.play.deviceId) (devices.get(r.play.deviceId) ?? devices.set(r.play.deviceId, { id: r.play.deviceId, times: 0, t: r.t }).get(r.play.deviceId)).times++;
  }
  const top = (m) => [...m.values()].sort((a, b) => b.times - a.times || b.t - a.t);
  let bars;
  if (range <= 30) bars = days.map((d, i) => ({ first: d.key, last: d.key, start: d.start, n: perDay[i] }));
  else {
    bars = [];
    for (let e = days.length; e > 0; e -= 7) {
      const s = Math.max(0, e - 7);
      bars.unshift({ first: days[s].key, last: days[e - 1].key, start: days[s].start, n: perDay.slice(s, e).reduce((a, b) => a + b, 0) });
    }
  }
  return { songs: rows.length, heardS, bars, moods: sharePct(moodS), topSongs: top(songs).slice(0, 5), topArtists: top(artists).slice(0, 5), mostlyOn: top(devices)[0]?.id ?? null };
}
/**
 * The History tab: week `week` back (0 = the seven local days ending today), as far as 90 days (13 weeks, the oldest
 * partial). `day` (a day key of that week) narrows the list to one day; null shows the week.
 * → { week, days: [{ key, start, n }], total, sel, groups: [{ day, start, rows }] newest first, older, newer }.
 */
export function adminWeek(matched, now, week, day) {
  const all = localDays(now, ADMIN_DAYS), weeks = Math.ceil(ADMIN_DAYS / 7);
  const w = Math.min(Math.max(0, week | 0), weeks - 1), e = all.length - 7 * w, s = Math.max(0, e - 7);
  const days = all.slice(s, e).map((d) => ({ key: d.key, start: d.start, n: 0 }));
  const from = all[s].start, to = all[e - 1].end, at = new Map(days.map((d, i) => [d.key, i]));
  const rows = matched.filter((r) => r.t >= from && r.t < to).map((r) => ({ ...r, day: dayKeyOf(r.t) }));
  for (const r of rows) days[at.get(r.day)].n++;
  const sel = day && at.has(day) ? day : null, groups = [];
  for (const r of sel ? rows.filter((x) => x.day === sel) : rows) {
    const g = groups[groups.length - 1];
    if (g?.day === r.day) g.rows.push(r); else groups.push({ day: r.day, start: days[at.get(r.day)].start, rows: [r] });
  }
  return { week: w, days, total: rows.length, sel, groups, older: w < weeks - 1, newer: w > 0 };
}
/** Time heard as a clock: "4:22". */
export const heardClock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
