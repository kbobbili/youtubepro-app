# Muzic performance: the plan

**Status:** **closed 2026-12-12 at P5** (owner). P3 wasn't needed (a phone open is 0.7 s); the TV check (P6) moved to
the TV plan, after Muzic moves to `/muzic/` (`kapps-paths.md`). Plan approved for work 2026-12-11 (owner); revised the
same day after three reviews checked it against the server and page code. Step 1 of ADR-034's order: Muzic gets faster and its page gets split before
Moviez is built on it. The page stays framework-free (ADR-035): the split also gives both apps shared tokens, one
size block per screen (web, phone, TV) and shared components. Trigger: on the owner's phone, opening Muzic sometimes shows an empty screen for close to 10
seconds.

## Progress

Mark a phase ✓ when its exit check has passed, ◐ while in progress, ○ until started.

| Phase | What | Fixes | Status |
|---|---|---|---|
| P0 | Measure a slow open, end to end | Knowing where the 10 s goes | ✓ 2026-12-11 |
| P1 | Build the catalog once, off the server's thread | Server time per open and per poll | ✓ 2026-12-11 |
| P2 | Show the app at once, from the last catalog | The empty screen | ✓ 2026-12-11, in production; scope cut (`p2-instant-open.md`): identity in the page, stored catalog copy, frame timing; phone open 1.0–1.2 → 0.7 s |
| P3 | Send less catalog | Download and parse on phones and the TV | Not needed (2026-12-12): parse ≤ 0.04 s on the phone, and repeat opens read the stored copy. Revisit only if the TV check shows it |
| P4a | Split `dashboard.html` into modules, no change in behaviour | Maintenance, caching, a short page shell | ✓ 2026-12-11, in production; phone open 2.2 → 1.0–1.1 s (`p4a-module-split.md` §11) |
| P4b | Tokens and one size block per screen (web, phone, TV) | Scaling to every screen from one place | ✓ 2026-12-12 (`p4b-tokens-sizes.md` §13); nothing changed on screen; in production 2026-12-12 |
| P4c | Shared components (box, row, tile, chip, player, rail/tabs) | Moviez built from the same parts | ✓ 2026-12-12 on branch (`p4c-shared-components.md` Built, §14 for Moviez); nothing changed on screen; in production 2026-12-12 |
| P5 | Lighter drawing where measured | Scrolling and animation on weak devices | ✓ 2026-12-12 on branch `muzic-perf-p5` (`p5-lighter-drawing.md` Built); starting a song from the longest list and a quiet refresh no longer freeze the page; production restart waits for the owner |
| P6 | Check on the TV (WebView shell) | The TV feel | Moved 2026-12-12 to `12-tv-app/` (owner): runs after the move to `/muzic/` (`kapps-paths.md`), so the TV is checked once, at the final address |

P1 and P2 are the main fix for the empty screen. P4a–P4c are needed for Moviez whatever the measurements say. P3 and
P5 happen only as far as P0 and P6 show they're needed.

**Order: P0 → P1 → measure the phone again → P4a → P2 → P4b → P4c → P6.** P3 and P5 slot in wherever the
measurements call for them.
- P1 alone should remove the ~2 s server build and the waits behind other devices' polls, which is likely most of
  the 10 s.
- P2 rewrites the loading and identity code that P4a moves, and P2's identity step is cheap only once the page is a
  short shell (see P2). Doing P4a first avoids writing P2 twice. P2 needs only P4a, not P4b or P4c.
- P4b and P4c come after P2: they change no loading code, and the empty-screen fix shouldn't wait for them.
- P4b comes before P6, so the TV runs with its own size block and screen class from the first try. Its TV values
  start as what a TV draws today (the designed sizes) and are tuned from what P6 shows.
- **Exception:** if the phone still sits blank for well over 3 s after P1, do P2 before P4a. The blank screen is the
  actual complaint.

## 1. What an open does today

```text
phone                                        laptop server (one Node process)
─────                                        ────────────────────────────────
GET /            ───────────────────────────► page, 537 KB → ~150 KB compressed
run the script, draw nothing yet
GET /api/me      ───────────────────────────► who is signed in
GET /api/data    ───────────────────────────► build the whole catalog from SQLite   ~1.6 s
                                              listener data (reconcile, Daily Mix)  not measured
                                              hash it (the etag)                    ~0.1 s
                                              JSON + Brotli                         ~0.3 s
                 ◄── ~0.9 MB over Funnel ────
decompress, parse 7.3 MB of JSON, derive lookups
first screen drawn
```

Nothing is drawn until the last step, so every delay on the way is empty screen.

### 1.1 Measured 2026-12-11 (server side, on the laptop, a copy of production's catalog)

| Step | Time |
|---|---|
| Build the catalog (`dashboardData`) | ~1,550–1,600 ms |
| Hash it for the etag (`catalogTag`) | ~100 ms |
| Listener view + `JSON.stringify` | ~50 ms |
| Brotli (quality 5) | ~250 ms |
| **Server total per `/api/data`** | **~2 s** |
| Payload | 7.3 MB JSON → 923 KB Brotli (gzip 1.1 MB) |

### 1.2 What this means

- **Every `/api/data` costs about 2 s of server time**, including the 60-second polls whose answer is "same": the
  server builds the whole catalog just to hash it and compare with `have=`. A return to the app (the page becoming
  visible again) also triggers a full load.
- **That work blocks the server.** The build, hash and compression are all synchronous on Node's one thread, so while
  they run nothing else is answered: not the page, not `/api/me`, not another device's request. Each visible device
  polls once a minute (hidden pages don't), so with a few devices open the server is busy a noticeable share of the
  time, and an opening phone can wait behind someone else's poll.
- **Listener data is not free either.** `userData` runs per request. It walks the catalog, and for each language it
  calls `reconcileAll`, which checks everyone's favorites against the playable songs (mostly a read; it writes only
  when a song moved). On a person's first request of the day it also builds and stores their Daily Mix.
- **The phone then does its own heavy step:** decompress and parse 7.3 MB of JSON, build the page's lookups
  (`derive()`), and draw the first screen. Not yet measured. The parse alone is probably a few hundred ms on a phone;
  `derive()` and the first render are likely heavier.
- **Three requests run one after another** (page, `/api/me`, `/api/data`), each a round trip through Funnel.
- Likely total on a phone: 2 s server + transfer + parse, `derive()` and first render, plus queueing. That makes 5–10 s plausible. P0
  confirms it.

## 2. Phases

### P0 — Measure a slow open, end to end

**Goal:** split a real slow open on the phone into its parts, and find out why the build takes 1.6 s.

- **Server, per `/api/data`:** log the build, listener data, hash and compress times, bytes sent, and whether it was
  a "same" answer.
- **Profile the build:** time `dashboardData` section by section (rankings per year and language, `currentViews`,
  `creditsIndex`, collections, Health). 1.6 s to build from SQLite suggests a few hot queries. Fixing those may cost
  less than any caching.
- **Profile listener data separately:** `reconcileAll` per language, building the playable list, and the Daily Mix.
  Include a person's first request of a new day, when the mix is generated and stored.
- **Page:** the browser's own timings for the page load (connect through Funnel, first byte, download:
  `performance.getEntriesByType('navigation')`) and for `/api/data` (resource timing). Add `performance.mark` at
  script start, `/api/me` back, `/api/data` back, parsed, `derive()` done, and first screen drawn. Keep parse,
  `derive()` and render apart: P2's design depends on which one is heavy. Show the last open's
  timings somewhere the owner can read them (a console line, or Health's server card).
- Run on the phone over Funnel: a cold open (app closed), a warm open (app in the background), and an open while
  another device is polling.
- Phone-side parse cost also in desktop Chrome with 4× CPU slowdown, as a repeatable stand-in.

**Exit:** a table of where the time goes on the phone, kept in §3, plus the build's and listener data's breakdowns.

### P1 — Build the catalog once, off the server's thread

**Goal:** the page's data answers in milliseconds, and no request ever waits behind a catalog build.

**How the catalog is built and kept.**

```text
trigger (hour turns, database or config changed, mood write)
   │
   ▼
worker thread (reads only): build catalog with corrected moods,
               owner view + listener view, hash each,
               JSON + Brotli + gzip each, plan the user.db fixes
   │  (main thread keeps answering from the old cache)
   ▼
main thread: save the user.db fixes, then swap the new
             generation in, in one step
```

- **P1a: make the build cheaper first,** from P0's profile (hot queries, repeated work). This is worth doing whatever
  happens next.
- **P1b: build in a worker thread** (Node `worker_threads`). This is required unless P1a brings the whole generation
  (build, hash, compress) under ~100 ms. Moving the build to a timer alone doesn't help: the work is synchronous, so
  it would still freeze every request while it runs.
  - **First, a two-line check that a worker starts under `tsx`.** The server runs TypeScript with no build step, and
    the worker must load the same `.ts` modules.
  - **The worker never writes.** It opens the music database and `user.db` read-only. It works out the mood-correction
    and favorites reconciles in memory, builds with the corrected moods, and sends the planned `user.db` changes back
    with the result. The main thread saves them before the swap, so **only one thread ever writes `user.db`**.
    Database calls are synchronous: if the worker held a write lock while the main thread saved a favorite or a play,
    the main thread would wait up to the 5 s busy timeout, the same stall P1 removes.
- **What the main thread receives.** The compressed bytes are *transferred* from the worker (moved, not copied).
  Instead of the 7 MB catalog object, the main thread gets a small "person kit": what per-person data needs, i.e. the
  song lookup for favorites, the Daily Mix pools without favorites, and Claude's mood per song for `/api/mood`. If the
  kit turns out to need most of the catalog anyway, receiving the full object is acceptable (roughly 100 ms of
  blocking once per rebuild), but it is measured either way.
- **One generation at a time.** A generation holds, per role (owner, listener): the etag and the compressed bytes per
  encoding (Brotli, gzip, none), plus the person kit. A finished generation replaces the old one in one step.
  Requests see either the old one or the new one, never a mix.
- **What triggers a rebuild:**
  - the hour turns (the catalog is built against the start of the hour, ADR-032's §5.1), from a timer;
  - the engine database changed (a weekly run, a refresh, quota spent). Detected with SQLite's own change counter,
    `PRAGMA data_version`, on one long-lived read connection on the main thread. It is exact and costs microseconds
    per check, so it runs on each `/api/state`. File modification times aren't used, because on Windows a file another
    process keeps open doesn't always show its latest write time promptly. The hourly sports job writes this database
    too (shared quota), so the owner's catalog rebuilds at least hourly, and often during a weekly run. That is
    expected;
  - `config/music.yaml` changed (modification time; nothing keeps it open);
  - a mood correction (the server makes it, so it starts the rebuild itself).
- **Never two builds at once:** a trigger during a build marks the cache dirty, and one more build runs when the
  current one finishes.
- **What requests get:**
  - *Normally:* the current generation, with no build.
  - *During a rebuild:* the previous generation. Requests don't wait, except right after this person's own mood
    write: the page reloads after that, and it waits for the rebuild that the write started, so the correction shows.
  - *Right after the server starts:* no generation exists yet. `/api/state` waits for the first build (it is
    asynchronous, so the server stays responsive meanwhile), a few seconds after `pnpm music prod`.
  - *When a build fails:* keep serving the last good generation, log the error, try again on the next trigger. Right
    after a start with no good generation, answer 503 and let the page's existing retry handle it.
- **Side effects the build has today, kept on purpose:** reconciling mood corrections into `user.db`, and filling the
  map of Claude's moods that `/api/mood` reads to tell "set" from "reset". Both now happen once per generation (the
  worker plans, the main thread saves; the map arrives in the person kit). Don't remove them as dead work.

**Reconcile once per generation.** `reconcileAll` checks everyone's favorites against the playable catalog. It moves
out of the request: the worker plans it, and the main thread saves the result **before the generation is swapped
in**. So no person's favorites are ever read against a catalog they haven't been reconciled with. Per request,
listener data then only reads the person's favorites, Recent and plays, and makes the Daily Mix on the first request
of the day (P0 measures it).

**Two responses: the catalog and the person.** Today one JSON answer mixes the shared catalog with per-request
fields (`person`, the listener's `user` block, the clock, and the owner's live `server` line). So it can't be cached
as compressed bytes: reusing it would leak one person's data to another, and rebuilding it costs most of today's
time. From P1 on it is two new responses:

| Response | Holds | Built | Cache |
|---|---|---|---|
| `GET /api/state` | `etag` (the catalog version this answer belongs to), page version, clock, `person`, `user`, owner `server` line | per request, small | `no-store` |
| `GET /api/catalog?v=<etag>` | the catalog for the session's role, nothing personal | once per generation, served as stored bytes | `no-store` (the device copy is P2's) |

- The page calls `/api/state` and compares `etag` with the catalog it holds. If they match, it applies the personal
  data and is done. If they differ, it fetches `/api/catalog?v=<etag>` and applies **the catalog and the personal
  data together**, never one without the other.
- **A swap between the two calls.** The server takes the role from the session, never from the URL. If `v` isn't the
  current etag for that role (a swap happened in between, or someone asked for the other role's version), it answers
  409. The page then starts over from `/api/state`, because that personal data was reconciled against the old
  catalog and must not be paired with the new one. At most three tries; until a matching pair arrives, the page keeps
  showing what it already has, and the next poll tries again.
- The catalog stays `no-store` on purpose. A browser HTTP cache keyed only by URL could hand an owner's catalog
  (Health, quota) to a listener on the same browser. IndexedDB, keyed by person (P2), is the device copy instead.

**P1 changes the page too, and old pages must keep working.** Pages already open when `pnpm music prod` restarts
the server (a phone with Muzic in the background can stay on the old page for days) only understand `/api/data` and
its full-or-`same` answers. So:
- the new page uses the new paths (`/api/state`, `/api/catalog`);
- `/api/data` keeps its exact current contract for a transition. Its etag is computed the same way as the new
  catalog version, so an old page's `have=` poll gets its `same` answer from the current generation, with no build.
  Only a full answer (the catalog changed) is still built per request the old way. Only old pages call it, and each
  one stops calling it on its next reload;
- `/api/state` carries the page version the server is serving. A page that sees a newer version reloads itself at a
  quiet moment (hidden, or not playing), so future protocol changes need no transition of their own;
- `/api/data` is removed one release after the server log shows no calls for a week.

**Exit:**
- `/api/state` under 50 ms, and `/api/catalog` under 20 ms when served from a generation (P0's log).
- No request runs a build. With a forced 2 s build, a poll during it still answers in under 50 ms (a test).
- Receiving a finished generation blocks the main thread for under ~100 ms (measured).
- The worker writes nothing. Test: a forced slow worker reconcile overlapping a listener's favorite and a play
  write; both writes finish in under 50 ms.
- A weekly run or a `config` change shows up within one poll after its rebuild. A mood correction shows on the
  reload right after it.
- Tests:
  - a trigger during a build gives exactly one more build;
  - a failed build keeps the old generation;
  - a listener asking for the owner's etag gets 409 and no Health data;
  - two people's `/api/state` never carry each other's `user`;
  - a swap between `/api/state` and `/api/catalog` ends with a matching pair, never a mixed one;
  - an old page, still open across the deploy, keeps polling `/api/data` and works, then moves to the new page when
    it reloads itself.

**Built 2026-12-11 (ADR-036).**
- **P1a:** the build reads each track list once (credits had parsed every album twice), stops reading each year's
  ranking twice, normalizes each artist name once, and the worker's read-only connection keeps a 64 MB page cache
  (lookups ~3× faster than a fresh connection's 2 MB). Same output, byte for byte: the etag on a copy of production's
  catalog didn't change. Warm build ~0.9 → ~0.45–0.6 s. Still far from ~100 ms with hashing and compression, so P1b.
- **P1b:** `catalog-worker.ts` (started by `catalog-worker.mjs`, which registers tsx so the worker loads the server's
  TypeScript under tsx, plain Node and vitest alike) and `catalog-cache.ts` (the generation, triggers, waits). The
  person kit travels v8-serialized, so taking it in is measured. The services build at start; tests build on the first
  request that needs the catalog.
- **Left as is:** Health's per-language counts (~85 ms of the worker's build, owner only) would need indexes on the
  engine database (a `pnpm migrate`); not worth it once the build is off the main thread.
- **Tests:** `engine/test/music-catalog.test.ts` covers every exit test above but the phone ones: one more build per
  trigger, a failed build, polls during a 2 s build (5–21 ms), writes during a slow build holding a read on user.db
  (10–26 ms), 409 across roles and across a swap, `/api/state` per person, the mood reload, `/api/data` for old pages,
  and the page version.

### P2 — Show the app at once, from the last catalog

> **Scope revised 2026-12-11 (owner-approved): the work plan is `p2-instant-open.md`, which replaces the design below.**
> After P1 and P4a an open already takes 1.0–1.1 s, so P2 is cut to: identity in the page (no `/api/me`), a stored
> catalog copy only (never personal data; the network never waits for it), a Home outline, and measurement. Dropped:
> the Home snapshot, stored personal data, and drawing Home before `/api/state`. The text below is the original design,
> kept for its reasoning.

**Goal:** a repeat open draws Home in about a second; a first open shows the frame at once. The screen is never
blank, and never shows another person's data.

```text
GET /  (no-store, identity inside)  ──► frame drawn at once (rail/tabs, header, empty Home outline)
                                     ──► identity known: read this person's stored copy → Home drawn
GET /api/state                       ──► always: apply fresh personal data, store it, redraw what changed
                                         new etag: GET /api/catalog too, apply the pair, store, redraw
```

- **Draw the frame before anything else:** rail or tabs, header and an empty Home outline, with no data and nothing
  personal in it. This happens on every open, first opens included.
- **Identity in the page itself.** The page answer (already `no-store`) carries the signed-in person's id and role,
  looked up from the session cookie on that same request. That removes the `/api/me` round trip and gives an
  identity that is current, not remembered. A removed or expired device gets a signed-out page, so nothing stored is
  shown. Cost: the page can no longer be compressed once at start. While it is one 537 KB file, that means tens of
  ms of compression per open; after P4a it is a short shell and the cost is negligible (one reason P4a comes first).
- **Stored data only after identity.** The device keeps the last catalog and the last personal data in IndexedDB,
  keyed by **person, role and etag**. The page reads only the entry for the identity in this page answer, and only
  after the frame. Never the "last person on this browser". This keeps the rule of `sharing-phase-3-per-person.md`
  §6.2 (person established before personal storage is read). Every `/api/state` answer is still checked against that
  person, as today.
- **Personal data is refreshed on every answer, not only with the catalog.** Favorites, Recent and the Daily Mix
  change without the catalog changing (another device, a new day). So every `/api/state` answer is applied and stored,
  and anything stored for drawing Home (below) is rewritten whenever its contents change, whatever the etag says.
- **How fast the stored copy draws Home: decided from P0, not now.** Reading the stored catalog costs about what
  parsing it does, so the slow step after P1 decides the design:
  - *Parse is small and `derive()` or the first render is heavy (expected):* store `derive()`'s results with the
    catalog, or make `derive()` cheaper. Either way there is only one way to draw Home.
  - *Parse itself is heavy:* store a Home snapshot beside the catalog (what Home's rows need, a few hundred songs),
    draw Home from it, and load the full catalog after the first paint. Only if needed: it is a second way to draw
    Home and costs real upkeep.
- **Stale data rules.** Muzic has no sign-out action (ADR-032: a device leaves when it is removed or after a year
  unused), so cleanup is tied to the events that do happen:
  - A different person, a role change or a version mismatch skips the stored entry.
  - Any answer saying signed out (401: a removed or expired device, handled by `signedOut()`) deletes every stored
    entry on the device.
  - Redeeming another person's invite in this browser deletes every stored entry before the new person's first load.
  - Another tab changing the session is caught by the per-answer person check, as today.

**Exit:**
- On the phone, repeat opens show Home in under ~1.5 s, and first opens show the frame at once (P0's marks).
- Isolation, tested in the browser:
  - B redeems an invite in a browser where A was signed in: B never sees A's Home, and A's entries are gone.
  - A removed device shows signed-out, with nothing stored drawn and IndexedDB empty afterwards.
  - An owner turned into a listener never sees the stored owner catalog (Health, quota).
- Freshness, tested in the browser, with the catalog unchanged:
  - a favorite added on another device shows after the next open or poll;
  - the first open of a new day shows the new Daily Mix, not yesterday's stored one (stored first, replaced when
    `/api/state` answers).

### P3 — Send less catalog

**Goal:** cut the 7.3 MB the phone downloads and parses, if P0 shows parsing or transfer still matters after P1–P2.

Options, chosen from P0's numbers:

- **First find what fills it:** a size breakdown of the catalog by section and field.
- **Only the current language** (the other loads when switched).
- **Home first from the server:** a small Home answer for first opens and new catalogs, with the full catalog after
  the first screen (P2's stored copy already covers repeat opens on the device).
- **Trim fields** the listener pages never use (the listener view is already trimmed: `listenerView`).
- **Parse off the main thread** (a Web Worker) if parsing still freezes the screen.

**Exit:** the phone's download and parse under ~1 s, measured.

### P4 — Structure the page: modules, tokens, size blocks, components

**Decision (owner, 2026-12-11, ADR-035):** no framework. No React, no shadcn, no Tailwind, no build step required.
Plain HTML, CSS and JavaScript, organised into native ES modules and CSS files. A framework would be a rewrite of
~5,000 lines of tuned behaviour (D-pad focus, scroll return, the phone player, background play) and doesn't solve
screen sizing, which is a CSS problem. If Moviez's pages ever need much more interactivity, a small no-build option
(Preact with `htm`, or Lit) is the one to weigh, not React with a toolchain.

The target, which both apps share:

```text
tokens.css      colours, type scale, spacing, radii, motion       ← one source for Muzic and Moviez
   │
sizes.css       WEB SIZES · PHONE SIZES · TV SIZES                ← one block per screen, one knob each
   │            (body.web / body.phone / body.tv, set in one place)
   ▼
components      box, list row, tile, chip, player, rail/tabs      ← read tokens only, no fixed pixels
   │
pages           Muzic pages · Moviez pages                        ← assemble components and data
```

#### P4a — Split into modules, no change in behaviour

- Split the 6,800 lines (~1,480 of CSS, ~5,150 of JavaScript) into files served beside the page:

  | File | Holds | Shared with Moviez |
  |---|---|---|
  | `tokens.css`, `sizes.css` | the look's variables, the size blocks (filled out in P4b) | yes |
  | component styles | boxes, lists, tiles, chips, player, rail/tabs | yes |
  | Muzic page styles | page-specific | no |
  | player module | embed, queue, Media Session, controls | yes |
  | sign-in and people module | session, invites, pairing, owner pages | yes |
  | shell module | rail, tabs, header, routing, D-pad, screen class | yes |
  | data and state module | loading, the stored catalog (P2), listener layer | partly |
  | Muzic page modules | Home, Mixer, Albums, Artists, Charts, History, Search | no |

- **Native ES modules** (`<script type="module">`, `import`/`export`). The global state objects (`S`, `Q` and the
  rest) become exports of the data and state module; that is the main mechanical work.
- **A static-file route** for these files, serving only names from a fixed list (no paths built from the URL).
  Public like the page itself, since none of them hold data.
- **Production serves every file as it was at start,** the same rule as the page today (`pageAtStart`). Otherwise an
  edit during a run would mix old and new files in one open.
- **Versioned files with long caching** (decided in the split proposal): every file is served under
  `/assets/<page version>/`, one version for the whole set, cached for a year, so a phone stops downloading the page on
  every open (today `no-store` sends ~150 KB each time). The HTML shell stays `no-store`, which P2's identity needs
  anyway. **The shell preloads every module** (`modulepreload`), so the import chain costs one parallel round, not a
  round trip per level.
- **Start-up keeps today's order:** `main.js` replays the original top-level statements in file order, as numbered
  steps that modules export; a declaration that depends on run time (`keyNav` after `applyLayout()`) becomes a step.
  Import loops are allowed, but top-level initialisers read only their own module, `util.js` and `state.js`.
- **A release during an open recovers by itself:** an old version's files are 404, so the shell's inline handler
  reloads once (guarded) and then shows a Reload button; previous releases' files are not kept (owner, 2026-12-11).
- The security policy already allows same-origin scripts and styles (`'self'`), so it needs no change.
- **Tests:** 12 test files read `dashboard.html` directly for markers. Core tests import the core modules; the rest
  use a helper that reads all files. A module guard checks identifiers, imports and the loop rule.
- **Browser acceptance check** through the real served module graph (desktop and phone size): no page error, console
  error or failed request; Home painted; every page opened once; the release-mid-open recovery seen. Run with
  Playwright as a tool against the dev server, not added as a project dependency (owner, 2026-12-11).
- Check afterwards: D-pad paths (`dashboard-remote.md`), phone journeys, the player, sign-in, scroll return.
- **Measure both opens** on the phone through Funnel: cached (expected 0.2–0.5 s faster than 2.2 s) and empty cache
  (no slower than 2.2 s, within ~0.2 s).

Details, module list and order of work: `p4a-module-split.md`.

**Exit:** same behaviour in every journey checked; the browser acceptance check passes; cached opens faster and
empty-cache opens no slower (measured); `dashboard.html` is a short shell.

#### P4b — Tokens and one size block per screen

- **Tokens.** Every CSS colour has one source in `tokens.css` (the JavaScript palette stays hex: the Recent API, the
  page glow and the SVG hearts need hex values). A type, spacing,
  radius and shadow scale is defined for new styles, and role tokens (`--row-thumb-w`, `--box-h2`) name the sizes the
  phone block changes. Names describe the role, not the screen. Old fixed pixel values are not converted in P4b: a
  check stops any file gaining more, and P4c converts them as it rebuilds each page (owner, 2026-12-11, after two
  reviews).
- **One size block per screen**, following the pattern ADR-029 and ADR-031 already proved:
  - `WEB SIZES` keeps its knob `--web-k` and its behaviour (content at 90%, players unchanged);
  - `PHONE SIZES` keeps its knob `--ph-k` and its floors (44 px tap areas, 14 px song titles);
  - **`TV SIZES` is new**: a zoom `--tv-k` on the page content like the web's. It starts at 1, what a TV draws
    today (not the web's 90%). P6 tunes it and adds overscan margins and a larger focus ring from a real TV.
- **The screen class is set in one place** (today `applyLayout` sets `phone`): exactly one of `body.web`,
  `body.phone`, `body.tv`. **The TV is identified explicitly**: the WebView shell adds `KappsTV/1` to its user
  agent, and a `?screen=tv` override exists for testing in a desktop browser. "No fine pointer" stops being a test
  anywhere, since phones have no fine pointer either; tablets and touch laptops count as web (owner, 2026-12-11).
- Layout rules that differ by screen (rail vs tabs, player arrangement) stay keyed on the screen class. Sizes come
  from the blocks, so a rule says *where* things go and the block says *how big*.

Details and slices: `p4b-tokens-sizes.md`.

**Exit:** no colour literal in CSS outside `tokens.css` and no CSS file gains a fixed size (a check script); web and phone
unchanged (computed styles and screenshots before and after each slice, at the standard sizes);
`?screen=tv` draws the TV size block in a desktop browser.

**Built 2026-12-12.** Every CSS colour reads a role token; sizes the laptop and phone share are 20 role tokens
(`tokens.css` "Role sizes", set for the phone in PHONE SIZES); `--ph-*` now means phone-only. One screen class
(`body.web` / `body.phone` / `body.tv`, `KappsTV/1` or `?screen=tv`), TV SIZES as the `--tv-k` zoom. Every slice's
before/after diff was empty at five web and phone viewports, and at `--ph-k: 0`; the token check guards the counts
(`music-css-tokens.test.ts`). The browser acceptance check passes; D-pad, phone and player journeys checked
(scripted); `?screen=tv` screenshots at 1920×1080 and 960×540. Details: `p4b-tokens-sizes.md` §13.

#### P4c — Shared components

- **Components are small render functions** in plain modules: given data, they return markup (the page's existing
  pattern, HTML text with the shared `esc()` for every value) and, where needed, attach their behaviour. One module
  per component: box and box header, list row, tile and tile row, chip and chip row, player, rail and tabs, sheet
  and menu.
- **Each component reads tokens only**, so it scales with the size blocks without its own phone or TV variants. The
  fixed pixel values P4b left in old styles are converted here, page by page, as each is rebuilt.
- **Focus is part of the component:** each focusable part carries what the D-pad code needs, so a Moviez poster row
  and a Muzic tile row move focus the same way with no extra code.
- **Muzic's pages are rebuilt from them, one component at a time** (each component switched on every page at once,
  so there are never two versions side by side; `p4c-shared-components.md` §9 decision 2). No change in what the
  listener sees.
- **The player and the rail/tabs share their look, not their code** (§9 decision 1): one instance each in the shell,
  driven by id; their code is split when Moviez's watching is designed.
- These modules are what Moviez imports (`kapps-platform.md` §3). Moviez-only parts (poster, film page) are added to
  the same set when Moviez needs them, following the same rules.

Details and slices: `p4c-shared-components.md` (proposed 2026-12-12, revised after two reviews; three decisions for the owner in its §9).

**Exit:** every Muzic page drawn from the shared components; journeys checked as in P4a; a short note listing the
components and their inputs, which Moviez starts from (`p4c-shared-components.md` §14).

**Built (2026-12-12):** `engine/src/web/ui/` holds html, icons, box, chip, row, tile and menu (modules and
stylesheets) plus the player's and rail's stylesheets; every component file reads tokens only. Fixed sizes in the
page's CSS: 1,577 → 771 (Health and People left as decided).

### P5 — Lighter drawing where measured

Only what P0 or P6 points at:

- render only the visible rows of the longest lists (scroll return and D-pad focus must keep working);
- smaller thumbnails on phone and TV, and `loading="lazy"` for off-screen tiles;
- turn off bubbles, glow and contours on weak devices or with reduced motion.

**Exit:** no frame over 50 ms in the traces that were slow.

**Plan and result:** `p5-lighter-drawing.md`. The measurements (its §2) pointed at three causes, not at windowing,
thumbnails or effects (those wait for P6): a number formatter built per view count, the queue list drawn whole, and
every minute's poll redrawing the page. Its exit (no frame over 200 ms at 4× on the two worst paths) replaced the 50 ms
above, which 4× CPU slowdown can't meet on any redraw.

**Built (2026-12-12):** `compact()` keeps one formatter; the queue list draws in chunks (to the playing song + 100, at
least 200 rows, then 200 more as it scrolls); a poll redraws only when what it brought changed (ADR-036); starting a
queue no longer redraws the page (Recent redraws Home's root on its own), and a closed player's queue isn't scrolled
(opening it scrolls it).

### P6 — Check on the TV

> **Moved 2026-12-12 (owner).** The TV check is not speed work: its real question is the WebView go/no-go
> (`12-tv-app/tv-version-updates.md` §7.3). It runs in the TV plan, after the shell is built and Muzic is at
> `/muzic/` (`kapps-paths.md`). The list below is kept as its starting checklist.

- Install the WebView shell (`kapps-platform.md` §6) pointed at Muzic and repeat P0's measurements on the TV.
- Tune the `TV SIZES` block (P4b) on the real screen: the zoom, overscan margins, a larger focus ring, and whether
  the rail, mini bar and player grow.
- Decide whether Muzic needs TV-specific arrangements beyond sizes (ADR-034, step 2) and whether P3 or P5 need more
  work for the TV.

**Exit:** a TV verdict recorded here, then the move to `/muzic/` (`kapps-platform.md` §2).

## 3. Measurements log

| Date | Device | What | Result |
|---|---|---|---|
| 2026-12-11 | Laptop (server only) | `/api/data` build, hash, compress | ~2 s per request; 7.3 MB → 923 KB Brotli (§1.1) |
| 2026-12-11 | Laptop, script on production's catalog, 4 runs | Build by section, listener data | First run 4.0 s (cold file cache: views 1.4 s, health 1.2 s, credits 0.8 s); then 0.7–0.8 s: credits ~290, health ~170, views ~90, rankings ~70, songs ~50 ms. A fresh connection per run changes little. Listener data 5–30 ms (Daily Mix ~15, reconcile ~5) |
| 2026-12-11 | Laptop, dev server + desktop Chrome, 2 opens | Whole open (Health's Speed card) | 2.1 s and 1.8 s to Home painted; the server answer is 1.2–1.7 s of it (build 0.95–1.3 s, compress 0.1–0.2 s); download, parse, `derive()`, render each ≤ 0.15 s on the laptop |

| 2026-12-11 | Owner's phone over Funnel, production | From closed | 5.6 s: page 1.0, script 1.1, wait 3.9 (server 3.8: build 3.0, compress 0.4, tag 0.17, json 0.12), download 0.4; parse 0.0, `derive()` 0.1, render 0.1 |
| 2026-12-11 | Owner's phone over Funnel, production | From the background (a "same" answer) | 3.3 s: wait 3.2 (build 2.6) for 31 KB of data |
| 2026-12-11 | Owner's phone over Funnel, production | From closed, another device open | 4.5 s: wait 3.5 (build 2.6, compress 0.4); no visible queueing this time |
| 2026-12-11 | Owner's phone, production at normal priority | From closed | 5.6 s: wait 3.6 (build 2.6). Priority made no difference |
| 2026-12-11 | Laptop, timing script via a temporary scheduled task | Build, 4 runs | 2.2–2.6 s per build (0.7–0.9 s from a terminal): throttling of task-started processes |
| 2026-12-11 | Laptop, same test after `powercfg` exemption, 3 passes | Build | 0.75–2.3 s (most 1.3–1.8 s) vs 0.9–1.3 s from a terminal at the same time (laptop busier): gap down from ~3× to ~1.4×; confirm on production |
| 2026-12-11 | Owner's phone over Funnel, production after the exemption | From closed | **3.1 s** (was 5.6): page 1.3, script 1.4, wait 1.1 (build 0.74, compress 0.12), download 0.3, phone work ≤ 0.2 |
| 2026-12-11 | Laptop, copy of production's catalog, best of 8 | Build after P1a | 0.89 → 0.58 s on one connection kept open (credits 357 → 236, health 203 → 95, views 117 → 43, rankings 91 → 38 ms); same etag |
| 2026-12-11 | Laptop, worker on production's catalog, 4 builds | A generation (P1b) | ~1.0 s in the worker (build 0.43–0.54, compress 0.35, tag 0.09, json 0.08, kit 0.02); main thread 21–32 ms (kit 11–23, reconcile 9–14); longest event-loop stall 58 ms |
| 2026-12-11 | Laptop, dev server on production's catalog (curl) | Requests after P1 | `/api/state` 6–7 ms (one 24); `/api/catalog` 4–6 ms (925 KB br, 1.1 MB gzip); `/api/data` same 10 ms, full 160 ms (compressed off the main thread) |
| 2026-12-11 | Production after `pnpm music prod` (server log) | First requests after P1 | Catalog built at start in 1.8 s (main thread 25 ms); an old page's `/api/data` poll got `same` from it (the etag carried over); a new page's open: `/api/state` 14 ms, `/api/catalog` 1 ms |
| 2026-12-11 | Owner's phone over Funnel, production after P1 | From closed | **2.2 s** (was 3.1): page 1.3, script 1.4, me 0.1, state 0.1, wait 0.1, download 0.3, derive 0.1, render 0.1, paint 0.1. The server's share is gone; the page fetch through Funnel is now most of it |
| 2026-12-11 | Laptop, dev server, Edge (the P4a browser check), 3 runs | Opens after P4a | Home painted 553–697 ms cold, 292–497 ms reopened from the cache; script starts at 203–263 ms; the shell is 5.5 KB Brotli (was ~150 KB). Not comparable with the phone rows: no Funnel |
| 2026-12-11 | Owner's phone over Funnel, production after P4a | From closed, 3 opens | **1.4 s** first open after the release (page 0.4, script 0.6), then **1.1 s and 1.0 s** from the cache (page 0.2–0.3, script 0.3–0.4); me, state, wait 0.1 each, download 0.3, phone work ≤ 0.2. Was 2.2 s (page 1.3, script 1.4) |
| 2026-12-11 | Owner's phone (Firefox, Android) over Funnel, dev server, storage bench (P2 slice 2 step 1) | Store and read back the 7.3 MB owner catalog | Cold read (description + catalog): **IndexedDB Blob 26 ms** (4 + 22), Cache API 97 ms (63 + 34), IndexedDB string 119 ms (23 + 96); warm 20 / 32 / 66 ms. Write 61–133 ms. Download of the same catalog 381–624 ms, parse 25–36 ms. Laptop (Edge): every option 17–28 ms. **Go, IndexedDB Blob** |
| 2026-12-11 | Owner's phone over Funnel, dev server, P2 slices 1–2 | Two opens from closed | **0.7 s from the stored copy** (`stored copy hit`; page 0.3, script 0.4, me 0.0, state 0.1, stored 0.1 parse + derive, render and paint ≤ 0.05; 20 KB downloaded). The open before it, with no copy yet: 0.9 s (download 0.3 s, 925 KB), and it stored the copy. `/api/me` gone (me 0.0) |
| 2026-12-12 | Laptop, dev server, Edge (P4b browser check) | Opens after P4b | Phone size: Home painted 436 ms, reopened 262 ms; stored-copy reopen 497 ms. CSS only, no speed change expected |
| 2026-12-12 | Laptop, dev server, Edge at phone size, base vs P5 (2 runs each; long frames over 50 ms) | Start a song near the top of the longest list (2,223 songs), player already created | 1×: 355–379 ms → **none**. 4×: worst frame 1.7–2.1 s → **0.16–0.20 s** |
| 2026-12-12 | Same | A quiet refresh (nothing changed) | 4×, worst frame per poll: ~450 ms → **0–90 ms** (a refresh right after a song start redraws, correctly: Recent changed). 1× with 990 rows shown: 175–185 ms → none |
| 2026-12-12 | Same | Open the longest list; scroll one chunk | 4× open, total long frames 1.2–1.5 s → 0.2–0.6 s; scroll 1.4 s → 0.2 s per chunk |
| 2026-12-11 | Owner's phone over Funnel, **production** after P2 slices 1–2 | From closed | **0.7 s**, `stored copy hit` (page 0.3, script 0.4, me 0.0, state 0.1, stored 0.1, paint 0.1; 33 KB downloaded). Same phone, production, earlier the same day: 1.0–1.2 s with the 925 KB download |

**What the instruments show (P0):** the server log has one line per `/api/data` (`dashboard: /api/data owner full … · build: … · user: …`),
each answer carries `Server-Timing`, and Health's **Speed · this device** card keeps the last 10 opens and returns
on that device (also in the console as `Muzic speed`).

**After P1 (2026-12-11):** no request builds; deployed the same day. A cold phone open is 2.2 s, never blank over 3 s, so P2 stays after P4a. What's left is mostly getting the page through Funnel (~1.3 s): P4a's cached, versioned files are the lever.

**So far (P0):** the build is the largest server step, and `credits` (credit lookups) plus owner-only `health` are most
of it, a P1a target. Listener data is small, so Codex's concern is measured and minor. A cold file cache can
quadruple the build.

**Phone runs (2026-12-11):**
- **The phone's own work is tiny** (parse 0.0 s, `derive()` 0.1 s, render ≤ 0.1 s). 70–95% of every open is the
  server's answer, so P1 is the fix.
- **P2's Home snapshot is not needed**, and P3 likely isn't either: re-check after P1.
- **A return from the background still waits 3.2 s for 31 KB,** because "same" polls rebuild the catalog.
- **Production builds ~3× slower than the dev server on the same database,** in every section alike (credits ~1,000
  vs ~290 ms). **Cause: Windows throttles processes that Task Scheduler starts.** The same timing script measured 2.2–2.6 s
  per build when run through a scheduled task, and 0.7–0.9 s from a terminal. This laptop's Core 7 150U has 2
  performance and 8 efficiency cores, and windowless background work is kept on the slow side.
  - Setting the task to normal priority (`-Priority 4`, now in `register-music-dashboard-task.ps1`) didn't change it
    (2.6 s after re-registering).
  - Fix to try: exempt Node from power throttling, once, as admin
    (`powercfg /powerthrottling disable /path <node.exe>`), then restart and re-measure. The path is Volta's
    versioned `node.exe`, so a Node upgrade needs the exemption again.
- **Confirmed on production:** after the exemption and a restart, the build is 0.74 s (from 2.6 s) and a cold open
  3.1 s (from 5.6 s).
- **Where a cold open's 3.1 s goes now:** ~1.3 s getting the page through Funnel (connection, then the `no-store`
  page; 0.3 s when the connection is already warm), ~1.1 s for `/api/data`, ~0.3 s downloading it, ≤ 0.2 s on the
  phone. P1 removes most of the 1.1 s. P4's cached, versioned files are the lever on the page's share.

**After P4a (2026-12-11):** a phone open from closed is 1.0–1.1 s, and 1.4 s on the first open after a release. The page and its files no longer cross Funnel on every open (page + script 2.7 s → 0.5–0.7 s). Repeat opens already meet P2's "under ~1.5 s" exit; what P2 still adds is the frame at once on a first open, identity in the page (no `/api/me` round trip) and no wait for the network before Home.
- No 10 s open was reproduced. Cold file caches (§3, 4 s builds) plus BelowNormal priority are the likely cause.

## 4. Not worth doing

Minifying the page (saves little after compression), a framework rewrite (React, shadcn, Tailwind: decided against,
ADR-035), a service worker for speed (the install
plan chose none, `dashboard-install.md`; IndexedDB in P2 covers the catalog), caching the catalog in the browser's
HTTP cache (a URL-keyed cache can cross people on a shared browser; see P1).
