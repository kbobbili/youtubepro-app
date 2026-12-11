# Music: chart playlists (New hits, Trending this week) — plan

Status: **built 2026-12-05** (user approved the Step 0 boards the same day); seeding (§7 step 4) waits for the user.
**2026-12-08 (user, ADR-027):** New hits and All time hits are no longer Charts sections (they stay on Home), and Trending is Top 25's Biggest jumps chip; the weekly history here now also feeds Charts' Top 25, Top 10 albums and Milestones: `charts-weekly.md`.
Build notes: §10. **2026-12-07 (user):** Biggest of all time is renamed **All time hits**; on Charts, New hits and All time hits each get their own Mood chips (Any mood / Party / Romantic / Soulful, with counts). New hits narrows its 25 in rank order; All time hits takes the top 50 within the mood and years. Each section remembers its mood; Go to list restores it. Canvas: "Music catalog dashboard redesign", row "Chart playlists" (boards `ChartListenBiggest`,
`ChartListenTrending`, `ChartListenNarrow`, `ChartsPlaylists`; sample numbers). Builds on `charts-health.md` (built) and `dashboard-remote.md` (focus model).

## 1. Problem

- **The chart lists are good playlists, but only Charts plays them.** Listening starts on Listen, where only the four
  mood tiles are offered. The user wants these lists as entry points in the main flow, like curated playlists on a
  streaming service, and still shown on Charts.
- **"Rising now" and "Gaining this week" read as the same thing.** Rising now is average views per day since release,
  so it shows the biggest new songs, not what is rising. Jaiye Sajana tops it at 1.5M a day averaged over 262 days.
  That average is dominated by launch week: it measures how big a song's launch was, not whether people play it now.
  New-music charts (Spotify weekly Top Songs, Billboard Hot 100) rank recent plays among recent releases instead.
- **Gaining this week, as built, cannot work.** It compares ranking snapshots, but:
  - the weekly run re-ranks only the last 12–24 months of films, so older years get no new snapshots and an old hit
    coming back can never appear;
  - a video's views are refreshed only every 25 days (`refreshAfterDays`), so week-to-week gains are mostly zero,
    then a jump.
- **Shown view totals are frozen for older years.** Every chart reads views from the ranking snapshot, and older
  years are never re-ranked, so Biggest of all time shows counts from the year's last ranking.

Scope note: Trending tracks catalog songs only. An old song outside its year's catalog that comes back still cannot
appear; the catalog already holds each year's top songs, so this is accepted.

## 2. Decisions (user, 2026-12-05)

| Decision | Detail |
|---|---|
| Rising now → **New hits**, redefined | This Year songs ranked by **views gained last week** (§4.3), like a weekly new-music chart. The lifetime daily average is used only until the first weekly gains exist. |
| Replace Gaining → **Trending this week** | Catalog songs of **any film year**, ranked by **momentum**: this week's gain against the song's own usual weekly gain (§4.2). Not raw gain, which would repeat Biggest of all time (user). |
| Real weekly view history | The weekly run re-reads catalog songs' views and keeps one count per song per week. |
| **Numbers are current; ranks are as of the year's ranking** | Every view count the dashboard shows (Charts, Listen, Years, Artists) is the song's latest `music_videos` count. Catalog membership, rank, the cut and each year's order still come from the ranking snapshot (§6). |
| Chart lists on **Listen** | A second row of tiles beside the moods. Choosing one works like a mood tile: the list below changes; Play and Shuffle play it. |
| Charts keeps them | Charts still shows every section. Both pages build each list from the same function, so the numbers always agree. |
| Dashboard only | Chart playlists are not published to YouTube. SmartTube keeps the mood playlists only. Publishing stays a separate, later decision. |

This replaces the `charts-health.md` §2 rule "Nothing from Charts appears on Listen, Years or Artists". The
redesign's "no recommendations" rule (`dashboard-redesign.md`) still holds. These lists are not personal and not
"more like this". They are view-ranked lists the user picks, like a mood, and nothing appears beside a playing list.

## 3. Listen

**Superseded on the Mixer (2026-12-06, `dashboard-mixer.md`):** the chart tiles below are no longer on the Mixer (formerly
Listen); New hits and Biggest of all time stay on Home and the Charts page. Recent chart queues still replay.

```text
Listen
  Recent        Romantic · 2010–14   New hits   …
  Moods         This Year · Party · Romantic · Soulful
  Charts        New hits · Trending this week · Biggest of all time
  Years chips   (only for lists that allow them)
  <title>  [Play N] [Shuffle]
  rows …
```

| Tile | List | Narrowing | Row meta | Size |
|---|---|---|---|---|
| New hits | This Year songs, top 25 by last week's gain (§4.3) | Mood chips on Charts (2026-12-07) | "+2.1M this week" | 25 |
| Trending this week | catalog songs, up to 25 by momentum (§4.2) | none | "+1.4M · 7× usual" | ≤ 25 |
| All time hits (was Biggest of all time) | catalog songs, top 50 by views | Mood chips (Charts, 2026-12-07), Years chips (All / 2020s / … / From – to) | views, 1B+ / 500M+ tags | 50 |

- **Tiles**: the same tile component and size as the moods, with a chart icon instead of the mood colour. The count
  shows the list size. Trending is hidden whenever no song qualifies (§4.2).
- **Focus** (`dashboard-remote.md` §3): Listen becomes Recent → mood tiles → chart tiles → Years → Play/Shuffle → rows.
  The two tile rows are separate bands, so Down from a mood tile lands on the selected chart tile, or on the first one.
- **Remembered choice**: Listen's scope gains the chart keys (`new_hits`, `trending`, `biggest`).
- **Recent**: started chart queues are stored as `{ kind: 'chart', lang, chart, era? }`. Old entries with
  `chart: 'rising'` are read as `new_hits`.
- **Remote ▶ / P** on a chart tile starts it, as on a mood tile.

**Open (§9):** more list types (Best of a year, This week in past years, Artist essentials). Not in this plan's scope
unless the user adds them.

## 4. Weekly view history (engine), Trending and New hits

**What changes:** once a week the music run re-reads the view counts of every tracked song and saves them with the
date. Trending and New hits compare those saved counts week against week.

```text
weekly run:  views (new) → films → mirror → recent years → catalog
               │
               videos.list for tracked songs, 50 per call
               │
               music_videos.view_count updated  +  one music_view_history row per song
```

- **Runs first.** Trending needs one reading every week, so `views` runs before the expensive steps and cannot be
  starved by them. It reads the previous catalog. Because it comes before the mirror, the rows it reads are fresh and
  the 25-day refresh skips them, so no song is paid for twice.
- **Tracked songs:** every catalog song (both languages) **plus every song in the latest snapshot of the years the
  weekly run re-ranks**. Without the second group, catalog songs would get fresh counts each week while the songs just
  below the cut kept counts up to 25 days old, and the cut would lean toward songs already in. Trending itself ranks
  catalog songs only.
- **Schema v6:** `music_view_history (video_id, checked_on TEXT /* quota day, YYYY-MM-DD Pacific */, view_count INTEGER,
  PRIMARY KEY (video_id, checked_on))`. Append only; a second run on the same quota day overwrites that day's row.
  `checked_on` is the quota day **the run started on**, for every row it writes, so a run that crosses midnight is
  still one collection cycle. The step reports how many tracked songs it read and how many it was meant to read.
- **Step `views`** (`engine/src/music/`): calls `videoDetails` in batches of 50, updates `music_videos` the same way
  `refreshStale` does (so a removed video is marked unavailable), and writes the history rows. Recorded as its own
  `music_runs` step, so Health and Problems see it.
- **Command:** `pnpm music views` runs the step alone. Used once to seed the first week, then only by the weekly run.
- **Not affected:** the ranking rules, the cut, the playlists and the 25-day refresh of other mirrored videos.

### 4.1 Weekly gains (sampling)

History can hold irregular readings: a manual run mid-week, a missed week, a partial run. Gains are computed from
non-overlapping intervals only.

- **Interval chain:** start at the song's newest reading; step back to the newest reading at least `TREND_MIN_DAYS`
  (6) older; repeat from there. Each step is one interval. Readings skipped in between are ignored, so a rerun never
  creates a second, overlapping week.
- **Normalised:** every interval's gain is scaled to 7 days (`gain × 7 ÷ days`), a 6-day interval as much as a
  13-day one. An interval longer than `TREND_MAX_DAYS` (14) is not a weekly gain and ends the chain.
- **Valid:** an interval with zero or negative gain is a frozen or corrected count. It is never used, neither as this
  week's gain nor in the baseline, and it **also invalidates the next interval**, whose jump is likely a catch-up
  rather than real growth.
- **Fresh:** a song's current interval counts only if its newest reading is **from the latest collection cycle** (the
  newest `checked_on` in history) **and** that cycle is within `TREND_STALE_DAYS` (9) of today. So every song on a
  list shows the same week: a song a partial run missed drops out until the next run reads it, rather than showing
  last week's gain as this week's. If collection stops, the whole cycle goes stale and the lists empty.

### 4.2 Momentum (the Trending ranking)

**Momentum = this week's gain ÷ the song's usual weekly gain.** A song trends when it is gaining much faster than it
normally does, whatever its size.

- **This week's gain:** the song's newest interval (§4.1), if it is valid and fresh.
- **Usual weekly gain:** the **median of the valid intervals before it in the chain, at most `TREND_BASELINE_WEEKS`
  (4)**. A song needs at least 1 such prior interval, so a song needs **two valid weekly gains** (three readings)
  before it can trend. There is no lifetime-average fallback: it over-rates old hits (launch burst) and under-rates
  slow burners, so the first lists would be wrong. The baseline uses 1, 2, 3 and then 4 prior gains as history
  grows; there is no switch-over point.
- **Eligible** (separate from ordering): gain ≥ `TREND_MIN_GAIN` (100k) **and** momentum ≥ `TREND_MIN_MOMENTUM` (2×).
  A song at or below its usual pace never appears, however large.
- **Order:** eligible songs by momentum descending; ties by this week's gain. Up to 25; **fewer when fewer qualify**.
- **Empty state:** no eligible song this week → the tile and the Charts section are hidden, the same as before the
  first data. Health still shows the last check (§6), so "hidden" can be told apart from "broken".
- **Row meta:** "+1.4M · 7× usual" (gain, then momentum rounded to one decimal under 10×, whole numbers above).
- **Example:** an old 2012 song that usually gains 200k a week gains 1.4M this week → 7× usual, it trends. A 1B-view
  hit adding its normal 5M → 1× usual, below 2×, it does not. A new song is near its usual pace by definition, so New
  hits, not Trending, is where new songs show.
- **Hypotheses** (one constant block, tune after a few weeks of data): `TREND_MIN_DAYS = 6`, `TREND_MAX_DAYS = 14`,
  `TREND_STALE_DAYS = 9`, `TREND_MIN_GAIN = 100_000`, `TREND_MIN_MOMENTUM = 2`, `TREND_BASELINE_WEEKS = 4`.

### 4.3 New hits (weekly gain)

**New hits = This Year songs by views gained last week.** It answers "what new music are people playing now", where
Trending answers "what is beating its own normal pace" and Biggest of all time "what has the most views".

- **Songs:** the This Year collection (already limited by `thisYearMinAgeDays` and `thisYearMinViewsPerDay`).
- **Last week's gain:** the song's newest interval (§4.1), valid and fresh, normalised to 7 days. A song needs two
  readings, so New hits works about one week after seeding.
- **Order:** gain descending; ties by total views. Top 25. Songs without a fresh, valid interval are left out. No
  momentum threshold and no gain floor: this is a volume chart.
- **Row meta:** "+2.1M this week".
- **Fallback:** when no This Year song has a fresh, valid interval (before the first weekly gains, or if collection
  stops), the list falls back to views per day since release, with row meta "1.5M a day". Health shows the
  collection state (§6), so the fallback is visible there.

**Cost:** about 3,400 catalog songs (Hindi 2,222, Telugu 1,171) plus the re-ranked years' snapshot songs not already in
the catalog (2025–26 hold about 1,700 ranked songs across both languages, many already in the catalog) → about
80–100 videos.list calls, about 100 YouTube units a week. It runs inside music's weekly budget, so sports keeps
priority (ADR-021), and stops cleanly at the budget like every other step. Songs a partial run missed are not fresh
(§4.1) and sit out that week.

**Data growth:** about 4,500 rows a week, about 235,000 a year. Small for SQLite; no pruning planned.

## 5. Charts page fixes

- **Rising now → New hits**, ranked by last week's gain (§4.3). Row meta "+2.1M this week" ("X a day" while on the
  fallback).
- **Trending this week** replaces Gaining, at the **top** of the page (the most "now" list), hidden when no song
  qualifies. Row meta "+1.4M · 7× usual" (§4.2). Play N · Shuffle, N = songs that qualified.
- **Order:** Trending this week · New hits · Biggest of all time · Year in songs · Artists on top · Mood through the
  years.
- **One source:** the Charts sections and the Listen tiles call the same list builders (`chartData`), so a list never
  differs between pages.
- No "Open in Listen" link from Charts: Listen's tiles are the way back to a list (no extra links, user rule).

## 6. Data (`dashboard.ts`, `/api/data`)

- `languages[].rising` → `languages[].newHits: { basis: 'week' | 'day', songs: { videoId, gain?, perDay? }[] }`
  (`basis: 'day'` is the fallback, §4.3). `risers()` stays as the fallback, renamed `newHitsByDay()`.
- `languages[].gaining` → `languages[].trending: { since, until, songs: { videoId, gain, usual, momentum }[] } | null`, read from
  `music_view_history` instead of ranking snapshots. The snapshot-based `gaining()` is removed.
- **Current view totals** ("numbers are current; ranks are as of the year's ranking"): every song row in
  `/api/data` (`years[].songs`, `collections`, chart lists) gets its `views` from `music_videos.view_count` when that
  is newer than the snapshot (`views_checked_at` after the snapshot's `created_at`). Membership, `rank`, `kept`, the
  cut and the order of a year's songs are untouched: they stay snapshot decisions. Biggest of all time re-sorts by the
  current count; the New hits fallback's per-day figure uses it too. One song shows one number on every page.
- **Health:** the weekly card shows, per language, the latest collection cycle's date and its **coverage**: tracked
  catalog songs with a reading on the latest cycle out of catalog songs (computed from the history table), plus how many songs are eligible for Trending and
  New hits. Because only songs read in the latest cycle are fresh (§4.1), this one number covers both collection and
  freshness. A partial run shows below 100%; a stopped collection shows an old date.

## 7. Work

0. **Canvas boards** (stop for approval): `Listen — moods and charts` (chart tiles row, Biggest with Years chips
   selected), its narrow-window version, and the updated `Charts` board (Trending first, New hits). Same canvas,
   row "Chart playlists".
1. **Engine:** schema v6, the `views` step, `pnpm music views`, and the step **first** in `weekly()`. Tests: tracks
   catalog songs plus re-ranked years' snapshot songs; one row per song per quota day, same-day rerun overwrites;
   removed videos marked; budget stop leaves partial rows; the following mirror refresh skips rows just read.
2. **Server:** current-total overlay; `newHits()` and `trending()` from history. Tests:
   - new hits: ranked by last week's gain; a song without a fresh interval left out; no fresh interval for any song
     → `basis: 'day'` fallback; an old-film song never appears (This Year only);
   - sampling: no history → null; two readings (one gain) → null; three readings 7 days apart → ranked; a mid-week
     rerun does not add an interval; a 6-day and a 13-day interval both normalised to 7 days; a 20-day gap ends the
     chain;
   - freshness: latest cycle 10 days old → null; a partial run → a song it missed is excluded even though its last
     reading is only 7 days old, and songs it reached rank normally; a run crossing Pacific midnight writes one
     `checked_on`; Health coverage reports the partial run below 100%;
   - validity: a zero or negative interval is excluded and invalidates the next one (frozen count then catch-up does
     not trend);
   - baseline: median of 1, 2, 3, then the latest 4 prior gains; the fifth-oldest is not used;
   - eligibility: gain under 100k dropped; momentum under 2× dropped (a 1B song at 1× never appears); fewer than 25
     eligible → shorter list; none eligible → null; ties by gain;
   - overlay: a newer `music_videos` count replaces the snapshot's in years, collections and charts; an older one
     does not; rank, membership and a year's order unchanged.
3. **Page:** Listen chart tiles and their focus band; shared list builders; Recent `chart` kind with the `rising`
   alias; Charts renames, order and Trending section; Health coverage line.
4. **Seed:** run `pnpm music views` once (about 100 units). New hits switches to weekly gain after the next weekly
   run (two readings); the first Trending list needs three readings, so it appears about two weeks after seeding. Ask the user before running it, as with other quota-spending runs.
5. **Docs:** `charts-health.md` (Rising/Gaining superseded, link here); `dashboard-redesign.md` (Listen tiles);
   `dashboard-remote.md` §3 Listen order; `plan.md` (command list, weekly steps, schema); `07-decisions.md` (resolve
   the open line; record the Charts-on-Listen change); `12-tv-app/plan.md` §3 (chart tiles on TV Listen).

## 8. Verification

- `pnpm typecheck` and `pnpm test` pass.
- Engine: `pnpm music views` on the live database records about 4,500 rows and about 100 units in the quota ledger;
  a second run the same day changes no row count.
- Browser (agent-browser, port 4175, never 4173), Hindi and Telugu, 1440 and 800 px:
  - Listen shows the chart tiles; each starts the right list; Biggest's Years chips narrow it; Recent gains and
    replays chart queues, including an old `rising` entry;
  - keyboard only: mood tiles → chart tiles → Years → Play by arrows; focus survives the poll;
  - Charts: Trending first when fed history, hidden without it; New hits shows "this week" with history and "a day"
    without; lists equal Listen's; an older year's counts on Years match the same songs on Charts;
  - no helper text; mouse use unchanged.

## 9. Risks and open points

- **The first real Trending list appears about two weeks after seeding.** Until then the tile and the section stay
  hidden. Accepted in exchange for dropping the lifetime-average baseline, which would have mis-ranked the first lists.
- **YouTube view counts lag and are sometimes frozen or corrected.** Handled in §4.1: such intervals are never used and
  the catch-up interval after them is skipped.
- **Momentum's first weeks are noisier.** With one or two prior gains the median is a weak estimate of usual pace. The
  2× threshold limits the damage; the baseline reaches 4 gains about five weeks after seeding.
- **The list can be short or empty.** With a 2× threshold and a 100k floor, quiet weeks may have few songs, Telugu
  especially. That is intended (no filler); tune the constants if it is empty most weeks.
- **Rank and count can disagree in older years.** A year's order is its last ranking, but its counts are current, so
  #3 can show more views than #2. Accepted: one number per song everywhere is clearer than two, and re-ranking old
  years would reshuffle playlists meant to be stable.
- **New hits falls back silently in the UI.** If collection stops, the list returns to views per day. The row meta
  changes ("a day" instead of "this week") and Health shows the stale collection, so it is visible without helper
  text.
- **Momentum is harder to read than a plain count.** The row shows both numbers ("+1.4M · 7× usual") so the ranking is
  visible without explanation text.
- **The 100k floor is a guess.** Too low lets noise in (Telugu has smaller numbers than Hindi); too high leaves only
  big songs. Check both languages' lists after the first real week; a per-language floor is the likely fix.
- **More list types** (Best of a year, This week in past years, Artist essentials): need the user's decision.
- **Publishing chart playlists to YouTube** would make them playable in SmartTube, but costs quota on every change.
  Separate decision.

## 10. Build notes (2026-12-05)

- **Coverage comes from the history table, not `music_runs`.** The weekly run records all its YouTube units on one
  run id, so a per-step row would not say which songs were read. Health counts catalog songs with a reading on the
  latest cycle; a partial run or a stopped collection turns the weekly card amber once a first cycle exists.
- **Engine:** `engine/src/music/views.ts` (tracking set, collection, intervals, freshness, `trending()`, `newHits()`);
  schema v6 in `engine/src/store.ts`; `views` is the first step of `weekly()` and a budget stop there halts the run;
  `pnpm music views [--lang]` runs it alone under `music.lock`. The step updates `refreshed_at`, so the mirror's
  refresh skips the rows it just read.
- **Server:** the overlay is applied after the catalog is built, so This Year membership (views per day) is still a
  snapshot decision; `musicCatalog()` in `curate.ts` is shared by the catalog file, the tracking set and the dashboard.
- **Page:** Listen has two labelled tile rows, Moods and Charts, each its own focus band (entering a row lands on its
  selected tile, or on its first when the choice is in the other row). Only Biggest shows Years. Chart figures use a
  wider column ("+1.1M · 7× usual", "+132K this week", "4M a day"); chart titles wrap to two lines in narrow windows.
  Old Recent entries (`rising`, `gaining`) are renamed on load, so replaying one never adds a duplicate chip.
- **Live database:** migrated to v6 (backup `data/prod/backups/sportscenter-v5-2026-12-06T000952584Z.db`). A dashboard
  server started before the migration keeps the old code and reports "engine expects v5": restart it.
- **Verified:** typecheck and 399 tests; browser at 1440 and 800 px, Hindi and Telugu, against the live database (no
  history: Trending hidden, New hits "a day") and a copy seeded with four fake weekly readings (Trending first on
  Charts and on Listen with identical lists, New hits "this week", Health coverage "2,075 of 2,222", Telugu "Not
  collected"); keyboard: mood row ↓ chart row ↓ Years, ↑ back to the mood row.
