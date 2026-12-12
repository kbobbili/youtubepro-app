# Music dashboard: remote (D-pad) flow — plan

Status: **built 2026-12-05** (`engine/src/music/dashboard.html`); build notes in §7. Design approved by the user the same day. Canvas: "Music catalog dashboard redesign", row
"Remote (D-pad)" (boards `RemoteListen`, `RemoteMenuOpen`, `RemoteYear`, `RemoteArtist`, `RemoteSearch`, component
`RemoteRail`). Builds on `dashboard-redesign.md` (§9 browse together). The rules here are meant to carry over to the TV
app (`docs/12-tv-app/plan.md` §2), so the web dashboard proves them first.

## 1. Problem

The browse pages were laid out for a mouse. With arrow keys or a remote:

- **Play sits above the filters.** You choose a tile, step down past Play to the Years chips, then go back up to Play.
  Play is on the far right, so Down from a tile lands somewhere unexpected.
- **Search is the first stop on every page**, ahead of everything you came for.
- **Long lists trap focus.** Getting back to the filters from song 300 takes 300 presses; the mini player after the
  last row can't be reached at all.
- **Native dropdowns** ("From – to") and the year buttons in the top-right corner are awkward on a remote.
- **Arrow keys scroll the page**; nothing moves focus between controls.

## 2. Decisions (user, 2026-12-05)

| Decision | Detail |
|---|---|
| One column, top to bottom | Every song page reads **choose → narrow → act → list**. |
| Action row after the filters | Directly above the first row: the scoped title on the left, Play and Shuffle right after it (user). |
| Language in native script | The menu shows हि and తె (Noto Sans Devanagari / Telugu) instead of "Hi" / "Te"; expanded, "हि Hindi" and "తె Telugu" (user). |
| Collapsible menu | 72 px icon strip by default; expands to 280 px when focus moves into it. A pin keeps it open with a mouse (remembered). No hover expand. **Changed 2026-12-07 (user):** the expanded menu pushes the page aside (as when pinned) instead of covering it, with no scrim or shadow; a click outside closes it, after the click lands so the page shift never moves its target. **Changed 2026-12-07 (user):** the pin became a panel toggle (sidebar icon, no border), always shown: under the logo in the strip, at the end of the brand row when open. A click opens or closes the menu and is remembered (`mc.pin`); it replaces the pin and the click on the strip's empty area. Keyboard focus still opens the menu for the moment. |
| Now playing in the menu | Shown whenever a queue exists: the player is always two presses away. |
| Remote ▶ starts a focused tile or Recent chip | No need to open the list first. Play/pause works on every page. |
| Year steppers replace dropdowns | ◀ and ▶ are their own buttons (Right moves onto ▶, OK steps). Used for the year page and for "From – to". No edit mode. |
| One stop per row | ⋯ appears on the focused row and opens with Right. |
| Web dashboard gets arrow-key navigation | So the flow can be tried with a keyboard now. |
| Search stays at the top | **Not** a menu item (user). It is no longer the first focus stop; Up from the top control reaches it, `/` jumps to it. |

## 3. Focus model

```text
          Up ▲ search box
Menu ◄─ Left │
             ▼
        page's own choice      tile · ◀ year ▶ · artist card
             ▼
        Mood chips             (where the page has them)
             ▼
        Years chips            (+ From – to steppers)
             ▼
        title · meta  [▶ Play N] [Shuffle]
             ▼
        rows …                 Right on a row → ⋯
```

The choose panel and selection card (`dashboard-look.md`) are visual wrappers only: the order below and the
`data-band` order in the DOM are unchanged, and there are no group labels to step over.

| Page | Order |
|---|---|
| Home | one band per row of tiles: Made for you → New hits → New albums → Moods → Eras (scrolls sideways) → Artists → All-time hits. Up / Down move between rows to the tile nearest across (a row below the fold comes before the mini bar); Left / Right within a row; OK opens a tile; ▶ / P plays it. Opening Home focuses the first tile (`dashboard-home.md` §9) |
| Home pages (a tile's list, Favorites, Daily Mix) | (Favorites: mood switch) → Play/Shuffle → rows; Back → Home |
| Mixer (was Listen) | ♥ + mood chips → Years chips → Play/Shuffle → rows (`dashboard-list-box.md` §5.4) |
| Years | era chips → year chips → Mood → Play/Shuffle → rows (`dashboard-list-box.md` §5.4) |
| History | language chips → week strip, inside the box since 2026-12-08 (All 7 days, then the days; one band, Left / Right move along the days) → chips (♥, moods, Played 2+ times) → Play/Shuffle → rows (`listener-data.md` §9). Opening History focuses the chosen day, else All 7 days |
| Artists list | Singers / Music directors → rows |
| Artist | Mood → Years → Play/Shuffle → rows |
| Search | artist card → Mood → Years (+ below-the-cut) → Play/Shuffle → rows |
| Charts | per section: (Years chips / ◀ year ▶ / switches) → Play/Shuffle → rows (`charts-health.md`) |
| Health | read-only; nothing to act on (desktop only; on phones through More, `dashboard-mobile.md`) |

Rules on every page:

- **Arrows** move focus to the nearest control in that direction (spatial navigation). **OK/Enter** activates.
  Moving focus never changes a list; only OK does.
- **Left** from the leftmost control opens the menu; **Right** or **Back** closes it and returns focus where it was.
- **Back** (Escape / Backspace when not typing / the TV Back key): from a row → the action row; from the action row →
  the menu; on a Year page → the Years map; in the player → the list (unchanged).
  A page opened from Home or one of its lists (an era, an artist, an album or year from ⋯) returns there instead,
  at the same scroll position; its "←" link names that place (`dashboard-home.md` §13). Phone Back does the same.
  So does an album or artist opened from Charts (Top 10 albums, Artists on top, a row's ⋯): Back returns to Charts,
  not the Albums or Artists page (bug fix, user 2026-12-08).
- **Opening a page** focuses its current choice (the selected tile, the year, the first chip), not the search box.
- **Each page remembers** its last focused control; coming back restores it.
- **Visible focus ring** on everything (3 px ring with a dark gap); never lost after a re-render or a data poll.
- **Hearts** (`dashboard-home.md` §6): a row's heart is a mouse target only (one focus stop per row stays); the remote
  hearts a row through Right → ⋯ → "Favorites", and the playing song through the deck heart (next to the queue chip).
- **Mood** (`mood-corrections-and-tag-moods.md` A.1): a row's mood is a mouse target too; the remote changes a song's
  mood through Right → ⋯ → "Mood", which turns the menu into Party / Romantic / Soulful (and "Claude's choice" after a
  correction). No new key.

## 4. Work

### 4.1 Layout reorder (CSS/HTML only)
- Listen, Year, Artist, Search: move the scoped title and Play/Shuffle (in that order, left to right) into an action
  row after the narrowing bar;
  the old header keeps only the page identity (artist name and avatar, the year stepper).
- Bigger targets: chips 40 px, Play/Shuffle 52 px, tiles 60 px.
- Year page: replace the corner previous/next buttons with a `◀ 2012 ▶` stepper as the page title.

### 4.2 Spatial navigation
- A small spatial-nav module in `dashboard.html`: on Arrow keys, pick the nearest focusable element in that
  direction (by rectangle geometry, preferring the same row/column), scroll it into view, and focus it.
- Skip it while typing in the search box (Left/Right move the caret; Down leaves the box) and while the player is open
  (the player keeps its own keys: ←/→ seek, Shift+←/→ previous/next, ↑ list, ↓/Esc close).
- Rows rendered in chunks (`mountRows`): moving Down past the last rendered row renders the next chunk first.

### 4.3 Focus memory, initial focus, Back
- Remember the last focused control per screen key (place + scope); restore it after `renderBrowse()` and after the
  60 s poll redraws.
- A row is found again by its key (`fkey()` in `remote.js`): `data-fk` on its focused button first, else `data-v`,
  `data-album`, `data-artist` or `data-qi` on the row. `data-album` was added in P4c (slice 3a′): before it, every
  album row shared one key and focus jumped to the first album after a poll. The shared components write these keys
  (`p4c-shared-components.md` §4).
- Initial focus per page as in §3. Back behaviour as in §3.

### 4.4 Collapsible menu
- Collapsed 72 px strip by default at every width (today's ≤1000 px layout becomes the default).
- Language switch shows हि / తె glyphs (load Noto Sans Devanagari and Noto Sans Telugu, 500–600 weights).
- Expand over the content when focus enters, with a scrim; collapse when focus leaves.
- Pin button (expanded only) keeps it open and pushes the content; saved in `localStorage`. **Retired 2026-12-07 (user):**
  no pin; see the menu note in §7.
- "Now playing" entry at the bottom while a queue exists; OK opens the player.

### 4.5 Steppers and rows
- "From – to": the chip opens two `◀ year ▶` steppers in place (remove the two `<select>`s).
- Rows: one focus stop; ⋯ shown on the focused or hovered row; Right opens its menu; the menu is arrow-navigable and
  Back closes it.

### 4.6 Remote keys
- `MediaPlayPause` / `MediaTrackNext` / `MediaTrackPrevious` and Space on browse pages control the queue.
- `MediaPlay` (or `P`) on a focused tile or Recent chip starts it.

### 4.7 Docs
- `dashboard-redesign.md`: note the remote order replaces the header-first layout; link here.
- `docs/12-tv-app/plan.md` §2: point at this focus model as the TV app's starting rules.
- `docs/07-decisions.md`: resolve the open-decision line when built.

## 5. Verification

- Keyboard only (no mouse), Hindi and Telugu, 1440 px and 800 px: from a cold load, start "Romantic · 2010–14",
  "2012 · Romantic", "Arijit Singh · Romantic · 2013–2016" and a search result, counting presses; open the menu, reach
  Now playing, Back out of a long list.
- Focus never lands on a hidden element, survives a poll, and is visible on every control.
- Mouse use unchanged (menu pin, hover ⋯).
- `pnpm typecheck` and `pnpm test` pass; add a unit test only if spatial-nav geometry moves into `dashboard.ts`
  (today it is page-only JavaScript).

## 6. Risks and open points

- **Spatial nav in a browser is hand-rolled.** Geometry-based picking can surprise on irregular layouts (the artist
  card, the Health page). Mitigation: keep each page a single column of rows; add explicit up/down targets where needed.
- **Real TV remotes** send different keys per browser (Back may arrive as `GoBack`, `BrowserBack` or Escape). Handle all
  three; the TV app itself will use React Native TV focus instead.
- **Collapsed menu by default on desktop** gives up the labels at wide widths unless pinned; the pin is the escape.

## 7. Build notes (2026-12-05)

**Scope check (user, 2026-12-05).** The TV app will be a separate React Native TV app, where Android moves focus
natively, so the user considered cutting §4.2, §4.3, remote ▶/P and Right-to-⋯ from the web dashboard. They were
already built and tested, and the user chose to **keep them as built**. The TV app does not reuse this code: it starts
from the §3 rules and uses React Native TV's native focus (`docs/12-tv-app/plan.md` §2).

- **Spatial navigation** is one section of `dashboard.html` ("Remote (D-pad)"). Vertical moves go to the **nearest line
  first**, then to the closest control on that line, so a full-width song row never jumps ahead of the action row.
  Horizontal moves stay on the same line. Rows step to the next or previous row directly. Down past the last rendered
  row renders the next 200-row chunk first. Down from the last row reaches the mini bar.
- **Bands** (`data-band`: the tiles, each chip row, the action row, the Artists role switch, the language switch):
  entering a band lands on its current choice (the selected chip or tile) or on Play (`data-entry`).
- **Focus keys**: controls are found again after a redraw by a stable key (rows by video ID, chips by value; steppers
  by `data-fk`, so focus stays on ▶ after stepping and moves to ◀ at the end of the range). Focus is restored after
  every redraw, including the 60 s poll. Opening a page by choice (a map cell, a search hit, an artist) focuses its
  current choice; opening it from the menu or with Back restores its last focus.
- **Back** (Escape / Backspace / `GoBack` / `BrowserBack`): menu open → close and return focus; row → Play; Year page
  → Years map with the cell you came from; otherwise → the menu. Esc in the search box clears it. In the player, Back
  closes the list, then the player, and focus returns to what opened it (the OK key cannot re-trigger the button under
  the player). With nothing focused in the player, OK toggles play/pause.
- **Menu**: a fixed 72 px strip; it expands to 280 px over the page with a scrim when focus enters it **by keyboard**
  (Left from the leftmost control, or Tab). A mouse click on a menu button does not expand it. A click on the strip's
  empty area or logo does, so the pin can be reached with a mouse (no hover expand). The pin pushes the page and is
  saved as `mc.pin`. **Changed 2026-12-07 (user):** the pin (and the panel toggle that briefly replaced it) is gone. A
  click on the closed strip (its empty area or logo) opens the menu, pushing the page aside; a click on a place's icon
  still goes straight to that place; a click anywhere outside the open menu closes it. Places, top to bottom: Home,
  Mixer, Albums, Years, Artists, Charts, History (phones use the same order: `dashboard-mobile.md` §2). The status card (years curated, quota) shows only when the menu is expanded. The collapsed board
  has no room for it, and Health shows the same data.
- **Menu follow-ups (user, 2026-12-05):** the menu is titled **Media Center**, with a screen-and-play icon, because
  Sports highlights will join this app later. Now playing sits in a footer as tall as the mini bar and level with it,
  sharing its top line; a ResizeObserver keeps the height in sync when the bar wraps in narrow windows. The wheel over
  the menu or its scrim no longer scrolls the page: the menu scrolls only itself when the window is too short.
- **Search page**: the artist card keeps only "Open artist" (as on the board). "Also N in Telugu →" moved to the action
  row's meta line. Rows on Year and Search gained the ⋯ column.
- Media keys and Space work as in §4.6. Previous onto a song that refuses embedding skips forward again (the existing
  skip rule), so Previous can look stuck on such a song.
- `pnpm typecheck` and `pnpm test` pass (378). The browser was driven keyboard-only (agent-browser) for Hindi and
  Telugu at 1440 and 800 px. All four §5 journeys reached Play by keys: Romantic · 2010–14 (6 presses from a cold
  load), 2012 · Romantic, Arijit Singh · Romantic · 2013–2016, and a search result. Also checked: the menu, Now
  playing, Back out of a long list, focus kept through a forced poll, the ring on every Tab stop, Tab order matching
  the visual order, the pin, and hover ⋯.
