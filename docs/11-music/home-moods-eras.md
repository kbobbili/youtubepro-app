# Music dashboard: Home's Moods and Eras rows

Status: **built 2026-12-06** (approved by the user the same day, floor: 3 calendar years, after a review by Codex).
Build notes: §8. Dashboard only: no engine, catalog, playlist, weekly-run or YouTube quota change. Changes one decision in
`dashboard-home.md` §10 (item 2, the Eras row) and the Moods row in §4.

## 1. Problem

Home's Moods row (each mood over the last 5 years, 2022–2026 today) and the Eras row's 2020s tiles (each mood over
2020–2026) show nearly the same songs. Measured on the catalog, 2026-12-06:

| | Hindi | Telugu |
| --- | --- | --- |
| Moods songs also in the 2020s tile | 100% | 100% |
| Same first 20 songs (by views) | 11–14 of 20 | 12–15 of 20 |

Every other row covers a different window (New hits: 12 months; 2010s and 2000s: nothing else; All-time hits: top 50
across all years), so this one pair is the only real duplication.

## 2. Facts the rule must respect

- **A song joins its mood playlist for good at its film's first anniversary**, one song at a time; until then it is a
  New hit. The previous year fills up through the current one: in December 2026, 2025 holds 97 of 100 Hindi songs and
  46 of 50 Telugu; in January it holds very few. *Corrected at build:* the top This Year songs (New hits) also sit in
  their mood playlist while in the window (125 per language; 122 Hindi and 121 Telugu from 2026 today). The current
  year's are on the New hits tiles only, never on Moods or Eras (user, 2026-12-06).
- A finished year holds about 100 Hindi songs (≈33 per mood) and 50 Telugu (≈16 per mood). These are estimates; the
  real split by mood varies by year.
- **The catalog starts in 2005.** "2000s" covers 2005–2009 until a backfill; the 90s have no songs yet.
- An Eras tile with no songs is already hidden.

## 3. Proposal

**Moods = the current decade, with a floor of 3 calendar years. Eras = the decades before it, whole except where
trimmed.**

- **Moods** covers the songs from the start of the current decade to last year, but always at least the last 3
  calendar years. In a decade's first three years it borrows the missing years from the end of the previous decade.
- **Eras** show the earlier decades, one tile per mood. The newest past decade splits into halves ("2015–19",
  "2010–14"); older decades stay whole ("2000s"; 90s by itself after a backfill). The previous decade gives up the
  years Moods borrowed. Every mood-playlist song is on exactly one Moods or Eras tile. *Split added at build (user,
  2026-12-06).*
- **Moods row contents (2026-12-06):** the three mood tiles, then Dance, Workout and Road trip
  (`mood-corrections-and-tag-moods.md` B.3): every song of that JioSaavn tag within the Moods range, most viewed first,
  no cap (user, 2026-12-06). The tag tiles use the same range and are not part of the one-tile-per-song rule, which is
  about mood-playlist songs.
- **Accepted behavior:** Moods is not a fixed-length "recent" window. It grows from 6 years (2026) to 9 (2029), then
  drops back to 3 in 2030, when the 2020–2026 songs move into the 2020s Eras tile.

### Rule

The boundaries come from the calendar only, never from which years happen to hold songs, so they are the same for
every language and predictable in January. `Y` is the server's current year (the date `/api/data` reports), `FLOOR = 3`.

```text
decade      = floor(Y / 10) * 10
moods       = min(decade, Y − FLOOR) … Y − 1                  (the current year never has mood songs)
era(d)      = max(d, first catalog year) … min(d + 9, moods.from − 1)    for each decade d < decade
an era whose range is empty, or that has no songs, is hidden
```

Sparse content changes the counts on a tile, never its range.

### What it looks like over time

| Year | Moods | Eras | Notes |
| --- | --- | --- | --- |
| 2026 | 2020–2025 | 2015–19, 2010–14, 2000s (2005–2009) | no borrowing; today's 2020s tiles leave Eras |
| 2029 | 2020–2028 | 2015–19, 2010–14, 2000s | Moods at its largest (9 years) |
| 2030 | 2027–2029 | **2025–26, 2020–24**, 2010s, 2000s | borrows 3 years; the 2020s split, the 2010s become whole |
| 2031 | 2028–2030 | 2025–27, 2020–24, … | borrows 2 |
| 2032 | 2029–2031 | 2025–28, 2020–24, … | borrows 1 |
| 2033 | 2030–2032 | 2025–29, 2020–24, … | a plain decade from here to 2039 |

### Labels

- **Moods' meta line** shows its range of song years: "2020–2025" today. Today's "2022–2026" names a year (2026) that
  has no mood songs; those songs are on New hits.
- **A half-decade tile shows its years** ("2015–19", "2010–14"; "2025–26" in 2030). **A whole-decade tile shows the
  decade only** ("2000s"), even when the catalog covers less of it (2005–2009 today). *Changed at build (user,
  2026-12-06):* the plan showed the range on a partial tile; the user preferred the plain decade.

### Size

Counts are estimates (the mood split varies, and last year is still filling):

| | Hindi, per mood | Telugu, per mood |
| --- | --- | --- |
| Moods today (2020–2025) | ≈200 songs | ≈100 songs |
| Moods at the floor, December (3 years nearly full) | ≈100 | ≈50 |
| Moods at the floor, January (2 years full, the third barely started) | ≈70 | ≈35 |
| Eras tiles today | 6 (2 decades × 3 moods) | 6 |

Eras drops from 9 tiles to 6 today; the row keeps its ‹ › buttons whenever it overflows.

## 4. Options considered

| Option | Result | Why not |
| --- | --- | --- |
| Keep as is (last 5 years + 2020s, 2010s, 2000s) | Works | The Moods / 2020s duplication above |
| Drop the Moods row | No overlap, no gap | The user keeps Moods: "recent in this mood" is its own entry |
| Moods rolling 5 years + whole past decades, current decade omitted | Never thin | Gap today (2020–21 on no tile), growing to 4 years before closing |
| Moods rolling 5 years + whole decades, current decade included | Never thin, no gap | Overlap: the current-decade tiles repeat Moods (today's problem) |
| Moods pinned to the decade, no floor | Round, simple | Empty for all of 2030; ≈33 / 16 songs per mood in 2031 at best |
| Half-decade Eras counted back from Moods (2017–21, 2012–16, …) | No gap, no overlap | Ranges shift every January; no round names |
| "Late 2010s / Early 2010s" split | Finer choice for the recent past | First declined; then adopted at build as "2015–19 / 2010–14" for the newest past decade (user, 2026-12-06) |

## 5. Build

All in `engine/src/music/dashboard.html`:

1. One pure helper returns the Moods range and the Era ranges from `Y`, the first catalog year and `FLOOR = 3` (one
   constant). `Y` comes from the server's date in `/api/data`, not from the newest year with songs.
2. The Moods tiles (`homeData` `mood:` lists) use the Moods range in place of the newest year and the 4 before; the
   Moods meta line shows that range.
3. `homeEras` returns the earlier decades, trimmed by the Moods range; the current decade is never an Era. The newest
   past decade is two half-decade tiles; older decades are one tile each.
4. Tests (the client has no unit tests today, so the helper also lives in `engine/src/music/views.ts` or a small shared
   module the page embeds, whichever keeps one copy of the rule):
   - Ranges for 2026, 2029, 2030, 2031, 2032 and 2033, with a catalog starting in 2005 and in 1990.
   - January rollover: on 2030-01-02, with no 2029 song yet in a mood list, the ranges are the same as in December.
   - Empty and sparse catalogs: ranges unchanged, tiles with no songs hidden, no errors.
   - Membership: for each mood, every song in that mood's playlist appears on exactly one tile, Moods or an Era.
     Songs not in a mood playlist (New hits not yet matured, album-only songs) are not counted.

Docs: `dashboard-home.md` §4 (Moods and Eras rows), §10 item 2 and §13; the Home entry in `docs/07-decisions.md`.

## 6. Acceptance checks (Hindi and Telugu)

- Moods reads "2020–2025" and holds each mood's playlist songs from 2020–2025; Eras shows 2015–19, 2010–14
  and 2000s only.
- Every song in a mood's playlist that is not still a New hit is on exactly one Moods or Eras tile of that mood
  (current-year New hits are on New hits only; see §2).
- An Eras tile opens its own Home page (that mood, those years, newest year first with year headings; no Mixer filters;
  owner, 2026-12-07); ▶ plays it; Back returns to Home; Go to list from the player reopens that page.
- The tests in §5 pass.

## 7. Decisions and open points

- **Floor size — decided (user, 2026-12-06): 3 calendar years** (≈70 Hindi / 35 Telugu songs per mood at the
  thinnest, in January). `FLOOR = 3`.
- **90s and 2000–2004 (separate, open):** appear by themselves after a catalog backfill, which is a separate decision (TMDB, YouTube
  quota, weekly run).

Resolved in review (Codex, 2026-12-06): the floor is described as calendar years with estimated counts; boundaries come
from `Y − 1`, not catalog contents; trimmed and partial Eras show their range; tests check song membership, January
rollover and sparse catalogs; the moving Moods length is stated as accepted behavior.

## 8. Build notes (2026-12-06)

- **One copy of the rule, on the server:** `homeRanges(year, firstYear, floor = 3)` in `engine/src/music/dashboard.ts`.
  `year` is the server's local calendar year (the Daily Mix day boundary); `firstYear` is the first configured year
  (`ranking.songsPerYear[0].from`, 2005), not the oldest year with songs. `/api/data` sends the result per language as
  `home`; the page filters each mood playlist by it and hides tiles with no songs.
- **Labels:** Moods' meta line shows its range; half-decade Eras tiles show their years, whole decades the decade only
  (user, 2026-12-06).
- **Moods through this year was tried and dropped** (user, 2026-12-06): it would repeat about 40 New hits per mood;
  this year's songs stay on New hits.
- **Checks (Hindi and Telugu, 1440 px and 390 px):** Moods "2020–2025"; Eras 2015–19, 2010–14 and 2000s only;
  on the live catalog every mood-playlist song outside New hits is on exactly one tile (Hindi 2,100, Telugu 1,050); an Eras
  tile opens its own Home page (no Mixer filters), plays on P, and Back returns to Home; the Eras row's ‹ › show while it
  overflows. Tests in `engine/test/music-home.test.ts`.
- **Edge:** on a server behind UTC, for the hours of 31 December after UTC midnight, a song whose film came out on
  1 January of that year has matured (the catalog uses the UTC date) but its year is not yet in Moods (the local year).
  It is on no tile until local midnight. A server ahead of UTC (India) has no gap.
