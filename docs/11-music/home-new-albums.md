# Music dashboard: Home's New albums row

Status: **proposed 2026-12-06, awaiting the user's review.** Dashboard only: no engine write, catalog, playlist,
weekly-run or YouTube quota change. Adds one Home row and changes the section order in `dashboard-home.md` §4.

## 1. Goal

Home lists new songs (New hits) but no new films. Hindi and Telugu film music is often heard one film at a time
(`dashboard-albums.md` §1), and the album page already plays a film's whole soundtrack. A **New albums** row puts the
films that people are listening to most right now on Home, one tile per film, and changes once a week.

## 2. Facts the rule must respect

- **An album** is a film's songs as the Albums page builds them: every ranked song of the film found on the official
  label channels, playlist or not, one video each (`dashboard-albums.md` §2).
- **Recent films per language** (catalog, 2026-12-06):

  | Released in the last | Hindi | Telugu |
  | --- | --- | --- |
  | 90 days | 19 films (14 with 3+ songs) | 33 (26 with 3+) |
  | 6 months | 40 (32 with 3+) | 61 (49 with 3+) |
  | 12 months | 68 (52 with 3+) | 118 (98 with 3+) |

- **Weekly view readings already exist for these songs.** The weekly `views` step reads every catalog song and every
  song of the years that overlap the last 12 months (`trackedVideoIds`, `chart-playlists.md` §4), so every song of a
  film from the last 6 months has a weekly reading. New hits and Trending are built from the same readings.
- **Total views favor older films.** Ranked by the total views of their songs, today's top Hindi films from the last
  90 days are mostly from September and October: they have simply been out longer.

## 3. Proposal

### Rule

- **Pool:** films released in the last **6 months** (release date ≤ today, today − release < 183 days) with at least
  **3 songs**. A one- or two-song release is a single, not an album.
- **Order:** the film's **weekly gain**: the sum of last week's view gain of its songs, taken from the latest fresh
  weekly cycle, as New hits takes it (`views.ts` `weekly`). A film with no fresh gain on any song (released after the
  last reading, or the cycle is stale) is ordered after the films that have one, by its songs' total **views per day**
  since release (New hits' fallback, `newHitsByDay`). Ties: newer release first.
- **Size:** the top **12** per language. Fewer when the pool is smaller; the row is hidden when no film qualifies.
- **Cadence:** the order changes when the weekly readings do, once a week. Between readings it holds, except that a
  film the weekly run newly finds can join the pool, after the films that have a gain.
- Views are the only ranking signal, as everywhere in music (ADR-019).

### Where it is computed

On the server, in `dashboard.ts`, from the readings `/api/data` already loads: a pure function picks and orders the
films, and each language sends `newAlbums`, a list of `{ tmdbId, year, film }` in order. The page renders the tiles
from its own album map (`L.albums`, keyed `"<year>|<film>"`). No stored weekly snapshot: the weekly readings already
are one.

### Home

- **Section order:** Made for you → New hits → **New albums** → Moods → Eras → Artists → All-time hits.
- **Name:** "New albums", sentence case like "New hits" and "All-time hits". Meta line: "Last 6 months".
- **Tile:** one per film, large like the Made for you tiles: the film's top song thumbnail (one film, so one image, not
  a mosaic), the film name, then the music director and the song count ("Pritam · 8 songs"). 5 tiles in view on
  desktop, fewer on narrow windows; phones swipe 150 px tiles.
- **‹ ›:** the row's buttons show while it overflows, as on the other rows (12 tiles always overflow on desktop).
- **Opens** the album page; its back link reads "← Home" and remote / phone Back return to Home, as for the other Home
  rows (`dashboard-home.md` §13). Remote ▶ / P on a tile plays the whole album. Recent remembers it as an album.
- No helper text on the row, no pipeline words.

### Overlap

New albums shares songs with New hits: the same new films. Accepted: one row is songs by mood, the other whole
films. A film's album also holds its songs outside the playlists, which New hits does not.

## 4. Options considered

| Option | Result | Why not |
| --- | --- | --- |
| Order by total views | Simple | Favors films that have been out longer (§2) |
| Order by views per day since release | No weekly data needed | A big film keeps its place for months; does not show what is played now |
| Newest release first | Always fresh | A small release outranks a hit; says nothing about listening |
| 90-day window | Newer | Hindi has only 14 films with 3+ songs: barely more than the row |
| 12-month window | Large pool | Last year's hits linger; New hits already covers 12 months |
| A new weekly-run step that stores the picks | Frozen list | Needs an engine change for what the weekly readings already give |

## 5. Build

1. `dashboard.ts`: a pure `newAlbums(songs, history, cycle, now, { days: 183, minSongs: 3, size: 12 })` over the
   language's ranked songs (the albums' songs), returning films in order. `/api/data` reads the weekly history for
   these songs (today it reads catalog songs only), still read-only, and sends `newAlbums` per language.
2. `dashboard.html`: the New albums section and tiles; the new section order; ▶ on a tile plays the album; Back
   returns to Home.
3. Tests (`engine/test/music-home.test.ts`): pool (window edges, 3-song minimum, unreleased films), order by weekly
   gain, fallback by views per day when there is no fresh cycle, a film without a gain after those with one, size cap
   and a short pool, empty pool.

Docs: `dashboard-home.md` §4 (row and section order), §13; `docs/07-decisions.md`.

## 6. Acceptance checks (Hindi and Telugu)

- Home reads Made for you, New hits, New albums, Moods, Eras, Artists, All-time hits.
- New albums shows up to 12 films released in the last 6 months, each with 3+ songs, ordered by last week's gain.
- A tile opens the album page; ▶ / P plays the album; Back returns to Home.
- ‹ › show on desktop while the row overflows; phones swipe.
- The tests in §5 pass.

## 7. Open points

- **Window** (6 months), **minimum songs** (3) and **size** (12): proposed defaults, to confirm.
- **Same size for both languages:** Telugu's pool could carry more; kept equal for a consistent row.
