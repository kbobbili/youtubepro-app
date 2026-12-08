# Music dashboard: Albums

Status: **built 2026-12-05** (`engine/src/music/dashboard.html`); design approved the same day. Verified in Chrome at
1440 px and in phone emulation (393 × 852). Dashboard only: no
engine, playlist, weekly-run or YouTube quota change.

**Design canvas:** "Music catalog dashboard redesign", https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud, row "Albums":

| Artboard | Shows |
| --- | --- |
| [`AlbumsYear`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-AlbumsYear) | Albums tab: pick a year, its albums most viewed first |
| [`AlbumPage`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-AlbumPage) | An album: the whole soundtrack, mood chips, Play, Mood column |
| [`AlbumMenuSearch`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-AlbumMenuSearch) | Search's album card; a song's ⋯ menu with Album first |
| [`AlbumsMobile`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-AlbumsMobile) | Albums on a phone (fifth bottom tab) |
| [`AlbumMobile`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-AlbumMobile) | An album page on a phone |
| [`AlbumMenuMobile`](https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud#artboard-AlbumMenuMobile) | The ⋯ menu on a phone |

## 1. Why

Hindi and Telugu film music is often heard one film at a time. The dashboard went from a song to its singer, music
director or year, but not to its film, and Search was the only way to gather a film's songs.

## 2. Decisions (user, 2026-12-05)

- **The word is "Album" everywhere:** the menu item, the ⋯ item, the page label, the Search card. A song row's second
  line still shows the film's name ("Animal · 2023").
- **An album page plays the film's whole soundtrack:** every song of the film found on the official label channels,
  playlist or not. Mood playlists, Years, artist pages, Charts and Search song results keep only playlist songs. This is
  the one listener page that shows more than the playlists.
- **One song, one video,** as the ranking already picks it: the official video, else the lyrical video, else the audio
  or still-image upload. A song's views are its most-viewed upload's.
- **No extra filters.** Jukeboxes, mashups, remixes, teasers and other-language versions are already excluded when videos
  are labelled. Alternate versions (female, reprise, unplugged, Sufi) are separate songs and are kept. A word filter on
  "medley" or "lo-fi" was rejected: it would also drop real album tracks (*Ranvijay's Entry Medley* is on *Animal*). The
  rare stray (*Saregama Carvaan Medley*) is fixed in labelling, not on this page.
- **Scope:** grouping songs by film stays within music (ADR-018); it does not bring films as video content into the app.

## 3. Design

- **Albums in the main menu** between Listen and Years (disc icon); on phones a fifth bottom tab (Listen, Years, Albums,
  Artists, More).
- **Albums page** (amended 2026-12-08, `dashboard-list-box.md` §5.4: the panel is gone; the box opens with the year or
  era and "N albums · N songs", then era chips and the open era's year chips, each with album counts). Was: the Years choose panel, one row per era: the era button ("2010–14 · 351 albums"), then its year
  buttons with their album counts ("2023 · 112 albums"). A year lists its albums, most viewed first; an era lists newest
  year first, most viewed within a year, with year headings (as Years does). Back from an album opened here returns to
  that year or era. The card below: the year, "N albums · N songs", then the albums,
  most viewed first (total views of their songs): number, thumbnail (top song's video), album, music director
  (two names, then "+N"), songs, views. No Play on the list: you open an album and play that. Opens on the newest year;
  the chosen year or era is kept while the dashboard is open.
- **Album page.** Back link "Albums · 2023"; identity (thumbnail, "Album", name, "2023 · Music: Pritam · 14 songs");
  mood chips with counts; the card with "All moods" (or the mood), "N songs", Play N, Shuffle; songs most viewed first
  with columns #, thumbnail, Song, Singers, Mood (only on All moods), Views, ⋯. Song titles drop a trailing
  `(From "<film>")`: the page already names the film.
- **⋯ menu on every song row:** Album first, then each singer, each music director, then the year.
- **Search.** When the query matches an album name, an album card (thumbnail, name, year, music director, songs, "Open
  album") sits above the songs, next to the artist card when one matches; other matching albums are links.
- **Recent** replays an album you played (`{ kind: 'album', key, mood }`). **Back** from an album page returns to where you
  came from, as from an artist page.
- **Search box** placeholder: "Songs, albums, artists".

## 4. Work

| Step | Work | Status |
| --- | --- | --- |
| 1 | Album index per language, built in the page from the ranked songs it already loads; key `<year>\|<film>` (the payload has no TMDB id) | ✓ |
| 2 | Albums in the rail and phone tabs; place `albums`, state `ayear` and `album`; scope `album.mood` | ✓ |
| 3 | Albums page: era rows with year buttons, album rows (desktop, ~800 px, phone) | ✓ |
| 4 | Album page: identity, mood chips, Play / Shuffle, songs with the Mood column, `(From …)` dropped | ✓ |
| 5 | ⋯ menu: Album first, switching language if the song is from the other one | ✓ |
| 6 | Search album card and links; first focus on a card | ✓ |
| 7 | Recent, Back (phone layers, closePage), focus memory and initial focus for both pages | ✓ |
| 8 | Check in the browser: desktop 1440 px and phone 393 × 852, Back on the phone; remote keys not yet walked | ✓ |
| 9 | Docs: this file, `docs/07-decisions.md` | ✓ |

## 5. Risks

- **Album identity by name and year.** Two films with the same name in one year would merge. Rare; adding the TMDB id
  to the payload fixes it if it happens.
- **Messy credits on some films.** Where the credit source lists singers as composers, the album's "Music" line
  shows extra names (the "+N" keeps it short).
- **Music line.** "Music" lists names credited on at least half the album's songs (at most two); with none, the two
  most credited and "+N". Where a credit source has no singers, the song row shows the full credit line instead.
- **Twice-listed songs.** If labelling names two uploads of one song differently, it shows twice (6 film-and-title
  pairs in 7,936 Hindi songs).

## 6. Later

- **Film posters.** Albums use the most-viewed song's YouTube thumbnail. TMDB has a poster for most films (the films
  are already TMDB-anchored), but the engine does not store `poster_path`; adding it is an engine and payload change,
  2:3 posters need their own layout, and TMDB asks for attribution. Not decided.
