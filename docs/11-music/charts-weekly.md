# Music dashboard: Charts as "what's winning, and what changed"

Status: **built 2026-12-08** (user approved the canvas boards the same day). Canvas: "Music dashboard: Charts page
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
| **Top 25 this week** | Catalog songs of any year by views gained this week; each row: place, movement (▲n, ▼n, =, NEW, BACK), song, credits, gain, weeks on the chart, best place | ♥ · All years · This year · Biggest jumps | Yes |
| **Top 10 albums this week** | Films by the summed weekly gain of their songs; each row: place, movement, album, year · songs counted, music, gain, weeks. A row opens the album | All years · This year | No (as Albums) |
| **Milestones** | This week: songs that passed 100M, 500M or a billion ("Crossed"), then the five nearest their next mark ("Next to cross": views → mark, a bar, and the time to it at this week's gain). 1B club: every song over 1B, most viewed first | ♥ · This week · 1B club (count) | Yes |
| Year in songs, Artists on top, Mood through the years | As before | As before | As before |

- **Removed from Charts:** New hits, All time hits and the Trending section. Trending lives on as Top 25's
  **Biggest jumps** chip (momentum, `chart-playlists.md` §4.2), shown only when a song qualifies.
- **This year** means the This Year playlist's songs (an album counts when one of its songs is in it).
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
- **Recent and Go to list:** Top 25 is chart `week` (`top`), Milestones chart `miles` (`mile`). Older Recent entries
  still replay: New hits and All time hits open Home's list of the same mood, Trending opens Top 25 on Biggest jumps.
- Unchanged: the ♥ filter on every song chart; numbers are current views (`chart-playlists.md` §6).

## 4. Open

- Thresholds are hypotheses: 25 and 10 places, five next-to-cross songs, the milestone set. Revisit after a few weeks
  of real movement (the next-to-cross list is today mostly songs just under 100M).
