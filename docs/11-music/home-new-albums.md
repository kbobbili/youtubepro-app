# Music dashboard: Home's New albums row

Status: **built 2026-12-06** (approved the same day by the user after reviews by Claude and Codex; build notes and
the one-time check result: `dashboard-home.md` §13). Window 6 months,
minimum 2 songs, 12 per language (user). Dashboard only: no
engine write, catalog, playlist, weekly-run or YouTube quota change. Adds one Home row to `dashboard-home.md` §2 and
§4; the approved order of the other rows is unchanged.

## 1. Goal

Home lists new songs (New hits) but no new films. Hindi and Telugu film music is often heard one film at a time
(`dashboard-albums.md` §1), and the album page already plays a film's whole soundtrack. A **New albums** row puts the
recent films people are listening to most on Home, one tile per film, ranked from the latest weekly view readings.

## 2. Facts the rule must respect

- **An album** is a film's songs as the Albums page builds them: every ranked song of the film found on the official
  label channels, playlist or not, one video each, keyed `"<year>|<film>"` (`dashboard-albums.md` §2). The page builds
  it from each year's *shown* ranking: the latest complete one, else the latest.
- **Recent films per language** (catalog, 2026-12-06; not re-checked in review):

  | Released in the last | Hindi | Telugu |
  | --- | --- | --- |
  | 90 days | 19 films (14 with 3+ songs) | 33 (26 with 3+) |
  | 6 months | 40 (32 with 3+) | 61 (49 with 3+) |
  | 12 months | 68 (52 with 3+) | 118 (98 with 3+) |

  With the 2-song minimum the 6-month pool lies between the two figures: 32–40 Hindi films, 49–61 Telugu.

- **Most recent songs have weekly readings, not all.** The weekly `views` step reads every catalog song and every song
  in the *latest* ranking of the years that overlap the last 12 months (`trackedVideoIds`, `chart-playlists.md` §4).
  A shown song can lack readings when the latest ranking of its year is incomplete, or when it was just ranked.
- **A reading is not a gain.** A weekly gain needs two readings 6–14 days apart, with the newer one on the fresh cycle
  (`views.ts` `intervals`, `weekly`). A film first ranked this week has one reading and no gain until the next cycle.
- **The latest cycle is the newest reading date, not a completion marker.** Readings are written in batches of 50;
  during an interrupted run some songs have a gain on the new cycle and others have none yet.
- **Total views favor older films.** Ranked by the total views of their songs, today's top Hindi films from the last
  90 days are mostly from September and October: they have simply been out longer.

## 3. Proposal

### Rule

- **Pool:** albums of films released in the last **6 months** (release date ≤ today, today − release < 183 days) with
  at least **2 songs** in the album. This is a threshold for Home, not a definition of an album: one-song albums still
  exist on the Albums page. Many recent Hindi films have only 2–4 songs, so 2 songs is often the whole soundtrack; a
  one-song tile would play the same single New hits already shows.
- **Score:** the sum of its songs' weekly numbers, all on one scale (views a week). Each song counts:
  - its **valid fresh weekly gain** (`weekly` non-null), as New hits takes it; else
  - its **estimate:** 7 × views ÷ max(7, days since its video was uploaded). A video up to a week old counts its views
    so far. Views and upload date must belong to the same video: take them from the **shown ranking's** `views` and
    `scorePublishedAt` (the most-viewed upload), never from the dashboard song, whose `views` is overlaid with the
    played video's newer count (`dashboard.ts` `overlaid`) and which has no upload date. Weekly gains are read by the
    played `videoId`. `rank.ts` `dailyViews` floors age at one day, so it is not reused as is.
  Upload age, not the film's release date: songs often come out weeks before the film, so dividing their views by days
  since release would turn a release-day film's pre-release views into a huge weekly number.
- **Order:** by score, most first. Ties: newer release first, then album key (stable). *Changed after the build
  (user, 2026-12-06): the score still picks the 12 films, but they are shown newest release first (ties: higher
  score, then key). A quiet new film still cannot push out a hit; the row reads as a timeline of the recent films
  people play.*
- **Size:** the top **12** per language. Fewer when the pool is smaller; the row is hidden when no film qualifies.
- Views are the only ranking signal, as everywhere in music (ADR-019).

**Why one scale:** without it, a film released this week sits below every film that has a gain, for one to two weeks,
which hides exactly the releases this row exists for. Launch-week views run high, so a real hit shows at once and a
small release still ranks low. Codex's alternative (keep films with a gain strictly first and accept that the row
means "established recent hits") was considered and not chosen: see §4.

**Why per song:** a film-level switch (estimate only when no song has a gain) made scores jump as data arrived: an
8-song album estimated at 5M would drop to 100k when one song got its first gain, then climb back. Per song, each song
moves from estimate to measurement on its own, and a missing measurement no longer counts as zero. Estimates can still
run above or below current listening.

**The estimate is a discovery boost, not a measurement.** A lifetime average is not this week's gain: it runs high for
a song whose plays are fading. It applies only to songs without a valid gain (new videos, corrected counts, an
interrupted or stale run), so most of an established album is measured.

### Accepted behavior

- **Cadence:** the row is ranked from the latest available weekly readings, so it mostly moves once a week. It also
  moves when: a film ages out of the 6 months (daily); a new film joins the pool; estimates drift with age; the cycle
  goes stale (> 9 days, every song uses its estimate); a run is interrupted (some songs have fresh gains, others use
  their estimate until the run finishes). No freeze is added: it would need a stored snapshot (§4).
- **Songs without a valid gain use their estimate** until they have valid fresh intervals; this may take more than one
  cycle (the interval after a zero or negative one is also rejected, and missing readings or a changed video add
  more).
- **Measured and estimated videos can differ:** gains are read for the played video, the estimate uses the most-viewed
  video of the song. They are almost always the same video; accepted.
- **Large soundtracks and single hits:** the sum favors albums with many songs and can be carried by one big song.
  Accepted: both mean the film is being played more.

### Where it is computed

On the server, in `dashboard.ts`, from data `/api/data` already reads: a pure function picks and orders the films. It
runs over **the same songs the page builds albums from** (each year's shown ranking, one video each, grouped by
`"<year>|<film>"`, the same de-duplication), so the 2-song threshold, the tile's song count and the album page always
agree. It reads the shown rankings directly, before the dashboard's view overlay. Each language sends
`newAlbums`, a list of album keys in order. The page renders the tiles from its own album map (`L.albums`). No stored
weekly snapshot.

### Home

- **Section order:** New hits → Made for you → **New albums** → Moods → Eras → Artists → All-time hits. Keeps the
  approved order (`dashboard-home.md` §2) and keeps the two "new" rows apart. *Changed after the build (user,
  2026-12-06): Made for you moved to the top, so Home reads Made for you → New hits → New albums → …, and the two
  "new" rows now sit together.*
- **Name:** "New albums", sentence case like "New hits" and "All-time hits". Meta line: "Last 6 months".
- **Tile:** one per film, large like the Made for you tiles: the film's top song thumbnail (one film, so one image, not
  a mosaic), the film name, then the music director as the album page shows it and the song count ("Pritam · 8
  songs"). *Built with the song count on its own line under the film name and the music director below it (user,
  2026-12-06).* 5 tiles in view on desktop, fewer on narrow windows; phones swipe 150 px tiles.
- **‹ ›:** the row's buttons show while it overflows, as on the other rows.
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
| Order by views per day only | No weekly data needed | A big film keeps its place for months; not what is played now |
| Films with a gain strictly first | Simplest weekly rule | New releases wait 1–2 weeks at the bottom or off the row |
| Film-level estimate only when no song has a gain | Fewer estimated songs | Scores jump as data arrives; partly measured albums under-rank |
| Estimate from days since the film's release | Matches New hits' fallback | Pre-release views inflate a new film's score many times over |
| Score-basis diagnostics in the dashboard or Health | Easier tuning | A permanent feature for a one-time check (§5 step 2) |
| Sum of the top 3 songs only | Neutral to album size | Less simple; more songs played is more listening |
| Newest release first | Always fresh | A small release outranks a hit; says nothing about listening |
| 3-song minimum | Full soundtracks only | Leaves out real small Hindi soundtracks |
| 1-song minimum | A big single can enter | Single-song tiles duplicate New hits; mostly films with one upload so far |
| 1 song only above a views cutoff | Big singles only | Another number to tune; the score already rewards views |
| 90-day window | Newer | Hindi has only 19 films: barely more than the row |
| 12-month window | Large pool | Last year's hits linger; New hits already covers 12 months |
| A weekly-run step that stores the picks | Frozen weekly list | An engine change for little gain (§3 Accepted behavior) |

## 5. Build

1. `dashboard.ts`: a pure `newAlbums(songs, history, cycle, now, { days: 183, minSongs: 2, size: 12 })` over the
   language's shown songs, grouped as the page groups them, returning album keys in order. `/api/data` reads weekly
   history for these songs too (today `viewHistory` reads catalog songs only), still read-only, and sends `newAlbums`
   per language.
2. **One-time check before the UI:** print each language's top 12 with each film's score, how many of its songs are
   measured vs estimated, and the estimated share of its score (one estimated big song can carry a measured album),
   from a scratch script; note the result in the build notes. Not kept, not shown in the UI. Build the UI if the list
   looks reasonable.
3. `dashboard.html`: the New albums section and tiles after Made for you; ▶ on a tile plays the album; Back returns to
   Home.
4. Tests (`engine/test/music-home.test.ts`):
   - pool: window edges (182 / 183 days), unreleased films, the 2-song threshold counted per album (a one-song film is
     left out);
   - score: a song with a valid gain counts its gain; a song without one counts 7 × views ÷ max(7, upload age); an
     invalid interval falls back to the estimate;
   - estimate uses upload age: a song uploaded 60 days before a film released today is not inflated;
   - seven-day floor: uploads aged 1, 6 and 7 days count their views so far; older uploads count the scaled average;
   - **different videos:** when the most-viewed upload and the played upload differ, the estimate uses the most-viewed
     upload's ranking views and date, and the gain uses the played video's history;
   - **transition:** one song of an estimated album gaining a valid gain changes the score only by that song's
     difference;
   - **a film first ranked this week outranks an older film with a smaller gain;**
   - stale cycle: every song uses its estimate;
   - interrupted collection: some songs on the new cycle, others not;
   - ties: release date, then key; size cap; a short pool; an empty pool.

Docs: `dashboard-home.md` §2 (order), §4 (row), §13; `docs/07-decisions.md`.

## 6. Acceptance checks (Hindi and Telugu)

- Home reads Made for you, New hits, New albums, Moods, Eras, Artists, All-time hits (order changed after the build, §3).
- New albums shows up to 12 films released in the last 6 months, each with 2+ songs, in score order.
- Each tile's song count matches the album page it opens.
- A tile opens the album page; ▶ / P plays the album; Back returns to Home.
- ‹ › show on desktop while the row overflows; phones swipe.
- The tests in §5 pass.

## 7. Decisions (user, 2026-12-06)

- **Window** 6 months, **minimum songs** 2, **size** 12 per language, the same for Hindi and Telugu.
