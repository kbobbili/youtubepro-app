# Music dashboard: five fixes (2026-12-10) — plan

Status: **built 2026-12-10 on the dev server (4174), uncommitted, not deployed; F2 skipped.** User list, same day; the
user answered the open questions the same day (§Decisions). Build notes at the end. Dashboard only (`engine/src/music/dashboard.html`): no
engine, catalog, playlist, weekly-run or YouTube quota change. Develop on `pnpm music dev` (4174); deploying to 4173
(`pnpm music prod`) interrupts listeners.

| # | Fix | Size | Spec to update |
| --- | --- | --- | --- |
| F1 | Mouse wheel sets the volume on the open (full-page) player too | S | `dashboard-player-polish.md` |
| F2 | ~~Album opened from Home's Recent → Back returns to Home~~ **skipped** (user unsure it happens) | — | — |
| F3 | Mixer: drop the top singer / music director cards when one year is chosen | XS | `dashboard-mixer.md`, `charts-weekly.md` |
| F4 | Search: list every matching album and artist, not one card plus "Also matching" links | M | `dashboard-list-box.md` §5.2 |
| F5 | Search: replace "Top matches" with one **Artists** box and one **Albums** box, each across all languages | (with F4) | `dashboard-list-box.md` §5.2 |

Order: F3, F1 (small, independent), then F4 + F5 together (one rewrite of `renderSearch`).

## F1. Wheel volume on the open player (web)

**Today.** The wheel over the docked video preview or the right-side column changes the volume (up louder, down
quieter, 5 per notch, the slider shows while it moves). The handler returns early when the player is open
(`if (P.open || isPhone() || …) return;`), so on the full-page player the wheel does nothing.

**Change.** Let the same handler run when the player is open on the web:

- Drop the `P.open` guard; keep `isPhone()` and the empty-queue guard.
- Do **not** take the wheel when it is over something that scrolls: the open list panel (`#pList`) and the Up next
  strip. There the wheel keeps scrolling. Check with `e.target.closest('#pList, <strip selector>')`.
- Show the volume where the open player shows it (its own slider in the control deck), and wake the hidden deck the
  same way pointer movement does, so the change is visible. The `.vshow` class today targets the preview/column
  slider; add the open-player equivalent.
- One volume setting stays the single source of truth (`volBy`, `mc.vol`): bar, preview and full player stay in step.

**Check.** Full player open: wheel up/down moves the volume and shows the slider; the page behind never scrolls; the
list panel and Up next strip still scroll; trackpad (pixel deltas) moves smoothly; docked/column behaviour unchanged.

## F2. Back from an album opened from Home's Recent — skipped

**Skipped 2026-12-10 (user):** not sure the problem really happens; not built. The analysis below stays for if it
comes back.

**Report.** Home → Recent → an album → the album page → Back ("‹") → the **Albums** list. Expected: Home.

**Likely cause (to confirm first).** A Recent card only plays. The album page is then reached through **Go to list**
(the player's / mini bar's list chip, `openQueuePage()`), which explicitly clears the origin
(`Object.assign(S, { from: null, … })`). With no origin, the album page's back link is its own "‹ Albums · year",
and `goBack()` / phone `closePage()` fall back to the Albums list. Every other way onto a page from Home (tiles,
rows, the ⋯ menu's Album) records `S.from = homeFrom()`, so Back works there.

**Step 0.** Reproduce on 4174 and confirm the path (Recent card → Go to list → Back). If the user reached the page
another way, fix that entry point instead; the rule below is the same.

**Change.** In `openQueuePage()`, record where the user was before it navigates: capture `homeFrom()` before
`clearSearch()` and set `S.from` to it instead of `null` (only when the target page is not that same Home page).
Then the existing machinery takes over: the "‹ Home" link replaces the page's own back link, `goBack()` and phone
`closePage()` call `backHome()`, and Home comes back at its scroll position (`dashboard-scroll-return.md`).

**Rule (invariant to keep).** A page opened from Home or Charts, by any route, goes Back to Home or Charts. Go to list
opened from anywhere else keeps today's behaviour (the page's own parent). A full multi-step Back trail stays deferred.

**Check.** Web and phone emulation: Home → Recent album → Go to list → ‹ / Esc / device Back → Home at the same
scroll position. Same for a Recent artist, Mixer and Charts entry. Go to list from the Albums list → Back → Albums.

## F3. Mixer: no top artists when one year is chosen

**Today.** Choosing a single year in the Mixer adds two cards to the box header: "Top singer" and "Top music
director" (`yearFacts()`, carried over from the retired Year in songs).

**Change.** Remove them: drop the `facts` line in `renderListen()` and delete `yearFacts()` and its `.yfacts` /
`.acard` CSS if nothing else uses them (check the admin view and Artists first). Update `charts-weekly.md`, which says
those cards now live in the Mixer header, and the Mixer spec.

**Check.** Mixer on one year and on a range: header is the title, mood chips, year picker and Play row only.

## F4 + F5. Search results: Artists and Albums boxes

**Today.** Search draws: the query as the title → a **Top matches** box with one artist card and one album card, each
followed by up to five small "Also matching" links → a songs box per language ("Hindi songs", "Telugu songs").

**New layout** (songs boxes unchanged):

```text
“query”
┌ Artists ──────────── N ┐   one box, all available languages, singers and music directors
│ row · row · row …      │
└────────────────────────┘
┌ Albums ───────────── N ┐   one box, all available languages
│ row · row · row …      │
└────────────────────────┘
┌ Hindi songs ┐ ┌ Telugu songs ┐   as today
```

**Artists box.**

- One row per matching person across all available languages; singers and music directors together. Each row: avatar
  initials, name, role ("Singer" / "Music director", or both when the person is both), song count and years, and a
  language tag when the row is not in the current language. The row opens the artist page in its main role, switching
  language when needed (existing `data-artist`, `data-role`, `data-alang`).
- Order: current language first, then most catalog songs (today's sort).
- Language-agnostic box, but a person present in all available languages: if artist ids match across languages, show one row
  per language (each opens a different catalog) — confirm in data before deciding to merge.

**Albums box.**

- One row per matching album across all available languages, the Albums list row style: thumbnail, film, year, music director,
  song count, language tag when not the current language. The row opens the album page (existing `data-album`,
  `data-alang`).
- Order: current language first, then views (today's sort).

**Both boxes.**

- A box appears only when it has matches; the title is the plain group name ("Artists", "Albums") with the count as
  meta. No "Top matches" box, no "Also matching" links, no cards.
- Long lists: the first 5 rows, then a "Show all N" control that expands the box in place (user, 2026-12-10).
  Short queries like "a" can match hundreds of artists, so an expanded box renders in chunks like other long lists.
- Rows are D-pad/keyboard focusable like other list rows (focus and Back: below).
- Phone: same boxes, compact rows (`--ph-k`); no explainer text (memory: no helper sentences in the UI).
- Remove now-dead code and CSS: the `.artistcard` / `.albumcard` / `.tmatch` / `.also` search styles and the click
  handler that opens a card from anywhere on it — check the Artist page's own card before deleting shared CSS.

**Chunked rendering, one loader per box (review, 2026-12-10).** `mountRows` today holds one observer, one
loaded-row count (`lastMount`) and one "load more" (`mountMore`) for the whole page; each call disconnects the
previous one. Three long boxes on one page would stop each other loading. Change it to return a loader per host:

- Each call gets its own sentinel, observer, shown count and `more()`; the loaded count is remembered per key (a map,
  not one `lastMount`). A redraw of the page disconnects all of the page's loaders, not just the last one.
- Keyboard loading: Down past the last rendered row loads the next chunk of **the box that row is in** (the loader
  is found from the focused row's host), not whichever list was mounted last.
- Scroll return keeps working per box: each box's loaded count survives a redraw, so the restored position has rows.
- Keys: `search|<lang>|<query>|songs`, `…|artists`, `…|albums`; other pages keep their keys unchanged.
- **All three callers of today's global `mountMore()` move to the per-box loader** (review 2, 2026-12-10):
  - keyboard Down past the last row: the focused row's box;
  - `restoreY()` (scroll return): loads chunks of **every** loader on the page, top to bottom, until the page is tall
    enough for the saved position;
  - `scrollToPlaying()` (Go to list): loads chunks of the loader whose list holds the playing song until its row exists.
- Other pages have one loader, so they behave as today; the regression checks cover them (below).

**Focus and Back (review, 2026-12-10).** Artists and Albums have no Play row, so each box gets its own entry point:

- **Box entry:** the box's first row. The "Show all N" control sits under the fifth row, so Down from row 5 reaches it;
  once expanded it is gone and the rows continue.
- **Initial focus** when search results draw: the first Artists row, else the first Albums row, else the Songs box's
  Play entry (today it targets `.artistcard` / `.albumcard` buttons, which go away).
- **Back from a row:** to the first row of its own box (Artists or Albums); a Songs box keeps going to its Play entry.
  Back on a box's first row does what Back does on the page itself (`goBack()` falls through). This holds for boxes
  with 5 or fewer rows, collapsed boxes and expanded boxes. `goBack()` finds the box from `[data-sec]`, so each box
  gets one (`search:artists`, `search:albums`) and its entry is marked `data-entry`.

**"Show all" state (reviews, 2026-12-10).** Expansion is kept in its own cache, not in `S.sc.search`, because opening
an artist or album calls `clearSearch(false)`, which resets `S.sc.search`. The cache is keyed by query + language and
holds `{ artists, albums }` (expanded or not). A redraw (data refresh, mood change) keeps a box expanded, keeps its
loaded rows and puts focus back on the same row. A new query or a language switch starts collapsed. The cache holds
only the current query; it is dropped when search is left by any other route.

**Back from a result returns to the results (review 2, 2026-12-10).** Today it does not: a page opened from search
records no origin (`homeFrom()` is null while a query is open), so Back goes to the page's own parent (Artists or
Albums list). New: opening an artist, album or song-row link from search results records a search origin: query,
language, the expansion cache entry, the focused row's key and the scroll position. Back from that page (‹ link, Esc,
phone device Back via `closePage()`) restores the query and language, redraws the results expanded as they were, and
puts the scroll position and focus back. The ‹ link names the search ("‹ “dil”"). Opening a result in another
language switches the global language (ADR-026); Back switches it back to the search's language.

**Focus keys (review 2, 2026-12-10).** IDs can repeat across languages, and today's row focus key has no album identity.
Every Artists and Albums row gets an explicit `data-fk` of **type + language + ID**: `sa:<lang>:<artistId>`,
`sb:<lang>:<albumKey>`. Focus restore after a redraw or Back uses that key only.

**Check.** Queries that hit only songs, only an artist, many albums in all available languages ("dil"), one letter, and nothing
("No matches" still shows). Expand both
Artists and Albums on a one-letter query: each, and the Songs box, loads past 200 rows on scroll and on Down. Focus
row 30 of an expanded box, force a redraw (refresh): still expanded, focus on the same row. Back from rows of each box
lands on that box's first row. New query: both collapsed.

Added by review 2:
- **Expand → open result → Back:** with Artists expanded and focus on row 12, open it, press Back (‹, Esc, phone
  device Back): same query, Artists still expanded, focus on row 12, same scroll position. Same for Albums.
- **Other-language focus:** focus a Telugu album while browsing in Hindi, force a redraw: focus stays on that Telugu
  row, not a same-ID row in another language. Open it and Back: language back to Hindi, focus on the same row.
- **Loader regressions on existing pages:** scroll return on a long Mixer list (all years, beyond 200 rows) and on
  an artist page; Go to list from a playing song beyond row 200 on the Mixer and on search Songs scrolls to it. Opening another language's album or artist switches the global language (ADR-026). Recent
and Go to list for search queues unchanged. Update `music-dashboard.test.ts` (or a search test) for the new boxes.

## Decisions (user, 2026-12-10)

- F4/F5: 5 rows, then "Show all N".
- F4/F5: box order Artists → Albums → song boxes.
- F2: skipped.
- Codex review accepted (2026-12-10): one loader per box, defined focus and Back, "Show all" kept in state, "all
  available languages" (English included).
- Codex review 2 accepted (2026-12-10): expansion kept outside `S.sc.search`, Back from a result returns to the
  results (new behaviour), focus keys of type + language + ID, every `mountMore()` caller migrated.

## Done when

The F1, F3 and F4/F5 checks pass on 4174 (web 1600 px and phone emulation), `pnpm test` is green, the listed specs are updated,
and the user confirms on the device before `pnpm music prod`.

## Build notes (2026-12-10)

✓ = verified in Chrome on the dev server (1600 px window), signed in as a dev owner.

- **F3:** `yearFacts()` and its `.yfacts` / `.acard` CSS removed; the Mixer header is title, chips, years, Play.
- **F1:** the wheel guard now skips only phones, an empty queue, and the open player's list (`#pList`). ✓ Open
  player: 300 px down → volume −15, 100 up → +5, page did not scroll. ✓ A wheel event on a list row: volume unchanged,
  not prevented (the list scrolls). **Deviation:** the Up next strip is not excluded: it pages with its arrows and
  never scrolls, so the wheel sets the volume there too.
- **Loaders:** `mountRows` returns one loader per list (own observer, sentinel, count by key); `resetMounts(refresh)`
  replaces the old global reset. `mountMore(row)` (Down), `mountMore()` (scroll return: first list with rows left, top
  to bottom) and the list holding the playing song (Go to list). ✓ "a": Artists 1,646, Albums 2,580, Songs 2,219
  entries; each loaded past 200 alone (Down on album row 200 → 400 albums, focus on row 201; scrolling Artists and
  Songs loaded those only). ✓ Go to list on a song at row 500 of the Mixer and row 450 of search Songs: found, at row 5.
- **F4/F5:** ✓ "dil": Artists 9 (5 + Show all 9), Albums 34 (5 + Show all 34), Hindi songs, Telugu songs. ✓ Show all
  Albums → 34 rows, focus on row 6. ✓ Open album row 12 → ‹ → same query, Albums expanded, scroll 731 → 731, focus on
  row 12. ✓ A Telugu album from the Hindi search → Esc → Hindi search, focus on that Telugu row. ✓ Refresh with focus
  on Artists row 8 (Telugu) and on a Telugu album: focus kept. ✓ Back on Artists row 4 → row 1; Back on row 1 →
  the menu (Back on the page); Back on a song row → Play.
- **Origin:** `homeFrom()` returns a search origin while a query is open, so the ⋯ menu's Album / Artist / year
  links from a search row also come back to the results.
- **Seen, not caused here:** a synthetic Mixer test (scroll to row 700, Home, then Mixer) came back at 125 px, the
  same on the code before this change. Not investigated; may be how the test drove focus.
- Tests: `engine/test/music-search-page.test.ts` (source checks); full suite 722 passed.
- Specs: `dashboard-list-box.md` §5.2, `dashboard-player-polish.md` §4.2, `charts-weekly.md` §1.
- ○ Phone check (390 px rows, device Back from a result) and the user's look on a real device, then `pnpm music prod`.
