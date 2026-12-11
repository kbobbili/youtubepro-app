# Music dashboard: player polish and light theme

Status: **proposed 2026-12-06** (user accepted the recommendations below the same day). **Chunk 1 built 2026-12-07**
(user chose bar option A; build notes §7); **chunk 2 built 2026-12-07**; chunk 3 replaced by **Go to list** (user, 2026-12-07; §4.6), built 2026-12-07;
chunk 4 not started. Dashboard only (`engine/src/music/dashboard.html`): no engine, catalog, playlist, weekly-run or
YouTube quota change.

**Design canvas:** "Music catalog dashboard redesign", https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud, row "Player
polish: volume, motion, follow, light theme":

| Board | What it shows |
| --- | --- |
| [`PolishVolumeBar`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-PolishVolumeBar) | Bottom bar: today, A (icon and slider, recommended), B (icon, slider pops up); the narrow-window form |
| [`PolishVolumeVideo`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-PolishVolumeVideo) | Volume on the docked video (right column) and on the floating preview, on hover |
| [`PolishMotion`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-PolishMotion) | Open and minimise as frames: web (column video ↔ full window), phone (mini bar ↔ full screen) |
| [`PolishFollow`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-PolishFollow) | The list follows the playing song at row 5; when it stops following |
| [`PolishGoToList`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-PolishGoToList) | Go to list on the Up next line: today, A (text button, chosen), B (icon), C (the name); the bar's name |
| [`PolishGoToListResult`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-PolishGoToListResult) | After the click: the list's page at the playing song, row 5 |
| [`PolishLight`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-PolishLight) | An artist page in the light theme with the Now playing column, the theme toggle, mood colours per theme |

## 1. Requests (user, 2026-12-06)

1. **Hand cursor on the mini player.** On the web, the right-side video shows the hand anywhere over it, not only on
   its buttons. Today no cursor shows over the video at all.
2. **Open and minimise animation** on web and phone, light, so it reads as the player growing and shrinking.
3. **The list follows the playing song.** On the page that owns the playing queue, the list scrolls so the playing
   song sits at row 5, and keeps it there as songs change.
4. **Volume** on the bottom bar and on the right-side video (its top left).
5. **Light theme** with a toggle.

## 2. Build order (user)

| Chunk | Requests | Needs approval first |
| --- | --- | --- |
| 1 | 1 cursor + 4 volume | `PolishVolumeBar`, `PolishVolumeVideo` |
| 2 | 2 open/minimise animation | `PolishMotion` (feel is judged in the build) |
| 3 | ~~3 list follows the playing song~~ → Go to list (§4.6) | `PolishGoToList` (option A, user) |
| 4 | 5 light theme | `PolishLight` |

(The user wrote "1 & 4, then 2, then 4, then 5"; the second 4 is read as 3, the only request left.)

## 3. Facts the design must respect

- **One player element.** The full player, the right-column video (≥1600 px windows) and the
  floating preview (narrower laptop windows) are the same `#player` box, resized by CSS. It is never moved in the DOM:
  moving the YouTube iframe reloads the video (`dashboard-redesign.md`).
- **Volume already exists** in the full player: speaker button (mute) and a slider, level and mute remembered in
  `localStorage` `mc.vol`, keys M and Shift+↑/↓ while the player is open. Phones have no on-screen volume (side
  buttons) and keep none.
- **The page knows when it owns the queue.** `pageIsQueue()` already decides this for the Now playing column, which
  shows the film's facts instead of the queue on the queue's own page.
- **Long lists mount in chunks** as you scroll (`mountRows`); a row far down may not exist yet.
- **Colours are mostly hard-coded.** About 130 colour literals in the stylesheet and about 28 in scripts sit beside the
  `:root` tokens, all tuned for a dark ground. Mood colours (Party `#F5A524`, Romantic `#F0719B`, Soulful `#5DB7F0`,
  This Year `#A6D84A`) fail contrast as text on white.
- No explainer sentences in the UI, and no pipeline terms on listener pages (owner rules).

## 4. Design

### 4.1 Cursor (chunk 1)

**Cause:** closing the player adds `idle` to `#player`, and `#player.idle { cursor: none }` belongs to the full player.
The docked video and the floating preview inherit it.
**Fix:** while `#player` is docked (`.off`), the cursor is the hand everywhere over it, idle or not: a click on the video
opens the player (2026-12-08), and its buttons act. The full player keeps hiding the cursor when idle.

### 4.2 Volume (chunk 1)

One volume setting, three views of it (full player, bottom bar, docked or floating video); changing any one moves the
others. Laptops and monitors only.

- **Bottom bar, A (recommended):** in the right zone, between the queue label and the preview / expand buttons: the
  speaker button (mute) and a 96 px slider, the same pair as the full player's deck. At 1000 px and below, where the queue
  label already hides, the slider folds away and the speaker button alone remains; hovering or focusing it opens a
  small vertical slider above it.
  **B:** the speaker button alone at every width, the slider always popping up. Saves room, but the level is never
  visible at a glance.
- **Docked video (right column):** top left, the speaker button on the hover overlay (expand stays top right).
  Hovering it slides a short slider out to its right, over the video's top gradient.
- **Floating preview:** expand is top left and ✕ top right today, so the speaker button sits beside expand, with the
  same slide-out slider.
- **Keys:** M and Shift+↑/↓ also work with the player closed, except while typing in a field.
- **Wheel (2026-12-08; open player 2026-12-10):** the mouse wheel over the docked or floating video, and over the
  open full player, moves the volume 5 per notch and shows the slider; the page behind never scrolls. Over the open
  player's list the wheel scrolls the list (`dashboard-fixes-2026-12-10.md` F1). Not on phones.
- **Muted state:** the speaker shows the crossed icon and the slider shows empty, everywhere at once.

### 4.3 Open and minimise animation (chunk 2)

- **Web:** opening grows the `#player` box from where it sits (column slot, floating preview, or the bar's thumbnail
  when no video shows) to the full window; minimising shrinks it back into that place. About 250 ms, ease-out to
  open, ease-in to close. The deck and top controls fade in after the box lands and fade out before it shrinks.
- **Phone:** *(portrait replaced 2026-12-07 by drag to minimise, `dashboard-phone-drag.md`: the video follows the
  finger and every open and minimise path uses one spring; landscape keeps this slide.)* Opening slides the player up
  from the mini bar to full screen, fading in from 60%; minimising (⌄ or swipe down) slides it back down into the bar. (Built as a slide, not a grow from the thumbnail: scaling a 16:9
  thumbnail to a tall portrait screen distorts the whole player.)
- **Mechanism:** animate the box's own size and position (or a transform from the measured start rectangle); never
  re-parent the iframe. The page under the player does not move.
- **Reduced motion:** with the system "reduce motion" setting on, no movement: a 120 ms fade at most.

### 4.4 The list follows the playing song (dropped)

**Dropped 2026-12-07 (user):** replaced by Go to list (§4.6). Only its arrival rule survives: opening the queue's page
from Go to list lands the playing song at row 5. The design below is kept for reference.


- **Where:** only on the page that owns the playing queue (`pageIsQueue()`); on Charts, only the playing chart's
  section. Web, and phone list pages too.
- **When:** when the song changes (next, previous, auto-advance, or a row played from the list), never during a song.
- **Where it lands:** the playing row's top four rows below the top of the visible list area (under the sticky header),
  so it reads as row 5. Songs 1–4 leave the list at its top. In grouped lists (year headers) "four rows" is distance,
  not song count. Rows not yet mounted are mounted first. Smooth scroll, instant under reduced motion.
- **Stops following** when you scroll the page yourself while the song plays. It **resumes** when you play from this
  list (a row, Play or Shuffle) or open the page again.
- **No jump** when you arrive on the page: opening the page scrolls to the playing song once, the same rule.

### 4.5 Light theme (chunk 4)

- **Default dark;** the choice is remembered (`localStorage`, `mc.theme`). Not tied to the system setting.
- **Toggle:** at the bottom of the left menu. Collapsed menu: one icon button above the Now playing strip, showing the
  other theme's icon (sun in dark, moon in light), a click switches. Expanded menu and the phone's More sheet: a
  Dark | Light switch, styled like the language switch.
- **Step 1, no visible change:** every colour literal moves to a `:root` token (grounds, panels, lines, text, tints,
  shadows, scrollbars, mood colours, chart and Health colours in scripts read from CSS).
- **Step 2:** a light token set under `html[data-theme=light]`, set before first paint (no dark flash).
- **Stays dark in both:** the full player, the video overlays and their gradients, the docked and floating video.
- **Mood colours per theme:** the dark values stay; light gets deeper shades for text, chips and tints that pass
  4.5:1 on its ground (shown on `PolishLight`). Mood dots and bars may keep the bright values where they are not text.

### 4.6 Go to list (replaces chunk 3)

Asked by the user (2026-12-07): after navigating away it is unclear which list is playing.

- **Where:** the right column shows the list chip under the song's title, as on the phone (dot, list name, ›, in the
  queue's colour; `dashboard-phone-compact.md` §4.1); a tap is Go to list. Below it, "Up next" with the position
  ("4 / 26") at the right. **2026-12-08 (user):** this replaces the "Go to list ›" pill and the `Up next · <list>`
  line, and the bar's list name before the volume is removed (windows without the column reach the list from the
  full player's queue chip). Phones: unchanged.
- **What:** opens the page the queue was started from, as it was set (language, mood, years, artist, album, search,
  chart section, Home list), and scrolls so the playing song is row 5 (songs 1–4: the list's top). Rows not yet
  mounted are mounted first. The list does not keep following later songs.
- **When it shows:** only when the queue has a page (`Q.recipe`; a song played on its own has none: no button, the bar's
  name is plain) and only away from that page (on it, the column shows the film, as before; no chip, no Up next line). A queue with no page shows the chip as a plain label.
- **Data:** the queue keeps its recipe, saved with the queue in `mc.queue`, so it survives a reload.

## 5. Verification (each chunk)

- Laptop in a browser at 1440 px (floating preview) and 1700 px (right column); phone at 393 px.
- Chunk 1: hand over the whole docked video, idle or not; volume moved from the bar shows in the video and in the full
  player, and survives a reload; mute from any view; keys with the player closed; nothing on phones.
- Chunk 2: open and minimise from the column, the preview and the bar; the video keeps playing (no reload); reduced
  motion shows no movement.
- Chunk 3: 50+ song list, play song 30 from the list: row 5; next: still row 5; scroll away: stays put on the next
  song; play from the list again: follows; another page: no scrolling.
- Chunk 4: every page in both themes; contrast of text and mood chips; reload keeps the theme without a flash.

## 6. Risks and open points

- **Animation smoothness with a live YouTube iframe:** resizing an iframe every frame can stutter on slower laptops;
  a transform from the start rectangle is the fallback. Judged in the build.
- **Light theme size:** the token move touches most of the stylesheet; it ships alone first so any regression is a dark
  theme regression that is easy to spot.
- **Thumbnails and the ambient glow** in the Now playing column were tuned for dark; the light column uses a paler,
  smaller glow (board).

## 7. Build notes

**Chunk 1, 2026-12-07 (cursor and volume; bar option A, user):**
- Every speaker button (`.vmute`) and slider (`.vrange`) shows the one level in `mc.vol`: the deck's, the bar's
  (`#mMute`, `#mVol`) and the video overlay's (`#pipMute`, `#pipVol`). `applyVol` refreshes them all; any of them sets it.
- The bar's slider at 1000 px and below is a vertical pop-up above the speaker; while it is open the bar rises above the
  floating preview, which would otherwise cover it.
- Overlay: speaker pill first with `margin-right: auto` (column: top left, expand top right); on the floating preview
  expand is ordered before it. A click on the bar's volume area never opens the player.
- `#player.off` always shows the hand (the full player's idle rule had hidden the cursor after a close).
- M and Shift+↑/↓ work with the player closed when a queue exists (laptops and monitors; not while typing).
- Checked in a browser (1440, 1700, 900, 393 px): bar slider at 40 moved the overlay, deck and YouTube player to 40
  and was stored; overlay mute muted everywhere; M and Shift+↑ with the player closed; clicking the bar slider kept the
  player closed; the hand shows after open and close; no volume controls on phones.
- **Known:** at 1440 px without the right column, the bar's queue label now truncates ("New hits · Roma…") because
  the volume takes room in the right zone; from 1600 px (the column hides the preview button) it fits.

**Chunk 2, 2026-12-07 (open and minimise motion):**
- `openPlayer` measures the player's small place first (`playerHome`: the docked or floating video if it shows, else
  the bar's thumbnail; phone: the bar), switches to full window, then runs a Web Animations transform from that
  rectangle to none (250 ms, ease-out). `closePlayer` measures the full window, closes, then shrinks: into the docked
  or floating box (an inverse transform on the box that is already there) or, with no video showing, toward the bar's
  thumbnail while fading (250 ms, ease-in). Only `transform` and `opacity` change; the iframe is never moved.
- `#player.anim` holds the controls hidden while it grows (they fade in on landing); `#player.closing` keeps it
  visible above the page while it shrinks and hides the docked overlay, whose hover controls would show scaled up.
- A new open or close cancels a running animation. Reduced motion: open is a 120 ms fade; minimise has no motion.
- Checked in a browser (animations frozen mid-way): grow from the right column (1700 px), shrink into the column, into
  the floating preview (1440 px) and toward the bar with the preview off; phone slide up and down (393 px); the same
  iframe element and src before and after, still playing; reduced motion uses the fade only.

**Go to list, 2026-12-07 (option A, user):**
- `Q.recipe` is set by `startQueue` and saved/restored with the queue. `openQueuePage` maps each recipe kind (listen,
  year, artist, album, search, chart, home, fav, mix) to the page state, switches language when the recipe's differs,
  then `scrollToPlaying` mounts rows until the playing one exists and scrolls it to row 5. The column's `#sGo` and the
  bar's `button.ql[data-goqueue]` call it.
- Checked in a browser: an artist page (Romantic, 2015–19, song 12) reopened with its scope, song at row 5, button gone
  on arrival; Mixer Romantic, song 401 of 902 (grouped, not yet mounted): mounted, row 5; Biggest of all time, song 21:
  Charts at that section, row 5; the recipe survives a reload; a single song: no button, bar name disabled; at 1440 px
  the bar's name (a Telugu list while browsing Hindi) switched language and landed at row 5.
- Not built: the result board's "Back returns to the page you were on"; the web has no page history today (Back only
  returns to Home from a page opened there).

