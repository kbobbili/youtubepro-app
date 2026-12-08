# Music dashboard: peek stickers in box headers

Status: **built 2026-12-08; amended the same day** (Mixer subtler, Albums list top-right, Album page added, Artists removed). The user picked strength **B · Sticker** on the canvas
"Box header peek art", https://claude.ai/artifact/6FSKQd3cq55eaV1WJogjt9 (private to the user). Where the canvas and
this page differ, this page wins. Layout only: `engine/src/music/dashboard.html`. Builds on `dashboard-list-box.md`.

## 1. What it is

A small picture says what the box is about. It sits in the bottom-right corner of the box header, behind the title, chips
and Play row, and the header's bottom edge cuts it off, so it looks like it is peeking up.

## 2. Which boxes

| Box | Sticker |
|---|---|
| Years | The open year big, the year before in outline (an era: its last year big, its first in outline) |
| Era (Home Eras tile page) | Same as Years, from the era's range |
| Albums (list) | Album sleeve with a CD, hanging from the **top-right** corner: the year chips reach the bottom right and hid it |
| Album page | The same sleeve and CD, at the bottom right, raised (`peekAt('lift', …)`, 12 px below the edge instead of 30) so the CD's centre shows |
| Artist page | Singer: a microphone and a music note. Music director: a keyboard and a note. Raised (`lift`) |
| Home's Moods tile pages | Headphones with sound waves, tilted 22° as if rising out of the corner, from the bottom right (`lift`; the user wanted bottom right here, and turned down an earlier pair of faces) |
| Favorites | Three hearts floating up, raised (`lift`) |
| Charts · Top 25 this week (was Trending) | Rising bars with an up arrow |
| Charts · Top 10 albums this week | The Albums sleeve and CD, at the bottom right (2026-12-08) |
| Charts · Milestones | A mountain peak with a flag at the top and a dotted trail (2026-12-08; the gold record looked like All time hits) |
| New hits (Home's New hits tile pages; Charts until 2026-12-08) | A starburst badge holding a sparkle, two small sparkles beside it, raised (`lift`); follows the mood. No word on it: the user did not want "NEW" |
| All time hits (Home's All-time hits tile pages, tags included: `lift`, bottom right like the other Home tiles (was `high` until 2026-12-08); Charts until 2026-12-08) | Gold record and two stars |
| Mixer | Mixing-desk sliders, kept faint (thin tracks, small knobs): the first version was too busy |
| History | Cassette tape, half raised (`half`: 21 px below the edge, between the default 30 and `lift` 12) |
| Charts · Year in songs | A wall calendar with a music note on one day, raised (`lift`); added 2026-12-08 |
| Daily Mix | Sunrise, raised (`lift`); on phones raised further (`sun`: 2 px below the edge, the drawing allowed past its view box) so a little more than half the sun shows |

**No sticker:** Artists (one chip row: the header is too short for it; user, 2026-12-08), Search, Health, and the other Charts boxes (Artists on top, Mood through the years), so the
stickers stay special.

## 3. Rules

- **Colour comes from the header.** A sticker is drawn in `currentColor`, which is the header's `--c`. When a page or
  mood colour changes (`PAGEC`, `MOODC`, `FAVC`, the accent), the sticker follows with no change of its own. Boxes whose
  colour follows the selected mood (All time hits, Mixer, Years with a mood chip) recolour their sticker too. If a
  future colour is much lighter or darker, check the sticker opacities (fills .16–.6) still read on the new tint.
- **Behind everything.** The header is its own stacking layer and the sticker sits under its content, so chips and
  buttons cover it. It takes no clicks and screen readers skip it (`aria-hidden`).
- **Sizes.** Web: 210 × 140 drawn, about 110 px visible. Phone: 130 × 87.
- **Top-right** (`peekAt('top', kind)`): for a header whose chips reach its bottom right. The drawing hangs from the
  top-right corner (70 px above and 36 px past it on the web, 42 and 22 on phones, so only a corner of it shows) and may run past its own box; the header clips it.
- **Holes** (CD centre, cassette reels) use the page background (`--bg`), so they stay right in a light theme.

## 4. Code

`PEEK` (the drawings, one 210 × 140 view box each), `peek(kind)` and `peekYears(lo, hi)` sit beside `selCard`, which
takes `o.peek`. Charts sections pass `peek: 'trending'`, `'summit'` or `'calendar'` through `chartSection`; Top 10 albums passes `peek('albums')` to `selCard`. CSS: `.peek` beside the
`.schead` rules.
