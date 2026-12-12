# P4b — Tokens and one size block per screen: the work

**Status:** approved by the owner (2026-12-11), with the recommendations in §8 taken as decisions; revised after two
rounds of review (§11, 2026-12-11 and 2026-12-12). Phase P4b of `performance-optimizations.md` (§2 P4b);
framework-free per ADR-035. Comes after P4a (modules) and P2 (instant open), both in production; P4c (shared
components) and P6 (the TV) build on it.

**Goal:** CSS colours have one source, each screen (web, phone, TV) has its own class and size block with one knob,
and the phone's sizes become named role sizes that P4c's components can share. **Nothing changes on screen for web
or phone.** The TV gets its class and a zoom, testable in a desktop browser with `?screen=tv`; overscan and its focus
ring wait for a real TV in P6. Old fixed sizes are converted in P4c, as each page is rebuilt from components (§8).

## 0. Starting in a new session

- **Read:** this file, then `performance-optimizations.md` §2 P4b, ADR-035, `sizes.css` (the two blocks and their
  comments), `p4a-module-split.md` §7 and §11 (the browser check), and CLAUDE.md's "Keep it simple".
- **Work on the dev server only:** `pnpm music dev --invite owner` (4174, its own `user.db` copy) prints a one-use
  sign-in link; its token is what `page-check.mjs --invite=<token>` takes. Tokens are one use, so capture runs sign in once and
  reuse the session (§7.1). Never restart production (4173) without asking the owner (slice 6).
- **Playwright is a tool, not a dependency:** install it once outside the repo (`npm i --prefix <dir> playwright`)
  and pass `PLAYWRIGHT_DIR=<dir>`, as the top of `page-check.mjs` explains. It drives the installed Edge.
- **Branch:** continue on the current branch unless the owner says otherwise; one commit per slice (one per CSS file
  in slice 3), each message saying what the slice's diff showed.
- **Mark progress** in `performance-optimizations.md`'s table (P4b ◐ when slice 0 starts, ✓ at exit) and add a
  "Built" section here at the end, as `p4a-module-split.md` §11 does.
- **Stop and ask the owner** if a slice can't reach an empty diff without a visible change, or if anything here turns
  out wrong against the code; don't widen the scope to get past it.

## 1. Where things stand after P4a

| What | Today |
|---|---|
| `tokens.css` | 20 variables: the colours and the two font stacks |
| `sizes.css` | `WEB SIZES` (one knob, `--web-k`, a `zoom` on `.wrap`) and `PHONE SIZES` (`--ph-k`, ~40 `--ph-*` sizes with floors) |
| Fixed pixel values elsewhere | ~1,750 across the six other CSS files (`home-people.css` 530, `player.css` 390, `pages.css` 320, `phone.css` 300, `shell.css` 170, `base.css` 30) |
| Literal colours in CSS | ~150 outside `tokens.css` (`#C9CCD3` alone 10 times; ~40 `rgba()` shadows and scrims) |
| Colours in JavaScript | ~45 hex literals: `MOODC`, `ACCENT`, `PAGEC`, `TAGC` (`util.js`), `FAVC` and `BURST_COLORS` (`favorites.js`), `MIX_COLOR` (`home.js`), 14 in `people.js`, others in `lists.js`, `charts.js`, `router.js`. **Some consumers need hex:** the Recent API accepts only `#RRGGBB` (`dashboard.ts`), the page glow tests for hex (`lists.js`), and the heart icon writes the colour into an SVG `fill` attribute, where `var()` doesn't work |
| Inline styles | 69 `style=` attributes in the modules; most carry data (mood colour `--c`, bar widths and heights, backgrounds) |
| CSS read by script | `artists.js` reads `--ph-bub-r` and `--ph-bub-gap` (falls back to 110 and .35); `home.js` `wrapZoom()` reads `.wrap`'s zoom for strip paging and the remote's scrolling; `layout.js` reads a card's `--c` |
| Screen class | Only `body.phone` (+ `body.land`), set in `applyLayout` (`layout.js`). "Web" is *not phone* plus a `(hover: hover) and (pointer: fine)` media query. **No TV class.** |
| Phone overrides | 205 `body.phone` rules in `phone.css`, 86 in `home-people.css`; many only swap a size for a `--ph-*` value |
| Width rules | `max-width: 1000px` / `720px` media queries in four CSS files, and `player.js`'s own `(max-width: 999px)` |

What a TV gets today: not phone (unless under 600 px wide), no fine pointer so **no web zoom**, so it draws the
designed sizes, with the D-pad focus ring that `keyNav` already turns on for non-phones.

## 2. The target

```text
tokens.css   CSS colours, type/space/radius/shadow scale for new styles,
   │         role sizes at their designed value (--row-thumb-w: 96px …)
   ▼
sizes.css    WEB SIZES    body.web   --web-k   zoom on .wrap (as today)
             PHONE SIZES  body.phone --ph-k    sets role sizes (formula + floors, as today)
             TV SIZES     body.tv    --tv-k    zoom on .wrap
   ▼
other CSS    new rules read tokens; old literals stay until P4c rewrites them
```

**Three kinds of token:**
- **Colour tokens** for every colour in CSS (§5.1). The JavaScript colours stay hex in P4b.
- **Scale tokens** for new styles: type (`--text-xs … --text-xl`), spacing (`--space-1 … --space-6`), radii
  (`--radius-sm/md/lg/pill`), shadows (`--shadow-1/2`). Defined in `tokens.css` from today's most-used values; old
  rules are not converted to them in P4b. **No motion tokens:** 11 distinct durations (.12 s to 1.02 s) can't map to
  a few steps without changing the screen.
- **Role tokens** only for sizes the phone block changes (`--row-thumb-w`, `--row-title`, `--tile`, `--chip-h`,
  `--btn-h`, `--box-pad-y`, `--bar-h`, …). Named for the role, not the screen. Today's `--ph-*` list is the starting
  set, with one rule: **a `--ph-*` whose consumers have different designed sizes becomes several role tokens** that
  share the phone formula. Example: `--ph-h2` drives both Home section headings (28 px designed) and box headings
  (30 px designed), so it becomes `--home-h2` and `--box-h2`, each with its own base and both set from the same phone
  line.

**Names and first values:**
- **Colours:** keep today's 20 names. New ones are named for their role (`--text-muted2`, `--scrim`, `--shadow-deep`,
  `--fav`), never for the hex value or the screen. A value used once for one element still gets a role name; if two
  literals differ only slightly, keep both values (no merging in P4b: the diff must stay empty).
- **Scale (for new styles only):** `--text-xs/sm/md/base/lg` = 11/12/13/14/16 px; `--space-1…8` = 2/4/6/8/10/12/16/24
  px; `--radius-sm/md/lg/pill` = 4/8/12/999 px; `--shadow-1/2` from the two most-used `rgba()` shadows. These are
  today's most frequent values; P4c may add steps.
- **Role tokens:** the `--ph-*` name without the prefix where it is already a role (`--ph-tile` → `--tile`,
  `--ph-chip` → `--chip-h`), split where §2's rule says so. The base value is whatever the designed rule uses today.

**Preserves:** the phone block keeps its knob, its "today → compact" formula on every line and its floors (14 px song
titles, 12 px running text, 44 px tap areas, 32 px drawn controls). The web block keeps `--web-k` and its scope
(content at 90%; rail, players, mini bar, menus and toasts off the knob).

## 3. Screen class in one place

`applyLayout` sets exactly one of `body.web`, `body.phone`, `body.tv` (plus `body.land` with phone, as today).

| Class | When |
|---|---|
| `tv` | `?screen=tv` in the address (testing), or the WebView shell's marker (§3.1) |
| `phone` | today's test, unchanged: under 600 px wide, or a coarse pointer under 500 px tall |
| `web` | everything else, tablets and touch laptops included (§8) |

- `sizes.css` drops the `(hover: hover) and (pointer: fine)` query and keys WEB SIZES on `body.web`.
- `isPhone()` stays; `isTV()` and `screenClass()` join it. `keyNav` starts on for `tv` (it already does for non-phones).
- **"No fine pointer" stops being a test anywhere** except inside the phone test itself (phones have no fine pointer
  either).

### 3.1 How the TV says it is a TV

The shell isn't built yet (`kapps-platform.md` §6), so P4b fixes the contract the shell will follow: **the WebView
appends a fixed token to its user agent** (`KappsTV/1`), and the page checks for it (decided, §8). Not a start
parameter in the URL: that is lost when the page reloads itself at a quiet moment, unless the shell re-adds it.
`?screen=tv` is kept for the desktop; it lasts for the tab (session storage), so hash routes and reloads keep it;
`?screen=auto` clears it.

⚠ **Viewport risk, for P6:** Android TV WebViews often lay out at 960×540 CSS px (1080p at density 2). That would hit
today's `max-width: 1000px` rules **and `player.js`'s `(max-width: 999px)`** (the narrow player). Not acted on in P4b
(unverified); the fix, if P6 confirms it, is `body:not(.tv)` on those CSS blocks and an `isTV()` check beside the
player's query.

## 4. TV SIZES: the class and a zoom

```css
body.tv { --tv-k: 1; }
body.tv .wrap { zoom: var(--tv-k); }
```

- **A zoom, like the web's, not per-size formulas.** The phone needs one line per size because of its floors; a TV
  mostly needs everything bigger by the same amount.
- `--tv-k: 1` → **exactly what a TV draws today** (the designed sizes), decided over the web's 90% (§8). P6 raises it.
- **Same scope as the web zoom:** `.wrap`, the page content. The rail, mini bar and player are left at designed size,
  so the YouTube frame is never zoomed (zoom on an embedded frame can misplace its clicks).
- **`wrapZoom()` keeps working unchanged:** it reads the computed zoom of `.wrap`, where both the web and the TV zoom
  live. Slice 1 checks strip paging and the remote's scrolling at `--tv-k: 1.25`.
- **Left to P6, where a real TV shows what is needed:** overscan margins, a larger focus ring, and whether the rail,
  mini bar and player grow (they are fixed-position, so page padding doesn't reach them; each needs its own wiring).
  If one size needs more than the zoom, P6 adds a role-token override in the TV block, the phone block's way.

## 5. What the colour and role work touches

### 5.1 Colours: CSS only

- Every literal colour in CSS becomes a named token in `tokens.css`, shadows and scrims included.
- **The JavaScript colours stay hex in P4b.** Three consumers need a real hex value: the Recent API (the server
  accepts only `#RRGGBB`, and stored Recent entries keep that format), the page glow (`lists.js` tests for hex), and
  the heart icon (an SVG `fill` attribute ignores `var()`). The palette already lives in a few named constants, and
  nothing on screen needs it moved.
- **If the light theme later needs the JavaScript palette on tokens:** resolve it to hex from the CSS tokens once at
  start-up, before the first render, so the API, the stored data and the glow test are unchanged; and switch the
  hearts to `style="fill:…"` or `currentColor` first. Not part of P4b.

### 5.2 Role tokens: every reader, CSS and script

- Before deleting a `body.phone` rule that only swaps a size, check **every** consumer of that `--ph-*` (the splitting
  rule in §2). Delete only when the base rule now reads the role token and the diff is empty.
- **Script readers move with the rename, in the same commit.** `artists.js` reads `--ph-bub-r` and `--ph-bub-gap`;
  if a rename missed it, it would fall back to 110 and .35. The before/after diff catches that (the bubbles' inline
  width, left and top change), so no separate guard is added.

## 6. The check script

A vitest test, `engine/test/music-css-tokens.test.ts`, with the stored counts as a small object in the test file
itself (one line per CSS file). It stops **net growth** of literals. It can't prove every new declaration uses tokens (a commit
could add one literal and remove another); it keeps the count from rising while P4c brings it down.

- It counts `px` literals and literal colours per CSS file outside `tokens.css` and `sizes.css`, and compares with a
  stored count per file. **A file whose count rises fails**; a file that loses some lowers its stored count in the
  same commit. Colours reach zero in slice 3 and stay at zero.
- **A new file starts at zero.** P4c's component CSS files have no stored count, so they may hold no literals: new
  styles use tokens.
- **Never counted:** `0`, `1px` hairlines, `999px` pills, percentages, `em`/`fr`/viewport units,
  `env(safe-area-*)`, and the media-query widths (600, 720, 1000, 1240, 1600).
- **JavaScript is not checked** in P4b: its inline styles are mostly data, and its colours stay hex (§5.1). Durations
  are not checked either (§2).

## 7. Proof that nothing changed

Through `engine/scripts/page-check.mjs` (Playwright as a tool, against 4174, as in P4a).

**Before and after on the same data, per slice.** A baseline stored once would go stale: the 12-12 weekly run
changes the catalog, and History and Charts change as people listen. So each slice captures its own "before" from the
previous commit just before editing, and its "after" right after, minutes apart on the same database.

**A steady capture:** reduced motion on (bubbles, hearts and transitions stand still), fonts loaded
(`document.fonts.ready`), thumbnail requests blocked (repeatable, no waiting). **Two "before" runs must match each
other** before a slice's diff counts; if they don't, the capture is fixed first.

**What is compared:**
1. **Computed styles (the main proof)** for every element **and its `::before` / `::after`** (the 44 px tap
   extensions and the song-row focus rings live there): sizes, spacing, fonts, colours, radii, shadows, transitions.
2. **States, not only resting pages:** every page (Home, Mixer, Search, Albums, Artists, Charts, History, Health,
   People, an album, an artist), the open player, the ⋯ menu, the phone's More sheet, and a focused song row, chip,
   tile and button (D-pad focus).
3. **Screenshots** of the same states, for the eye.

**Viewports, each asserting its body class before capturing:**

| Viewport | Context | Expected class |
|---|---|---|
| 1440×900, 1920×1080 | mouse | `web` |
| 900×800 (mid width) | mouse | `web` |
| 390×844 (phone portrait) | touch, coarse pointer (`hasTouch`, `isMobile`) | `phone` |
| 844×390 (phone landscape) | touch, coarse pointer | `phone` + `land` |
| 1920×1080 and 960×540 with `?screen=tv` | keyboard | `tv` (no baseline to match; for P6) |

A landscape phone with a mouse would draw the web layout, so the touch context matters.

### 7.1 How a capture runs

- **A mode of the existing script:** `page-check.mjs --capture=<dir>` writes one JSON file of computed styles and one
  PNG per viewport and state; `--compare=<dirA>,<dirB>` prints the differing properties as
  `viewport · state · element path · property: before → after` and exits non-zero if any differ. The normal check
  (no flag) is unchanged.
- **One sign-in for many runs:** `--session=<file>` saves the signed-in browser state after an `--invite` sign-in and
  reuses it on later runs without a token (a dev session lasts long enough for all of P4b). The file holds a session
  cookie for the dev server only; keep it in the scratch folder.
- **Captures live outside the repo** (the session's scratch folder); they are never committed.
- **"Before" is the clean tree.** The dev server reads the files on every request, so: with the slice's edits not yet
  made (`git status` clean), capture twice into `before-1` and `before-2` and compare them (must match); make the
  edits; capture `after`; compare `before-1` with `after`. No second server or worktree.
- **Element paths** are built from ids and classes plus the child index, so the same element matches across runs;
  values that come from data (inline `style=` widths, `--c`) are compared too, since they don't change between two
  runs minutes apart.
- **Signed in as the dev owner,** so Health and People are covered; the listener sees a subset of the same pages and
  styles.

## 8. Decided

**Owner, 2026-12-11:**
- **Tablets and touch laptops become `web` and get the 90% zoom.** Today a wide screen without a fine pointer (an
  iPad, a touch-only laptop) draws the designed size. Accepted: no one in the family uses Muzic on a tablet, and
  keeping the pointer test would mean two conditions for "web" again. The one intended visible change on web.
- **The TV starts from today's TV look:** `--tv-k` at 1, not the web's 90% (§4). This replaces "its first values are
  the web's" in the main plan.
- **The TV says it is a TV with a user-agent token,** `KappsTV/1`, set once by the shell and seen on every page load
  (§3.1); `?screen=tv` for testing on the desktop. Recorded in `docs/07-decisions.md` with the docs in slice 6,
  since the TV shell must follow it.

**After the reviews (§11), on the owner's instruction to apply what was agreed:**
- The TV block is the class and a zoom (§4); overscan and the focus ring move to P6.
- Old fixed sizes are not converted in P4b; the check stops net growth, new files start at zero, and conversion
  happens page by page in P4c (§6). No motion tokens. This changes the main plan's P4b exit from "no fixed pixel
  sizes left in component styles" to "no colour literal in CSS, and no CSS file gains a fixed size".
- JavaScript colours stay hex (§5.1).

## 9. Work, in slices

Each slice ends with its before/after diff empty at every viewport, engine tests green, and a commit.

| # | Slice | Changes on screen |
|---|---|---|
| 0 | Capture: `--capture` and `--compare` in `page-check.mjs` (§7.1) with pseudo-elements, states, steady capture and the viewport table; prove two runs on the clean tree match | none |
| 1 | Screen class: `body.web/phone/tv`, `?screen=tv`, the UA marker; WEB SIZES keyed on `body.web`; TV SIZES zoom; check `wrapZoom()` paging at `--tv-k: 1.25` | none for web and phone; tablets and touch laptops 10% smaller (§8); TV class and zoom exist |
| 2 | Check script with today's counts; scale tokens defined in `tokens.css` | none |
| 3 | CSS colours: every literal to a token. One CSS file per commit | none |
| 4 | Role tokens: base values in `tokens.css`, split where designed sizes differ; PHONE SIZES sets them; size-only `body.phone` rules deleted after checking all consumers; `artists.js` reader updated in the same commit | none |
| 5 | Browser acceptance check; manual D-pad, phone and player journeys; `?screen=tv` screenshots at both sizes | none |
| 6 | Docs (below); ask before restarting production; a phone and laptop look on production | none |

**No rule reordering.** P4b changes values, never the order of rules, so the cascade stays as P4a left it.
Re-grouping CSS by topic and converting the old fixed sizes move to P4c, where component styles get their own files
anyway.

**Docs at the end:** `performance-optimizations.md` (progress, P4b exit, §3), `dashboard-phone-compact.md` (the
phone block now sets role tokens), ADR-029 and ADR-031 pointers, the TV marker in `docs/07-decisions.md` and
`kapps-platform.md` §6, and a short "how to resize a screen" note at the top of `sizes.css`.

## 10. Exit

- The check script passes: no colour literal left in CSS outside `tokens.css`, and no CSS file's count of fixed sizes
  rose. JavaScript colours are unchanged (hex).
- Every slice's before/after diff was empty for web and phone at every viewport, pseudo-elements and states
  included; screenshots match by eye.
- `?screen=tv` sets `body.tv` and the `--tv-k` zoom in a desktop browser, and strip paging works with the zoom
  raised.
- Browser acceptance check passes; D-pad paths, phone journeys, player, sign-in and scroll return checked by hand,
  including that starting a list still saves to Recent and sets its page glow.
- No speed change expected or measured (CSS only); the phone open stays at 0.7 s.

## 11. Reviews

**Round 1 (2026-12-11), two agents against the code; every point checked and taken:**
- Stale baseline → per-slice before/after on the same data, reduced motion, two matching runs first (§7).
- Script reads CSS (`--ph-bub-*` in `artists.js`, `wrapZoom()`, `player.js`'s 999 px query) → §5.2, §4, §3.1.
- Inline styles are 69, mostly data → §6 (later: JavaScript not checked).
- TV as a zoom → §4. Skip converting old sizes; drop motion tokens → §2, §6, §8.
- One `--ph-*`, several designed sizes (`--ph-h2`: 28 and 30 px) → the splitting rule in §2.
- Landscape phone needs a touch context → the viewport table in §7.
- Pseudo-elements and states → §7.

**Round 2 (2026-12-12), two agents; every point checked and taken:**
- `var()` in the JavaScript palette would break Recent saves (hex-only API), the page glow (hex test) and the hearts
  (SVG `fill` attribute); the palette is ~45 literals, not 5 → JavaScript colours stay hex (§5.1).
- The guard for script-read variables duplicated the diff → dropped; the same-commit rule stays (§5.2).
- Overscan and ring tokens had no wiring and only guessed values → moved to P6 (§4).
- Thumbnails: blocked, not "loaded or blocked" (§7).
- The ratchet needs a rule for new files → they start at zero; described as stopping net growth (§6).

## 12. Risks

- ⚠ **Zoom and tokens:** the web and TV zooms scale `.wrap`, so tokens stay at designed values; nothing in either
  block should also scale them, or the content grows or shrinks twice.
- ⚠ **`calc()` floors in role tokens** resolve where the token is used, not where it is defined. Unchanged from
  today's `--ph-*`, but a role token used inside another `calc()` must keep its parentheses.
- ⚠ **TV viewport and the unzoomed rail and player** (§3.1, §4): unknown until P6.
- ⚠ **P4c carries more:** the old fixed sizes now move with the component rewrite, which makes each P4c page a little
  larger.
- • **Two copies of some colours** (a CSS token and a JavaScript hex) remain, as today. Harmless until a light theme;
  §5.1 says how to join them then.

## 13. Built

**P4b done (2026-12-12): slices 0–6, one commit each (slice 3: one per CSS file, slice 4: one per group).** Every
diff was empty at all five web and phone viewports. In production 2026-12-12 (owner approved the restart): the new
stylesheets are served, and the page opens with no errors at laptop and phone sizes (checked signed out).

- **Slice 0, capture:** `page-check.mjs --capture / --compare / --session` (§7.1). 17 states per web viewport, 18 on
  the phone portrait (More sheet). Two clean captures match once the compare allows for three things that change
  between runs by themselves: text widths (numbers less than 0.5 apart count as equal, since widths wobble by about a
  tenth and add up along a row of chips), an artist bubble's float offset (`--dl`, set from the clock) and Health's
  geometry (live server data; its styles are still compared). A one-step change to `--line` showed on every state.
  Health tables can also gain or lose rows between runs (`tr:N gone`): that is data, not style.
- **Slice 1, screen class:** `layout.js` sets one of `web`, `phone`, `tv` (`screenClass()`, `isTV()`). The TV is
  fixed for the page's life (`KappsTV/1` in the user agent, or `?screen=tv` kept in session storage `mz-screen`;
  `?screen=auto` clears it). WEB SIZES keys on `body.web`; TV SIZES is `--tv-k` (1) on `.wrap`. Checked at 1920×1080
  with `?screen=tv`: strip paging lands on whole tiles at `--tv-k` 1 and 1.25, and D-pad focus stays on screen.
- **Slice 2, check:** `engine/test/music-css-tokens.test.ts`; counts after slice 3: px 22 / 155 / 302 / 486 / 267 /
  374 (base, shell, pages, home-people, phone, player), colours 0 everywhere. Scale tokens are in `tokens.css`.
- **Slice 3, colours:** 72 distinct values became role tokens in `tokens.css` ("Colours by role"). Identical values
  reuse an existing name (`--accent`, `--ok`, `--raised`, `--line`, `--this_year`). Where one value has several
  roles there are several names (white: `--on-video`, `--knob`, `--shine`).
- **Slice 4, role tokens** (`p4b-slice4-role-tokens.md`, commits 4a–4d): 20 role sizes in `tokens.css` ("Role
  sizes": Home, Rows, Box header, Menus) at their laptop values; PHONE SIZES sets them with the old formulas and
  floors. 16 `--ph-*` names are gone (12 shared, 4 split into two tokens each); the 22 phone-only sizes keep `--ph-*`.
  No token moved to group C. Phone size rules deleted whole: `#menu button`, `.home`, `.hsh h2`, `.htile .tc`,
  `.hart` / `.hart .c`, `.schead > h2`, `.row .play`, `.row :is(.sub, .cr, .vw)`; others lost only their size.
  Two captures were not empty at first, both trap 3: Charts' artist list went 14 → 16 px on the phone because
  `.row .an2` had been outranked (it only repeated `.row .play`, so it was deleted), and phone `h1` box titles went
  20 → 30 px because `body.phone h1` outranks the base `.tband` rule (the phone title rules stay and read
  `--band-title` / `--band-title-id`). `artists.js` reads `--bub-r` / `--bub-gap` with no fallbacks. Knob check at
  `--ph-k: 0`: no phone difference. Counts after slice 4: px 22 / 147 / 296 / 472 / 267 / 373.
- **Slice 5, checks:** the browser acceptance check passes (laptop and phone; release mid-open, identity in the page,
  stored copy). Scripted journeys pass: D-pad (first arrow places focus, arrows move it and keep it on screen, Enter
  opens, Back returns), the ⋯ menu, a mood list sets the page glow and starting it saves to Recent, and on the phone a
  song tap plays minimised, the mini bar opens the player, Back minimises it, More opens. `?screen=tv` captured at
  1920×1080 and 960×540: designed sizes, focus ring shown. The final tree still compared empty with 4d.
  Note for the check: the acceptance check's "B signs in" step replaces the saved `--session` device, so sign in again
  after it.
- **Found, not caused by P4b:** on the laptop, Back from an album (or a Home tile's list) lands at the top of Albums
  (or Home) in a scripted run; the phone keeps its place. The pre-P4b page files give the same result. To check by
  hand (`dashboard-scroll-return.md`); it may be the script.
- **Slice 6, docs:** `performance-optimizations.md` (P4b ✓, built note, §3 row), `dashboard-phone-compact.md` §3,
  ADR-029/031 notes and the TV marker in ADR-035, `kapps-platform.md` §6, and a "how to resize a screen" note at the
  top of `sizes.css`.
- **Not caused by P4b:** `music-admin-view.test.ts` ("GET /api/admin/people/<id>/activity") times out on the commit
  before P4b too. Three timing tests fail only when the whole suite runs in parallel.

**Capture set-up, for P4c:** P4c rebuilds pages from components with no change on screen, so the same before/after
capture proves each page. Playwright in a scratch folder (`npm i --prefix <dir> playwright`). A session file comes
from one `--invite=<token> --session=<file>` run (a dev owner token: `pnpm music dev --invite owner`, or
`UserStore(...).people.inviteOwner('Dev owner')` on `data/dev/user.db` while the dev server runs). Then for each
capture:
`PLAYWRIGHT_DIR=<dir> node engine/scripts/page-check.mjs --session=<file> --capture=<dir>/<name>` (~2.5 min), and
`node engine/scripts/page-check.mjs --compare=<before>,<after>`.
