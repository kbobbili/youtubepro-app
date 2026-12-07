# Music dashboard: Recent on the server

Status: **proposal, 2026-12-07** (asked for by the user). Decided (user, 2026-12-07): one Recent **shared by every
device**; **no import** of the lists browsers hold today. Not yet approved for build. Dashboard only: no engine
database, catalog, playlist, weekly-run or YouTube quota change. Extends `dashboard-home.md` §6.3 (the dashboard's own
store, `data/user.db`) with one table.

## 1. Goal

Home's Recent (the last 12 queues you started, per language; `dashboard-home.md` §2) lives in each browser's
`localStorage` today. So each device has its own Recent: a list started on the phone never shows on the laptop or the
TV, and clearing browser data loses it. Moving it to the dashboard server gives **one Recent shared by every device**,
the same way Favorites already work.

## 2. Today

- **Stored:** `localStorage["mc.recent"]`, one array for all languages, newest first, at most 12 per language.
- **An entry is a recipe, not songs:** `{ kind, lang, …kind's settings, label, color, shuffle }`. Kinds: `listen`,
  `year`, `artist`, `album`, `search`, `chart`, `home`, `fav`, `era`. The Daily Mix (`mix`) is never kept.
- **Replay rebuilds the songs** from today's catalog (`fromRecipe`), so a tile always plays the list as it is now.
- **Identity is the label:** starting a list whose label is already in Recent moves it to the top. Two different lists
  with the same label (for example Home's "New hits · Party" tile and the Charts New hits on Party) replace each other.
- **Cards are found by position** (`data-recent="<index>"`).

## 3. Proposal

### 3.1 Storage: a `recent_queues` table in `data/user.db` (user schema v3)

| Column | Meaning |
| --- | --- |
| `language` | `hindi` / `telugu` |
| `recipe_key` | The list's identity: the recipe without `label`, `color` and `shuffle`, as JSON with sorted keys |
| `recipe` | The recipe as the page sends it (JSON text, at most 1 KB) |
| `label`, `color` | What the card shows; the label as it was when played |
| `shuffle` | 0 / 1: how it was last started |
| `played_at` | Server time (ISO) of the last start |

Primary key (`language`, `recipe_key`). Index on (`language`, `played_at`).

**Why `user.db`:** it is already the dashboard's store for data that can't be rebuilt (favorites, mood corrections),
it is backed up daily (14 kept) and copied before every migration, and the engine database stays read-only to the
dashboard (`dashboard-home.md` §6.3, option B). Recent is listening history kept by the dashboard, like Favorites;
it does not move queue generation or watch state into the client (ADR-007).

**Identity changes from the label to the recipe.** Two different lists that share a label stay separate; the same
list started again moves to the top, whatever its label says today. Starting a list plain or with Shuffle stays one
entry: the latest start's `shuffle` wins, as now.

### 3.2 Rules

- **12 per language.** Every write upserts the entry (new `played_at`, label, colour, shuffle) and deletes anything
  past the newest 12 for that language, in one transaction.
- **Newest first** by `played_at`, ties by insertion order.
- **Never the Daily Mix**: the server refuses `kind: "mix"`.
- **The server stores, the page interprets.** The server checks the shape of a recipe but never resolves it to songs.
  The page keeps rebuilding songs from today's catalog. A recipe that no longer resolves (an artist gone, an album
  renamed) stays stored and its card is hidden, as now.
- **Shared by every device** (decided, user 2026-12-07). One Recent for the laptop, the phone and the TV, like
  Favorites; no device identity is stored.

### 3.3 API

| Request | Body | Result |
| --- | --- | --- |
| `GET /api/data` | | Each language's `user` block gains `recent: [{ recipe, label, color, shuffle, playedAt }]`, newest first |
| `POST /api/recent` | `{ language, recipe, label, color, shuffle }` | Upserts and trims; returns that language's list |

There is no delete endpoint: Recent has no remove control today.

**Write checks**, the same as Favorites and mood corrections (`checkFavoriteWrite`): POST only, JSON content type, an
`Origin` on the allowlist (local address plus the configured Tailscale origin), a configured language, and the
existing 8 KB body cap. Then: `kind` in the list in §2 and not `mix`; the recipe's `lang` equals `language`; every
recipe value a string, a number, a boolean or null (no nesting); recipe JSON at most 1 KB; label 1–200 characters;
colour `#RRGGBB`.

### 3.4 The page

- **Reads** Recent from `/api/data` into memory, per language, in place of `loadRecent()`.
- **Starting a queue** (`remember`) updates memory at once, so Home is right without waiting, then POSTs. The response
  replaces that language's list.
- **The 60-second refresh** replaces the in-memory list, unless a Recent write is still in flight, so a list started on
  the phone shows on the laptop within a minute. Home's redraw keeps each row's scroll position (already the case).
- **Cards are keyed by `recipe_key`**, not position: `data-recent="<key>"`. Otherwise a refresh that brings in a list
  from another device shifts every card, and the remote's focus jumps to a different list.
- **Failure:** a failed write keeps the entry in memory for this session and logs on the server; no toast. Recent is a
  convenience, unlike a heart the listener asked for. With `user.db` unavailable, Recent works for the session only.

### 3.5 The lists browsers hold today: not imported

**Decided (user, 2026-12-07): no import.** Recent on the server starts empty and fills as lists are started. On its
first load after the build, a browser deletes its old `mc.recent` without sending it. So `RECENT_RENAME` (old chart
names in stored entries) and `loadRecent()` go in the same build, and there is no import endpoint.

## 4. What does not change

- What Recent shows and how it looks: three 2 × 2 pages, the card picture, label and source.
- What a tile plays: songs rebuilt from today's catalog.
- The engine database, the weekly run, YouTube quota, published playlists.
- Other `localStorage` keys (language, last place, the playing queue, filters, volume, pin): they stay per device.

## 5. Risks and limits

- **Shared history:** anyone using any device sees what was played on the others. Accepted for a personal setup; the
  same is true of Favorites.
- **Two devices at once:** each write is one transaction, so the list stays consistent; the later start is on top.
- **A recipe the page no longer understands** (a kind renamed in a future build) is stored but hidden. A later build can
  convert old recipes when the page loads, as `RECENT_RENAME` does today.
- **Privacy:** listening history now sits in `data/user.db` (git-ignored, reached only on 127.0.0.1 or through
  Tailscale) and in its backups.

## 6. Build outline (once approved)

1. `user-store.ts`: migration v3 (`recent_queues`); `recent(language)`, `rememberRecent(entry, now)` (upsert + trim in
   one transaction).
2. `dashboard.ts`: `checkRecentWrite`; the two POST routes; `recent` in `userData`.
3. `dashboard.html`: in-memory Recent from `/api/data`; `remember` POSTs; cards keyed by `recipe_key`; delete the old
   `mc.recent` on load; remove `LS.recent`, `loadRecent()` and `RECENT_RENAME`.
4. Docs: `dashboard-home.md` §6.3 (table and endpoints) and §6.4; the resolved entry in `docs/07-decisions.md`.

## 7. Tests and acceptance checks

**Unit (`engine/test`):**
- Migration v2 → v3 keeps favorites, mood corrections and mixes, and makes the pre-migration copy.
- Upsert moves an existing list to the top and updates label, colour and shuffle; a 13th list drops the oldest; the
  languages don't affect each other.
- Two recipes with the same label and different settings stay two entries.
- Write checks: wrong Origin 403, not JSON 415, `mix` 400, `lang` ≠ `language` 400, nested value 400, oversize recipe
  400, bad colour 400.

**In the browser (Hindi and Telugu, 1440 px and 390 px):**
- Start a list on one browser; within a minute it heads Recent on a second browser.
- A browser with an old `mc.recent` deletes it on first load; Recent starts empty and fills as lists are started.
- With the remote, focus stays on the same card while a refresh brings in a list from another device.
- With `user.db` unavailable, Recent still works for the session and the page loads.

## 8. Decisions (user, 2026-12-07)

- **Shared across devices:** one Recent for every device; no per-device lists.
- **No import:** the lists browsers hold today are dropped; Recent starts empty on the server.
