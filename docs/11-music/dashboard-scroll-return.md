# Music dashboard: Back returns to where you were — plan

Status: **built 2026-12-08** (user request and approval the same day; causes measured in phone emulation; revised after
two agent reviews; the user accepted the recommendations in §3.1, §3.2 and §6). Build notes: §8. Verified in Chrome
emulation (iPhone 12 and a 1600 px window); the first real-phone check failed and was fixed (§8); Home → a list → Back confirmed on the user's Android phone the same day. Dashboard only
(`engine/src/music/dashboard.html`): no engine, catalog, playlist, weekly-run or YouTube quota change. Extends the phone
navigation contract in `dashboard-mobile.md` §3.2.

## 1. Problem (user, 2026-12-08)

On the phone, scroll Home down to All-time hits, open it, press Back: Home comes back **at the top**. The user has seen
the same on Albums → an album → Back, and on Years → play a song → Back. Wanted: Back (device Back, edge swipe, the
on-page "‹" link, the player's minimise) lands at the scroll position the page was left at, everywhere in the app.

## 2. Causes (measured 2026-12-08, Chrome emulating an iPhone 12, 390 px, live dashboard)

Four separate causes. The first one breaks paths the code already tries to restore.

| # | Cause | Paths it breaks | Measured |
| --- | --- | --- | --- |
| C1 | **The browser's own scroll restoration.** On phones each layer is a history entry (§3.2). On Back the browser restores the scroll position it saved for that entry (`history.scrollRestoration` is `auto`). The entry was saved after `nav()` had already scrolled to the top, so the browser writes 0 over the app's correct restore. | Every device-Back return on phones: Albums → album, Artists → artist, Charts → a page, Home row → a page | Albums at 1,500 px → album → Back: **0**. Same run with `scrollRestoration = 'manual'`: **1,500** |
| C2 | **Home tile pages save no position.** `openHome()` keeps no scroll position, and every way back (device Back via `closePage()`, the "‹ Home" link via `go('home')`, Esc via `goBack()`) redraws Home at the top. | Home → New hits, All-time hits, Moods, Made for you, Daily Mix, Favorites → Back. On the web too: Home at 900 px → Party → "‹ Home": **0** | ✓ |
| C3 | **The on-page "‹" links work like tab switches.** "‹ Albums · 2023", "‹ Artists", "‹ Home", "‹ Charts" are `data-place` buttons, so they go through `go()`, which always opens at the top. | Every page's back link, on every layout | From the code |
| C4 | **Closing the player moves focus back, and that scrolls.** Closing returns focus to the element that had it before the player opened (`playerReturn`). When the tap that played the song did not focus the row (normal on iPhone Safari, where a tap does not focus a button), that element is whatever the page focused when it was drawn: on a Year page, the year chip near the top. Focusing it does not scroll by itself (`preventScroll`), but `focusEl()` then scrolls on purpose to bring it into view: here, to the top. | Any list → play → Back or minimise, when the tap did not focus the row | Year at 1,500 px, row not focused → Back: **0**. Row focused (Android-style tap): **1,500** |

What already works: the code saves positions for pages opened from Home rows (`S.from.y`) and from the Artists and
Albums lists (`pageReturn`). C1 is what defeats it on phones. Overlays (⋯ menu, More sheet) do not move the page.

## 3. The rule

**Opening something new starts at the top. Going back, or coming back to a tab, returns to where you left it.**

### 3.1 How long a position is kept, and what resets it (user, 2026-12-08: accepted as proposed)

- **Kept** in the page's memory while the page stays open: across tab switches, the player, pages and language
  switches. Never written to storage or the URL. No timer. The rule for coming back after 10 minutes away
  (`dashboard-mobile.md` §3.10) is unchanged.
- **Reset by**
  - **Reload or closing the app.** If the phone unloads a backgrounded tab, the app reopens at the top as after any
    reload.
  - **Tapping the tab you are already on**: scrolls it to the top and forgets its position. On the web, the same for
    the current rail item. The **More sheet's pages** (Artists, Charts, History, Health) count as tabs: they remember
    their position, and picking the one you are on resets it.
  - **Opening a page fresh** from somewhere else (All-time hits from its Home tile, an artist from a row). Forward
    opens always start at the top.
- **Not changed: chips and filters on a page.** A mood, year or era chip, the ♥ filter, the year picker and the
  language switch redraw the page in place today without scrolling, and the page stays where it is. They stay that
  way; they are neither forward opens nor returns. (An earlier draft said they "start at the top, as today": the code
  does not do that.)
- **Content that changed underneath** (the weekly run, a refresh, a shorter filtered list): the restore clamps to the
  end of the page.

### 3.2 Scope: phone, web and TV (user, 2026-12-08)

The user wants the rule on the web and the TV too, and finds the web's current behaviour already fine. The web shares
C2 and C3 (measured: Home → Party → "‹ Home" returns to the top). The shared fix changes, on the web:

- "‹" links and Esc from a page opened from Home return to where you were, not the top.
- The rail remembers each place's position.
- Back to another language's screen opens at that language's saved position (top on a first visit). The language
  switch itself still keeps the current position (§3.1).

### 3.3 Back depth stays as it is (user, 2026-12-08)

Back depth is one page today. On phones there is one `page` layer and one `pageReturn`. So Artist A → ⋯ → Artist B →
Back goes to the place A was opened from, not to A. The one deeper trail that already works is Home → a Home tile page
→ a page → Back → Back: the tile page's `page` layer is pushed again when it is redrawn. This plan restores the
**position** on every return that exists today. It does not add Back steps. A full trail (Back walks every page you
opened) needs a navigation stack of saved places, not just scroll positions: a separate item.

## 4. Design

1. **Turn off the browser's restoration** (`history.scrollRestoration = 'manual'`) so the app is the only thing that
   restores (fixes C1).
2. **Scroll identity.** `screenKey()` is too coarse: every artist is `artist`, every album `album`, every year page
   `years`. Positions are kept under an identity of **language + place + the item shown**: the Home list key (or
   `home`), the artist ID and role, the album ID, the year or era, the tab name; search keeps one slot per query.
   Chips and filters (mood, ♥, era on an artist) are **not** part of the identity. They change the list in place
   (§3.1), and a return clamps if the list got shorter.
3. **Capture at the navigation boundary, not with a scroll listener.** Every navigation (forward open, return, tab
   switch, "‹" link) first takes a synchronous snapshot of the outgoing screen: its identity, taken from the screen as
   last drawn, and `scrollY`. This happens before `S` changes and before anything scrolls. Programmatic scrolls
   (`nav()`'s scroll to the top, redraws, a restore that runs before the rows are in) are never recorded. One save
   point replaces `lastNav`, `homeFrom().y` and `pageReturn.y`.
4. **Forward** opens scroll to the top, as today.
5. **Returns** restore the saved position after the screen is drawn. Returns are device Back, the "‹" links (rebuilt
   as returns, not `go()`), Esc and keyboard Back, `backHome()`, closing the player, and switching to a tab. Fixes C2
   and C3.
6. **Long lists draw 200 rows at a time.** A return first draws rows down to the saved position, then scrolls there.
7. **Focus never scrolls on a return.** `focusEl()` already focuses with `preventScroll`, then scrolls on purpose
   (`scrollTo` to the top when the element is near the top, otherwise `scrollIntoView`). That deliberate scroll causes
   C4, and it would overwrite every restore that goes through `focusPage('memo')`. On every return, including closing
   the player, focus is placed without that scroll (`focusEl(el, false)`), and the restored position wins. The one
   exception is the remote's D-pad (`keyNav`): if the focused element is off screen after the restore, it is brought
   into view so TV focus is never hidden.
8. **Order on a return:** draw → draw rows down to the position → restore the position → place focus without
   scrolling.

**Unchanged on purpose:**

- History entries still only mark layers (§3.2 of the mobile plan); the place itself stays in `S`.
- After a reload: the place, scope and queue restore as today; scroll positions do not.
- **Go to list** still jumps to the playing song (row 5): a deliberate jump, not a return.
- The 60 s refresh keeps its position (`keepY`).
- Chips and filters keep the page in place (§3.1).

## 5. Work

1. `scrollRestoration = 'manual'`.
2. Scroll identities, and the snapshot at every navigation boundary; remove `lastNav`, `homeFrom().y`, `pageReturn.y`.
3. Restore on every return path; rebuild the "‹" links as returns.
4. Draw lazy rows down to the saved position before restoring.
5. Focus without scrolling on returns and on closing the player; D-pad exception.
6. Tab and More-page memory and their resets (§3.1).
7. Docs: amend `dashboard-mobile.md` §3.2 (Back lands where you left, on every path; tabs remember) and mark this
   plan built.

## 6. Decided: Back does not walk the full trail yet (user, 2026-12-08)

**Should Back walk the full trail?** For example: Artist A → Artist B → Back → A → Back → the list.
**Recommendation:** not in this build. Ship the position fix first. It fixes everything the user reported, and every
return that exists today lands in the right place. Plan the navigation stack (saved places and positions, one history
entry per page) as its own item if the one-level Back still bothers the user. **Tradeoff:** until then, a page opened
from another page goes back to the first page's origin.

## 7. Verification

- Phone emulation, and the user's phone over Tailscale (an iPhone-style tap that does not focus, and an Android tap
  that does). Every path in §2, with device Back, the "‹" link and the player's minimise.
- Web and TV (D-pad): the same paths. Focus stays visible on the TV.
- Deep positions: the bottom of a long year list (past the first 200 rows), a language switch and back, a list that
  got shorter, and a restore before thumbnails load (images that have no fixed size can shift the page after the
  restore).
- Identity: Artist A at 1,200 px → Artist B scrolled → back to A lands at 1,200 px, not B's position.
- Consecutive device Back presses through Home → a Home tile page → a page → Back → Back: each step lands at its
  saved position.
- Resets and non-resets: tapping the current tab or More page resets; a forward open of a page with a saved position
  starts at the top; chip, filter, year picker and language changes keep the page where it is.
- No regressions: Go to list, the 60 s refresh, the ⋯ menu, the More sheet, Recent's sideways pages.
- Today's dashboard tests do not run the page's script (a broken comment in it went unnoticed on 2026-12-08), so the
  proof is the browser run. Add a test if the setup allows it.

## 8. Build notes (2026-12-08)

- **One memory, saved at the boundary.** `ymem` (scroll identity → `scrollY`) and `scrollId()` sit above
  `renderBrowse()`. `saveY()` runs at the start of every click, key, `popstate` and search query, so the outgoing
  page's position is saved before `S` changes. Nothing listens to scroll events. `history.scrollRestoration` is
  `manual`.
- **Returns** call `navBack()` (draw, then `restoreY()`: draw lazy rows until the page is tall enough, then scroll).
  Returns are `go()` (tabs, rail, More pages, every "‹" link), `backHome()`, `closePage()`, `goBack()` and
  `clearSearch()` when it draws. `go()` on the place you are already on, at its top level, scrolls to the top and
  forgets the position. `homeFrom()` and `lastNav` no longer carry a position.
- **Quiet focus.** On a return and on closing the player, focus goes through `focusQuiet()`: no scroll, except with the
  D-pad (`keyNav`) when the focused element is off screen.
- **Found while testing, fixed: a nested Back closed two pages.** Home → a Home list → an artist → Back skipped the
  Home list and went to Home. The `popstate` handler closed layers in a loop until the history depth matched, and going
  back to the Home list re-opens its own `page` layer, so the loop closed that too. It now closes only the layers that
  were open when Back was pressed. This bug predates the scroll work.
- **Real Android phone, first try failed (user, 2026-12-08).** A temporary readout (`#scrolldebug`) on the user's
  Android 17 phone showed the app restoring Home to 1,281 px, then Chrome moving it to 0 about 100 ms later, with
  `history.scrollRestoration` reading `auto` despite being set to `manual` at load. Emulation never showed this. Fix:
  set `manual` again on every pushed entry and on every `popstate`, and **hold the restored position for 0.5 s**,
  putting it back if something else moves it. Any touch, wheel or key releases the hold at once, so it never fights
  the user. A D-pad focus scroll on a return updates the held position instead of being undone. Verified in emulation
  with a forced jump to the top 100 ms after Back (held at 1,100 px) and a touch right after Back (left alone). The
  user scoped the must-fix to Home → a list → Back (Albums optional). The user confirmed it on the phone the same day; the readout was removed.
- **Sideways rows too (user, 2026-12-08; built the same day).** After the phone fix the user noticed that All-time
  hits, scrolled sideways to Dance, came back at the right height but with the row at its start. Now `saveY()` also
  keeps each sideways row's position (Home's rows, Recent's pages: `.hrow`, `.harts`, `.rpages`, keyed by section and
  place in it), and returns put it back. Picking Home while on Home resets the rows as well; Home's own redraws
  (the 60 s refresh) already kept them. Verified in phone emulation (All-time hits at Dance, 502 px, device Back: kept)
  and on the web (New albums and Eras scrolled to their end, "‹ Home": kept); re-tapping Home: page and rows at the
  start. Real-phone check pending.
- **Small extra:** the first query of a search opens its results at the top. Before, they opened at the page's old
  position, part-way down.
- **Verified in emulation (2026-12-08), all landing at the position left:** Home → a Home list → device Back and
  "‹ Home" (900 px); Albums → album → device Back and "‹ Albums" (1,500 px); Years → play a song (row not focused, the
  iPhone case) → Back and ⋯ minimise (1,500 px); Home → Home list → artist → Back → Back (800, then 900 px); the Mixer
  at 70,447 px of 902 rows → Home tab → Mixer tab (rows drawn again, position kept); Albums → search → Back (1,400 px);
  Charts through More, left and picked again (1,300 px), picked while on it (top); a tab tapped while on it (top); a
  year chip (stays where it was). On the web: Home list → "‹ Home" (900 px), rail places remember and reset, Albums →
  album → "‹" (1,500 px). With the D-pad, Esc back to Home kept 900 px with the focused tile in view.
- **Not yet checked:** the user's phone (an iPhone-style tap and an Android one), a real TV remote, closing the docked
  player on the web, a language switch and back, and a restore before thumbnails load.

