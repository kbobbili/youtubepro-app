# Music — Plan

Curated Hindi and Telugu music-video playlists, generated from official label channels on
YouTube and played on the TV through SmartTube's pinned playlists. Governing decisions:
ADR-018 (Media Center scope), ADR-019 (catalog-first, sources), ADR-020 (weekly, not hourly).

**Status (2026-12-04):** prototype done for Hindi 2012 (§7). The test playlist
"Music TEST · Hindi 2012 · Top 100" is live in the user's account for review in SmartTube.
Phase 2 design accepted (§5, ADR-021); implementation runs one slice at a time (§5.9); Slices 1, 2, 4, 5 and 6
are done, Slice 3's code is done with the Hindi mirror partway, and Slice 8 (without publishing) is next. Tagging uses Haiku + Opus
(ADR-023). **YouTube publishing is deferred (user, 2026-12-04):** the song collections and catalog are built first
(Slices 6 and 8 without publishing); Slice 7 and the publishing part of Slice 8 wait for a YouTube quota increase. Feel-Good is merged into Soulful (user, 2026-12-04).

---

## 1. Goal and locked decisions

**Goal:** the SmartTube sidebar shows a small set of mood playlists per language that feel
hand-picked: good songs from 2005 to today, with the last 12 months refreshed every week.

| Decision | Choice |
|---|---|
| Playback surface | SmartTube on the Onn, the same as sports (no custom TV app) |
| Playlist layout | Mood playlists + one **This Year** (rolling last 12 months) per language |
| Size | About **100 songs per year per language** for past years (tunable per era). The last 12 months are uncapped, gated by a quality bar |
| Hand curation | None. The pipeline decides everything |
| Ranking signal | **YouTube views only**, compared within a release year |
| Film list | **TMDB** (films per language and year, with composer credits) |
| Release date and year | The **TMDB film release date** determines each song's release date and calendar year, including This Year eligibility and roll-over |
| Song lists per film | **JioSaavn** album track lists (unofficial), composer-verified; **Wikipedia** track listings as the fallback |
| Title matching, mood, duplicate names | **Claude** |
| Not used for ranking | JioSaavn play counts, Spotify (closed to new apps in 2026), Gaana (no API) |
| Schedule | **Weekly**, separate from the hourly sports chain (ADR-020) |

**Moods** (each song is published in exactly one): **Party, Romantic, Soulful.** Claude
still tags four moods; songs tagged Feel-Good (2 of 100 in the 2012 prototype) are published
in **Soulful** (user decision 2026-12-04). The merge is a config mapping
(`feel_good → soulful`), so it never requires re-tagging.
Standalone devotional releases, stage qawwali, jukeboxes and remixes are excluded; devotional songs from a film's
soundtrack are kept and lean Soulful (user 2026-12-05).

**Resulting sidebar** (per language, next to the sports playlists):

```text
Hindi:  This Year · Party · Romantic · Soulful
Telugu: This Year · Party · Romantic · Soulful
```

### Final playlists (estimate)

**Four playlists per language, eight in total.** Past years span 2005 to last year (21 years):
about 100 × 21 ≈ **2,100 songs per language**. Each song is in exactly one mood playlist. Mood
sizes below use the 2012 split (Party 39, Romantic 37, Soulful 22 + Feel-Good 2) and will shift
by era.

| Playlist (per language) | Songs | Contents |
|---|---|---|
| This Year | ~100–150 | Songs released in the last 12 months that pass threshold `T` |
| Party | ~820 | Party songs, 2005 → today |
| Romantic | ~780 | Romantic songs, 2005 → today |
| Soulful | ~500 | Soulful and feel-good songs, 2005 → today |

Both languages: about **4,400 songs in mood playlists plus about 250 in This Year**, so about
4,650 playlist additions. The largest playlist (~820) is far below YouTube's 5,000 limit.

A song in This Year also appears in its mood playlist. When its film release date reaches
12 months old it leaves This Year and stays in its mood playlist only if it makes the top 100
across its entire film-release year, including songs still inside the rolling window.

### Playlist order

- **Mood playlists: release year descending** (newest year at the top), and within one year by
  YouTube views, highest first. Scrolling down goes back in time one year at a time, starting
  with each year's biggest songs.
- **This Year: newest release first,** so each week's new songs appear at the top.
- SmartTube's shuffle gives variety when the order isn't wanted.

The reconciler inserts each video at its computed position, so this order holds whatever order
the years are curated in. **The backfill runs newest year first** (last year → 2005): each day's
additions go to the end of the playlist, the playlists are useful from day one, and no
`move` writes are needed. Roll-over and new songs insert at the top.

---

## 2. How it works

```text
 TMDB ────────────► 1. FILMS      films per language + year, with composer credits
 JioSaavn ────────► 2. TRACKS     album track list per film, composer-verified
 (Wikipedia) ─────►               fallback track listing when JioSaavn has none
 Label channels ──► 3. MIRROR     every official upload: title, date, views, duration, region
 (+ their playlists)              playlists reach videos past the 20,000-upload listing cap
                         │
 Claude ──────────► 4. TAG        title → film, song (named from the track list), kind, mood
                    5. MERGE      one pass per film to merge different names for one song
                         │
                    6. RANK       YouTube views within the release year; last 12 months by views/day
                         │
                    7. CATALOG    music collections in the engine's catalog
                         │
                    8. PUBLISH    existing playlist reconciler (diff only)
                         ▼
                 SmartTube sidebar (pinned playlists)
```

### Source roles

- **TMDB is the anchor for what was released when.** It returns clean film lists by language
  and year; labels' upload dates can't be used because old songs are re-uploaded for years.
  All songs from a film use its TMDB release date, even when the soundtrack arrived earlier.
  Upload dates are used for views/day scoring, not release-year assignment or roll-over.
- **Track lists only name songs consistently; they never decide what ranks.** With a track
  list, Claude names each video's song exactly as listed, so a song's full video, lyric video
  and audio upload merge into one entry.
  - **JioSaavn album acceptance rule:** the album's composer must match a TMDB music credit
    (this rejected same-title films such as *Ghost* 2019 for *Ghost* 2012). When TMDB lists no
    composer, only an album dated exactly the release year is accepted. Album years are
    otherwise unreliable (dated a year early, or by a re-release).
  - **Wikipedia fallback:** the film article's track listing section, read through the
    MediaWiki API, for films without a verified JioSaavn album. Built when the backfill shows
    it is needed.
  - **No track list at all:** Claude names songs from the titles and the merge pass groups
    duplicate names. Playlists still work; only name consistency degrades.
  - **If JioSaavn stops working,** the pipeline falls back to Wikipedia, then to Claude's
    names. Nothing else depends on it.
- **YouTube views are the only ranking signal.** In the prototype, YouTube views and JioSaavn
  plays agreed on 62 of the top 100; the YouTube list read better, and JioSaavn's unique
  picks were mostly songs with no official video or wrong-film matches.

### Ranking rules

- **Release date:** use the TMDB film release date for every song from that film. Its calendar
  year is the song's ranking year; its date determines the rolling 12-month window. This
  deliberately accepts that some soundtracks arrive before their films.
- **Outside the last 12 months:** a song's score is its most-viewed official video, ranked
  against all eligible songs from its entire film-release year, including those still inside
  the rolling window. Keep the top ~100 per year per language.
- **Last 12 months:** This Year contains songs whose films have been released and have not
  yet reached their 12-month anniversary. Score = views per day since upload. The scored
  upload must be at least 7 days old and above a threshold `T`, tuned so that roughly 100–150
  songs a year qualify.
- **Roll-over:** on the first weekly run on or after the film's 12-month anniversary, its
  songs leave This Year. Each stays in its mood playlist only if it makes the top 100 across
  the entire film-release year; the comparison is not limited to songs already outside the
  rolling window.
- **Video per song:** an official full video beats a lyric video, which beats an audio upload;
  then most views. The video must be playable in the US (ADR-015) and 2–10 minutes long.
  Embedding-disabled videos are fine, because SmartTube plays them.
- **Playlist order:** release year descending, then views within a year; This Year newest
  first (§1, Playlist order).

For example, songs from a film released on 15 December 2025 belong to the 2025 ranking,
even if its soundtrack was uploaded in November. They can qualify for This Year from the
film's release until 15 December 2026. On the next weekly run they leave This Year and stay
in their mood playlists only if they rank in the top 100 for all of 2025.

---

## 3. Channels

### The 20,000-upload listing cap

YouTube lists at most the newest 20,000 uploads of a channel. Measured 2026-12-04: T-Series
(27,669 videos) lists only back to **September 2015**; Sony Music India (12,877) and YRF (5,232)
list completely, back to 2007–2008.

**Workaround (verified):** for a capped channel, list its playlists (about 24 units for
T-Series's 1,154) and read the ones that name a film of the target year. For 2012 this
recovered 205 older official T-Series videos for about 50 units. Films with no label playlist
remain a gap; the weekly run reports big films with fewer than 3 songs found.

### Starting set, to be widened

| Hindi | Telugu |
|---|---|
| T-Series (capped) | Aditya Music (capped) |
| Sony Music India | Lahari Music (ID not yet verified) |
| Zee Music Company (2014+) | Mango Music |
| YRF | Sony Music South |
| Tips Official | T-Series Telugu |
| Saregama Music | Saregama Telugu |

Channel IDs live in `config/music.yaml`. They were found once with `channels.list(forHandle)`
(1 unit each, never search) on 2026-12-04, then checked by title, video count and country;
`pnpm music channels` re-verifies them. Lahari Music's handle did not resolve; it is added in
Phase 4 once its ID is verified. "Capped" means the uploads listing reaches only the newest
20,000 videos.

⚠ **The three-label prototype missed songs whose popular upload sits elsewhere.** Example:
*Student of the Year* (2012) is on Sony Music India only as low-view uploads (about 2M views),
so its hits ranked below the top 100. Add more official channels per language, including
film producers' channels (for example Dharma Productions) and Eros Now Music, and verify each
by channel ID (ADR-004).

---

## 4. Constraints and budgets

### Shared YouTube quota (10,000 units per Pacific day, one Google Cloud project)

Sports uses about **1,400–2,200 units a day** (early Dec 2026): discovery about 1,000, the
publisher 340–1,160, plus catalog revalidation, which is not recorded yet. **Sports keeps
priority:** music spends only what is left after a reserve for sports (starting point:
**3,000 units**, user 2026-12-04; tune it once the quota ledger shows real totals).

| Operation | Cost | Measured / expected |
|---|---|---|
| List uploads page (50 videos) | 1 | 3 Hindi labels, 38k videos: about 770 units for the listing |
| Video details with views (50 videos) | 1 | About the same again; the full 3-label mirror cost 1,526 units |
| Channel playlists + their items | 1 per page | About 50 units per year for T-Series |
| Add to playlist | **50** | **The bottleneck: about 140 additions/day after the sports reserve** |
| Search | 100 | Avoided |

**Backfill pacing:** about 2,100 songs per language × 50 units ≈ 105k units, which is
**about 15 days per language** (about 4,650 additions for both languages including This Year:
about 5 weeks). Years are backfilled newest first (§1). The publisher stops cleanly when
quota runs out and continues the next day. A quota-increase request to Google could shorten
this. Steady weekly runs need about 30–60 additions.

**Local data, not repeated calls:** label catalogs, Claude tags and track lists are stored
locally and reused; tags are never redone for a video already seen. Weekly runs fetch only new
uploads and refresh views for catalog videos (about 2,100 videos ≈ 42 units per language).
Stored API data is refreshed within 30 days, as YouTube's API policy requires.

### Claude cost

Measured for Hindi 2012: 769 candidate titles tagged for **about $1** (`claude-opus-5-5`,
effort low, cached film list). The full backfill is therefore roughly $20–30 per language,
less with the Batches API; weekly runs cost cents.

**Model comparison (Hindi 2012, 2026-12-04, `pnpm music compare-models`).** The 674 videos were re-tagged in memory by
other models and compared with the stored Opus tags. An Opus re-run on 300 videos is the noise floor (mood is partly
subjective).

| Model | Cost per year | Film | Song or not | Kind | Song name (with track list) | Published mood per song |
|---|---|---|---|---|---|---|
| Opus 5.5 (re-run) | $1.00 | 99.7% | 99.0% | 96% | 99.4% | **89%** |
| Sonnet 5.5 | $0.47 | 97.3% | 95.4% | 96% | 98.9% | 73% |
| Haiku 5.5 | **$0.04** | 99.0% | 98.1% | 95% | 92.5% | 68% |
| **Haiku 5.5 parse + Opus 5.5 mood per song** | **$0.19** | 98.4% | 97.6% | 95% | 92.8% | **89%** |

Reading: every model parses titles almost as well as Opus (Haiku mainly drops track-list version suffixes such as
"(Instrumental)" and tags a few non-songs). Mood is where cheaper models fall short, by 16–21 points against Opus's
own consistency. **Adopted (ADR-023):** Haiku parses each video and Opus decides one mood per song (about 200 per year
instead of about 450 videos). That matches Opus's own consistency at a fifth of the cost: the full backfill is
estimated at roughly $8–15 instead of $40–80, and about half that with the Batches API.

### Failure and quota handling (requirements for Phase 2)

Every music step must be **resumable and idempotent**: a run that stops anywhere is completed
by running again, with no work repeated and nothing published from partial data.

| Failure | Required behavior |
|---|---|
| **YouTube quota exhausted** (`quotaExceeded` / `dailyLimitExceeded`, from any call) | Reuse the engine's quota day (`engine/src/quota.ts`): mark the day exhausted, stop all music YouTube work until midnight Pacific, exit cleanly (not as a crash). Sports already honours the same marker |
| **Music would eat the sports reserve** | Music checks units used today (sports + music, from the quota ledger in §5.4) before every call and stops at `dailyBudgetUnits − sportsReserve`. Count attempted calls, as the publisher does |
| **Music and the hourly sports run overlap** | Music holds its own lock; it takes the engine lock only while publishing, in slices of about 10 writes. Database connections use `busy_timeout` so short writes from both sides interleave safely (§5.5) |
| **Mirror stops mid-channel** | Save progress per channel (page token and rows so far) after every page, so the next run continues the listing instead of restarting it. The prototype did not do this |
| **Anthropic rate limit / overload** (429, 529) | The SDK retries; on final failure, stop the batch and keep every tag already saved (tags are saved per video after each chunk) |
| **Anthropic credits exhausted or key invalid** (400 credit balance, 401, 403) | Stop tagging immediately, log a clear one-line reason, exit non-zero. Never fall back to untagged data |
| **Anthropic refusal or truncated output** (`stop_reason` refusal / max_tokens, or no parsed output) | Retry the chunk once, then skip it and report the skipped videos; they are retried on the next run |
| **TMDB or JioSaavn down or rate-limited** | Back off and retry; on failure keep the last stored film list and track lists. A missing track list only degrades naming (Claude names + merge pass) |
| **A year is only partly tagged** | No complete ranking snapshot is written for that year; the catalog uses the year's last complete snapshot, or leaves the year out if it never completed. Other years still publish (§5.3) |
| **Video deleted, private or region-blocked later** | Revalidation replaces it with the song's next-best video or the next-ranked song |

Spend controls: set a monthly spend limit on the Anthropic workspace in the Claude Console,
and log Claude tokens and estimated cost per run next to YouTube units.

**Exit codes:** 0 finished, or stopped cleanly at the budget or quota (normal during backfill;
the next run continues); 3 finished with degraded steps (skipped chunks, missing track lists);
4 needs the user (Anthropic credits or key); 2 failed.

### Credentials

- YouTube API key and OAuth: in place (`.env`, `data/secrets/youtube-token.json`).
- `ANTHROPIC_API_KEY` (+ `ANTHROPIC_WORKSPACE_ID` for a key not scoped to a workspace) and
  `TMDB_API_READ_TOKEN` in `.env`.

---

## 5. Phase 2 design (accepted 2026-12-04, ADR-021)

Music is its own engine module (`engine/src/music/`). It shares three things with sports: the
database file, one quota ledger, and the playlist reconciler core. It reaches YouTube only
through a budget guard that always leaves the sports reserve untouched. The prototype
(`engine/prototype/music/proto.ts`) is the reference implementation for each step.

### 5.1 Why not the sports catalog and `sync-playlists` directly

Three findings from the engine code changed the earlier "go through the existing catalog and
`sync-playlists`" idea:

- **It would put music in the hourly chain.** The hourly task runs `catalog` and
  `sync-playlists --apply` over every collection in `config/collections.yaml`. Music
  collections there would add up to 50 videos per playlist every hour and drain the quota. The
  sports catalog contract (event IDs, sport, spoiler screening) also doesn't fit songs, and its
  24-hour staleness rule would skip a weekly catalog.
- **No component records total units used today.** Discovery stores units per run, the
  publisher per quota day, catalog revalidation not at all. The sports-reserve rule needs one
  total.
- **One lock, which fails instead of waiting.** A long music run holding the engine lock would
  make hourly sports steps fail. (Every connection already sets `busy_timeout = 5000`, so short
  concurrent writes wait instead of erroring.)

### 5.2 Architecture

```text
 pnpm music <cmd>  (weekly task / by hand; own music.lock)
        │
        ├─ sources/   TMDB · JioSaavn · (Wikipedia later)
        ├─ mirror     resumable channel listing + playlist workaround + view refresh
        ├─ tag        Claude, per video, prompt-versioned
        ├─ rank       pure: tags + videos → songs → per-year ranking snapshot
        ├─ catalog    last complete ranking per year → music collections
        │
        ├─ budget ──► quota ledger  ◄── discovery · catalog · publisher (sports)
        │
        └─ publish ─► reconciler core (shared)  ◄── sync-playlists (sports, unchanged)
                     same marker format, same install ID, publish_playlists table
```

- **Separate catalogs, one reconciler.** The reconciler's input is generalized to a plain
  list of desired collections (id, title, complete or not, issues, ordered video IDs). Sports
  converts its catalog snapshot into that list with no behaviour change; music writes
  `data/music-catalog.json`. `pnpm sync-playlists` stays sports-only; `pnpm music publish`
  calls the same core, dry run by default.
- **Marker preserved.** Music playlists carry
  `[sportscenter install=<same id> collection=music-hindi-romantic]`: same format, same install
  ID. The config loader rejects music collection ids without the `music-` prefix or that
  collide with a sports id, so sports playlists are never touched.
- **Hourly chain unchanged.** Music collections live only in `config/music.yaml`, which the
  hourly `catalog` and `sync-playlists` never read.

### 5.3 Data model (schema v4, new tables only)

Everything stays in `data/sportscenter.db` (ADR-017). The migration only creates tables.

| Table | Holds | Key behaviour |
|---|---|---|
| `music_videos` | Mirror: title, published, duration, views, US block, availability | Views refreshed weekly; rows refreshed within 30 days (API policy) |
| `music_mirror_progress` | Per channel and per channel playlist: page token, phase, done | Saved after every page, so a stopped mirror resumes mid-channel |
| `music_films` | TMDB films per language and year, composers | Last good list kept if TMDB fails |
| `music_tracklists` | Per film: source (jiosaavn, wikipedia, none), tracks, verification | Composer-check result stored |
| `music_tags` | Per video: film, song, kind, mood, prompt version, model | Never redone unless the prompt version changes |
| `music_aliases` | Merge-pass results (film, alias → canonical) | Cached |
| `music_rankings` | Per language and year: version, complete flag, ordered songs with chosen video | Last-known-good source for the catalog |
| `music_runs` | Step, language, year, status, quota day, YouTube units, Claude tokens and cost | Per-call units feed the quota ledger |
| `quota_usage` | Project-wide: quota day, component, run id, units | Records units for components with no run table of their own (catalog revalidation) |

**Year-level last-known-good:** a mood playlist takes each year's latest *complete* ranking
snapshot. A partly tagged year contributes its previous good list (or nothing), so one bad year
never blocks a playlist. Not-yet-curated years are simply absent during the backfill.

Tags keep all four moods; `config/music.yaml` maps tagged moods to published playlists
(`feel_good → soulful`), so changing the mapping never costs a re-tag.

### 5.4 Quota ledger and budget guard

- One function returns units used today: discovery runs + publisher runs (sports and music) +
  music runs + `quota_usage` (catalog revalidation, newly recorded).
- The music budget guard checks it before every call and stops at
  `dailyBudgetUnits − sportsReserve`. The sports publisher counts against the same total, which
  is more accurate than today's publisher-only count.
- Music's YouTube reads use the engine's `YouTubeClient` (extended with channel playlists and
  view counts), so `quotaExceeded` is classified in one place and marks the shared quota day.

### 5.5 Locking

- Music runs hold `music.lock` (music vs music only).
- Every database connection already sets `busy_timeout` (5 s), so short writes from music and
  sports interleave safely.
- Music takes the engine lock only to publish, in slices of about 10 writes.
- Sports waits up to about 60 seconds for the engine lock instead of failing immediately
  (decision 1 in §5.6). Two hourly runs still can't overlap.

### 5.6 Decisions (accepted by the user, 2026-12-04)

| | Decision | Detail |
|---|---|---|
| ✓ 1 | Sports waits for the engine lock instead of failing | Up to ~60 s. Without it, any overlap with a music publish fails a sports step |
| ✓ 2 | Refactor the sports publisher's input instead of copying it | One reconciler owns every playlist. Gate: publisher tests green and a sports dry run showing zero changes before music code lands |
| ✓ 3 | Phase 2 scope | Everything in §5 except the Wikipedia fallback (Phase 3, when needed) and disappearing-video swaps (Phase 6) |
| ✓ 4 | Moods | Three published moods; Feel-Good tags publish in Soulful |

### 5.7 Commands

```text
pnpm music status                                  # per language/year progress, quota today, Claude spend
pnpm music channels [--lang hindi|telugu]          # verify configured channel IDs (1 unit)
pnpm music mirror   [--lang hindi|telugu] [--channel UC…] [--playlists TEXT …] [--max-units N]
                                                   # resumable; incremental after the first run
pnpm music films    --lang hindi --year 2012       # TMDB films + composers, track lists
pnpm music curate   --lang hindi --year 2012       # tag → merge → rank → snapshot
pnpm music backfill --lang hindi --from 2005 --to 2025   # newest year first, stops at budget
pnpm music recent   --lang hindi                   # This Year scoring (views/day ≥ T)
pnpm music catalog                                 # build data/music-catalog.json
pnpm music publish  [--apply]                      # dry run by default
pnpm music weekly                                  # films + track lists → mirror → recent → roll-over → catalog → publish --apply
```

`config/music.yaml`: languages and channels by channel ID; tagged mood → published playlist
mapping (`feel_good → soulful`); songs per year by
era; threshold `T`; duration bounds; `sportsReserve: 3000`; music writes per run; Claude model
and effort; collection ids and titles.

A weekly Task Scheduler task (`scripts/register-music-task.ps1`, Sunday night) runs
`pnpm music weekly` through the same hidden launcher; during backfill it runs by hand or daily.
Each weekly run refreshes the film lists and fetches track lists for newly discovered films
in the calendar years covered by the rolling 12-month window before curating recent uploads.

### 5.8 Rollout

The store refuses a database with an older schema, so `pnpm migrate` must run right after the
v4 code is pulled, before the next hourly run (it backs up automatically and only adds
tables). Do it around :30 past the hour. Build order: the slices in §5.9.

### 5.9 Implementation slices

Phase 2 is built in eight slices, run one at a time. Each slice lands on its own with tests,
leaves sports working, and ends at a gate that must pass before the next slice starts. To run
one, ask: *"Implement Slice N of `docs/11-music/plan.md` §5.9."*

**Rules for every slice**
- `pnpm typecheck` and `pnpm test` stay green; new behaviour gets tests (fakes, no live calls).
- The hourly chain, `config/collections.yaml` and the playlist marker are never changed.
- Hindi 2012 is the reference year: live checks compare against the prototype (§7).
- Live YouTube checks run only after the budget guard exists (Slice 3) and stay within it.
- When a slice is done, mark it ✓ in the table below with the date, and record anything that
  changed the design in §5 or `docs/07-decisions.md`.

| Slice | Delivers | Live cost | Status |
|---|---|---|---|
| 1 | Schema v4, quota ledger, lock wait | migrate only | ✓ 2026-12-04 (live DB at v4) |
| 2 | Shared reconciler core (sports refactor) | ~30 read units | ✓ 2026-12-04 (live dry run identical) |
| 3 | Music config, budget guard, resumable mirror | ~3,000 units | ◐ code done 2026-12-04; Hindi mirror 3 of 6 labels (resumes after quota reset) |
| 4 | TMDB films and JioSaavn track lists | none (YouTube) | ✓ 2026-12-04 (Hindi 2012 identical to prototype) |
| 5 | Claude tagging and merge pass | ~$1 | ✓ 2026-12-04 (Hindi 2012: $0.98, second run $0.00) |
| 6 | Ranking, snapshots, music catalog | none | ✓ 2026-12-05 (Hindi 2012: 71 of the prototype's top 100; the rest not mirrored yet) |
| 7 | `music publish` through the shared reconciler | ~5,000 units per 100 songs | |
| 8 | Backfill, This Year, roll-over, weekly command | daily budget | |

#### Slice 1: schema v4, quota ledger, lock wait (sports-safe)

**Builds**
- Migration v4: every table in §5.3, including `quota_usage`. Creates tables only.
- Quota ledger: `unitsUsedOn(quotaDay)` = discovery runs + publisher runs + music runs +
  `quota_usage`. Catalog revalidation writes its units to `quota_usage`.
- The sports publisher's `usedBefore` comes from the ledger instead of publisher runs only.
- `withLock` can wait: the engine lock waits up to about 60 s (decision 1); stale-PID reclaim
  is unchanged.

**Gate**
- Migration tests: a v3 database migrates to v4 with all existing rows unchanged.
- Ledger tests: each component's units are counted once, on the right Pacific day.
- Lock tests: a held lock is waited for, then acquired; a timeout still fails cleanly.
- Then, on the live machine around :30 past the hour: `pnpm migrate` (automatic backup),
  followed by one normal hourly run that succeeds.

#### Slice 2: shared reconciler core (sports refactor)

**Builds**
- The reconciler's input becomes a list of desired collections: id, title, complete flag,
  issues, ordered video IDs, exclusion counts.
- A sports adapter builds that list from the catalog snapshot and keeps the sports-only rules
  (24 h staleness, exclusion counts, title overrides in the report).
- `retire-playlist` and the `creating`/`unresolved`/`conflict` recovery keep working
  unchanged. A collection id is published only if a caller's config declares it.

**Gate (decision 2)**
- Every existing publisher test passes without changes to its expectations.
- `pnpm sync-playlists` (dry run) against the live account shows **zero planned changes**
  beyond what the pre-refactor code plans for the same catalog. Run both and compare.

#### Slice 3: music config, budget guard, resumable mirror

**Builds**
- `config/music.yaml` and its loader: languages; channels by channel ID (the starting set in
  §3, each ID verified); mood mapping; sizes; `T`; duration bounds; `sportsReserve`; model.
  Rejects collection ids without `music-` or that collide with sports ids.
- `engine/src/music/` with the `pnpm music` CLI, `music.lock`, the `music_runs` record, and
  exit codes 0/2/3/4 (§4).
- Budget guard: checks the ledger before every YouTube call and stops at
  `dailyBudgetUnits − sportsReserve`; honours and sets the shared quota-exhausted day.
- `YouTubeClient` additions: channel playlists, playlist items, view counts and region data.
- `pnpm music mirror [--lang]`: saves progress after every page, recovers capped channels via
  their playlists, refreshes views incrementally. `pnpm music status`, first version.

**Gate**
- Tests: resume after a stop mid-channel repeats no page; the guard stops before the reserve;
  `quotaExceeded` marks the shared day and exits 0.
- Live: `pnpm music mirror --lang hindi` for the prototype's three labels; stop it partway
  and rerun to confirm it resumes. Then the full Hindi channel set.

**As built (2026-12-04)**
- Each page's videos and its progress are saved in one transaction, so a stop repeats at most
  the page in flight. Details (views, duration, US playability) are fetched only for videos not
  yet stored; stored rows are re-read by the refresh step once older than
  `mirror.refreshAfterDays` (25), which also refreshes view counts.
- Incremental passes stop at the first whole page at or before the newest upload of the last
  complete pass.
- Channel playlists: `--playlists TEXT` reads playlists whose titles contain TEXT, each once;
  only videos uploaded by the channel itself are kept. The playlist index (about 24 units for
  T-Series) is re-listed when needed, not stored. Slice 8 passes film names automatically.
- `--max-units N` caps one run's own units (used to test resume). A busy `music.lock` exits 0:
  the other music run is doing the work.

#### Slice 4: TMDB films and JioSaavn track lists

**Builds**
- `sources/tmdb`: films per language and year, release dates, composer credits; keeps the
  last good list on failure.
- `sources/jiosaavn`: album search and track list, with the composer acceptance rule (§2);
  verification stored per film; failure only degrades naming.
- `pnpm music films --lang --year`.

**Gate**
- Tests: composer check accepts and rejects the right albums (same-title films, missing
  composer → exact year only); backoff and keep-last-good on failure.
- Live: Hindi 2012 gives about 144 films and about 61 verified albums, as in the prototype.

**As built (2026-12-04)**
- `pnpm music films --lang --year [--no-tracklists]`. No YouTube quota; holds `music.lock`.
- Hindi 2012: 144 films, 65 with a composer credit, 61 accepted albums, **the same 61 albums the
  prototype chose**. Hindi 2025: 356 films, 161 with a composer, 76 albums; most big films match
  (Dhurandhar, War 2, Saiyaara, Chhaava, Sikandar).
- A verified track list is kept for good; a film without one is retried after 30 days. TMDB
  failure keeps the stored list; a rejected token exits 4. JioSaavn is skipped for the rest of
  a run after 5 consecutive errors. JioSaavn's null fields are accepted; shape changes give a
  one-line error. Play counts are not stored (naming only).
- Known false negatives (naming degrades to Claude names + merge pass): TMDB credits only the
  background-score composer (Baaghi 4); generic titles bury the album in search (Deva);
  JioSaavn has only singles (Superboys of Malegaon). See §8.

#### Slice 5: Claude tagging and merge pass

**Builds**
- `tag`: candidate videos per film year → film, song (named from the track list), kind, mood.
  Saved per video after each chunk; prompt-versioned; never redone for the same version.
- Merge pass: one call per film to merge different names for one song (`music_aliases`).
- Failure handling from §4: retries, refusal or truncation (retry once, then skip and report),
  credits or key failure (exit 4). Tokens and estimated cost logged per run.

**Gate**
- Tests with a fake Anthropic client for each failure row in §4; no re-tag on a second run.
- Live: Hindi 2012 tagging costs about $1 and a second run costs nothing.

**As built (2026-12-04)**
- `pnpm music tag --lang --year`: tag, then merge. No YouTube quota; holds `music.lock`. Slice 6's `curate` calls the
  same step before ranking.
- Candidates are the prototype's: US-playable, within the duration bounds, uploaded from June of the previous year, not
  an obvious non-song (trailer, jukebox, …), and naming a film or its verified album as whole words. The film list with
  track lists is the cached system prompt; films are referenced by number, stored by TMDB ID.
- Tags also record an exclusion (`devotional`, `stage_qawwali`, `remix`, `jukebox`, or `not_song`), so Slice 6 ranks
  from the tags alone. Tags are keyed by video only, so a "from none of this year's films" verdict stores the year it
  was judged against (`not_listed:2012`): a 2019 remake's upload missed in the 2012 run is still tagged in the 2019 run.
- Merge runs only for films without a verified track list (as in the prototype), one call per film whose names are not
  all merged at the current prompt version.
- **Revised the same day (ADR-023, tag prompt v2):** parse (Haiku, per video) no longer decides mood; a mood pass (Opus)
  decides one mood per song (film + merged name), writes it to every video tag of that song, and gives a new upload of
  a known song its mood without a call. No schema change. `pnpm music compare-models --models PARSE+MOOD` re-measures.
- Claude failures as §4: the SDK retries 429/5xx (4 retries); then the batch stops, in-flight chunks finish and are
  saved (exit 3). Credits (400 credit balance, 402) or key (401, 403) stop at once (exit 4). Refusal, truncation or no
  parsed output: one retry, then the chunk is skipped and retried next run. Tokens and estimated cost are written to
  `music_runs` after every request.
- Server-side refusal fallbacks are not enabled: a fallback model would tag with a different model mid-run, and §4's
  retry-then-skip already covers refusals.
- Hindi 2012: 674 candidates (the prototype had 769; the ~205 older T-Series videos from its playlists are not mirrored
  yet and will be tagged incrementally), 445 usable song videos, **208 songs from 48 films** (prototype 241 from 50),
  3 names merged (as in the prototype). 180 of the 208 songs come from films with a verified track list.

#### Slice 6: ranking, snapshots, music catalog

**Builds**
- `rank` (pure): tags + videos → songs → per-year ranking. Best video per song (full > lyric
  > audio, then views), US-playable, 2–10 minutes; exclusions (devotional, qawwali, jukebox,
  remix); top N per year by era.
- Snapshots in `music_rankings` with a complete flag; year-level last-known-good.
- `catalog`: mood playlists (year descending, then views) and This Year (newest first), with
  the `feel_good → soulful` mapping, written to `data/music-catalog.json`.
- `pnpm music curate --lang --year` (tag → merge → rank → snapshot) and `pnpm music catalog`.

**Gate**
- Ranking tests cover every rule in §2, including roll-over across the whole film year and a
  partly tagged year falling back to its last complete snapshot.
- Live: the Hindi 2012 top 100 broadly matches the prototype's (top 10 in §7).

**As built (2026-12-05)**
- `pnpm music curate --lang --year [--skip-tag]` (tag → merge → mood → rank → snapshot; `--skip-tag` re-ranks with
  fresh views and needs no Claude) and `pnpm music catalog` (writes `data/music-catalog.json` atomically). Status shows
  each year's latest snapshot and the one the catalog uses.
- A snapshot stores every eligible song of the film year in rank order, not only the top N, so roll-over and This Year
  compare against the whole year. It is complete only when every candidate is tagged at the current prompt version and
  every song has a mood; incomplete snapshots are kept for status, and the catalog uses each year's latest complete one.
- Catalog membership is computed at build time from the film anniversary, so roll-over needs no separate step. This Year
  stays empty, with an issue, until `T` is tuned in Slice 8.
- **Film check (tag prompt v3):** the Opus mood pass also answers `from_film`; a song that is clearly not from its
  matched film is excluded (`not_film_song`). It caught "Jalpari", a recent independent single that Haiku matched to a
  2012 film of the same name, and flagged nothing else.
- Hindi 2012 (v2 snapshot): 220 songs ranked; 71 of the prototype's top 100 and 7 of its top 10 are in the top 100.
  Of the 29 missing, 26 are T-Series uploads older than its 20,000-video listing (Hookah Bar, Fevicol Se, Balma) that
  only its playlists reach (`pnpm music mirror --playlists`, after the next quota reset); 3 are name variants (male and
  female versions merged by Haiku's naming). Catalog: Party 35, Romantic 39, Soulful 26.
- Deva Shree Ganesha (Agneepath, prototype #10) is a Ganesh song inside a film: the parse model called it devotional in
  one run and a film song in the next. See §8.

#### Slice 7: `music publish`

**Builds**
- `pnpm music publish [--apply]`: music catalog → shared reconciler. Dry run by default;
  takes the engine lock in slices of about 10 writes; stops at the budget guard.
- Same marker format and install ID; playlist titles from `config/music.yaml`.

**Gate**
- Tests: never touches a sports collection; releases the engine lock between slices; resumes
  after a budget stop.
- Live: dry run, then `--apply` creating the Hindi 2012 mood playlists while an hourly sports
  run succeeds alongside it.

#### Slice 8: backfill, This Year, roll-over, weekly

**Builds**
- `pnpm music backfill --lang --from --to`: newest year first, stops at the budget, resumes.
- `pnpm music recent --lang`: This Year scoring (views/day ≥ `T`, uploads at least 7 days old).
- Roll-over on the film's 12-month anniversary (§2).
- `pnpm music weekly` (§5.7) and `scripts/register-music-task.ps1` (written here, registered
  in Phase 5). The weekly report lists big films with fewer than 3 songs found.

**Gate**
- Tests: roll-over keeps a song only if it ranks across the whole film year; This Year
  threshold and the 7-day age rule; weekly runs its steps in order and stops cleanly at the
  budget.
- Live: `pnpm music backfill --lang hindi --from 2024 --to 2025` publishes, and `pnpm music
  status` shows progress. Phase 2 is then done; Phase 3 continues the backfill.

---

## 6. Phases

| Phase | Work | Status |
|---|---|---|
| 0 | Stopgap: hide SmartTube's Music section, pin a few official label playlists | User |
| 1 | Prototype: Hindi 2012, compare ranking sources, publish a test playlist | ✓ Done |
| 2 | Foundation in the engine (§5): schema v4, quota ledger, shared reconciler core, `config/music.yaml`, mirror/tag/rank/catalog/publish commands with the failure handling in §4. Built in eight slices (§5.9) | In progress: Slices 1, 2, 4, 5 done; Slice 3 mirror partway; Slice 6 next |
| 3 | Hindi backfill last year → 2005 (newest first), with the widened channel list; one review of the full catalog for systematic errors | |
| 4 | Telugu backfill; check tagging of Telugu titles (mixed script, transliterated names) | |
| 5 | Weekly automation: register the weekly task; run log of songs added/removed and quota | |
| 6 | Maintenance: swap videos that disappear (deleted, private, region-blocked); flag channels that stop uploading | |
| 7 | TV setup: pin the generated playlists in SmartTube; unpin the stopgaps and the test playlist | |

---

## 7. Prototype results (Hindi 2012, 2026-12-04)

**Inputs:** T-Series, Sony Music India, YRF (38,316 videos mirrored, plus 205 older T-Series
videos via its playlists); 144 TMDB films; 61 composer-verified JioSaavn albums.

| Result | Value |
|---|---|
| Candidate videos naming a 2012 film | 769 |
| Songs with an official video | 241 from 50 films |
| Duplicate names merged | 3 |
| Top 100 from films with a verified track list | 96 |
| Top 100 video kinds | 94 full videos, 5 lyric videos, 1 audio |
| Top 100 moods | Party 39, Romantic 37, Soulful 22, Feel-Good 2 |
| YouTube vs JioSaavn top-100 overlap (first run) | 62 |
| Claude cost | about $1 per run of 769 titles |
| YouTube units | 1,580 to mirror and recover playlists; 5,050 to create the 100-song playlist |

**Test playlist:** `PLfP9HFbYmFN4`, created by the prototype (state in
`data/prototype/music/published.json`). The engine's reconciler does not own it; delete it
after Phase 7.

**Top 10 by YouTube views:** Hookah Bar, Saiyaara, Fevicol Se, Chikni Chameli, Uska Hi Banana,
Balma, Tum Hi Ho Bandhu, Mashallah, Dhadhang Dhang, Deva Shree Ganesha.

**Lessons that changed the plan:**
1. YouTube views alone produce a list that reads well; JioSaavn play counts were dropped as a signal.
2. JioSaavn's track lists are worth keeping for naming, but only behind the composer check.
3. The 20,000-upload cap is real; channel playlists are the cheap workaround.
4. Three labels are too few: some films' popular uploads live on producer channels.
5. Feel-Good is nearly empty for 2012.

---

## 8. Risks and open questions

| | Item | Handling |
|---|---|---|
| ⚠ | Capped channels: films with no label playlist are missed | Weekly report of big films with fewer than 3 songs found; widen channels |
| ⚠ | JioSaavn is unofficial and may break | Wikipedia fallback, then Claude names + merge pass |
| ⚠ | Claude's knowledge of the newest songs is thin | This Year ranks on views only; Claude only parses titles there |
| ⚠ | Non-film Hindi songs (indie, Punjabi-Hindi pop) have no TMDB film | Excluded by default; revisit later |
| • | TMDB lists no composer for about half the films (65/144 for 2012) | Those albums need an exact year match |
| ? | Composer check rejects albums when TMDB credits only the background score (Baaghi 4, 2025) | Proposal: also accept an album with an exact title and exact release year when the composer differs (Ghost 2019 vs 2012 would still be rejected). Decide after Slice 5 shows how much naming degrades. Slice 5 (Hindi 2012): only 29 of 208 songs come from films without a verified list, and the merge pass found 3 duplicates; re-check on 2025, where far fewer films have a list |
| ✓ | Drop Feel-Good and keep three moods? | Resolved 2026-12-04: Feel-Good tags publish in Soulful |
| ✓ | Cheaper tagging: Haiku 5.5 parses titles, Opus decides one mood per song | Resolved 2026-12-04 (ADR-023): $0.19 per language-year, mood agreement equal to Opus's own (89%) |
| ⚠ | Haiku names ~7% of songs differently from the track list and tags a few clips as songs | Check the Hindi 2012 top 100 in Slice 6; widen the merge pass to films with track lists if duplicates appear |
| ✓ | Devotional songs inside films (Deva Shree Ganesha, Agneepath) | Resolved 2026-12-05 (user): film devotional songs are kept and lean Soulful; only standalone devotional releases are excluded. Stated in the prompts (tag prompt v4) |
| ? | 100 songs per year for every era, or fewer before ~2010? | Check where quality drops when the first older year is curated |
