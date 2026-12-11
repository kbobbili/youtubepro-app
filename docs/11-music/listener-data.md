# Music dashboard: listener data on the server (Favorites, Recent, History) — master plan

Status: **approved for build 2026-12-07** (user); **all five phases built 2026-12-07**: server foundation, listener layer and Recent, play counter and outbox (after the phone spike), the History page with the page side of the `history` recipe kind, and the docs (`dashboard-home.md` §6.3–6.4, `dashboard-remote.md`, `dashboard-mobile.md`). Open: the real-device checks in §13 (a locked phone through three songs, phone to laptop within a minute, offline then back), which need the owner's phones. Dashboard only: no engine
database, catalog, playlist, weekly-run or YouTube quota change. Replaces the separate plan `recent-on-server.md` and the
History draft of the same day (never committed); their decisions are carried here. **Revised 2026-12-07 after two
reviews:** the counter's threshold check, outbox versions and tab coordination, per-play acceptance and batch sizing,
the unsaved overlay, delayed and skewed times, one calendar definition of "last 7 days", a `history` recipe kind, and a
phone spike before the counter is built (§5, §6, §9, §12). **Second review, same day:** only listening the page can
prove is credited (no "played to the end" guess), acknowledged records move into the snapshot, Recent starts are
acknowledged per operation and sent in order, one outbox per tab instead of a shared one under a lock, and 403 keeps
plays (§5.1, §5.3, §5.4, §6).

Decided (user, 2026-12-07):

| Decision | Detail |
| --- | --- |
| One server-side home for listener data | Favorites (built), Recent and History all live in `data/prod/user.db`, per person since Phase 3 (`sharing-phase-3-per-person.md`), shared by every device of that person |
| Recent shared, not imported | One Recent for all devices; the lists browsers hold today are dropped, and Recent starts empty |
| History page, option A | A week strip plus a list grouped by day, below Years (canvas: https://claude.ai/artifact/SJyGNcsj99L6LmkmbNwgVV) |
| Keep plays 90 days, show 7 | The page shows the last 7 days; the store keeps 90 |
| The 30-second rule | A song counts as played after 30 s heard, or half of it if it is under a minute |

## 1. Goal

Today only Favorites (and mood corrections, and the Daily Mix) live on the dashboard server. Recent lives in each
browser, and nothing records what you listened to. After this build:

- **Favorites:** unchanged behaviour. They are the pattern the other two follow.
- **Recent:** the last 12 queues you started, per language, the same on the laptop, the phone and the TV browser.
- **History:** a new page showing the songs you heard over the last 7 days, from any device.

## 2. The model: three kinds of listener data

The three look alike ("things about my listening") but have different shapes. The design keeps each shape honest
instead of forcing them into one table.

| | Favorites | Recent | History |
| --- | --- | --- | --- |
| **What it is** | Songs you hearted | Queues you started | Songs you heard |
| **Shape** | A set: one row per song | Latest state per queue | An append-only log |
| **Write** | Add / remove | Upsert (moves to the top) | Insert once |
| **Identity** | The song | The queue's recipe | A play ID made by the page |
| **Kept** | Until removed | Newest 12 per language | 90 days |
| **Shown** | All | 12 | Last 7 days |
| **Table** | `favorites` (exists) | `recent_queues` (new) | `plays` (new) |

**Why not one event log for everything:** Recent could in theory be derived from a log of queue starts. But it needs
the recipe stored anyway, its identity and trimming rules differ, and deriving it on every read adds work for no gain.
Separate tables keep each rule simple and each test small.

**Why not link plays to Recent:** Recent keeps only 12 queues, so a link from a 90-day-old play would point at nothing.
A play stores only the song. Showing "played from Mixer · Romantic" on a History row would be its own later change.

**Also in `user.db`, unchanged:** mood corrections and the Daily Mix.

**Stays in the browser** (per device, by design): language, last place, the playing queue, filters, volume.

## 3. Architecture

```text
            Browser (any device)                              Dashboard server (laptop)
 ┌──────────────────────────────────────┐         ┌───────────────────────────────────────────┐
 │ Player ── play counter (§6) ──┐      │         │  Write gate (§4.3)                        │
 │                               ▼      │  POST   │   origin · JSON · language · body cap     │
 │ Listener layer (§5)          outbox ─┼────────▶│        │                                  │
 │   in-memory, per language    (plays) │         │        ▼ per-kind check                   │
 │   apply at once, then write          │         │  UserStore (user.db)                      │
 │        ▲                             │         │   favorites · recent_queues · plays       │
 │        │ server snapshot + unsaved   │   GET   │   one transaction per write, trims        │
 │        │ overlay (§5.1)              │◀────────┼── /api/data  user block per language      │
 │ Pages: Home Recent · Favorites ·     │  60 s   │   (favorites, dailyMix, recent, plays 8d) │
 │        History                       │         │                                           │
 └──────────────────────────────────────┘         └───────────────────────────────────────────┘
```

**Governing rules:**

1. **The server is the source of truth** for listener data. The page shows the server's latest snapshot plus an
   explicit overlay of what this browser has not yet had acknowledged (§5.1); nothing else survives a refresh.
2. **The server stores, the page interprets.** The server checks the shape of what it stores but never resolves a
   recipe or a song to catalog data. Film, credits, mood (with corrections) and thumbnails are looked up by the page
   from today's catalog, as Favorites do today.
3. **Every write is one transaction**, including its trim. Two devices writing at once can't leave a list half
   updated.
4. **Every write is safe to repeat.** Favorites add/remove and Recent upserts are naturally idempotent; a play carries
   its own ID, and a repeat can only raise its seconds heard. So retrying after a network drop never duplicates anything.
5. **No record can block the others.** The server accepts or rejects each play on its own; the page drops what the
   server rejects or what can never be accepted, so the outbox always drains (§5.3).
6. **Losing `user.db` never stops the page.** Each kind degrades to this session only (§7).
7. **Engine boundary unchanged.** The dashboard still only reads the engine database; listener data never goes there
   (`dashboard-home.md` §6.3). Queue generation stays on the server (ADR-007).

## 4. Server

### 4.1 Storage: user schema v3, one migration

Both new tables arrive in **one** migration (v2 → v3), so there is one pre-migration copy and one version to test.
The migration list stays append-only.

**`recent_queues`**

| Column | Meaning |
| --- | --- |
| `language` | `hindi` / `telugu` |
| `recipe_key` | The queue's identity: the recipe without `label`, `color` and `shuffle`, as JSON with sorted keys |
| `recipe` | The recipe as the page sends it (JSON text, at most 1 KB) |
| `label`, `color` | What the card shows, as when last started |
| `shuffle` | 0 / 1: how it was last started |
| `played_at` | Server time (ISO, UTC) of the last start |

Primary key (`language`, `recipe_key`); index on (`language`, `played_at`).

**`plays`**

| Column | Meaning |
| --- | --- |
| `play_id` | Random UUID made by the page when the song starts. Primary key |
| `language` | `hindi` / `telugu` |
| `tmdb_id`, `song_key` | The song, keyed as a favorite (`songKeyOf`), so a play survives a new upload |
| `video_id` | Fallback when a merge renames the song |
| `played_at` | When the song started (ISO, UTC), sent by the page and checked (§4.3) |
| `heard_s` | Seconds actually heard |

Index on (`language`, `played_at`).

**Size:** about 150 plays a week, under 100 bytes each, so 90 days is about 2,000 rows per language. Recent is at most
24 rows.

**Song matching for plays:** the page matches a play by `song_key`, then by `video_id`. The server does not
reconcile plays the way it reconciles favorites on every read: favorites are a few hundred rows, while plays grow, and
`/api/data` runs every minute. A play whose song has left the catalog is hidden, not deleted.

### 4.2 Store methods (`user-store.ts`)

| Method | Does |
| --- | --- |
| `recent(language)` | Newest first, at most 12 |
| `rememberRecent(entry, now)` | Upsert; delete past the newest 12 for that language; one transaction |
| `plays(language, since)` | Plays since a time, newest first |
| `recordPlays(plays, now)` | Insert each accepted play; for a known `play_id`, keep the larger `heard_s` (nothing else changes); delete that language's plays older than 90 days; one transaction. Returns the stored `heard_s` per play |
| `trimPlays(now)` | The 90-day trim on its own, run when the server starts (a quiet month still trims) |

Constants beside the existing ones: `RECENT_KEPT = 12`, `PLAYS_KEPT_DAYS = 90`, `PLAYS_SENT_DAYS = 8` (§9.1).

### 4.3 The write gate (`dashboard.ts`)

Today `checkMoodWrite` reuses `checkFavoriteWrite`, so the request checks and the favorite rules are tangled. The build
splits them:

- **`checkWriteRequest`** (shared): allowed method, an `Origin` on the allowlist, JSON content type, JSON that parses,
  a configured language.
- **Body caps per route:** `readBody` takes a cap. Favorites, mood and Recent keep 8 KB; `/api/plays` gets **32 KB**.
  The page batches plays by serialized size (§5.3), so a valid batch never meets the cap.
- **Per-kind checks** on the parsed body: favorite, mood, recent, plays.

`checkFavoriteWrite` and `checkMoodWrite` keep their signatures and results, so their tests don't change.

**Recent rules:** `kind` from the known list and not `mix` or `history` (§5.4); the recipe's `lang` equals `language`; every recipe value
is a string, number, boolean or null (no nesting); recipe JSON at most 1 KB; label 1–200 characters; colour `#RRGGBB`.

**Play rules.** The envelope is checked first: `language` and a `plays` array of 1 to 40 items. A bad envelope is a
400 for the whole request (only a page bug can send one). **Then each play is checked on its own**, and one bad play
never fails the others:

| Field | Rule | When it fails |
| --- | --- | --- |
| `playId` | A UUID | Rejected |
| `tmdbId`, `songKey`, `videoId` | As for favorites | Rejected |
| `heardS` | A whole number ≥ 1 | Rejected if < 1; **clamped to 3600** if larger (a looping song, §6) |
| `playedAt` | A valid ISO time | Rejected if not a time |
| `playedAt` too old | More than 90 days ago (past retention) | Rejected: it would be trimmed at once anyway |
| `playedAt` in the future | More than 5 minutes ahead (a fast clock) | Clamped to the server's time |

A play between 7 and 90 days old is **stored with its real time**: it came from a device that was offline or unopened.
It never shows on the page (§9.1) but stays in the 90-day log. Clamping it to now would wrongly count it as today's
listening.

**Why the page sends `playedAt`** (unlike favorites, which the server stamps): a play may reach the server late,
from the outbox after a dropped connection or a closed tab. Stamping at arrival would file it under the wrong day.

### 4.4 API

| Request | Body | Result |
| --- | --- | --- |
| `GET /api/data` | | Each language's `user` block gains `recent: [{ recipe, label, color, shuffle, playedAt }]` (newest first) and `plays: [{ playId, tmdbId, songKey, videoId, playedAt, heardS }]` (the last 8 days, newest first; the page cuts to its calendar window, §9.1) |
| `GET/POST/DELETE /api/favorites` | as today | unchanged |
| `POST/DELETE /api/mood` | as today | unchanged |
| `POST /api/recent` | `{ language, recipe, label, color, shuffle }` | Upserts and trims; returns that language's Recent |
| `POST /api/plays` | `{ language, plays: [{ playId, tmdbId, songKey, videoId, playedAt, heardS }] }` | 200 with `{ stored: [{ playId, heardS }], rejected: [{ playId, reason }] }`. `stored` gives the `heardS` the server now holds (the larger one) |

There are no delete endpoints for Recent or plays: neither has a remove control in this build (§10).

**Payload:** 8 days of plays is about 170 rows per language (around 20 KB), small beside the catalog that
`/api/data` already sends.

## 5. Browser: one listener layer

### 5.1 What it is

Favorites already follow a pattern in the page: an in-memory copy (`FAV`), apply the change at once, write, and guard
against a refresh or a later click overwriting it (`FAVP`, `loadGate`). The build turns that pattern into **one listener
layer** that Recent and History use too:

- holds, per language, the **server snapshot** (from the latest `/api/data`) and an **unsaved overlay** (what this
  browser changed and the server has not acknowledged);
- **applies a change at once** to the overlay, so the page redraws without waiting, then writes;
- what the pages show is always **snapshot merged with overlay**, so a refresh replaces the snapshot but never drops an
  unsaved entry;
- tells the pages to redraw (Home's Recent, Favorites, History, the hearts).

| Kind | Overlay holds | Leaves the overlay when | Merge rule |
| --- | --- | --- | --- |
| Favorites | The pending add or remove (today's `FAVP`) | The write succeeds or fails (fails: reverted, toast) | The overlay wins while pending |
| Recent | Start operations not yet acknowledged, each with its own `opId`, in start order (§5.4) | **Its own** POST returns 200 (or 400: dropped), never because the server's list happens to contain the recipe; or the page closes | Unacknowledged starts go **on top**, newest first, and hide the snapshot's entry for the same recipe. No clocks are compared |
| Plays | The outbox (§5.3) | The server stores at least that `heardS`, or rejects it | Union by `playId`, keeping the larger `heardS` |

**An acknowledgment moves the record into the snapshot before it leaves the overlay.** A stored play is written into
the snapshot with the server's `heardS`; a Recent POST's returned list becomes that language's Recent snapshot. So a
saved record never disappears while waiting for the next refresh.

**An older refresh can't undo a newer acknowledgment.** Each acknowledgment increases a counter (`ackSeq`, the same
idea as today's `loadGate` for mood corrections). A `/api/data` request remembers the counter when it starts. If its
response arrives after a later acknowledgment, the records acknowledged since it started are applied on top of it. The
page keeps those records in a short list, cleared once a refresh that started after them has landed.

Favorites move onto the layer **only as a pure refactor**: same behaviour, same toast on failure, with the existing
tests and a browser check as proof.

### 5.2 Per kind

| | On change | On failure | `user.db` unavailable |
| --- | --- | --- | --- |
| Favorites | Heart flips at once | Reverts, toast "Could not add to favorites" (as today) | Hearts off (as today) |
| Recent | Card moves to the top at once | Kept in the overlay for this session, retried on the next refresh, no toast | Works for this session only |
| Plays | Row appears in History at once | Stays in the outbox, retried with backoff | Kept in the outbox and shown, sent when the store returns |

Recent and plays get no toast: they are records the page keeps for you, not something you asked to save, unlike a
heart.

### 5.3 The plays outbox

Plays are the one kind written without your action, often from a locked phone or a tab about to close. So they go
through an **outbox kept in `localStorage`, one per tab** (`mc.outbox.<tabId>`, see "Tabs" below; since Phase 3 the key
is `mc.plays.<person>.<tabId>`, every entry names its person, and a tab reads and adopts only its own person's keys:
`sharing-phase-3-per-person.md` §6).

**An entry** is one play at its latest known size: `{ playId, language, tmdbId, songKey, videoId, playedAt, heardS }`.
The 30-second write and the settling write (§6) **replace** the same entry, so it only ever grows.

**Sending:**

1. At once when an entry is added or grows, and again after every refresh, page load and return to the page.
2. **Batches by size and count:** at most 40 plays and at most **24 KB** of serialized UTF-8 JSON (the route's cap is
   32 KB, so headroom stays). An entry is at most about 700 bytes (a 400-character song key), so a batch always holds
   one or more entries.
3. One batch in flight per tab at a time.

**Acknowledgment clears only what was acknowledged.** The server returns the `heardS` it now holds for each play. An
outbox entry is removed only if its `heardS` is **no larger** than that. Example: the 30-second write is in flight
when the song settles at 180 s, so the entry becomes 180. The acknowledgment says 30, so the entry stays and is sent
again. Rejected plays are removed and logged to the console.

**Failures:**

| Response | Meaning | What the outbox does |
| --- | --- | --- |
| 200 | Per-play result | Clears `stored` (as above) and `rejected` |
| Network error, 5xx, 503 (`user.db` off), 408, 429 | Temporary | Keeps everything; retries on the next refresh, backing off up to 10 min |
| 403 (Origin not allowed) | A configuration mistake: the Tailscale origin missing from the server's settings, or the tailnet name changed | **Keeps everything** and backs off like a temporary failure. Logged on the server (with the refused origin) and in the console, so it is visible; plays send once the setting is fixed |
| 400, 413, 415 | A page bug | Splits the batch and sends each entry alone once; an entry that still fails is dropped and logged. The outbox never resends the same failing batch |

**What can never be accepted is dropped before sending:** entries older than 90 days (past retention). An entry's
`heardS` is capped at 3600 by the page as well as clamped by the server.

**Capacity:** at most **500** entries (about 3 weeks of listening fully offline, around 300 KB). When full, the oldest
entry is dropped and logged. Space is cheap, but `localStorage` is limited, and a device offline for three weeks is
not a case to design for.

**Tabs: one outbox each, so no tab ever overwrites another's.** A shared key needs a lock, and the fallback without
one (read, change, write) loses entries when two tabs write at once. So each tab owns its own key:

- A tab makes a `tabId` (random UUID) when the page loads, and is the **only writer** of `mc.outbox.<tabId>`:
  `{ beat, closed, entries }`. It rewrites the whole key from its in-memory copy on every change and on every
  refresh (`beat` = now).
- **Every tab reads every outbox key** for display, so History shows unsent plays from all tabs.
- **Adopting an orphan:** a key whose tab marked it `closed` on `pagehide`, or whose `beat` is older than 3 minutes,
  is adopted by the next tab that sees it: it copies the entries into its own key, then deletes the orphan. Two tabs
  adopting at once both copy, which only causes a duplicate send (harmless). A frozen tab that wakes after being
  adopted rewrites its key from memory on its next refresh, so nothing is lost; at worst a play is sent twice.
- A tab restored from the back-forward cache (`pageshow` with `persisted`) clears its `closed` mark.

No Web Locks are needed, so there is no fallback path that behaves differently.

**Secure pages only:** `crypto.randomUUID` (play and tab IDs) needs a secure page. Both allowed origins are secure
(`localhost` and the Tailscale HTTPS address), and no other origin can write anyway, so there is no fallback ID
generator.

**Closing the tab:** on `pagehide` the outbox is sent once with `fetch(…, { keepalive: true })`, without waiting for a
reply. If that is lost, the next load sends it. Browsers send `Origin` on every non-GET request, keepalive included,
so the normal write gate applies; the browser check confirms it.

### 5.4 Recent on the page

- Read from `/api/data` in place of `loadRecent()`. On its first load after the build, a browser deletes its old
  `mc.recent` without sending it. `LS.recent`, `loadRecent()` and `RECENT_RENAME` are removed.
- **Identity changes from the label to the recipe.** Two different lists that share a label stay separate; Shuffle and
  plain stay one entry, and the latest start wins.
- **Each start is an operation** with its own `opId`, held in a per-tab queue and **sent in start order, one at a
  time**. A temporary failure (network, 5xx, 403) keeps the head of the queue and retries on the next refresh with
  backoff, so a later start never reaches the server before an earlier one and the server's order matches yours. A
  400 drops that start (logged). Starting yesterday's list again creates a new operation, even though the server
  already has the recipe: it is acknowledged only by its own POST. Unsent starts last for the session only (Recent is a
  convenience; plays are what the outbox protects).
- **Cards are keyed by `recipe_key`**, not position (`data-recent="<key>"`). Otherwise a refresh that brings in a list
  from another device shifts the cards, and the remote's focus jumps.
- Never the Daily Mix, and never a History queue: both are already one press away.
- **History has a recipe kind**, `{ kind: 'history', lang, day, mood, fav, repeats }` (`day` null for all 7 days), so
  Go to list and the saved playing queue can return to it. `fromRecipe` rebuilds it from the current plays. `remember`
  skips it as it skips `mix`, and the server's Recent check refuses both kinds.

## 6. The play counter

A small, pure piece of page logic, kept between `listen-core` markers in `dashboard.html` so tests can run it on its
own (as `mood-core` is tested today). It takes events with their times and returns what to write; the page wires it to
the player.

**Measuring:** heard time is the sum of the spans the player spent playing, taken from timestamps (`Date.now()`)
when it enters and leaves the playing state. Seeking adds nothing, and pausing stops the count.

**Detecting 30 seconds:** nothing in the player fires at 30 s, so the counter is also **checked**, not only told:

- on every player state change and every index change;
- on the page's existing 500 ms `tick`, which computes "heard so far" as the closed spans plus the open one (now − the
  start of the current playing span);
- when the page becomes visible again.

On a laptop the tick catches the threshold within half a second. In a background tab the tick slows down, but the
measurement is from timestamps, so the next check (slowed tick, state change or index change) still records the right
number.

**A play's life:**

1. **Starts** when a song starts: `playAt`, or `syncIndex` noticing that the phone playlist has moved to a new index.
   It gets a new `playId`, `playedAt` = now and heard = 0. A looping one-song queue counts as a new start each time
   the song restarts from the beginning (ended, then playing at position near 0).
2. **Counts** when heard reaches 30 s, or half the song if the player reports a duration under a minute. The play goes
   into the outbox with the seconds heard so far, so the row exists even if the tab dies a moment later.
3. **Settles** when the song is left: end, skip, a new queue, the page closing, **or the playlist index changing**
   (on phones the player moves to the next song on its own and may send no paused or ended event for the old one).
   The open span is closed at that moment. A counted play goes into the outbox again with the final seconds,
   capped at 3600.
4. A song that never reached 30 s leaves nothing.

**Every play counts wherever it starts**, the History page and the Daily Mix included.

**Only listening the page can prove is credited.** An index change the page did not ask for has several possible
causes: a song ending, YouTube skipping a blocked video (`onPlayError` already handles this), or Next on the lock
screen. So no song is ever credited as "played to the end" because the playlist moved on. Instead, when the page sees
the player at index *n* with position *p* at time *T*:

- **The player's clock says when the current song started:** `T − p`. That is defensible even when events arrive late.
- **A jump of exactly one** (old song → next song): the old song's open span closes at `min(T − p, span start +
  (its duration − its position when the span started))`. That is no later than the new song started, and never longer
  than the old song had left. A lock-screen Next at 1:00 credits 1:00; seeking near the end and letting it finish
  credits only the seconds actually played, because a seek closes the span and starts a new one at the new position.
- **A jump of more than one** (3 → 6, or wrapping round a looping queue): the songs in between (4 and 5) **are not
  credited**. They may have played, or been blocked or skipped from the lock screen, and nothing proves which. The old
  song's span closes at the **last moment the page was seen running** (its last tick or event). The page logs how many
  songs it skipped over, so the spike can measure the loss.
- **The current song** starts its play at `playedAt = T − p`, with `p` seconds already heard.

**Locked phones: measured by the phase 3 spike (2026-12-07), no songs lost.** About 90 minutes locked on each phone
(an iPhone home-screen app on iOS 18, and Firefox on Android): 22 and 24 songs ended on their own, and every move was a
jump of exactly one, seen by the page within about a second. The iPhone page kept running the whole time. Android
throttled the page once, during a 2-minute buffering stall, which counts nothing because buffering is not playing. A
lock-screen Next (Android) was one jump and credited the time heard. On both phones the lock-screen buttons go to
YouTube's player, not to the page's Media Session handlers, which never ran; the counter follows the player, so this
does not matter for counting. The iPhone lock screen shows ±10 seconds rather than Next and Previous (a separate
follow-up, not part of this plan). The estimate question was not needed. Not exercised on a phone: a seek near the end
before locking and a blocked video; both are covered by the unit tests.

**If the spike shows iOS losing songs,** that is recorded as a known limit (§11), and a separate question goes to the
owner: whether to accept an **estimate** for the songs in between (for example, credit each at the threshold when the
time between the last seen moment and `T − p` could hold them all). It would be labelled an estimate in the code and
never be the default.

## 7. Failure and recovery

| Failure | What happens |
| --- | --- |
| `user.db` will not open | The page loads. Favorites are off (as today); Recent works for the session; plays wait in the outbox |
| A migration fails | The pre-migration copy exists (`user-v2-<time>.db`); the server starts with listener data off, as today |
| The network drops (phone over Tailscale) | Plays wait in the outbox and are sent on the next refresh; Recent stays in memory |
| Tab closes mid-song | A song past 30 s is already in the outbox; one under 30 s was never a play |
| A device offline for over a week | Its plays arrive with their real times; those older than 7 days stay in the log but not on the page |
| A play the server refuses | Removed from the outbox and logged; the others are stored |
| Two tabs | Each tab writes only its own outbox key; an orphaned key is adopted by another tab. At worst a play is sent twice, which is harmless |
| The Tailscale origin missing from settings (403) | Plays stay in the outbox and the refusal is logged with the origin; they send once the setting is fixed |
| Two devices at once | Each write is one transaction. The later Recent start is on top; plays from both are kept |
| Phone clock fast | `playedAt` more than 5 min ahead is clamped to the server's time |
| Phone clock slow | Not detectable; plays land a little early. Accepted |

**Backups:** unchanged. Daily copies (14 kept) and the copy before each migration now include Recent and plays.

## 8. Security and privacy

- **The same write gate for every kind:** JSON only, `Origin` on the allowlist (local address plus the configured
  Tailscale origin), so another web page open in the same browser cannot write. The server listens on 127.0.0.1 only.
- **The server never takes a time it can't check:** `played_at` for Recent is the server's; `playedAt` for plays is
  checked (no more than 90 days old, never in the future).
- **Shared history is accepted:** anyone using any device sees what was played on the others, as with Favorites.
  Personal setup only.
- **Where history lives:** `data/prod/user.db` (git-ignored) and its backups, so deleted data can linger in backups for up to
  14 days.

## 9. The History page (option A)

**Design:** canvas "Music · History page", https://claude.ai/artifact/SJyGNcsj99L6LmkmbNwgVV. The page is built to
these artboards:

| Artboard | Build from it |
| --- | --- |
| [A · By day (desktop)](https://claude.ai/artifact/SJyGNcsj99L6LmkmbNwgVV#artboard-Main) | Laptop and monitor layout: menu, title row, week strip, list box, rows |
| [A on phone](https://claude.ai/artifact/SJyGNcsj99L6LmkmbNwgVV#artboard-Phone) | Phone layout at 390 px |
| [B · By what you played](https://claude.ai/artifact/SJyGNcsj99L6LmkmbNwgVV#artboard-Sessions) | **Not built** (option B, not chosen) |

The canvas uses sample songs, made-up numbers and colour blocks for thumbnails. The build uses live data, real
thumbnails and the dashboard's own components (menu, list box, chips, row menu, heart). Where the canvas and this
section differ, this section wins.

**As built (2026-12-07), where it differs from the canvas on purpose:** the chips, Play and Shuffle are the shared ones
("Any mood"; the ♥ chip shows its count and appears once the chosen days hold a favorite; on phones Play N with an icon
Shuffle, as on every list, not two full-width buttons); the language switch is the shared one in the top bar; the phone
tabs are the real ones (Home, Mixer, Albums, Years, More since 2026-12-07). Chip counts are plays, and the box meta gives plays and
songs. Repeats (×N, Played 2+ times) count within the chosen day, or the whole week.

**Layout taken from the canvas:**

- **Desktop week strip:** inside the list box under its title since 2026-12-08 (`dashboard-list-box.md` §5.4; bars up
  to 88 px), 8 equal columns. Was: one panel above the box. "All 7 days" first, with the total (Space Grotesk, 24 px) and
  "N plays" under it. Then 7 day columns: time listened on top, a bar up to 120 px tall stacked party / romantic /
  soulful from the bottom, day name, and date ("4 Dec"). The selected column gets the accent outline.
- **Desktop rows:** time · thumbnail (96 × 54) · song over "film · year" · singers · music · mood dot and name · ×N ·
  heart · ⋯. Day headers: day name, then "N plays · time listened" in the dim colour.
- **List box head:** title and meta on one line; ♥ chip, a divider, mood chips with counts, a divider, Played 2+ times;
  Play (accent) and Shuffle below. The head is tinted like the other list boxes.
- **Phone:** a "‹ Home" back link (to the tab page last shown, since 2026-12-07; it was to More; no "History" title since the same day) and the week's total on the right. The strip has 7 columns with
  one-letter days and "Today", and bars up to 56 px. Below it come the list box head (chips scrolling sideways, Play and
  Shuffle at full width), then rows: thumbnail (88 × 50), song over "time · film", and the heart (read-only when
  a favourite) or ⋯. The bottom tabs show More as active.

**Behaviour:**

- **Place:** "History" in the web menu directly below Years (clock-with-arrow icon); on phones in More, below Years.
  The bottom tabs do not change. Place key `history`.
- **Title row:** "History" (the week's total on phones). **Languages (ADR-026, built 2026-12-07):** the page spans
  every language. Under the title, language chips with each language's plays in the window (All · हिंदी · తెలుగు; a
  language with none is dimmed) narrow everything: strip, totals, list box, chips and Play. Every visit opens on All;
  the global switch is hidden here and never changed by a chip. The list box title adds the language ("Last 7 days ·
  Telugu"). The `history` recipe's `lang` is `all` or the chip's language.
- **Week strip:** "All 7 days" (time listened and plays), then one column per day, oldest left, **Today** right. Column
  height = time listened, stacked by mood colour. A day with nothing is dimmed. Pressing a day narrows the list;
  pressing it again (or All 7 days) widens back. Days are the browser's local days (§9.1).
- **List box** (the shared one, `dashboard-list-box.md`): title "Last 7 days" or the day ("Sat 5 Dec"), meta
  "142 plays · 96 songs"; chips ♥, moods with counts, **Played 2+ times**; Play and Shuffle.
- **Rows**, newest first, under day headers ("Today · 16 plays · 1 h 18 m"): time, thumbnail, song and film · year,
  singers · music, mood, ×N on a repeated song's newest row, heart, ⋯ (the usual row menu).
- **Play and Shuffle** play each song once, newest play first.
- **Remote:** language chips → week strip → chips → Play and Shuffle → rows; Left and Right move along the days.
- **Phones:** one-letter days and "Today"; rows show thumbnail, song, "time · film" and the heart or ⋯, as on other
  lists.
- **Go to list** in the player opens History when the queue came from it.
- **No explainer text:** an empty week shows empty columns and "0 plays", no sentence.

### 9.1 What "last 7 days" means

**Today plus the six local calendar days before it:** from local midnight six days ago until now, in the browser's
time zone. The same cutoff applies to everything on the page: the strip, "All 7 days" totals, the box meta, chip
counts, Played 2+ times, the rows, and what Play and Shuffle queue.

The server sends **8 days** (`PLAYS_SENT_DAYS`), not 7. Local midnight six days ago is normally less than 168 hours
back, but across a daylight-saving change, or with the server and browser in different time zones, it can be up to
about 170 hours back. 8 days always covers it. The page does the cutting; do not "fix" this by sending 7 days.

## 10. Not in this build

Removing a play, clearing history, removing a Recent card, more than 7 days on the page, "On repeat" tiles (option B),
showing which queue a play came from, a personalized Daily Mix from plays. Each can follow; the 90-day log makes the
last two possible with no data change.

## 11. Known limits

- ⚠ **Only the dashboard's player is recorded.** Songs played in SmartTube on the TV (ADR-018) never appear in History
  or Recent. If most listening happens there, History will look thin.
- Two tabs playing at once record both.
- **A page frozen while songs pass** (not seen on either phone in the spike, §6): the songs in between, other than the
  last one, are not recorded.
- A play lost before reaching the outbox (the browser killed within a second of crossing 30 s) is a missed row,
  nothing more.

## 12. Build order

Each phase ends with its tests passing and a short browser check.

1. **Server foundation:** migration v3 (both tables); store methods and trims; `checkWriteRequest` split from the
   favorite rules; recent and plays checks; `POST /api/recent`, `POST /api/plays`; `recent` and `plays` in
   `userData`; trim on start.
2. **Listener layer and Recent:** the shared in-memory layer; Recent read from the server, keyed by recipe, written on
   start; old `mc.recent` deleted; Favorites moved onto the layer as a pure refactor. Recent is the smaller feature,
   so it proves the layer first.
3. **Play counter and outbox.** **Starts with a spike on the real phone(s)**, logging player events, `T`, index and
   position while locked through: four natural ends, one lock-screen Next, a blocked video in the queue, and a seek
   near the end before locking. It shows whether events arrive on time and whether jumps are one at a time. The
   result is reported to the owner (with the estimate question if iOS loses songs). Then: `listen-core` block; outbox
   per tab with versions and size batching; keepalive send on `pagehide`; the index-change settle; the `history`
   recipe kind.
4. **History page, built to the canvas artboards (§9):** menu and More place; week strip; list box with day groups
   and chips; Play and Shuffle; remote order; phone layout. Ends with a side-by-side check of the built page against
   the A artboards at 1440 px and 390 px.
5. **Docs:** `dashboard-home.md` §6.3–6.4 (tables, endpoints, layer); `dashboard-remote.md` and `dashboard-mobile.md`
   (place lists); the resolved entry in `docs/07-decisions.md`.

## 13. Tests and acceptance checks

**Unit (`engine/test`):**

- Migration v2 → v3 keeps favorites, mood corrections and mixes, makes the pre-migration copy, and creates both
  tables.
- Recent: an upsert moves an existing list to the top and updates label, colour and shuffle; a 13th list drops the
  oldest; two recipes with the same label stay two entries; languages don't affect each other.
- Plays: the same `playId` twice stores one row and keeps the larger `heard_s`; plays older than 90 days are trimmed on
  write and on start; `/api/data` returns the last 8 days, newest first.
- Write gate: wrong Origin 403; not JSON 415; unknown language 400; Recent `mix` 400, `lang` ≠ `language` 400, nested
  value 400, oversize recipe 400, bad colour 400, `history` 400; plays: 41 plays 400 (envelope); a 30 KB batch accepted,
  a 40 KB body 413.
- Per-play results: a batch with one bad `playId` stores the others and lists the bad one in `rejected`; `heardS` 0
  rejected, 4000 stored as 3600; `playedAt` 8 days ago stored with its real time; 91 days ago rejected; an hour ahead
  clamped to now.
- Favorite and mood write tests unchanged and passing.
- Play counter (`listen-core`): 29 s then skip does not count; 30 s of uninterrupted playing with **no state change**
  counts at the first check after 30 s; seeking to the end adds nothing; pause and resume add up; a 50-second song
  counts at 25 s; an index change with no ended event settles the old play and starts a new one; a one-song loop counts
  each pass; `heardS` never exceeds 3600.
- Index jumps (`listen-core`): a jump of one closes the old span at `T − p`; a lock-screen Next at 1:00 credits 1:00;
  a seek to 3:50 of a 4:00 song credits only the seconds played; a jump past a blocked video credits nothing for it;
  **3 → 6 with no events in between** settles 3 at the last seen moment, records nothing for 4 and 5, logs 2 skipped,
  and starts 6 at `T − p`; a wrap round a looping queue counts as a jump of more than one.
- Outbox: entries survive a reload; an acknowledgment of 30 does not clear an entry that has grown to 180 (the race);
  `rejected` clears entries; one bad entry does not block the others; a 413 or 400 batch is split and the bad entry
  dropped; 40 entries with 400-character song keys are split into batches under 24 KB; a full outbox drops the oldest;
  entries older than 90 days are dropped before sending; a 403 keeps every entry and backs off.
- Tabs (no Web Locks involved): two tabs adding plays at the same moment lose nothing; a `closed` key is adopted at
  once and a stale one after 3 minutes; two tabs adopting the same orphan send a play twice and store it once; a
  frozen tab that wakes after adoption loses nothing.
- Overlay: a failed Recent write survives a refresh; an unacknowledged play stays in History across a refresh; **a play
  acknowledged before the next poll stays visible**; **a poll that started before an acknowledgment and lands after it
  does not hide the play or undo the Recent order**; once a newer poll lands, no duplicate row.
- Recent operations: start A then B with A's POST failing: locally B shows above A, A is retried first and B waits
  behind it, and the server ends with B above A; starting yesterday's list again while offline keeps it on top across refreshes although
  the server's list contains that recipe.
- Calendar window: at 23:59 local on the day after a daylight-saving change, the oldest day is complete; a play at
  23:59 seven days ago is outside every count.

**In the browser (Hindi and Telugu, 1440 px and 390 px):**

- Start a list on one browser; within a minute it heads Recent on a second browser. An old `mc.recent` is deleted on
  first load.
- With the remote, focus stays on the same Recent card while a refresh brings in a list from another device.
- Play a song for 40 s and skip: it heads History under Today at once; a 10-second skip leaves nothing.
- A song heard on the phone appears on the laptop within a minute.
- Android phone locked through three songs: all three appear after unlocking. iPhone: the result matches what the
  phase 3 spike found (all three, or the last one plus the logged skip count).
- Two tabs open, a song played in each: both plays arrive once.
- Phone offline (Tailscale off) for two songs, then back: both arrive with their real times.
- Pressing a day narrows the list and title; Played 2+ times and ♥ narrow; Play queues each song once.
- Hearts behave exactly as before.
- With `user.db` unavailable, the page loads; Recent and History work for the session.
