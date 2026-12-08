# Music dashboard: player controls (one control deck)

Status: **design approved 2026-12-06 (user); built 2026-12-06** (build notes: §7). Dashboard only (`engine/src/music/dashboard.html`): no engine,
playlist, weekly-run or YouTube quota change.

**Design canvas:** "Music catalog dashboard redesign", https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud, row
"Player controls":

| Artboard | Shows |
| --- | --- |
| [`PlayerDeck`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-PlayerDeck) | Laptop/monitor player: the video fills the window, one control deck at the bottom, Up next strip |
| [`PlayerDeckStates`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-PlayerDeckStates) | Scrubber at rest, on hover and with remote focus; idle; narrow window; remote focus order |
| [`PlayerDeckMobile`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-PlayerDeckMobile) | Phone portrait, playing: clean video with a 3 px progress line, details and queue below |
| [`PlayerDeckMobileTap`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-PlayerDeckMobileTap) | Phone portrait after a tap on the video: controls on the video |
| [`PlayerDeckMobileLand`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-PlayerDeckMobileLand) | Phone landscape after a tap: controls in the middle of the video |

The canvas uses sample songs and colour blocks; the build uses live data. Where the canvas and this plan differ, this
plan wins. This plan replaces the layout parts of `dashboard-redesign.md` §4 "Player (Play row)" (boards
`PlayerStrip`) and `dashboard-mobile.md` §3.6 (boards `MobilePlayer`, `MobilePlayerLand`); their behaviour rules (keys,
queue snapshot, embedding refused, touch, rotation) stay as written there.

## 1. Problem (the built player, 2026-12-06)

- A 75 % black fade behind the title reads as a black band across the top of the video.
- Previous / pause / next sit at the far left, the progress bar is a 4 px line that runs between the two times, and the
  times are pinned to its ends.
- The queue label ("Romantic · 2020s · 7 of 264") floats on its own line; **List ↑** is at the other edge of the
  window.
- In the strip the playing tile is larger than its neighbours and, late in a run, sits at the right edge where it is cut
  and covered by the → arrow.

## 2. Decisions (user, 2026-12-06)

| Decision | Why |
| --- | --- |
| **One control deck** at the bottom on laptops and monitors, read top to bottom: what's playing → where you are → controls → what's next | One place to look; mirrors the mini bar's three zones |
| **The video fills the window**; on top only ⌄ (back to Browse) with a light fade | The picture is the point; no band |
| **Full-width scrubber on its own line** | A long, easy target; times no longer squeeze it |
| **The queue label becomes a chip** that opens the list, replacing **List ↑** | Label and action were the same thing in two places |
| **Volume and mute on laptops and monitors** (new) | The player had none; the page is often in the background of a laptop |
| **Strip of equal tiles** starting one song back, a Playing badge instead of a larger tile | The playing song never sits cut at the edge |
| **Idle leaves a 3 px progress line** on the bottom edge (all sizes) | Position stays visible with the controls hidden |
| **Phones: controls appear on the video only when it is tapped**, with Previous / Pause / Next **in the middle of the video**, in portrait and landscape | Touch: thumbs reach the middle, a big centred Pause is the norm; the picture stays clean. With a mouse the deck at the bottom keeps the picture clear. |
| **No volume on phones** | The side buttons do it |
| **The player takes the playing song's mood colour, never the list's** (user, 2026-12-07): scrubber, idle line, list chip dot, Up next ring and badge, the side column's edges, the mini bar and the menu's Now playing equaliser, on every device | One rule everywhere; Albums, Artists and Years lists have a neutral colour, so the list's colour never changed from song to song |

## 3. Design

### 3.1 Laptop and monitor (≥ 1000 px)
- **Top:** ⌄ Back only (44 px, top-left) over a light fade (about 55 % → 0). Full screen moves into the deck; the top-bar
  Queue button goes (the chip replaces it).
- **Deck** (bottom, fade from clear to about 92 % black), rows in order:
  1. Title (Space Grotesk 700, about 34 px) and "film · year · singers · Music <director>" (16 px) on the left; the
     **queue chip** on the right: mood dot, "Romantic · 2020s", "7 of 264" (secondary), ⌃. Chip border in the queue's
     colour at about 45 %. Click or OK opens the list (`openList()`), as **List ↑** did.
  2. **Scrubber:** full width, 6 px track, buffered part lighter, filled part in the playing song's mood colour, 16 px white knob
     at the play head. Hover grows the track to 10 px and floats the time under the pointer above it. Click or drag
     seeks; dragging previews and seeks on release. 44 px tall hit area.
  3. **Three zones** (grid `1fr auto 1fr`, transport truly centred): left "2:16 / 3:52" (current bold, total
     secondary, tabular figures); centre Previous · Play/Pause (60 px, solid) · Next; right Mute, a volume slider
     (about 88 px) and Full screen.
  4. A hairline, then the **Up next strip**: six equal 16:9 tiles with "number  song" under each, arrows outside the
     tiles. The strip starts one song back, so the playing song is second (first at the start of the queue; the last
     six at its end). The playing tile has a ring in the song's mood colour and a "Playing" badge; played songs are faded.
     Clicking a tile plays it (it does not open the list).
- **Idle (~3 s, unchanged rules):** the top, the deck and the strip hide; a 3 px progress line in the song's mood colour
  stays on the bottom edge. Any mouse move or key brings the deck back.
- **Volume:** `player.setVolume()` / `mute()` / `unMute()` from the IFrame API; level and mute are remembered in
  `localStorage` (`mc.vol`) and applied when the player is created. Keys: M mute, Shift+↑ / Shift+↓ volume (↑ / ↓ stay
  open and close list).
- **Unchanged:** the YouTube player box and its overscan, the transparent click layer (a click on the video plays or
  pauses), the list-pulled-up state (`PlayerList`: video at the top, list below; its header keeps its own transport),
  the mini bar, the video preview and the Now playing column.

### 3.2 Narrow window (600 – 999 px)
The chip shrinks to "● 7/264" and moves into the right zone beside Full screen; the volume slider and Mute are hidden
(the keys still work); the strip shows four tiles.

### 3.3 Remote / keyboard focus order
⌄ Back → queue chip → scrubber (← / → seek 10 s, OK play/pause) → Previous · Play/Pause · Next → Mute · Full screen →
Up next strip (← / → move, OK plays). The deck opens with focus on Play/Pause. Back from the deck closes the player, as
Esc does today. The scrubber stop is new: it replaces ← / → seeking from anywhere only while it has focus; elsewhere
the existing keys (`dashboard-redesign.md` §4) stay.

### 3.4 Phone portrait (below 600 px)
> **2026-12-08 (built):** compact sizes, the list chip under the title (Go to list, in the queue's colour) and the
> "Up next" heading: `dashboard-phone-compact.md` §3–4. The landscape chip (§3.5) takes the queue's colour and is 44 px.
- **Playing (controls hidden):** the 16:9 video under the top safe area with nothing on it but a 3 px progress line on
  its bottom edge. Below: title (22 px) and credits with ⋯, then the queue header (mood dot, name, "3 of 219") and the
  queue rows (96 × 54, three lines). The queue gains the height the old details-plus-controls block used.
- **After a tap on the video:** the video dims (about 50 % black) and shows ⌄ (top-left) and Full screen (top-right),
  Previous · Pause (64 px, solid white) · Next in the middle, and the times above a 6 px scrubber with knob along the
  bottom. A second tap or ~3 s hides them. Touch rules (tap vs swipe, swipe down to the mini bar, no pause on tap)
  stay as in `dashboard-mobile.md` §3.6; minimising in portrait follows the finger (`dashboard-phone-drag.md`).
- The visible scrubber grows from 3 px to 6 px while the controls show; the 44 px hit area stays.

### 3.5 Phone landscape
The video fills the height (16:9 box, centred). A tap dims it and shows, across the top, ⌄, the title and credits, and
the queue chip ("● Romantic · 2010–14 · 3 of 219"), which opens the vertical queue strip (unchanged,
`MobilePlayerLandList`); Previous · Pause · Next in the middle of the video; the times and scrubber along the bottom.
Hides after ~3 s, leaving the 3 px line. The chip replaces the **List** button.

## 4. Build

1. Restructure `#pTop` / `#pBottom` into the deck (title block and chip, scrubber row, three-zone row, strip); move
   `#pFs` into the right zone; drop `#pListTop` and `#pListBtn` in favour of the chip.
2. Scrubber: track, buffered part (`getVideoLoadedFraction()`), knob, hover time, drag; shared by the deck and the phone
   overlay.
3. Strip: equal tiles, window starting one song back, Playing badge, arrows outside.
4. Volume: controls, keys, `mc.vol`.
5. Idle line: a 3 px bar on the video's bottom edge shown only while `#player.idle` (laptop) or while the phone controls
   are hidden.
6. Phones: centre transport on the video in both orientations, title below the video in portrait, the chip in
   landscape; the details block in portrait loses its transport.
7. Remote focus order (§3.3).
8. Docs: point `dashboard-redesign.md` §4 and `dashboard-mobile.md` §3.6 here (done with this plan), build notes in §6
   here, move the `07-decisions.md` line to built. (Build notes ended up in §7.)

## 5. Verification

- Chrome at 1440 × 900, 1920 × 1080, 900 px wide, and phone emulation 393 × 852 in both orientations: every board's
  state reachable with live data, Hindi and Telugu.
- The strip at the start, middle and end of a queue: the playing tile is never cut.
- Scrubber: click, drag, hover time, keyboard seek; the idle line moves while hidden.
- Volume and mute survive a reload; M and Shift+↑/↓ do not fire in text fields.
- Phones: a tap shows and hides the controls without pausing; a swipe never also taps; the queue never resets the
  timer (`dashboard-mobile.md` §3.6).
- Regression: mini bar, video preview, Now playing column, list pulled up, embedding refused, resume after reload,
  background playback on phones (§3.8 there).

## 6. Risks and open points

- **Phone background playback** loads the queue into YouTube's player as a playlist; YouTube may draw its own controls
  over the video in that mode. Check the tap overlay still sits above them on a device.
- **Volume on iPhone:** Safari ignores programmatic volume on media; phones hide volume anyway, so no effect expected.
- Hover time over the scrubber shows the time only; YouTube gives the embed no preview thumbnails.

## 7. Build notes (2026-12-06)

Built in `engine/src/music/dashboard.html` only. Verified in Chrome (Playwright, headless, live data) at 1440 × 900,
1920 × 1080, 900 × 800, and phone emulation 393 × 852 / 852 × 393 (touch, Android user agent, so the queue runs in
YouTube's playlist mode), with Hindi and Telugu queues.

**What was built**
- Laptop/monitor deck as §3.1: ⌄ Back alone on top; title, credits and the queue chip; the scrubber (buffered part from
  `getVideoLoadedFraction()`, knob, hover time with a marker line, drag that previews and seeks on release); three
  zones with the transport centred on the window's centre line; Mute, a volume slider and Full screen; the Up next
  strip of six equal tiles with a Playing badge. The top-bar Queue button, **List ↑** and the top Full screen button
  are gone on laptops.
- The strip draws only its window of tiles (the old strip drew the whole queue, up to ~900 tiles). ◀ ▶ page it by a
  full window and are hidden at the queue's ends; the window goes back to "one song back" on every song change.
- Idle line: `#pLine`, a 3 px bar inside the video box, shown whenever the controls are hidden (not in the preview,
  the column or with the list pulled up).
- Volume: `mc.vol` holds `{ v, m }`; applied when the player is ready and re-checked when each video starts (YouTube
  can reset it). M and Shift+↑ / ↓ (±10) work in the player on laptops; they never fire in text fields. Unmuting at 0
  restores 50. Phones never call the volume API.
- Narrow window (600–999 px): the compact chip ("● 7/264") sits before Full screen, Mute and the slider are hidden,
  the strip shows four tiles.
- Phones: Previous / Pause (solid white) / Next in the middle of the video and the times above a 6 px scrubber with knob
  in both orientations; the video dims 50 % (portrait) / 45 % (landscape) behind them. Portrait title 22 px below the
  video. Landscape top bar: ⌄, title and credits, the queue chip (opens the vertical queue strip), Full screen; the top
  bar, transport and scrubber sit over the 16:9 video box, not the black side bars.

**Remote / keyboard (§3.3), as built.** With focus on a deck control, ↑ / ↓ move between rows (⌄ Back → chip →
scrubber → Previous · Play/Pause · Next · Mute · Full screen → strip; down from the scrubber lands on Play/Pause),
← / → move along a row; on the scrubber ← / → seek 10 s and OK plays or pauses; in the strip ← / → move tile by tile and
page the window at its edge. While the deck is hidden, ← / → seek and ↑ / ↓ only bring it back. With nothing focused
(after mouse use) the old player keys stay (← / → seek, ↑ list, ↓ / Esc close). The deck opens with focus on
Play/Pause when it is opened from the keyboard or remote; with a mouse nothing is focused, as before. The volume slider
is mouse-only (the remote uses Shift+↑ / ↓).

**Deviations from the boards and the plan**
- Focus resting on Play/Pause does not hold the deck open (any other focused control still does, per
  `dashboard-redesign.md` §4); otherwise the remote's opening focus would keep the deck on screen forever.
- The plan's "← / → seek from anywhere" holds only with nothing focused or the deck hidden: with focus in the deck,
  ← / → move along the row, so Previous, Next, Mute and Full screen are reachable on a remote.
- Narrow window: the board's compact chip has no ⌃; kept as drawn. Phone landscape keeps the Full screen button the
  board leaves out (Android uses it to hide the browser bars).
- Fix found while verifying (also in the old build): a tap on the video right after a tap on a control (or the first tap
  after opening, when ⌄ had focus) did nothing, because the blur woke the controls just before the tap hid them again.
  On phones only keyboard focus leaving the controls now restarts the timer.

**List header (2026-12-06, user, after the build):** the pulled-up list's header uses the deck's three zones: queue
name and count on the left, Previous / Play / Next centred on the window, ⌄ (hide the list) on the right, where the
queue chip that opened it sits. Laptop and narrow windows only; phone headers unchanged.

**Checked:** strip at the queue's start (playing tile first), middle (second) and end (the last six; playing tile last);
playing tile never cut; scrubber click, drag, hover time and keyboard seek; idle line; mute, slider, M, Shift+↑ / ↓ and
both surviving a reload; M typed into search does not mute; the remote order above; chip and ↑ open the list, Esc
closes it, Back closes the player; phone tap shows / second tap hides without pausing, a sideways swipe is not a tap,
scrolling the queue does not show the controls, swipe down goes to the mini bar and keeps playing, rotation keeps the
player and the queue; refused embedding skips with the toast; resume after reload (paused, same song); mini bar, video
preview and Now playing column unchanged.

**Needs a real phone (§6):** whether YouTube draws its own controls over the video in playlist mode and whether the
tap layer stays above them; background playback (Firefox add-on / Brave) with the new overlay; iPhone Safari safe
areas around the landscape top bar and the scrubber knob; that taps never reach the iframe.

