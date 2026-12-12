# P5 — Lighter drawing where measured: the work

**Status:** approved and built 2026-12-12 (owner asked for it to be implemented in full); every slice 4 check passed on
branch `muzic-perf-p5`; production restart waits for the owner. Results: the Built section at the end. Proposed the
same day and revised after two reviews (Claude, Codex) checked it against the page code. Phase P5 of `performance-optimizations.md` ("only what P0 or P6 points at").
Follows P4c (in production 2026-12-12); P6 (the TV) comes after it. Framework-free per ADR-035.

**Goal:** the three slow paths the measurements found (§2) stop freezing the page, on the phone today and on the TV
next. **Nothing changes on screen**, apart from a long queue filling in as it scrolls (§4.2).

## 0. Starting in a new session

- **Read:** this file, `performance-optimizations.md` (P5, §3), `dashboard-remote.md` §4.3 (focus after a redraw),
  `dashboard-scroll-return.md`, and CLAUDE.md's "Keep it simple".
- **Work on the dev server only:** `pnpm music dev` (4174). Never restart production (4173) without asking.
- **Branch:** a new one from `muzic-perf-p4c`. A commit per slice is fine.
- **Pace (owner, 2026-12-12):** build slices 1–3 one after another, **with no tests, captures or measurements between
  them**. Every check (tests, browser journeys, the visual comparison, timings) runs together in slice 4. Fix what
  fails there and rerun the affected checks before asking to release.

## 1. Which devices count, and the stand-ins

| Device | What we know | Used here as |
|---|---|---|
| Laptop | Fast | the 1× numbers: if a path is slow here, it is slow everywhere |
| Owner's phone | Opens in 0.7 s; its own work measured small (P0: derive 0.1 s, render ≤ 0.1 s) | Edge with the CPU slowed 4× (P0's stand-in). **Harsher than the real phone**, so 4× numbers say where the time goes, not how it feels |
| Google TV | Not measured yet (P6). TV sticks have much weaker CPUs than phones | Edge slowed 6×, a guess until P6 |

The fixes below are chosen because they cost too much **at 1×**: they help every device, whatever the TV turns out
to be. What only a real TV can decide waits for P6 (§5).

## 2. What the measurements show (2026-12-12, dev server, production's catalog)

Measured with throwaway Playwright scripts: long animation frames (over 50 ms), a CPU profile of the two worst
paths, and the cost of a refresh redraw. Phone size (390 × 844) unless marked TV (1920 × 1080). **This table is P5's
baseline**; slice 4 compares against it.

| Path | 1× (laptop) | 4× (phone stand-in) | 6× (TV stand-in) | Cause |
|---|---|---|---|---|
| **Start a song from the longest list** (Mixer, any mood, any year) | **1,047 ms** | **5,081 ms**, one frame of 11 s in the first probe | one frame of 7.6 s | The whole queue is drawn at once: **2,223 rows**, page elements 4.7k → 40k. Then the list is scrolled to the playing song, which measures layout over all of it |
| **The 60 s refresh, long list scrolled deep** (990 rows) | 248 ms | **1,791 ms** | — | Every poll redraws the page (`renderBrowse(true)`) with every row shown so far, **even when nothing changed** |
| The 60 s refresh, long list at its first 200 rows | 115 ms | 692 ms | — | Same redraw; `compact()` is 1/3 of it |
| Open the longest list | 215 ms | 1,200 ms | 1,920 ms | 198 rows; **`compact()` is 45 ms of the 215** (398 of 1,200 at 4×) |
| Scroll the longest list (200 more rows per chunk) | — | ~311 ms per chunk, 27 long frames | none | Same row drawing and `compact()`; the page grows to 17k elements and never shrinks |
| Open Artists (bubble layout) | — | 1,872 ms | 1,270 ms | Not profiled; the stand-ins disagree (6× faster than 4×). Left for P6 (§5) |
| Open Home | 51 ms redraw | worst frame 1,353 ms, on a first open with no stored copy | 2,800 ms | Parsing and deriving the 7.3 MB catalog: P3's territory, and small on the real phone (P0). Not P5 |
| Scroll Home, D-pad along a row, D-pad down a list | — | **no long frames** | **no long frames** | Fine |

**The three code causes behind most of it:**
- **`compact()` (`util.js`) builds a new number formatter for every view count it writes.** Every row pays for one;
  so does every queue row. It is the single largest function in both profiles.
- **The queue list (`renderQueueList`, `player.js`) builds and draws every song in the queue at once**, while the
  page's own lists already load in chunks of 200. A queue of 2,223 songs makes the page 8× bigger in one step, and
  every later layout (the scroll to the playing song, the poll redraw, opening a menu) pays for it.
- **Every successful 60 s poll redraws the page**, even when its answer changes nothing.

**Already fine, no work:** Home's rows and D-pad movement; animations (the bubbles' drift and the equaliser move with
`translate`/`scale`, which the GPU handles; reduced motion already stops bubbles, hearts and the equaliser);
thumbnails are already `loading="lazy"`.

## 3. What P5 does and doesn't do

**Does:** the three slices in §4, each fixing a cost measured at 1×, then one check at the end.

**Doesn't, and why:**
- **Draw only the visible rows (true windowing).** The measurements don't need it: D-pad moves stay smooth even with
  17k elements; the cost is in building many rows at once, which slices 1–3 remove. Windowing would fight scroll
  return, focus after a redraw and find-in-page. Revisit only if P6 shows long lists stuttering on the TV.
- **Make opening or scrolling a long list cheaper beyond slice 1.** Drawing 200 rows still costs ~170 ms at 1× after
  slice 1. That's acceptable for now and not a P5 target.
- **Smaller thumbnails.** `mqdefault` (320 × 180) fits the phone's rows at 3× pixel density; YouTube's smaller one
  (`default`, 120 × 90) is 4:3 with black bars. No measurement points at images. P6 decides for the TV.
- **Turning off bubbles, glow and contours on weak devices.** No long frames come from them at 4× or 6×. P6 decides
  with a real TV, which also shows whether the Now playing column's 70 px blur costs anything there.
- **Artists' open.** No 1× number, no profile, and its layout already keeps its result (`bubPack`). P6.
- **A kept measurement tool.** The timings in §2 and slice 4 come from a throwaway script, not a new `engine/scripts`
  tool.
- **The first open's catalog parse.** P3, if ever (the real phone does it in 0.1 s).

## 4. The work, in slices

### Slice 1 — `compact()` keeps one formatter

- `const VIEWS = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }); compact = (n) =>
  VIEWS.format(n)`. Same output.
- **Expected:** the longest list opens in about 170 ms instead of 215 at 1×; the 4× poll redraw is a third lighter.

### Slice 2 — The queue list builds and draws in chunks

The page's chunked loader (`mountRows`, `lists.js`) can't be reused as is: it belongs to the browse page, and every
page draw, refreshes included, drops its loaders (`resetMounts`, `router.js`), so a queue loader would stop after the
first poll. It also takes rows already built as HTML, so the whole queue would still be formatted up front. The queue
gets its own small loader in `player.js`, about a dozen lines, on the same pattern:

- **Built lazily:** rows are built from `Q.items` one chunk at a time, when drawn, never all at once. The year
  heading is decided from the song before it, so chunks join seamlessly.
- **First draw:** from the top **up to the playing song plus 100 (at least 200 rows)**, so the scroll to the current
  song lands on a drawn row. Then 200 more at a time as the list scrolls near its end (a sentinel and an
  `IntersectionObserver`, as the page's lists do).
- **Its own lifetime:** it lives with `#lRows` and is replaced only when `renderQueueList()` runs again (a new queue,
  a restore, a layout switch). Page draws and polls don't touch it.
- **Moving past the drawn part:**
  - *Next / auto-advance* (`player.js`, before `scrollListToCurrent`): draw up to the new song plus 100 first.
  - *D-pad down at the last drawn row* (`remote.js`, where the page already calls `mountMore`): ask the queue loader
    for its next chunk too.
- Rows keep their `data-qi` key, so focus after a redraw (`fkey`), the ⋯ menu and mood changes work as now. A row not
  drawn yet is built with the current state (playing, past, favorite) when it is drawn, so the existing class updates
  can skip it.
- **Known limit, accepted:** a song started deep in the queue (song 2,000 of 2,223) still draws everything above it.
  That's rare (you'd have scrolled the page's own list that far first) and costs what today's start costs. A window
  around the playing song would mean adding rows above as you scroll up, which is the windowing §3 turns down.
- **The one visible difference in P5:** a long queue's rows past the drawn part appear as you scroll, as the page's
  own lists already do.
- **Expected:** starting a song near the top of the longest list drops from ~1 s to about the cost of 200 rows
  (~100 ms) at 1×.

### Slice 3 — The 60 s refresh skips the redraw when nothing on screen changed

- **Only the redraw is skipped.** Every successful refresh still does what it does today: the person check, the page
  version check, applying the personal data and the listener outbox (`LISTEN.applyLoad`, `syncFavs`), clearing the
  error state and the retry clock. Only the final `renderBrowse(true)` is conditional.
- **Skip it when all three hold:** the catalog `etag` is unchanged, the personal data (`/api/state`'s person and
  user block) is the same text as last time, and the date (`generatedAt`'s day) is the same. The answer's clock and
  the owner's live server line are left out of the compare: they change every minute.
- **Health always redraws,** as today: its server card shows that live line. Charts reads the date, which the day
  compare covers.
- One string kept from the last answer; no other new state.
- **Expected:** a quiet minute costs nothing, instead of up to 248 ms at 1× and 1.8 s at 4× while music plays.

### Slice 4 — Check everything once, then close

All checks run here, together, on the finished branch:

- **Engine tests:** the full suite, plus one new unit test pinning `compact()`'s output (999, 1,234, 1.5M, 2.1B).
- **Browser acceptance check** (`page-check.mjs`).
- **Visual comparison:** `page-check.mjs --capture` at its 7 viewports, against a capture of the base commit
  (`muzic-perf-p4c`'s tip) taken now, not before slice 1. Expected difference: only the queue state (`player-queue`),
  which shows its drawn part.
- **Scripted journeys:**
  - start a song near the top **and** near the end of the longest list; open the queue each time;
  - Next and auto-advance across a chunk boundary; the D-pad down the queue past the drawn part;
  - change page while a queue is playing, then a refresh: the queue still loads more as it scrolls;
  - a poll with nothing changed: no redraw, focus and scroll kept, playback uninterrupted;
  - a favorite added on another device shows after the next poll; Health's server card still updates each minute;
  - a day change (clock moved past midnight) redraws.
- **Timings** with a throwaway script, at 1× and 4×, compared with §2's table (exit, §7).
- **Docs:** `performance-optimizations.md` (P5 row, a built note, §3 measurements), this file's Built section,
  `dashboard-remote.md` if focus notes change. Then ask the owner before restarting production.

## 5. Left for P6 (the real TV)

On the TV, with the WebView shell, repeat §2's paths by remote and decide from what shows there: Artists' open, the
Now playing column's blur, the bubbles' drift, the Home glow and contour lines, smaller thumbnails, and windowing of
long lists. Each becomes a P5 follow-up only if the TV shows it.

## 6. Decisions (recommended; they stand when the owner approves this plan)

1. **P5 comes now, before P6.**
   - *Why:* the costs are large even at full laptop speed (a 1 s freeze to start a song from a long list), so they hurt
     every device, and a TV can only be slower. The TV-only questions stay for P6 (§5).
   - *Tradeoff:* P6 starts a little later, and P5 may need a small follow-up once the TV is measured.
2. **The queue gets its own small chunked loader (slice 2),** built lazily and living with the queue, not the page.
   - *Why:* the page's loader is dropped on every page draw and takes pre-built rows, so reusing it would either break
     after the first poll or keep the up-front cost.
   - *Rejected:* drawing every row and letting the browser skip off-screen ones (`content-visibility: auto`): it still
     builds all 2,223 rows, and estimated heights can make the jump to the playing song land wrong. A window around
     the playing song: windowing, turned down in §3.
   - *Tradeoff:* a long queue fills in as you scroll; a start deep in the queue stays as costly as today.
3. **The minute refresh skips only its redraw when nothing on screen changed (slice 3);** Health always redraws.
   - *Why:* this is most of the per-minute cost during playback on a long list, and it needs one comparison with the
     last answer.
   - *Rejected:* redrawing only the parts that changed: more code in every page for the same result.
   - *Tradeoff:* anything on screen that changes with the clock alone needs the day compare; Health is the one page
     with live per-minute data, so it's the exception.
4. **Testing only at the end (slice 4),** against §2's numbers and a capture of the base commit.
   - *Why:* the owner's pace; the three changes are small and independent, and one pass catches what per-slice checks
     would.
   - *Tradeoff:* a failure found at the end may need a look across all three slices.

## 7. Exit

- **Starting a song** near the top of the longest list and **a quiet refresh** each have no frame over 200 ms at 4×,
  and are clearly faster than §2 at 1×.
- A poll with nothing changed causes no page redraw (and Health still updates).
- Every other path in §2 is no slower than its baseline. Opening and scrolling a long list are not P5 targets (§3).
- Playback, focus and scroll position are kept through every journey in slice 4; the capture is clean apart from the
  queue's drawn part; tests and the acceptance check pass.
- On the owner's phone after the release: opening is still about 0.7 s (a comparison, not a pass/fail value), and
  starting a song from a long list feels immediate.

## 8. Risks

- ⚠ **Queue rows not drawn yet:** something that looks up a queue row by index finds nothing. Covered by drawing
  ahead on Next and on the D-pad (slice 2), and by the end-of-plan journeys that cross chunk boundaries.
- ⚠ **Skipping a redraw that mattered:** something on screen that changes with time but not with data. The day
  compare and Health's exception cover what's known; the next real change redraws anyway.
- • **Stand-in numbers aren't devices:** 4× is harsher than the owner's phone and 6× is a guess for the TV. The fixes
  are chosen from 1× costs, so they don't depend on either.

## Built (2026-12-12)

**Result:** starting a song from the longest list and a quiet refresh no longer freeze the page. On screen nothing
changed apart from the queue filling in as it scrolls.

**What was built:** slices 1–3 as planned, plus two removals that slice 4's timings called for (the plan says "fix
what fails there"):
- **Starting a queue no longer redraws the page.** `startQueue` redrew the whole page so Recent could gain the queue,
  but `LISTEN.startRecent` already asks for that redraw, and only Home's root (where Recent shows) answers it. No other
  page draws anything from the queue except the playing-row mark, which `markPlaying` updates on its own. This was
  ~650 ms of the 4× start after slice 2.
- **A closed player's queue isn't scrolled to the playing song.** On the phone a song starts minimised (audio first),
  and the scroll forced a layout of the hidden queue (~230 ms at 4×). `openPlayer` (phones) and `openList` (wide
  screens) already scroll it when it is shown.

**Not built, and why:** the D-pad hook in `remote.js` (slice 2). The D-pad never moves row by row in the queue: with the
player open, the player's own keys take every arrow (Up opens the queue, Down closes it). Rows past the drawn part
appear by scrolling (the queue's sentinel), and Next or auto-advance draw ahead (`renderNow`).

**Checks (slice 4, all on the finished branch, dev server):**
- ✓ Engine tests: all pass, including the new `compact()` test. The admin server's tests time out at 5 s under load,
  on the base commit too (they pass alone).
- ✓ Browser acceptance check (`page-check.mjs`): PASS. One run failed its timing comparison "stuck storage" by
  13 ms over its 100 ms allowance; the next run passed (an open path P5 doesn't touch).
- ✓ Visual comparison at 7 viewports against `muzic-perf-p4c`'s tip: only queue rows past the drawn part (child 202 on:
  200 rows and 2 year headings) and the queue's sentinel. Health's live status colour and History and People's content
  differ because the journeys played songs on the dev server.
- ✓ 12 scripted journeys: start near the top (200 of 2,223 drawn) and near the end (all drawn, playing row marked);
  the open queue shows the playing song; scrolling it draws more; Next and an advance past the drawn part; a page
  change plus a refresh, then the queue still draws more; a quiet poll keeps the page, scroll and focus; a favorite
  added through the API (another device) redraws after the poll; a day change redraws; Health redraws every poll;
  no page errors.

**Timings** (Edge at phone size, the same throwaway script on base and P5, 2 runs each, long frames over 50 ms):

| Path | Base 1× | P5 1× | Base 4× | P5 4× |
|---|---|---|---|---|
| Start a song near the top (player already created) | 355–379 ms | none | worst 1.7–2.1 s | worst 0.16–0.20 s |
| Quiet refresh, first 200 rows | 79–145 ms | none | worst ~450 ms per poll | worst 0–90 ms per poll |
| Quiet refresh, 990 rows shown | 174–185 ms | none | worst 0.9–1.2 s | worst 61–70 ms |
| Open the longest list | 95–98 ms (total 95–329) | 0–52 ms | total 1.2–1.5 s | total 0.2–0.6 s |
| Scroll one chunk | 0–74 ms | none | total 1.1–1.5 s | total 0.18–0.24 s |

**Exit (§7):** met. Both paths stay at or under 200 ms at 4×, and at 1× they no longer have long frames. A poll with
nothing changed doesn't redraw, and Health still does. Every other path is faster. Still to do, after the release:
the owner's phone (opening still ~0.7 s, starting a song feels immediate).

**A rule for later pages** (ADR-036): something on screen that changes with the clock alone must be covered by the day
compare or join Health and People in the always-redraw exception. People was added to it here: it re-fetches its
activity when drawn, and it needs the minute redraw to stay live.
