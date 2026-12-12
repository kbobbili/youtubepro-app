# P4c — Shared components: the work

**Status:** slices 0–9 built 2026-12-12 on `muzic-perf-p4c` (see Built at the end); the end capture compared clean
apart from capture timing and live Health data. **In production 2026-12-12** (owner approved the restart). The note
Moviez starts from is §14. Proposed 2026-12-12; revised the same day after three rounds of review (§13). Phase P4c of
`performance-optimizations.md` (§2 P4c); framework-free per ADR-035. Comes after P4b (tokens and size blocks, in
production 2026-12-12); P6 (the TV) and Moviez build on it. Both reviews support the three recommendations in §9; the
owner confirms them before slice 0.

**Goal:** the parts every Muzic page is drawn from (box, list row, tile, chip, menu and sheet) live in one folder of
small modules, read tokens only, and write the markup the D-pad relies on. Every Muzic page is drawn from them.
**Nothing changes on screen for web, phone or TV**, proven with P4b's before/after capture, extended first to cover
every row the work touches (§7.1). Moviez starts from this folder and a short note of each component's inputs (§8).

## 0. Starting in a new session

- **Read:** this file, then `performance-optimizations.md` §2 P4c, ADR-035, `p4b-tokens-sizes.md` §2, §7 and §13
  ("Capture set-up, for P4c"), `dashboard-remote.md` (the D-pad), `dashboard-list-box.md` (the box), and CLAUDE.md's
  "Keep it simple".
- **Work on the dev server only:** `pnpm music dev --invite owner` (4174). Never restart production (4173) without
  asking the owner (slice 9).
- **Capture tool:** `engine/scripts/page-check.mjs --session --capture --compare`, set up as `p4b-tokens-sizes.md` §13
  says. Playwright stays a tool outside the repo.
- **Branch:** `muzic-perf-p4c` (branched from `muzic-perf-p0`, as P4b isn't merged into `main`); slices 0–3 are on it.
  One commit per slice step (§10).
- **Picking up after slice 3:** read §0.1 (pace) and Built (end of this file) first; continue at slice 4. The capture
  to compare against at the end is a fresh one of the slice 3 commit (`297c2cd`): take it before slice 4's first edit.
  The capture needs a dev owner session file (`p4b-tokens-sizes.md` §13), kept outside the repo.
- **Mark progress** in `performance-optimizations.md`'s table (P4c ◐ when slice 0 starts, ✓ at exit) and add a
  "Built" section here at the end, as P4b's §13 does.
- **Stop and ask the owner** if the end capture can't reach an empty diff without a visible change, or if anything here turns
  out wrong against the code. Don't widen the scope to get past it.

### 0.1 Working pace (owner, 2026-12-12)

Slices 0–2 and 3a were each proven step by step, and the plan was taking longer than building the app. So, for
everything after slice 3a:

- **One proof at the end of the whole plan.** The "nothing changed" capture at all 7 viewports runs once, in slice 9,
  not after every step or slice. If it shows a difference, the per-step commits say where to look. This replaces the
  per-step rule in §7.1 and §10.
- **Bigger steps.** Do a slice's callers in one pass (as 3b–3g were), not one caller group per round.
- **Still per slice:** the component tests (`music-ui`, `music-page-modules`, `music-page-assets`,
  `music-css-tokens`) and a commit per step. **No stop between slices:** run slices 4–8 straight through, then slice 9's
  one full test, then stop and report to the owner. Stop earlier only for what §0 lists (a plan that turns out wrong
  against the code).
- **Still careful where it matters:** the cascade check of §5.1 (which later rules match an element before a rule
  moves earlier) is done when moving rules, since a capture at the end is a poor place to find which move broke what.
- **The capture tool, faster:** every viewport runs at once, screenshots only with `--shots`, a wait for the player's
  synopsis, and Health's live table rows ignored. A capture takes about 3 minutes.
- **The full engine test suite** runs in slice 9 (it has timing tests that fail without P4c; see P4b).

## 1. Where things stand after P4b

The pieces already exist, scattered and copied. P4c is mostly **gathering and standardising**, not inventing.

| Part | Today |
|---|---|
| Box | `selCard()` (box), `titleBand()` (first band), `playRow()` (Play, Shuffle), `peek()`/`peekAt()` (stickers), all in `lists.js` (372 lines that also hold list data, scope, recipes and row loading) |
| Chips | `chip()`, `chipRow()`, `CHIP_DIV`, `favFilter()`, the steppers and `narrowBar()` in `lists.js`; `mixer.js` writes its own chip markup by hand |
| List rows | **16 hand-written row templates** that share one skeleton: `listenRow` (`lists.js`), the Album page's own copy of it and the Albums list row (`albums.js`), Search ×3 (song, artist, album), Charts ×5 (Top 25, Milestones, Top 10 albums, chart, Artists on top), Artists, History, Favorites and Daily Mix (`home.js`), the player's queue (`player.js`) |
| Row grids | One `g-*` class per template with its own `grid-template-columns` in fixed px, repeated at two narrower widths and again for `body.phone`. `.g-years` is dead (the Years page is gone, ADR-030) |
| Tiles | Home builds four tile kinds inline in `renderHome()`: list tile (`htile`), chart tile (a copy of it), era tile, album tile; plus artist circles (`hart`), Recent cards (`rcard`), section header (`hsh`) and the row scroll arrows (`HSCROLL`) |
| Menu and sheet | `menu.js` (the ⋯ menu, the mood menu); `remote.js` moves through an open menu and closes it on Back; `layout.js` owns the More sheet, its phone history layer, and unlocks scrolling on close only when the player is not open |
| Player, rail, tabs | One instance each, static markup in `dashboard.html` with ids that `player.js`, `player-phone.js` and `layout.js` drive |
| Fixed px in CSS | 1,577 (base 22, shell 147, pages 296, home-people 472, phone 267, player 373), ratcheted by `music-css-tokens.test.ts` |
| Icons | ⋯, play and shuffle have one copy each in `util.js`; chevrons are written twice (`lists.js`, `home.js`) and the heart path once in `favorites.js` plus four times in the shell markup |
| Events | One delegated click handler (`events.js`) acts on `data-*` attributes; pages attach almost nothing themselves. This stays |
| `util.js` | `esc`, `thumbUrl` and formatting, but also Muzic's palette (`MOODC`, `PAGEC`, `TAGS`) and the `$` DOM lookup |

**Focus works mostly from markup.** `remote.js` finds controls, rows and bands from attributes, so a component that
writes the right attributes gets D-pad movement inside a page for free. What remains app code is the page-level
navigation: each page's first focus, Home's band jumps, Back. That stays Muzic's in P4c (§4).

## 2. The target

```text
tokens.css · sizes.css           values and the three size blocks (P4b)
        │
        ▼
ui/                              shared by Muzic and Moviez; imports only ui/
  html.js                        esc, thumbUrl (util.js re-exports them)
  icons.js                       heart, chevrons, ⋯, play, shuffle, check
  box.js      + box.css          box, title band, action row, peek slot
  chip.js     + chip.css         chip, chip row, divider, stepper
  row.js      + row.css          list row, list with its header, group heading
  tile.js     + tile.css         tile, tile row, section header, scroll arrows
  menu.js     + menu.css         menu markup and placement, sheet open/close
        │
        ▼
Muzic                            songs, moods, favorites, queues, navigation
  lists.js, favorites.js         song row = ui/row + favBtn + moodCell; narrowBar = ui/chip rows
  remote.js, layout.js, menu.js  D-pad, history layers, player-aware decisions
  pages/*.js, pages.css, phone.css …
```

**Three rules make it shareable:**
1. **A component is a function from plain data to HTML text**, the page's existing pattern: every value through
   `esc()`, no listeners attached, no state kept. Behaviour stays in the delegated handlers, keyed on the `data-*`
   attributes the caller passes. Where a component needs wiring (a tile row's scroll arrows, a sheet's open and close),
   it exports a function the caller runs, taking what it needs as arguments and callbacks.
2. **`ui/` imports only `ui/`.** The same kind of rule `core/` already has (it imports nothing), and as easy to check.
   `esc` and `thumbUrl` move into `ui/html.js`; `util.js` re-exports them, so no other import changes. Allowing
   `util.js` itself would let Muzic's palette and `$` into the folder through a permitted import. Muzic's specifics
   come in as arguments (a colour, extra cells, the heart's HTML).
3. **A component's CSS reads tokens only.** Its stylesheet starts at zero in the token check (P4b §6: a new file has
   no stored count), so it can't hold a literal. Sizes it needs that no token names yet become role tokens in
   `tokens.css`, set for the phone in PHONE SIZES where the phone changes them.

**What stays as it is:** the player, the rail and the tabs are one instance each, drawn once in the shell and driven
by id. They don't become render functions (§9, decision 1). P4c moves their base styles onto tokens (slice 7) and
leaves the code alone.

## 3. The components and their inputs

The inputs below are the starting contract; slice notes may refine them. Names describe the role, never the screen.

### 3.1 Box (`ui/box.js`)

| Function | Inputs | Replaces |
|---|---|---|
| `box(o)` | `color` (or none: neutral), `head` (HTML), `body` (HTML), `peek` (HTML), `plain`, `cls`, `sec` (the box's key for D-pad and charts), `label` | `selCard()` |
| `titleBand(o)` | `t`, `tag` (`h1`/`h2`), `color`, `icon`, `meta`, `accent` (`{ t, c }`: a coloured last part, today the mood); or an identity: `pic`, `role`, `sub`, `wide` (album picture) | `titleBand()` |
| `actionRow(o)` | `primary` (`{ label, icon, attrs }`), `secondary` (same), `meta` (HTML) | `playRow()`, which becomes a two-line Muzic wrapper |
| `peek(svgBody, at)` | the sticker's SVG body, placement (`top`, `lift`) | `peekAt()`; the sticker drawings (`PEEK`) stay Muzic's |

### 3.2 Chips (`ui/chip.js`)

| Function | Inputs | Replaces |
|---|---|---|
| `chip(o)` | `attrs` (the data attribute and value), `on`, `label`, `count`, `dot` (a colour), `icon`, `dashed`, `open`, `disabled` | `chip()`, `favFilter()`'s markup, Mixer's hand-written chips |
| `chipRow(label, html)` and `chipRows([[label, html], …])` | the group label for screen readers, the chips | `chipRow()` and the wrapper inside `narrowBar()` |
| `divider()` | — | `CHIP_DIV` |
| `stepper(o)` | `label`, `value`, `prev`/`next` (attributes, or none at the end), their labels, `fk`, `small` | the private `stepper()` |

`narrowBar()` (mood and years rows with counts) stays in Muzic: it knows moods and eras. It assembles `chip()` and
`chipRows()`.

### 3.3 List row (`ui/row.js`): the main piece

Every row today is the same skeleton with different cells:

```text
[lead] [pic] [title + sub] [credit] [cells …] [fav] [more]
  #       thumbnail  song or name    singers   mood, views,   ♥     ⋯
  rank    avatar     film · year     music     weeks, added…
  time
  badge
```

| Function | Inputs |
|---|---|
| `row(o)` | `grid` (the variant name, §5.2), `key` (the row's identity: `{ v }`, `{ album }`, `{ artist, role }`, `{ qi }`, or `{ fk }`), `attrs` (other row data, such as `data-i`), `color` (`--c`), `lead` (HTML or text), `pic` (`{ video }`, `{ initials, ring }`, or HTML), `title` (text, always escaped) or `titleHtml` (already escaped, only for search highlighting, §12), `titleAttrs` (on the row's one focus stop), `sub` (HTML), `credit` (HTML), `cells` (array of `{ cls, html }`), `fav` (HTML), `more` (attrs, or none), `state` (`past`, `on`) |
| `rowList(grid, headCells, body, o)` | the list container (`rows`) with its column header (`rhead`). `headCells` is optional (Search, History and Milestones have no header); cells are `{ label, cls, right }`, and `right` writes today's `style="text-align:right"` unchanged (the capture compares raw `style` attributes, and an added class changes an element's identity, so either cleanup would break the empty diff for no visible gain). `body` is the rows' HTML, or empty when rows are loaded by `mountRows()`. `o.id` puts an id on the container itself (History's and Search's hosts are the `rows` div: `rows`, `m-<kind>`); `o.host` adds an inner host with that id (Albums, Album, Artists, Favorites, Daily Mix). `songsHead()` becomes a `rowList()` caller; slice 3a's notes settle the exact inputs |
| `groupHead(text, o)` | a year or day heading (`ghead`) |

- **Muzic keeps thin wrappers:** `songRow(s, i, o)` fills `row()` from a song (thumbnail, film · year, credit, mood
  cell, views, `favBtn`, ⋯). The 16 templates become calls to `songRow` or `row` with their own cells: Charts passes
  its movement badge and weeks, History its time and ×N, Favorites its added date, the Daily Mix its source label.
- **`key` is required.** Every row says what it is, so the D-pad can find it again after a redraw (§4). **Where it is
  written matters:** `{ v }`, `{ album }`, `{ artist, role }` and `{ qi }` go on the `.row`, where `fkey()` reads them
  through the row; `{ fk }` goes on the row's `.play` button, because `fkey()` reads `data-fk` from the focused button
  itself. Search's language-qualified keys (`sa:<lang>:<id>`) live there today; on the row they would be lost and focus
  could return to the wrong result.
- **Chunked loading stays as is.** `mountRows()` takes an array of HTML strings; rows from `row()` are still strings.

### 3.4 Tiles (`ui/tile.js`)

| Function | Inputs | Replaces |
|---|---|---|
| `tile(o)` | `size` (`big`, `mid`, `side`), `shape` (`wide` today; `poster` reserved for Moviez, §8), `attrs`, `color`, `pic` (one URL, several for a mosaic, or none), `title`, `icon`, `lines` (count, music …), `label` (aria) | `htile` list, chart, album and era tiles (four inline templates) |
| `circle(o)` | `initials`, `name`, `line`, `color`, `attrs` | `hart` |
| `card(o)` | `pics`, `one`, `title`, `line`, `color`, `attrs` | `rcard` (Recent) |
| `section(name, meta, body)`, `tileRow(cls, tiles)` | | `section()`, `row()` and `HSCROLL` inside `renderHome()` |
| `wire(root)` | | the scroll-arrow sync (`syncHScroll`, `watchHomeRows`) |
| `pageRow(sec, dir, zoomRoot)`, `zoomOf(el)` | | `pageHRow()` and `wrapZoom()`; the zoom is read from an element the caller passes, not from Muzic's `main .wrap` |

`events.js` and `remote.js` both import the paging helper today; both switch to `ui/tile.js` and pass Muzic's `.wrap`.

### 3.5 Menu and sheet (`ui/menu.js`): mechanics only

The shared part is small. What decides *when* and *what next* stays with Muzic's callers.

| Shared (`ui/menu.js`) | Stays in Muzic |
|---|---|
| `menuHtml(items)`: the entries' markup (label, icon, checked, disabled, `data-*`) | which entries a song gets (`menu.js`: Play next, Mood, Go to album …) |
| `placeMenu(menu, btn)`: position next to its button, inside the window | opening from a row (`remote.js` on Right, `events.js` on click) |
| `openSheet(el, { onClose })`, `closeSheet(el)`: show, scrim, `inert` on the page behind | the More sheet's phone history layer (`layout.js`); unlocking scrolling only when the player is not open; Back closing a menu or sheet (`remote.js`) |

`remote.js`'s arrow and Back handling for an open menu keeps working as now; it may call the new helpers where it
duplicated them, which is an allowed change (§4). The person dialog (`pDlg`) stays as it is (People's, owner-only).

### 3.6 Icons (`ui/icons.js`)

⋯, play and shuffle move from `util.js` (one copy each already); the chevrons from `lists.js` and `home.js` and the
heart from `favorites.js` are gathered there, with every caller switched. The shell's four inline heart SVGs are left
as they are: they are markup drawn before any module runs, and nothing in P4c needs them moved.

## 4. Focus-compatible markup

The D-pad (`remote.js`) reads markup to move inside a page. Components write these attributes themselves, so a Moviez
row or tile row **moves focus within a page** like Muzic's with no extra code. Page-level navigation (each page's first
focus, Home's band jumps, Back) depends on Muzic's state and stays in `remote.js`; reusing it for Moviez is designed
with Moviez.

| Rule | What the component writes |
|---|---|
| A row is **one stop** | exactly one focusable `.play` button per `.row`; the heart, ⋯ and mood button carry `tabindex="-1"` (mouse and touch targets; the remote reaches them through ⋯). The heart and mood button are caller HTML, so the Muzic song-row wrapper is what is tested (§7.2) |
| A row is found again after a redraw | the row's `key` (§3.3): `data-v`, `data-album`, `data-artist` or `data-qi` on the `.row`, or `data-fk` on its `.play` button; inside a box, the box's `data-sec` |
| A group of controls is a **band** | `data-band` on chip rows, tile rows and the action row; Up and Down enter a band at its `data-entry` or its pressed chip |
| A box's first stop | `data-entry` on the action row's primary button, or `data-boxentry` on the first row when there is no action row |
| A chip's state | `aria-pressed`; a disabled chip is `disabled`, so the remote skips it |
| A stepper keeps focus at its end | `data-fk="<name>-prev/next"` (the remote swaps to the partner when one end disables) |

**One fix in `remote.js`, its own commit (slice 3a′):** `fkey()` reads only `data-v`, `data-artist` and `data-qi`. So
every row on the Albums page and in Charts' Top 10 albums gets the same key, and after the 60-second poll redraws the
list, focus jumps to the first album (Search avoids it with `data-fk`). Adding `data-album` to that lookup fixes
today's bug and makes the contract above true. A one-word change, but P4c's only change in behaviour: the capture
can't prove it, so it doesn't share a commit whose proof is an empty diff. It lands before any album row moves, and
its proof is the by-hand poll check (§7.4).

**What `remote.js` may change in P4c:** that lookup, the paging helper's import (§3.4) and calls to the shared menu
helpers (§3.5). Nothing else.

## 5. CSS: component files and the cascade

### 5.1 Base rules move; phone rules stay where they are

- **Only base rules move into `ui/*.css`.** The component stylesheets are added to `PAGE_CSS` after `base.css` and
  before `shell.css`, so page rules that override a component still come later, as today.
- **A component's phone rules stay in `phone.css`**, gathered under one heading per component (`/* Row */`,
  `/* Chip */` …). Their place in the cascade doesn't change, so they keep beating page rules as they do now. Most
  phone sizes already go through role tokens in PHONE SIZES (P4b); what is left there is layout, such as the two-line
  row grid.
- A rule moves into a component file only when its whole meaning is the component's. Page-specific variants stay in
  the page's file (Charts' badges in `pages.css`, Home's row widths in `home-people.css`).

⚠ **Moving a base rule earlier can still change a winner.** It loses to any later rule of equal specificity that it
used to beat. The worst case is slice 4: `home-people.css` loads **after** `phone.css` and holds 83 phone rules of its
own, and Home's tile base rules move from there to an early `ui/tile.css`. Before each move the step lists the later
rules that match the same elements; the capture's empty diff is the proof. If a move changes a value, the rule stays
where it is and the step notes why. No `!important`, and no specificity raised to win.

### 5.2 Row grids from tokens

The 16 templates' `grid-template-columns` lists, each repeated at two narrower widths and on the phone, become tokens:

```css
/* tokens.css, Rows */
--col-n: 40px;      /* number or rank */
--col-th: 64px;     /* thumbnail */
--col-views: 90px;  /* views */
--col-fav: 40px;    /* heart */
--col-more: 44px;   /* ⋯ (the 44 px tap area) */
/* ui/row.css */
.row.g-listen { grid-template-columns: var(--col-n) var(--col-th) minmax(0, 2.2fr) minmax(0, 1.6fr) var(--col-views) var(--col-fav) var(--col-more); }
```

- Columns that only one variant uses (Milestones' 220 px progress, History's 72 px time) get a role token named for
  what they hold (`--col-progress`, `--col-time`), not a shared one.
- **The phone's two-line arrangement is written once** in `phone.css`, under its Row heading, for every song row.
  Today four selectors in two files repeat `grid-template-areas: "th tt more" "th cr more"`.
- The narrower-width blocks (`max-width: 1000px`, `720px`) set the same tokens lower where every variant shrinks
  together; where a variant shrinks on its own, it keeps its own rule.
- `.g-years` is deleted (dead since ADR-030).

### 5.3 Converting the old fixed sizes

The token check's counts only go down from here. For each rule a slice touches:

- **A literal becomes a token only if the computed value stays the same.** A scale step that matches (`--space-4` for
  8 px) is used; otherwise a role token is added for the role. Never round a value to the nearest step: the diff must
  stay empty.
- Every slice lowers the stored counts in `music-css-tokens.test.ts` in the same commit.
- **Only where a screen or Moviez needs it:** the component rules (all of them), and the pages the TV shows. Health and
  People are owner-only laptop pages that no size block will resize; their literals stay (§9, decision 3).
- **Artwork geometry is not converted:** the peek stickers' SVG, the bubble layout's inline sizes and the splitbar's
  data widths are drawings or data. They live in JavaScript or SVG attributes, which the check doesn't count anyway.

## 6. What P4c does not do

- **No change on screen.** No new look, no new pages, no light theme. A visual fix noticed on the way is noted for the
  owner, not made. The one behaviour fix is the album focus key (§4), a bug today.
- **The player's code stays as is** (§9, decision 1). Separating the YouTube embed wrapper from Muzic's queue waits for
  Moviez's watching design (resume position, no queue), which isn't known yet.
- **No shared page-level navigation.** First focus per page, Home's band jumps, Back and the phone's history layers stay
  in Muzic's `remote.js` and `layout.js`. How Moviez reuses them is designed with Moviez.
- **No new navigation model.** The rail and tabs list Muzic's places; how the two apps link to each other is decided
  with the move to `/muzic/` (`kapps-platform.md` §2).
- **The asset version stays one hash for the whole set.** P4a planned to revisit it "when Moviez adds its own files";
  P4c adds files but no Moviez, so it is revisited with Moviez.
- **No JavaScript colour change:** the palette stays hex (P4b §5.1).
- **No tests of looks.** The capture proves looks; the one unit test checks the focus markup (§7.2).

## 7. Proof that nothing changed

### 7.1 The capture, extended first

**From slice 3b on, this runs once, at the end of the plan (§0.1).** As first planned, every step: two clean "before"
captures that match each other, the edit, an "after" capture, an empty compare at all five web and phone viewports and
the two TV ones (`?screen=tv` at 1920×1080 and 960×540), pseudo-elements and states
included (`p4b-tokens-sizes.md` §7).

**Today's capture misses rows this work changes.** It opens Search with no query, never opens Favorites or the Daily
Mix, and takes the player without opening its queue list. So **slice 0 adds these states** to `page-check.mjs`, before
any extraction:

| State | Opens | Must contain |
|---|---|---|
| `page-search-results` | Search with a query that matches artists, albums and songs | a row in each of the three boxes |
| `page-favorites` | Home → Favorites | at least one song row |
| `page-mix` | Home → Daily Mix | at least one song row |
| `player-queue` | the open player with its list shown (web: the playlist zone; phone: the queue) | queue rows |
| `page-charts` (existing) and Charts chip states | see below | each Charts row variant, by its grid class |

Each state **asserts its rows rendered** and fails the capture otherwise, so an empty list can't pass as an empty diff.
If the dev `user.db` copy has no favorite or no Daily Mix yet, slice 0 adds a favorite there once (dev data only).

**Charts draws different rows depending on the data.** Top 25 uses the moves row (`g-week`) only when there is
movement or "Last 3 months" is chosen, and the plain row (`g-listen chart`) otherwise; Top 10 albums has a moves and a
no-moves form (`g-walb`, `g-walb nomv`). A populated Charts page on a given day shows only one of each pair. So slice 0:
- lists which row variant each Charts state draws on the dev data, and adds the chip states that reach the others (at
  least Top 25 on "Last 3 months" for `g-week`; the Top 10 albums views for both `g-walb` forms);
- asserts each state's **grid class**, not merely that rows exist: `g-week`, `g-listen.chart`, `g-mile`, `g-walb`,
  `g-walb.nomv`, `g-cart`;
- for a variant no state reaches, **proves it by reading the diff instead.** The plain Top 25 row and the no-moves
  album row appear only before weekly history builds up or in a week with no movement; once the dev data has movement,
  no chip and no person brings them back, so a by-hand check can't reach them either. Slice 3c then shows, in its
  commit, that the variant's rules moved unchanged and each literal became a token of the same value. No dev data is
  rigged to recreate an old state.

**Every capture run includes the TV viewports** (`--capture=<dir> --tv`). The script's help still says `--tv` has "no
baseline to match"; slice 0 corrects that line, since every step now has its own before and after.

**What the capture can't see:** focus order and `tabindex`, which are attributes, not styles. §7.2 and the journeys
cover them.

### 7.2 One small test for the focus markup

`engine/test/music-ui.test.ts` checks, on sample inputs, that the components write §4's rules: one focusable `.play`
per row, `key` written **in its place** (`data-fk` on the `.play` button, the other keys on the `.row`, §3.3), `data-band` on chip and tile rows, `aria-pressed` on chips, escaped text for a
hostile title (and `titleHtml` only where passed).

**It tests the assembled Muzic song row, not only `ui/row()`:** the heart and mood button arrive as caller HTML, so
only the wrapper can guarantee their `tabindex="-1"`. Slice 3a puts `songRow` where the test can import it without a
browser (a small module, if `lists.js`'s imports need one).

### 7.3 The module guard, one more rule

`music-page-modules.test.ts` already requires that `core/` modules import nothing. It gains: a module under `ui/`
imports only `ui/` (§2, rule 2). That line keeps the folder shareable; without the check it would erode one
convenient import at a time.

### 7.4 Journeys, as in P4b slice 5

Scripted: D-pad (first arrow places focus, arrows move and stay on screen, Enter opens, Back returns), the ⋯ menu
opened by Right and closed by Back, a mood list's page glow and its Recent save, the phone's minimised play, mini bar,
Back and More (opened, closed, Back closes it). By hand on the dev server, once per row slice: focus a row, wait for a
poll, focus stays on that row (Albums included, after the §4 fix). Also by hand: laptop scroll return (the script
misreads it, P4b §13) and strip paging at `--tv-k: 1.25`.

## 8. The note Moviez starts from

At the end of this file (slice 9), a short table: each component, its inputs, the focus markup it writes, and the
tokens it reads. That is the main plan's exit item and what `kapps-platform.md` §3 points to. It says plainly that
page-level navigation is still Muzic's (§6).

**Reserved for Moviez, not built:** the tile's `poster` shape (2:3, title under the picture) and a film page's
identity band. `tile()` and `titleBand()` take a shape and an identity already, so adding them is a CSS block and a
case, not a new component. Built when Moviez's pages are designed.

## 9. Decisions for the owner

The plan assumes the recommendation in each case; both reviews agreed with all three.

1. **Player, rail and tabs: styles only, not render functions.**
   - *Recommendation:* move their base CSS into `ui/player.css` and `ui/nav.css` on tokens; keep the shell markup and
     the code.
   - *Why:* each exists once, its markup is static, and `player.js` (708 lines) drives it by id. Turning it into a
     render function moves risk without making anything shareable. What Moviez needs from the player (resume, no
     queue) is unknown until its watching is designed.
   - *Tradeoff:* the main plan lists "player" and "rail/tabs" among the shared components; this narrows that to their
     look. The code split happens with Moviez.
2. **Component by component, not page by page.**
   - *Recommendation:* each slice extracts one component and switches **every** caller to it in the same slice; a
     closing slice then converts what the TV-shown pages have left.
   - *Why:* the main plan says "one page at a time", but a row is on nine pages. Page by page would leave two row
     implementations side by side for weeks; component by component never has two.
   - *Tradeoff:* a row slice touches many pages at once, so it is split into steps (§10, slice 3), each with its own
     capture.
3. **How far the old fixed sizes go.**
   - *Recommendation:* component rules read tokens only (their files at zero); page rules are converted on the pages
     the TV shows, where a scale step or role token fits; Health and People are left. Expect the total to fall from
     1,577 to a few hundred, not to zero.
   - *Why:* a role token for every one-off value adds names without adding a knob anyone turns.
   - *Tradeoff:* the token check keeps nonzero counts for page files; it still stops any growth.

## 10. Work, in slices

Each step ends with the component tests green, the token counts lowered, and a commit. Slices run straight through;
the capture diff at every viewport is checked once, in slice 9, and the owner hears back then (§0.1).

| # | Slice | Steps |
|---|---|---|
| 0 | Set-up | (a) the capture's new states, Charts chip states and grid-class assertions (§7.1), every run with `--tv`, the script's help corrected; proven with two matching clean runs; (b) `ui/` folder, `ui/html.js` (`util.js` re-exports), `ui/icons.js` with every caller switched; `PAGE_CSS`/`PAGE_MODULES` gain the new files; the guard's `ui/` rule; `music-ui.test.ts` skeleton |
| 1 | Chips | `ui/chip.js` + `chip.css`; `narrowBar`, `favFilter`, Mixer, Charts, Artists, Albums' year chips switched |
| 2 | Box | `ui/box.js` + `box.css`: box, title band, action row, peek slot; every `selCard` caller switched |
| 3 | List row | (a) `ui/row.js` + `row.css` (`row`, `rowList`, `groupHead`), the column tokens, `songRow` and its focus test, with `listenRow` and the Album page's copy; (a′) the `data-album` focus-key fix in `remote.js`, alone in its commit, proven by the by-hand poll check on Albums and Top 10 albums (§4); (b) Search ×3, its `data-fk` keys kept on `.play`; (c) Charts ×5, Artists on top included; a variant slice 0 found unreachable is proven by reading its diff (§7.1); (d) Albums list, Artists; (e) History, Favorites, Daily Mix; (f) the player's queue; (g) the phone's two-line block written once in `phone.css`, `.g-years` deleted |
| 4 | Tiles | `ui/tile.js` + `tile.css`: list, chart, album and era tiles, artist circles, Recent cards, section header, scroll arrows, `wire()`, paging and zoom helpers (callers in `events.js` and `remote.js`); the later-rule check of §5.1 before each move out of `home-people.css` |
| 5 | Menu and sheet | `ui/menu.js` + `menu.css`: menu markup and placement, sheet open and close with callbacks; history layers, player-aware scroll unlock and Back stay in `layout.js` and `remote.js` |
| 6 | `lists.js` tidy | what is left of `lists.js` is Muzic's list data, scope and recipes; split only if a clear seam shows, otherwise left |
| 7 | Player, rail, tabs look | `ui/player.css`, `ui/nav.css` base rules on tokens (decision 1); their phone rules stay in `phone.css`; no code change |
| 8 | TV-shown pages | what is left in `pages.css`, `home-people.css`, `phone.css`, `shell.css` for Home, Mixer, Search, Albums, Artists, Charts and History, converted where §5.3 allows; one commit per file. Health and People untouched |
| 9 | Close | the one full capture against slice 3a's (§0.1), the full engine test suite; journeys (§7.4); browser acceptance check; the Moviez note (§8); docs; ask before restarting production; a phone and laptop look on production and the 0.7 s open measured |

**Order:** 0 → 1 → 2 → 3 → 4, since a box holds chips and rows, and Home's tiles sit in sections that use the box
header style. 5, 6 and 7 are independent of each other after 4. 8 comes last because every earlier slice moves rules
out of the page files first.

**Docs at the end:** `performance-optimizations.md` (progress, P4c built note, the main plan's "one page at a time"
replaced by decision 2, "player" and "rail/tabs" narrowed by decision 1), ADR-035's "Built so far", `kapps-platform.md`
§3 (pointer to the §8 note), `dashboard-remote.md` (the album focus key), and pointers from `dashboard-list-box.md`
and `dashboard-home.md` to the components that now draw them.

## 11. Exit

- Every Muzic page is drawn from `ui/` components: no row, chip, box or tile markup is written by hand in a page module
  (a search for `class="row`, `class="rhead`, `class="chip`, `class="selcard`, `class="htile` outside `ui/` finds
  none; `class="row` also matches the `rows` containers, which `rowList()` writes, so the pattern holds as written).
- Every capture diff was empty at the five web and phone viewports and the two TV ones, with the extended states of
  §7.1 asserting their rows and every Charts row variant by grid class.
- `ui/` imports only `ui/` (guard); the focus-markup test passes, the song-row wrapper included; component stylesheets
  hold no literal; every converted page file's literal count is lower than P4b left it (token check).
- Focus stays on an album row across a poll (the §4 fix); journeys pass as in P4b slice 5; browser acceptance check
  passes.
- The Moviez note (§8) is written.
- No speed change expected. The page gains about 12 small files, all preloaded in the same parallel round and cached
  per release; the phone open stays at 0.7 s (measured once on production after the release).

## 12. Risks

- ⚠ **Cascade:** keeping phone rules in place (§5.1) removes most of the risk; what is left is base rules moving
  earlier, worst in slice 4 (`home-people.css`). Small steps, the later-rule check and the capture cover it; a step
  that can't reach an empty diff stops for the owner.
- ⚠ **Focus the capture can't see:** a lost `tabindex="-1"` adds a stop; a missing `key` breaks focus after a redraw.
  The focus-markup test (song-row wrapper included), the required `key` input and the by-hand poll check cover them.
- ⚠ **Search highlighting:** `hl()` returns escaped HTML with `<mark>`. Only `titleHtml` accepts it; the test checks
  that `title` is always escaped.
- ⚠ **Dev data for the capture:** the new Favorites and Daily Mix states need rows on the dev copy; slice 0 makes sure
  they exist, and the row assertions catch it if they go missing later.
- • **More files per release:** one parallel round, cached; checked in the exit measurement rather than guarded.
- • **`lists.js` may stay large after slice 6.** Acceptable: it becomes Muzic's list logic, which is what it is.

## 13. Reviews

**Round 1 (2026-12-12), two agents against the code; every point checked against the code and taken:**
- The capture missed Search results, Favorites, the Daily Mix and the queue, all rows slice 3 changes → new states with
  row assertions, added in slice 0 before any extraction (§7.1).
- The menu move crossed the import rule and lost behaviour (`remote.js` owns menu arrows and Back; `layout.js` owns
  history layers and the player-aware scroll unlock) → `ui/menu.js` is mechanics with callbacks; those decisions stay
  in Muzic (§3.5); "focus with no extra code" narrowed to movement inside a page (§4, §6).
- The focus test must cover the assembled song row, since heart and mood button are caller HTML (§7.2).
- Phone rules moving into early component files would lose to page rules in bulk (`phone.css` has ~200) → only base
  rules move; phone rules stay in `phone.css` under a heading per component (§5.1). `home-people.css` loads after
  `phone.css` with 83 phone rules of its own → the slice 4 warning and later-rule check.
- `data-album` is not a focus key in `fkey()`: albums lose focus on every poll today → fixed in slice 3d, and `key` is
  a required row input (§4, §3.3).
- `util.js` holds Muzic's palette and `$` → `esc`/`thumbUrl` move to `ui/html.js`; `ui/` imports only `ui/` (§2).
- Corrections: 16 row templates, not 13; ⋯, play and shuffle already have one copy; `events.js` also imports the
  paging helper; the zoom helper takes its root as an argument (§1, §3.4, §3.6).
- Removed: the heart-path match test, the 500-song queue timing, and converting Health and People (§3.6, §12, §5.3).
- Both reviews support the three recommendations of §9.

**Round 2 (2026-12-12), two agents on the revision; every point checked against the code and taken:**
- `fkey()` reads `data-fk` from the focused button, not the row → `{ fk }` is written on `.play`, the other keys on the
  row, and the focus test checks the placement (§3.3, §4, §7.2).
- Charts' row variants depend on the data (`weekRow` only with movement or "Last 3 months"; Top 10 albums with or
  without moves) → slice 0 adds chip states, asserts each grid class, and names any unreachable variant as a by-hand
  check in 3c (§7.1).
- The exit search matched the `rows` containers and missed `rhead` headers → `rowList()` writes container and header,
  and the pattern adds `rhead` (§3.3, §11).
- The album focus fix shared a no-change commit and landed after Charts' album rows moved → its own step, 3a′, before
  any album row moves, proven by hand (§4, §10).
- "Artists on top" was in both 3c and 3d → 3c only. Every capture runs with `--tv`, and the script's help is corrected
  (§7.1, §10).

**Round 3 (2026-12-12), two agents; every point checked against the code and taken:**
- Turning the headers' inline `text-align:right` into a class would break the empty diff: the compare checks raw
  `style` attributes, and a new class changes an element's identity → `rowList()` keeps today's markup, and the "no
  inline style" assertion is dropped. The value holds no size or colour, so the token rule doesn't apply (§3.3, §7.2).
- Some Charts variants only exist on older data, out of reach for a chip or a person → proven by reading the diff
  (rules moved unchanged, literals swapped for equal tokens), not by rigged dev data (§7.1, §10).
- `rowList()` needs an optional header and an id on the container itself (History, Search); `songsHead()` becomes a
  caller (§3.3).

## Built (2026-12-12, slices 0–9)

- **In `engine/src/web/ui/`:** `html.js` (esc, thumbUrl, thumb), `icons.js`, `chip.js` + `chip.css`, `box.js` + `box.css`
  (box, titleBand, actionRow, peek), `row.js` + `row.css` (row, rowList, rowHead, groupHead, moreButton, avatar). Every
  box, chip and list row on every page is drawn by them. Muzic's song row is `songRow()` in `songrow.js`, a small
  module on util.js, state.js and ui/ only, so `music-ui.test.ts` builds a real row (one focus stop, keys in place,
  heart and mood button out of the tab order, hostile titles escaped).
- **Focus fix (3a′):** `fkey()` reads `data-album`, so focus stays on an album row across the 60-second poll. Not yet
  checked by hand on a device.
- **Proof, changed by the owner mid-way (§0.1):** per-step captures (slices 0–2, 3a), then one capture for 3b–3g;
  nothing changed on screen at the 7 viewports. From here, one capture at the end of the plan. The capture now runs every viewport at once, takes screenshots only with
  `--shots`, waits for the player's synopsis, and ignores rows Health's live tables gain or lose.
- **Found on the way:** `.row .rk2`'s 18 px white place lost to `.row .n`; it now writes what was drawn. Dead rules
  removed: `.schead > h2` (and `--box-h2`), `.row .rk`, `.g-years`.
- **Column tokens:** the song grid (`g-listen`) reads `--col-*` tokens with `-md`/`-sm` steps for the 1000 px and 720 px
  blocks (a root override at those widths would have changed `.g-listen.wide`, which doesn't shrink at 1000 px). The
  other grids (Charts, Albums, Artists, History, Favorites, Daily Mix, queue) keep their literals in their page files
  until the TV token sweep.
- **Slice 4, tiles:** `ui/tile.js` (tile in three layouts: picture, framed, stack; circle, card, section, tileRow,
  circleRow, cardPages, wire, pageRow, zoomOf, scroller) + `ui/tile.css`. `events.js` and `remote.js` page rows and
  read the zoom through it. Later-rule check: no rule in shell, pages, player or phone CSS competes for a tile's
  properties (`.big`'s font in pages.css applies as before). Home's row counts, the shared band and every phone rule
  stay in `home-people.css`.
- **Slice 5, menu and sheet:** `ui/menu.js` (menuItem, menuHead, menuNote, placeMenu, openSheet, closeSheet,
  wireSheet) + `ui/menu.css` (the `#menu` rules, id selectors, so moving them earlier changes no winner). `menu.js`
  keeps which entries a song gets; `layout.js` keeps the More sheet's history layer and the player-aware scroll
  unlock; `remote.js` unchanged.
- **Slice 6, `lists.js`:** left as it is: no clean seam. The chunked row loader keeps per-page state and calls
  Muzic's `markPlaying`; it moves to `ui/` if Moviez needs it (§14).
- **Slice 7, player and rail:** the rail's rules moved from `shell.css` to `ui/nav.css` (just before shell.css; only
  ui/ files sit between). ⚠ `player.css` turned out to hold page rules too (its narrow-window block sets Search,
  Albums, Artists and Charts grids), so only its player rules became `ui/player.css`, **kept at player.css's place
  in the cascade** (after pages.css) rather than before shell.css as §5.1 says: same winners, no checking of
  class-only rules against pages.css needed. The narrow-window block stays in that slot as `narrow.css`. Literals
  became scale steps where one fits, else role tokens (`--pl-*` named element + property, `--rail-*`, `--place-*`,
  `--brand-*`, `--nowp-*`): about 135 new names, as decision 3 implies for component files.
- **Slice 8, TV-shown pages:** in `shell.css`, `pages.css`, `narrow.css`, `phone.css` and `home-people.css`, literals
  became scale steps where the value matches (spacing, text sizes, radii); no new role tokens on pages. Health and
  People untouched. One commit per file.
- **Counts:** px 22 / 28 / 179 / 340 / 145 / 57 (base, shell, pages, home-people, phone, narrow), every `ui/` file 0;
  1,577 after P4b → 771.
- **Slice 9, proof:** one "before" capture of the slice 3 commit and one "after" at all 7 viewports: identical except
  (1) phone landscape's queue: the "before" run caught the panel's 0.25 s slide 18 px from its end (its rule and
  transition are unchanged; the rows only carry that offset), and (2) Health, where one status card went from OK to a
  warning between runs (live data). A second "after" matched the first exactly. Two Charts variants (`g-week`,
  `g-walb` with moves) aren't on the dev data; their rules didn't move in slices 4–9. Full engine suite green (787
  passed); browser acceptance check passes; scripted journeys pass (Home D-pad and Back, a row's › arrow paging, the
  ⋯ menu on Right and Back with focus back on the row, TV focus on screen along a row, phone More: opens, page
  inert, Back and a scrim tap close it). Also fixed on the way: a Search test still read slice 3b's old markup, a
  scratch test left in slice 3a, and History's and Search's list containers now come from `rowList()` (same markup).
- **Production (2026-12-12, owner approved):** restarted; the new files are served (the old `player.css` is gone) and
  the page opens signed out at laptop and phone sizes with no errors (about 0.5 s on the laptop itself).
- **Not done:** a signed-in look on a real phone and laptop and the 0.7 s phone open measured there (owner); the
  by-hand checks of §7.4 (focus staying on an album row across a poll, laptop scroll return, strip paging at
  `--tv-k: 1.25`).

## 14. The note Moviez starts from (§8)

Every component is a function from plain data to HTML text, in `engine/src/web/ui/`, importing only `ui/`. Values go
through `esc()` unless the input says HTML; behaviour stays in the app's delegated click handler, keyed on the `attrs`
the caller passes. Each stylesheet reads tokens only (`tokens.css`; the phone's values in PHONE SIZES, `sizes.css`).

| Component | Inputs | Focus markup it writes (§4) | Tokens it reads |
|---|---|---|---|
| `html.js` | `esc(s)`, `thumbUrl(v)`, `thumb(v)` | — | — |
| `icons.js` | `ICON_MORE`, `ICON_PLAY`, `ICON_SHUF`, `ICON_CHECK`, `ICON_L(n)`, `ICON_R(n)`, `ICON_HEART(n)`, `ICON_HEART_FILL(n, c)`, `HEART_PATH` | `aria-hidden` on every icon | — |
| `box.js` | `box({ color, head, body, peek, plain, cls, sec, label })`; `titleBand({ t, tag, color, icon, meta, accent })` or an identity `({ pic, role, t, sub, wide })`; `actionRow({ primary, secondary, meta })`; `peek(svg, at)` | `data-sec` on the box; the action row is a band (`data-band`), its primary button `data-entry` | `--box-*`, `--band-*`, `--act-*`, `--peek-*`, `--avatar*` |
| `chip.js` | `chip({ attrs, on, label, count, dot, icon, aria, dashed, open, disabled, cls })`; `chipBand`, `chipRows`, `chipRow`; `divider()`; `stepper({ label, value, prev, next, prevLabel, nextLabel, fk, small })` | `aria-pressed`; `disabled` (skipped); a chip row is a band; stepper ends `data-fk="<fk>-prev/next"` | `--chip-*`, `--step-*`, `--range-*` |
| `row.js` | `row({ grid, key, attrs, state, color, lead, pic, title \| titleHtml, badge, titleAttrs, sub, credit, cells, fav, more })`; `rowList(grid, headCells, body, { id, host })`; `rowHead`; `groupHead(html, { cls, first })`; `moreButton(attrs)`; `avatar(initials, ring)` | one focusable `.play` per row; `key` on the row (`v`, `album`, `artist`+`role`, `qi`) or `data-fk` on `.play`; ⋯ is `tabindex="-1"` | `--row-*`, `--col-*`, `--ghead-pt`, `--focus-ring` |
| `tile.js` | `tile({ size, attrs, color, label, pic, title, icon, lines })`, `framed` (picture above the text) or `stack` (pictures leaning in a corner, with `tag`); `circle({ attrs, color, label, initials, name, line })`; `card({ attrs, color, label, pics, one, title, line })`; `section(name, meta, body)`; `tileRow(cls, tiles)`, `circleRow`, `cardPages(cards, per)`; `wire(root)`, `pageRow(sec, dir, zoomRoot)`, `zoomOf(el)`, `scroller(sec)` | each tile one button; every row of tiles a band; scroll arrows `tabindex="-1"` | `--tile-*`, `--card-*`, `--circle-r`, `--home-h2`, `--recent-*`, `--artist-circle` |
| `menu.js` | `menuItem({ attrs, label, small, checked, dot, disabled })`, `menuHead(title, lines)`, `menuNote(text)`; `placeMenu(menu, btn)`; `openSheet(sheet, scrim, behind)`, `closeSheet(…)`, `wireSheet(sheet, scrim, focusables, onClose)` | `role="menuitem"` / `menuitemradio` + `aria-checked`; `inert` on what is behind a sheet; Tab kept inside it | `--menu-*` |
| `player.css`, `nav.css` | styles only (decision 1): the player, mini bar, preview, Now playing column and the rail stay one instance each in the shell, driven by id from Muzic's code | — | `--pl-*`, `--rail-*`, `--place-*`, `--brand-*`, `--nowp-*` |

- **Still Muzic's:** page-level navigation (each page's first focus, Home's band jumps, Back, the phone's history
  layers) in `remote.js` and `layout.js` (§6); the song row (`songrow.js`), its heart and mood cell; the sticker
  drawings; the chunked row loader (`mountRows` in `lists.js`), which keeps per-page state and calls Muzic's
  `markPlaying`. If Moviez has lists long enough to need it, it moves to `ui/` then, with that call as an argument.
- **Reserved for Moviez, not built (§8):** the tile's `poster` shape and a film page's identity band.
- **Muzic-specific class names stay** (`htile`, `hrow`, `selcard`, `g-*`): renaming them is a markup change the capture
  would show, for no gain. Moviez uses the same names.
