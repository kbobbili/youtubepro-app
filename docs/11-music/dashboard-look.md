# Music dashboard: brand sizing, type and grouped layout — plan

Status: **built 2026-12-05** (`engine/src/music/dashboard.html`). The user approved the direction on the canvas: brand
sizing, type, the search hint, grouped boxes with no group labels and the mood-tinted card header. Verified in Chrome
at 1440, 1280, 1100 and 800 px and in phone emulation (393 × 852); build notes and the two deviations: §8. Builds on `dashboard-redesign.md`, `dashboard-mobile.md`, `dashboard-remote.md`,
`charts-health.md` and `chart-playlists.md`. Behaviour, data, focus order and the pipeline do not change: this is a
visual pass over `engine/src/music/dashboard.html`.

**Design canvas (source of truth for the look):** "Music catalog dashboard redesign",
https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud (private to the user), two rows at the bottom:

Row **"Branding proposal: icon and title size, type, search hint"**

| Board | Shows |
|---|---|
| `BrandIcon` | The current icon and "Media Center" title, now vs proposed sizes: web menu (pinned, collapsed), phone top bar |
| `BrandType` | Inter → Figtree body, Space Grotesk headings one step larger; the full size table (web, phone, TV) |
| `BrandWebTop` | Web menu and search, now vs proposed; search hint "Songs, films, artists" |
| `BrandMobile` | Mobile Listen with the branding and type applied (before grouping) |

Row **"Grouping across the app: choose panel, then a selection card"**

| Board | Shows |
|---|---|
| `GroupSystem` | The two containers, the rules, and how each page maps onto them |
| `GroupPanels` | Listen, grouped (desktop): Recent unboxed, choose panel (moods + charts), tinted selection card |
| `GroupYear` | Year, grouped: ◀ 2012 ▶ and mood chips in the panel; title, Play and ranked rows in the card |
| `GroupArtist` | Artist, grouped: identity, mood and year chips in the panel; title, Play and rows in the card |
| `GroupMobile` | Mobile Listen, grouped, no labels |
| `GroupYearsMap` | Years map in one plain card |
| `GroupArtists` | Artists: role switch in the panel, ranked artists in a plain card |
| `GroupCharts` | Charts: a card per chart, header in the chart's colour; Artists on top neutral |
| `GroupHealth` | Health: summary, Problems and pipeline cards, header tinted by status (green OK, amber needs you) |
| `ListenTopIdeas` | Reference only: four ways to treat the Listen top section. B (no labels) is the one taken |

Search and the Player queue follow the same system (§3.4) but have no board.

Where the canvas and this plan differ, this plan wins. Two known differences: `GroupSystem` still draws a label-like
caption in its diagram, and `BrandMobile` predates grouping. The canvas uses sample songs and view counts.

## 1. Problem

- **Brand.** The icon (22 px) and the "Media Center" title (17–18 px at weight 600) are body-sized, so the brand reads
  like a menu item, on the web and on phones.
- **Type.** Inter at 14 px is neutral and small for a listening app seen from a sofa or at arm's length.
- **Search hint.** The web says "Search every Hindi song, film or singer" and the phone says "Songs, films, singers".
  Search already matches singers, music directors and lyricists, so "singers" is too narrow.
- **No grouping.** Every control sits on the page ground, split only by hairlines. On the web, grey capital labels in
  a left column (RECENT, MOODS, CHARTS, YEARS, MOOD) read like form labels and push every row 64 px right.

## 2. Decisions (from the canvas review)

1. **Keep the icon and title as they are; size them up.** Same TV-and-play glyph, same Space Grotesk wordmark. No
   new icon (the user turned down new icon directions).
2. **Figtree for body text, Space Grotesk for headings**, one step larger throughout (§3.2).
3. **One search hint everywhere: "Songs, films, artists".**
4. **Two containers on every song page**, in the order the remote already uses: choose → narrow → play → list.
   - **Choose panel:** a raised box holding what to play (moods and charts, a year, an artist).
   - **Selection card:** one box holding the narrowing chips, the title with Play and Shuffle, and the song list.
5. **The card header takes the colour of what it holds.** The user explicitly likes this. Romantic is pink, Party
   amber, Soulful blue, This Year and New hits green, other charts coral; "All moods" and lists with no colour
   (Years map, Artists) are neutral; Health headers show status (green OK, amber needs you).
6. **No group labels on web or phone.** Recent, Moods, Charts, Years and Mood labels go; the boxes, tile colours and
   chart icons do the grouping.
7. **Recent stays unboxed**, on the page ground under search.

## 3. Design

### 3.1 Brand

| | Now | Proposed |
|---|---|---|
| Icon, web menu (pinned and collapsed) | 22 px | 28 px |
| Icon, phone top bar | 22 px | 26 px |
| Title, web menu | 600 17 px | 700 22 px, −0.02 em |
| Title, phone top bar | 600 18 px | 700 21 px, −0.02 em |
| Phone top bar height | 52 px | 60 px |

The icon stays the same SVG (stroke 2 in a 24 viewBox); only the rendered size changes. In the collapsed 72 px menu the
icon is centred.

### 3.2 Type

Body face Figtree (400/500/600), headings Space Grotesk (600/700), Hindi and Telugu glyphs stay Noto Sans Devanagari /
Telugu. Inter goes everywhere, including `kbd`, the small stepper and the tab labels.

| Role | Now, web / phone | Proposed, web / phone | Proposed, TV |
|---|---|---|---|
| Brand title | 17 / 18 | 22 / 21, 700 | 24 |
| Page title | 32 / 24 | 40 / 30 | 44 |
| Section and action heading | 26 / 20 (phone 19) | 30 / 22 | 32 |
| Mood tile label | 18 / 15 | 20 / 17 | 22 |
| Song title in a row | 14 / 15 | 16 / 16 | 20 |
| Film, singers, meta | 13 / 13 | 14 / 14 | 17 |
| Buttons, chips, body | 14 | 15 / 15 | 18 |
| Column heads, small labels | 12, capitals | 13, sentence case | 15 |
| Tab labels (phone) | 11 | 12 | — |

The TV column is for the React Native TV app (`docs/12-tv-app/plan.md`) and is recorded here so both clients share one
scale; it is not part of this build.

### 3.3 Containers

| | Surface | Border | Radius (web / phone) | Padding |
|---|---|---|---|---|
| Choose panel | `#14161B` | 1 px `#23252D` | 20 / 18 | 18 px (12 px on phones) |
| Tiles inside the panel | `#1A1C22` | 1 px `#2A2D36` | 14 / 12 | — |
| Card header | mood colour about 10 % over the ground | about 30 % of the mood colour | 20 / 18 (shared with the card) | 16–22 px |
| Card body (rows) | `#121318` | — | — | rows keep their padding |

- The header colour comes from one CSS variable on the card, so changing mood recolours it with no new markup. Use
  `color-mix()`; the values on the canvas (Romantic header `#251921`, border `#4A2A38`) are the target.
- One level of nesting at most: no box inside a tile inside a panel.
- The hairlines that separate the narrowing bar and the action row today go: the card replaces them.
- On phones both containers sit 12 px from the screen edge. Rows inside the card keep the 96 × 54 layout.

### 3.4 Page by page

> Superseded (built 2026-12-07): every list now sits in one box with title → filters → Play inside the header, no
> second title, and chips in place of the segmented switches. `dashboard-list-box.md` is the page-by-page spec for
> Charts, Years, Albums, Album, Artists, Artist, Mixer, Search, Favorites, Daily Mix, Era and Home's lists; the rows
> below stand only for the Player and Health.

| Page | Choose panel | Selection card |
|---|---|---|
| Listen | Moods (4 tiles) and charts (2–3 tiles) | Years chips (Biggest only, for charts) → title, Play, Shuffle → rows |
| Year | ◀ 2012 ▶ and mood chips | Title, Play → ranked rows with the Top N cut |
| Artist | Avatar, name, role, totals and mood chips | Years chips → title, Play → rows |
| Artists | Singers / Music directors switch | The ranked artist rows, neutral header |
| Charts | — | One card per chart (Trending, New hits, Biggest, Year in songs), header in the chart's colour (New hits green like This Year, the others coral) holding the title, meta, Play; Artists on top and Mood through the years in neutral cards |
| Search | — | The artist card stays as it is; mood and years chips, title and Play in a card tinted with the chosen mood |
| Years map | — | The map sits in a plain card |
| Player | — | The queue list in a card; the video stays edge to edge |
| Health | — | Summary, Problems and pipeline cards on the same surface, border and radius; header tinted by status: green OK, amber needs you |

**Listen panel layout.** Moods and charts share one row, split by a hairline, when there are two chart tiles and the
window is at least 1100 px wide (`GroupPanels`). When "Trending this week" also shows (three chart tiles), or the window
is narrower, the charts wrap to a second row inside the same panel. On phones: moods 2 × 2, charts below, as today.

**Tile text.** Mood and chart tiles on the web show the name with the count beneath ("264 songs"), as on `GroupPanels`,
so narrower tiles still fit "Biggest of all time".

## 4. What stays the same

- **Remote (D-pad) focus order:** choice (tile / ◀ year ▶ / artist) → Mood → Years → Play · Shuffle → rows. Years stays
  above the title so Play is still directly above the first row. Back still steps row → action row → menu. The panel and
  card are visual wrappers; `data-band` order in the DOM does not change.
- **Phone structure:** bottom tabs, mini bar, player, More sheet, sticky bar (`dashboard-mobile.md`).
- **Data and behaviour:** lists, counts, playback, Recent, search matching, URLs.
- **No explainer text** in the UI (user preference): no helper sentences are added; labels are removed, not replaced.

## 5. Build steps

1. **Type and brand.** Add Figtree to the font link; set the body to Figtree 15 px; replace remaining Inter uses; apply
   the sizes in §3.1–3.2 (desktop rules and the `body.phone` overrides); sentence-case `.rhead`.
2. **Search hint.** One string, "Songs, films, artists", for every width.
3. **Container styles.** Add `.cpanel` and `.selcard` (header and body) per §3.3, with the mood colour passed as a CSS
   variable; drop the hairlines on `.narrow` and `.actrow` inside a card.
4. **Labels.** Remove the `.nlab` labels from Recent, the tile bands and `narrowBar` (keep accessible names on the
   groups through `aria-label`).
5. **Listen.** Wrap the tile bands in the panel (split row or wrapped, §3.4) and the narrowing bar, action row and rows
   in the card.
6. **Year, Artist, Search.** Same wrapping as §3.4; Year and Artist move mood chips into the panel.
7. **Charts, Artists, Years map, Player queue, Health.** Card per section as in §3.4.
8. **Docs.** Update `dashboard-redesign.md`, `dashboard-mobile.md` and `dashboard-remote.md` where they describe labels,
   type or the action-row hairlines; record the decision in `docs/07-decisions.md`.

Steps 1–2 can ship on their own; steps 3–7 change the look of every page and should land together.

## 6. Verification

- Desktop at 1440, 1100 and 800 px; Chrome device emulation at 393 × 852 portrait and landscape.
- Each mood, each chart (with and without Trending), All moods, and a custom year range: header colour and panel
  layout correct, nothing wraps awkwardly or truncates "Biggest of all time".
- Keyboard and D-pad walk on Listen, Year and Artist: focus order and Back match §4; focus rings visible on the tinted
  header.
- Contrast: card header text and chips at least 4.5:1 on every mood tint (Party amber and This Year green are the risk).
- Hindi and Telugu: Devanagari and Telugu song titles still render in Noto beside Figtree.

## 7. Open questions (resolved during the build)

- **Contrast on light tints — resolved.** Secondary text (`#A3A7B2`) is at least 6.7:1 on every header tint (This Year
  6.7, Party 6.8, Romantic 7.0, Soulful 6.9, coral 7.0, neutral 7.1, Health green 6.8); links 7.9 or more. No tint was
  lowered. The dim grey (`#7D8290`) is about 4.3:1 on the tints, so the one place it sat in a header (the "to" of the
  From – to steppers) uses the secondary grey instead.
- **Health on phones — resolved.** Health cards take the same 12 px phone inset and 18 px radius as the other cards.

## 8. Build notes (2026-12-05)

- **Fonts.** Figtree (400–700) replaces Inter everywhere, including `kbd`, the small stepper and the phone tabs; Space
  Grotesk gains 700 for the page title and the brand. Both font stacks list Noto Sans Devanagari and Noto Sans Telugu
  after the Latin face, so Hindi and Telugu glyphs render in Noto. Column heads and small labels (`.rhead`, the Years map
  heads, `.role`, Health `h4`, the row menu and Now playing captions) are 13 px sentence case.
- **Containers.** `.cpanel` (choose panel) and `.selcard` (`.schead` header, `.scbody` rows) in the page; one
  `selCard(color, head, body)` helper builds every card; `null` colour means neutral (`--neutral` `#8A8F9C`). The header
  is `color-mix(in srgb, var(--c) 10%, var(--bg))` with a 26 % border, which gives the canvas's Romantic `#251921` and
  about `#4A2A38`. The whole card carries the tinted border; the body is `#121318`.
- **Labels.** `.nlab` is gone. The tile bands keep their `aria-label`s; each chip row is a `role="group"` named Mood or
  Years; Recent is a group named Recent.
- **Pages.** As §3.4. Artist keeps the whole narrowing bar (Mood and Years) in the panel with its identity; the card holds the title, Play and rows. The Artists page title is
  the page `h1`, the panel holds the role switch, and the card header names the role and count. On Charts every section
  is a card (`data-sec` moved onto it); Biggest's and Year in songs' headings, year chips and stepper sit in the header.
  Health cards, Problems (amber) and the per-language pipeline cards (neutral) share the card surface. The player's
  queue list is a card on desktop; on phones it stays edge to edge.
- **Tiles.** Web tiles show the name with "264 songs" beneath; chart names may wrap to two lines. Phones keep the count
  beside the name (number only), as before.
- **Deviation 1: split-row threshold.** One moods + charts row needs about 1080 px of panel (a window of about 1270 px
  with the menu collapsed), not a 1100 px window: at 1100 the mood names truncated ("This …", "Rom…"). It is a container
  query on the panel, so pinning the menu narrows it correctly. Below that, the charts wrap to a second row.
- **Deviation 2: dim text in headers** (above, under contrast).
- **Unchanged:** `data-band` order, focus keys, the sticky bar (it still watches the single `.actrow`), data and
  behaviour. The D-pad walk was checked on Listen (tile → Years → Play → rows; Back row → Play → menu), Year (◀ → Mood
  → Play → rows) and Artist (Mood → Years → Play → rows). `pnpm typecheck` and the dashboard tests pass. Not checked:
  a real TV remote and a real phone.
