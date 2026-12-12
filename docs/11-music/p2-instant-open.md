# P2 — Show the app at once: the work

**Status:** done 2026-12-11. Slices 1 and 2 in production (phone open 0.7 s from the stored copy); slice 3 cut to the frame timing (no Home outline, owner); slice 4 closed here. Revised the same day after four rounds of review (Codex, Claude; §8),
the last of which cut it back to what a family app needs. `performance-optimizations.md` §2 P2 points here.

Parent plan: `performance-optimizations.md` (P2, §3). Rules it keeps: `sharing-phase-3-per-person.md` §6.2 (the person
is known before anything stored is read), `p4a-module-split.md` (module rules, start-up order), ADR-035 (no framework,
no build step).

## 1. Why a smaller P2

The original P2 was written when an open took 5.6 s. After P1 and P4a, an open from closed on the phone takes
1.0–1.1 s, which already meets P2's "under ~1.5 s" exit. What is left in a repeat open (rounded Speed card steps; they
add up to ~1.25 s because some overlap):

```text
page + script (from the browser cache)   ~0.35 s
/api/me                                   0.1    ← a round trip that only says who is signed in
/api/state                                0.1
/api/catalog wait + download              0.4    ← ~925 KB, every open, even when nothing changed
derive + render + paint                   0.3
```

The catalog download is the largest remaining step. It also costs ~0.9 MB of mobile data on every open. `/api/me` is
the second step worth removing. The phone's own work is small (parse ~0, `derive()` ~0.1 s), so the original plan's
Home snapshot is not needed.

## 2. Scope

### In

1. **Identity in the page.** The page answer carries the signed-in person (id, role), read from the session cookie on
   the same request. `/api/me` is called on open only when the page could not tell (§4 slice 1).
2. **A stored catalog copy, catalog only.** The device keeps one catalog, named by person, role and page version, with
   its etag in a small description stored beside it. On open, the page reads it and calls `/api/state` at the same
   time. If the copy is back and its etag matches, there is no catalog download. If it isn't back when `/api/state`
   answers, the page downloads the catalog as today and ignores the copy. So a slow or stuck read can never make an open
   slower than today's.
3. **Isolation:** two rules (§5).
4. **A Home outline** in the shell: a few placeholder shapes in Home's area, no text, replaced at the first render.
   This means a first open never shows an empty main area. It is kept only if it looks right on the phone (slice 3).
5. **Measurement:** whether the stored copy was used (and why not) and its read time, plus the frame's first paint, in
   each open record and so on Health's Speed card.

### Out (and why)

| Dropped | Why |
|---|---|
| Home snapshot | Parse is ~0 and `derive()` ~0.1 s on the phone (§3 of the parent plan) |
| Storing favorites, Recent, Daily Mix | `/api/state` is ~0.1 s and runs alongside the stored-catalog read, so drawing earlier gains almost nothing. Without stored personal data, no stale hearts or yesterday's mix can be shown. Can be added later on the same storage if the Speed card shows slow `/api/state` answers on mobile networks |
| Drawing Home before `/api/state` answers / offline Home | Follows from the line above. Offline still shows "Can't reach Muzic", as today; YouTube needs the network to play anyway |
| Tidying-up machinery: cross-tab clear marks, write cancelling, clearing on a person change, a late copy cancelling a running download | The two rules in §5 already keep every person's copy from anyone else; these only tidied up sooner, and the next open tidies anyway (§8, fourth review) |
| Service worker | Unchanged decision (`dashboard-install.md`, parent plan §4). If the Cache API wins the storage measurement, the page uses it directly, with no service worker |

### Expected result

- A repeat open with an unchanged catalog: **~0.65–0.75 s** to Home painted (from 1.0–1.1 s), and ~30 KB of data
  instead of ~950 KB. **This number assumes the stored read takes 0.1–0.15 s on the phone, which is not yet
  measured**; slice 2 measures it first.
- An open after a catalog change (weekly run, mood correction) works as today, plus one write to storage after the
  first paint.
- A first open after a release: the frame and Home outline appear as soon as the styles arrive. Home itself appears at
  about today's time.
- **Worst case is today's open:** a stuck, slow or broken stored copy falls back to the network within one load.

## 3. How an open works after P2

```text
GET /  (no-store)  ── shell + identity: a person · signed out · unknown
  │
  ├─ signed out ──► signed-out screen at once; clear the stored copy; no API calls
  ├─ unknown ─────► GET /api/me as today (503 → "Can't reach Muzic", retry); nothing stored is touched
  │
  └─ a person ──► set ME (before any storage read, §6.2)
                  ├─ read the description; if it names this person, role and page version,
                  │  read the catalog too; otherwise delete the copy unread           ┐ at the
                  └─ GET /api/state (names person + etag)                              ┘ same time
                        │
                        ├─ st.person ≠ ME.id ──► person-change step (as today)
                        ├─ copy back, etag matches, catalog valid
                        │      ──► derive → apply state → draw Home          (copy: hit)
                        └─ anything else (no copy, not back yet, mismatch, invalid, failed)
                               ──► GET /api/catalog as today → derive → apply → draw Home
                                   └─ after paint: store the new catalog, replacing the copy
```

Polls and returns to the page work as today: they already keep the catalog in memory and send `have=`. Storage is
written only when a new catalog arrives from the network.

## 4. Work, in slices

Each slice can be committed by itself and leaves the app working.

### Slice 1 — Identity in the page

**Server (`engine/src/music/dashboard.ts`):**
- The page route (`/` and invite paths) resolves the session cookie, as the API routes do, but does not require one.
  A renewed session sets the cookie, as the API routes do.
- The shell gets an identity block, filled per request, in one of three states:

  | State | Block | When |
  |---|---|---|
  | A person | `{"person":{"id":"…","role":"owner"}}` | A valid session |
  | Signed out | `{"person":null}` | No cookie, or the session is unknown, expired or its device removed |
  | Unknown | `{"unknown":true}` | Sign-in unavailable (no user store, the case where `/api/me` answers 503 today), an error while resolving, and invite paths |

  It is a `<script id="mz-me" type="application/json">` data block, not run by the browser, so the security headers are
  unchanged. The JSON escapes `<`.
- The page is already compressed per request. A ~5.5 KB shell costs negligible time.
- `/api/me` stays: it is the fallback for "unknown", and old tabs left open at the release use it. Removing it is a
  later decision.

**Page (`engine/src/web/`):**
- `load()` reads the identity block. A person → `ME` set from it, with no request. `LISTEN.setPerson` and
  `moveLegacyQueue` run as before, in the same place.
- Signed out → `signedOut()` straight away, with no `/api/state` call.
- Unknown, missing or unreadable → fetch `/api/me` exactly as today (401 → signed out; 503 or an error → "Can't reach
  Muzic" and retry). Nothing stored is read or cleared in this state.
- Every `/api/state` answer is still checked against `ME.id`. That check also covers an identity that changed between
  the page and its first call.
- Doc comments now say where `ME` comes from (`state.js` line 15, `core/listener.js` line 233): `{ id, role }` from
  the page, or `{ id, name, role }` from `/api/me` on the fallback.

**Tests:** route tests for each identity state: signed in, no cookie, removed device, expired session, renewed session
(cookie set), sign-in unavailable (→ unknown, not signed out), invite path (→ unknown), escaping, `no-store`.

### Slice 2 — Stored catalog copy

**Step 1, measure (about an hour; decides whether slice 2 ships).** A throwaway test page on the dev server, then on
the phone over Funnel, times writing and reading back the real catalog three ways, for **both the listener and the
owner catalog** (the owner's adds Health and is larger):

| Option | Description (person, role, version, etag, saved) | Catalog read | Caveat |
|---|---|---|---|
| IndexedDB, string | a small record of its own | a second record; the string is copied on the main thread | Simplest |
| IndexedDB, Blob | a small record of its own | a second record, then `blob.text()` | One extra step |
| Cache API, own key | response headers | `.text()` on the matched response | Secure pages only (Funnel and localhost are) |

**The key is person, role and page version, not the etag.** The read starts before `/api/state` has said which etag is
current, and the Cache API needs the exact key to find anything. The etag sits in the description, which the page reads
without the catalog, so checking a copy never costs a 7 MB read. The Cache API here is not the HTTP cache: the page
writes and finds entries itself, under a key naming the person, so it has none of the HTTP cache's risk of mixing
people (P1).

Pick the fastest catalog read. **Go on only if it is clearly under today's wait + download (~0.4 s on the phone) for
the owner catalog**, since that is the one the owner's Speed card shows. Otherwise stop: only slices 1 and 3 ship, and
the numbers go in the parent plan's §3.

**Step 2, build:**
- **New core module `core/copy.js`** (imports nothing, testable through `coreModule`):
  - `copyFor(desc, me, version)`: person, role and page version all equal; decides whether the catalog is read at all.
  - `copyCurrent(desc, etag)`: the stored etag equals `/api/state`'s; decides whether a read catalog is used.
  - `catalogValid(cat, etag)`: the minimum shape that `derive()` needs (`languages` a non-empty array, each entry with
    a `language` and its song lists) and `cat.etag === etag`. Valid JSON such as `{}` does not pass.
- **New page module `stored.js`:** a small wrapper over the chosen option, holding one copy: its description
  `{ person, role, version, etag, savedAt }` and the catalog text. It has four functions:
  - `describe()` resolves with the description, or `null` on any failure. An IndexedDB open that is `blocked`, errors
    or never settles counts as a failure.
  - `catalog()` resolves with the catalog text, or `null`. It is called only after `copyFor(...)` passed.
  - `write(desc, text)` replaces the copy in one step that either fully happens or doesn't: one IndexedDB transaction
    for both records, or one Cache API `put`.
  - `clear()` deletes the copy, and resolves when the delete has finished or after 500 ms, whichever comes first.

  None of them throws. With storage off, missing or full, the page behaves as today.
- **`data.js` `load()`, open only:**
  - right after `ME` is set, start `/api/state` and `describe()`. If `copyFor(...)` passes, start `catalog()` at once,
    still before `/api/state` answers. If it fails, `clear()` in the background (not awaited), without reading the
    catalog;
  - when `/api/state` answers: if the catalog text is back and `copyCurrent(...)` passes, parse it and check
    `catalogValid(...)`. If all pass, use it;
  - **otherwise `/api/catalog` at once, as today**, and ignore the copy if it arrives later (the loader's sequence
    number already drops stale results). This covers no copy, not back yet, a stale etag, a failed read and an invalid
    catalog;
  - an invalid copy is also cleared in the background, so the load's error retry never picks it again. The new
    catalog's write would replace it anyway;
  - **so the open's critical path gains nothing over today's** except, on a usable copy, parsing and checking it
    (parse ~0 on the phone).
- **Write:** after the first paint, when idle, only when a catalog came from the network. One check just before it:
  skip if the page is signed out or its person changed. Any other leftover is caught by the rules in §5.
- **Clears:** when the page says signed out, on any 401 (`signedOut()`), and before the reload after redeeming an
  invite (awaited, so B's open never finds A's copy; the 500 ms limit means a stuck delete can't block sign-in). The
  person-change step is unchanged: its reload opens as the new person, and that open deletes the old copy unread.
- **Speed record:**
  - a `stored` step (read time);
  - `copy: hit | miss | late | invalid | none` in each open record, shown on the Speed card.

**Tests:**
- `copy.js` unit tests:
  - every mismatch: person, role, version (`copyFor`), etag (`copyCurrent`), missing fields;
  - catalogs that parse but are invalid (`{}`, missing or empty `languages`, an etag differing from the description's);
  - a valid catalog.
- Module-guard test updated for the two new modules.

### Slice 3 — Home outline and frame timing

- A Home placeholder in the shell (a few rounded boxes in Home's row shapes, tokens only, no text) for web and phone
  sizes. The first `renderBrowse()` replaces it. It is never shown on other pages, the signed-out screen or invite
  links.
- The open record adds `frame`, the browser's first contentful paint.
- **Design check on the real phone:** on a repeat open the outline shows for ~0.4 s before Home replaces it. A brief
  placeholder can feel worse than an empty frame. If it does, it is dropped and only the frame timing ships.

### Slice 4 — Browser check, phone measurement, docs

- **`engine/scripts/page-check.mjs`** gains the exits in §6.
- **Phone:** 3+ opens from closed on production after release (Speed card), logged in the parent plan's §3.
- **Docs:**
  - the parent plan: P2 section rewritten to this scope, progress table, §3 log;
  - `sharing-phase-3-per-person.md` §6.2: a line saying the stored catalog is named by its person and read only after
    `ME`;
  - this file gets a "Built" section.

## 5. Isolation

**Two rules keep every person's copy from anyone else:**
1. **Every use checks the key.** A copy is used only when its person, role, page version and etag all match this page
   and `/api/state`.
2. **Every open deletes a copy that isn't its own,** without reading its catalog, once the person is known.

Everything else only tidies up sooner. If a leftover copy survives (an old tab writing late, a person change), the next
open on that browser deletes it.

| Event | What happens |
|---|---|
| Open, signed in | The description is read first; the catalog only if person, role and page version match. Anything else is deleted unread |
| Page says signed out (removed device, expired, first visit) | Signed-out screen; `clear()`. Worth doing on its own: the owner catalog holds Health and quota data, and shouldn't stay on a removed device |
| Page says unknown (sign-in unavailable) | `/api/me` as today; storage untouched |
| Any API answer 401 | `signedOut()` → `clear()` |
| Invite redeemed in this browser | `clear()` awaited, then the reload into the new person |
| Invite link expired or refused | No clear: the session may still be valid. (Showing "This link has expired" to someone already signed in is an existing quirk, out of scope here) |
| `/api/state` names another person | Person-change step, as today; the reload's open deletes the old copy |
| Role changed (owner → listener) | The page names the new role, so the owner copy doesn't match and is deleted unread |
| Catalog changed | Etag mismatch → download as today → copy replaced |
| Release | Page version mismatch → one full download after every release, CSS-only ones included → copy replaced. A deliberate choice: simpler than tracking which releases change how the catalog is used |

Personal data (favorites, Recent, Daily Mix) is never stored, so it is always the server's current answer.

## 6. Exits

**Speed (phone over Funnel, production, Speed card):**
- A repeat open from closed with an unchanged catalog: Home painted in **≤ ~0.8 s**, and `copy: hit`, with no
  `/api/catalog` request.
- A first open after a release: the frame painted in ≤ ~0.6 s; Home no slower than today (1.4 s).

**Robustness (browser check, dev server).** In each case Home is painted no later than in a run with storage turned
off (plus a 100 ms allowance for noise):
- **Stuck storage:** the storage read is held pending (patched in the test) while `/api/state` succeeds. Home is
  painted from `/api/catalog`, `copy: late`, no error, and a late result does not redraw.
- **Invalid copy:** a copy with matching person, role, version and etag but a broken catalog (`{}`). Home is painted
  in the same open from `/api/catalog` (`copy: invalid`), and the copy is replaced by a valid one.
- **Sign-in unavailable:** the page with an "unknown" identity falls back to `/api/me` and shows "Can't reach Muzic"
  on 503, not the signed-out screen. Storage is untouched. (Route test plus a page-logic check.)

**Isolation (browser check, dev server):**
- B redeems an invite in a browser where A was signed in. B's first Home never shows A's data, and A's copy is gone
  before B's first load reads storage. B's own copy follows.
- A removed device (owner removes it through People): the next open shows signed-out, makes no API calls, and leaves
  storage empty.
- An owner turned into a listener: the next open has no Health page and no owner fields, the owner copy is deleted
  unread, and the new copy names `role: listener`.

**Freshness (browser check, catalog unchanged):**
- A favorite added on a second device of the same person (a second invite from People) shows on the first device at
  its next open or poll.
- New day's Daily Mix: the dev server has no clock override, so this is checked structurally: the stored catalog holds
  no personal data (no `user` block), and Home's mix comes from `/api/state`.

**No regressions:** every page opens at both sizes (the P4a check), the release-mid-open recovery still works, typecheck
and vitest pass.

## 7. Risks and open points

- ⚠ **Stored read speed on the phone** is unmeasured. Slice 2 step 1 decides. A fallback if all three options are too
  slow is P3's "only the current language", which halves what's stored.
- ⚠ **Storage size:** one ~7 MB copy per browser. That is well within browser quotas. If the browser evicts it, the
  next open downloads as today.
- ⚠ **The TV's WebView** (P6) may behave differently with IndexedDB or the Cache API. The network never waits for
  storage and failures are quiet, so the worst case is today's open; P6 measures it.
- **Old tabs at the release:** they keep calling `/api/me` and `/api/state` and reload into the new page at a quiet
  moment (existing version check). Nothing new is needed.
- ? **Home outline:** shapes only, no text (per the "no explainer text" rule). Kept only if it feels right on the
  phone (slice 3).
- ✓ **`/api/me`:** kept (the "unknown" fallback and old tabs). Whether to remove it later is not part of P2.

## 8. Reviews (2026-12-11)

Four rounds on the draft (Codex, Claude). Every point was accepted; the fourth round then removed machinery that the
two isolation rules (§5) already make unnecessary.

| Point | From | Outcome |
|---|---|---|
| A storage read that never settles stalls the open | Both | The network never waits for storage: when `/api/state` answers without a usable copy, the catalog is fetched at once (§3, slice 2). Stuck-storage browser test |
| A first fix (a 250 ms deadline, an awaited clear) still sat in front of the network | Codex | Deadline and in-load awaited clears removed |
| Valid JSON with a broken catalog is used again on every retry | Codex | `catalogValid()` with the embedded etag; cleared and fetched in the same load; invalid-copy browser test |
| "Sign-in unavailable" would read as signed out and wipe the copy | Claude | Three identity states; fallback to `/api/me` on unknown; route test (slice 1) |
| The etag can't be in the key (the read starts before `/api/state`); one record holding description and catalog makes "delete unread" a 7 MB read | Claude | Key is person + role + page version; etag in a description read without the catalog |
| Step 1 measured only the listener catalog | Claude | Both timed; go/no-go on the owner catalog |
| An expired invite link would wipe a signed-in person's copy | Claude | No clear on that path (§5) |
| A reload can cut a clear off halfway | Claude | `clear()` resolves on completion (500 ms limit), awaited before the invite reload |
| Budget, outline flicker, page-version cost, doc comments | Claude | §1 note, the assumption behind the target, slice 3 design check, §5 release row, slice 1 doc comments |
| Deferred writes can undo clears; other tabs can recreate a copy | Codex | First handled with a per-tab clear counter, write cancelling and a cross-tab clear mark; **removed in round 4**: the next open deletes any leftover unread |
| Too much machinery for this app | Claude (round 4) | **Removed:** the cross-tab clear mark, the per-tab counter and write cancelling (now one check before writing), the clear inside the person-change step (it stays synchronous, as today), and a late copy cancelling a running download (`hit-late`, `AbortController`). Their tests went too: the old-tab late write, slow storage, `hit-late`, the timing gap on the Speed card, and the 50 ms gate (replaced by "no slower than storage off"). Two writes in a fixed order became one all-or-nothing write |

## 9. Built

**Slice 1 (2026-12-11).** As planned. The shell carries an `<!--mz:me-->` mark that the page route replaces per request
(`identityBlock`, `pageWithIdentity` in `dashboard.ts`); the page reads it with `pageIdentity` (`core/person.js`).
- Route and parser tests: `engine/test/music-page-identity.test.ts`.
- Browser check (`page-check.mjs` §6): signed in → Home with no `/api/me`; signed out → the gate, no API call; unknown
  → `/api/me`, then Home. Passed on the dev server, with the P4a checks at both sizes.

**Slice 2 step 1, measured (2026-12-11): go, with IndexedDB Blob.** The owner's phone (Firefox on Android) over Funnel,
reading back the 7.3 MB owner catalog:

| Option | Cold read (description + catalog) | Warm read | Write |
|---|---|---|---|
| IndexedDB Blob | **26 ms** (4 + 22) | 20 ms | 67–80 ms |
| Cache API | 97 ms (63 + 34) | 32 ms | 58–61 ms |
| IndexedDB string | 119 ms (23 + 96) | 66 ms | 130–133 ms |

Downloading the same catalog took 381–624 ms on the phone, so the Blob read is ~15× faster. The bench read the options in
table order, so the Blob's database open may have been warmed by the string option's; a real open's first read is
likely ~45 ms (the string option's 23 ms open plus 22 ms), still far under the bar. Only the owner catalog was timed:
the listener's is smaller, so the owner's is the upper bound. The bench page was a dev-only throwaway and has been
removed.

**Slice 2 (2026-12-11).** As planned, with IndexedDB Blob: `core/copy.js` (`copyFor`, `copyCurrent`, `catalogValid`) and
`stored.js` (`readCopy`, `writeCopy`, `clearCopy`; database `muzic`, stores `meta` and `body`, one key). In `load()` the
copy is parsed, checked and derived inside one `try`, so anything broken in it (shape or a `derive()` error) falls back
to `/api/catalog` in the same load. `signedOut()` clears, except on the expired-invite path (`keepCopy`); a redeemed
invite awaits the clear before its reload. Speed card: `stored copy hit | miss | late | invalid | none`.
- **Finding:** from localhost `/api/state` answers in ~5 ms, before the copy is read back (~25 ms), so on the laptop the
  copy is `late` and the page downloads, which is the "never wait for storage" rule working. Over Funnel `/api/state`
  takes ~100 ms on the phone, so the copy should win there; the phone exit (§6) confirms it. If the phone shows `late`,
  the fallback is the race dropped in round 4 (a copy that arrives before the download finishes cancels it).
- Browser check (`page-check.mjs` §7), with `/api/state` held 150 ms where the copy should win: stored after the first
  paint (7.3 MB, owner, no personal data); reopen from the copy with no `/api/catalog`; a broken copy replaced in the
  same open; stuck storage no slower than storage off (489 vs 453 ms, within the allowance); B redeeming where the
  owner was finds no copy (`none`) and stores a listener copy (this is also the owner → listener case: there is no
  role-change action in the app); a removed device signed out with no API call and storage empty. Passed with all
  earlier checks.
- **On the owner's phone (dev server over Funnel):** a reopen took **0.7 s**, `stored copy hit`, 20 KB downloaded; the
  open before it (no copy yet) 0.9 s with the 925 KB download. The copy wins the race over Funnel, as expected, and the
  ≤ ~0.8 s exit is met on dev.
- **In production (2026-12-11, owner ran `pnpm music prod`):** a phone open from closed took **0.7 s**, `stored copy hit`,
  33 KB downloaded (1.0–1.2 s earlier the same day). The repeat-open speed exit (§6) is met.
- Tests: `engine/test/music-page-copy.test.ts`; full suite green (five timing tests failed once under load and passed
  alone).

**Slice 3 (2026-12-11): frame timing only; the Home outline was dropped (owner).** At 0.7 s, Home follows the frame by
~0.3 s, so a placeholder would only flash, and a splash screen (a logo over an empty screen) would hide the tabs that
already show at once. Each open record now carries `page.frame` (the browser's first contentful paint), shown as
`frame` on the Speed card. Revisit only if first opens feel blank.

**Slice 4 (2026-12-11): closed.** The browser check covers §6's isolation and robustness exits. Freshness needs nothing
new: personal data is never stored (checked in §7a), so favorites and the Daily Mix always come from `/api/state`.
`/api/me` stays for the "unknown" fallback and old tabs.
