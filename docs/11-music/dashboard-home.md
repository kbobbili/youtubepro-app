# Music dashboard: Home

**Drawn by (P4c, 2026-12-12):** tiles, round tiles, cards, sections and the scroll arrows are `ui/tile.js` +
`ui/tile.css`; how many tiles each row shows stays in `home-people.css` (`p4c-shared-components.md` §14).

Status: **approved for build, 2026-12-06** (user, after reviews by Claude and Codex). The defaults for §10 are in §10.
No engine, playlist, weekly-run or YouTube quota change. The dashboard server gains its first writes, for favorites
(§6.3), in a store of its own; the optional artist photo source is §7.3.

**Design canvas:** "Music catalog dashboard redesign", https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud, row "Home:
entry tiles in rows; the Mixer (today's Listen) stays off Home". Open questions are on the orange sticky beside the row.

| Artboard | Shows |
| --- | --- |
| [`HomeWeb`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-HomeWeb) | Home on the web: every section in order, language switch top right |
| [`HomeDailyMix`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-HomeDailyMix) | The Daily Mix page: the split bar, a label on each row saying where its song came from, hearts. The ratio and length are adjustable tweaks |
| [`HomeFavorites`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-HomeFavorites) | The Favorites page (mood switch), hearts on rows and in the mini bar |
| [`HomeMobile`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-HomeMobile) | Home on a phone: rows that scroll sideways, Home as the first bottom tab |

## 1. Why

The dashboard opens on Listen, which is a mixer: pick a mood tile, narrow by years, play. That suits a listener who
already knows what they want, but not one who just wants to press play. Music apps such as JioSaavn open on a page of
ready-made entries (new hits, mixes, moods, eras, artists), each one tile and one click. Home gives the dashboard that
starting page from data we already have. Listen stays as the **Mixer** for building your own queue.

A grid of tiles is also how a TV app is navigated with a D-pad, so Home carries over to the TV plan (`docs/12-tv-app/plan.md`)
better than lists do.

## 2. Decisions so far (user, 2026-12-06)

- **Section order:** Made for you (+ Recent) → Trending now → New hits → New albums → Moods → Eras → Artists → All-time hits
  (New albums added 2026-12-06, `home-new-albums.md`; Made for you moved to the top 2026-12-06, user; Trending now,
  Top 25 and Top 10 tiles that each open a page with only that chart box, added 2026-12-08 after Recent, `charts-weekly.md` §5).
- **The Mixer is not on Home.** Today's Listen page becomes the Mixer, reached from the menu.
- **One Daily Mix,** made from new hits, favorites and all-time hits. The ratio and the randomness are still to be
  decided (§5).
- **The Daily Mix is not personalized** to listening taste for now: no play history and no taste model.
- **Favorites is a new feature across the whole app,** not just a Home section (§6).
- **The language switch moves out of the left menu to the top-right corner** of the app (user liked it on the boards).
- **Favorites are stored on the dashboard server,** so every device sees the same list. The store method is §6.3.
- **Hearted album-only songs count as favorites,** in the Daily Mix too (§3, §6.2).
- **The moods repeating across rows is fine for now;** more moods are coming (§8).
- **Phone tabs:** Home, Mixer, Albums, Years, More. Artists moves into More, next to Charts and Health.
- **Recent moves to Home** (user, 2026-12-06, `dashboard-mixer.md` §3): beside Made for you on the web as a 2 × 2 grid,
  under it on phones; never the Daily Mix. The Mixer no longer shows Recent.
  **2026-12-07 (user):** Recent keeps the last 12 queues per language, shown as up to three 2 × 2 pages that scroll
  sideways (‹ › on the web, swipe on phones, the D-pad moves between pages; up/down stays on a page while it can).
- **Mood rooms are undecided** (§8). Settle a finite set of moods first, so the lines between them are clear. Then
  decide how to combine JioSaavn's human-curated lists with Claude's tagging.

## 3. Rules Home keeps

- **Song lists are unchanged.** Every list a tile opens keeps the small-thumbnail rows (`dashboard-redesign.md` §2). The
  rule "never a grid of large tiles" changes **for Home only**. That needs a recorded decision before build.
- **No helper text, and no pipeline words.** Tiles carry a title and a count ("38 songs", "Sat, Dec 6 · 50 songs"),
  nothing else.
- **Only songs the dashboard already plays.** Home adds no new source of songs. Catalog tiles hold playlist songs only.
  Favorites are the one exception: a hearted album-only song (from an album page, `dashboard-albums.md`) counts as a
  favorite everywhere, and that includes the Daily Mix (user, 2026-12-06).
- **The moods repeat across rows for now.** New hits, Moods, Eras and All-time hits all show the same three moods. The
  user accepts this until more moods are added (§8).
- **Nothing is published to YouTube.** The Daily Mix and Favorites play in the dashboard's own player, which costs no
  YouTube quota. Three daily mixes published as YouTube playlists would have cost about 7,500 units a day, against the
  quota sports has priority on.
- Per language: Home follows the हिंदी / తెలుగు switch like every other page.
- **A faint background on Home itself (user, 2026-12-07).** Eight faint contour lines sweep across the top as long,
  gentle arcs (no tight curves near the corner; user, same day) over a soft orange and pink glow, and fade out before the second row. They appear on Home only, not on its list
  pages. The lines are drawn once in the page (no image file). The user chose this from six options on a design canvas,
  then asked for fainter lines and fewer of them.
  **Since 2026-12-07 (user):** the glow, without the lines and about twice as strong (it was too faint to notice), shows at the top of every other page
  too (Mixer, Albums, Years, Artists, Charts, History, Favorites and Home's list pages), except Health. On a mood list it
  takes that mood's colour. The contour lines stay on Home itself, so Home still feels like the front door.

## 4. Sections

Counts on the boards are samples.

| # | Section | Tiles | Each tile opens | Period |
| --- | --- | --- | --- | --- |
| 1 | **Made for you** | Daily Mix + Favorites (always); no per-mood Favorites tiles (user, 2026-12-07: the Favorites page's mood switch covers it) | The Daily Mix page (§5) or Favorites on All (§6) | — |
| 2 | **New hits** | 3: Party, Romantic, Soulful | That mood's songs from the last 12 months, in the New hits order (`chart-playlists.md`) | Last 12 months |
| 3 | **New albums** | Up to 12 films released in the last 6 months with 2+ songs: the 12 most played this week, shown newest release first (`home-new-albums.md`) | The album page; ▶ plays the album | Last 6 months |
| 4 | **Moods** | 6: Party, Romantic, Soulful, then Dance, Workout, Road trip (three of the slots §8 reserved) | A mood: that mood, most viewed first. A tag: every tag song within these years, most viewed first, no cap (`moodtag:<tag>`, its own list, apart from All-time's; `mood-corrections-and-tag-moods.md` B.3); no minimum size | The current decade to last year, at least 3 calendar years (2020–2025 today; `home-moods-eras.md`) |
| 5 | **Eras** | Earlier eras × the moods, trimmed by Moods (today 9: 2015–19, 2010–14, 2000s) | That era × mood scope, as the Mixer already plays it | By era |
| 6 | **Artists** | 8 circles: top singers and music directors by views | The artist page | All years |
| 7 | **All-time hits** | 6: Party, Romantic, Soulful, then Dance, Workout, Road trip | Moods: that mood within Biggest of all time. Tags: the top 50 by views of the songs JioSaavn's editors put in that kind of list (`jiosaavn-tags.md`); a tag with no songs hides its tile | 2005 to now (not shown: no year range on All-time hits anywhere, user 2026-12-08) |

Notes:
- **Which lists are new.** Eras tiles open existing Mixer scopes. Three kinds of list are new, though each is a simple
  cut of catalog songs: New hits × mood (This Year filtered to the mood, in New hits order), Moods × the Moods range, and
  All-time hits × mood (the top 50 *within* the mood, while Biggest of all time is the top 50 overall). The Daily Mix
  and Favorites are new features.
- **Moods and Eras split the years** (`home-moods-eras.md` §3): Moods covers the current decade up to last year, at
  least 3 calendar years (borrowed from the previous decade early in a decade); Eras cover the earlier decades, trimmed
  by Moods: the newest past decade in halves ("2015–19", "2010–14"), older ones whole ("2000s" = 2005–2009 today). Each mood-playlist song is on one tile;
  current-year New hits, which also sit in their mood playlist, are on New hits only.
- Telugu has at most 50 songs a year, so its tiles hold fewer songs. No tile drops out unless it is empty.
- **Favorites always has a tile.** The Favorites tile opening All is always shown, even with no favorites (it then
  opens an empty Favorites page). Otherwise a new user, or one who has hearted only album songs (no mood), would have
  no way in. Mood Favorites tiles follow the empty-tile rule.
- **`[MOOD]` slots are board annotations only.** They mark where future moods go and are never built as controls.

## 5. Daily Mix

### 5.1 Composition

Each day there is one mix of N songs (boards: 50), drawn from three pools:

| Pool | Source | Default share (boards) |
| --- | --- | --- |
| New hits | The whole This Year list (last 12 months, any mood: 125 Hindi songs today, fewer for Telugu). **Not** the 25-song New hits chart | 40% |
| Favorites | The user's hearted songs, album-only songs included | 30% |
| All-time hits | The three All-time hits × mood lists together (top 50 per mood, 150 songs). **Not** the 50-song Biggest of all time chart | 30% |

The shares are a hypothesis. The `HomeDailyMix` board has tweaks for both percentages and N, so ratios can be tried
before one is chosen.

### 5.2 Randomness (proposal)

- **New each day, the same all day.** The server makes the mix the first time it is asked for on a new day and stores
  it (`daily_mixes`, §6.3). Every reload and every device then gets that stored copy, even if the weekly run changes
  the catalog that day. The day follows the dashboard server's local date. Each language has its own mix.
- **What is frozen:** the songs, their order and their source labels. A favorite hearted today first counts in
  tomorrow's mix; unhearting a song today leaves it in today's mix.
- **A stored song that stops playing** (the label removed the video, or the weekly run dropped the song) is skipped
  when the queue reaches it. It is not replaced, so the mix never changes partway through the day.
- **Weighted picks:** within a pool, more-viewed songs are more likely to be picked, but any song in the pool can be.
- **No song from yesterday's mix,** for the New hits and All-time hits pools. Favorites are exempt, because the list is
  small and repeating your own picks is expected.
- **No duplicates across pools.** A favorite that is also a new hit counts once, in Favorites.
- **Spread out:** no two songs from the same film back to back. Sources are interleaved, not played in blocks.
- **Favorites share is capped:** at most about a third of your favorites go into one mix (with 30 favorites, about
  10). The share that is not used goes to New hits. So a short list is not played in full every day, and with very
  few favorites the mix is mostly New hits.
- **When a pool falls short** (most likely Telugu, or a quiet stretch), fill in this order and stop as soon as the mix
  has N songs:
  1. Pick from each pool after removing duplicates and yesterday's songs.
  2. Give a pool's missing songs to the other pools (New hits first, then All-time hits).
  3. Allow yesterday's songs again.
  4. Make a shorter mix.
  The header count and the split bar show the **actual** numbers, not the target shares.

### 5.3 Page

The page has a header (Daily Mix, date, song count, Play, Shuffle) with a bar showing the split. Each row carries a
label: New hit, Favorite or All-time hit. Rows have hearts like every other list.

## 6. Favorites (app-wide)

### 6.1 Where the heart appears

- On every song row on every page (Mixer, Years, Albums, Artists, Charts, Search, Home lists).
- In the mini bar, the player deck and the Now playing column, including every Up next row there (user, 2026-12-07):
  always shown, outline or filled, and a click toggles it without playing the song.
- On phones (`dashboard-mobile.md` §3.9, 2026-12-07): rows show a read-only heart in place of ⋯ on favorites (not on
  the Favorites page) and change it through the ⋯ menu, which press and hold also opens; the player has a heart
  beside the title.
- With a remote: ⋯ on the focused row (`dashboard-remote.md`). There is no dedicated key.
- **Adding a favorite from a heart (user, 2026-12-07):** the heart pops and four small orange and pink hearts bubble up
  about 50 to 90 px, side by side, in under a second. Removing one only updates the heart. Nothing moves under reduced
  motion. A row's heart never takes focus when clicked, so a page that redraws after the click (an Artist page) keeps
  its scroll position.

### 6.2 Favorites page

**One language (ADR-026, amended 2026-12-08):** the page shows the global switch's language, like Home, and the
switch stays visible and works here. No language chips and no All: the user does not want favorites across languages.
(Built 2026-12-07 with All + language chips; removed 2026-12-08.) Home's Favorites tile, the page, its Play and Go to
list all use the same language.

The page is reached from Home's Favorites tiles (the always-present tile opens All, §4). It has a mood switch with counts (Party 12 · Romantic 27 · Soulful 9),
a header in the mood's colour, Play and Shuffle, and the newest-hearted songs first with an Added column. A song shows
under its own mood.

**Songs with no mood.** An album-only song has no mood tag. The mood switch gains an **All** option, first, which
lists every favorite, songs with no mood included. Mood options list only songs tagged with that mood. Home's Favorites
tiles stay per mood. The `HomeFavorites` board shows it (All 51: the 48 mood favorites plus 3 album-only songs).

**On an artist page (user, 2026-12-07).** A heart chip with a count leads the Mood row. It narrows the page to your
favorites by that artist and works with Mood and Years. The "♥ N" after the song count in the header turns the same
filter on and off. Songs stay most viewed first, like the rest of the page. The filter includes the artist's album-only
favorites, filtered by the mood their row shows. The chip and the header count show only once the artist has a
favorite. Play, Shuffle, Recent and Go to list keep the filter ("Pritam · Favorites · Party"). Opening another artist
starts with the filter off.

### 6.3 Storage: on the server (decided and built)

**Decision (user, 2026-12-06):** favorites live on the dashboard server, not in the browser. One list is shared by the
laptop, the phone (over Tailscale) and later the TV app. This matters because favorites feed the Daily Mix, and
per-browser favorites would give each device a different mix.

**The dashboard today is read-only.** It reads the engine's SQLite database (`data/prod/mediacenter.db`) on every request,
never writes and never takes the engine lock. SQLite's WAL mode lets it read while a music run writes. It listens on
127.0.0.1 only, and phones reach it through `tailscale serve`. Favorites are its first writes.

| Option | Pros | Cons |
| --- | --- | --- |
| **A. A table in the engine database** (schema v7) | One file; the existing migration and backup-on-migrate code; joins the catalog directly | Breaks the dashboard's read-only rule. Puts your data in the database the engine owns and sports shares; rebuilding or resetting that database takes favorites with it. Writes compete with music runs |
| **B. A separate SQLite file, `data/prod/user.db`, owned by the dashboard server** | Uses `node:sqlite`, already in use, so no new dependency. Transactional writes. Your data stays apart from data the pipeline can rebuild. The engine database stays read-only to the dashboard. Easy to back up | A second file to back up; its own small migration list. Joins with the catalog happen in code, by song key |
| **C. A JSON file, `data/favorites.json`** (write a temp file, then rename) | Simplest; readable and editable by hand | Rewrites the whole file on every change; no queries; gets awkward once the stored Daily Mix and later state (§6.4) join it |

**Recommendation: B.** For a personal app the deciding facts are:
- Favorites are the only data here that **can't be rebuilt**. Everything in the engine database can be fetched or
  derived again.
- The dashboard should keep its "never writes the engine database" rule.

SQLite gives safe concurrent writes from two devices at almost no cost.

Shape of `data/prod/user.db` (user schema v3 since 2026-12-07):

| Table | Columns | Purpose |
| --- | --- | --- |
| `favorites` | `language`, `tmdb_id`, `song_key`, `video_id`, `added_at`; primary key (`language`, `tmdb_id`, `song_key`) | The hearted songs |
| `daily_mixes` | `language`, `date`, `position`, `tmdb_id`, `song_key`, `video_id`, `source` (new / favorite / all_time); primary key (`language`, `date`, `position`) | Today's mix, generated once and stored, so it stays the same all day even if the weekly run changes the catalog that day. Also the record behind "no song from yesterday's mix". Keeps the last 7 days |
| `mood_corrections` | `language`, `tmdb_id`, `song_key`, `video_id`, `mood`, `corrected_at`; primary key (`language`, `tmdb_id`, `song_key`) | The listener's mood for a song (user schema v2, built 2026-12-06; `mood-corrections-and-tag-moods.md` A.4). Kept matched like favorites; a merge keeps the latest correction; choosing Claude's own mood deletes the row |
| `recent_queues` | `language`, `recipe_key`, `recipe`, `label`, `color`, `shuffle`, `played_at`; primary key (`language`, `recipe_key`) | Home's Recent: the last 12 queues started per language, shared by every device (user schema v3, `listener-data.md` §4.1). Identity is the recipe without label, colour and shuffle; the server stamps the time |
| `plays` | `play_id` (primary key), `language`, `tmdb_id`, `song_key`, `video_id`, `played_at`, `heard_s` | The History log: one row per song heard for 30 s (half of a song under a minute), from any device; kept 90 days (user schema v3, `listener-data.md` §4.1). `played_at` comes from the page and is checked |
| `meta` | `schema_version` | Its own migrations, separate from the engine's `user_version` |

Rules:
- **Key by song, not by video.** The key is `song_key` = the catalog's song identity (film + normalized merged song
  name), so a favorite survives the catalog choosing a different upload. The engine already computes it, but the song
  data the dashboard sends today (`DashSong`, and the album page's songs) does not include it. **The server adds the
  key to every song it sends;** the browser never rebuilds it.
- **When the key changes.** `video_id` is kept as a fallback match: if a favorite's key no longer matches but its video
  does, the favorite is moved to the new key. If two favorites end up as the same song, they become one and keep the
  earlier `added_at`. **Known limit:** if a merge renames a song *and* the catalog picks a different video in the same
  run, the favorite can no longer be matched. That is rare and accepted.
- **A favorite whose song is gone** (no longer among the songs the dashboard plays, playlist or album) stays stored but
  is hidden until it returns.
- **Making the mix is atomic.** The day's mix is written in one transaction. If two devices ask for it at the same moment,
  the primary key lets only the first write succeed, and the second request reads the stored mix.
- **Mood is read from the catalog** when a list is shown, never stored, so re-tagging moves a favorite to its new mood.
- **Endpoints:** `GET /api/favorites?lang=`, then `POST` and `DELETE` with a JSON body. Mood corrections: `POST` and
  `DELETE /api/mood`, with the same checks plus a published mood. Recent: `POST /api/recent` (upsert and trim to 12;
  returns that language's Recent; `mix` and `history` recipes are refused). Plays: `POST /api/plays` (1–40 plays,
  32 KB; each play accepted or rejected on its own; a known play ID keeps the larger seconds heard). `GET /api/data`
  carries each language's `user` block: favorites, the Daily Mix, `recent` and `plays` (the last 8 days, newest first).
  Every write goes through one shared gate (method, Origin allowlist, JSON, configured language), then its own checks
  (`listener-data.md` §4.3–4.4).
- **Writes are checked.** Writes are accepted only with a JSON content type and an `Origin` on an allowlist. Otherwise
  any web page open in the same browser could post to localhost (cross-site request forgery). The allowlist holds the
  local address (`http://127.0.0.1:<port>`, `http://localhost:<port>`) **and** the Tailscale address the phone uses
  (`https://<machine>.<tailnet>.ts.net`). Through `tailscale serve` the Origin is the Tailscale hostname, so a
  localhost-only check would reject every write from the phone. The Tailscale origin comes from configuration, never
  from the request. The bind stays 127.0.0.1, reached remotely only through Tailscale.
- **Backups:** `VACUUM INTO data/prod/backups/user-<date>.db` on server start **and on the first write of each day**,
  keeping the last 14 copies. A server that runs for weeks still gets a fresh copy of the one store that can't be
  rebuilt. If today's file already exists (a second restart the same day), the backup is skipped: `VACUUM INTO` refuses
  to overwrite a file. `data/` is git-ignored, so favorites are never committed. **Before a pending migration** the
  store is copied to `user-v<from>-<time>.db` (outside the 14); if that copy fails, the migration does not run and the
  server starts with favorites, mood corrections and the Daily Mix off (built 2026-12-06).
- **Failure behaviour:** if a write fails, the heart reverts and a short error shows. Reads never block the page: with
  no `user.db` yet, favorites are simply empty.

### 6.4 Recent and History on the same store (built 2026-12-07)

Recent and History moved onto the store (`listener-data.md`). In the page, Favorites, Recent and plays share **one
listener layer**: per language it holds the server's latest snapshot and this tab's unsaved overlay, and every page
shows the two merged, so a refresh never drops an unsaved change and an acknowledged write moves into the snapshot at
once. Plays go through a per-tab outbox in `localStorage` (`mc.outbox.<tabId>`), so a locked phone or a closed tab
loses nothing; every tab reads every outbox for display. The History page (below Years; phones: in More) shows the last
7 local calendar days, cut by the page from the server's 8.

Still in `localStorage`, per device by design: language, last place, the playing queue, filters, volume, the menu
state. A personalized Daily Mix from plays would use the same 90-day log with no data change (`listener-data.md` §10).

## 7. Thumbnails

Tiles use the YouTube thumbnails of the songs inside them. We have one for every song
(`i.ytimg.com/vi/<id>/mqdefault.jpg`, 320 × 180, as song rows use today). They are fetched from YouTube's image server,
so they use no API quota.

### 7.1 Which songs a tile shows

List tiles show **one large picture** (user, 2026-12-06, option B2 on the canvas boards `HomeTilesB` /
`HomeTilesBMobile`). The song's thumbnail fills the tile, and the tile's colour rises from the bottom behind the title
and count. It replaced a strip of 4 (or 2) small stills along the bottom: at 216 px tiles those were about 38 × 21 px
each, too small to recognise a song. The side wash (B1) was rejected because the tiles are nearly square, so it left
too little of the photo. Duotone (B3) was rejected because it greys out the actors' faces.

| Tile | Thumbnail |
| --- | --- |
| Made for you, New hits, Moods, All-time hits (moods and tags) | One: the list's top song (Daily Mix: its first song; Favorites: the most recently hearted) |
| Eras | The top 2 songs of that era × mood, tilted in the corner (unchanged) |
| New albums | The album's top song (unchanged) |
| Recent | Up to 4 of the queue's songs, one for an album (unchanged) |
| Artists | See §7.3 |

A tile with no songs (Favorites at 0) keeps the plain coloured card with no picture.

### 7.2 Picking rules

- **No film twice on Home.** Tiles pick in page order (Made for you, Trending now, New hits, Moods, All-time hits). The
  Trending now tiles always show their chart's #1 (`charts-weekly.md` §5) and only mark its film as used. Each takes the
  highest song in its list whose film no earlier tile shows, and falls back to its top song. This keeps Favorites from
  repeating a mood Favorites tile's frame, and Moods from repeating All-time hits' frame.
- Each song in an Eras or Recent tile comes from a different film.
- Use the song's **full video** thumbnail. Lyric thumbnails are mostly text, and audio uploads are usually a poster.
  Fall back to the lyrical upload, then the audio upload.
- Use `mqdefault`: it has no letterbox bars, and its centre crops cleanly into the square phone tiles.
- Tiles change only when their list does: weekly for catalog lists, daily for the Daily Mix, right away for Favorites.

### 7.3 Artist pictures: open

A film song's thumbnail shows the actors, not the singer or composer. A circle labelled "Arijit Singh" would show
whoever stars in his top song.

| Option | Pros | Cons |
| --- | --- | --- |
| TMDB person profile photo | Official API we already use (film anchors, synopsis) | Coverage unknown, especially Telugu singers; attribution |
| Wikimedia Commons | Free licences | Uneven coverage; some licences need credit |
| JioSaavn artist images | Best coverage | Unofficial API; their images |
| Initials monogram on the tile colour | Always works | Plain |

**Recommendation:** use the TMDB photo where one exists and initials otherwise. First, measure TMDB photo coverage for
the top 50 Hindi and top 50 Telugu artists. That uses no YouTube quota. Like the synopsis, photos would be read on demand
by the dashboard server, not stored by the engine.

## 8. Mood rooms (undecided)

**Three slots settled (built 2026-12-06, `mood-corrections-and-tag-moods.md` B):** Dance, Workout and Road trip, from
JioSaavn's editorial lists, follow the three moods in the Moods row. They are tags, not moods: a song keeps its one mood
and can also be on a tag tile. The rest of this section is about further moods.

The Moods row shows the three published moods and the three tags. Before rooms like Workout, Chill, Heartbreak,
Devotional or Unplugged:

1. **Settle a finite set of moods** whose edges are clear enough to tag consistently. Today Claude tags four moods per
   song, from the song name, film and top video title only (ADR-022, ADR-023), with 89% self-consistency on Hindi 2012.
   Finer moods will be fuzzier.
2. **Decide how to combine JioSaavn's human-curated lists with Claude.** One way: JioSaavn's editorial mood lists as
   evidence or a benchmark. Their songs are matched to our catalog by film and song name and only our official videos
   are played, so their covers, dubs and indie singles drop out. Claude then tags every catalog song against the chosen
   set.
3. **Record a decision.** Using JioSaavn beyond naming changes ADR-019 ("JioSaavn supply track lists for naming only",
   "no hand curation"). Any change to tagging bumps the tag prompt version, and Hindi is pinned to v5.

Until then the Moods row uses the three published moods. Adding moods later changes only the tiles, not the page.

## 9. Navigation changes

- **Web menu:** Home first, and Listen is renamed **Mixer**. Today's menu is Listen, Albums, Years, Artists, Charts,
  Health, so it becomes Home, Mixer, Albums, Years, Artists, Charts, Health (boards updated 2026-12-06). Since
  2026-12-07 (user) the web menu is Home, Mixer, Albums, Years, Artists, with Charts at the bottom (Health left the menu
  and is linked from the foot of Charts). **History** sits directly below Years (built 2026-12-07, `listener-data.md`
  §9): Home, Mixer, Albums, Years, History, Artists.
- **Language switch:** in the top bar's right corner on web (हिंदी / తెలుగు) and phone (हि / తె), and removed from the
  menu. It is still remembered in `mc.lang`. It is hidden on History and Favorites, which use language chips instead
  (ADR-026). Since 2026-12-07 it has three parts (हिंदी / తెలుగు / English, phone हि / తె / En); English is a preview
  language with no songs yet (ADR-026 follow-up). Since 2026-12-08 English comes first (English / हिंदी / తెలుగు,
  phone En / हि / తె; user).
- **Opening the app and links (ADR-028, user 2026-12-08):** the URL names the page; the bare address opens Home. A
  reload keeps the page, and in the same tab its scroll and "‹ Home" return too (session storage `mc.page`); focus goes
  to the first row on screen so the scroll stays. `mc.place` and the "last place while a queue is kept" rule are gone.
  Format `#/<language>/<page>`, the mood last when one is chosen:
  Home `#/hindi`; `#/hindi/new-hits|moods|all-time/<mood, tag or any>` (`road-trip`); `#/hindi/eras/<mood|any>/2015-2019`;
  `#/hindi/favorites`; `#/hindi/daily-mix`; `#/hindi/mixer`; `#/hindi/years/<year|era>[/<mood>]`;
  `#/hindi/albums/<year|era>`; `#/hindi/album/<year>/<film>[/<mood>]`; `#/hindi/artists`;
  `#/hindi/artist/<sung|composed>/<id>[/<mood>]`; `#/hindi/search/<text>`; `#/hindi/charts|history|health`.
  Written with `replaceState`, never pushed (phone Back keeps its layer entries); a URL pasted into the tab opens its page.
- **Phone tabs (decided, user 2026-12-06):** Home, Mixer, Albums, Years, More. Artists moves into More, next to Charts
  and Health; artists are also reachable from Home's row. Adding Home this way keeps five tabs. Not drawn: the More sheet
  gaining Artists (today's `MobileMore` board shows Charts and Health). **Changed 2026-12-07 (user):** Home, Mixer,
  Artists, Albums, More; Years moves into More, next to Charts and Health.
- **Charts** keeps Trending this week and the full lists. Home's New hits and All-time hits tiles are mood cuts of the
  same charts.
- **Remote focus order:** Home is rows of tiles. Down moves between sections, Left and Right move within a row, OK opens
  a tile, and remote ▶ plays a tile directly (as on Listen today).

## 10. Decisions for build (user, 2026-12-06)

The open questions were settled with these defaults when the plan was approved:

1. **Daily Mix:** N = 50; target shares 40% new hits / 30% favorites / 30% all-time hits; the rules in §5.2 as written.
2. **Eras row** (replaced 2026-12-06, `home-moods-eras.md`): Moods = the current decade up to last year with a
   3-calendar-year floor; Eras = the earlier decades × the moods, trimmed by Moods, the newest past decade in halves
   (2015–19, 2010–14) and older ones whole (2000s), in one row that scrolls sideways. Was: all 9 tiles (2020s, 2010s, 2000s × the moods), fixed.
3. **Favorites store:** option B, a separate `data/prod/user.db` owned by the dashboard server (§6.3).
4. **Artist pictures:** the initials monogram now. The TMDB coverage check (top 50 Hindi + top 50 Telugu artists) is run
   and reported; TMDB photos are added only if the user approves after seeing the numbers.
5. **App start:** today's behaviour stays (return to the last place, `mc.place`, when a queue is playing); otherwise
   the app opens on Home.
6. **Moods:** the three published moods. `[MOOD]` slots are board notes only and are never built.

Still open: the mood set and how JioSaavn's curated lists combine with Claude (§8).

## 11. Build outline (once approved)

1. Record the decision in `docs/07-decisions.md`: Home, Mixer rename, tile grid on Home only, Favorites.
2. **Favorites:** `song_key` on every song the server sends, `data/prod/user.db` with its migrations and backups, the three
   endpoints with the origin check, hearts in every song row and the player surfaces, the Favorites page with its All
   option and empty state (§6).
3. **Home page:** sections built from the existing scopes and charts, tile thumbnails (§7.1–7.2), web and phone layouts,
   remote focus.
4. **Daily Mix:** generated once a day per language, stored in `daily_mixes` (§5, §6.3), and its page.
5. **Artist pictures**, after the coverage check (§7.3).
6. **Navigation:** menu order, Mixer rename, language switch top right, phone tabs.
7. Update `dashboard-redesign.md` §2 and §4, `dashboard-mobile.md` (tabs) and `dashboard-remote.md` (Home focus order).

## 12. Acceptance checks (before calling it done)

Each runs in **Hindi and Telugu**.

**Home**
- Every section renders with real data. A tile with no songs is hidden; the Favorites (All) tile is always there.
- Phone: rows scroll sideways, Home is the first tab. Remote: Down moves between sections, Left / Right within a row,
  OK opens a tile, ▶ plays it.

**Favorites**
- Hearting from a song row, the mini bar, the player deck, Now playing and the phone ⋯ menu updates every other
  surface, and the change shows on a second device after reload.
- An album-only song can be hearted and shows under All only.
- No favorites: the Favorites page shows an empty state; the Daily Mix is New hits + All-time hits.
- Two devices hearting different songs at the same moment: both are kept.
- A write that fails (server stopped): the heart reverts and an error shows.
- A write from an origin not on the allowlist is refused; writes from localhost and the Tailscale address succeed.
- A favorite survives the catalog choosing a different video for its song.

**Daily Mix**
- Reloading, and opening on a second device, give the same mix all day; a new mix appears after midnight (server
  time), with no New hits or All-time hits song from yesterday when the pools allow it.
- Two devices opening it at the same moment on a new day get the same mix.
- A small pool (Telugu, few favorites, no favorites) still yields a mix, following the fill order in §5.2, and the
  header and split bar show the actual counts.
- A weekly run that changes the catalog mid-day leaves today's mix unchanged; a song that can no longer play is
  skipped.

**Store**
- No `user.db` yet: the app loads and favorites are empty.
- A backup is written at start and on the first write of a day; a second restart the same day does not fail; only 14
  copies are kept.

## 13. Build notes (2026-12-06)

- **Store:** `engine/src/music/user-store.ts` (`data/prod/user.db`, `meta.schema_version` migrations, `VACUUM INTO
  data/prod/backups/user-<date>.db` at start and before the first write of a day, 14 kept). The Daily Mix is made in
  `daily-mix.ts` (weighted on √views, Efraimidis–Spirakis) on the first `/api/data` of the server's day and frozen in
  `daily_mixes`; the 60 s poll carries other devices' hearts and the new day's mix. The Tailscale origin for writes is
  `MUSIC_DASHBOARD_ORIGIN` in `.env` (kept out of git); without it only localhost and 127.0.0.1 can write.
- **Favorites' mood:** every ranked song has a mood, so "album-only songs have no mood" (§6.2) is read as "a song not in
  a published playlist": its favorite lists under All only. A playlist song lists under its playlist's mood.
- **New hits × mood** needs the whole This Year list in New hits order (the chart keeps only 25), so the server sends
  `newHitsOrder` (weekly gain, then views per day). All-time hits × mood = the mood list by views, top 50. Moods =
  the mood list's songs in the Moods range (below).
- **Moods and Eras ranges** (2026-12-06): the server computes them (`homeRanges` in `dashboard.ts`) from its local
  calendar year and the first configured year, and sends them per language as `home` in `/api/data`; the page only
  filters each mood list by them. Moods' meta line shows its range ("2020–2025"); half-decade Eras tiles
  show their years ("2015–19"), whole decades the decade only ("2000s").
- **Remote:** Up / Down step between Home's rows directly (spatial picking alone reached the mini bar before a row
  below the fold). Back from a Home page returns to Home (remote and phone Back).
- **Back to Home from everywhere it leads:** a page opened from Home or one of its lists (Eras → Mixer, an artist circle,
  ⋯ → album / artist / year) shows "← Home" (or "← Daily Mix", "← Favorites", "← New hits · Party") in place of its own
  back link; that link, remote Back and phone Back return there at the same scroll position. Choosing a place in the
  menu or tabs drops it.
- **Artists:** initials monograms (initials skip "&" and hyphenated duos: Vishal & Shekhar → VS). TMDB coverage check
  (exact-name person search, identity not verified, no YouTube quota): **Hindi 44/50 found, 39 with a photo; Telugu
  40/50 found, 26 with a photo.** Composer duos (Vishal & Shekhar, Sachin-Jigar, Shankar-Ehsaan-Loy) and Telugu names
  spelled differently on TMDB (Thaman S, M. M. Keeravani) miss. Photos wait for the user's decision (§7.3).
- **New albums** (built 2026-12-06, `home-new-albums.md`): the server scores the films (`newAlbums` in
  `dashboard.ts`) from each year's shown ranking, grouped and de-duplicated as the album page groups them, and sends
  each language's album keys in order as `newAlbums`; the page renders the tiles from its own album map, so a tile's
  song count is the album page's. Estimates take the ranking's views and `scorePublishedAt` (the most-viewed upload),
  never the overlaid dashboard count; gains are read by the played video. `/api/data` now reads weekly history for
  every shown song, not only catalog songs (still read-only). Tile (revised with the user, 2026-12-06): the top song's 16:9
  thumbnail, then one line each: the film name, "N songs", the music director (long names end in "…"; the album page
  shows them whole). One-line names keep every tile in a row the same height. Desktop tiles are as tall as the Made
  for you and New hits tiles (236 px; user, 2026-12-06): the thumbnail takes what the text leaves, cropped from 16:9 at
  the sides, as on phones, which keep 150 px squares. Remote ▶ / P plays the album and Recent stores it as an album.
- **Tile sizes on the web** (user, 2026-12-06): New hits uses the Made for you tile (216 × 236 at 1440 px, 5 columns);
  All-time hits uses the Moods tile (180 × 196, 6 columns, two thumbnails). The Made for you + Recent band sits on the
  same 5 columns (2 + 3), so Made for you, New hits and New albums tiles line up; 4 columns (2 + 2) up to 1240 px,
  stacked below 1000 px.
- **JioSaavn tags** (built 2026-12-06, `jiosaavn-tags.md`): `/api/data` sends each language's `tags` (tag → stored song key and video). The page resolves each entry by key, else by video, over every shown song (album-only included), removes duplicate videos, sorts by views and keeps 50 (`homeData` kind `tag:<tag>`). Tile colours: Dance `#B48CFF`, Workout `#FF5470`, Road trip `#35CDB0`. Health has a **Tag lists** card (one line per language and tag: last refresh, songs, joined/left, missing, ambiguous, not found, failing, stale). The Daily Mix pool is unchanged.
- **New albums one-time check** (2026-12-06, scratch script, not kept): only one weekly reading date existed
  (2026-12-05), so no song had a weekly gain and both top 12s were 100% estimated (the designed first-week state; New
  hits was on its per-day fallback too). Pools: Hindi 35 films, Telugu 57. Telugu's list was fresh (two films released
  that week in the top 7); Hindi's leaned to June–August films (Awarapan 2, Hanuman Ansh first), as lifetime averages
  run high for fading songs. The user chose to build now and rerun the check after the next weekly run (~2026-12-12)
  to see the measured / estimated mix.
- **Differences from the boards:** the phone top bar keeps the app name ("Media Center") rather than a "Home" title;
  the search placeholder stays "Songs, albums, artists".

