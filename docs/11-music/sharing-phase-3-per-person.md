# Muzic Phase 3: per-person data

Build plan, 2026-12-09; revised the same day after three review rounds (§15). Status: **slices 1–4 built 2026-12-09
(approved by the owner asking for it to be built); live in production with the restarts that followed (checked
2026-12-12: plays are kept per person, a listener is signed in).** Build notes: §16. Parent plan: `sharing-and-profiles.md`
(§7 is this phase). Previous phase: `sharing-phase-2-login.md`. Decision: ADR-032 in `docs/07-decisions.md`.
Listener data as it stands today: `listener-data.md`.

## 1. Outcome

After this phase, **every signed-in person has their own favorites, Recent, History and Daily Mix.** Hearting a song
on Amma's phone never shows on Ravi's; Ravi's History is only what Ravi heard. Today's data (the owner's listening so
far) stays the owner's.

**In scope**

- `user.db` migration **v5**: `person_id` on favorites, Recent, plays and Daily Mix; `device_id` on plays.
- A store API that cannot read or write without naming a person (§4).
- Every listener route takes the person from the session (§5).
- The page handles a browser changing person, so unsent plays and the saved queue never cross people (§6).
- Backup, restore and rollback checked against v5 (§8, §10).

**Out of scope**

| Later | Phase |
| ----- | ----- |
| Turning on Funnel; inviting family | 4 |
| TV pairing codes | 5 |
| Seeing each person's usage, History and favorites in People | 6 (the data it needs starts being collected here) |
| Deleting a removed person's data | 6 |

**Unchanged on purpose**

- **Mood corrections** stay one set for everyone, written by the owner only (Phase 2 §6).
- **Plays kept 90 days**, 8 days sent to the page (`listener-data.md`).
- **Per-device state stays per device** in `localStorage`: language, volume, chips, picture-in-picture.
- No new UI. Pages look the same; they just show the signed-in person's data.

⚠ **Phase 3 live does not mean family can use Muzic yet.** Family are not on the tailnet, so they can reach it only
after Phase 4 turns on Funnel. Phase 3 makes inviting them safe; Phase 4 makes it possible.

## 2. How it works

### 2.1 Who owns a row

```text
person ──< favorites        (their hearts)
   │  ──< recent_queues     (their Recent, 12 per language)
   │  ──< daily_mixes       (their mix, one per language per day)
   │  ──< plays ──> device  (their History; which device played it, for Phase 6)
   │
mood_corrections            (no person: one set, owner-written)
```

### 2.2 Every request

```text
request with mz_session
   │  Phase 2: cookie → device → person (Session)
   ▼
handler gets  me.person.id
   │  user.of(me.person.id)  → a store view scoped to that person (§4)
   ▼
reads and writes touch only that person's rows
```

**The rule: the server decides whose data it is, from the session, every time.** The page never chooses a person.
Every listener write must also name the person the page *believes* it is (§5.1); the server only compares it. A
missing or different person is refused, never obeyed.

## 3. Data model (`user.db` migration v5)

`sharing-and-profiles.md` §7 calls this "v4"; Phase 2 used v4, so this is **v5**. Appended to `USER_MIGRATIONS`
(append only; never edit a shipped entry).

### 3.1 Why the tables are rebuilt

SQLite cannot change a table's primary key in place, and `person_id` has to join three primary keys. So each of
`favorites`, `recent_queues` and `daily_mixes` is rebuilt: create `<table>_v5`, copy the rows with the owner's
`person_id`, drop the old table, rename the new one, recreate its indexes. `plays` keeps its primary key
(`play_id`) but gets two columns; it is rebuilt the same way so `person_id` can be `NOT NULL`.

### 3.2 The new tables

```sql
-- The owner today: every existing row becomes theirs.
-- (SELECT person_id FROM people WHERE role = 'owner' AND removed_at IS NULL)  -- written below as <owner>

CREATE TABLE favorites_v5 (
  person_id TEXT NOT NULL REFERENCES people (person_id),
  language  TEXT NOT NULL,
  tmdb_id   INTEGER NOT NULL,
  song_key  TEXT NOT NULL,
  video_id  TEXT NOT NULL,
  added_at  TEXT NOT NULL,
  PRIMARY KEY (person_id, language, tmdb_id, song_key)
);
INSERT INTO favorites_v5 SELECT <owner>, language, tmdb_id, song_key, video_id, added_at FROM favorites;
DROP TABLE favorites;
ALTER TABLE favorites_v5 RENAME TO favorites;
CREATE INDEX favorites_video ON favorites (person_id, language, video_id);

CREATE TABLE recent_queues_v5 (
  person_id  TEXT NOT NULL REFERENCES people (person_id),
  language   TEXT NOT NULL,
  recipe_key TEXT NOT NULL,
  recipe     TEXT NOT NULL,
  label      TEXT NOT NULL,
  color      TEXT NOT NULL,
  shuffle    INTEGER NOT NULL CHECK (shuffle IN (0, 1)),
  played_at  TEXT NOT NULL,
  PRIMARY KEY (person_id, language, recipe_key)
);
-- copy, drop, rename as above
CREATE INDEX recent_queues_played ON recent_queues (person_id, language, played_at);

CREATE TABLE plays_v5 (
  play_id   TEXT PRIMARY KEY,                 -- made by the page (unchanged)
  person_id TEXT NOT NULL REFERENCES people (person_id),
  device_id TEXT REFERENCES devices (device_id),  -- NULL for plays from before v5
  language  TEXT NOT NULL,
  tmdb_id   INTEGER NOT NULL,
  song_key  TEXT NOT NULL,
  video_id  TEXT NOT NULL,
  played_at TEXT NOT NULL,
  heard_s   INTEGER NOT NULL
);
-- copy (device_id NULL), drop, rename
CREATE INDEX plays_played ON plays (person_id, language, played_at);
CREATE INDEX plays_trim ON plays (played_at);    -- the 90-day trim runs across everyone

CREATE TABLE daily_mixes_v5 (
  person_id TEXT NOT NULL REFERENCES people (person_id),
  language  TEXT NOT NULL,
  date      TEXT NOT NULL,
  position  INTEGER NOT NULL,
  tmdb_id   INTEGER NOT NULL,
  song_key  TEXT NOT NULL,
  video_id  TEXT NOT NULL,
  source    TEXT NOT NULL CHECK (source IN ('new', 'favorite', 'all_time')),
  PRIMARY KEY (person_id, language, date, position)
);
-- copy, drop, rename
```

`mood_corrections`, `people`, `devices`, `invites` and `pair_codes` do not change. Foreign keys are declared, and
**enforced**: `node:sqlite` turns `foreign_keys` on by default (found while building; the first draft said they were
off). That is harmless here: every person-owned row names a person who exists, a play's `device_id` is the session's
device or null, and no row is ever deleted from `people` or `devices` in this phase.

### 3.3 The migration's safety rules

- **v5 is a TypeScript step, not only SQL.** Every migration today is one SQL string, but v5's owner step and its
  row-count check need logic that SQL expresses badly. `USER_MIGRATIONS` entries become `string | ((db) => void)`;
  `migrate()` runs a string with `exec` and calls a function, inside the same transaction either way. v1–v4 stay
  strings, untouched, so the rollback test (which runs the first four) is unaffected. v5 runs: the owner step, the
  table rebuilds (SQL), the count check.
- **One transaction** (as every migration already runs), after the copy `backupBeforeMigration` makes
  (`data/prod/backups/user-v4-<time>.db`). Any failure leaves the file at v4, untouched.
- **Rows but no owner → the migration creates the owner.** Before Phase 2 Muzic had one user, the owner, so listener
  data with no owner can only be theirs. When no live owner exists **and** any of the four tables has rows, v5 first
  inserts an owner named `Owner` (`crypto.randomUUID()`, `created_at` = now) and gives the rows to them. Then `pnpm music invite --owner "<name>"` works as it does today: an owner exists, so it prints a new
  link for them, and the owner renames themselves in People. An empty database (a fresh install, tests) creates no
  owner. The live file already has an owner, so this matters only for restoring an old (v3) backup (§8).
  - *Why not refuse instead* (Codex review §15.3): `invite --owner` opens the store, and opening the store runs the
    migration first, so a refusal would block the very command meant to fix it.
- **Row counts are checked** inside the transaction: each rebuilt table has as many rows after as before, or the
  migration throws. It mostly duplicates the `NOT NULL` on `person_id`, but it is cheap and catches a copy that
  silently skips rows.
- **Required test:** a copy of the real `user.db` (today: 1 owner, 41 favorites, 24 Recent, 276 plays, 400 Daily Mix
  rows, 1 correction) → v5 → same counts, every row the owner's, the v4 copy present, the page's data for the owner
  identical to before (favorites, Recent, plays and today's mix).

## 4. The store: isolation by construction

Today every `UserStore` method reads the whole table (`favorites(language)`, `plays(language, since)`, …). Adding a
`personId` argument to each would work, but one missed `WHERE person_id = ?` would leak one person's data to another,
and nothing would notice.

**Decision:** listener data is reached only through a **person view**:

```ts
const mine = user.of(personId);   // throws for an unknown or removed person
mine.favorites(language);  mine.addFavorite(...);  mine.removeFavorite(...);
mine.recent(language);     mine.rememberRecent(...);
mine.plays(language, since);  mine.recordPlays(plays, deviceId, now);
mine.dailyMix(language, date);  mine.saveDailyMix(...);
```

- The SQL lives in the view, and every statement in it binds `person_id`. The person-free methods leave `UserStore`
  (they are only called by `dashboard.ts`, so the change is contained).
- What stays on `UserStore` is what is genuinely shared or cross-person: mood corrections, `trimPlays` (90 days, for
  everyone), backups, `people`, and `reconcileAll` (§4.2).
- **A test walks every method of the view** with two people and asserts each read returns only its own rows and each
  write changes only its own rows. Adding a method without a case fails a "every method covered" check in that test.

### 4.1 Per-method rules

| Data | Rule per person |
| ---- | --------------- |
| Favorites | Same as today, keyed by person; hearting the same song as someone else is two rows |
| Recent | The 12-per-language cap and the "same millisecond lands on top" rule are per person |
| Daily Mix | Made the first time **that person** asks on a day, from **their** favorites (the 30% share) and yesterday's **their** mix; every device of that person gets the same stored mix. Two people get different mixes. The 7-day trim stays global (by date) |
| Plays | Each play stores `person_id` and the `device_id` it came from (§4.3). The 90-day trim stays global |

A new person has no favorites: the mix code already gives the favorites share to New hits when the pool is short
(`daily-mix.ts` rule 2), so their first mix is 40%+30% New hits and 30% All-time. No special case.

### 4.2 Keeping favorites matched to the catalog

Today `userData` calls `reconcile(language, playable)` on every `/api/data`, matching favorites to the songs the
dashboard plays now (a re-upload or a merge changes a song's key or video). Per person:

- The merge rule ("two favorites that become the same song keep the earlier `added_at`") must merge **within one
  person** only, never across people. The reconcile query groups by person.
- **Decision:** reconcile **everyone's** favorites in one pass (`reconcileAll`), not only the requester's. It is a few
  hundred rows; Phase 6 will show any person's favorites, so they must stay matched even for someone who has not
  opened Muzic in a month. It writes only when something changed, as today.

### 4.3 Plays: one person cannot change another's counts

**Gap found:** `play_id` is made by the page and is the table's primary key across everyone. Today a known `play_id`
raises `heard_s` (the page sends a play again, larger, as it settles). With people, person B sending a `play_id` that
belongs to person A would raise A's listening time.

**Fix:**

```sql
INSERT INTO plays (...) VALUES (...)
ON CONFLICT (play_id) DO UPDATE SET heard_s = MAX(heard_s, excluded.heard_s)
  WHERE plays.person_id = excluded.person_id
```

- A conflict with another person's play changes nothing; the play comes back in `rejected` with reason
  `"id in use"` and is logged. (Random UUIDs never collide by accident, so this happens only to a crafted request.)
- **A play counts as stored only when the row belongs to the requester.** Today `recordPlays` builds its answer by
  reading `heard_s` by `play_id` alone and reports every play as stored. Left as is, B's answer would carry A's
  `heard_s` and B's page would treat X as saved and delete it from its outbox. The read after the insert selects
  `WHERE play_id = ? AND person_id = ?`; no row means rejected.
- `device_id` is set when the play is first stored and never changed by a repeat.
- **Required test:** A records play X; B sends X with a larger `heard_s` → A's row unchanged; B's answer has X in
  `rejected` and **not** in `stored`.

## 5. Server changes

Every listener route already has `me` (the session) from Phase 2. Each now uses `user.of(me.person.id)`:

| Route | Change |
| ----- | ------ |
| `GET /api/data` | `userData(user.of(me.person.id), data, today)`: the `user` block holds **this person's** favorites, Recent, last 8 days of plays and today's mix. `reconcileAll` runs first. Every answer, the short `same` one included, carries `person: <id>` (§6.2). The catalog and its `etag` are unchanged (per role, not per person), so the 17 KB poll keeps working |
| `GET /api/favorites` | This person's favorites only |
| `POST`/`DELETE /api/favorites` | Writes this person's row |
| `POST /api/recent` | This person's Recent; returns their list |
| `POST /api/plays` | Stores with this person and this device (§4.3) |
| `POST`/`DELETE /api/mood` | Unchanged (owner only, global) |
| `/api/admin/*` | Unchanged in this phase |

**If the person view throws inside `/api/data`** (an unknown or removed person): the existing catch logs
`dashboard: user data failed (…)` and the answer carries an empty `user` block, so the page shows no favorites,
Recent or History rather than failing. It should not happen: a removed person has no session (Phase 2 refuses it
before any handler runs).

### 5.1 The expected-person check (required)

Listener writes (`/api/favorites` POST and DELETE, `/api/recent`, `/api/plays`) **must** carry `as`: the person ID
the page loaded with (from `/api/me`).

| `as` | Answer | Written |
| ---- | ------ | ------- |
| Matches the session's person | As today | Yes, as that person |
| Different person | `409 { error: "person changed" }` | Nothing |
| Missing (a page from before the deploy) | `409 { error: "reload" }` | Nothing |

The server never uses `as` to pick whose data to write; it only refuses a mismatch.

**Why `409` and not another code (checked against today's page):** a page from before the deploy treats any answer
other than `200`, `400`, `413` and `415` as temporary. For plays it **keeps everything** in its outbox and retries with
backoff; for Recent it keeps the start and retries (it drops a start only on `400`, `405`, `413` and `415`); for a
heart, the heart reverts. So an old tab loses no plays: they
wait in its outbox until the tab reloads into the new page, which then decides whose they are (§6.3). An optional
`as` (the first draft) would have let an old tab, left open as A after B signed in on the same browser, store A's
plays as B's (Codex review §15.1).

**Test:** a request shaped exactly like today's page (no `as`) after the browser's cookie changed to B → `409`,
nothing stored for A or B; today's page code, run against that answer, keeps the plays in its outbox.

## 6. The page: a browser that changes person

### 6.1 The gap

The parent plan says "on sign-out the page clears its plays outbox and saved queue". Phase 2 removed sign-out. A
browser now changes person only one way: **someone opens another person's invite link in it** (Phase 2 §7.2; the old
device is removed, the new cookie replaces it). Two things would then cross people:

1. **Unsent plays.** The outbox (`mc.outbox.<tab>` in `localStorage`) holds plays not yet acknowledged. After the
   switch they would be sent with the new cookie and stored as the **new** person's.
2. **Other open tabs.** A second tab, still showing the old person, keeps its in-memory hearts and Recent and would
   send its next heart, Recent start or play with the new cookie.

Plus the saved queue (`mc.queue`): the old person's last queue would resume for the new person.

### 6.2 The fix: everything stored on the device names its person

Clearing storage once when the person changes is not enough (Codex review §15.2): a tab still open as A keeps
writing after B's first start. It saves the queue every 5 seconds while playing and on `pagehide`, and it rewrites its
outbox key. So instead of clearing, **every person-owned item in `localStorage` names its person**, and each tab
reads and writes only its own person's items.

| Item | Today | After |
| ---- | ----- | ----- |
| Plays outbox | `mc.outbox.<tab>` | `mc.plays.<person>.<tab>`, and every entry also carries `person` |
| Saved queue | `mc.queue` | `mc.queue.<person>`, with `savedAt` (when it was saved) |
| Language, volume, chips, picture-in-picture | `mc.lang`, … | Unchanged: they belong to the device |

**Why a new name, not `mc.outbox.<person>.<tab>`** (second review §15.5): today's page takes over **every** quiet key
starting with `mc.outbox.` and deletes it. A tab from before the deploy, still open, would take a listener's new
outbox, move the plays into its own legacy key and try to send them (refused, `409`), and the new page would no longer
find them under the listener's name. Old code never looks at `mc.plays.`, so the new keys are out of its reach.

The rules, all on the page's side:

- **The page learns its person first.** `ME` comes from `/api/me` before the outbox, the queue restore or any write
  starts. Until it is known, nothing is read, adopted or sent.
- **Outbox adoption** (taking in quiet tabs' outboxes) considers only `mc.plays.<ME.id>.*` keys, and only entries
  whose `person` is `ME.id`. Another person's keys are never adopted, sent or deleted by this tab, except by the
  90-day rule (§6.3).
- **Sending** sends only entries stamped `ME.id`, with `as: ME.id`.
- **History** (which shows unsent plays from every tab's outbox, so a play appears the moment it counts) reads only
  `mc.plays.<ME.id>.*` keys and entries stamped `ME.id`. Today it reads every `mc.outbox.*` key, so on a shared
  browser B's History would show A's offline plays.
- **Queue:** saved to and restored from `mc.queue.<ME.id>` only. A's tab saving again after B started writes A's key,
  which B never reads.
- **A change of person, noticed on a read or a write.** `/api/data` names the person in every answer (§5). Before the
  page applies anything from it, it compares that with `ME.id`; on a write, the server answers `409`. Either way the
  page runs the same **person-change step**: stop writing and polling, keep its outbox entries as they are (stamped
  with its person), save its queue to its own person's key, and reload. After the reload it is the cookie's person
  and ignores the old person's items. So an idle tab notices within one poll (60 s), not at its next write, and never
  shows B's hearts, History or mix while still believing it is A. The same check catches a switch that lands between
  the tab's `/api/me` and its first `/api/data`.
  - **A tab playing as A stops** within a minute of the switch, its queue saved under A. That is intended: the browser
    is B's now. It only happens when someone opens another person's invite link in the same browser, so in the
    browser checks it is the expected result, not a bug.
  - **Reload guard:** one reload settles it, because `/api/me` and `/api/data` read the same cookie. In case a server
    bug keeps them disagreeing, the page reloads at most once a minute (the last reload's time in `sessionStorage`);
    a second mismatch within the minute shows the page's existing load-error state instead of reloading again.
- **Legacy items** (written by pages from before the deploy: `mc.outbox.<tab>` with unstamped entries, and
  `mc.queue`): before Phase 3, only the owner was ever invited (Phase 2 §11), so they are the owner's.
  - A tab whose `ME` is the owner adopts quiet legacy outbox keys by the old rule (closed, or no heartbeat for
    3 minutes), stamps the entries and moves them into its `mc.plays.` key. An old tab that is still alive keeps its
    key until it closes or reloads.
  - The queue: on every start, an owner's tab looks for `mc.queue`. It imports it into `mc.queue.<owner>` **only when
    `mc.queue.<owner>` does not exist**, and removes `mc.queue` either way. The legacy queue has no timestamp, so the
    page cannot tell whether it is newer than the owner's new queue (third review §15.11): an old tab paused since
    yesterday must never replace the queue a new tab is playing today. The worst case is losing a forgotten old
    tab's queue, never the current one. (Checking on every start, not once, matters only for removal: an old tab
    still open keeps rewriting `mc.queue`.) The new format carries `savedAt` so a comparison like this is possible
    next time.
  - A listener's tab never adopts, sends, shows or restores legacy items; the 90-day rule (§6.3) removes them.

### 6.3 Another person's items on this device

The first draft dropped the previous person's unsent plays and called the loss "a few seconds". That was wrong: an
outbox keeps up to 500 plays for up to 90 days, so a device that was offline could lose days of listening (Codex
review §15.4). **Revised: nothing is dropped.**

- Another person's outbox and queue stay on the device, untouched. If that person signs in on this browser again (a
  new invite link), their tab adopts and sends the plays and resumes the queue.
- They expire as plays already do: entries older than 90 days are trimmed when read. Any tab removes an outbox key
  it does not own, another person's `mc.plays.` key **or a legacy `mc.outbox.` key**, once every entry in it is past
  90 days, so nothing grows without limit in any browser.
- The 500-play cap applies per key, as today.

## 7. What each person sees

| Page | Shows |
| ---- | ----- |
| Home: Daily Mix | Their mix (their favorites feed it) |
| Home: Recent | Their last 12 queues |
| Favorites, the ♥ chip, row hearts | Their hearts |
| History | Their plays, from any of their devices |
| Charts, Mixer, Albums, Artists, Search | The same for everyone (the catalog) |
| Song moods | The same for everyone (owner's corrections) |

## 8. Backup and restore

- The daily text export picks up the new columns and indexes by itself (it dumps every table's schema and rows).
  Secret handling is unchanged: device token hashes still export as `signed-out:<device_id>`; invites and pair
  codes export no rows.
- A restore of a v5 export gives v5 tables with every person's data; devices are signed out as today.
- A restore of an **older** export into the v5 code migrates on open. A v4 export has an owner, who gets the rows. A
  v3 export (before Phase 2) has listener data and no people, so v5 creates the owner (§3.3); then
  `pnpm music invite --owner "<name>"` prints a sign-in link for them, as after any restore.
- **Required test, the full recovery sequence:** a v3 export with favorites and plays → `backup-restore --dir` →
  open the store (service start) → `invite --owner "<name>"` (the CLI command itself) → redeem → that owner's
  `/api/data` holds the old favorites and plays.
- **Required test:** a v5 database with two people (owner and a listener), each with favorites, Recent, plays and a
  mix → export → restore → open → each person's rows intact and still separate.

## 9. Testing

**Unit (vitest)**

- Migration v4 → v5: on a synthetic database and on a copy of the real `user.db` (§3.3); an empty database creates
  no owner; rows without an owner create one owner, who gets every row; a failure leaves the file at v4; a
  function migration and a string migration both run inside the transaction.
- Person view: every method, two people, reads and writes isolated (§4); unknown or removed person throws.
- Favorites reconcile: a merge inside one person keeps the earlier `added_at`; the same song hearted by two people
  stays two rows through a merge.
- Recent: cap and ordering per person.
- Daily Mix: two people on one day get their own stored mixes; a person with no favorites gets a full mix; the second
  device of the same person gets the stored copy.
- Plays: the cross-person `play_id` case (§4.3): X in `rejected`, not in `stored`, A's row unchanged; `device_id`
  stored once.

**Server**

- Two sessions (owner, listener) against one store: each `/api/data` `user` block holds only its own data; a heart,
  a Recent start and a play by one never appear in the other's next poll.
- `as` mismatch → `409 person changed`, nothing written; `as` absent → `409 reload`, nothing written (§5.1),
  including a request shaped exactly like today's page after the cookie changed person.
- Every `/api/data` answer, full and `same`, carries the session's `person`.
- A person view that throws inside `/api/data` → logged, empty `user` block, `200`.
- Owner's poll size unchanged (catalog unchanged → still about 17 KB).

**Page logic (vitest, as the existing listener-layer tests run the page's code)**

- **Old adoption beside new keys** (second review §15.5): today's `adopt()` code, run over a store holding a closed
  `mc.plays.<B>.<tab>` key → the key is untouched and its plays still reach B's sending and History.
- History lists only `ME`'s outbox entries when another person's and legacy keys are present.
- `/api/data` naming another person → nothing applied (favorites, Recent, plays, mix unchanged), person-change step
  runs; same for a switch between `/api/me` and the first `/api/data`.
- Legacy queue (third review §15.11): an old tab saves X and closes, a new tab saves Y under the owner's key, the new
  tab reloads → Y is restored and `mc.queue` is gone. With no owner key, X is imported. A listener's start ignores
  `mc.queue`.
- Reload guard: two person mismatches within a minute → one reload, then the load-error state, no second reload.
- 90-day rule removes an expired legacy key and an expired other-person key, and keeps one with a recent entry.

**Browser (dev server, phone and laptop sizes)**

- Two browser profiles, owner and a test listener: heart on one, not on the other; History separate; two different
  Daily Mixes.
- Shared browser: play as person A with the network off (plays wait in the outbox), open B's invite link in the same
  browser, go back online → A's waiting plays are not in B's History and are still on the device.
- **A writes after B started** (Codex review §15.2): with B's tab fully started, let A's still-open tab play for 10 s
  (it saves its queue) and close it (`pagehide`) → reload B → B's queue is B's own, B's History has none of A's plays.
- A's tab left open writes once after the switch → `409` → it reloads as B; A's plays stay stamped A on the device.
- A's tab left open and **idle** (no writes) → within one poll it reloads as B and never shows B's data as A.
- B's History, with A's unsent plays on the device → none of A's plays appear.
- Back to A (a new A invite in the same browser) → A's waiting plays are sent and show in A's History.
- Legacy items: a localStorage with today's `mc.outbox.<tab>` and `mc.queue` → the owner's first start adopts both;
  a listener's first start leaves both alone.

**Real devices before switching on:** the owner's phone and laptop show the same favorites and History as before
the deploy.

## 10. Switching on and rollback

**Deploy:**

1. Build and test on the dev server (`pnpm music dev --fresh` copies production's `user.db`, so the migration runs on
   real data first).
2. `pnpm music prod`: the service restarts, copies `user.db` to `data/prod/backups/user-v4-<time>.db`, migrates to v5.
   Nobody is signed out (sessions are untouched).
3. Check on the owner's phone and laptop: favorites, Recent, History and today's mix as before.
4. Invite a test listener (a second browser profile, then remove the device) to see an empty, separate profile.

**Rollback** (same procedure as Phase 2 §11): older code refuses a v5 file.

1. Stop the service (`Stop-ScheduledTask` and stop the process; the watchdog restarts it within 5 minutes otherwise).
2. `git revert` the Phase 3 commits.
3. Put back `data/prod/backups/user-v4-<time>.db` as `data/prod/user.db`. **Everything written after the deploy is lost.**
4. `pnpm music prod`.

**Required test** (beside `music-rollback.test.ts`): open a v4 file with the v5 store (the v4 copy appears), then
open that copy with the v4 migrations list and check it works.

## 11. Build slices

Each slice: code, tests, `pnpm typecheck`, `pnpm test`, then commit. Built and checked on the dev server (4174);
production changes only at §10.

| # | Slice | Done when |
| - | ----- | --------- |
| 1 | **Store:** function migrations; migration v5 with its safety rules (§3.3); the person view (§4) with every listener method moved into it; `reconcileAll`; the plays conflict rule (§4.3) | Unit tests in §9 for migration, person view, reconcile, Recent, Daily Mix and plays; the migration on a copy of the real `user.db` |
| 2 | **Server:** every listener route through `user.of(me.person.id)`; `userData` per person; `person` in every `/api/data` answer; the required `as` check (§5.1); backup round-trip with two people and the v3 recovery sequence (§8); rollback test (§10) | Server tests in §9, including the old-page request; owner poll still about 17 KB |
| 3 | **Page:** `ME` before any storage; `mc.plays.<person>.<tab>` outbox with stamped entries, person-named saved queue, History filtered by person (§6.2); the person check on every `/api/data` answer and `409` → one person-change step; legacy items to the owner (queue moved on every start); `as` on every write; 90-day expiry for keys it does not own, legacy included (§6.3) | Page-logic and browser checks in §9 on the dev server, phone and laptop sizes, including A writing after B started and an idle A tab |
| 4 | **Docs:** mark progress here, in `sharing-and-profiles.md` (§3 table, §7) and ADR-032; correct `listener-data.md` where it says data is shared by every device | Docs say per person everywhere; then deploy (§10) |

## 12. Risks

| Risk | Impact | Mitigation |
| ---- | ------ | ---------- |
| A missed person filter | One person sees or changes another's data | Person view (§4): no person-free listener method exists; a test covers every method |
| Migration fails on the live file | Muzic does not start | One transaction, v4 copy first, row counts checked; run on a copy of the real file in slice 1 and on the dev server before deploy |
| Old backup without an owner | Restore cannot start | v5 creates the owner when data has none; `invite --owner` then works (§3.3, §8); tested end to end |
| Crafted `play_id` from another person | Inflated counts for someone else, or a play wrongly reported saved | Conflict update and the stored answer only for the same person (§4.3) |
| Shared browser | Plays, queue or History cross people | Every stored item names its person, under a key old code cannot see; History filtered; person checked on reads and writes (§5.1, §6.2) |
| Old tabs at the deploy | Writes refused until reloaded | Old pages keep plays on `409` and retry; reload sends them (§5.1); they cannot see or take `mc.plays.` keys (§6.2) |
| Rollback | Writes since the deploy are lost | Short gap between deploy and the §10 checks; tested procedure |
| More people, more mixes | `user.db` grows | About 700 mix rows per person (50 × 2 languages × 7 days), ~2,000 plays per person per language over 90 days: small |

## 13. Gaps in the parent plan this covers

| Parent plan said | This plan |
| ---------------- | --------- |
| "A `user.db` migration (v4…)" | v5: Phase 2 used v4 (§3) |
| Add `person_id` to the primary keys | Tables are rebuilt; SQLite cannot change a primary key in place (§3.1) |
| "Existing data becomes the owner's" | Plus: the owner is created when data has none; row counts checked (§3.3) |
| `plays` gets `person_id` | Plus: a `play_id` from another person cannot change their play (§4.3) |
| "On sign-out the page clears its plays outbox and saved queue" | There is no sign-out; every stored item names its person, other open tabs included, and nothing is dropped (§6) |
| (not covered) | Favorites reconcile merges within a person and runs for everyone (§4.2) |
| (not covered) | Backup and restore with two people; restoring an older export (§8) |

## 14. For the owner

Nothing here needs a product decision beyond approval. The one default the first draft asked about (dropping a
previous person's unsent plays) is gone: after the review, nothing is dropped (§6.3).

## 15. Review log

**Codex review, 2026-12-09.** All four findings were checked against the code and accepted.

1. **Optional `as` let old tabs write as the wrong person (high).** A tab from before the deploy, open as A after B
   signed in on the same browser, would send A's plays with B's cookie and no `as`. Fixed in §5.1: `as` is required;
   a missing one gets `409`, which today's page treats as temporary (plays kept, retried), so nothing is lost.
2. **Clearing the queue once did not isolate open tabs (high).** A's tab saves the queue every 5 s and on `pagehide`,
   so it recreated `mc.queue` after B cleared it. Fixed in §6.2: the saved queue and the outbox (keys and entries) are
   named by person; adoption and sending filter by person; a test has A write after B started.
3. **The old-backup recovery command could not run (medium).** `invite --owner` opens the store, which migrates
   first, so a migration that refused ownerless data blocked its own fix. Fixed in §3.3: v5 creates the owner for
   ownerless data (only the owner existed before Phase 2); the full v3 recovery sequence is a required test (§8).
4. **The "a few seconds" loss was unsupported.** An outbox keeps up to 500 plays for 90 days. Fixed in §6.3: another
   person's plays and queue are kept on the device, sent if they sign in there again, and expire at 90 days.

**Second round, 2026-12-09** (Codex and an internal review). All points checked against the page and store code and
accepted.

5. **Old tabs could take the new outboxes (high).** Today's page adopts and deletes every quiet `mc.outbox.*` key, so
   person-named keys under that prefix were in its reach. Fixed in §6.2: new keys are `mc.plays.<person>.<tab>`;
   a page-logic test runs today's adoption code beside a new key.
6. **Reads could change person while a tab kept its old identity (medium).** The page fetches `/api/me` once, so an
   idle tab's poll would show B's data as A. Fixed in §5 and §6.2: every `/api/data` answer names the person; a
   mismatch runs the same person-change step as a `409`, before anything is applied.
7. **History showed every outbox (medium).** The page lists unsent plays from every `mc.outbox.*` key. Fixed in
   §6.2: History reads only the signed-in person's keys and entries.
8. **A refused play could look stored (medium).** `recordPlays` reads `heard_s` by `play_id` alone for its answer.
   Fixed in §4.3: stored only when the row is the requester's; the test checks `rejected`, not `stored`.
9. **Migration mechanics (decision).** v5's owner step and count check need logic, so migration entries may be
   functions as well as SQL strings (§3.3); v1–v4 unchanged.
10. **Smaller:** legacy keys now expire by the 90-day rule in every browser; the legacy queue moves on every start,
    since an old tab keeps rewriting it; §5.1 notes Recent also drops on `405`; §5 states what happens if the person
    view throws inside `/api/data`.

**Third round, 2026-12-09** (Codex and an internal review). Accepted.

11. **The legacy queue could replace a newer queue (medium).** "Move `mc.queue` on every start" assumed the legacy
    queue was the newest; an old tab paused since yesterday would overwrite today's. The saved queue has no
    timestamp, so recency cannot be told. Fixed in §6.2: import only when the owner's new queue is absent, always
    remove the legacy copy; the new format gains `savedAt`; tested with the exact sequence.
12. **Optional points, taken:** a reload guard (at most once a minute, then the load-error state), and a note that a
    playing tab stops within a minute after its browser changes person, by design.

## 16. Build notes (2026-12-09)

Built as planned, in three commits (slices 1 and 2 together: the store change and the routes only make sense as one)
plus this docs pass. Where the build differs from or adds to the text above:

| Plan | As built |
| ---- | -------- |
| `userData(user.of(id), data, today)` | `userData(user, personId, data, today)`: it runs `reconcileAll` (on the store) and reads through `user.of(personId)` (the view) |
| `mine.recordPlays(plays, deviceId, now)` | Returns `{ stored, rejected }`; the route merges `rejected` with the gate's per-play rejections, so the page sees one list as before |
| `as` checked on listener writes | In the shared write gate (`checkWriteRequest` with `person`), after the Origin, content-type and JSON checks and before field checks; every 409 is logged |
| "An idle tab notices within one poll (60 s)" | True for a visible tab. A hidden tab does not poll (unchanged behaviour), so it notices the moment it is shown again; it still never applies the other person's data |
| Reload guard shows "the existing load-error state" | The page's banner ("Can't reach Muzic. Trying again…"); writes stay stopped, and the next poll after the minute reloads |
| v3 recovery test runs "the CLI command itself" | The CLI's `data/` folder is fixed to the repo, so the test runs the same functions the two commands run (`buildFromExport`; `people.inviteOwner`), with the real server for start-up, redeem and `/api/data` |
| Every-method check for the person view | Lists `PersonData`'s methods and fails if one has no two-person case |

**Tests added:** `music-per-person.test.ts` (migration, including a copy of the real `user.db`; the person view; plays
conflict; the `as` gate; the server with two sessions; today's page against a 409; backup and the v3 recovery),
`music-person-page.test.ts` (page logic: person-named keys, adoption, History, the 90-day rule, legacy items, the
queue, the reload guard, today's adoption code beside the new keys), a per-person Daily Mix case in
`music-home.test.ts`, and the Phase 3 rollback in `music-rollback.test.ts`.

**Dev-server checks done (laptop, phone size):** the dev copy of `user.db` migrated to v5 with every row the owner's;
the owner's hearts, Recent and History as before; a test listener empty with a different Daily Mix; a heart on one
not on the other; on one browser, plays waiting offline as B, C's link opened in a second tab → C sees none of them,
B's old tab gets a 409 and reloads as C, a new B link brings B back and B's waiting plays are sent (stored as B with
their device); a legacy `mc.outbox.` key and `mc.queue` are taken by the owner's first start and left alone by a
listener's. Not run by hand: "A writes after B started" with real playback (the unit tests cover the keys it writes).
Test people `P3 Test B` and `P3 Test C` are left in the dev copy only.
