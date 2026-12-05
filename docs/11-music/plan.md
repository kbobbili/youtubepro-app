# Music — Plan

Curated Hindi and Telugu music-video playlists, generated from official label channels on
YouTube and played on the TV through SmartTube's pinned playlists. Governing decisions:
ADR-018 (Media Center scope), ADR-019 (catalog-first, sources), ADR-020 (weekly, not hourly).

**Status (2026-12-04):** prototype done for Hindi 2012 (§7). The test playlist
"Music TEST · Hindi 2012 · Top 100" is live in the user's account for review in SmartTube.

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
| Song lists per film | **JioSaavn** album track lists (unofficial), composer-verified; **Wikipedia** track listings as the fallback |
| Title matching, mood, duplicate names | **Claude** |
| Not used for ranking | JioSaavn play counts, Spotify (closed to new apps in 2026), Gaana (no API) |
| Schedule | **Weekly**, separate from the hourly sports chain (ADR-020) |

**Moods** (each song gets exactly one): Party, Romantic, Soulful, Feel-Good. The prototype
tagged only 2 of 100 songs Feel-Good, so the set will likely shrink to three (see §8).
Devotional songs, stage qawwali, jukeboxes and remixes are excluded.

**Resulting sidebar** (per language, next to the sports playlists):

```text
Hindi:  This Year · Party · Romantic · Soulful (· Feel-Good)
Telugu: This Year · Party · Romantic · Soulful (· Feel-Good)
```

Expected size: about 100 × 21 years ≈ 2,100 songs per language, so about 500–800 per mood
playlist (YouTube allows 5,000).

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

- **Past years (older than 12 months):** a song's score is its most-viewed official video,
  ranked within its release year. Keep the top ~100 per year per language.
- **Last 12 months:** score = views per day since upload. A song qualifies once it's at least
  7 days old and above a threshold `T`, tuned so that roughly 100–150 songs a year qualify.
- **Roll-over:** when a song turns 12 months old, it leaves This Year and must make its
  release year's top 100 to stay in its mood playlist.
- **Video per song:** an official full video beats a lyric video, which beats an audio upload;
  then most views. The video must be playable in the US (ADR-015) and 2–10 minutes long.
  Embedding-disabled videos are fine, because SmartTube plays them.
- **Playlist order:** newest release first, like the sports playlists; SmartTube's shuffle
  gives variety.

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
| T-Series | Aditya Music |
| Sony Music India | Lahari Music |
| Zee Music Company (2014+) | Mango Music |
| YRF | Sony Music South |
| Tips Official | T-Series Telugu |
| Saregama Music | Saregama Telugu |

⚠ **The three-label prototype missed songs whose popular upload sits elsewhere.** Example:
*Student of the Year* (2012) is on Sony Music India only as low-view uploads (about 2M views),
so its hits ranked below the top 100. Add more official channels per language, including
film producers' channels (for example Dharma Productions) and Eros Now Music, and verify each
by channel ID (ADR-004).

---

## 4. Constraints and budgets

### Shared YouTube quota (10,000 units per Pacific day, one Google Cloud project)

Sports measured 400–1,200 units a day (late Nov–early Dec 2026). **Sports keeps priority:**
music spends only what is left after a reserve for sports (starting point: 2,500 units).

| Operation | Cost | Measured / expected |
|---|---|---|
| List uploads page (50 videos) | 1 | 3 Hindi labels, 38k videos: about 770 units for the listing |
| Video details with views (50 videos) | 1 | About the same again; the full 3-label mirror cost 1,526 units |
| Channel playlists + their items | 1 per page | About 50 units per year for T-Series |
| Add to playlist | **50** | **The bottleneck: about 150 additions/day after the sports reserve** |
| Search | 100 | Avoided |

**Backfill pacing:** about 2,100 songs per language × 50 units ≈ 105k units, which is
**about 14 days per language** (about 4 weeks for both). The publisher stops cleanly when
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

### Failure and quota handling (requirements for Phase 2)

Every music step must be **resumable and idempotent**: a run that stops anywhere is completed
by running again, with no work repeated and nothing published from partial data.

| Failure | Required behavior |
|---|---|
| **YouTube quota exhausted** (`quotaExceeded` / `dailyLimitExceeded`, from any call) | Reuse the engine's quota day (`engine/src/quota.ts`): mark the day exhausted, stop all music YouTube work until midnight Pacific, exit cleanly (not as a crash). Sports already honours the same marker |
| **Music would eat the sports reserve** | Music checks units used today (sports + music) before each batch and stops at `dailyBudgetUnits − sportsReserve`. Count attempted calls, as the publisher does |
| **Mirror stops mid-channel** | Save progress per channel (page token and rows so far) after every page, so the next run continues the listing instead of restarting it. The prototype did not do this |
| **Anthropic rate limit / overload** (429, 529) | The SDK retries; on final failure, stop the batch and keep every tag already saved (tags are saved per video after each chunk) |
| **Anthropic credits exhausted or key invalid** (400 credit balance, 401, 403) | Stop tagging immediately, log a clear one-line reason, exit non-zero. Never fall back to untagged data |
| **Anthropic refusal or truncated output** (`stop_reason` refusal / max_tokens, or no parsed output) | Retry the chunk once, then skip it and report the skipped videos; they are retried on the next run |
| **TMDB or JioSaavn down or rate-limited** | Back off and retry; on failure keep the last stored film list and track lists. A missing track list only degrades naming (Claude names + merge pass) |
| **A year is only partly tagged** | Do not re-rank or publish that year; its playlists keep their last-known-good contents (same rule as sports' incomplete discovery) |
| **Video deleted, private or region-blocked later** | Revalidation replaces it with the song's next-best video or the next-ranked song |

Spend controls: set a monthly spend limit on the Anthropic workspace in the Claude Console,
and log Claude tokens and estimated cost per run next to YouTube units.

### Credentials

- YouTube API key and OAuth: in place (`.env`, `data/secrets/youtube-token.json`).
- `ANTHROPIC_API_KEY` (+ `ANTHROPIC_WORKSPACE_ID` for a key not scoped to a workspace) and
  `TMDB_API_READ_TOKEN` in `.env`.

---

## 5. Commands (proposed)

```text
pnpm music mirror   [--lang hindi|telugu]          # incremental after the first run
pnpm music films    --year 2012 --lang hindi       # TMDB films + composers, track lists
pnpm music curate   --year 2012 --lang hindi       # tag, merge, rank
pnpm music recent   --lang hindi                   # last-12-months scoring
pnpm music weekly                                  # mirror → recent → roll-over → catalog → publish
```

Music collections go through the existing `catalog` and `sync-playlists` paths, so dry run
stays the default and one reconciler owns every playlist. A weekly Task Scheduler task
(`scripts/register-music-task.ps1`, Sunday night) runs `pnpm music weekly` through the same
hidden launcher; during backfill it runs by hand or daily.

The prototype (`engine/prototype/music/proto.ts`) is the reference implementation for the
steps above.

---

## 6. Phases

| Phase | Work | Status |
|---|---|---|
| 0 | Stopgap: hide SmartTube's Music section, pin a few official label playlists | User |
| 1 | Prototype: Hindi 2012, compare ranking sources, publish a test playlist | ✓ Done |
| 2 | Foundation in the engine: store migration (mirror, songs, tags, music runs), `config/music.yaml` (channels, moods, caps, `T`, sports reserve), music collections in the catalog | Next |
| 3 | Hindi backfill 2005 → last year, with the widened channel list; one review of the full catalog for systematic errors | |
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
| ? | Drop Feel-Good and keep three moods? | Recommended after the prototype; confirm with a second year |
| ? | 100 songs per year for every era, or fewer before ~2010? | Check where quality drops when the first older year is curated |
