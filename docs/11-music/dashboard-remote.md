# Music dashboard: remote (D-pad) flow — plan

Status: **design approved, not built** (user, 2026-12-05). Canvas: "Music catalog dashboard redesign", row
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
| Collapsible menu | 72 px icon strip by default; expands to 280 px **over** the page (no reflow) when focus moves into it. A pin keeps it open with a mouse (remembered). No hover expand. |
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

| Page | Order |
|---|---|
| Listen | Recent → tiles → Years → Play/Shuffle → rows |
| Years map | column headers → era and year cells (a 2-D grid; no change) |
| Year | ◀ 2012 ▶ → Mood → Play/Shuffle → ranked rows |
| Artists list | Singers / Music directors → rows |
| Artist | Mood → Years → Play/Shuffle → rows |
| Search | artist card → Mood → Years (+ below-the-cut) → Play/Shuffle → rows |
| Health | presets → size input → Preview / Reset (desktop only) |

Rules on every page:

- **Arrows** move focus to the nearest control in that direction (spatial navigation). **OK/Enter** activates.
  Moving focus never changes a list; only OK does.
- **Left** from the leftmost control opens the menu; **Right** or **Back** closes it and returns focus where it was.
- **Back** (Escape / Backspace when not typing / the TV Back key): from a row → the action row; from the action row →
  the menu; on a Year page → the Years map; in the player → the list (unchanged).
- **Opening a page** focuses its current choice (the selected tile, the year, the first chip), not the search box.
- **Each page remembers** its last focused control; coming back restores it.
- **Visible focus ring** on everything (3 px ring with a dark gap); never lost after a re-render or a data poll.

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
- Initial focus per page as in §3. Back behaviour as in §3.

### 4.4 Collapsible menu
- Collapsed 72 px strip by default at every width (today's ≤1000 px layout becomes the default).
- Language switch shows हि / తె glyphs (load Noto Sans Devanagari and Noto Sans Telugu, 500–600 weights).
- Expand over the content when focus enters, with a scrim; collapse when focus leaves.
- Pin button (expanded only) keeps it open and pushes the content; saved in `localStorage`.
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
