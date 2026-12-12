# P4a: splitting `dashboard.html` into modules

**Status:** done (2026-12-11): in production; phone open from closed 2.2 → 1.0–1.1 s (`performance-optimizations.md` §3). Approved by the owner after two reviews (Codex and a second Claude agent); decisions in §10.
Built 2026-12-11 (§11): tests, module guard and the browser check pass on the dev server; production restart and the
phone measurement (§8) are next. Phase P4a of `performance-optimizations.md` (§2 P4a); framework-free per ADR-035; the data
contract it carries over is ADR-036.

**Goal:** `dashboard.html` (6,905 lines: ~1,480 CSS, ~5,250 JavaScript) becomes a short page shell plus 8 CSS files
and about 30 native ES modules, with **no change in behaviour**. The files are cached on the device, so a phone stops
downloading the whole page on every open, and the short shell is what P2's identity step needs.

## 1. How an open changes

```text
today:  GET /              no-store, ~150 KB compressed, every open

after:  GET /              no-store, ~10 KB shell: head, body markup, the CSS links,
                           one modulepreload link per module, the main.js tag
        GET /assets/<ver>/*  every CSS file and module in one parallel round;
                           public, max-age=1 year, immutable: downloaded once per release
```

- **One version for the whole set.** `<ver>` is the page version: a hash over every served file, the shell included.
  Any edit to any file changes every URL, so a release is downloaded once and old and new files never mix. Revisit
  when Moviez adds its own files (P4c), so a Muzic edit doesn't invalidate Moviez's cache.
- **Every module is preloaded from the shell.** A browser finds a module's imports only after downloading that
  module, so a chain `main.js → router.js → lists.js → …` would cost one round trip per level, and over Funnel round
  trips are most of a cold open. The server already has the fixed file list, so the shell lists every module as
  `<link rel="modulepreload">`: everything downloads in one parallel round.
- **Imports need no rewriting.** Modules import each other by relative path (`./state.js`), which stays inside the
  same `<ver>` folder. Files are served byte for byte as stored.
- **Only the shell is rewritten when served:** the server writes the version into its tags (today's
  `__MZ_PAGE_VERSION__` mark). The page reads its own version from its script's address (`import.meta.url`), so the
  "newer page version: reload at a quiet moment" check keeps working.
- **An old version is a 404, and the page recovers by itself** (§6). Production holds only the current set, so a page
  never runs old and new files together.
- **Production serves every file as it was at start** (today's `pageAtStart` rule, extended to the set) and
  compresses each file once at start. Dev reads the files on every request, so an edit shows on a reload.
- **Security:** the route serves only names from a fixed list; no path on disk is built from the URL. The files hold
  no data and are public like the page. The security policy already allows same-origin scripts and styles
  (`'self'`) and inline script (the recovery handler); it needs no change.
- **The move to `/muzic/` later** (`kapps-platform.md` §2) is unaffected: the shell links `/assets/…` by absolute
  path and the modules import each other relatively.

**Expected speed gain: modest, and to be proven both ways (§8).** The page takes 0.3 s on a warm connection and 1.3 s
cold, so the Funnel connection setup is most of it, and caching does not remove that. Estimate 0.2–0.5 s off a cached
cold open. A first open after each release downloads the whole set again; with preloading that is one extra parallel
round, and it must be no slower than today.

## 2. Where the files live

A new folder `engine/src/web/`, with two subfolders: `core/` (the logic with no DOM) and `pages/` (one module per
page). No `shared/` and `muzic/` split yet: the modules marked "shared" in the plan still know Muzic's queue and moods
until P4c separates them. `dashboard.html` stays where it is as the shell, so the server's page route keeps its path.

## 3. CSS: contiguous slices in today's order

| File | Today's lines | Holds |
|---|---|---|
| `tokens.css` | 19–28 | `:root` colours and fonts |
| `sizes.css` | 30–98 | WEB SIZES, PHONE SIZES |
| `base.css` | 99–127 | reset, scrollbars, focus ring |
| `shell.css` | 128–273 | rail, boxes, list box, peek stickers |
| `pages.css` | 274–454 | charts, rows, bubbles, Health, mood through the years |
| `player.css` | 455–777 | web player, Now playing column, deck, Up next strip, list |
| `phone.css` | 778–1122 | top bar, tabs, More sheet, phone rows, mini bar, phone player, hearts, glow |
| `home-people.css` | 1123–1497 | Home rows, More page titles, History bars, People, person page, signed out |

The shell links them in this order. **Why slices and not topics:** sorting rules by topic would reorder the cascade,
and rules of equal specificity would quietly change which wins. P4b and P4c reorganise by topic, checked with
before/after screenshots.

## 4. JavaScript: one module per area of today's script

The split is driven by **which top-level names each module owns**, not by line ranges: several areas are
interleaved in today's file (the player's listeners sit on both sides of the page-wide handlers; list helpers sit
inside the routing section). The line numbers below are only a guide to where each area mostly lives.

| Module | Mostly from (today's lines) | Owns |
|---|---|---|
| `core/mood.js` | `mood-core` block | `loadGate`, `moveMood` |
| `core/person.js` | `person-core` block | queue keys, legacy queue move, person reload rule |
| `core/listener.js` | `listener-core` block | `makeListener`, `recipeKeyOf` |
| `core/listen.js` | `listen-core` block | `makePlayCounter` |
| `core/history.js` | `history-core` block | History and admin views |
| `core/charts.js` | `charts-core` block | weekly charts, milestones |
| `util.js` | 1662–1720, icons | `$`, `esc`, formatting, thumbnails, colour constants; imports nothing |
| `state.js` | 1671–1704, `FAV`, `SECS` | `S`, `Q`, `P`, `V`, `ME`, `vidIndex`, `lang()`, storage keys, the reloaded page; imports only `util.js` |
| `data.js` | 1722–1983, 2664–2725, 6898–6901 | load, poll, page version, timing marks, person change, `derive()` (P2 rewrites this) |
| `favorites.js` | 3614–3755 | listener layer, play counter, hearts, Home background |
| `router.js` | 2726–2914, 2985–3060, 5513–5612 | scroll return, routes, `renderBrowse`, rail, `nav`/`go`, Back |
| `lists.js` | 2915–2984, 3061–3347 | rows, chunked mounting, chips, narrowing bar, title band, peeks, recipes, Recent (P4c's start) |
| `pages/home.js` | 3756–4118 | Home, eras, Favorites, Daily Mix |
| `pages/mixer.js` | 3348–3379, 3473–3485 | Mixer, year chips |
| `pages/search.js` | 3380–3472, 5763–5774 | Search, leaving search |
| `pages/history.js` | 3486–3568 | History |
| `pages/albums.js` | 3569–3613 | Albums, an album |
| `pages/artists.js` | 4119–4244 | bubbles, an artist |
| `pages/charts.js` | 4245–4539 (core excluded) | Charts |
| `pages/health.js` | 4540–4693 | Health |
| `pages/people.js` | 6508–6862 | People, a person's page, invite dialog |
| `menu.js` | 4694–4818 | row ⋯ menu, mood corrections |
| `player.js` | 4819–5085, 5190–5512, 5760–5859 | embed, queue, volume, Media Session, motion, mini bar, strip, player controls |
| `player-phone.js` | 5086–5189, 5860–5991 | drag to minimise, swipes, press and hold, mini bar taps |
| `layout.js` | 5992–6187 | screen class, picture-in-picture, full screen, More sheet, Back layers, sticky bar |
| `remote.js` | 6189–6507 | D-pad navigation, focus memory, rail open/close, keys |
| `events.js` | 5624–5759 | the page-wide click and change handlers |
| `signin.js` | 6863–6897 | signed out, invite redeem |
| `main.js` | (new) | the start-up steps, in today's order (§5) |

The six core blocks are self-contained already (their `*-core:begin/end` markers) and move as they are, with
`export` added. The split script takes the ownership list as input and fails on any top-level name that no module
owns or that two modules own.

## 5. Rules that keep behaviour the same

**Start-up replays today's file order, step by step.** Today's script runs about 100 top-level statements that do
something (listeners, timers, `applyLayout()`, mutations of `S`, restoring the queue, the first `load()`), spread
through the file and interleaved between future modules. Listeners on the same element fire in the order they were
added, and some depend on it (the click guards after press-and-hold and after a drag). Some declarations also depend
on earlier steps: `let keyNav = !isPhone()` must run after `applyLayout()`. So:

- The split script classifies every top-level statement. **Declarations stay where they are** when they are function
  declarations or constants whose initialiser reads nothing outside its own module and `util.js`/`state.js`.
- **Everything else becomes a start-up step:** effects (listeners, timers, calls, `if` blocks) and declarations whose
  value depends on run time or on another module (`let keyNav = !isPhone()` becomes `let keyNav;` plus a step that
  assigns it).
- A module exports **as many steps as the order needs** (`start1`, `start2`, …), and `main.js` calls every step in the
  order the statements appear in today's file. The script prints the step list, which is reviewed by hand before the
  code is committed.

**Import loops are allowed, but only functions cross them.** Modules will import each other in loops (router ↔ pages ↔
lists ↔ player). In a loop, a module can run before one of its imports has run; function declarations are ready by
then, `const` values and arrow helpers are not. Rules:

- `util.js` imports nothing and `state.js` imports only `util.js`, so they are never part of a loop and are always
  evaluated first. (`lang()`, which reads `S`, moves from the utilities to `state.js`.)
- A top-level initialiser may read only its own module, `util.js` and `state.js`. Anything else is a start-up step
  (above), which runs after every module has been evaluated.
- The identifier guard (§7) checks this rule and prints the import loops; the browser check (§7) catches anything it
  misses at open.

**Reassigned shared values get setters.** A module cannot reassign another module's export. The few shared values that
are reassigned (`ME`, `V`, `vidIndex`, `SECS` and a handful more) get a setter (`setME(x)`); reads are unchanged.
Objects that are only mutated (`S`, `Q`, `P`, `FAV`) need nothing.

**Unchanged by becoming modules:**

- **Strict mode:** today's script already starts with `'use strict'`; modules are strict too.
- **The YouTube API loading first:** module scripts run later than today's inline script, so the API can be ready
  before the player sets `onYouTubeIframeAPIReady`. `loadAt` already checks `window.YT?.Player` and creates the player
  itself in that case; `player.js` keeps that check.

**No other edits.** No renames, no tidying, no new behaviour; LF line endings kept.

## 6. Server, and recovery from a release mid-open

- A fixed list of served names (like `ICON_FILES`), with content type by extension.
- `GET /assets/<ver>/<name>`: listed name and current version → the file, `cache-control: public, max-age=31536000,
  immutable`, compressed; anything else → 404.
- The shell carries one `modulepreload` link per listed module, written from the same list.
- The page version is the hash over the whole set; `versionedPage` writes it into the shell. Production snapshots the
  set at start; dev and tests read it per request.
- `/api/state` keeps naming the page version, so open pages reload at a quiet moment after a release, as today.

**Recovery lives outside the module graph.** If the shell arrives just before a restart and its modules are asked for
after it, they get 404, the module graph never runs, and nothing in it (polling, the version reload) can help. So the
shell has a few lines of inline script:

- An `error` handler on the `main.js` tag (it fires when any module in the graph fails to load) reloads the page
  **once**, guarded by a `sessionStorage` mark with a time, so a broken release cannot loop.
- If the reload fails too, the shell shows the signed-out screen's badge with a single **Reload** button (no
  explanation text), and clears the mark when it's pressed.

## 7. Tests and checks

**Unit and server tests (vitest):**

- **Core tests import the core modules directly** instead of cutting `*-core` blocks out of `dashboard.html` with a
  regex and `new Function`. The two tests that compare with old copies of `dashboard.html` from git
  (`music-per-person`, `music-person-page`) keep reading those copies as now.
- **Tests that search the page text use one helper** that joins the shell and every file in a fixed order, so the
  `between(...)` slices and `"\n}\n"` endings keep working with small edits. These stay as extra evidence; they don't
  prove the modules work together.
- **Module guard** (TypeScript's parser, already a dependency): every identifier each module uses is declared or
  imported; every named import exists as an export of its module; every module is on the served list; top-level
  initialisers follow §5's loop rule. It prints the import loops.
- **Route tests:** only listed names served; unknown names, `..` and old versions get 404; caching headers; one
  `modulepreload` per module in the shell; the version changes when any file changes; production keeps its start-up
  copy; **a release between the shell and its files** (shell fetched, files changed, a module asked for at the old
  version) gets 404, and the shell carries the recovery handler.

**Browser acceptance check (must pass before any manual journey):** a script, run with Playwright against the dev
server (4174) through the actual served module graph, at a desktop and a phone size, signed in with the dev cookie.
It fails on any page error, console error or failed request, and passes when Home is painted (the P0 `mz:paint` mark)
with tiles in it. It also opens each page once (Mixer, Search, Albums, Artists, Charts, History, Health, People) so
code in rarely used modules runs at least once, and repeats the release-mid-open case to see the recovery reload
happen. Playwright is run as a tool, not added to the project's dependencies.

**Manual checks on the dev server:** D-pad paths (`dashboard-remote.md`), phone journeys, the player, sign-in, scroll
return.

## 8. Speed acceptance

Measured on the owner's phone through Funnel, production, with Health → Speed · this device, logged in the plan's §3:

| Open | Today (after P1) | Accept if |
|---|---|---|
| Cached (second open after the release) | 2.2 s cold | faster than today; expected 0.2–0.5 s less |
| Empty cache (first open after the release) | 2.2 s cold | no slower than today (within ~0.2 s, the run-to-run noise) |

Each run records the time until the script starts (`mz:script`) and until first paint, beside the total. If the
empty-cache open is slower, the preloads are checked first (all in one round?) before anything else changes.

## 9. Order of work

1. Server route, served-file list, version over the set, the shell's preload links and recovery handler, route tests,
   the test helper.
2. A script that cuts the file into the modules from the ownership list and writes the import lists, the setters, the
   start-up steps and `main.js`; it prints the step list and the import loops for review by hand.
3. Point the 12 test files at the modules or the helper; add the module guard.
4. Engine tests, the browser acceptance check, then the manual checks on 4174.
5. Ask before restarting production; measure both opens on the phone (§8); update the plan's progress table and §3.

## 10. Decided (owner, 2026-12-11)

Approved as written above, with the two open choices settled on the recommendations:

- **The browser acceptance check runs Playwright as a tool** against the dev server, not as a project dependency.
  It is a script run before each P4 release, not part of `pnpm vitest`, so it does not guard later changes by itself.
- **A release during an open: one automatic reload, then a Reload button** (no explanation text). Previous releases'
  files are not kept on the server: more server code for a rare case.

Also settled by the approval: the folder (`engine/src/web/` with `core/` and `pages/`), one version for the whole set,
CSS as contiguous slices now (by topic in P4b/P4c), and the module ownership in §4.

## 11. Built (2026-12-11)

As planned, with these details settled while building:

- **CSS slices** follow the section breaks nearest the line numbers in §3 (`sizes.css` ends with PHONE SIZES at 95,
  `base.css` 96–126, `shell.css` 127–259, `pages.css` 260–453, `player.css` 454–761, `phone.css` 762–1115). Same order,
  so the cascade is unchanged.
- **Start-up:** 43 steps (`main.js`). Five declarations became steps: `RECENT_PAGE`/`RECENT_MAX` (read the listener
  core), `LISTEN` and `COUNTER` (call the cores), `MIX_COLOR` (reads `FAVC`), `keyNav` (after `applyLayout()`).
  Consecutive statements form one step only when nothing else sits between them, so each module reads in today's order.
- **Setters (10):** `ME`, `vidIndex`, `V`, `SECS` (state.js), `lastTab` (lists), `bubSeen` (artists), `searchOpen`,
  `searchReturn` (search), `lastNav` (layout), `restoreNext` (router). Every write is a statement of its own.
- **Moved beyond §4's table:** `pageTint` to `lists.js` (it calls `tint`/`favTint`, and `util.js` imports nothing). The
  core modules export every declaration, as their tests use them.
- **One import loop**, as expected: every module except `util.js`, `state.js`, the six cores and `main.js`.
- **The page's version** comes from `data.js`'s own address (`/assets/<version>/data.js`): the one hand edit.
- **Paint signal for the browser check:** the page's own open record (`Muzic speed`, two frames after Home is drawn);
  there is no separate `mz:paint` mark.
- **Recovery:** the reload mark lasts 30 s; with session storage off there is no automatic reload, only the button.
  The fallback styles itself inline, since the stylesheets of an old version are gone too.
- **The browser check** is `engine/scripts/page-check.mjs` (how to run it is at its top). It drives the installed Edge,
  so Playwright needs no browser download. It passed twice at both sizes, including the release-mid-open cases.
- **Tests:** `engine/test/page-files.ts` (the joined page text, the core loader, a syntax check of the shell and modules),
  `music-page-modules.test.ts` (the module guard), `music-page-assets.test.ts` (route tests).

