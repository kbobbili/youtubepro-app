# Music: correcting a song's mood, and Dance, Workout and Road trip in the Moods row

Status: **built 2026-12-06** (build notes at the end). Approved 2026-12-06 (user: "make the Mood clickable and changeable in the app"; "add the dance, workout,
roadtrip playlists into the Moods section of the home page too"; "don't mind about road trip having less songs").
Storage revised after reviews by Claude and Codex on 2026-12-06: corrections live in the dashboard's `data/prod/user.db`
beside favorites, not in the engine database (the user had first agreed "separate table in the engine database"; the
user then approved the reviewers' recommendation). Not built: the user implements after reviewing this plan (a first
attempt by Claude on 2026-12-06 was reverted at the user's request, engine database back at v7). Changes ADR-019 ("No
hand curation") for part A; changes `jiosaavn-tags.md` §1 ("Nowhere else") and its list-picking rule for part B; settles
three of the slots in `dashboard-home.md` §8 (mood rooms). Keeps the Home-page decision that the engine database is
read-only to the dashboard. Decision entry in `docs/07-decisions.md`.

Two independent parts; either can ship first.

| Part | Listener sees | Engine change | Storage |
| --- | --- | --- | --- |
| A. Mood corrections | The mood on a song can be changed to Party, Romantic or Soulful | Corrections applied wherever moods are read (one helper in `buildCatalog`) | New table in `data/prod/user.db` (user schema v2) |
| B. Tags in Moods | Dance, Workout and Road trip tiles in Home's Moods row | More approved JioSaavn lists | None new (`music_song_tags` already holds tag songs) |

## Why

- **Claude's moods are right about 9 times in 10, not always.** Opus gives the same mood on a re-run 89% of the time
  (ADR-023). Against JioSaavn's Romance and Party/Dance lists, Claude disagrees on 10% of Hindi songs (30 of 303) and
  19% of Telugu songs (72 of 374) (survey 2026-12-06). Many of these are fair either way: a romantic song you could
  also dance to. Some are plainly wrong. Example raised by the user: **Ganga Theme (Bhogi, Telugu 2026)** is tagged
  Romantic from both its lyric video and its audio upload; it belongs in Soulful.
- **JioSaavn can't fix this on its own.** Its mood lists cover 6% of Hindi and 9% of Telugu ranked songs, so it can
  point to mistakes but can't find most of them. The listener hearing the song is the one who can.
- **The tag tiles are thin in the Moods range.** Moods covers 2020–2025 today. Tag songs from those years: Dance 16
  Hindi / 39 Telugu, Workout 34 / 16, Road trip 13 / 29. The approved lists are evergreen "best of" lists, and they
  lean older.

## A. Mood corrections

### A.1 What the listener does

- **Laptop and monitor:** the mood in a song row (the coloured dot and name) becomes a button. It opens a small menu:
  Party, Romantic, Soulful. The current mood is checked. After a correction, the menu also offers **Claude's choice
  (<published mood>)**, which removes the correction. The label always names a published mood: a song Claude tagged
  Feel-good reads "Claude's choice (Soulful)", never "Feel-good".
- **Phone:** the same choices in the row's ⋯ menu, under Mood.
- **Remote:** ⋯ on the focused row, then Mood (`dashboard-remote.md`). No new key.
- **Now playing:** the mood shown in the player opens the same menu, so a song can be fixed while it plays.
- No helper text, no confirmation dialog (memory: no explainer text in the UI). The change shows as soon as the server
  confirms it (A.6) and is undone the same way.
- A corrected song looks like any other song. No badge: the listener knows what they changed, and Health counts it
  (A.7).

### A.2 What a correction changes

A correction sets the song's **published mood** (Party, Romantic or Soulful), the one every list uses. It does not
change the song's tagged mood. Claude's tag is kept, so "Claude's choice" can restore it, and so Health can count how
often Claude was overruled.

```text
Claude's tag (engine DB, per video, majority per song) ──► published mood ──► every list
                                                                ▲
                  your correction (user.db, per song) ──────────┘  wins when present
```

Moving Ganga Theme to Soulful:

- **Dashboard, immediately:** it leaves every Romantic list (New hits × Romantic, Moods, Eras, All-time hits, Mixer,
  album and artist pages filtered by mood, favorites by mood) and joins the matching Soulful ones.
- **YouTube playlists and `data/music-catalog.json`: unchanged.** The weekly run doesn't read `user.db`. Publishing
  the catalog to YouTube is deferred today (`pipeline.ts`) and may stop for good (open decision), so nothing is lost.
  If publishing comes back, the weekly run opens `user.db` read-only and passes its corrections to the same helper
  (A.5); that is decided then, not built now.
- **Never changes:** which songs are in the catalog, their order (views), This Year membership, the Daily Mix pools'
  size, favorites.

A correction can only change a mood. It cannot add a song, remove a song or reorder one. That is the boundary that
keeps this a correction and not curation.

### A.3 Rules

- **Keyed by song, not video.** Stored as `tmdb_id` + `song_key`, like favorites, so it covers the lyric video, the
  audio and every later upload of the same song. `video_id` is the fallback when a merge renames the song.
- **Kept matched, as favorites are (`UserStore.reconcile`).** On every data load, before corrections are applied,
  corrections are reconciled against today's playable songs (the same list favorites use):
  - key still matches → the row takes the song's current `video_id` (so a later video replacement still matches);
  - key gone but `video_id` matches a song → the row **moves** to that song's key (the old-key row is gone, so a
    later reset by the new key can't leave a stale correction behind);
  - two corrections end up on the same song (a merge) → **the most recent `corrected_at` wins**, the other row is
    deleted;
  - matches neither → stays stored, unused. If the song comes back, the correction applies again.
- **Removal is by the song as the page knows it now.** Because reconcile runs before the page gets its data, the key
  the page sends is always the stored key. DELETE also removes any row whose `video_id` matches, as a belt-and-braces
  guard.
- **Survives re-tagging.** A new prompt version, a model change or a re-curation never touches `user.db`.
- **Feel-good:** Claude's fourth mood is published as Soulful (ADR-022). Corrections choose among the three published
  moods only. A song Claude tagged Feel-good shows Soulful and can be moved to Party or Romantic.
- **Same choice as Claude's:** choosing the published mood Claude's tag maps to stores nothing and removes any
  correction. If a later re-tag makes Claude agree with a stored correction, the row stays (harmless) and Health
  doesn't count it as an overrule.

### A.4 Storage (decided: `data/prod/user.db`)

One new table in the dashboard's own store, user schema v2 (`USER_MIGRATIONS` in `user-store.ts`), beside favorites:

```sql
CREATE TABLE mood_corrections (
  language TEXT NOT NULL,
  tmdb_id INTEGER NOT NULL,
  song_key TEXT NOT NULL,      -- tmdbId|norm(song), as favorites
  video_id TEXT NOT NULL,      -- fallback match when a merge renames the song
  mood TEXT NOT NULL,          -- published mood: party, romantic or soulful
  corrected_at TEXT NOT NULL,
  PRIMARY KEY (language, tmdb_id, song_key)
);
CREATE INDEX mood_corrections_video ON mood_corrections (language, video_id);
```

**Migration and the engine.** The engine schema stays at v7, so no `pnpm migrate` is needed and scheduled engine runs
are unaffected (they refuse to start only when the *engine* database is behind). `user.db` migrates itself when the
dashboard server opens it. One fix comes with this change: today the server takes its start-up backup **after**
migrating, so the move to v2 would have no copy of the v1 file. The store must back up before applying any pending
migration (`user-v<from>-<time>.db`, outside the 14 daily copies), and a failed pre-migration backup stops the
migration (the server starts with corrections and favorites off, as it does when `user.db` won't open) rather than
migrating unprotected.

Why `user.db`, not the engine database:

- **It is listener data that can't be rebuilt**, which is exactly what `user.db` is for (`dashboard-home.md` §6.3).
- **The engine database stays read-only to the dashboard** (Home-page decision, `07-decisions.md`). No second writer
  outside the engine lock, so `pnpm migrate`'s "no concurrent writer" assumption still holds.
- **Backups are already there:** `user.db` is copied with `VACUUM INTO` at server start and before the first write of
  each day, 14 kept. Restoring is copying a backup over `data/prod/user.db` with the server stopped. Backups are
  best-effort: a failed backup is logged and writes carry on. So a correction is safe once the **next successful
  backup** has run; corrections made since the last successful backup could be lost if `user.db` itself is lost.
  The same holds for favorites today.
- **The weekly run doesn't need it today** (A.2).

Why not overwrite `music_tags.mood`: a re-tag would overwrite the fix, every new upload would get Claude's mood
again, finished years keep the mood saved in their ranking snapshot until re-ranked, and Claude's answer, which
"Claude's choice" restores, would be lost.

**A write can fail.** `user.db` has one writer (the dashboard server) and a 5-second busy timeout, so a lock is
unlikely, but any failed write (busy, disk, a bad request) returns an error and the page shows the correction as not
saved (A.6). It never pretends.

### A.5 One place applies corrections

Every published mood the dashboard sends comes from one helper, `correctedMood(song, corrections)`. Today the mood is
mapped in more than one place, and each must use it:

- `buildCatalog` (`rank.ts`): `CatalogInput.corrections` (optional; the weekly run passes none for now). A corrected
  song joins its corrected mood playlist and This Year songs carry the corrected mood. Catalog songs gain `playlist`.
- The dashboard's per-year songs (`dashboard.ts`, which already sets `playlist` from `cfg.moods`).
- Every other song list the dashboard sends: New albums songs, tag lists, artist lists. Either they set `playlist`
  through the helper, or the page joins them to the year songs by key (as it does for credits).

The page already prefers `s.playlist` (`dashboard.html` `norm`). The test is not "it should follow": a test asserts
that a corrected song has the corrected mood in **every** song array the server sends.

### A.6 HTTP, the browser and failures

**HTTP.** `POST /api/mood` `{language, tmdbId, songKey, videoId, mood}` sets a correction; `DELETE /api/mood`
`{language, tmdbId, songKey, videoId}` removes one. The page sends DELETE when the chosen mood is Claude's own.
Both use the same checks as `/api/favorites`: JSON only, an allowed Origin, configured language, valid IDs, a mood
from the published set. The reply carries the song's new effective mood and whether it is corrected.

**The browser's song model.** `norm()` keeps only the effective mood today, which can't tell "Claude said Soulful"
from "you said Soulful". Each song gains:

- `mood`: the effective published mood (as now);
- `claudeMood`: the published mood Claude's tag maps to;
- `corrected`: true when a correction applies.

The menu checks `mood`, offers "Claude's choice (`claudeMood`)" only when `corrected`.

**Immediate update, playback untouched.** Changing a song's mood field is not enough: the page builds its mood lists
from the server's playlist membership (`derive`), so a Romantic song stays in the Romantic list until new data
arrives. On a successful reply the page does two things:

1. **Local move, at once.** It updates the song in place, matched by `songKey` (falling back to `videoId`), wherever
   it is held: the song index, the year songs and the songs in the playback queue. If the song is in a mood
   playlist, it moves from the old mood list to the new one, in that list's order (year, then views). Everything
   built from those lists follows on the re-render: New hits × mood, Moods, Eras, All-time top 50s (recomputed from
   the list, so the song can enter or push out a top-50 entry), favorites by mood, and tile counts.
2. **Authoritative reload.** It then calls `load()`. The server's answer replaces the local move, and they agree.

The queue is never rebuilt and playback is never interrupted. A song that now falls outside a filtered list the
queue came from keeps playing and stays in the queue (as the one-minute refresh already does, "the queue and
playback are left alone").

**Stale refreshes can't undo it.** The one-minute poll can be in flight while a correction is saved, and its older
data would put the song back. So a successful write **invalidates every load started before it** (it advances the
same counter `load()` checks, `loadSeq`), and any such response is dropped. Loads started after the reply see the
committed write. **One write per song at a time:** while a song's correction is in flight, its mood control is
disabled; a second choice is possible once the first reply is in.

**Failure.** No optimistic change: the menu shows the new mood only after the server confirms. On an error the mood
stays as it was and the menu shows a short "Not saved" state on the control itself (no dialog, no explainer text).

### A.7 Health

- **Health → Moods card:** corrections per language and direction, Claude's mood → yours ("Romantic → Soulful: 4"),
  counting only rows that differ from Claude's current tag; and the latest ten with their dates. Pipeline terms are
  fine on Health.

### A.8 Out of scope (could follow)

- **Corrections on YouTube:** only if catalog publishing resumes (A.2).
- **A JioSaavn review list on Health:** songs where an editor's Romance or Party list disagrees with the published
  mood, most viewed first, as a place to start looking. Needs nothing new beyond the survey's matching.
- **Splitting Feel-good out of Soulful** (ADR-022). The user notes Soulful has become "a mix of happy or emotional
  songs". That is the Feel-good merge, a separate decision.
- **Corrections feeding back into Claude** (for example as examples in the mood prompt). Not proposed.

## B. Dance, Workout and Road trip in the Moods row

### B.1 Storage: nothing new

Tag songs are already stored. The weekly `tags` step (and `pnpm music tags`) reads every approved list, matches its
songs to the catalog, and saves the matches in `music_song_tags`, with refresh status in `music_tag_refresh`
(`jiosaavn-tags.md` §5–6). A tag is all-time. The Moods row only shows the slice within its years, cut at display time.

Bringing in more lists is therefore a **config change** (`tags.lists` in `config/music.yaml`) plus one refresh.

### B.2 More lists: year lists for the Moods range

The shipped rule skipped year lists ("Dance Hits 2023") because they stop changing when the year ends. **New rule:**
JioSaavn's own year lists are allowed for years inside the Moods range (2020 to last year). A finished year's list
staying frozen is fine. Evergreen lists stay for All-time hits.

Dance year lists already found (editorial, in `jiosaavn-tags-lists.md`; "ours" = matched songs on 2026-12-06):

| Year | Hindi | Ours | Telugu | Ours |
| --- | --- | --- | --- | --- |
| 2020 | 812489909 Dance Hits 2020 | 11 | not found yet | |
| 2021 | 944760511 Dance Hits 2021 | 9 | 946119477 Dance Hits 2021 | 10 |
| 2022 | 1065031646 Dance Hits 2022 | 7 | 1065197945 Dance Hits 2022 | 12 |
| 2023 | not found yet | | 1181117448 Dance Hits 2023 | 11 |
| 2024 | 1219706999 Dance Hits 2024 | 12 | 1219777906 Dance Hits 2024 | 11 |
| 2025 | 1265128038 Dance Hits 2025 | 12 | 1265173250 Dance Hits 2025 | 8 |

Workout and Road trip: no year lists turned up in the first search. The build extends `pnpm music tag-candidates`
to search year terms ("workout 2023", "road trip hits 2024", "gym 2022", and "<year> dance" for the gaps above).
Editorial lists for years in the Moods range are proposed. Year lists are no longer flagged as a reason to skip,
only labelled.

**Who picks (decided):** as before, Claude picks by the rules above and records the picks with their candidate tables
in `jiosaavn-tags-lists.md`. The user can swap any ID.

**Each January:** the Moods range gains last year. The new year's lists (for example "Dance Hits 2026") are looked for
with `tag-candidates` in January and added the same way. Until then that year simply has fewer tag songs; nothing
breaks.

**Road trip stays small (decided, user: "don't mind about road trip having less songs").** A wide search on
2026-12-06 (114 Hindi and 58 Telugu editorial lists) found few lists actually about travel. The real ones are added:
Hum Tum Aur Longdrives, Haaye Honeymoon, Car Mein Bass Baja, Baarish Aur Longdrive, Solo Safarnama (Hindi), and Hit
the Road and Travel Cheddam (Telugu). General hit lists that search also returns ("Chartbusters 2024") are not used.
They would make Road trip mean "hits".

### B.3 The tiles

```text
Moods  2020–2025
[Party] [Romantic] [Soulful] [Dance] [Workout] [Road trip]   ‹ ›
 └── Claude's mood ───────┘ └──── JioSaavn tag ───────────┘
```

- Three tiles after the mood tiles, filling three of the slots the row reserves for mood rooms (`dashboard-home.md`
  §4 row 4, §8).
- **Own list key:** `moodtag:<tag>` in `homeData`, distinct from the All-time `tag:<tag>`, so the two tiles open
  different lists and the recipe, back navigation and resume tell them apart.
- **Contents:** the tag's songs whose film year is in the Moods range, filtered by year **first**, then most viewed
  first, every song (no cap, like the mood tiles beside it; the top-50 cut was removed after build, user 2026-12-06).
  (Filtering the All-time top 50 instead would drop eligible songs.) Title "Moods · Dance"; meta line
  is the song count and years.
- Colours, names and order as the All-time tag tiles.
- Mood corrections don't affect tags. A song can be Soulful and on the Dance tile.

**Smallest tile (decided):** no minimum. A Moods tag tile shows whenever it has a song, as the All-time tag tiles do.
Hindi Road trip will be around 20 songs.

### B.4 Docs this changes

- `jiosaavn-tags.md` §1 "Nowhere else" → tags also appear in Moods; §4 list rule → year lists allowed in the Moods
  range, looked for each January.
- `dashboard-home.md` §4 row 4 (Moods) and §8 (mood rooms: Dance, Workout and Road trip fill three slots).
- `home-moods-eras.md`: Moods row contents.

## Build order and checks

1. **A, store:** backup before a pending user migration (A.4), user schema v2 (`mood_corrections`), set/remove/list
   and `reconcileCorrections` in `user-store.ts`. Tests: a v1 file migrates to v2 with a v1 backup written first and
   its favorites intact; a failed pre-migration backup leaves the file at v1; set, reset by Claude's own mood, rename → reset (no stale row), rename → video replacement (still matches),
   merge of two corrected songs (latest wins), a song that leaves and returns.
2. **A, catalog:** `correctedMood`, `CatalogInput.corrections`, every dashboard song list through the helper. Tests:
   a correction moves a song between mood playlists and This Year shows it; no corrections leaves every mood as
   tagged; a corrected song has the corrected mood in every song array the server sends; Feel-good maps to Soulful.
3. **A, dashboard:** `/api/mood` (with the favorites write checks and their tests), `claudeMood` and `corrected` in
   the song model, the local move plus reload, the stale-load guard and one write per song, "Not saved" on failure,
   the mood menu on desktop rows, the phone ⋯ menu, the remote and Now playing. Health card. Tests: a Romantic song
   corrected to Soulful leaves the Romantic lists and joins the Soulful ones at once, tile counts and All-time
   top-50 membership included, with the queue unchanged; a poll started before the write and finishing after it is
   dropped and the song stays Soulful.
4. **A, first real correction:** Ganga Theme (Bhogi, Telugu) → Soulful while it plays. Check it in New hits ×
   Soulful, out of Romantic, the player and queue unchanged, still Soulful after a reload and a server restart.
5. **B, lists:** extend `tag-candidates`, pick year lists, update `config/music.yaml` and `jiosaavn-tags-lists.md`,
   run `pnpm music tags`, record the new counts in range.
6. **B, tiles:** `moodtag:<tag>` lists and tiles. Browser check at 1440 px and 390 px, both languages: the Moods and
   All-time Dance tiles open different lists.
7. **Docs:** ADR-019 amendment (owner mood corrections in the dashboard; no hand curation otherwise), the decision
   entry resolved, `CLAUDE.md` music line, `dashboard-home.md` §6.3 (`user.db` also holds corrections), the docs in
   B.4.

Verification for both: `pnpm typecheck`, the full vitest suite, a rerun of `pnpm music tags` that changes nothing,
and the dashboard restarted on the new build.

## Build notes (2026-12-06)

- **Store:** `user-store.ts` user schema v2 (`mood_corrections`), `setCorrection` / `removeCorrection` (key, plus any
  row with the video) / `corrections` / `reconcileCorrections`. A file with data that needs a migration is copied to
  `data/prod/backups/user-v<from>-<time>.db` first; a failed copy throws, the file stays as it was, and the server starts
  with favorites, corrections and the Daily Mix off. On this machine the restart wrote `user-v1-20261207T032450.db`.
- **One helper:** `correctedMood(song, moods, corrections)` in `rank.ts` (key first, then video; a correction naming
  an unpublished mood is ignored). `buildCatalog` takes optional `corrections` per language; catalog songs gain
  `playlist` (the published mood, corrected when the dashboard passes corrections; the weekly run passes none, so
  `music-catalog.json` gains only the field). `dashboardData` takes a `corrections(language, playable)` callback: the
  server reconciles against the shown songs, then every year song gets `playlist`, `claudeMood` and `corrected`, and the
  catalog collections are built with the same corrections. Tags, New albums, New hits and Trending send keys or videos
  only; the page joins them to the year songs. A test walks the whole payload to prove it.
- **HTTP:** `checkMoodWrite` = the favorites checks plus a published mood for POST. The server keeps Claude's mood per
  song from the latest `/api/data`, so a POST naming it deletes the correction. Reply: `{ mood, corrected }`.
- **Page:** `norm()` adds `claudeMood` and `corrected`. Mood cells (Years, Search, mixed-mood lists, Charts, the queue
  list) are buttons that open the mood menu; ⋯ gains a "Mood" entry (phone, remote, the portrait player's ⋯); Now
  playing's mood chip (side column, from 1600 px) opens it too. On success: `loadGate.written()` drops older loads,
  `moveMood` moves the song in the received data (year songs and collections, in year-then-views order), the page
  re-derives, patches the queue's song objects in place, redraws, then calls `load()`. `loadGate` and `moveMood` sit in
  a marked block that `engine/test/music-mood-page.test.ts` runs on its own. One write per song (controls disabled);
  a failure shows "Not saved" on the control and in the open menu for 4 s.
- **Fix found in the browser check:** the row-wide play target covered the new mood button; it now sits above it like
  the heart and ⋯.
- **Health → Moods:** stored count, Claude → yours per language (only where they differ now), songs not shown now,
  and the latest ten.
- **Lists (B.2):** `tag-candidates` searches each Moods year ("dance hits 2023", "2023 dance", "workout 2023",
  "gym 2023", "road trip hits 2023", "road trip 2023") and labels year lists. Picks are in `jiosaavn-tags-lists.md`.
  No Workout or Road trip year lists exist, no Telugu Dance 2020 list was found, and "Haaye Honeymoon" did not turn up
  in JioSaavn search, so six of the seven travel lists were added. "New Year Dance Dhamaka 2025" was left out: it is a
  party list of mostly older songs, not that year's dance hits.
- **Counts in the Moods range (2020–2025), before → after:** Hindi Dance 16 → 71, Workout 34 → 34, Road trip 13 → 18;
  Telugu Dance 39 → 75, Workout 16 → 16, Road trip 29 → 38. A second `pnpm music tags` changed nothing.
- **First correction:** Ganga Theme (Bhogi, Telugu) → Soulful, made while it played; it left New hits × Romantic
  (50 → 49) and the Romantic playlist (528 → 527) and joined Soulful (38 → 39, 294 → 295) at once, the queue and
  playback unchanged; still Soulful after a reload and a server restart; "Claude's choice (Romantic)" restored it, and a
  poll begun before that write and answering after it was dropped. It was then set back to Soulful.
- **Tests:** `engine/test/music-mood-corrections.test.ts` (store, migration backup, catalog, every song array, HTTP,
  restart) and `engine/test/music-mood-page.test.ts` (the local move against the server's own answer, New hits ×
  mood, the stale-load guard).
