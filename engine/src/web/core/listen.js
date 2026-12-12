/**
 * The play counter (listener-data.md §6). The page tells it what the player does; it decides what a play is and hands
 * each play to `o.record` (the outbox) when it counts and again, larger, when it settles.
 *
 * - Heard time is the sum of the spans the player spent playing (state 1), from wall-clock timestamps: buffering,
 *   pausing and seeking add nothing. A seek the page didn't make is seen on the next check (the position leaves the
 *   span's track by more than SEEK_SLACK_S), and splits the span.
 * - A play counts at 30 s heard, or half the song when the player reports a duration under a minute. Checked on every
 *   event and on the page's 500 ms tick, so 30 s of playing with no event still counts.
 * - A move the page didn't ask for (the phone playlist went on by itself: song ended, blocked video, lock-screen Next)
 *   credits only what the page can prove: a jump of one closes the old span when the new song started (T − p), never
 *   past the old song's end; a longer jump credits nothing to the songs in between and closes the old span at the last
 *   moment the page was seen running.
 * - A play's `playedAt` is when it first played (a restored, paused queue has not played yet).
 *
 * `o.now()` → ms; `o.uuid()`; `o.record({ playId, language, tmdbId, songKey, videoId, playedAt, heardS })`; `o.log(text)`.
 */
export const PLAY_COUNTS_S = 30;
export const PLAY_MAX_S = 3600;
export const SEEK_SLACK_S = 3;
export function makePlayCounter(o) {
  let cur = null;   // { song, qi, n, playId, playedAt, closedMs, open: { at, pos } | null, dur, counted, lastPos, ended }
  let lastSeen = 0; // the last moment the page was seen running (an event or a check)
  const thresholdMs = (c) => 1000 * (c.dur > 0 && c.dur < 60 ? c.dur / 2 : PLAY_COUNTS_S);
  const heardMs = (c, at) => c.closedMs + (c.open ? Math.max(0, at - c.open.at) : 0);
  const heardS = (c, at) => Math.min(PLAY_MAX_S, Math.floor(heardMs(c, at) / 1000));
  const emit = (c, at) => o.record({ playId: c.playId, language: c.song.lang, tmdbId: c.song.tmdbId, songKey: c.song.songKey, videoId: c.song.videoId, playedAt: new Date(c.playedAt).toISOString(), heardS: heardS(c, at) });
  function open(c, at, pos) { if (c.open) return; c.open = { at, pos }; c.playedAt ??= at; }
  function close(c, at) { if (!c.open) return; c.closedMs += Math.max(0, at - c.open.at); c.open = null; }
  function maybeCount(c, at) {
    if (c.counted || heardMs(c, at) < thresholdMs(c) || heardS(c, at) < 1) return;
    c.counted = true;
    emit(c, at);
  }
  function settleAt(at) {
    const c = cur;
    if (!c) return;
    cur = null;
    close(c, at);
    if (!c.counted && heardMs(c, at) >= thresholdMs(c) && heardS(c, at) >= 1) c.counted = true;
    if (c.counted) emit(c, at);
  }
  function begin(song, qi, n, dur) {
    cur = { song, qi, n, playId: o.uuid(), playedAt: null, closedMs: 0, open: null, dur: dur > 0 ? dur : 0, counted: false, lastPos: 0, ended: false };
    return cur;
  }
  const seen = (now) => { lastSeen = now; };
  const same = (c, vid) => !vid || vid === c.song.videoId;

  return {
    /** The page starts a song (playAt, a restored queue): the playing one settles now. */
    start(song, qi, n) {
      const now = o.now();
      seen(now);
      settleAt(now);
      if (song) begin(song, qi, n, 0);
    },
    /** The player moved to queue index `qi` by itself; at time `T` it reports position `p` (s) of the new song. */
    moved(song, qi, n, T, p, dur, playing) {
      const c = cur;
      if (c) {
        const step = c.n === n ? (((qi - c.qi) % n) + n) % n : 0;
        if (step === 1) {
          let end = T - p * 1000; // when the new song started, by the player's clock
          if (c.open && c.dur > 0) end = Math.min(end, c.open.at + Math.max(0, c.dur - c.open.pos) * 1000);
          settleAt(Math.max(end, c.open?.at ?? end));
        } else {
          if (step > 1) o.log(`Play counter: the player jumped ${step} songs; ${step - 1} not credited`);
          settleAt(Math.max(lastSeen, c.open?.at ?? lastSeen));
        }
      }
      seen(T);
      const d = begin(song, qi, n, dur);
      if (playing) open(d, T - Math.max(0, p) * 1000, 0);
      else if (p > 0) { d.closedMs = p * 1000; d.playedAt = T - p * 1000; }
      d.lastPos = p;
      maybeCount(d, T);
    },
    /** A player state change (YouTube's codes: 1 playing, 2 paused, 3 buffering, 0 ended, -1 unstarted, 5 cued). */
    state(st, pos, dur, vid) {
      const now = o.now();
      seen(now);
      const c = cur;
      if (!c) return;
      if (dur > 0 && same(c, vid)) c.dur = dur;
      if (st === 1 && same(c, vid)) {
        if (c.ended && pos < SEEK_SLACK_S) { this.restart(now, pos); return; } // a one-song loop came round again
        c.ended = false;
        open(c, now, pos);
      } else if (st !== 1) {
        close(c, now);
        if (st === 0) c.ended = true;
      }
      if (same(c, vid)) c.lastPos = pos;
      maybeCount(c, now);
    },
    /** The page's tick (and its return to view): count at the threshold, notice seeks and a loop coming round. */
    check(pos, dur, playing, vid) {
      const now = o.now();
      seen(now);
      const c = cur;
      if (!c || !same(c, vid)) return;
      if (dur > 0) c.dur = dur;
      if (c.open && playing) {
        const expected = c.open.pos + (now - c.open.at) / 1000;
        if (Math.abs(pos - expected) > SEEK_SLACK_S) {
          if (pos < SEEK_SLACK_S && c.dur > 0 && c.lastPos >= c.dur - 5) { this.restart(now, pos); return; }
          close(c, now);
          open(c, now, pos);
        }
      }
      c.lastPos = pos;
      maybeCount(c, now);
    },
    /** The same song started again from the top (a loop): the pass that ended settles, a new play begins. */
    restart(now, pos) {
      const c = cur;
      if (!c) return;
      const at = now - Math.max(0, pos) * 1000;
      settleAt(Math.max(at, c.open?.at ?? at));
      const d = begin(c.song, c.qi, c.n, c.dur);
      open(d, at, 0);
      d.lastPos = pos;
    },
    /** The page is going away (it may come back from the back-forward cache): write what a counted play has so far. */
    snapshot() {
      const now = o.now();
      if (cur?.counted) emit(cur, now);
      else if (cur) maybeCount(cur, now);
    },
    /** For tests and the console. */
    current: () => (cur ? { playId: cur.playId, qi: cur.qi, heardS: heardS(cur, o.now()), counted: cur.counted, open: !!cur.open } : null),
  };
}
