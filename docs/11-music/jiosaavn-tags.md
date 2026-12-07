# Music: Dance, Workout and Road trip from JioSaavn's editorial lists

Status: **built 2026-12-06** (user: "build this out fully"; list IDs picked by Claude at the user's request, recorded in
`jiosaavn-tags-lists.md`). ADR-019 amended. Build notes and first-refresh results: §12. Changes ADR-019 (JioSaavn becomes a tag source, not only a naming source: §7). Adds two engine tables, one
config section and one weekly-run step; adds three tiles to Home's All-time hits row. No YouTube quota, no playlist
published, no change to Claude's moods.

## 1. What the listener gets

Home's All-time hits row gains three tiles after the mood tiles:

```text
All-time hits  2005–2026
[Romantic] [Party] [Soulful] [Dance] [Workout] [Road trip]   ‹ ›
 └─ Claude's mood, top 50 ─┘ └──── JioSaavn tag, top 50 ────┘
```

- Each new tile is the **top 50 songs by views, all years**, among our songs that JioSaavn's editors put in that kind
  of list. It looks like the mood tiles beside it; the listener does not see two sources.
- One difference in what feeds them: mood tiles draw from mood-playlist songs, tag tiles from every song the dashboard
  plays, album-only songs included (§5.2). A Dance song can therefore be on no mood tile.
- A tile opens a song list like the other All-time tiles (small-thumbnail rows, hearts, ▶, Back to Home). Its title is
  "All-time hits · Dance"; its meta line is the song count and year span, as today.
- **Also in Moods (2026-12-06, `mood-corrections-and-tag-moods.md` B.3).** Home's Moods row shows the same three tags
  after its mood tiles: every tag song within the Moods years, most viewed first, no cap (like the mood tiles beside it;
  user 2026-12-06). It is its own
  list ("Moods · Dance", key `moodtag:<tag>`), apart from the All-time tile ("All-time hits · Dance", `tag:<tag>`). No
  minimum size: a tile shows whenever it has a song.
- **Nowhere else.** Song rows, the Mixer, Eras, album pages, Charts and the player never show "Dance",
  "Workout" or "Road trip". The Daily Mix is unchanged (user, 2026-12-06): its All-time pool stays the three mood
  lists.
- **Tag membership** (which songs carry a tag) changes only when tags refresh (the weekly run, or a manual
  `pnpm music tags`). **The tile's top 50 and its order** follow current views and which songs still play, so they can
  change between refreshes, like every other list.

## 2. Two kinds of label

| | Claude's mood | JioSaavn tag |
| --- | --- | --- |
| Per song | exactly one | none, one or several |
| Covers | every ranked song | ~50–220 songs per tag and language |
| Set by | Claude, once per song (ADR-023) | JioSaavn editors' lists, re-read weekly |
| Changes | only when re-tagged | songs join and leave weekly |
| Drives | mood playlists, Moods, Eras, New hits tiles, All-time mood tiles, Daily Mix | the three new All-time tiles only |

**Claude's mood stays one per song.** Mood playlists, the Moods/Eras rule (every mood-playlist song on exactly one
tile) and the Daily Mix pool all depend on it. A list of moods would put a song in two playlists and on two tiles, and
a "primary mood" would have to come back to undo that. The tags are a separate, overlapping layer beside it.

⚠ **Expect repeats with Party.** About 80% of Hindi Dance songs (64% Telugu) are Party songs. Dance is the narrower
pick of the two; repeats between the Party and Dance tiles are accepted.

## 3. Coverage (read-only check, 2026-12-06)

Our ranked songs (published catalog, New hits and album-only songs) found in JioSaavn's editorial lists. "Missing"
counts songs from films we hold whose song we don't have, the only ones a later YouTube backfill could add.

| Tag | Hindi matched | Telugu matched | Missing (Hindi / Telugu) |
| --- | --- | --- | --- |
| Dance | 223 | 224 | 5 / 15 |
| Workout | 87 | 51 | 2 / 3 |
| Road trip | 57 | 53 | 0 / 4 |

- Every tile reaches 50; Telugu Workout (51) and Road trip (53) only just, so they are the first to fall below 50 if
  lists go stale (§4.2).
- 70–90% of matches are by exact JioSaavn song ID, through the track lists we already store.
- Unmatched songs are mostly pre-2005 songs, non-film singles, remixes and lo-fi versions, and films outside our
  catalog.
- **Dropped from this plan:** Happy (Hindi lists are mostly festival greetings, Telugu has none) and Chill. Throwback
  was dropped earlier.
- ⚠ These counts come from the check's own matching, which was more permissive than the rules in §5.3 (no year window,
  no version rule). The shipped matcher reruns them (§10); expect them to fall slightly.

## 4. Sources

### 4.1 Config: lists chosen by ID

`config/music.yaml` gets a `tags` section: for each tag and language, the JioSaavn editorial playlist IDs to read.

```yaml
tags:
  lists:
    dance:
      hindi:  [ { id: "<listid>", name: "Dance Hits 2025" }, … ]
      telugu: [ … ]
    workout: { hindi: [ … ], telugu: [ … ] }
    road_trip: { hindi: [ … ], telugu: [ … ] }
```

- **Sources are chosen, songs are not.** The user approves the list IDs (as label channels are trusted by ID); songs
  come from whatever the editors put in those lists. Not hand curation.
- **Approval needs evidence.** Before the first run, the candidate command (below) produces a review table for each
  tag and language: list ID, title, editor, song count, songs we match, and that list's sample top matches. The user
  approves IDs from that table, not from the coverage totals. It is recorded in `docs/11-music/jiosaavn-tags-lists.md`.
- Keyword search finds noise (decade lists such as "80s Dance Dhamaaka", festival lists), so search is used only to
  propose candidates, never at run time.
- **Which lists (rule as of 2026-12-06, `mood-corrections-and-tag-moods.md` B.2):** editorial lists in the tag's
  language; evergreen lists feed All-time; JioSaavn's **year lists** ("Dance Hits 2023") are allowed for years in the
  Moods range (2020 to last year), where a finished year's list staying frozen is fine. `tag-candidates` searches each
  Moods year too and labels year lists ("year 2023, Moods range") instead of flagging them. Decade lists and lists
  built around one film or artist stay out.
- No tile size here. The page cuts to 50 with the constant the mood tiles already use (`ALL_TIME_PER_MOOD`), so the
  number is defined once.
- Validation: only the three tags; each list ID appears once per tag and language; the language must be configured.

### 4.2 Rotation

Editorial lists named for a year ("Dance Hits 2025") stop changing once the year ends, and lists can be retired.
Without rotation, tags drift towards older songs and the thinner tiles drop below 50.

- **Each January** the Moods range gains last year: look for that year's lists ("Dance Hits 2026") with the candidate
  command and add them the same way. Until then that year has fewer tag songs; nothing breaks.
- **Once a year**, after the new year's lists appear, and **whenever a tile has fewer than 50 songs or a tag is flagged
  stale** (§5.4), rerun the candidate command. The user approves the additions and removals; nothing is added
  automatically.
- Removing a list ID drops the songs only that list held, at the next refresh.

## 5. Weekly refresh

### 5.1 The step

A new step, `tags`, per language, right after the catalog step and **on the same terms**. The catalog is rebuilt even
after a halted run (budget, quota or credentials stop), because it reads only finished rankings
(`pipeline.ts`, `catalog()`), but not after a crash. `tags` does the same: it needs finished rankings and JioSaavn, and
no YouTube. Quota stops are common while sports holds its reserve; skipping tags on each one would make them go stale
for no reason. It reads JioSaavn only.

```text
for each tag:
  read every page of every configured list (playlist.getDetails)      ── JioSaavn
  if any page of any list fails or fails validation → keep the tag as it is, record a failed attempt, next tag
  match each song to the pool (§5.2) by the rules in §5.3
  write the tag's new membership in one transaction (§6), record a successful attempt
  report: lists read, songs matched, joined, left, missing (film ours, song not), skipped as ambiguous
```

- **New JioSaavn call.** `music/sources/jiosaavn.ts` has album details and album search, not playlist details. The
  build adds `playlist.getDetails` with a response schema and paging (page size and the total-count field are
  assumptions until checked against live responses), on the existing transport.
- Weekly only, inside `pnpm music weekly` (ADR-020); also runnable by hand (`pnpm music tags [--lang]`). It writes the
  engine database, so it runs under the music lock like the rest of the weekly run.
- **No YouTube.** Missing songs are only counted and logged (decision, 2026-12-06), for a possible later backfill
  under ADR-024.

### 5.2 Matching pool: the songs the dashboard shows

For each year, the **latest complete ranking, or the latest ranking when none is complete**: the same choice the
dashboard makes (`dashboard.ts`, `completeByYear.get(year) ?? latest`). Every song in those rankings counts, album-only
songs included. Matching against a newer, incomplete ranking would tag songs the listener cannot open and drop tags
from songs they still see.

### 5.3 Matching rules

A JioSaavn song is matched to at most one of our songs. Each rule is tried in order:

1. **By JioSaavn song ID**, only through track lists we accepted for that film (composer-verified, ADR-019) in that
   language. The ID gives the track; the track title gives our song. Reuse the artist credits code (`credits.ts`,
   `creditsIndex`): it already reads only accepted track lists (`verification IN ('composer_match','exact_year')`) and
   matches a track title to a song name. **Not** its `titleKeys` as they are: they drop a trailing "(…)" or "- …"
   qualifier, which rule 3 forbids for version qualifiers. Strip only non-version suffixes such as `(From "Film")`.
   Apply `music_aliases` only if a track title needs Claude's merged name. A track that maps to no song of ours is
   missing, not guessed.
2. **Else by film and song name**, only when the match is unambiguous:
   - The JioSaavn song's own `language` field must equal the tag's language. If it is missing or different, this rule
     is skipped (the song is counted as unmatched). A title without a language marker proves nothing about the
     recording's language. Rule 1 needs no such check: the track list it goes through is already scoped to the
     language.
   - The film is the JioSaavn album name, or the film named in a `Song (From "Film")` single.
   - It must match exactly one of our films in that language whose release year is within ±1 of JioSaavn's `year`.
     No such film, or more than one, means **skipped as ambiguous**.
   - Within that film, the normalized song name must match exactly one of our songs.
3. **Version qualifiers count.** A qualifier in the name ("Remix", "Reprise", "Unplugged", "Lo-fi", "Female",
   "Sad") must appear on both sides. `Song (Remix)` never matches our `Song`, and our `Song (Reprise)` (albums keep
   some alternate versions on purpose) matches only a JioSaavn `Song (Reprise)`. Language markers ("Hindi version",
   "Telugu") never match across languages (ADR-025). Removing qualifiers to find a match is not allowed.

The coverage check's matcher is reused where it agrees with these rules. Where it does not, these rules win.

### 5.4 Failure, staleness and partial reads

- **All or nothing per tag.** A tag's rows are replaced only when every page of every configured list for that tag
  and language has been read and validated. A failure on any page, a schema mismatch, or a list that comes back empty
  or **short** keeps the tag's previous rows unchanged and records a failed attempt. Short means that, after all
  pages, fewer songs were read than the list's reported total. Checked live at build (2026-12-06): all 15 configured
  lists read exactly their reported `list_count`, at page sizes 20 and 50. A shortfall of up to **2 songs**
  (`SHORT_READ_SLACK`) is still accepted, in case JioSaavn counts a song it no longer serves.
  Other tags in the same run go ahead.
- **Zero matches is not a failure.** When every configured list for a tag is read in full and none of them holds a
  song we have, the refresh succeeds and leaves the tag empty. Its tile is hidden. One list with no matches, beside
  others that have some, simply adds no songs.
- **Two separate warnings on Health:**
  - **Failing:** the latest attempt failed. `failing_since` holds the first failure after the last success. Retries
    don't add anything: two manual retries on the same day are one failing period, not two failed weeks.
  - **Stale:** judged by time, not by attempts. A tag is stale when `last_success_at` is more than **15 days** old
    (two missed weekly runs, plus a day; a starting value, not validated). This also catches the cases where the step
    never runs: a weekly run that keeps stopping before `tags`, or a scheduler that stopped. A configured tag that has
    never refreshed shows as **never refreshed**, not stale.
- The tile keeps showing its last good songs while failing or stale. JioSaavn has no official API (ADR-019): if it changes
  for good, the tiles freeze at their last good state until it is fixed.

## 6. Engine tables (schema v7)

Two new tables in `data/mediacenter.db`, written only by the `tags` step. Not `music_tags`, which holds Claude's
reading of each video title.

```sql
CREATE TABLE music_song_tags (
  language TEXT NOT NULL,
  tag TEXT NOT NULL,              -- dance | workout | road_trip
  song_key TEXT NOT NULL,         -- the catalog's full song key, `tmdbId|norm(song)` (songKeyOf), unchanged
  tmdb_id INTEGER NOT NULL,       -- copy of the key's film, for queries only
  video_id TEXT NOT NULL,         -- the song's video at refresh: fallback if the key changes, as favorites do
  source TEXT NOT NULL,           -- 'jiosaavn'
  source_refs_json TEXT NOT NULL, -- sorted list IDs and JioSaavn song IDs that put it here
  matched_by TEXT NOT NULL,       -- 'saavn_id' | 'film_song'
  first_seen_at TEXT NOT NULL,    -- kept while the song stays in the tag
  PRIMARY KEY (language, tag, song_key, source)
);

CREATE TABLE music_tag_refresh (
  language TEXT NOT NULL,
  tag TEXT NOT NULL,
  last_attempt_at TEXT NOT NULL,
  last_attempt_status TEXT NOT NULL, -- 'ok' | 'failed'
  last_attempt_note TEXT,            -- why it failed
  last_success_at TEXT,              -- null until the first successful refresh
  failing_since TEXT,                -- first failed attempt after the last success; null when the last attempt worked
  lists_read_json TEXT,              -- last successful read: JioSaavn song IDs per list
  summary_json TEXT,                 -- last success: matched, joined, left, missing, ambiguous
  PRIMARY KEY (language, tag)
);
```

- **Song identity.** `song_key` is the same full key favorites use. It is stored and sent unchanged and never
  re-prefixed with the film ID. A key can change between refreshes (a re-rank merges two song names), so `video_id` is
  kept as a fallback, the same way favorites keep one.
- **Every match is stored**, not just the top 50. The tile picks the top 50 by views when it is shown.
- **Writing a refresh** is a diff, not a wipe. Songs no longer matched are deleted. New songs are inserted with
  `first_seen_at` set to now. Continuing songs keep `first_seen_at` and have `video_id`, `source_refs_json` and
  `matched_by` updated only if they changed. The refresh row is updated in the same transaction.
- **Rerunning means no change.** A rerun with the same lists changes no membership rows. Only `music_tag_refresh`'s
  attempt and success timestamps move forward. That is why refresh time lives in that table, not on each song.
- `source` leaves room for other sources later. Claude's mood is **not** copied here: it stays in its own place and
  keeps driving the playlists.

## 7. Dashboard

- **Server:** `/api/data` sends each language's tag membership: per tag, each song's key as stored and its video ID.
  It reads both tables on the dashboard's existing connection.
- **Migration first.** The dashboard opens the database through the engine store, which refuses an older schema. Run
  `pnpm migrate` (with its backup) before restarting the dashboard on the new build. Until then, `/api/data` fails as
  it does for any schema bump. There is no "no table, no tags" mode.
- **Page:** a new `homeData` kind, `tag:<tag>`, resolves each entry against all playable songs (album-only included),
  by key and else by video ID, as the Daily Mix and favorites do. It removes duplicate videos, sorts by views and keeps the top 50. The All-time row lists the three tag tiles after the
  mood tiles; a tile with no songs is hidden. Tile colours: one fixed colour per tag, chosen at build to sit apart from
  the mood colours.
- Remote, phone layers, ▶ on a tile and Back to Home work as for the other Home tiles (no new navigation).
- **Health** gets one line per language and tag: last successful refresh, songs, joined/left at that refresh, missing,
  ambiguous, and **not found** (stored entries that resolve by neither key nor video; they wait for the next refresh). Plus **failing** (since when, and why), **stale** or **never refreshed** when they apply (§5.4). Stale is
  worked out when the page is built, from `last_success_at` and the current time, so it shows even when no run has
  happened.

## 8. Decisions

- **Decided (user, 2026-12-06):** three tags (Dance, Workout, Road trip) from JioSaavn editorial lists; matched only
  against our ranked songs; refreshed in the weekly run, never daily; shown only as three All-time hits tiles; not
  shown as labels on song lists; Daily Mix unchanged; dashboard only, never published to YouTube.
- **ADR change to record before build:** ADR-019 says JioSaavn supplies track lists "for naming only". New text:
  JioSaavn also supplies tags from configured editorial lists the user approves by ID; tags choose which songs are in a
  list, YouTube views still decide the order; no ranking from JioSaavn play counts. CLAUDE.md's music line changes to
  match.
- **Proposed in this revision (for the user's review):** matching rules §5.3 (unambiguous only, ±1 year, version
  qualifiers kept, the JioSaavn song's own language required for name matches); all-or-nothing refresh per tag §5.4;
  failing and stale as separate warnings, stale after 15 days without a successful refresh; the step runs after a
  halted run, as the catalog does §5.1; a video ID fallback per tagged song §6; yearly rotation of list IDs §4.2.
- **Open for review:**
  1. The list IDs per tag and language, approved from the candidate table (§4.1) before the first run.
  2. Whether a tile with very few songs (say under 10) should be hidden like an empty one. Proposed: show it.
- **Decided at build:** tile colours (§7).
- **Separate decision, not part of this plan:** stop publishing music to YouTube altogether (user, 2026-12-06: "my app
  replaces youtube for me"). Changes ADR-018 and the weekly run's publish step; recorded as an open decision.

## 9. Build

1. ADR-019 amendment and CLAUDE.md line (§8).
2. `playlist.getDetails` in `music/sources/jiosaavn.ts`: schema, paging, and the total-count check, measured against
   live responses (§5.4). Also check how often songs carry `language` (§5.3).
3. Config schema and validation for `tags` (`engine/src/music/config.ts`); the candidate command and its review
   table; the user approves list IDs (`jiosaavn-tags-lists.md`).
4. Schema v7 migration (`engine/src/store.ts`): `music_song_tags`, `music_tag_refresh`. Run `pnpm migrate` once (with
   its backup) before the dashboard restarts.
5. Matching and refresh (`engine/src/music/tags-saavn.ts` or similar): the shown-rankings pool (§5.2), rules (§5.3),
   all-or-nothing diff write (§5.4, §6); the `tags` step in `pipeline.ts` after `catalog`; `pnpm music tags`.
6. Dashboard: tags in `/api/data` (`dashboard.ts`), `tag:` tiles in the All-time row and Health lines
   (`dashboard.html`).
7. Docs: `dashboard-home.md` §4 (All-time hits row) and §13, `plan.md` (weekly steps), `06-data-model.md`.

## 10. Tests

- **Matching:** by JioSaavn ID through an accepted track list; a track titled `Song (Remix)` doesn't map to our
  `Song`, while `Song (From "Film")` does; an ID in a track list we did not accept doesn't match;
  by film plus song name; a `Song (From "Film")` single; two films with the same name (different years, or both within
  ±1) are skipped as ambiguous; `Song (Remix)` doesn't match `Song`, and our `Song (Reprise)` matches only `Song
  (Reprise)`; another language's version and a pre-2005 song don't match; a wrong-language recording with **no
  language marker in its title** but matching film, year and name doesn't match; a song with no `language` field is
  not name-matched, but still matches by ID through an accepted track list; a song in two lists is stored once with both
  refs.
- **Pool:** a year whose latest ranking is incomplete matches against its latest complete ranking; a year with only an
  incomplete ranking uses it.
- **Refresh:** a song joins and a song leaves between two runs, and a continuing song keeps `first_seen_at`; a failure
  on page 2 of one list keeps that tag's previous rows while other tags refresh; an empty or short-read list keeps the
  tag; zero matches across all of a tag's lists empties the tag and records success, while one zero-match list beside
  matching ones leaves the others' songs; a removed list ID drops only its songs; rerunning the same week changes no
  membership rows, only the refresh timestamps.
- **Pipeline:** after a quota stop earlier in the weekly run, `tags` still runs after the catalog; after a crash it
  doesn't.
- **Warnings:** a failed attempt sets failing, and the next success clears it; two failed manual retries on the same
  day keep one `failing_since`; with no attempt at all (skipped runs), a tag becomes stale 15 days after its last
  success; a configured tag with no success shows never refreshed.
- **Config:** unknown tag, unknown language and duplicate list ID are refused.
- **Dashboard:** top 50 by views; album-only songs included; duplicate videos once; keys resolve as stored (no double
  film prefix); an entry whose key changed resolves by its video ID; an entry that resolves by neither is counted as
  not found on Health; a tag with no rows hides its tile; the Daily Mix pool is unchanged.

## 11. Acceptance checks (Hindi and Telugu, 1440 px and 390 px)

- First refresh's matched counts are reported next to the coverage check's (§3). Any tag that drops by more than 10%,
  or any tile under 50, is reviewed with the user before the tiles are called done.
- All-time hits shows Romantic, Party, Soulful, Dance, Workout, Road trip; ‹ › appear while the row overflows.
- Each new tile opens 50 songs (or all it has), ordered by views, with hearts; ▶ plays it; Back returns to Home.
- No song row, Mixer chip, album page or player shows Dance, Workout or Road trip.
- A second refresh with no list change changes no membership rows. Health shows the last successful refresh and the
  joined/left counts per tag.
- The weekly run uses no extra YouTube units.

## 12. Build notes (2026-12-06)

- **Code:** `engine/src/music/tags-saavn.ts` (pool, matcher, all-or-nothing refresh, diff write, warnings, candidate
  table); `sources/jiosaavn.ts` gains `fetchPlaylist` (pages of 50 until `list_count`) and `searchPlaylists`;
  `config.ts` validates `tags.lists`; schema **v7** in `store.ts`; `shownRankings` in `music/store.ts` is now the one
  per-year choice for both the dashboard and the pool (§5.2); the `tags` step runs in `weekly` after the catalog, on
  its terms (after a budget/quota/credentials halt yes, after a crash no); a failed tag degrades the run (exit 3).
- **Commands:** `pnpm music tags [--lang]` (music lock, recorded as a `tags` music run) and
  `pnpm music tag-candidates --lang` (read-only review table).
- **Live checks (step 2):** paging is `p` (1-based) and `n`; `list_count` is the total and was exact for every list;
  editorial lists are owned by user `phulki_user` (search shows "JioSaavn Editor"); **every** song read carried
  `language` (582 of 582), so rule 2's language requirement costs nothing today.
- **Migration:** `pnpm migrate` ran v6 → v7 on 2026-12-06 (backup `data/backups/sportscenter-v6-2026-12-07T005533448Z.db`);
  the dashboard was restarted on the new build.
- **First refresh vs the coverage check (§3, §11):**

  | Tag | Hindi (check → shipped) | Telugu (check → shipped) |
  | --- | --- | --- |
  | Dance | 223 → 72 | 224 → 71 |
  | Workout | 87 → 72 | 51 → 50 |
  | Road trip | 57 → 53 | 53 → 50 |

  The drop is mostly by design, not the matcher: the coverage check read **every** editorial list search found
  (Dance: 20 Hindi and 18 Telugu lists, most of them year lists such as "Dance Hits 2016"); the shipped config reads
  2–3 evergreen lists per tag. Where the lists are the same (Workout, Road trip) the stricter rules cost 1–15 songs.
  Every tile still opens 50. ⚠ Telugu Workout and Road trip sit at exactly 50: the first tiles to fall below if a list
  shrinks (§4.2 rotation).
- **Match quality:** about 85% of tagged songs match by JioSaavn ID (Hindi 166 of 197, Telugu 149 of 171); the rest by
  film and song name. Spot-checked samples were all correct.
- **Rerun:** a second refresh with the same lists changed no membership row (verified live).
- **Acceptance (1440 px and 390 px, Hindi and Telugu):** the All-time row shows Party, Romantic, Soulful, Dance,
  Workout, Road trip with ‹ ›; each tag tile opens 50 songs by views with hearts; Back returns to Home; Health's
  **Tag lists** card shows every line OK. No song row, Mixer chip, album page or player shows a tag (no code reads tags
  outside `homeData`).
- **Not done here:** the tiny-tile question (§8 open item 2) stays open; the tile is shown at any size above zero.
