# Music dashboard: Home's Moods and Eras rows

Status: **proposed, 2026-12-06; awaiting the user's review.** Dashboard only: no engine, catalog, playlist, weekly-run
or YouTube quota change. Changes one decision in `dashboard-home.md` §10 (item 2, the Eras row) and the Moods row in §4.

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

- **The current year is never in a mood list.** A song joins its mood playlist after its first anniversary; until then
  it is a New hit. Each finished year holds about 100 Hindi songs (≈33 per mood) and 50 Telugu (≈16 per mood); 2026
  holds 0 (2025: 97 Hindi, 46 Telugu).
- **The catalog starts in 2005.** "2000s" means 2005–2009 until a backfill; the 90s have no songs yet.
- An Eras tile with no songs is already hidden.

## 3. Proposal

**Moods = the current decade, with a floor of 3 full years. Eras = the decades before it, whole.**

- **Moods** covers from the start of the current decade to now, but always at least the last 3 finished years. In the
  first three years of a decade it borrows the missing years from the end of the previous decade.
- **Eras** show each earlier decade as one tile per mood (2010s, 2000s; 90s by itself after a backfill). The previous
  decade's tile gives up the years Moods borrowed, so no year is ever on two tiles or on none.

Rule, with `Y` the current year, `full` the newest year with songs in the mood lists (in practice `Y − 1`) and
`FLOOR = 3`:

```text
decade      = floor(Y / 10) * 10
moods.from  = min(decade, full − FLOOR + 1)      moods.to = Y
era(d).from = max(d, first catalog year)         era(d).to = min(d + 9, moods.from − 1)   for each decade d < decade
an era with from > to, or no songs, is hidden
```

### What it looks like over time

| Year | Moods (songs from) | Eras | Notes |
| --- | --- | --- | --- |
| 2026 | 2020–2025 | 2010s, 2000s (2005–09) | no borrowing; today's 2020s tiles leave Eras |
| 2029 | 2020–2028 | 2010s, 2000s | Moods at its largest (9 years) |
| 2030 | 2027–2029 | **2020s = 2020–26**, 2010s, 2000s | borrows 3 years; the new decade has none yet |
| 2031 | 2028–2030 | 2020s = 2020–27, … | borrows 2 |
| 2032 | 2029–2031 | 2020s = 2020–28, … | borrows 1 |
| 2033 | 2030–2032 | 2020s whole, … | same as a plain decade from here to 2039 |

Moods' meta line shows the years it covers (e.g. "2020–2026"), as today.

### Size today

| | Hindi | Telugu |
| --- | --- | --- |
| Moods, per mood (6 finished years) | ≈200 songs | ≈100 songs |
| Moods at the floor (3 years), per mood | ≈100 | ≈50 |
| Eras tiles | 6 (2 decades × 3 moods) | 6 |

Eras drops from 9 tiles to 6 today; the row keeps its ‹ › buttons whenever it overflows.

## 4. Options considered

| Option | Result | Why not |
| --- | --- | --- |
| Keep as is (last 5 years + 2020s, 2010s, 2000s) | Works | The Moods / 2020s duplication above |
| Drop the Moods row | No overlap, no gap | The user keeps Moods: "recent in this mood" is its own entry |
| Moods rolling 5 years, Eras whole decades | Never thin | Gap today (2020–21 on no tile); overlap after 2030 |
| Moods pinned to the decade, no floor | Round, simple | Empty for all of 2030; ≈33 / 16 songs per mood in 2031 |
| Half-decade Eras counted back from Moods (2017–21, 2012–16, …) | No gap, no overlap | Ranges shift every January; no round names |
| "Late 2010s / Early 2010s" split | Finer choice for the recent past | User preferred whole past decades (2026-12-06) |

## 5. Build

All in `engine/src/music/dashboard.html`:

1. One helper returns the Moods range and the Era ranges from the rule above (`FLOOR = 3`, one constant).
2. The Moods tiles (`homeData` `mood:` lists) use the Moods range in place of the newest year and the 4 before.
3. `homeEras` returns the earlier decades, trimmed by the Moods range; the current decade is never an Era.
4. Tests: the rule as a pure function, checked for 2026, 2029, 2030, 2031, 2032 and 2033 (no gap, no overlap, floor
   held), with a catalog starting in 2005 and in 1990.

Docs: `dashboard-home.md` §4 (Moods and Eras rows), §10 item 2 and §13; the Home entry in `docs/07-decisions.md`.

## 6. Acceptance checks (Hindi and Telugu)

- Moods reads "2020–2026" and holds the 2020–2025 songs of each mood; Eras shows 2010s and 2000s only.
- No song is on both a Moods tile and an Eras tile of the same mood; every catalog year from 2005 is on one of them.
- An Eras tile still opens the Mixer on that mood and those years; ▶ plays it; Back returns to Home.
- The rule's tests pass for the years in §3, including a catalog with the 90s.

## 7. Open points for review

- **Floor size:** 3 years (≈100 Hindi / 50 Telugu songs per mood at the thinnest). 2 is leaner; 4 borrows longer.
- **Trimmed tile label:** in 2030–2032 the "2020s" tile stops short (e.g. 2020–26). Keep the plain "2020s" label, or
  show the range on the tile in those years?
- **90s and 2000–2004:** appear by themselves after a catalog backfill, which is a separate decision (TMDB, YouTube
  quota, weekly run).
