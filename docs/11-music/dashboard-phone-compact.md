# Music dashboard: compact phone sizing and clearer context

Status: **approved 2026-12-08** (user took the recommendations below and asked for them "across the entire app" the
same day; revised the same day after reviews by two agents, §8). **Built 2026-12-08** (chunks 1–4, §9); the owner
device pass (chunk 5) is pending. Dashboard only
(`engine/src/music/dashboard.html`), phone layout only (`body.phone`): no engine, catalog, playlist, weekly-run or
YouTube quota change. The web layout (laptop, desktop) and the TV app (`docs/12-tv-app/`) keep today's sizes.

**Design canvas:** "Muzic phone: compact sizing", https://claude.ai/artifact/ULRSZcQWrwMRiCyci3BvTX. Each board has a
Tweaks switch between `current` and `compact`.

| Board | What it shows |
| --- | --- |
| [`Main`](https://claude.ai/artifact/ULRSZcQWrwMRiCyci3BvTX#artboard-Main) / [`HomeCompact`](https://claude.ai/artifact/ULRSZcQWrwMRiCyci3BvTX#artboard-HomeCompact) | Home today vs compact (the build uses 132 px tiles, between the two; §2) |
| [`List`](https://claude.ai/artifact/ULRSZcQWrwMRiCyci3BvTX#artboard-List) / [`ListCompact`](https://claude.ai/artifact/ULRSZcQWrwMRiCyci3BvTX#artboard-ListCompact) | A list page (Years · 2024 · Romantic) today vs compact |
| [`Player`](https://claude.ai/artifact/ULRSZcQWrwMRiCyci3BvTX#artboard-Player) / [`PlayerCompact`](https://claude.ai/artifact/ULRSZcQWrwMRiCyci3BvTX#artboard-PlayerCompact) | Portrait player today vs compact, with the list chip and "Up next" (§4) |

## 1. Problem

Phone sizes are larger than most music apps (16 px song titles, 96×54 thumbnails, 150 px Home tiles, a 68 px top
bar, 44 px chips). Lists need a lot of scrolling and a page shows little at once: about 7 songs fit above the mini
player on a list page and about 5 under the video in the player. The canvas estimates compact at about 10 and 7
(before reserving room for tap areas, §2.3; the build measures the real gain).

## 2. Decisions (user, 2026-12-08)

1. **Compact everywhere on the phone**: every page, sheet, menu, the mini bar, the tab bar and the player in both
   orientations, to the sizes in §3. **Configurable:** the owner can retune any size, or all of them at once, by
   editing one CSS block (§3).
2. **Home tiles go part way:** 150 → 132 px, not 120. Home rows scroll sideways, so smaller tiles gain mostly width,
   not height; the tiles are also the app's main picture.
3. **Tap areas stay 44 px.** A chip or button may be drawn smaller (down to 32 px); its tap area does not shrink. The
   hit box extends to 44 px in whichever direction is short (height for text chips and buttons, both for an icon-only
   button drawn smaller), through padding or an `::after` box, and the layout reserves that room: a chip strip gets
   enough top and bottom padding that its scrolling container does not clip the hit box, and neighbouring hit boxes
   never overlap. Bottom tabs keep full-width columns.
4. **Text floors:** running text (song titles, second lines, credits) never below 12 px; song titles never below
   14 px. Short labels (tab names, chart movement badges such as NEW and BACK, milestone badges) never below 11 px and
   are not scaled: tab labels stay 11 px, and the chart badges that are 9 px today go up to 11 px. Devanagari and
   Telugu lose legibility sooner than Latin script.
5. **Thumbnail floor:** list thumbnails 80×45, never smaller. They are how a song is recognised.
6. **The search box stays at 16 px.** iOS zooms the page when focusing an input under 16 px.
7. **Two context touches** go app-wide (§4). They do not depend on the sizes and ship first (§5).

## 3. Size scale (configurable)

The owner will tune the sizes after living with them (user, 2026-12-08), so sizing is configuration, not code.

**One marked block.** Near the top of the dashboard's CSS, a block headed `PHONE SIZES: edit here` holds every phone
size as a CSS variable on `body.phone`, grouped (Shell, Home, Rows, Box header, Player) with a short comment for each
saying what it sizes. Changing a size means editing that block and reloading the page: no rebuild, no restart.

**One knob that slides between today and compact, `--ph-k`.** Each variable records today's size and the approved
compact size, and moves between them:

```css
--ph-k: 1;   /* 0 = today's look, 1 = approved compact (§3 table), 1.2 = smaller still; 0.5 = halfway */
--ph-bar: max(44px, calc(68px - (68px - 52px) * var(--ph-k)));        /* top bar: today 68, compact 52 */
--ph-row-title: max(14px, calc(16px - (16px - 14px) * var(--ph-k)));  /* song title: today 16, compact 14 */
```

`--ph-k: 1` is exactly the table below and `0` is today's scalable sizes, so stepping back if compact feels too small
is `--ph-k: 0.5`. `0` is not a full return to today: the fixed changes stay at every setting (11 px short labels,
the 44 px landscape chip, reserved tap room) and so do the context touches (§4). Each variable keeps its floor (§2) through `max()`, so no setting of the knob breaks a floor.

**Since P4b (2026-12-12):** a size the laptop also draws is a role token (`--chip-h`, `--row-title`, `--home-h2` …): its
laptop value is in `tokens.css` ("Role sizes"), and the PHONE SIZES line sets the phone's with the same formula and
floor. Sizes only the phone draws keep their `--ph-*` names. The knob and overrides work the same for both kinds
(`p4b-slice4-role-tokens.md`).

**Per-item overrides.** Any variable can be set to a plain value (`--ph-tile: 140px;`), which takes it off the knob,
so "bigger Home tiles, everything else as is" is one line.

**Fixed, not on the knob:** tap areas (44 px), the search box text (16 px), short labels (11 px, §2.4), the 16:9
video box, hairlines and radii under 4 px.

**Where the sizes live today.** Phone sizes are not only in `body.phone` rules. Phones also match the shared
`@media (max-width: 1000px)` and `(max-width: 720px)` blocks, which set the song-list grid columns (for example
`28px 64px … 40px 44px`, where 64 px is the thumbnail column), and inherit base rules no phone rule overrides. Every
such size that shows on a phone moves onto a variable, applied under `body.phone` so the web layouts keep their
values.

**Sizes set in script.** Script cannot see a size it does not ask for, so three places read the page instead of a
fixed number:

- **Artists mood bubbles:** the layout code reads its largest-bubble radius (today a 110 px cap in code) and its
  spacing from variables in the block, through `getComputedStyle`, at each layout.
- **Drag to minimise:** the tab bar slides by its measured height, not the fixed 72 px used today (it would overshoot
  50 px tabs).
- **Scroll return:** its 56 px row-height fallback is only used before a row is measured; it stays, noted in the
  code.

| Element | Today (`k = 0`) | Compact (`k = 1`) |
| --- | --- | --- |
| Page side padding | 16 | 14 |
| Top bar (`.pbar`) | 68 | 52 |
| Bottom tabs | 56, icons 22, labels 11 | 50, icons 20, labels 11 (fixed) |
| Mini bar | 64, thumb 64×36 | 54, thumb 56×32 |
| Section heading (Home `h2`, box title) | 22 | 18 |
| Gap between Home sections | 26 | 18 |
| Home tile | 150, title 21, count 13 | 132, title 17, count 12 |
| Home Recent cards | 56 tall, text 14 | 46 tall, text 12.5 |
| Artist circles (Home) | 96 | 80 |
| Song row: thumb | 96×54 | 80×45 |
| Song row: title / second line | 16 / 14 | 14 / 12 |
| Song row: vertical padding | 8 | 5 |
| Chips (drawn; tap area 44) | 44, text 15 | 32, text 13 |
| Action buttons (Play all, Shuffle) | 48, text 15 | 38, text 14 |
| Box header padding (vertical × horizontal) | 14 × 12 | 12 × 12 |
| Title band (artist, album pages) `h1`/`h2` | 24, thumb 112×63, avatar 56 | 20, thumb 96×54, avatar 48 |
| Player title / credits | 22 / 14 | 17 / 12.5 |
| Player transport (portrait) | 52 + 64 solid, icons 26 | 44 + 54 solid, icons 22 |
| Up next heading | 14 | 13 |
| Menus (⋯) rows | 48 | 44 |
| More sheet rows | 60 | 48 (§9) |

## 4. Context touches (user liked these on the canvas)

1. **Portrait player: the list's name becomes a chip under the song.** `#pInfo` gains a chip showing the queue's
   name (`Years · 2024 · Romantic`).
   - **Colour:** worked out from the queue's source (`Q.recipe`), not from `Q.color`. `Q.color` cannot tell a mixed
     queue: it is always set (missing colours default to the accent, Daily Mix uses the accent, pages use their own
     tints). Rule: when the recipe names one mood (its `mood` is a single published or tag mood, or a Home tile whose
     key is one mood), the chip takes that mood's colour; every other queue takes the neutral grey (`--neutral`):
     Daily Mix, History, search, Favorites with all moods, any page with mood "all", and a restored queue with no
     recipe. A new variable carries it; `--qc` keeps following the playing song's mood for the scrubber and the rest
     of the player (user, 2026-12-07), so the chip does not change colour on each song.
   - **Tap:** Go to list (`dashboard-player-polish.md` §4.6), with everything that action does today: the player
     minimises to the mini bar, playback continues, the list's page opens at the playing song, and Back follows the
     phone navigation contract (`dashboard-mobile.md` §3.2).
   - **No source list** (a queue without a recipe, such as an old saved queue): the chip shows the name as a plain
     label, not a button, as the Up next line does today.
2. **Landscape player:** `#pChipTop` keeps its action, opening the queue list over the video, so the queue stays
   reachable in landscape. Its colour follows the rule above, and its height goes from 40 to 44 px (today it is under
   the tap rule).
3. **The list heading under the portrait player reads "Up next"**, with the position on the right (`1 / 100`). The
   queue name no longer repeats there, since the chip above shows it.
4. **App-wide:** the mood word in box titles ("Place · year · mood", the `no-page-titles` exceptions: Years, Albums,
   Eras, Home rows) takes its mood colour, as on the `List` board. The mini bar's second line stays the film name.

## 5. Build order

The context touches need no sizes, so they ship first while the sizing gets its device check. Within the sizing,
chunk 2 changes most pages at once because they share the shell, rows, box header, chips and buttons.

| Chunk | What changes | Pages it reaches |
| --- | --- | --- |
| 1 | Context touches (§4): portrait chip with its colour rule and Go to list, landscape chip colour and 44 px height, "Up next", mood-coloured box titles | Player, every box title |
| 2 | `PHONE SIZES` block and `--ph-k`; top bar, tabs, mini bar, song rows (every grid's phone form, including the shared 720/1000 px blocks), box headers, chips with reserved hit room, action buttons, title bands, menus, More sheet, chart badges to 11 px; drag-to-minimise reads the tab height | Mixer, Albums and album pages, Years, Artists' pages, Charts, History (and its week strip), Favorites, Daily Mix, search results, Health |
| 3 | Home: tiles, Recent cards, artist circles, section gaps, peek stickers scaled with the box header; Artists bubbles read their sizes from the block | Home, Artists |
| 4 | Player sizes, portrait and landscape | Player |
| 5 | Device pass on both phones, then the knob and overrides adjusted (§6) | All |

Chunk 2 ends with a search for px font sizes, heights, widths and grid columns that still apply on a phone (in
`body.phone` rules, the shared 720/1000 px blocks and inherited base rules); each one is moved onto a variable or
listed as fixed in §3.

## 6. Verification

- Screenshots before and after for every page at 390×844 and 360×780 (portrait) and 844×390 (landscape player), in
  Hindi and Telugu: no clipped or overlapping text, longest titles ellipsize.
- **Tap targets, by hit test, not by box size** (a box measurement misses `::after` hit boxes): a script probes,
  through `document.elementFromPoint`, a grid of points across a 44×44 square centred on each visible button, link and
  chip, edges included. Each hit is resolved to its owning control (`closest()` over buttons, links, inputs and
  `[role]` controls), since a probe usually returns the control's text, icon or SVG path; it passes when that is the
  control under test. It fails on a point owned by a neighbour (overlap) or by no control (clipped). Points outside
  the viewport, or outside a scrolling strip's visible area, are skipped. It runs on chip strips, action rows, the
  mini bar, tabs and menus.
- **Hit testing is not activation.** Separate touch checks (Playwright with touch emulation) tap a chip and an
  icon-only button at their edges and confirm the action runs, and confirm press-and-hold on a row and drag to
  minimise still work.
- The knob works end to end against a **baseline captured after chunk 1 with the fixed changes in** (§3): `--ph-k: 0`
  matches that baseline, `1` matches the table, `0.5` lands between.
- Count songs above the mini bar on a list page and under the video in the player, after the hit room is reserved.
- Player chip: tap goes to the list's page with playback uninterrupted, then Back as §3.2; a queue without a recipe
  shows a plain label; landscape chip still opens the queue list; the chip keeps its colour across songs of
  different moods. Colour cases: a one-mood list (Years · 2024 · Romantic) shows the mood colour; Daily Mix,
  Favorites with all moods, History, search and an older restored queue show grey.
- Scroll return (`dashboard-scroll-return.md`), the URL routes (ADR-028), drag to minimise (tabs slide exactly off
  screen) and the press-and-hold row menu still work.
- **Owner device pass** on both phones: readability at arm's length, especially Telugu second lines at 12 px.

## 7. Risks and open points

- **Too small on a real phone.** `--ph-k: 0.5` or a few overrides fix it without code.
- **Phone text-size settings.** Large system text multiplies these sizes; check one phone with it raised.
- **Peek stickers and bubbles** are drawn at fixed sizes; chunk 3 sizes them deliberately, not by a blind scale.
- **Mood chart year labels** (Charts, Mood through the years) are 10 px from the shared `max-width: 1000px` rule, under
  the 11 px short-label floor. Not changed: at phone width the columns are about 15 px wide, so 11 px would collide.
  Open for the device pass.
- Docs to update when built: `dashboard-mobile.md` (§3.1, §3.3, §3.6 point here), `dashboard-player.md` (§4), and the
  decision entry in `docs/07-decisions.md`.

## 8. Review changes (2026-12-08)

Two agent reviews, checked against the dashboard source and accepted:

- The multiplier knob (`--ph-scale`) could not produce the table (68 → 52 is 0.76, not 0.85) without cutting items off
  the knob; replaced by `--ph-k`, which slides between today and the table (§3).
- The player chip: queue colour instead of `--qc`, which follows the song; landscape chip keeps opening the queue;
  no-recipe and Go to list behaviour stated (§4).
- Tap areas checked by hit testing with room reserved, not by measuring boxes (§2.3, §6).
- Tab labels and chart badges were under the text floor; short labels get an 11 px floor (§2.4).
- Sizes outside `body.phone` rules and sizes set in script are covered (§3); context touches ship first (§5).
- Second round: chip colour from the queue's recipe, since `Q.color` is always set (§4.1); `--ph-k: 0` defined as
  today's scalable sizes with fixed changes kept, and the comparison baseline taken after chunk 1 (§3, §6); hit test
  resolves probes to the owning control and skips off-screen points, plus separate activation checks (§6); tap
  areas extend in whichever direction is short (§2.3); landscape chip to 44 px; box header padding spelled out.

## 9. Build notes (2026-12-08)

Built in `engine/src/music/dashboard.html`, chunks 1–4 in one pass. Not yet committed.

**Context touches (chunk 1).** The portrait player shows the queue's name as a chip under the song, coloured by the
queue's recipe (`queueTone`: one mood or one JioSaavn tag → its colour; Daily Mix, History, search, Any mood, a Home
"any" row, the This year list and a queue without a recipe → `--neutral`), carried by `--lc` on `#player`; `--qc` still
follows the song. A tap runs Go to list, which now closes an open player first (the song plays on in the mini bar). A
queue without a recipe shows the name as a plain grey label. The landscape chip keeps opening the queue, takes `--lc` and
is 44 px tall. The portrait queue heading reads "Up next" with `1 / 37` on the right (the landscape list keeps the queue's
name). Box titles end in the mood or tag name in its colour on every layout: Years, Eras, Home rows (`titleBand`'s
`mood`); Albums titles carry no mood.

**Sizes (chunks 2–4).** One `PHONE SIZES: edit here` block on `body.phone`, right after `:root`, holds `--ph-k` and 38
size variables, each "today − (today − compact) × k" with its floor in `max()`. Every phone rule in the table reads
them; the shared 720/1000 px grid columns never reach a phone because every phone row has its own grid. Script: the
Artists bubbles read `--ph-bub-r` (largest radius, 110 → 96) and `--ph-bub-gap` at each layout (the web keeps 110 and
0.35 as fallbacks, and the packing cache keys on both); drag to minimise slides the tabs by their measured height; the
56 px scroll-return fallback stays, noted.

**Deviations from the table, for the owner:**
- **More sheet rows 60 → 48**, not 44: the table's "today 48" was the menu's height; the sheet rows are 60 with a 40 px
  icon, which 44 would crowd. One line (`--ph-sheet-row`) moves it.
- **Tab labels** were 12 px in code (the table said 11); they are now the fixed 11.
- **Box titles** are the title band (24 → 20) on every list box, not only artist and album pages; "Section heading 22 →
  18" is Home's section headings.
- **Eras tile title** follows the tile title plus 5 px (26 → 22); **peek stickers** 130 → 112 wide; **mini bar heart**
  drawn 40, tapped 44.
- **Round controls** (language switch, mini bar heart and transport, player heart) get the same square 44 px tap box as
  the chips: browsers do not hit-test the corners of a circle, so the corner probes of §6 missed them.
- **Language switch** buttons are drawn at the Play row's height (`--ph-btn`, 48 → 38; tapped at 44), so the pill
  (44 at compact) fits the 52 px top bar. At 44 px drawn, its top edge touched the top of the screen (2026-12-09).

**Fixed, not on the knob** (the chunk 2 sweep): page `h1` (screen readers only), title band and Play row meta (14),
Home section meta (14), album tile title and count (16 / 12), artist circle count (12), Eras tile stickers (72 × 40),
tile icons (18), chart movement badge (20 tall, 11 px) and milestone badge (26 tall, 13 px), scrubber times (13), the
landscape list title (14) and position (13), and the landscape player (title 19, transport 56 / 68 with 28 px icons,
queue thumbnails 112 × 63). Mood chart years: §7.

**Verified** (Playwright, Chromium with touch emulation, against the running dashboard):
- ✓ Screenshots at 390 × 844 and 360 × 780 (Home, Mixer, Years in Hindi and Telugu, Albums, Artists, Charts, History)
  and the player at 390 × 844 and 844 × 390: no clipping or overlap; long titles ellipsize.
- ✓ Knob: `--ph-k: 0` gives today's sizes (chip 44, Play 48, thumbnail 96 × 54, top bar 68, tabs 56), `1` the table
  (32, 38, 80 × 45, 52, 50), `0.5` halfway (38, 43, 88 × 50, 60, 53); `1.2` holds every floor (80 × 45, 14 / 12 px).
- ✓ Songs in view: Years · 2024 · Romantic shows 8 rows above the 54 px mini bar (about 5 before); the portrait player
  shows 7 queue rows under the video.
- ✓ Hit test (§6) passes on chip strips, the Play row, mini bar, tabs, language switch, More sheet, ⋯ menu and the
  player's details, at `k` 1 and 0.5; points under an open overlay are skipped.
- ✓ Activation: a chip tapped 5 px above its drawn edge and Shuffle tapped beside its drawn edge both act; press and
  hold opens the row menu; the drag measures 50 px tabs.
- ✓ Chip: tap → player minimises, mini bar shows, Years page opens at the playing song; colour cases as §6 (one mood
  pink, Daily Mix grey while `--qc` changes song to song; no recipe → plain label); landscape chip 44 px in the queue
  colour.
- ✓ Desktop (1440 × 900) keeps its sizes; no `--ph-*` variable exists off phones.
- ○ Owner device pass on both phones (§6 last point), including raised system text size.
- ⚠ The test runs started two real queues, which added "2024 · Romantic" and "2020s · Romantic" to Hindi Recent.
