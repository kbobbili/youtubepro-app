# Music dashboard: the Mixer

Status: **approved and built, 2026-12-06** (user approved the canvas boards and asked for the build the same day).
Dashboard only: no engine, playlist, weekly-run or YouTube quota change.

**Amended 2026-12-08** (`dashboard-list-box.md` §5.4, user): one box titled **Mixer**: ♥ and mood chips (All moods,
then the moods, counts in the chosen years), the Years chips, Play N · Shuffle, then the songs. The mix panel, its mood
tiles and the visible page title above the box are gone; §2 below is the 2026-12-06 layout.

**Design canvas:** "Music catalog dashboard redesign", https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud, rows "Mixer: a
title, the mix (mood, then years), then the songs" and "Recent moves from the Mixer to Home".

| Artboard | Shows |
| --- | --- |
| [`MixerWeb`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-MixerWeb) | The Mixer on All moods × Last 12 months |
| [`MixerFromEra`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-MixerFromEra) | Opened from a Home Eras tile: its mood and years already chosen, ‹ Home to go back |
| [`MixerMobile`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-MixerMobile) | The Mixer on a phone |
| [`HomeRecentSide`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-HomeRecentSide) | Recent beside Made for you on the web (option A, chosen) |
| [`HomeRecentMobile`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-HomeRecentMobile) | Recent on a phone: a 2 × 2 grid under Made for you |

## 1. Why

The Mixer (formerly Listen) had no page title, and its top panel mixed three kinds of choice: moods, This Year (a time
window shown as if it were a mood) and two chart lists. The years chips sat in the song card instead, and Recent sat
above everything. Charts now have their own homes (Home's New hits and All-time hits rows, the Charts page), so the
Mixer can do one job: build a queue from a mood and a span of years.

## 2. The page

```text
Mixer                                              ← page title
┌ mix panel ──────────────────────────────────────┐
│ All moods · Party · Romantic · Soulful          │  mood tiles, counts within the chosen years
│ ─────────────────────────────────────────────── │
│ Last 12 months · All years · 2020s · 2015–19 …  │  years chips, counts within the chosen mood
└─────────────────────────────────────────────────┘
┌ songs card (header in the mood's colour) ───────┐
│ Romantic · 2015–19   208 songs   ▶ Play  Shuffle │
│ rows …                                           │
```

- **Mood:** All moods, then the published moods. **All moods × All years is offered** (user, 2026-12-06; 2,222 Hindi
  songs today).
- **Years:** Last 12 months, All years, the era buckets, From – to.
- **Last 12 months** is the This Year list (the old This Year tile is All moods × Last 12 months, same 125 Hindi
  songs today), cut to the mood by each song's mood, in the This Year list's order, without year headings.
- **Years lists** are the mood playlists in their YouTube order (newest film year first, most viewed within a year),
  with year headings. All moods merges the mood playlists in that order, each song once.
- **All moods** rows show the Mood column; a single mood's rows do not.
- **Removed:** the chart tiles (New hits, Biggest of all time, Trending) and the This Year tile. Recent moves to Home
  (§3).
- **Focus (remote):** mood chips → years chips → Play / Shuffle → rows (mood tiles until 2026-12-08).
- **Older selections** are read in the new terms: a remembered or Recent `this_year` becomes All moods × Last 12 months;
  a chart key becomes Romantic × All years. Recent chart queues still replay as charts.

**Eras.** A Home Eras tile no longer opens the Mixer (owner, 2026-12-07): it opens its own Home page, that mood in those
years with no mix panel, ‹ Home to go back (`home-moods-eras.md`).

## 3. Recent on Home

- **Web:** Made for you and Recent share one band: Made for you two tiles wide, a hairline, then Recent as a 2 × 2 grid
  of cards as tall as one tile. Each card shows the queue's thumbnails (one for an album), its name, and where it came
  from (Mixer, Album, Artist, Years, Search, Charts, Home, Favorites; "· Shuffle" when shuffled). No Recent yet: Made
  for you takes the whole row. With favorite mood tiles, Made for you scrolls inside its half.
- **Phone:** Recent is a 2 × 2 grid of short cards (thumbnail and name) under Made for you.
- **The Daily Mix is never in Recent** (user, 2026-12-06): it is on Home already. Starting it no longer records it, and
  entries saved before are dropped.
- Unchanged: the last 4 queues per language, kept per device (browser storage), one tap restarts, remote ▶ / P plays.

## 4. Build notes (2026-12-06)

- `engine/src/music/dashboard.html`: `mixerData` (mood × years, `last12`) replaces `listenData`; `mixerKey` maps
  older selections; the chart tiles, `listenChart` and the Recent chip strip are removed; Home renders Recent in an
  `.hband` beside Made for you.
- Checked in the browser at 1440 px and 393 px: All moods × Last 12 months (125 rows, Mood column), Romantic × All
  years (902), an Eras tile (Party · 2015–19, ‹ Home), Recent cards after two queues, the Daily Mix not recorded.
  `engine/test/music-dashboard.test.ts` passes.
