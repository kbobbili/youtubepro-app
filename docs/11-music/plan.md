# Music — Plan

Curated Hindi and Telugu music-video playlists, generated from official label channels on
YouTube and played on the TV through SmartTube's pinned playlists. Governing decisions:
ADR-018 (Media Center scope), ADR-019 (catalog-first), ADR-020 (weekly, not hourly).

**Status:** planned. The prototype (§7) has not started.

---

## 1. Goal and locked decisions

**Goal:** the SmartTube sidebar shows a small set of mood playlists per language that feel
hand-picked: good songs from 2005 to today, with the last 12 months refreshed every week.

| Decision | Choice |
|---|---|
| Playback surface | SmartTube on the Onn, the same as sports (no custom TV app) |
| Playlist layout | Mood playlists + one **This Year** (rolling last 12 months) per language |
| Moods | A small, fixed set (default below, editable in config) |
| Hand curation | None. The pipeline decides everything |
| Size | About **50 songs per year per language** for past years. The last 12 months are uncapped, gated only by a quality bar |
| "Good song" signal | **YouTube views + Claude**, anchored to **Wikipedia film lists per year** |
| Not used | Spotify / JioSaavn APIs (restricted or unofficial) |
| Schedule | **Weekly**, separate from the hourly sports chain (ADR-020) |

**Default moods** (each song gets exactly one):

| Mood | Covers |
|---|---|
| Party | Dance numbers, item songs, wedding bangers |
| Romantic | Love songs, duets |
| Soulful | Sad, slow, melancholic, sufi |
| Feel-Good | Upbeat but not party: friendship, travel, celebration |

Devotional songs, stage qawwali, jukeboxes and remixes are excluded.

**Resulting sidebar** (8 music playlists, next to the existing sports ones):

```text
Hindi:  This Year · Party · Romantic · Soulful · Feel-Good
Telugu: This Year · Party · Romantic · Soulful · Feel-Good
```

Expected size: about 50 × 21 years ≈ 1,050 songs per language across the 4 moods
(roughly 200–350 per mood playlist), plus This Year.

---

## 2. How it works

```text
 Label channels ──► 1. MIRROR    all uploads: title, date, views, duration, region
 (T-Series, Aditya…)     │
 Wikipedia ───────► 2. ANCHOR    films released per year (fixes re-upload dates)
                         │
 Claude ──────────► 3. PARSE     title → song, film, singers, video kind
                    4. TAG       release year check, mood
                    5. NOTABLE   "defining songs of <year>" → boost signal
                         │
                    6. RANK      top ~50 per year; last 12 months by views/day
                         │
                    7. CATALOG   music collections in the engine's catalog
                         │
                    8. PUBLISH   existing playlist reconciler (diff only)
                         ▼
                 SmartTube sidebar (pinned playlists)
```

### What the engine already provides

| Need | Existing piece |
|---|---|
| List a channel's uploads cheaply | `engine/src/youtube/client.ts` (channels → uploads playlist → playlistItems → batched videos.list, 1 unit per call) |
| Video details: duration, region restriction, privacy | Same client; `revalidate.ts` re-checks kept videos |
| Daily quota budget, pause until next Pacific day | `engine/src/quota.ts`, `publishing.dailyBudgetUnits` |
| Reconcile a playlist to a desired list | `engine/src/publish/youtube-playlists.ts` (plan → delete → move → insert; crash-safe; dry run by default) |
| OAuth for the user's account | `engine/src/youtube/oauth.ts`, `pnpm youtube-login` (already done) |
| Storage with migrations | `engine/src/store.ts` (`node:sqlite`, versioned migrations, backups) |

### What music adds

- **Label mirror:** full uploads per label channel, stored in new tables; incremental after the first run.
- **Wikipedia anchor:** MediaWiki API (`action=parse`) for "List of Hindi films of <year>" / "List of Telugu films of <year>".
- **Claude parse/tag:** `@anthropic-ai/sdk`, model `claude-opus-5-5`, Message Batches API (about half price, asynchronous) with structured outputs. Returns `song`, `film`, `singers`, `kind` (full video / lyrical / audio / jukebox / teaser / other), `release_year`, `mood`, `language`.
- **Notable list (Claude):** per year and language. Boost only. A song with no official video gets dropped, which catches invented songs automatically.
- **Ranking + roll-over** (below), producing music collections for the existing catalog/publisher.

### Ranking rules

- **Past years (older than 12 months):** group videos into songs (same song + film). Each song's score is its best video's views, ranked **within its release year only**, plus a boost if it appears in the notable list. Keep the top ~50 per year per language.
- **Last 12 months:** score = views per day since upload. A song qualifies once it's at least 7 days old and above a threshold `T`. `T` is tuned in the prototype so that roughly 60–100 songs a year qualify.
- **Roll-over:** when a song turns 12 months old, it leaves This Year and must make its release year's top 50 to stay in its mood playlist.
- **Video per song:** an official full video beats a lyrical video, which beats an audio upload. Among videos of the same kind, the most views wins. The video must be playable in the US (ADR-015) and at least 2 minutes long. Embedding-disabled videos are fine, because SmartTube plays them.
- **Playlist order:** newest release first, like the sports playlists. Use SmartTube's shuffle for variety.

---

## 3. Labels (starting set)

| Hindi | Telugu |
|---|---|
| T-Series | Aditya Music |
| Sony Music India | Lahari Music |
| Zee Music Company (2014+) | Mango Music |
| YRF | Sony Music South |
| Tips Official | T-Series Telugu |
| Saregama Music | Saregama Telugu |

Channel IDs are looked up once from their handles and stored in config (ADR-004: trust IDs, not names).

---

## 4. Constraints and budgets

### Shared YouTube quota (10,000 units per Pacific day, one Google Cloud project)

Sports measured 400–1,200 units a day (late Nov–early Dec 2026). **Sports keeps priority:**
music spends only what is left after a reserve for sports (starting point: 2,500 units).

| Operation | Cost | Notes |
|---|---|---|
| List uploads page (50 videos) | 1 | Full mirror of all 12 labels ≈ 2–4k units, once |
| Video details (50 videos) | 1 | Weekly refresh of catalog views ≈ 50 units |
| Add to playlist | **50** | **The bottleneck: about 150 additions/day after the sports reserve** |
| Remove from playlist | 50 | |
| Search | 100 | Avoided (fallback only, see risks) |

**Backfill pacing:** about 1,050 songs per language × 50 units ≈ 52k units, which is
**about 7 days per language**. The publisher already stops cleanly when quota runs out and
continues the next day. Steady weekly runs need about 30–60 additions.

### Claude cost

The Wikipedia film filter shrinks the candidate titles before Claude sees them. The full
backfill should cost roughly single-digit to low-tens of dollars with the Batches API; weekly
runs cost cents. The prototype measures the actual number first.

### Credentials

- YouTube API key and OAuth: **already in place** (`.env`, `data/secrets/youtube-token.json`).
- New: `ANTHROPIC_API_KEY` in `.env`, from the Claude Console. Billed separately from a Claude subscription; needs prepaid credits.

---

## 5. Commands (proposed)

```text
pnpm music mirror  [--lang hindi|telugu] [--labels t-series,...]
pnpm music anchor  --year 2012 --lang hindi
pnpm music curate  --year 2012 --lang hindi     # parse, tag, notable, rank
pnpm music recent  --lang hindi                 # last-12-months scoring
pnpm music weekly                               # incremental mirror → recent → roll-over → catalog → publish
```

Music collections go through the existing `catalog` and `sync-playlists` paths, so dry run
stays the default and the same reconciler owns every playlist.

**Scheduling:** a separate weekly Task Scheduler task (`scripts/register-music-task.ps1`,
Sunday night) that runs `pnpm music weekly` through the same hidden launcher pattern. During
backfill it is run by hand or daily until the catalog is filled.

---

## 6. Phases

### Phase 0 — Stopgap (no code)
- In SmartTube, hide the Music section and pin 3–4 official label playlists per language.
- Unpin them once the generated playlists exist.

### Phase 1 — Prototype (see §7)
Prove that ranking and tagging produce a playlist that feels curated for one language-year.

### Phase 2 — Foundation in the engine
- Store migration: label mirror, songs, music runs.
- Music config (`config/music.yaml`): labels, moods, caps, threshold `T`, sports quota reserve.
- Music collections in the catalog contract, published by the existing reconciler.

### Phase 3 — Hindi backfill (2005 → last year)
- `curate` per year; one review of the full catalog at the end to check for systematic errors.
- Create the 4 Hindi mood playlists + This Year; fill over about 7 days.

### Phase 4 — Telugu backfill
- Same with the Telugu labels and Wikipedia lists. Check Claude's parsing of Telugu titles
  (mixed script, transliterated film names).

### Phase 5 — Weekly automation
- Register the weekly task. Each run logs songs added and removed per playlist and the quota used.

### Phase 6 — Maintenance behavior
- A video that disappears (deleted, made private, region-blocked) is swapped for the song's
  next-best video, or the next-ranked song for that year (the revalidation pass already detects this).
- A label channel that stops uploading or changes handle is flagged in the run log.

### Phase 7 — TV setup
- Pin the 10 generated music playlists in SmartTube; unpin the Phase 0 stopgaps.

---

## 7. Prototype

**Question it answers:** do YouTube views + Claude + a Wikipedia anchor produce a 50-song
playlist for one year that feels hand-picked, with sensible moods?

**Scope:** Hindi, **2012**, three labels that dominated that year (**T-Series, Sony Music
India, YRF**), plus an optional last-12-months slice. A throwaway script under
`engine/prototype/music/` that reuses the engine's YouTube client and OAuth; nothing here
needs to be production quality, and it doesn't touch the sports database.

### Steps

| # | Step | Output |
|---|---|---|
| P1 | **Setup:** add `ANTHROPIC_API_KEY` to `.env` (YouTube credentials already exist) | Credentials working |
| P2 | **Mirror** the 3 labels' uploads into a separate prototype SQLite file. **Compare the listed count with each channel's video count** to check for a listing cap | Mirror; count check |
| P3 | **Anchor:** fetch "List of Hindi films of 2012" | ~150–250 film titles |
| P4 | **Pre-filter:** keep videos whose title fuzzy-matches a 2012 film | Candidate set (expect a few thousand) |
| P5 | **Parse + tag** the candidates with Claude (one batch, structured output) | song / film / kind / year / mood per video |
| P6 | **Notable list:** ask Claude for ~80 defining Hindi film songs of 2012 | Boost list |
| P7 | **Rank + dedupe:** group into songs, pick the best video each, score, keep the top 50 | `report-2012.csv` (rank, song, film, mood, views, kind, boosted?) |
| P8 | **Publish** a private playlist `Music TEST · Hindi 2012` (50 songs) plus 4 small mood playlists | Playlists visible in SmartTube |
| P9 | *(stretch)* **Recent slice:** the same labels' last-12-months uploads ranked by views/day; print the top 100 to choose `T` | `report-recent.csv` |

### Success criteria (judged on the TV and in the CSV)

- ✅ At least 45 of 50 are real songs from 2012 films (not trailers, jukeboxes, or other years).
- ✅ No song appears twice (full video and lyrical video of the same song).
- ✅ 8 of your own top-10 2012 songs are in the list.
- ✅ Moods feel right on a spot check of 20 songs (at least 17 of 20).
- ✅ Every video plays in SmartTube on the Onn box.
- 📏 Measured: Claude tokens and cost per year, quota units used, runtime. These are the
  inputs for the backfill budget.

### Prototype budget

- Quota: mirror ≈ 1–1.5k units + details ≈ 600 + playlist additions ≈ 5k. Fits one day
  alongside sports' reserve.
- Claude: one batch of a few thousand short titles + one notable-list call. Expect well under
  a few dollars; the actual number gets recorded.

### If it fails

| Symptom | Likely fix |
|---|---|
| Missing obvious hits | Add labels for that year (Eros Now Music, Tips), or weight the notable list more |
| Junk (promos, dialogue clips) | Tighten the `kind` filter and the minimum duration |
| Wrong-year songs | Require the Wikipedia film match and Claude's year to agree |
| Moods feel off | Revise the mood definitions in the prompt; add 2–3 examples per mood |

---

## 8. Risks and open questions

| | Item | Handling |
|---|---|---|
| ⚠ | **Uploads listing may stop around 20k videos** on huge channels (T-Series has more) | Checked in P2. Fallback: per-year search with `publishedAfter/Before` + `order=viewCount` (100 units/page, a few pages per year), only for gaps |
| ⚠ | **Claude's knowledge of the newest songs is thin** (training cutoff) | This Year ranks on views only; Claude only parses titles there |
| ⚠ | **Non-film Hindi songs** (indie, Punjabi-Hindi pop) miss the film anchor | Excluded by default; can be added later through the notable list plus views |
| • | Same song on two labels' channels | Dedupe on song + film identity, not channel |
| ? | Mood set | 4 moods by default; revisit after the prototype |
| ? | Balance per mood, or top 50 overall per year? | Default: top 50 overall; mood sizes follow naturally |
