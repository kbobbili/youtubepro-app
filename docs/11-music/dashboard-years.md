# Music dashboard: Years page overhaul

> **Superseded 2026-12-08 (ADR-030):** the Years page was removed; its era and year chips now sit in the Mixer box
> (`dashboard-list-box.md` §5.6). Kept for history.

Status: **built 2026-12-05** (`engine/src/music/dashboard.html`). The user chose direction B ("one page") on the canvas
the same day. Verified in Chrome at 1440 px and in phone emulation (393 × 852). Builds on `dashboard-look.md` (choose
panel and selection card) and the no-pipeline-terms rule (`docs/07-decisions.md`).

**Design canvas:** "Music catalog dashboard redesign", https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud, row "Years
overhaul": `YearsPicker` (B, built), `YearsPickerMobile` (B on a phone, built) and `YearsGrid` (A: a card per era with ▶
on every year; not chosen).

## 1. Problem

- You could not play every song of a year: the Years map's cells were year × one mood, and the Year page played the
  whole year only one page deeper.
- The map showed internal columns (Ranked, Catalog) and a This Year column that belongs on Listen.
- Years was two pages (map, then Year with ◀ 2012 ▶), unlike Listen's single choose → narrow → play → list page.

## 2. Design (built)

**Amended 2026-12-08** (`dashboard-list-box.md` §5.4, user): the choose panel is gone. The box opens with the year
or era as its title, then two chip rows (the eras with song counts; the open era's years with song counts), then
♥ + Mood, Play and the songs. The years' mood-mix bars are gone. The rest of this section is the 2026-12-05 layout.

- **One page.** The choose panel holds one row per era: the era button ("2010–14 · 500 songs"), a hairline, then that
  era's year buttons, newest first. Each year button shows the year and a thin Party / Romantic / Soulful mix bar.
  Picking a year or an era fills the selection card below; the page does not change and focus stays on the button.
- **Selection card.** Mood chips with counts (header tinted by the chosen mood, neutral for All moods), then the title
  ("2012", "2010–14 · Romantic"), "N songs", Play N and Shuffle, then the songs.
- **What plays.** A year: its songs, most viewed first. An era: newest year first, most viewed within each year, with
  year headings (the mood playlists' order). Songs are catalog songs; no rank, cut line or faded rows.
- **Default and memory.** The page remembers the last year or era picked (in the session); with none it starts on the
  newest year. The mood choice is kept when the year changes, as Years chips are on Listen.
- **Ways in.** The row ⋯ menu's Year item and the Charts "Mood through the years" segments open Years with that year
  (and mood) selected. Recent entries replay a year or an era (`{ kind: 'year', year | era, mood }`).
- **Remote.** The panel is one band: entering it from the card lands on the selected year or era; inside it, arrows move
  between buttons; OK selects. Order: picker → Mood → Play · Shuffle → rows. Back: row → Play → menu (there is no longer
  a Year page to step back from).
- **Phones.** Each era row scrolls sideways to the panel's edge (era button 92 px, year buttons 68 px); the selected year
  is scrolled into view. Years is a plain tab page: no page layer for Back.
- **Gone.** The Years map (era × mood grid), the Year page and its ◀ 2012 ▶ stepper, the This Year, Ranked and Catalog
  columns.

## 3. Build notes

- `yearsData(L, { year } | { era }, mood)` replaces `yearData`; `renderYears()` replaces `renderYearsMap()` and
  `renderYear()`. State: `S.year` or `S.yera` (an era key, `"2010-2014"`).
- The year grid uses `repeat(auto-fill, minmax(100px, 1fr))`, so a 7-year 2020s row and 5-year rows line up and narrow
  windows wrap.
- Checked: year and era selection, mood narrowing (era 2010–14 · Romantic: 219 songs with five year headings), the D-pad
  walk (year → Right → Down within the panel → Mood → Play → rows; Back row → Play → menu), phone layout and sticky bar.
  `pnpm typecheck` and the dashboard tests pass. Not checked: a real TV remote or phone.
