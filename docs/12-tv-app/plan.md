# TV app: future plan (music in the TV client)

Status: **future, not started** (user, 2026-12-05). The user will pick this up after the web dashboard redesign.
Nothing here is decided until it is recorded in `docs/07-decisions.md`.

**Direction (user, 2026-12-08):** try an Android TV app that wraps the web dashboard in a WebView first; build the
native app below only if the WebView fails the go/no-go in `tv-version-updates.md` §7.3. This plan stays the fallback's scope.

## Context

- The TV client is planned as a React Native TV app for Google TV (ADR-001). `apps/tv` is still a placeholder, and the
  Onn playback spike is its next step (`apps/tv/README.md`).
- Today music reaches the TV as private YouTube playlists played in **SmartTube** (ADR-018). The web dashboard
  (`pnpm music dashboard`) is a desktop tool for browsing and checking the catalog.
- The dashboard redesign (Claude design canvas "Music catalog dashboard redesign", 2026-12-05) uses TV-friendly patterns
  on purpose: a few places in a side menu, moods as large tiles that are the playlists, a list beside a big player, and a
  full-screen theater mode. The user expects that UX to carry over to the TV.

## Decisions needed first

| | Question | Why it matters |
|---|---|---|
| ? | **Where music plays on TV:** inside the app (YouTube embed / IFrame player) or handed to SmartTube | Changes ADR-018. In-app playback cannot play videos whose label turned off embedding; SmartTube can |
| ? | **One app or two:** music inside the sports TV client, or a separate music app | Shared shell, settings and engine connection vs. simpler separate apps |
| ? | **Where the app reads the catalog:** a new engine endpoint (the `data/music-catalog.json` and `data/library.json` files were removed 2026-12-11, ADR-033) | The laptop engine serves the TV today; the catalog carries no credits or thumbnails yet |
| ? | **Ads and YouTube terms** for in-app playback | The IFrame player shows YouTube's ads and has required-attribution rules; check the terms before building |

## Features to build

### 1. Foundation
- Scaffold the React Native TV project (shared with sports or separate, per the decision above).
- Engine → TV data contract for music in `packages/contracts`: playlists, songs (video ID, song, film, year, mood,
  views, singers, music director), years and catalog version.
- Serve the music catalog to the TV over the LAN, with a version so the app knows when to refresh.
- Offline and engine-down state: show the last catalog the app received, with a "last updated" note.

### 2. Navigation (D-pad first)
- Side menu of places: Listen, Years, Artists (Health stays on the desktop). Charts (`docs/11-music/charts-health.md`
  §3) is a candidate for the Browse section; its sections are already one-column lists with their own Play.
- Language switch (Hindi / Telugu), remembered between sessions.
- Starting rules: the focus model in `docs/11-music/dashboard-remote.md` §3, proven in the web dashboard (one column,
  choose → narrow → act → list; Left opens the menu; Back row → action row → menu; each page remembers its focus).
  The TV app implements them with React Native TV's native focus, not the dashboard's spatial-navigation code.
- Visible focus ring on every focusable item; predictable focus movement (left = menu, right = content, Back = up one level).
- Back button behaviour on every screen; Back from theater returns to the list, not the home screen.
- 10-foot sizing: larger type, rows and tiles; safe-area margins for TV overscan.

### 3. Listen
- Mood tiles as the playlists (This Year, Party, Romantic, Soulful), each with its count.
- A second row of chart tiles (New hits, Trending this week, Biggest of all time), as on the desktop dashboard
  (`docs/11-music/chart-playlists.md`).
- Playlist screen: rows with small thumbnails, grouped by year (newest first); Play all and Shuffle.
- Long lists that scroll smoothly with the remote (virtualized lists; 900+ songs per playlist).
- Thumbnails loaded lazily from YouTube's image CDN, with a plain placeholder.

### 4. Player
- Player screen with the video large and the playlist beside it; full-screen theater mode with controls that fade.
- Remote controls: play/pause, next/previous, seek; media keys on the remote.
- Auto-advance through the playlist; the playlist is the queue.
- Skip videos that refuse embedding, with a note (only if music plays in-app).
- Resume where you left off (last playlist and song).
- Optional: shuffle by year range, "play this year's top songs".

### 5. Browse and search
- Years: a year strip and each year's ranked list (the cut line is a desktop detail; the TV shows kept songs only).
- Artists: singer and music-director pages with Play (credits already exist, plan `11-music` §5.10).
- Search: voice search (Google TV) and an on-screen keyboard; results across all years, narrowed by mood.

### 6. Quality
- Performance on the Onn device: start-up time, scrolling, memory with thumbnails.
- Accessibility: TalkBack labels, contrast, focus never lost.
- Error states: engine unreachable, catalog empty, YouTube unavailable.
- Install and update path for the sideloaded app.

## Out of scope (ADR-018)

Shows, movies, live TV and general YouTube browsing.

## Reuse from the web dashboard

The dashboard's catalog API, queue logic and skip-unembeddable handling should be written so the TV app can reuse the
rules (not the UI code). Keep moods, colours and naming identical between web and TV.
