# Music dashboard: Artists page (mood bubbles)

Status: **built 2026-12-08** (`engine/src/music/dashboard.html`); direction chosen by the user the same day. Verified in
Chrome at 1440 × 900 and 390 × 844, Hindi and Telugu, Singers and Music directors. Dashboard only: no engine, playlist,
weekly-run or YouTube quota change. Replaces the plain ranked list (`dashboard-list-box.md` §5.1 row "Artists").

**Design canvas:** "Muzic · Artists page ideas", https://claude.ai/artifact/RYMD3fgoAzRXp27KCivMB5. Six directions were
drawn from real Hindi credits (A Constellation, B Orbit, C Duos, D Mood bubbles, E Name cloud, F Eras); the user picked
**D** with motion, and D1 ("tall pack") for phones (row "D on a phone"). The others stay on the canvas as ideas; Orbit
(B) and Duos (C) remain candidates for the Artist page and a Home/Charts row.

## 1. The page

One box, as before: the Singers / Music directors chips with counts in the mint header (`PAGEC.artists`), then:

1. **Bubbles:** the top artists of the role by catalog songs, **30 on web, 20 on a phone**. Area grows with songs
   (radius = base + √songs). The outer **ring is the artist's mood mix**: one arc per mood in the moods' usual order,
   sized by their catalog songs in that role, in the mood colours. Inside: the name and the song count (the count only
   when the bubble is large enough).
2. **Rows for everyone else** (rank 31+ on web, 21+ on a phone), as before, but each initials avatar now wears the
   same mood ring.

No title, legend or helper text (no explainer text rule). Tap or OK on a bubble opens the Artist page, the same as a row.

## 2. Layout

- **No library.** Circle packing runs in the page: largest first, each next circle at the first free spot on a spiral
  out from the centre, stretched wide on desktop (up to 1.9 : 1) and tall on narrow boxes (0.75 : 1), then scaled to
  the box width. The biggest bubble is capped at 220 px across on wide screens.
- **Phones (< 600 px box):** a flatter size range (base 8 instead of 4) so the smallest bubble stays near 55–60 px and
  holds a name. Smallest bubble measured: 55 px (Hindi music directors); all above the 44 px touch minimum.
- **Names never break mid-word.** The font shrinks until the longest word (hyphenated names split at the hyphen) fits
  inside the ring; a name that cannot fit at 9 px shows its initials (full name in the tooltip and accessible label).
- **Relayout on the box's own width** (a `ResizeObserver`), so the rail, the Now playing column, rotation and the
  web ↔ phone switch all repack. Results are cached per width and artist set.

## 3. Motion

- **Drift:** each bubble wanders a few pixels on one of three slow paths (7–12 s loops). CSS animation of `translate`
  only, so it runs on the compositor and costs nothing measurable with the player going.
- **Pop-in** on arriving at the page, a language change or a role change (staggered, ~0.6 s). The 60 s data refresh
  and resizes do **not** replay it, and the drift phase comes from the clock, so a redraw continues the motion instead of
  jumping.
- Hover / focus: the bubble grows 7 % above its neighbours.
- `prefers-reduced-motion: reduce`: no drift, no pop.

## 4. Remote and keyboard

Bubbles are plain buttons, so the page's spatial navigation (nearest control in the pressed direction) moves between
them with no special code; Down from the lowest bubbles reaches the rows. Returning from an Artist page focuses the
bubble (or row) it was opened from.
