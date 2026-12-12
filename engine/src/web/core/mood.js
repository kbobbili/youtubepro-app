/** Loads and mood writes share one counter (A.6): a load applies its data only if no load began and no write was saved
 *  after it began. */
export const loadGate = { seq: 0, begin() { return ++this.seq; }, current(n) { return n === this.seq; }, written() { this.seq++; } };
/**
 * A saved correction, applied to the catalog as the server would send it (A.6): the song (by key, else video) takes its
 * new mood in the year songs and every collection, and moves from its old mood playlist to the new one, in that list's
 * order (newest year, then views). This Year keeps it. Returns whether anything changed. The page re-derives from this,
 * then reloads; the queue and playback are untouched.
 */
export function moveMood(d, lang, key, vid, mood, corrected) {
  const L = d.languages.find((l) => l.language === lang);
  if (!L) return false;
  const yearSongs = L.years.flatMap((y) => y.songs);
  const mine = yearSongs.some((s) => s.songKey === key) ? yearSongs.filter((s) => s.songKey === key) : yearSongs.filter((s) => s.videoId === vid);
  const vids = new Set([vid, ...mine.map((s) => s.videoId)]);
  for (const s of mine) { s.playlist = mood; s.corrected = corrected; }
  const moodCols = L.collections.filter((c) => c.kind === 'mood');
  let entry = null;
  for (const c of moodCols) {
    if (c.mood === mood) continue;
    for (let i = c.songs.length - 1; i >= 0; i--) if (vids.has(c.songs[i].videoId)) entry = c.songs.splice(i, 1)[0];
  }
  for (const c of L.collections) for (const x of c.songs) if (vids.has(x.videoId)) x.playlist = mood;
  const to = moodCols.find((c) => c.mood === mood);
  if (entry && to && !to.songs.some((x) => vids.has(x.videoId))) {
    entry.playlist = mood;
    const at = to.songs.findIndex((x) => x.year < entry.year || (x.year === entry.year && x.views < entry.views));
    to.songs.splice(at < 0 ? to.songs.length : at, 0, entry);
  }
  return mine.length > 0 || !!entry;
}
