# Music dashboard redesign (2026-12-05)

Status: **built 2026-12-05** (`engine/src/music/dashboard.html`, `pnpm music dashboard`). The remote (D-pad) layout
(`dashboard-remote.md`, built the same day) replaces the header-first layout described here: Play and Shuffle now sit
in an action row after the narrowing bar, and the side rail is a collapsible 72 px menu. The data side
(`engine/src/music/dashboard.ts`, `/api/data`) stays and is extended only where noted. Build notes: §8. Phones (below
600 px wide, or a phone turned sideways) get their own layout: `dashboard-mobile.md`.

**Design canvas (source of truth for the look):** "Music catalog dashboard redesign",
https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud (private to the user). Artboards: Listen, Search, Years, Health
(Browse row); Player — full video, list strip and Player — list pulled up (Play row); Shared side rail.
The canvas uses sample data and colour blocks where a thumbnail was not fetched; the build uses live data.

## 1. Why

The old page put language, view, mood, a "Songs per year" what-if dropdown and search in one crowded header, and moods
appeared twice (side menu playlists and a top mood bar). Thumbnails in a big grid were loud (label artwork stamped with
"460 MILLION VIEWS", "FULL VIDEO", "4K"). The floating player was small.

## 2. Principles (user decisions, 2026-12-05)

- **One home per control.** Side menu = places. Top = search, with the language switch in the top-right corner. Moods =
  the playlist tiles on the Mixer (Listen until 2026-12-06). Nothing appears twice.
  (Narrowing by mood and years: one bar on every song list, §9, user 2026-12-05.)
- **No helper text.** No explanatory sentences, mock-up notes, legends or "how this works" lines on screen. Labels and
  data only (headers like "902 songs · 2005–2026").
- **No "Open on YouTube" link or button** anywhere.
- **Small thumbnails in every song row** (64×36, `https://i.ytimg.com/vi/<id>/mqdefault.jpg`, lazy-loaded) on all
  screens: Mixer, Search, Years, Albums, Artists, Favorites, Daily Mix, the player strip and the pulled-up list (user).
  Large tiles appear on Home only (`dashboard-home.md`, user 2026-12-06); every list a tile opens keeps the rows. The
  one big picture is the video itself in the player.
- **The playlist is the queue.** No recommendations or "more like this" rows; they pull the user out of the list.
- Dark theme; the same structure must later carry over to a TV app (`docs/12-tv-app/plan.md`).

## 3. Visual system

| Token | Value |
|---|---|
| Background / panel / raised | `#0E0F13` / `#16181E` / `#1A1C22`, lines `#23252D`, `#2A2D36` |
| Text / secondary / dim | `#ECEDEF` / `#A3A7B2` / `#7D8290` |
| Accent (primary button) | `#FF7A59` on `#1A0E0A` text |
| Moods | This Year `#A6D84A`, Party `#F5A524`, Romantic `#F0719B`, Soulful `#5DB7F0` (Feel-Good publishes in Soulful) |
| Type | Figtree (body), Space Grotesk (headings, numbers); sizes and the choose panel / selection card grouping: `dashboard-look.md` |

Touch targets ≥ 44 px, visible keyboard focus, real `<button>`/`<a>`/`<input>`; text contrast ≥ 4.5:1.

## 4. Layout and screens

```text
BROWSE   Home ── Mixer ── Albums ── Years ── Artists ── Charts ── Health   (+ Search; side rail + main column;
         mini bar at the bottom while playing)
            │ click a song / Play: plays in place (preview or column, mini bar; phones: mini bar only)
            │ click the bar, or expand (on the bar, the preview or the column)
            ▼
PLAY     Full video + list strip  ⇄  List pulled up
            │ Esc / back
            └──► the Browse screen you came from (mini bar keeps playing)
```

### Side rail (every Browse screen)
App name "Media Center" with a screen-and-play icon (user, 2026-12-05: Sports highlights will join this app later, so the
name is not music-specific); places: Home, Mixer, Albums, Years, Artists, with Charts at the bottom (Artists last since 2026-12-07; Health left the menu 2026-12-07 and is linked from the foot of Charts); a small status
card at the bottom: years curated and today's YouTube quota (used / limit). The rail never holds moods or filters.
Since 2026-12-06 (`dashboard-home.md` §9) the Hindi / Telugu switch (remembered in `localStorage`) sits in the top-right
corner of the page, spelled out (हिंदी / తెలుగు); "Listen" is renamed **Mixer** (the internal place key stays `listen`).
The app opens on **Home**, or on the page its URL names (ADR-028, 2026-12-08).

### Listen
- One search box at the top ("Songs, films, artists" on every width since `dashboard-look.md`; `/` focuses it).
- Four mood tiles: This Year, Party, Romantic, Soulful, each with its song count; the selected tile is filled with its
  mood colour. Tiles are the only way to pick a playlist.
- A second row, **Charts** (`chart-playlists.md`): New hits, Trending this week (hidden until it has songs), Biggest
  of all time, each with an icon and its count; the selected chart tile is light with dark text. Only Biggest shows
  the Years chips; rows show the chart's figure ("+1.1M · 7× usual", "+132K this week").
- Playlist header: title, "N songs · 2005–2026" (This Year: "125 songs · last 12 months"), Play all, Shuffle.
- Song rows in the collection's own order from the engine, which is the order the published playlist plays: mood
  playlists grouped by film year (newest first, then views); This Year newest release first (no year groups; the canvas
  heading "Fastest rising" is superseded). Each row: number, thumbnail, song + film · year,
  singers · music director, views, a "more" button. The playing row is highlighted.
- Mini bar (sticky bottom) while something plays, in three zones (2026-12-05, user): thumbnail, song, film · singers on
  the left; previous / pause / next centred over the progress line; "Romantic · 7 of 902", the video-preview toggle and
  the expand button on the right (the queue label drops below 1000 px). A click anywhere on the bar opens the player,
  except on its buttons and the progress line.
- Video preview (laptop only; 2026-12-05, user): while the player is closed, the video keeps playing in a 320 × 180 box
  floating above the bar's right end. On hover it shows expand and ✕ on top, previous / play-pause / next in the
  middle and the progress line (seekable) at the bottom; expand opens the player, and so does a click anywhere on the
  video away from the controls (2026-12-08, user; it played or paused before). The mouse wheel over the video sets
  the volume, up louder and down quieter, 5 per notch, and the speaker's slider slides out while it moves (2026-12-08,
  user). In the open player a click on the video closes it back down (2026-12-08, user); play/pause stays on its button
  and Space. The Now playing column's video has the same controls, without ✕. Before a song starts
  (loading, or cued after a reload) its thumbnail covers YouTube's own big play button. ✕ or the bar's toggle
  hides it, and the choice is remembered (`mc.pip`). It is the one YouTube player box, shrunk in place by CSS: never
  moved in the page, which would reload the video. The bar keeps its thumbnail with the preview showing.
- Now playing column (wide windows only; 2026-12-05, user chose "Monitor A"): at 1600 px and up, while something plays and the player is closed, a 440 px column runs from the top of the window to the mini
  bar (which then spans the full width) as a right-hand rail: the left menu's tint, its left and right edges tinted like the list boxes' borders with the playing song's mood colour (canvas board C,
  user; a floating box looked stuck beside the scrolling list). The page grows to meet it. The
  video docks at its top (the same player box as the preview, moved by CSS; the floating preview and its toggle are not
  shown), behind it a blurred glow of the video's thumbnail. Below: the song, then
  - on any page that does not list the queue: **Up next**: the whole queue, scrollable end to end (songs before the playing one greyed),
    opening on the playing song; a click plays that song; the 60 s refresh never moves a list the user scrolled;
  - on the queue's own page (the page lists the same songs, any order): chips for mood, views and its rank in that
    year; singers, music directors (open their artist pages) and lyricists; then **Film**: name, release date, song
    count, Open album, and the film's TMDB synopsis (up to seven lines), with no source label or Read more link (user). The synopsis is read on demand: the dashboard server calls TMDB
    (`movie/{id}`, the `.env` read token, never sent to the page) at `/api/film?id=`, keeps it in memory for the life of
    the server and never stores it; no token or a TMDB failure simply leaves the section out. Songs carry `tmdbId`.
  Laptops (below 1600 px) and phones are unchanged.

**Listener pages show songs, not pipeline terms (2026-12-05, user).** "Ranked", "in the catalog", "below the cut",
snapshot versions and "curated" appear only on Health. Every other page counts *songs* (the catalog songs, §5) and
shows film years: Search has no below-the-cut checkbox, artists read "163 songs · 2006–2026", a Year page lists that
year's songs most viewed first (no rank column, cut line or faded rows), the Years map has no Ranked, Catalog or This
Year columns, and the menu's curated/quota box is gone. The bullets below that mention those terms describe the
first build and are superseded on these points.

**A Mood column on every song list not already narrowed to one mood (2026-12-05, user).** Years and Search had it;
now This Year, New hits, Trending, Biggest of all time, the Charts year top 10, an artist page set to Any mood, and the
player queue (when it holds more than one mood) show it too, as a mood dot and name before Views. A mood playlist
or a list with a mood chip picked has no Mood column. Wide windows only: phones never show it, and below 720 px the
New hits and Trending charts drop it so the song name keeps its room.

### Search
- Typing in the search box searches **the whole language** (all years, song, film, singer, music director, lyricist), never just
  the selected year or artist. Results grouped by year, newest first, then views; Play all and Shuffle play the results.
- Mood chips with counts (Any mood · 184, Romantic · 122 …) narrow the results; this is the only mood filter outside Listen.
- By default results are **catalog songs** (§5, "In the catalog"). An "Include songs below the cut" checkbox adds every
  other ranked song, shown faded.
- A matching artist gets a card: name, role, "162 songs in the catalog · 289 ranked" (catalog count by the §5
  definition), Play songs, Open artist; other matching names as links.
- "Also 7 in Telugu →" switches language and keeps the query.
- Clearing the search returns to the screen you were on.

### Years
Superseded 2026-12-05 by `dashboard-years.md` (one page: pick a year or an era, then mood, Play, songs). The original
description follows.
- A horizontal strip of year tabs (2026 … 2005) with ranked counts replaces the old side list.
- Header: year, "320 ranked · 100 in the catalog" — the second number is the actual catalog count for that year (§5),
  not the configured size, so thin years, recent years and incomplete snapshots show the truth. "Play" plays that
  year's catalog songs in rank order.
- Ranked rows: rank, thumbnail, song + film, singers, playlist (mood dot + name), views. A labelled cut line at the
  configured size ("Top 100"; Telugu "Top 50"). Each row's emphasis comes from catalog membership, not its rank: songs
  not in the catalog are faded. Films still inside the 12-month window carry a small "This Year" tag (they reach the
  mood playlists only at their anniversary). If the latest snapshot is incomplete, the page shows the snapshot the
  catalog uses.

### Artists
Singer / music-director list (from the existing credits, plan §5.10) and an artist page with their songs in the catalog,
most viewed first, Play and Shuffle. Not drawn on the canvas: follow the Listen row style. Since 2026-12-08 the list page opens with mood bubbles: `dashboard-artists.md`.

### Health
Superseded 2026-12-05 by `charts-health.md` (built): a listener **Charts** page joins the places, Health becomes an
internal page at the bottom of the menu, and the playlist-size preview, its banner and `/api/data` parameters, and the
runs table with Claude cost are removed. The text below is the original design, kept for history.
- Cards: years curated per language (22-cell strip), YouTube quota today (used of limit, sports reserve line), artist
  credit coverage (Hindi singers, Telugu singers, music director).
- **Preview playlist size** (replaces the old "Songs per year" dropdown): "Now: Hindi 100 a year, Telugu 50. Preview
  only." Songs-per-year number, a "For years" select (All years / From 2015 on / Before 2015), presets 30 / 50 / 75 /
  100, Preview. The preview applies to **the selected language only**, and only to the chosen years: other years keep their
  configured size and the other language is untouched. While a preview is active every screen shows a slim banner with
  Reset. The existing `/api/data` cut (`split`/`recent`/`older`, applied to both languages) cannot express this: extend
  it with a language and a year range (e.g. `?lang=hindi&size=75&from=2015`) and resolve every other year from config.
  Config is never written. An active queue is not changed by starting or resetting a preview.
- Recent runs table: step, language, started, result, YouTube units, Claude cost.

### Player (Play row)
> **Layout superseded (2026-12-06, user; built 2026-12-06):** the top fade, the controls row, the queue label with
> **List ↑** and the strip below are replaced by one control deck: `dashboard-player.md` (canvas row "Player
> controls"). The behaviour rules below (auto-hide, list pulled up, keys, embedding refused, queue rules) still apply.

Two states of one screen; the YouTube IFrame player fills the window in both.

**Full video + list strip (default).** Shown whenever playback starts and after every jump.
- Top fade: back button, song title, "film · year · singers · Music <director>".
- Bottom fade: previous / pause / next, progress with times; "Romantic · 7 of 902" and a **List ↑** button; a strip of
  7 neighbouring songs from the current list (current one larger with a mood-colour ring, played ones faded). Clicking
  a strip song plays it.
- **Auto-hide (user):** with no mouse or key input for ~3 s, the top fade, the controls **and the strip** all hide,
  leaving only the video; any mouse movement or key brings them back.

**Strip targets:** clicking a strip song plays it (and does not open the list); only **List ↑** or the ↑ key opens
the list.

**List pulled up.** Opened by List ↑ or the ↑ key.
- Video moves to the top ~44 % and keeps playing; the current playlist slides up below, scrolled to the playing song,
  with header (mood dot, name, count) and transport controls. Header in three zones like the deck (2026-12-06, user):
  name and count left, Previous / Play / Next centred, ⌄ (hide the list) on the right where the queue chip opens it.
- Closes (back to full video) when: a song is picked (it plays), ↓ / Esc / the ↓ button, or **~8 s without input**
  (user: auto-close like the strip; scrolling or moving the mouse resets the timer). After it closes, the strip's
  ~3 s auto-hide applies as usual.

**Auto-hide and focus:** timers pause while keyboard focus is inside the controls, the strip or the list, or the pointer
is over them; they restart when focus or the pointer leaves.

**Keys:** Space play/pause, ←/→ seek, Shift+←/→ previous/next song, ↑ open list, ↓/Esc close list, Esc on the full
video → back to Browse (mini bar keeps playing). `/` focuses search on Browse screens. Shortcuts never fire while
focus is in a text field (search, number inputs), where keys type normally.

**Embedding refused** (YouTube error 101/150): skip to the next song and show a brief toast ("Skipped: <song>, can't play
here"). No YouTube link. If a whole pass through the queue fails (every song refused), stop and show "Nothing in this
list can play here" instead of looping.

**Queue rules.**
- Starting playback takes a **snapshot** of the queue: the list of video IDs in play order (list order, shuffled order,
  or search results), its label ("Romantic", "Search “arijit”"), the index and the playback position.
- The 60-second data poll never rebuilds or reorders the active queue; new data only updates the screens. Changing
  language, mood, search or preview while playing does not change the queue: it changes only when the user plays
  something else.
- The snapshot is saved in `localStorage` (IDs, label, index, position, shuffle flag). After a reload the player
  restores it **paused** at the saved position; if the browser blocks autoplay (`onAutoplayBlocked`), show the paused
  state with a Play button rather than an error. Saved IDs no longer in the catalog are dropped on restore.

## 5. Data and engine notes

- Keep `dashboardData()` and `/api/data` (read-only, no lock, 127.0.0.1). The page polls every 60 s; refreshing data
  must never interrupt playback.
- Playlist songs carry no credits; join them with the per-year songs by video ID (as the old page did), or add credits
  and thumbnails-ready fields to `CatalogCollection` songs in `dashboard.ts`.
- Per-language size: `cfgCut` in `dashboardData()` still uses the language-less `ranking.songsPerYear` for its display
  defaults (Telugu shows 100 instead of 50). Fix it so the Health card and Years header show 100 for Hindi, 50 for Telugu.
- **"In the catalog" (one definition, used everywhere):** a song is in the catalog when its video ID is in at least one
  collection of that language returned by `/api/data` (This Year or a mood playlist), deduplicated by video ID. Do not
  use the per-year `kept` flag (it excludes recent songs) or `inWindow` (it includes recent songs that missed This Year)
  for membership. Search results, artist counts, Years header counts and row emphasis all use this definition. A
  preview changes the collections, so membership follows the preview.
- Player state follows the queue rules in §4.
- Stays a single static page served by `dashboard.ts` (no build step) unless a change to that is agreed; split the JS
  into sections (state, data, screens, player) for readability.

## 6. Out of scope

Artist playlists (not wanted now), publishing, any write from the dashboard, the TV app (`docs/12-tv-app/plan.md`).

## 7. Done when

- Every screen on the canvas exists with live data, for Hindi and Telugu.
- Search covers all years; moods appear as Listen tiles and in the narrowing bar (§9).
- Player: both states, the strip, auto-hide of strip and controls (~3 s) and auto-close of the list (~8 s), keys, embed-refused skip, mini bar, resume after reload.
- Browser checks also cover: strip click plays without opening the list; controls stay visible while focused; shortcuts
  don't fire while typing in search; a 60 s poll during playback leaves the song and queue alone; reload restores a
  paused, playable state; empty search results; a queue where every video refuses embedding stops after one pass;
  a Hindi preview leaves Telugu unchanged.
- No helper text, no YouTube link.
- Checked in a real browser (`pnpm music dashboard`, http://localhost:4173), at desktop width and at ~800 px.
- `pnpm typecheck` and `pnpm test` pass.

## 8. Build notes (2026-12-05)

- `/api/data` takes `?lang=<language>&size=<n>[&from=<year>|&until=<year>]` for the preview (`parsePreview`); the
  old language-less `split`/`recent`/`older` what-if is gone. Each language now reports its configured
  `songsPerYear` (Hindi 100, Telugu 50) and the quota reports `budget`, `reserve` and `reserveUntil`.
- `/api/data` takes about 5 s and returns about 6 MB on the full catalog, so requests can overlap (poll, preview,
  reset): the page applies only the newest response.
- The YouTube embed is drawn taller than its box so YouTube's own title bar and "More videos" / logo strip (shown
  while paused) stay out of view; a transparent layer over the video takes clicks (play/pause) and mouse movement
  (auto-hide), so nothing inside the embed is clickable.
- Clicking a below-the-cut song on Years plays that year's full ranked list; a catalog song plays the year's catalog
  songs in rank order (the same queue as Play).
- The row "more" button opens the song's singers, music directors and year.

## 9. Browse by mood × years × artist (approved and built 2026-12-05)

Superseded in layout by the remote (D-pad) order (`dashboard-remote.md`, built): the narrowing bar now sits above an
action row with the title, Play and Shuffle, and "From – to" uses year steppers instead of dropdowns.

User ask: today Listen does moods, Years does years and an artist page ignores moods, so combinations ("Romantic
from 2010–14", "Arijit Singh's party songs", "2012 Party") can't be browsed or played. Canvas row "Browse together"
(artboards Listen — mood × years, Years — mood map, Year — 2012 × Romantic, Artist — mood × years).

- **One scope, three ways in.** Every song list has a scope: mood, years and artist. Listen enters by mood, Years
  by year, Artists by artist; all land on the same song list, and the title names the scope ("Romantic · 2010–14").
- **One narrowing bar** under the header of every song list (Listen, Year, Artist, Search): chips for the
  dimensions the page did not fix, each with its count. Mood: Any / Party / Romantic / Soulful. Years: All / 2020s /
  2015–19 / 2010–14 / 2005–09 / From–to. No order switch (user, 2026-12-05): playlists keep their published order (newest year first, most viewed within
  a year); artist pages list most viewed first. This replaces
  §2's "moods appear only as Listen tiles and Search chips" with "narrowing lives in one bar, the same on every list".
- **Years becomes a map:** year rows grouped by era, columns Party / Romantic / Soulful / This Year with catalog counts
  and a bar. A year opens the year (ranked, cut line, mood chips); a cell opens year × mood; an era row's cell opens
  era × mood; a column header opens the mood. Replaces the 22-tab strip as the Years landing.
- **Listen tiles follow the years chip** (counts per era; This Year dims outside the 2020s).
- **Play says what it plays:** "Play 219"; the queue label carries the scope ("Romantic · 2010–14 · 3 of 219").
- **Recent** (approved): the last four queues you started in this language, one row, one tap to restart (a shuffled one
  reshuffles). Your own history, not recommendations; stored as the scope that built it, so a restart plays today's
  catalog.
- Data: no engine change; the page already has year, mood, singers and music director on every song. Scope state is
  kept per place and in `localStorage`.

