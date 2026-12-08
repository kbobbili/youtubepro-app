import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The page's play counter (listener-data.md §6), run on its own: the block between the listen-core markers in
// dashboard.html, driven with a fake clock the way the page drives it from the YouTube player.

const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'music', 'dashboard.html');
type Song = { lang: string; tmdbId: number; songKey: string; videoId: string };
type Play = { playId: string; language: string; tmdbId: number; songKey: string; videoId: string; playedAt: string; heardS: number };
type Counter = {
  start(song: Song | undefined, qi: number, n: number): void;
  moved(song: Song, qi: number, n: number, T: number, p: number, dur: number, playing: boolean): void;
  state(st: number, pos: number, dur: number, vid?: string): void;
  check(pos: number, dur: number, playing: boolean, vid?: string): void;
  snapshot(): void;
  current(): { playId: string; qi: number; heardS: number; counted: boolean; open: boolean } | null;
};
const { makePlayCounter } = (() => {
  const html = fs.readFileSync(PAGE, 'utf8');
  const block = /\/\* listen-core:begin[^\n]*\n([\s\S]*?)\/\* listen-core:end \*\//.exec(html)?.[1];
  if (!block) throw new Error('listen-core block not found in dashboard.html');
  return new Function(`${block}\nreturn { makePlayCounter };`)() as { makePlayCounter: (o: unknown) => Counter };
})();

const T0 = Date.parse('2026-12-07T10:00:00Z');
const song = (i: number): Song => ({ lang: 'hindi', tmdbId: 100 + i, songKey: `${100 + i}|song ${i}`, videoId: `vid${String(i).padStart(8, '0')}` });
const SONGS = Array.from({ length: 10 }, (_, i) => song(i));

/** A fake player: a clock, a position that advances while playing, and the counter fed as the page feeds it. */
function rig() {
  let now = T0, ids = 0;
  const records: Play[] = [], logs: string[] = [];
  const c = makePlayCounter({ now: () => now, uuid: () => `id-${++ids}`, record: (p: Play) => records.push(p), log: (t: string) => logs.push(t) });
  const pl = { qi: -1, pos: 0, dur: 240, playing: false };
  const vid = () => SONGS[pl.qi]!.videoId;
  const r = {
    c, records, logs, pl,
    now: () => now,
    /** Let time pass in 500 ms ticks (the page's tick), the position moving while playing. `ticks: false`: a frozen page. */
    wait(s: number, ticks = true) {
      for (let t = 0; t < s * 2; t++) {
        now += 500;
        if (pl.playing) pl.pos = Math.min(pl.dur, pl.pos + 0.5);
        if (ticks) c.check(pl.pos, pl.dur, pl.playing, vid());
      }
    },
    /** The page starts song `qi` (playAt) and the player begins playing it. */
    play(qi: number, dur = 240) {
      c.start(SONGS[qi], qi, SONGS.length);
      Object.assign(pl, { qi, pos: 0, dur, playing: true });
      c.state(1, 0, dur, vid());
    },
    pause() { pl.playing = false; c.state(2, pl.pos, pl.dur, vid()); },
    resume() { pl.playing = true; c.state(1, pl.pos, pl.dur, vid()); },
    /** A seek the page did not report (YouTube's own controls, lock-screen ±10 s): only the position jumps. */
    jumpTo(pos: number) { pl.pos = pos; },
    /** The phone playlist moved on by itself to `qi`, now `p` seconds into it. */
    moved(qi: number, p = 0, dur = 240) {
      Object.assign(pl, { qi, pos: p, dur, playing: true });
      c.moved(SONGS[qi]!, qi, SONGS.length, now, p, dur, true);
      c.state(1, p, dur, vid());
    },
    last: (id?: string) => [...records].reverse().find((p) => !id || p.playId === id),
  };
  return r;
}

describe('play counter: what counts', () => {
  it('29 s then a skip leaves nothing; 30 s counts', () => {
    const r = rig();
    r.play(0);
    r.wait(29);
    r.play(1);
    expect(r.records).toEqual([]);
    r.wait(30);
    expect(r.records).toHaveLength(1);
    expect(r.records[0]).toMatchObject({ playId: 'id-2', language: 'hindi', tmdbId: 101, songKey: '101|song 1', videoId: 'vid00000001', heardS: 30, playedAt: new Date(T0 + 29_000).toISOString() });
  });

  it('30 s of playing with no state change counts at the first check after 30 s', () => {
    const r = rig();
    r.play(0);
    r.wait(29.5);
    expect(r.records).toEqual([]);
    r.wait(0.5);
    expect(r.records.map((p) => p.heardS)).toEqual([30]);
  });

  it('pause and resume add up; paused time adds nothing', () => {
    const r = rig();
    r.play(0);
    r.wait(20);
    r.pause();
    r.wait(120);
    expect(r.records).toEqual([]);
    r.resume();
    r.wait(10);
    expect(r.records.map((p) => p.heardS)).toEqual([30]);
  });

  it('buffering adds nothing (the Android stall in the phone run)', () => {
    const r = rig();
    r.play(0);
    r.wait(10);
    r.pl.playing = false;
    r.c.state(3, r.pl.pos, r.pl.dur, SONGS[0]!.videoId);
    r.wait(110);
    r.resume();
    r.wait(19);
    expect(r.records).toEqual([]);
    r.wait(1);
    expect(r.records.map((p) => p.heardS)).toEqual([30]);
  });

  it('a 50-second song counts at 25 s', () => {
    const r = rig();
    r.play(0, 50);
    r.wait(24.5);
    expect(r.records).toEqual([]);
    r.wait(0.5);
    expect(r.records.map((p) => p.heardS)).toEqual([25]);
  });

  it('seeking to the end adds nothing', () => {
    const r = rig();
    r.play(0, 240);
    r.wait(10);
    r.jumpTo(235);
    r.wait(5); // plays to the end
    r.pl.playing = false;
    r.c.state(0, 240, 240, SONGS[0]!.videoId);
    r.play(1);
    expect(r.records).toEqual([]);
  });

  it('settles with the final seconds when the song is left, after counting at 30', () => {
    const r = rig();
    r.play(0);
    r.wait(100);
    r.play(1);
    expect(r.records.map((p) => [p.playId, p.heardS])).toEqual([['id-1', 30], ['id-1', 100]]);
  });

  it('heardS never exceeds 3600', () => {
    const r = rig();
    r.play(0, 0); // a duration the player never reported
    r.pl.dur = 99_999;
    r.wait(3700);
    r.c.start(undefined, -1, 0);
    expect(Math.max(...r.records.map((p) => p.heardS))).toBe(3600);
  });

  it('a restored, paused queue has not played: playedAt is when it first plays', () => {
    const r = rig();
    r.c.start(SONGS[3], 3, SONGS.length); // restored paused
    r.pl.qi = 3;
    r.wait(600);
    Object.assign(r.pl, { pos: 0, playing: true });
    r.c.state(1, 0, 240, SONGS[3]!.videoId);
    r.wait(31);
    expect(r.records[0]).toMatchObject({ playedAt: new Date(T0 + 600_000).toISOString(), heardS: 30 });
  });

  it('events from the previous video do not open a span for the new song', () => {
    const r = rig();
    r.c.start(SONGS[1], 1, SONGS.length);
    r.c.state(1, 200, 240, SONGS[0]!.videoId); // the old video's last event
    r.wait(40, false);
    expect(r.c.current()).toMatchObject({ heardS: 0, open: false });
  });

  it('snapshot writes a counted play so far without ending it', () => {
    const r = rig();
    r.play(0);
    r.wait(45);
    r.c.snapshot();
    expect(r.records.map((p) => p.heardS)).toEqual([30, 45]);
    r.wait(10);
    r.play(1);
    expect(r.last('id-1')?.heardS).toBe(55);
  });
});

describe('play counter: the phone playlist moving on by itself', () => {
  it('an index change with no ended event settles the old play and starts a new one', () => {
    const r = rig();
    r.play(0, 200);
    r.wait(200, false); // locked: a frozen page sees nothing until the move
    r.moved(1);
    expect(r.records.map((p) => [p.playId, p.heardS])).toEqual([['id-1', 200]]);
    expect(r.c.current()).toMatchObject({ qi: 1, playId: 'id-2', open: true });
  });

  it('a jump of one closes the old span at T − p (the new song started p seconds ago)', () => {
    const r = rig();
    r.play(0, 300);
    r.wait(120, false);
    r.moved(1, 20); // noticed 20 s into the next song: the old one ended 20 s ago
    expect(r.last('id-1')?.heardS).toBe(100);
    r.wait(10, false);
    r.c.start(undefined, -1, 0);
    expect(r.last('id-2')).toMatchObject({ heardS: 30, playedAt: new Date(T0 + 100_000).toISOString() });
  });

  it('a lock-screen Next at 1:00 credits 1:00', () => {
    const r = rig();
    r.play(0, 240);
    r.wait(60);
    r.moved(1, 0);
    expect(r.last('id-1')?.heardS).toBe(60);
  });

  it('a seek to 3:50 of a 4:00 song credits only the seconds played', () => {
    const r = rig();
    r.play(0, 240);
    r.wait(20);
    r.jumpTo(230);
    r.wait(1); // the check notices the seek
    r.wait(9, false); // locked: the song ends, the page sees nothing
    r.wait(30, false); // the next song plays for a while unnoticed
    r.moved(1, 30);
    expect(r.last('id-1')?.heardS).toBe(30); // 20 s + 10 s to the end
  });

  it('a jump past a blocked video credits nothing for it', () => {
    const r = rig();
    r.play(0, 240);
    r.wait(40);
    r.moved(1, 0); // the player moved to 1, which is blocked
    r.moved(2, 0); // and straight on to 2
    expect(r.records.filter((p) => p.tmdbId === 101)).toEqual([]);
    expect(r.last('id-1')?.heardS).toBe(40);
  });

  it('3 → 6 with no events in between settles 3 at the last seen moment, records nothing for 4 and 5, logs 2 skipped, and starts 6 at T − p', () => {
    const r = rig();
    r.play(3, 240);
    r.wait(50); // last seen at 50 s
    r.wait(700, false); // frozen while 3, 4, 5 play
    r.moved(6, 15);
    expect(r.records.filter((p) => p.tmdbId === 104 || p.tmdbId === 105)).toEqual([]);
    expect(r.last('id-1')?.heardS).toBe(50);
    expect(r.logs).toEqual([expect.stringContaining('jumped 3 songs; 2 not credited')]);
    r.wait(15, false);
    r.c.start(undefined, -1, 0);
    expect(r.last('id-2')).toMatchObject({ tmdbId: 106, heardS: 30, playedAt: new Date(T0 + 750_000 - 15_000).toISOString() });
  });

  it('a wrap round a looping queue counts as a jump of more than one', () => {
    const r = rig();
    r.play(8, 240);
    r.wait(40);
    r.moved(1, 0); // 8 → 9 → 0 → 1 in a queue of 10
    expect(r.logs).toEqual([expect.stringContaining('jumped 3 songs')]);
    expect(r.last('id-1')?.heardS).toBe(40);
  });

  it('the last song of the queue wrapping to the first is a jump of one', () => {
    const r = rig();
    r.play(9, 240);
    r.wait(40);
    r.moved(0, 0);
    expect(r.logs).toEqual([]);
  });

  it('a one-song loop counts each pass (with or without an ended event)', () => {
    const r = rig();
    r.play(0, 60);
    r.wait(60);
    r.c.state(0, 60, 60, SONGS[0]!.videoId); // ended, then playing from the top
    r.pl.pos = 0;
    r.c.state(1, 0, 60, SONGS[0]!.videoId);
    r.wait(60); // the second pass ends; the loop restarts with no event
    r.pl.pos = 0;
    r.wait(31);
    r.c.start(undefined, -1, 0);
    const ids = [...new Set(r.records.map((p) => p.playId))];
    expect(ids).toHaveLength(3);
    expect(ids.map((id) => r.last(id)?.heardS)).toEqual([60, 60, 31]);
  });
});
