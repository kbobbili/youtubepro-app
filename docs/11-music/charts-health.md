# Music dashboard: Charts page and internal Health page: plan

Status: **built 2026-12-05** (user approved the canvas boards the same day). Build notes: §9.
**Superseded in part (2026-12-08):** the Charts sections are now Top 25 this week, Top 10 albums this week, Milestones, then Year in songs, Artists on top and Mood through the years: see `charts-weekly.md` (ADR-027).
**Superseded in part (2026-12-05):** Rising now became **New hits** (last week's gain) and Gaining this week became
**Trending this week** (momentum from a weekly view history), both also shown as tiles on Listen: see
`chart-playlists.md`. The Rising and Gaining rules below are kept as history.
Builds on `dashboard-redesign.md` (visual system, rows, player) and `dashboard-remote.md` (page order, menu, focus
model). Code: `engine/src/music/dashboard.html` (page) and `engine/src/music/dashboard.ts` (`/api/data`).

## 1. Problem

Today's Health page mixes things a listener never needs (the playlist-size preview, a runs table with Claude costs)
with half of what an operator needs. The user asked for two pages:

- **Charts**, for listening: what's rising, the biggest songs, who's on top. In the main menu.
- **Health**, internal: is the pipeline working, and does anything need me? Desktop only, out of the listening flow (on phones: through More, `dashboard-mobile.md` §2).

## 2. Decisions (user, 2026-12-05)

| Decision | Detail |
|---|---|
| Split into two pages | **Charts** (listener-facing) and **Health** (internal). |
| Charts sections | Rising now · Biggest of all time · Year in songs · Artists on top · Mood through the years. |
| Gaining this week | Added automatically once ranking history exists (≥ 2 complete snapshots of a year, ≥ 6 days apart); **hidden** until then, never shown empty. |
| No Labels section | The label-share chart is industry trivia, not listening. |
| Every chart plays | Each song chart has Play N and Shuffle and is a queue like any other list (Recent remembers it). |
| Charts stays on its page | Nothing from Charts appears on Listen, Years or Artists (keeps the "no recommendation rows" rule). |
| Health at the bottom of the menu | Below the places, above the Now playing footer. Not part of the TV app. **Changed 2026-12-07 (user):** Health left the menu (rail and phone More sheet); Charts took its slot at the bottom of the rail, and a "Health" link sits at the foot of the Charts page. Health opens with a "‹ Charts" back link, and the rail keeps Charts current while it is shown. **Changed 2026-12-07 (user):** Charts left the bottom of the rail and sits in the places list between Artists and History. |
| Removed | Preview playlist size (card, the slim banner on every page, the `/api/data` preview params), the Recent runs table and its Claude cost column. |
| Canvas first | Boards are drawn on the design canvas and approved before the build. |

Hard rules that still apply: labels and data only (no helper sentences, no "Open on YouTube"); 64×36 thumbnails in
rows, never tile grids; read-only dashboard, no music lock, 127.0.0.1 only; Hindi and Telugu everywhere.

## 3. Charts page

Menu: Listen · Years · Artists · **Charts** (icon: a rising line). The page reads top to bottom, the same as every
other page (choose → narrow → act → list). Language follows the menu switch.

| Section | Contents | Data (all exists today unless noted) |
|---|---|---|
| **Rising now** | Top 25 songs of the This Year playlist by **views per day since release** (`views / max(1, days since releaseDate)`). Row meta: "1.2M a day". Play 25 · Shuffle. | This Year collection, `views`, `releaseDate` |
| **Gaining this week** | Top 25 catalog songs by views gained since the snapshot ≥ 6 days older (any film year, so a resurging old hit shows). Row meta: "+4.1M". Hidden until history exists. | **New:** per-video views from two ranking snapshots (§5) |
| **Biggest of all time** | Top 50 catalog songs by views, with the Years chips from the narrowing bar (All / 2020s / … / From – to). "1B+" / "500M+" tags on rows. Play N · Shuffle. | catalog songs, `views` |
| **Year in songs** | `◀ 2012 ▶` stepper; that year's top 10 catalog songs by views; its top singer and top music director (most catalog songs that year, ties by total views; OK opens the artist page); a mood mix bar (Party / Romantic / Soulful counts, colours from the visual system). Play 10. | year songs, credits, moods |
| **Artists on top** | Singers / Music directors switch; **All years / Last 12 months** switch; top 10 by total catalog views. Row: initials avatar, name, songs, total views; OK opens the artist page (scoped to the window when "Last 12 months"). | credits, catalog songs |
| **Mood through the years** | One compact 100 % stacked bar per film year (2005 → now): share of Party, Romantic, Soulful in the mood playlists. A segment opens that Year page with that mood. Count and share on hover/focus. | mood collections by film year |

Recent: chart queues are remembered like any other. Recent stores the recipe that built a queue, and `fromRecipe()`
knows only `listen`, `year`, `artist` and `search`, so add a `chart` kind (`{ kind: 'chart', lang, chart, year?,
era?, role?, window? }`) that rebuilds the chart from today's data.

Rules: song sections use the existing row component (`listenRow`, one focus stop, ⋯ on focus/hover). Section headings
are labels only ("Rising now"), no explanatory lines. Empty language data shows the section's heading with "No songs"
(same as other pages). Use the `dataviz` skill for the mood chart and the mood mix bar.

Focus (remote model, `dashboard-remote.md` §3): sections are bands top to bottom; each section's action row
(Play/Shuffle) comes before its rows. Add a `charts` case to `initialFocus()` (first Play) and `screenKey()`.
Long sections are short (≤ 50 rows), so no chunked rendering is needed.

## 4. Health page (internal)

Desktop only; at the bottom of the menu. Read-only. On phones it opens from the More sheet (`dashboard-mobile.md` §2).

**4.1 Status strip.** One verdict line ("All good" / "2 need attention"), then cards that turn amber only when
something needs the user. Thresholds are hypotheses (CLAUDE.md): put them in one constant block in the page.

| Card | Shows | Amber when |
|---|---|---|
| Weekly run | last weekly run per language, result, next due (+7 days) | older than 8 days, or its last step failed |
| Years curated | Hindi 22/22, Telugu 22/22 (22-cell strip as today) | any year incomplete or pending |
| Label mirror | channels listed, newest complete listing | any listing unfinished, or newest older than 8 days |
| View counts | when views were last refreshed (oldest / newest) | oldest older than 8 days |
| YouTube quota today | used of music's limit; sports reserve line (as today) | music above 90 % of its limit |
| Playback | catalog songs removed or blocked in the US | above 0 |

**4.2 Problems.** Music runs in the last 7 days whose status is not `ok` (`failed`, `budget_limited`,
`quota_exhausted`, `degraded`, or unfinished with no status): step, language, year, started, status, YouTube units.
A short list; nothing when there are none (the strip already says "All good"). No Claude cost anywhere.

**4.3 How the catalog is built.** Per language:
- **Funnel:** label uploads mirrored → read as film songs (tagged with a film, not excluded) → ranked (in the
  catalog's ranking snapshots) → in the catalog. Counts with bars.
- **Exclusion reasons:** grouped counts (`not_listed:YYYY` grouped as "Not on the track list"; `not_song`, `remix`, …
  with readable labels).
- **Track lists:** composer match / exact year / rejected / not found.
- **Artist credits:** the existing coverage card, moved here.

Real numbers on 2026-12-05, for scale: 186,977 uploads mirrored; tags Hindi 30,311 (13,061 excluded), Telugu
21,012 (9,884 excluded); 3,393 catalog songs, 0 removed or blocked; 584 mirrored uploads blocked in the US overall.

## 5. Data (`dashboard.ts`, `/api/data`)

- **Remove the preview:** `Preview`, `parsePreview`, the `preview` field and the `perYear` override; the server's
  query parsing; the page's `S.preview`, banner, `previewQuery()`, Preview/Reset handlers. Update
  `engine/test/music-dashboard.test.ts` (it tests `parsePreview` and the preview cut).
- **Replace `runs`** with `problems` (§4.2) and add **`health`**:
  - `weekly`: the last weekly run per language. Find how `pnpm music weekly` is recorded first
    (`engine/src/music/pipeline.ts` `weekly()` writes per-step `music_runs` rows: films, mirror, recent, catalog…).
    If there is no single weekly record, derive it from the newest run of the weekly chain's last step per language,
    or add a `weekly` row in the pipeline (an engine change: keep it minimal and tested).
  - `mirror`: from `music_mirror_progress` (lists, unfinished, newest/oldest `completed_at`).
  - `views`: oldest / newest `music_videos.views_checked_at` for videos in ranked songs.
  - `playback`: catalog video IDs with `available = 0` or `playable_us = 0`.
  - `funnel`, `exclusions`, `tracklists` per language: SQL aggregates over `music_videos` (language from the
    channel's entry in config), `music_tags`, `music_tracklists`; ranked and catalog counts from data already built.
- **Add `gaining`** per language: for each year, the latest complete snapshot and the newest complete snapshot at
  least 6 days older (`music_rankings.songs_json` carries views per video). Gain = views now − views then, per video,
  for catalog songs. `null` when no year has two such snapshots. Parse at most two snapshots per year per language.
- Everything else for Charts (risers, all-time, year, artists, mood shares) is computed in the page from data it
  already has.
- `/api/data` is ~6 MB and ~5 s today: keep the new aggregates as single SQL queries and check the response time
  doesn't grow noticeably.

## 6. Work

0. **Canvas (approval gate).** On the "Music catalog dashboard redesign" canvas (artifact
   `79e8d6ed-f88f-4589-ae91-6450c72f3ffc`; read its `SKILL.md` first, then follow the existing Remote boards'
   style), add a row "Charts & Health" with boards `Charts` and `Health` (1440 wide) and update the menu component
   (`RemoteRail`: Charts in the places, Health at the bottom). Sample data is fine. Stop and get the user's approval.
1. **Data**: §5, with unit tests for: risers order, gaining (two snapshots → gains; one snapshot → `null`),
   problems filter, funnel/exclusion grouping, preview removal.
2. **Menu**: Charts place; Health moved to the bottom (above the Now playing footer, still in the Tab and arrow
   order).
3. **Charts page**: §3.
4. **Health page**: §4; remove the preview card, banner and runs table.
5. **Docs**: `dashboard-redesign.md` (Health section → this plan; the preview is gone), `docs/11-music/plan.md`
   (command list line for `pnpm music dashboard`, the Health/preview mention in the build notes),
   `docs/07-decisions.md` (resolve the open line), `docs/12-tv-app/plan.md` (Charts is a candidate for the TV app's
   Browse section; Health stays desktop-only). Status here → built, with build notes.

## 7. Verification

- `pnpm typecheck` and `pnpm test` pass (378 today, plus the new tests).
- Real browser (agent-browser; `AGENT_BROWSER_SESSION=dash-redesign`; `open` before `set viewport`; port 4173 is the
  user's own server, so use a free port such as 4175). Hindi and Telugu at 1440 and 800 px:
  - Charts: every section renders with live data; Play on Rising now and Year in songs starts the right queue and
    Recent gains it; Years chips narrow Biggest of all time; the year stepper; artist rows open the artist page; a
    mood-chart segment opens Year × mood; Gaining this week is hidden (no history yet) and appears when two snapshots
    ≥ 6 days apart exist (unit test covers the data; the page logic can be checked by feeding a fake `gaining`).
  - Keyboard only: reach every section and play one by arrows; focus ring visible; focus survives the 60 s poll.
  - Health: status strip, Problems (today's budget-limited runs should appear), funnel; an amber card (check with a
    temporarily lowered threshold, then restore it); no preview banner on any page; no Claude cost anywhere.
- No helper text, no YouTube link. Mouse use unchanged.

## 8. Risks and open points

- **"Gaining this week" waits for history.** All snapshots so far are from 2026-12-05; the first gains appear after
  the second weekly run (around 2026-12-12) for years re-ranked that week.
- **Views per day favours very new songs** (a 3-day-old song with one burst ranks high). This Year already requires
  a minimum age (`thisYearMinAgeDays`), so Rising now inherits that floor.
- **Weekly-run detection** may need a small engine change (§5); keep it read-side if possible.
- **Payload size**: more fields on an already large response; measure before and after.

## 9. Build notes (2026-12-05)

- **Canvas:** row "Charts & Health" on the design canvas: boards `Charts`, `Charts — Gaining this week (once ranking
  history exists)` and `Health (internal, desktop only)`; `RemoteRail` gained Charts and moved Health to the bottom (and
  now says "Media Center", as built). Sample data is real Hindi data from 2026-12-05 except the Gaining rows.
- **Decisions at approval (user):** full lists in every chart section (25 / 50 / 10 / 10, no "show all"); the Health
  verdict counts amber cards only, Problems shows its own count.
- **Weekly run detection needed no engine change:** `pnpm music weekly` already records one `music_runs` row with step
  `weekly` and the languages it covered (`hindi,telugu`); the page reads the newest one per language. None exists yet,
  so the Weekly card is amber ("Not run yet") until the first weekly run.
- **Rising now is computed on the server** (`risers()` in `dashboard.ts`, `languages[].rising`), not in the page, so its
  order is unit-tested. Everything else on Charts is computed in the page.
- **`/api/data`:** `preview` and `runs` are gone; new `problems`, `health.weekly`, `health.mirror`, and per language
  `rising`, `gaining` (null until history) and `health` (funnel, exclusions, track lists, playback, view checks). The
  response stays about 5.9 MB and about 2 s on the full catalog (measured against the old response: same size).
- **One view per Charts section:** each section (`data-sec`) has its own Play, Shuffle, rows and ⋯ list; focus keys
  carry the section, so focus survives the 60 s poll on the right section's Play and a song in two sections keeps its
  place. Back from a row goes to its own section's Play.
- **Recent:** chart queues are stored as `{ kind: 'chart', lang, chart, era?, year? }` and rebuilt from today's data.
- **Artists on top, "Last 12 months":** songs whose film was released in the last 365 days; the artist page opens on
  those calendar years (for example 2025–26).
- **Year in songs** opens on the newest year before the current one; the top singer and music director open the artist
  page; Play only (no Shuffle), as drawn.
- **Mood chart:** direct labels at the right of the last column (no legend, per the no-legend rule); the mood colours
  pass the colour-blind and contrast checks and fail only the even-lightness check on the dark panel, so segments keep
  2 px gaps and every segment has a label on hover and focus.
- **Health thresholds** are one constant block (`HEALTH` in the page): weekly 8 days, mirror 8 days, views 8 days,
  quota 90 %. Checked amber by lowering the quota threshold in the browser, then restored.
- **Verified:** `pnpm typecheck`; `pnpm test` 381 passed (5 new: risers order, gains with one / too-close / two
  snapshots, problems filter, weekly detection, funnel and exclusion grouping; the 2 preview tests removed). Real
  browser (agent-browser) at 1440 and 800 px, Hindi and Telugu: every section renders; Play on Rising now and Year in
  songs starts the right queue and Recent gains it (and replays it); Years chips narrow Biggest of all time; the year
  stepper keeps focus on ◀; an artist row opens the artist page; a mood segment opens Year × mood; Gaining appears with
  a fed `gaining` and stays hidden when empty; focus survives a forced poll; no sideways scrolling at 800 px; no
  preview banner, no Claude cost.
