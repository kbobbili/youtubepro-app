# Music dashboard: Charts as "what's winning, and what changed"

Status: **built 2026-12-08** (user approved the canvas boards the same day). **Amended 2026-12-08 (direction C, built
the same day):** time chips on both charts, the Recent 1B club, Year in songs retired, and a Home row into the charts
(§5); canvas boards "C · Home" and "C · Charts". Canvas: "Music dashboard: Charts page
rethink", https://claude.ai/artifact/A12nyTJS4swVwbkvMRSLze (private to the user; sample numbers). Where the canvas and
this page differ, this page wins. Supersedes the Charts section list in `charts-health.md` §2 and the Charts part of
`chart-playlists.md` (New hits and All time hits as Charts sections). Code: `engine/src/music/views.ts` (`weekGains`),
`engine/src/music/dashboard.ts` (`weeks` in `/api/data`), `engine/src/music/dashboard.html` (page).

## 1. Why

New hits and All time hits opened from Home and again from Charts, so half of Charts repeated Home. The user's split
(2026-12-08):

- **Home: "what should I play?"** Tiles and mixes, one tap to play. New hits and All-time hits stay here.
- **Charts: "what's winning, and what changed?"** Places, movement and milestones, built on the weekly view history
  the weekly run already keeps (`chart-playlists.md` §4).

## 2. The page, top to bottom

| Box | What it shows | Chips | Plays |
|---|---|---|---|
| **Top 25 Songs** | Catalog songs of any year. **This week:** by views gained this week; each row: place, movement (▲n, ▼n, =, NEW, BACK), song, credits, gain, weeks on the chart, best place. **Last 3 months:** by the total gained over the weeks kept; no movement; weeks on the weekly chart and best weekly place ("—" if never on it) | ♥ · This week · Last 3 months · Biggest jumps (This week and Last 3 months always; Biggest jumps only when a song qualifies) | Yes |
| **Top 10 Albums** | Films by the summed gain of their songs, This week (place, movement, album, year · songs counted, music, gain, weeks) or Last 3 months (place, album, year · songs counted · best weekly place, music, total). A row opens the album | This week · Last 3 months (always) | No (as Albums) |
| **Milestones** | This week: songs that passed 100M, 500M or a billion ("Crossed"), then the five nearest their next mark ("Next to cross": views → mark, a bar, and the time to it at this week's gain). **Recent 1B club:** songs seen joining the 1B club in the history kept, latest first (badge 1B, "Joined Dec 3"), then every other song over 1B, newest release first | ♥ · This week · Recent 1B club (count) | Yes |
| Artists on top, Mood through the years | As before | As before | As before |

- **Removed from Charts:** New hits, All time hits and the Trending section. Trending lives on as Top 25's
  **Biggest jumps** chip (momentum, `chart-playlists.md` §4.2), shown only when a song qualifies.
- **Year in songs retired (user, 2026-12-08).** Views are lifetime totals, so it listed "the most viewed songs of
  2012's films", which the Mixer on one year already plays (ADR-030), and it answered neither "what's winning" nor
  "what changed". Its top singer and top music director sat in the Mixer's header when one year was chosen, until the
  user removed them on 2026-12-10 (`dashboard-fixes-2026-12-10.md` F3). Its mood mix was dropped there too: the
  Mixer's mood chips already count it. Old Recent entries
  of it open the Mixer on that year.
- **No release-year filter (user, 2026-12-08).** The All years / This year chips are gone from both boxes: the
  chart is already "this week", so a film-year filter read as a contradictory time window, and new releases are
  New hits' job on Home.
- **Colours and stickers** (`dashboard-peek-art.md`): Top 25 coral with the rising bars; albums in the Albums gold
  with the sleeve and CD; Milestones cyan `#4FD1D9` with a mountain peak and flag (the gold record looked like All time
  hits, and gold is the Albums colour).
- **Phone:** each row shows the place over its movement, left of the picture; line two holds the figure and weeks.

## 3. Rules

- **Server sends gains, the page ranks.** `weekGains` (views.ts) returns the chart weeks (`cycles`: the fresh cycle,
  then each week's start, newest first, as far back as the kept history: about 13 weeks), every tracked song's valid
  gain per week (`gains`), where the newest week starts (`since`) and this week's milestone crossings (`crossed`). The
  page builds both charts from that (the `charts-core` block, tested in `music-charts-page.test.ts`), so a chip
  ranks its own songs and movement compares like with like.
- **A week's chart:** items with a valid gain that week, most first (ties by id), the top 25 (songs) or 10 (albums).
  Movement compares with last week's chart; **NEW** is a first week on the chart, **BACK** a return after a week off.
  Weeks on the chart and best place count the weeks kept.
- **Before movement exists:** with one week of gains, places show without movement, weeks or best. With no weekly gain
  at all (the first week of history, as on 2026-12-08), both charts fall back to **views a day since release**, catalog
  songs only, figure "x a day", header "Per day". The first real week arrives with the 2026-12-12 weekly run; movement
  with the one after.
- **Milestones:** 100M, 500M, then every billion. A song that crossed this week is not also listed as next to cross.
  Time to the next mark: "Within a week", "About a week", "About N weeks" (up to 26), "Months away"; none without a gain.
- **Last 3 months:** every item's valid gains summed over the weeks kept (about 13: the view history keeps 93 days),
  most first (ties by id), the top 25 or 10, no movement. The chip is always shown (user, 2026-12-08): with one week
  it ranks as This week does, and before any weekly gain both chips show the views-a-day fallback. The Play row's dates run from the oldest week's start (`from`) to the newest cycle. Until about
  March 2027 the window is shorter than three months; it grows a week per weekly run.
- **Recent 1B club:** `joined` (views.ts) lists songs whose readings go from under to at or over a billion within the
  history kept, with the first reading over it. Readings, not valid intervals: a crossing is a fact whatever the gain.
  Before any crossing is seen the list is simply every 1B song, newest release first.
- **Recent and Go to list:** Top 25 is chart `week` (`top`; `span: 'q'` for Last 3 months), Milestones chart `miles`
  (`mile`; `club` is the Recent 1B club). Older Recent entries
  still replay: New hits and All time hits open Home's list of the same mood, Trending opens Top 25 on Biggest jumps.
- Unchanged: the ♥ filter on every song chart; numbers are current views (`chart-playlists.md` §6).

## 5. Home's charts row

- **Where:** a row named **Trending now** after Recent (Made for you and Recent share a band on the web) and before
  New hits (user, 2026-12-08). Not "Trending hits": the row holds albums too, and "hits" is New hits' and All-time
  hits' word.
- **Tiles:** **Top 25** ("Songs this week", coral) and **Top 10** ("Albums this week", the Albums gold), the Made for
  you / New hits size, one picture each: the Top 25's #1 song; the #1 album's most viewed song other than that one,
  so the two never show the same frame.
- **Two doors, one list:** a tap opens a page with only that box (its chips, Play and rows as on Charts), on This
  week; ‹ in the box title returns to Home (user, 2026-12-08: the tile's page, not the whole Charts page to scroll).
  Routes `#/<language>/top-25` and `#/<language>/top-10`; an album opened from Top 10 returns to it. No link across to
  Charts: the Charts tab is the other door. Remote ▶ on the Top 25 tile plays it, as on the other list tiles.

## 4. Open

- Thresholds are hypotheses: 25 and 10 places, five next-to-cross songs, the milestone set. Revisit after a few weeks
  of real movement (the next-to-cross list is today mostly songs just under 100M).
