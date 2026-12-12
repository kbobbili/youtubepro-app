# Muzic Phase 6: the admin view (People grows up)

Build plan, 2026-12-09; revised the same day with the owner's answers (§11) and after two agent reviews (§13).
Status: **approved in outline; slices 1–4 built 2026-12-09** (store and server; People list; a person's Listening, History and Favorites tabs), live in production with the restarts that followed; removed people (slice 5) and docs (slice 6) remain. Parent plan: `sharing-and-profiles.md` (§10 is this phase). Previous phases: `sharing-phase-2-login.md`
(People page, devices, invites), `sharing-phase-3-per-person.md` (per-person data, which this page reads). Decision:
ADR-032 in `docs/07-decisions.md`. History as it stands: `listener-data.md` §9.

**Design:** canvas "Muzic: Admin view", https://claude.ai/artifact/6sJ6hQvzmo4miFEHGSUBRJ. The page is built to these
boards:

| Board | Build from it |
| ----- | ------------- |
| Laptop · People | The People list with This week (7-day bars and count), Last played, Last seen |
| Laptop · A person · Listening | Person header, tabs, range chips, four stat tiles, Songs by day, Moods, Top songs, Top artists |
| Laptop · A person · History | Week navigation, day strip, songs grouped by day with time, device and time heard |
| Phone · People | One line per person: "85 songs this week · Kesariya", last seen on the right |
| Phone · A person · Listening | The same as the laptop, stacked; New link as a round icon button |
| Phone · A person · History | The same as the laptop; device under the time |
| ~~Phone · First sign-in~~ | **Not built** (owner, 2026-12-09: no privacy lines anywhere in the app) |

The canvas uses sample people, made-up numbers and colour blocks for thumbnails, and says "plays" where the app says
**songs** (§5). The build uses live data, real thumbnails and the dashboard's own components (list box, chips, rows).
Where the canvas and this file differ, this file wins.

## 1. Outcome

After this phase, **the owner can see who each person is and how they use Muzic**: on People, how many songs each
person played this week and the last one; on a person's page, their listening over 7, 30 or 90 days, their History
week by week back to 90 days, their favorites and their devices. The owner can also **delete a removed person's data**
outright.

**In scope**

- People list: This week (7-day bars and count) and Last played on every row (§5.1).
- A person's page with four tabs: **Listening · History · Favorites · Devices** (§5.2–5.5). Devices is today's person
  page, unchanged.
- Two owner-only read endpoints and one delete endpoint (§4).
- Removed people with data stay visible to the owner, and their data can be deleted (§5.6).

**Out of scope**

| Not built | Why |
| --------- | --- |
| Any privacy or disclosure line ("Kiran can see what you play"), in the toast, More or anywhere | Owner, 2026-12-09: not wanted. The parent plan's privacy principle (§10) is withdrawn |
| An "Everyone" view (family totals by day, most played across the family) | Owner, 2026-12-09: not wanted |
| A range longer than 90 days | Plays are kept 90 days (decided); 90 days is the longest range on Listening and the furthest History goes back |
| Listening in SmartTube on the TV | Never recorded (`listener-data.md` §11); the TV WebView (Phase 5) plays through the dashboard, so it is recorded |
| Health and People leaving the menus (URL only) | Dropped (owner, 2026-12-09): both stay in the rail and More, owner only |
| Editing someone's favorites or History | The admin view only reads |

**Unchanged on purpose**

- **Owner only, enforced on the server.** Every new route sits under `/api/admin/`, which `isOwnerOnly` already gives
  listeners `403`. Listeners never see any of it.
- **No listener data in `/api/data` beyond the requester's own.** The admin view fetches other people's data on its own
  routes, only when the owner opens it, never in the 60-second poll.
- **Plays kept 90 days**, trimmed for everyone as today. Favorites kept until removed.
- **Per-person isolation (Phase 3).** The admin reads are a separate read-only path; `user.of(personId)` still refuses
  a removed person and is still the only way to *write* listener data (§3).
- **The sign-in toast** stays as it is: "Signed in as Ravi", one line.

## 2. How it works

```text
Owner opens People                     Owner opens Amma
      │                                       │
      ▼                                       ▼
GET /api/admin/people                 GET /api/admin/people/<id>/activity
  people, devices, invites (today)      Amma's plays (≤ 90 days, every language),
  + per person: newest 10 plays,        her favorites, every device she has had
    plays of the last 8 days              (removed ones too, for History labels)
      │                                       │
      ▼                                       ▼
Page: bars per local day,             Page: matches plays to the catalog it already
      last song from the catalog            holds, then counts per range, mood,
                                            song, artist, device and day
```

**The rule: the server sends raw rows, the page counts.** This is how History already works (`historyView` over the
plays the listener layer holds): the page has the catalog (song names, films, moods with the owner's corrections,
singers and music directors), and only the browser knows the owner's local days (`listener-data.md` §9.1). The server
never needs the catalog to answer, so the admin routes stay simple and fast.

**Why on demand, not in the poll:** the owner's 60-second poll stays at about 17 KB. A person's 90 days of plays is
fetched when their page opens and kept for one poll interval, like the People list today.

**Words:** the code, the API and this file's technical sections say *play* (one row in `plays`). **The screen says
*songs*** (§5).

## 3. Store: a read-only admin path

Phase 3 made `user.of(personId)` the only way to reach listener data, and it **throws for a removed person**. The admin
view must read removed people's data (the parent plan keeps it "so History totals and the admin view stay honest"), so
it cannot use `of()`.

**Decision:** add a separate read-only API on `UserStore` instead of loosening `of()`:

```ts
user.admin.activity(personId, since);   // { plays, favorites, devices } for any person, removed included
user.admin.summary(since);              // per person: newest 10 plays, plays since `since` (song ids + time)
user.admin.deletePerson(personId);      // removed listeners only (§4.3)
```

- **Why separate:** `of()` stays the single write path, and it still refuses removed people, so no Phase 3 guarantee
  changes. The admin path has no write method other than `deletePerson`.
- **Rows it returns:** plays with `language, tmdbId, songKey, videoId, playedAt, heardS, deviceId` (no `play_id`: the
  page does not need it); favorites with `language, tmdbId, songKey, videoId, addedAt`; devices with
  `id, label, createdAt, lastSeenAt, removedAt` (never a token hash).
- **Queries:** `plays WHERE person_id = ? AND played_at >= ?` uses the `plays_played` index by its `person_id` prefix.
  The summary is one query over the last 8 days plus one "newest 10 per person" query (a window function). At family scale
  (tens of people, a few thousand plays each) both are milliseconds; no new index.
- **Plays from before Phase 3** have `device_id` null. The page shows them with no device (§5.4).

## 4. Server

### 4.1 People list, extended

`GET /api/admin/people` (today's route) gains, per person:

```json
{ "activity": {
    "recent": [{ "language": "hindi", "songKey": "...", "videoId": "...", "playedAt": "2026-12-09T21:41:00Z" }],
    "last":   [{ "language": "telugu", "songKey": "...", "videoId": "...", "playedAt": "..." }] } }
```

- `recent`: every play in the last **8 days** (the same 8-day rule as History, §9.1: the page cuts to today plus the
  six local days before it), **with the song's identity**, so the page can leave out songs gone from the catalog
  exactly as the Listening and History tabs do (§5). Without it, the People count could disagree with the person's own
  tabs (review §13.1). Ten people at 100 plays a week is about 100 KB before compression, 10–15 KB after.
- `last`: the person's newest 10 plays within the 90 days, newest first, or empty. The page shows the newest one whose
  song is still in the catalog; "—" if none of the ten is.
- **Every removed person is listed until deleted**, with `removedAt` set and no live devices or invites (§5.6).
  Today `people.list()` returns live people only; the route adds every row of `people` with `removed_at` set. Listing
  them whatever data they have left is what keeps **Delete data** reachable: a removed person's plays age out at 90
  days, but their `people` and `devices` rows (and favorites, if any) stay until the owner deletes them (review
  §13.7).

### 4.2 A person's activity

`GET /api/admin/people/<id>/activity` → `{ person, plays, favorites, devices }` from
`user.admin.activity(id, now − 90 days)`.

- Every language, every device, removed devices included (so a History row can still name the phone it came from).
- Unknown id → `404`; id not a UUID → `404` (as the existing admin routes).
- `Cache-Control: no-store`, compressed like every answer over 1 KB.
- **Size:** a heavy listener at 50 plays a day is about 4,500 plays, roughly 600 KB of JSON, about 60–80 KB with Brotli.
  Fetched only when the owner opens that person.

### 4.3 Deleting a removed person's data

`POST /api/admin/people/<id>/delete` (JSON body `{}`, the usual write checks: content type, Origin, size cap).

| Person | Answer |
| ------ | ------ |
| Removed listener | `200 { ok: true }`: one transaction deletes their rows in the order below, then the `people` row. Logged: `person deleted: <name> (<id>) by <owner>` with row counts per table |
| Live listener | `409 { error: "remove first" }`: removing signs them out; deleting is a second, deliberate step |
| The owner | `409`, code `owner_protected`, as removing the owner is today |
| Unknown | `404` |

**Order.** Foreign keys are enforced (`node:sqlite` turns them on; Phase 3 §3.2), so every row that points at the
person or their devices goes first:

| # | Table | Rows deleted |
| - | ----- | ------------ |
| 1 | `plays` | `person_id` = the person (these also point at their devices) |
| 2 | `favorites`, `recent_queues`, `daily_mixes` | `person_id` = the person |
| 3 | `pair_codes` | `device_id` **or** `approved_by` is one of the person's devices (review §13.2) |
| 4 | `invites` | `person_id` = the person (their `used_device` points at the person's devices) |
| 5 | `devices` | the person's, removed ones included |
| 6 | `people` | the person |

- **`pair_codes` is the easy one to miss:** both `device_id` (the TV that was paired) and `approved_by` (the phone that
  approved it) reference `devices`. The table is empty today, so a delete without step 3 would pass every test until
  Phase 5, then fail and roll back for anyone who ever paired or approved a TV. Rows are deleted, not nulled: a pair
  code lives 10 minutes and means nothing once its devices are gone. The periodic expiry clean-up is not relied on.
- Mood corrections are not touched: they are the owner's and global.

**Deleted data lingers in backups (accepted by the owner, 2026-12-09).** What actually happens, per copy:

| Copy | What happens to the deleted rows |
| ---- | -------------------------------- |
| Daily local backups `data/prod/backups/user-YYYY-MM-DD.db` | The **newest 14 files** are kept, not a 14-day window: a backup made before the delete is removed once 14 newer daily files exist (14 days if the server runs every day, longer if it does not) |
| Migration copies `user-v<n>-<time>.db` and the copy `backup-restore` keeps of the replaced file | Outside the daily rotation: **kept until removed by hand** |
| Git backup `muzic-backup` | Every past day's export stays in the repo's history; the next export no longer has the rows. History is not rewritten (it would complicate restores) |

No new expiry policy is added in this phase: the owner can delete old migration and restore copies from
`data/prod/backups` by hand if a deletion ever has to be complete on the laptop.

### 4.4 Routing

The admin router today handles `GET /api/admin/people` and `POST /api/admin/(invites|devices|people)/<id>/<action>`.
It gains `GET /api/admin/people/<id>/activity` and the `delete` action. Owner-only comes for free from the
`/api/admin/` prefix; every new route still gets its own `403` test.

**Wiring:** `adminRequest` receives only `people` today. Slice 1 also passes the user store (for `user.admin`), and the
`GET /api/admin/people` answer merges `user.admin.summary` into `peopleJson`.

## 5. The page

House rules apply: no explainer text, no page titles beyond the box title, say each fact once, the neutral list box
(`--neutral`, as History, Health and People), **back as the round ‹ in the first box title** (the canvas does this;
today's person page has a "‹ People" link row above the box, which goes).

**Songs, not plays (owner, 2026-12-09).** Every count on these screens is worded as songs: "85 songs this week",
the **Songs** tile, **Songs by day**, "Dec 4 – 10 · 62 songs", a day header "Today · 9 songs". A song heard three times
counts three; the number is still the count of plays, only the word changes. Where a row needs the count for one
song (Top songs, Top artists), it shows the bare number in a column headed **Times**.

Every count follows History's rules: a play is matched to today's catalog by song key, then video, and **a play whose
song is gone from the catalog is left out**, so totals here match what History would show. Days are the browser's
local days.

**Languages: every language together (owner, 2026-12-09).** The admin view is about the person, so Listening, History
and Favorites show all languages at once and ignore the global switch. This is a second exception to ADR-026 beside
History; ADR-026 gets a note (slice 6). No language chips (not drawn).

### 5.1 People list

**Laptop** (board "Laptop · People"): columns Name · This week · Last played · Last seen · ›.

- **This week:** seven bars (today and the six days before, oldest left), heights relative to that person's busiest
  day, then "N songs". The bars carry an `aria-label` ("23 songs this week").
- **Last played:** thumbnail, then song over "film · year": the newest of `last` still in the catalog; "—" with none.
  **Playable** (owner, 2026-12-09): pressing it plays that one song in place (it counts in the owner's own History);
  pressing anywhere else on the row opens the person. Name is a fixed 200 px column; Last played takes the rest.
- **Last seen:** as today (newest device; "Now" within 5 minutes).
- **Invited** people (no devices yet): the Invited tag, "—" for both new columns, and "Link expires Dec 16" under Last
  seen, as today.
- The **Devices** column of today's list goes: the count moves to the Devices tab.

**Phone** (board "Phone · People"): the name (" · Owner" after the owner's name, as drawn), under it
"85 songs this week · Kesariya", last seen on the right ("12 min", "Yesterday"). No bars on phones.

### 5.2 A person's page

**Header** (both sizes): round ‹, avatar, name, and **New link** (laptop: a ghost button with label; phone: a round icon
button labelled "New link"). New link works as today (a new invite for this person).

**Tabs:** Listening · History · Favorites · Devices, as pill tabs under the header. The tab is in the URL
(ADR-028). Routes really have the form `#/<lang>/people/<id>[/<tab>]`, and the bare `#/people/…` works because the
router puts the current language in front (as today for People and Health). The admin view ignores that language
segment; it is kept only so the route shape stays the same as every other page. `#/<lang>/people/<id>` opens
Listening; `/history`, `/favorites`, `/devices` open the others. The router's `people` case gains the tab segment
(today it reads only the id). Reload keeps the tab. Back from any tab returns to People (one step, not tab by tab).

### 5.3 Listening tab

Range chips **7 days · 30 days · 90 days**, 30 selected on first open (as drawn); the choice is remembered for the
session, not in the URL. 90 days is the longest range. "7 days" means today plus the six local days before it, as
History; 30 and 90 likewise.

| Block | Shows |
| ----- | ----- |
| **Songs** | Songs played in the range |
| **Listening** | Sum of time heard (`heardS`), "13 h 20 m" |
| **Favorites** | Their favorites now, every language, counted by the Favorites tab's rule (songs gone from the catalog left out), so the tile and the tab always agree. Not range-bound: favorites have no history |
| **Mostly on** | The device label with the most songs in the range; "—" when only pre-profile plays exist |
| **Songs by day** | One bar per day for 7 and 30 days. **For 90 days, one bar per week** (13 bars): 90 one-pixel days are unreadable on a phone. Axis labels: start, middle (laptop), Today. Hover (laptop) gives "Nov 25 · 12 songs" |
| **Moods** | Share of **time heard** by mood (`heardS`), as bars in mood colours, biggest first; moods with the owner's corrections applied (the catalog already has them). Time, not song counts, because the owner's own History already weights moods by time heard (its day columns stack `heardS` per mood): the same person's split must look the same on both pages (review §13.4) |
| **Top songs** | Five most played: rank, thumbnail, song, film · year, Times. Ties: the most recently played first |
| **Top artists** | Five artists by Times (§5.3.1). Bars relative to the first |

- A person with no songs in the range: Songs and Listening show 0, every chart is empty, Mostly on shows "—", no
  sentence. The **Favorites** tile keeps its count: it is not range-bound (review §13.6).

#### 5.3.1 Who counts as an artist

Songs carry raw `composers`, but some credit sources list singers as composers too, so the dashboard already works out
an album's **music director** as the names on at least half its songs (else the two most credited), and shows that
everywhere (album tiles, Mixer). Top artists uses the same rule:

- For each play: the song's **singers**, plus its **album's music director(s)** by that rule. Raw `composers` and
  lyricists are not used.
- **Each artist once per play.** Someone who both sings and is music director on a song counts one, not two
  (review §13.5).
- Identity by artist id. Today the album rule keeps only names (`a.music`); it also keeps the ids (`a.musicIds`)
  so the counts can join singers and music directors on the same id. No visible change elsewhere.
- Rows are **read-only** in the first build: no heart, no ⋯, no Play (none are drawn). Tapping a song does nothing.
  (Easy to add later: playing would count in the owner's own History, which is fine.)

**Laptop layout** (as drawn): four tiles in a row; Songs by day (wide) beside Moods; Top songs beside Top artists.
**Phone:** tiles 2 × 2, then each block stacked.

### 5.4 History tab

A week at a time, back to **90 days**, the longest History goes.

- **Week navigation:** ‹ · "Dec 4 – 10 · 62 songs" · ›. The newest week ends today; › is disabled there. ‹ steps back
  seven days until the window reaches 90 days, then is disabled; the oldest week may be partial (13 weeks in all).
- **Day strip:** seven day columns (name, a bar, the count); today is selected on first open; pressing a day shows
  that day, pressing it again shows the whole week (as the owner's own History).
- **List:** grouped by day, newest first; the day header has "N songs".
  - Laptop row: time · thumbnail · song over film · device icon and label · time heard ("4:22").
  - Phone row: thumbnail · song over film · time over device icon and short label.
- **Device** comes from the play's `deviceId`: the device's label as named in Devices, a removed device's label too,
  nothing for plays from before profiles. The icon is the one Devices already draws (`deviceIcon(label)`: TV or phone or
  laptop from the label).
- All languages together (§5).
- Read-only, as §5.3.

This is **not** the owner's History page reused: that page is the signed-in person's last 7 days with chips, Play and
Shuffle, and it reads the listener layer (including unsent plays). This tab reads the server's rows for another person.
It reuses the date helpers (`dayKeyOf`, `histDayTitle`, `clockOf`) and the row styles.

### 5.5 Favorites and Devices tabs

- **Favorites** (not drawn; the review note asks for "a plain song list"): every language, newest heart first. Row:
  thumbnail · song over film · year · the language in its own script when the person has favorites in more than one ·
  added date. Read-only. A favorite whose song has left the catalog is left out (the Phase 3 reconcile keeps them
  matched, so this is rare). Layout to confirm in the dev build:

```text
┌ ‹ (A) Amma ─────────────────────────────── [ New link ] ┐
│  Listening   History   Favorites•  Devices              │
│  ▢  Tum Hi Ho             Aashiqui 2 · 2013    Dec 8     │
│  ▢  Samajavaragamana      Ala Vaikunthapurramuloo · 2020   తె   Dec 2 │
└──────────────────────────────────────────────────────────┘
```

- **Devices:** today's person page body, unchanged: devices with rename and Remove, Remove person (not for the owner),
  the owner's last device protected. New link stays in the header for every tab.

### 5.6 Removed people (approved by the owner, 2026-12-09)

- At the end of the People list, after invited people: every removed person not yet deleted (§4.1), dimmed, with a **Removed**
  tag and "Removed Dec 12" where Last seen would be. Phone: the same as a dimmed row.
- Their page has the same tabs, minus New link. Listening, History and Favorites work as for anyone. Devices lists
  their old devices (all removed, no actions) and one button: **Delete data**.
- Delete data confirms in the existing People dialog: "Delete Ravi's songs and favorites?" with **Delete** and
  Cancel. After it, the person disappears from People.
- Removing a person (Devices tab) signs them out and revokes invites as today, **and now also deletes their
  `recent_queues` and `daily_mixes` in the same transaction** (`people.removePerson`). Both only feed that person's own
  Home, which they can no longer open, and neither appears on any admin tab. Without this, Recent rows would stay
  forever: the 12-per-language cap runs only when that person starts a new queue, which a removed person never does
  (review §13.7). Plays, favorites, devices and the person row stay for the admin view until Delete data.
- A removed person with nothing left to show (plays expired, no favorites) is still listed: their tabs show zeros and
  empty lists, no sentence, and Delete data removes the remaining `people` and `devices` rows.

### 5.7 Loading and freshness

- People list: as today, refreshed when the page is shown and older than one poll interval (`POLL_MS`), plus the new
  activity fields.
- A person's activity: fetched on opening their page, kept per person for one poll interval, refetched when shown
  again after that. No spinner: the tabs draw at once with empty blocks, filled when the answer arrives.
- `403` (the owner role was lost) behaves as today: the page goes Home.
- Counting runs once per answer and range change, not per draw. Even 90 days of a heavy listener (about 4,500 plays)
  is a few milliseconds of grouping.

## 6. Privacy (owner decision, 2026-12-09)

**No privacy or disclosure line anywhere in the app.** The canvas's two-line toast ("Kiran can see what you play") and
the More line are not built; the parent plan's privacy principle (§10: a line on the invite screen) is withdrawn.
Muzic is for family and close friends, and the owner tells them in person. The sign-in toast stays "Signed in as
Ravi".

What still protects people's listening is on the server (§7): only the owner can read it, and nothing about one person
reaches another person's page.

## 7. Security

| Concern | Rule |
| ------- | ---- |
| A listener reaching someone's data | Every route under `/api/admin/` (`403`); tested per route |
| Other people's data in the poll | Never: `/api/data` carries only the requester's own data (Phase 3), unchanged |
| Secrets | The activity answer lists devices without token hashes; tested as Phase 2 §13 tests other answers |
| Reading by a forged id | IDs must be UUIDs; unknown → `404`; reading is owner-only so there is no cross-person risk beyond the owner |
| Deleting the wrong person | Only removed listeners; a live one needs Remove first; confirm dialog; logged with counts |
| Deleted data in backups | Lingers until 14 newer daily backups exist, indefinitely in migration and restore copies, and in the git backup's history (§4.3, accepted) |

## 8. Testing

**Store and server (vitest)**

- `admin.activity`: returns a removed person's plays, favorites and devices (removed devices too); only that person's
  rows; respects `since`; no token hash in any field.
- `admin.summary`: `last` is the newest 10 per person across languages, newest first; `recent` only within 8 days and
  carries language, song key and video; an invited-only person has empty lists.
- `GET /api/admin/people`: activity on every person; every removed person listed with `removedAt`, including one
  whose plays have expired and who has no favorites (only `people` and `devices` rows left); a deleted person not
  listed.
- **Remove clears Recent and Daily Mix** (review §13.7): removing a listener with Recent queues and a stored mix in two
  languages → their `recent_queues` and `daily_mixes` rows gone in the same transaction; their plays, favorites and
  devices kept; another person's Recent and mix untouched.
- **Delete after plays expire:** a removed person, plays trimmed past 90 days, no favorites → still listed → Delete
  data succeeds and leaves no row of theirs in any table.
- `GET /api/admin/people/<id>/activity`: owner `200`; listener `403`; no session `401`; bad id `404`.
- `POST …/delete`: removed listener → every row of theirs gone from `plays`, `favorites`, `recent_queues`,
  `daily_mixes`, `pair_codes`, `invites` and `devices`, plus `people`; other people's rows untouched (row counts per
  table before and after); live listener `409`; listener caller `403`; foreign Origin refused; the log line has the
  counts. (Owner `409 owner_protected`.)
- **Delete with pair codes** (review §13.2): a removed person with one `pair_codes` row whose `device_id` is their TV
  and another whose `approved_by` is their phone (a third person's pending row untouched) → delete succeeds, both rows
  gone, the third remains. Without step 3 this test must fail on the foreign key.
- After a delete, the next backup export has none of the person's rows.
- The owner's `/api/data` poll still about 17 KB (nothing added to it).

**Page logic (vitest, as the History and person-page tests run the page's code)**

- Range counting: 7/30/90 cut at local midnight, plays exactly at the edge, a daylight-saving week.
- 90 days groups into 13 week bars; 7 and 30 into days.
- Moods share is by `heardS`, sums to 100% (rounding), corrected moods used; a person's mood split for the last 7 days
  equals the one History's `historyView` gives for the same plays.
- Plays of songs gone from the catalog are left out of every count: Listening, History, the People row and Last
  played. **A week with matched and missing songs** gives the same count on the People row, the History tab and the
  7-day Listening tile (review §13.1).
- Top songs ties by recency. Top artists: singers plus the album's music director (half-the-songs rule), not raw
  composers or lyricists; a singer who is also the song's music director counts once per play.
- Favorites tile = Favorites tab rows, with a favorite whose song left the catalog present in the data.
- No songs in the range: Favorites tile keeps its count; Songs and Listening 0.
- Mostly on: device with most plays; null-device plays never win.
- History tab: week stepping stops at 90 days; › disabled on the newest week; day toggle; Hindi and Telugu songs in one
  list.
- People row: 7 local-day buckets from `recent`; Last played skips a newest play whose song is gone.
- Wording (review §13.6): the admin view's own labels (tile names, chart captions, week and day headers, row counts,
  aria-labels) contain no "play"/"plays". Checked by rendering with a fixture catalog whose song and film titles
  avoid the word, so a real title like "Play Date" can never fail it.

**Browser (dev server, laptop and phone sizes)**

- Owner and two test listeners with songs in both languages on two devices (one later removed): People rows show bars
  and last played; each person's tabs show their own numbers; History names the removed device.
- Ranges change every block; reload keeps the tab; back returns to People.
- Remove a test listener → listed as Removed, their Home Recent and mix rows gone from `user.db` → Delete data → gone
  from People, gone from `user.db`.
- A listener session: no People entry; `#/people/<id>/history` goes Home; the activity URL fetched by hand → `403`.
- A listener's sign-in toast is unchanged: "Signed in as …", one line.

## 9. Build slices

Each slice: code, tests, `pnpm typecheck`, `pnpm test`, then commit. Built and checked on the dev server (4174);
production changes only with `pnpm music prod` after the slice's check.

| # | Slice | Done when |
| - | ----- | --------- |
| 1 | **Store and server** (§3, §4): `user.admin` reads and delete (with `pair_codes`); `/api/admin/people` activity and removed people; the activity route; the delete action; the user store passed to `adminRequest` | Store and server tests in §8, the pair-code delete test included |
| 2 | **People list** (§5.1): This week bars and Last played on laptop; the new phone line; Devices column moves out | Browser check at both sizes against the dev copy |
| 3 | **Person page, Listening** (§5.2, §5.3): round ‹ header, tabs in the URL (router gains the tab segment), Devices tab = today's page, range chips, the four blocks; album music-director ids (`a.musicIds`, §5.3.1) | Page-logic tests for counting and wording; browser check at both sizes |
| 4 | **History and Favorites tabs** (§5.4, §5.5) | Page-logic tests for weeks; browser check, a removed device's label shown, both languages in one list |
| 5 | **Removed people** (§5.6): every removed person listed, read-only tabs, Delete data with confirm; `removePerson` also clears Recent and Daily Mix | Browser loop: remove → listed → delete → gone |
| 6 | **Docs:** this file's status and build notes; `sharing-and-profiles.md` §3 and §10 (ranges 7/30/90, no privacy line, no Everyone view, delete); ADR-032 (admin reads are a separate read-only path; deleted data lingers in the git backup; no privacy line); ADR-026 (the admin view is a second all-languages exception beside History) | Docs match what was built |

Slices 2–5 depend on 1.

## 10. Risks

| Risk | Impact | Mitigation |
| ---- | ------ | ---------- |
| A missed owner check on a new route | A listener reads someone's History | All routes under `/api/admin/` (one prefix check); a `403` test per route |
| Loosening `of()` for removed people | Writes could target a removed person | Not done: a separate read-only path (§3) |
| Deleting a live person by mistake | Data lost while they still use Muzic | Delete only for removed listeners; confirm; logged with counts |
| A foreign key missed in the delete | Delete fails and rolls back, for example for anyone who paired a TV once Phase 5 is live | Every table that references `people` or `devices` is in §4.3's order (checked against the schema: `plays`, `favorites`, `recent_queues`, `daily_mixes`, `invites`, `pair_codes` ×2, `devices`); a pair-code test |
| Admin counts drifting from History's | The same person looks different on two pages | One matching rule (catalog by key, then video), moods by time heard as History, a test comparing the two (§8) |
| Deleted data still in the git backup | Not truly gone | Accepted by the owner (§4.3) |
| Admin totals differ from what the person sees | Confusion | Same matching rules as History (catalog match, songs gone hidden, local days); the admin view reads server rows only, so a song still in a device's outbox appears a little later |
| Large activity answers for heavy listeners | Slow person page on mobile data | ~60–80 KB compressed at 50 songs a day; fetched only on opening; cached per poll interval |
| Thin data for TV listening in SmartTube | Admin view understates TV use | Known limit; the TV WebView (Phase 5) is recorded |

## 11. Owner answers (2026-12-09)

| Question | Answer |
| -------- | ------ |
| Privacy line (toast, More, anywhere) | **None** anywhere in the app (§6) |
| "Everyone" view | **Not wanted** |
| Removed people dimmed at the end of People, Delete data on their Devices tab; deleted rows staying in the git backup's history | **Approved** (§5.6, §4.3) |
| Counts on screen | Say **songs**, never plays (§5) |
| Longest range | **90 days**, for Listening and History |
| Languages | The admin view is about the person: both languages together on every tab, an exception to ADR-026 (§5) |
| Favorites tab layout (§5.5) | Confirm in the dev build |

Settled earlier by the canvas review note: People grows into the admin view (no new page); tabs Listening · History ·
Favorites · Devices; owner only.

## 12. Gaps in the parent plan this covers

| Parent plan §10 said | This plan |
| -------------------- | --------- |
| Top songs, artists and moods over 7 / 30 / **365** days | 7 / 30 / 90: plays are kept 90 days (§5.3) |
| "Their History (the existing History page, for that person)" | A History tab that reads that person's server rows a week at a time back to 90 days; the owner's own History page is not reused (§5.4) |
| People list: devices, plays this week, last played song | Devices move to the Devices tab; the list shows This week (in songs), Last played, Last seen (§5.1) |
| "Everyone: total plays by day, most played songs across the family" | Dropped (owner) |
| "The owner can delete it outright from the same screen" (§6.3) | Delete data for removed listeners only, with the backup caveat (§4.3, §5.6) |
| Privacy principle: a line on the invite screen | Dropped (owner): no privacy line anywhere (§6) |
| (not covered) | A read-only admin store path so `of()` keeps refusing removed people (§3) |
| (not covered) | Plays from before profiles have no device; songs gone from the catalog are left out, as in History (§5) |

## 13. Review log

**Two agent reviews, 2026-12-09** (a plan/source review and a code check). Every point was checked against the code and
accepted.

1. **People counts could not follow the catalog rule (medium).** `recent` carried only timestamps, so the page could
   not leave out songs gone from the catalog, and the People row could disagree with the person's tabs. Fixed in
   §4.1: each recent play carries language, song key and video; `last` is the newest 10 so Last played can skip a
   missing song; a mixed-week test (§8).
2. **Delete missed `pair_codes` (high).** Both `pair_codes.device_id` and `pair_codes.approved_by` reference
   `devices`, and foreign keys are enforced, so deleting anyone who ever paired or approved a TV would roll back once
   Phase 5 is live. Fixed in §4.3: pair codes go before devices, in the same transaction; the delete order lists every
   referencing table (checked against the schema); a pair-code test.
3. **Local-backup retention was misstated (medium).** The server keeps the newest 14 daily files, not a 14-day window,
   and migration and restore copies are outside the rotation. Fixed in §4.3 with what actually happens per copy; no
   new expiry policy.
4. **Moods by count or by time (decision).** History weights moods by time heard. **Decided: time heard**, so one
   person's split matches on both pages (§5.3); a test compares them.
5. **Top artists definition.** Raw `composers` include singers on some sources, and a singer-composer would count
   twice. Fixed in §5.3.1: singers plus the album-level music director (the dashboard's half-the-songs rule), each
   artist once per play, joined by id.
6. **Smaller, all taken:** the empty-range state keeps the Favorites tile; tile and tab use one favorites rule;
   removed people listing (superseded by item 7); the wording test checks the view's own labels against a
   fixture catalog, not real song titles; §5.2 shows the real route form `#/<lang>/people/<id>[/<tab>]`; §4.4 notes
   the user store must be passed to `adminRequest`; `invites.used_device` named correctly in the delete order.

**Second round, 2026-12-09** (both reviewers found the same gap). Accepted.

7. **Removed people could become unreachable (medium).** Listing removed people only while they had plays or
   favorites meant someone with no favorites vanished from People when their plays aged out at 90 days, leaving their
   `people` and `devices` rows, and their Recent queues, with no way to reach Delete data. Recent rows never expire
   for a removed person (the cap runs only on their own new queue), so "the Daily Mix trim removes them" was true for
   Daily Mix only. Fixed both ways: every removed person stays listed until deleted (§4.1, §5.6), and removing a person
   now also deletes their Recent and Daily Mix rows, which only fed their own Home (§5.6). Tests for both (§8).
8. **Accepted as written:** Last played can show "—" while History shows songs, when all ten newest plays are songs
   gone from the catalog (very rare, stated in §4.1). On a one-song album any credited composer passes the
   half-the-songs rule, so a singer can be named music director; counting each artist once per play keeps the totals
   right.
