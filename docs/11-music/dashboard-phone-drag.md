# Music dashboard: phone player, drag to minimise

Status: **proposed 2026-12-07; revised the same day after a Codex review** (history through interruptions, gesture ownership, controls and background, rotation). The user approved the follow-the-finger prototype the same day ("the player following
the finger looks good"). **Built 2026-12-07** (build notes §7); the feel still needs the owner's phone. Dashboard only (`engine/src/music/dashboard.html`): no engine, catalog,
playlist, weekly-run or YouTube quota change.

**Design canvas:** "Phone player: drag to minimise", https://claude.ai/artifact/K1JKnpQYkPPVzf2QDwSNje

| Board | What it shows |
| --- | --- |
| [`Main`](https://claude.ai/artifact/K1JKnpQYkPPVzf2QDwSNje#artboard-Main) | The new gesture, playable: the player follows the finger; spring feel and slow motion in Tweaks |
| [`Today`](https://claude.ai/artifact/K1JKnpQYkPPVzf2QDwSNje#artboard-Today) | The current build, for comparison: a 60 px swipe, then a canned slide |

## 1. Request (user, 2026-12-07)

On the phone, opening and minimising the player is not smooth and feels jarring. Minimise it by dragging the video
down, as YouTube does, so it feels like the video is being dragged down, with a subtle animation.

## 2. Why today feels jarring

Today's phone motion (`dashboard-player-polish.md` §4.3, chunk 2):

- **Nothing follows the finger.** A swipe counts only once it passes 60 px, and nothing on screen moves until release
  (`onSwipeDown`).
- **The screen drops as one block.** On release the whole player slides 700 px down in 250 ms. It speeds up as it goes
  (ease-in) and fades to 30 %. The mini bar appears only when it ends, so the landing is abrupt.
- **Open is a separate canned slide** up from the mini bar, so opening and closing don't feel like the same object.

## 3. Design (as approved in `Main`)

### 3.1 One value drives everything

A single progress value `p` describes the player: 0 = full screen, 1 = minimised. While a finger is down, `p` follows
it 1:1 (`p = start + dy / travel`, where travel is the distance from the video's top to the mini bar thumbnail's top).
Everything on screen is computed from `p`:

| `p` range | What happens |
| --- | --- |
| 0 → 1 | The video box moves and shrinks from full width into the mini bar's thumbnail slot. It stays 16:9 (a 64 × 36 thumbnail is 16:9, so one uniform scale works). Corners round to 6–8 px |
| 0 → 1 | A soft shadow is strongest mid-flight (`sin(πp)`), so it reads as a card being lifted |
| 0 → 0.4 | The title, credits and queue under the video fade out and fall slightly behind it |
| 0.08 → 0.85 | The player's background fades, showing the page; the page grows from 94 % to 100 % |
| 0.55 → 1 | The bottom tabs slide up into place |
| 0.62 → 1 | The mini bar card, text and buttons fade in, the text sliding the last 14 px |
| 0 → 0.25 | The 3 px progress line on the video fades out (the mini bar has its own) |

### 3.2 Release

- **A flick decides:** release speed over 0.35 px/ms downward minimises, upward restores, however short the drag.
- **Otherwise halfway decides:** `p > 0.5` minimises, else it returns to full screen.
- **A spring finishes it,** starting at the release speed so there is no jump in motion. "Balanced" spring (stiffness
  380, damping ratio 0.82): settles in about 300 ms with a barely visible overshoot.
- **Edges resist:** dragging above full screen or below the mini bar moves at half speed and stops within a few
  pixels (rubber band), then springs back.
- **Grabbing again mid-spring** stops the spring and the finger takes over from where it is.

### 3.3 Every path uses the same motion

| Action | Motion |
| --- | --- |
| Drag the video or the title block down | Follows the finger, then §3.2 |
| Drag the mini bar up | The same path in reverse, `p` starting at 1 |
| Tap the mini bar | Spring from 1 to 0 |
| ⌄ on the video controls, or the system Back gesture | Spring from 0 to 1 |

The current open slide (`growPlayer`) and close slide (`shrinkPlayer`) are replaced on phone portrait. The web's grow
and shrink motion is unchanged.

### 3.4 Unchanged

- A tap on the video still shows or hides the controls and never pauses. A drag is never also a tap.
- The queue list under the video still scrolls normally. Dragging it does not minimise (§6, open point 2).
- Music keeps playing throughout; the YouTube iframe is never moved or reloaded.
- Back still minimises, and the player still owns one history entry while it is (or is heading to) full screen. §4.3
  defines how that holds when a motion is interrupted.

## 4. Build plan

### 4.1 Facts the build must respect

- **One `#player` element, never re-parented.** Moving the YouTube iframe reloads the video. Adding a sibling element
  inside `#player` is fine; moving `#ytHost` or the iframe is not.
- **`#player` paints its own opaque background** (`var(--bg)` in portrait, plus a black `::before` strip under the
  safe area). Fading `#player` itself would fade the video with it.
- **The controls are siblings of the video, not children.** `#pTop` (⌄, Full screen) and `#pBottom` (the 50 % dim,
  transport, scrubber) sit over `#pVideo` in portrait. Moving `#pVideo` alone would leave them behind.
- **The iframe swallows touches.** Gestures on the video go to `#pShield`, the layer above it, as today. While the
  controls show, `#pBottom` covers the video and takes the touches instead.
- **Stacking:** `#player` is `z-index: 50`, the phone mini bar 47, the tabs below that. They stay below the player
  during the motion: the background fade reveals them (§4.2 step 4).
- **The mini bar shows a still thumbnail** (`#mThumb`), not the video. The live video cannot sit inside the mini bar.
- **History layers:** `openPlayer` pushes a `player` layer and `closePlayer` drops it. Back pops the layer and calls
  `closePlayer`. Quick drop-then-push pairs reuse one entry (`pendingBack`).
- **Pull-to-refresh is locked** (`html.lock`) only while the player is open.
- **The address bar** can show or hide during a touch, changing the viewport height and moving the mini bar.

### 4.2 Steps

1. **Motion controller (phone portrait only).** One `p` with `setP(p)`, which writes transforms and opacities straight
   to the elements in one `requestAnimationFrame` (no re-render, no layout reads per frame). It measures the full
   video box and the mini bar thumbnail when a drag or spring starts, and again after a height-only resize (§4.5).
   Spring settings from §3.2, with a `cancel()` for re-grabs. While `p` is not at rest, `#player` carries a
   `moving` class.
2. **What moves, and how.**
   - `#pVideo`: translate and uniform scale toward the mini bar thumbnail.
   - `#pList` (the title block and queue): its own translate and fade (§3.1).
   - **Controls do not travel with the video.** When a drag starts, or a spring starts from ⌄, Back or a tap, the
     controls hide at once: `moving` puts `#pTop` and `#pBottom` into their idle state (opacity 0, the dim included)
     with `pointer-events: none` on them and on `#pList`. The auto-hide timer stops. When the player comes to rest at
     full screen the controls stay hidden; the next tap shows them, as today.
3. **Background.** Portrait moves its background off `#player` onto a new first child, `#pBg` (`var(--bg)`, with the
   black safe-area strip). `#player` itself becomes transparent in portrait and is never faded. Only `#pBg`'s opacity
   follows `p`. The iframe does not move.
4. **Mini bar and tabs** stay below the player. During the motion `showMini` is on, with the mini bar's opacity and
   the tabs' offset tied to `p`. The background fade ends (p 0.8) before the mini bar is fully in (0.97), so it is
   never seen through a dark veil. Over the last ~5 % the shrunken video crossfades to the mini bar's still
   thumbnail; at rest `#player` turns off as today.
5. **Drag input** (§4.4 has the full rules). Pointer events with pointer capture on the drag sources. Replaces
   `onSwipeDown($('pShield'), …)`.
6. **State commits at release, not at landing** (§4.3). `openPlayer` and `closePlayer` gain `{ motion: false }` so
   the controller can run their state change without their own animation.
7. **Route the other paths** (⌄, Back, tap on the mini bar) through the controller's spring (§3.3).
8. **Reduced motion.** The drag still follows the finger (direct manipulation, not decoration). On release, no spring:
   a 120 ms fade to the end state. Open and close by tap or ⌄: the 120 ms fade, as today.
9. **Docs.** Mark the phone half of `dashboard-player-polish.md` §4.3 as replaced by this file. Update the touch rules
   in `dashboard-mobile.md` §3.6 and the reference in `dashboard-player.md` §3.4. Add build notes here.

### 4.3 State and history through interruptions

**Rule: the player's state follows the motion's target, never its picture.** At any moment the motion has a target:
full screen or mini bar. `P.open`, the `player` history layer, scroll lock and focus all match the target. They change
only when the target changes, which happens at a commit:

| Commit | Target becomes | State change, at once |
| --- | --- | --- |
| Release toward full screen | Full | `openPlayer({ motion: false })` if not open: layer pushed, lock on, focus to ⌄ |
| Release toward the mini bar | Mini | `closePlayer({ motion: false })` if open: layer dropped, lock off, focus returned |
| Tap on the mini bar | Full | As release toward full |
| ⌄ | Mini | As release toward mini |
| Back (popstate pops `player`) | Mini | `closePlayer` already ran from `closeLayer`; the controller springs to the mini bar |

What the cases mean:

- **During a drag nothing commits.** The finger owns the picture; the target stays what it was when the drag began.
- **Opening drag from the mini bar is provisional.** `#player` is shown in `moving` without `P.open` and without a
  history entry until release.
- **Re-grabbing a spring** cancels it. No state changes on grab; the next release commits again. A spring toward full
  (layer pushed) that is grabbed and released toward the mini bar drops the layer; the reverse pushes it. The quick
  pair reuses one entry through `pendingBack`, as other layers already do.
- **Re-grabbing after Back:** Back already dropped the layer, so the target is the mini bar. Releasing toward full is
  an ordinary commit and pushes a new layer.
- **Back during a provisional opening drag** (finger still down, no layer yet): the player owns no entry, so Back
  acts on the layer below as it would anyway (closes a page, say). The drag is cancelled and the player springs back
  to the mini bar. It never consumes that Back.
- **Back while a spring heads to full** (layer already pushed): an ordinary Back; the spring reverses to the mini bar.
- **Landing commits nothing.** It only clears the temporary styles and, at the mini bar, turns `#player` off.

### 4.4 Gesture ownership

- **Sources:** `#pShield` (the video), the non-interactive parts of `#pTop` / `#pBottom` while the controls show,
  `#pInfo` (title block) and `#mini`. Each gets `touch-action: none`, `#pInfo` included. Touch and pen only; a mouse
  keeps today's clicks.
- **Excluded:** a pointerdown on an interactive descendant never starts a drag: `button`, `a`, `input`, the scrubber
  (`[role=slider]`, which has its own drag), the heart, the mini bar's Pause and Next, `#iMore`.
- **Activation:** pointerdown only records the start. Nothing moves, opens or captures until the pointer has moved
  8 px with `|dy| > |dx|`. Then the controller takes over and captures the pointer. A mostly sideways move gives up
  the gesture and stays inert, as today. On the mini bar, only an upward vertical move activates; a downward one is
  ignored.
- **Tap:** a pointerup before activation is a tap and goes to the existing click handlers. A click that follows an
  activated drag is swallowed.
- **Recovery:** `pointercancel`, `lostpointercapture`, the page going hidden (`visibilitychange`) or a second finger
  end the drag as a release with zero velocity: the halfway rule decides, then §4.3 commits. A recovery is never
  treated as a tap.

### 4.5 Viewport changes mid-motion

- **Height-only resize** (the address bar showing or hiding): re-measure the video box and the mini bar target and
  carry on. The gesture is not cancelled.
- **Orientation or layout change** (portrait ↔ landscape, or leaving phone mode) during a drag or a spring: cancel
  the drag (release capture) and the spring, apply the current target at once with no motion, and clear every
  temporary inline style and the `moving` class from `#player`, `#pVideo`, `#pList`, `#pBg`, `#mini` and the tabs.
  The new layout's normal rules then apply: a full-screen target becomes the landscape player, a mini target the
  mini bar. An uncommitted drag uses the target it started with.

## 5. Verification

- Browser, phone emulation 393 × 852 with touch: drag frozen at p ≈ 0.25 / 0.5 / 0.9 matches §3.1. A slow drag past
  and short of halfway, and a short flick each way, land as §3.2. Re-grab mid-spring; rubber band at both ends.
- Controls shown, then drag from the dimmed video: the controls and dim vanish at once and nothing under them takes a
  tap during the motion. Background: only `#pBg` fades; the video stays fully opaque.
- The same iframe element and `src` before and after every path, still playing. Tap still toggles the controls; a
  drag never also taps. A sideways swipe does nothing. Pause, Next and the heart on the mini bar still work and never
  start a drag; the scrubber still seeks.
- History (each case checks `layers`, `history.length` and that one more Back does the expected thing):
  drag-minimise then Back; aborted drag-open (no entry); Back with the player open runs the spring; open spring
  re-grabbed and dropped to the mini bar; close spring re-grabbed and returned to full; Back then re-grab and return
  to full; Back during a provisional opening drag; Back while the open spring runs.
- Recovery: `pointercancel` and lost capture mid-drag settle by the halfway rule; switching apps mid-drag likewise.
- Viewport: address bar hide/show mid-drag keeps tracking; rotation during a drag and during a spring, both
  directions, leaves no transform, opacity or `moving` class behind, with the right player or mini bar showing.
- Reduced motion: drag follows, release fades. Landscape and the web unchanged.
- **Needs a real phone:** feel and smoothness (60 fps) on the owner's Android phone; scaling the live YouTube iframe
  with no flicker or black frame; the system Back gesture during a drag; iPhone Safari if available.

## 6. Risks and open points

1. **Landscape.** Recommendation: portrait only in this build. Landscape keeps today's swipe until portrait has been
   felt on the phone, then reuse the controller (the video box is already 16:9 there).
2. **Drag from the queue.** YouTube also minimises when you pull down on a list that is already at its top.
   Recommendation: leave it out of the first build, since it fights scrolling; add it if the video and title feel too
   small a target.
3. **Scaling the iframe** may show a blurry or black frame on some Android browsers. Fallback: show the poster image
   (`#pPoster`) over the video while `p > 0`, and the live video again at rest.
4. **Spring feel** is a hypothesis until felt on the phone. "Snappy" (stiffness 620, ratio 0.9) and "Soft" (230,
   0.74) in the prototype are the alternatives.

## 7. Build notes

**2026-12-07 (built as §3–§4):**
- **Controller:** `M` (`p`, velocity, target, measured geometry, the finger) beside the web's grow and shrink.
  `mPaint` writes only `transform`, `opacity`, `border-radius` and `box-shadow` on `#pVideo`, `#pLine`, `#pList`,
  `#pBg`, `#mini` and `#tabs`. `mRest` clears all of them and the `moving` class. Spring: stiffness 380, damping ratio
  0.82, four substeps a frame.
- **Entry points:** `openPlayer({ motion })` and `closePlayer({ motion })`. A phone-portrait open with a mini bar
  springs up from it (`motionOpen`); without one (first song) it keeps the 120 ms fade. A portrait close springs into
  the mini bar (`motionClose`). Landscape and the web still use `growPlayer` / `shrinkPlayer`; landscape keeps the
  60 px swipe.
- **Commits:** `mCommit` runs `openPlayer` / `closePlayer` with `motion: false` at release, so the history layer,
  scroll lock and focus change then. Landing commits nothing.
- **Input:** pointer listeners on `#pShield`, `#pTop`, `#pBottom`, `#pInfo` and `#mini`. A `lostpointercapture` from a
  child (a touch's implicit capture moving to the source) is ignored; only the source losing it counts. Release speed
  counts only the last 90 ms up to the release, and a finger still for 50 ms before lifting releases at rest.
- **Background:** portrait's `var(--bg)` and the black safe-area strip moved from `#player` onto a new first child,
  `#pBg`; `#player` is transparent in portrait. No change at rest.
- **Fixed on the way (it was already there before this build):** with the phone controls hidden, the centre Pause and
  Previous / Next stayed tappable (`pointer-events: auto` beat the idle rule), so a tap in the middle of the video
  paused it. Hidden controls now take no taps.
- **Not drawn from the canvas:** the page behind does not scale from 94 % (scaling `#main` would break the fixed mini
  bar inside it). The mini bar text does not slide in; it fades with the bar.
- **Checked** in headless Chromium, phone emulation 393 × 852 with touch (CDP touch events; re-grabs of a moving video
  with in-page pointer events, since a fast spring moves the video between test calls). All pass: flick and halfway
  releases each way; tap shows controls without pausing; controls vanish on drag; sideways swipe inert; mini bar
  Next does not open; re-grab of the open spring and of the close spring; Back then re-grab; Back during the open
  spring; Back during a provisional opening drag (the page layer closes, the player returns to the mini bar);
  `touchCancel`; a second finger; rotation during a drag and during a spring (no styles left behind); after every
  case the history depth equals the open layers. Reduced motion: the drag follows, release lands at once. Same iframe
  throughout. Landscape swipe and the web's open and close unchanged. No page errors.
- **Still needs the owner's phone** (§5): feel and 60 fps, scaling the live iframe without flicker, the system Back
  gesture during a drag.
