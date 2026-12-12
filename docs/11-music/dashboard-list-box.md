# Music dashboard: one list box on every song page — plan

**Drawn by (P4c, 2026-12-12):** the box is `ui/box.js` + `ui/box.css`, its chips `ui/chip.js`, its rows `ui/row.js`
(`p4c-shared-components.md` §14).

Status: **built 2026-12-07; amended and built 2026-12-08** (the pickers move into the box, §5.4). The user picked option B on the canvas,
approved the phone boards (long album names may wrap) and then the rest of the app (§5.1). Builds on `dashboard-look.md` §3.3–3.4 (the selection card), `dashboard-home.md`
(Home's pages), `dashboard-years.md`, `dashboard-albums.md` and `charts-health.md` §3. Data, ordering, queues, recipes,
Recent and the pipeline do not change. This pass only changes the layout of `engine/src/music/dashboard.html`.

## 1. Goal

The Charts boxes for New hits and All time hits are the model: one box with the filters at the top and the songs
under them. Every page that lists songs uses that box, on the web, on phones and with the remote.

## 2. Design canvas

"Unified list pages", https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST (private to the user). Where the canvas and
this plan differ, this plan wins. The canvas uses sample songs, counts and plain thumbnails.

Row **"One box: title → filters → Play → songs"** (reference, and option A, which was not taken)

| Board | Shows |
|---|---|
| [The pattern](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-Main) | Today's Charts › All time hits box, taken apart into its four bands |
| [Favorites · A](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-Favorites), [Album · A](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-Album), [Artist · A](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-Artist), [Daily Mix · A](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-DailyMix), [Era · A](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-Era) | Option A: a second title naming the selection, with its count. **Not taken.** |

Row **"B · no second title, Play row carries the rest"** (the approved design, web)

| Board | Shows |
|---|---|
| [Favorites · B](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-FavoritesB) | ♥ Favorites, mood chips (replacing the switch), Play 42 · Shuffle · newest first, Added column |
| [Album · B](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-AlbumB) | Album picture, film, year and music director in the header; mood chips; Play |
| [Artist · B](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-ArtistB) | Avatar, name, role and heart count in the header; ♥ + mood chips, years chips; Play · year span |
| [Daily Mix · B](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-DailyMixB) | Title, date and split bar; no chips; Play 30 · Shuffle; From column |
| [Era · B](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-EraB) | Era years as the title; mood chips (new); Play · newest year first; year headings |
| [Years · B](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-YearsB) | Year picker unchanged above; the box gains the year as its title; mood chips; Play |
| [Charts · B](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-ChartsB) | Trending, New hits, All time hits and Year in songs without the second title |
| [Home list · New hits · B](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-HomeNewHitsB) | A New hits tile's page: "New hits" title, mood chips with the tile's mood selected |
| [Home list · All-time hits · B](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-HomeAllTimeB) | An All-time hits tile's page: mood chips and JioSaavn tag chips, the tile's chip selected |

Row **"Phone · 390 px"**

| Board | Shows |
|---|---|
| [Phone · titles](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-PhoneTitles) | Every box header at phone width, the longest names included |
| [Phone · Charts](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-PhoneCharts) | The whole Charts scroll |
| [Phone · Home New hits](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-PhoneHomeNewHits), [Phone · Home All-time hits](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-PhoneHomeAllTime) | Home tile pages, first screen |
| [Phone · Favorites](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-PhoneFavorites), [Phone · Daily Mix](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-PhoneDailyMix) | First screen |
| [Phone · Album](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-PhoneAlbum), [Phone · Artist](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-PhoneArtist) | First screen, long album name wrapping |
| [Phone · Era](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-PhoneEra), [Phone · Years](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-PhoneYears) | First screen |

Row **"The rest of the app in the same box"** (web), and **"Phone · the rest"**

| Board | Shows |
|---|---|
| [Artists · unified](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-ArtistsU) | One box; the Singers / Music directors switch becomes two chips with counts; no Play row |
| [Charts · Artists on top + Mood through the years](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-ChartsOtherU) | Artists on top: both switches become chips. Mood through the years: title + range, colour key in the header, chart below |
| [Albums · unified](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-AlbumsU) | Year picker above, unchanged; the box gets the year as its title with "N albums · N songs" |
| [Mixer · unified](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-MixerU) | Mood tiles stay above as the chooser; the Years chips move into the box under the mood name, then Play |
| [Search · unified](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-SearchU), [Search · “kesariya”](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-SearchSong), [Search · “tum”](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-SearchMany) | The query as the page title; a Top matches box (artist and album cards) when anything matches; a Songs box with Play and no chips (§5.2). Top matches replaced by Artists and Albums boxes on 2026-12-10 (§5.2) |
| [Phone · Search](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-PhoneSearchU), [Phone · Search “tum”](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-PhoneSearchSong), [Phone · Artists](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-PhoneArtistsU), [Phone · Mixer](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-PhoneMixerU) | The same at 390 px |

## 3. Decisions (user, 2026-12-07)

1. **One box per list.** The tinted header holds, top to bottom: **title → filters → Play row**. The songs come
   below it. Nothing that narrows the list sits outside the box.
2. **Option B: no second title.** The selected chip already names the selection, and Play N gives the count. The Play
   row is `Play N · Shuffle`, then only facts that neither says, in grey (for example a year span, "top 50 of 612 · 9 over 1B"). A song
   count is never repeated next to Play N. An obvious order is not stated: "newest first" (Favorites) and "newest year
   first" (Mixer) were dropped (user, 2026-12-08).
3. **Mood chips** go on Favorites (replacing the segmented switch), Era (new) and the Home tile pages (new). Daily
   Mix has **no** mood chips.
4. **Home tile pages get chips.** On a New hits tile's page the chips are the moods. On an All-time hits tile's page
   the chips are the moods, a divider, then the JioSaavn tags (Dance, Workout, Road trip), each tag in its own colour.
   The tile you opened is the selected chip. The Moods tiles follow the same layout. **Any mood** comes first on all
   three (user, 2026-12-07): every mood chip's list of that row together, each song once, tags not included, in the
   row's order (New hits as ranked, Moods and All-time hits most viewed first; on All-time that is the per-mood top 50s
   combined, not a new top 50). It has a neutral card and a Mood column, as Any mood does elsewhere. Home has no Any
   mood tile.
5. **Long titles wrap** on phones, album names included, with no cut-off "…".
6. **Two containers, app-wide.** A chooser panel above picks what you look at (Years picker, Albums picker, Mixer
   mood tiles); the box narrows and plays it. Every filter inside a box is a chip: the grey segmented switches go. A box
   whose list is not songs (Artists, Artists on top, albums) has no Play row. Search has no chips.
   **Amended 2026-12-08 (user, §5.4):** Mixer, Albums, Years and History have no picker panel any more; their picker
   is chip rows (History: the week strip) inside the box, so every page opens with a titled box.
7. **Mixer**: the Years chips move from the panel into the box (user, 2026-12-07).
8. **Tint**: the header follows the selected mood (or tag). With "Any mood" it uses the page's own colour (Favorites
   pink `#FF9DB8`, Daily Mix coral, and since 2026-12-08 Years, Albums and Artists, §5.5), else the neutral grey.
   History's header is neutral grey with Any mood (2026-12-08; it was coral).

## 4. The box

| Band | Web | Phone |
|---|---|---|
| Title | Page name as `h1` (30 px Space Grotesk); a section name as `h2` on Charts. Album and Artist put their picture or avatar beside it, with the role label and meta. Short meta (date, "Last 12 months", "Era · 5 years") sits beside the title | 24 px, wraps, meta on its own line under the title. Album picture 112 × 63, avatar 56 |
| Filters | Today's chip rows (`narrowBar`): Mood, then Years where the page spans years | Each row scrolls sideways (as today) |
| Play row | `Play N`, `Shuffle`, then grey extras | Shuffle as an icon before Play N; extras wrap below the buttons |
| Songs | Today's rows for that page (Added column on Favorites, From on Daily Mix) | Today's 96 × 54 rows |

## 5. Page by page

| Page | Title band | Filters | Play row extras | Today → change |
|---|---|---|---|---|
| Charts · Trending | Trending this week | — | All years · dates | Second title removed |
| Charts · New hits | New hits | Mood | This Year · week to … | Second title removed |
| Charts · All time hits | All time hits | Mood · Years | top 50 of N · over 1B · over 500M | Second title removed |
| Charts · Year in songs | Year in songs | ◀ year ▶ | top 10 of N (Play only) | Second title removed |
| Home tile list | New hits / All-time hits / Moods, with its range | Moods (+ tags on All-time and Moods) | year span | Chips new; title becomes the list name |
| Favorites | ♥ Favorites | Mood | — ("newest first" dropped as obvious, user 2026-12-08) | Switch → chips; heading moves into the box |
| Daily Mix | Daily Mix · date, split bar | — | — | Second title removed |
| Era | Era years · "Era · N years" | Mood | newest year first | Chips new; title becomes the years |
| Album | Picture, Album, film, year · music · N songs | Mood | — | Panel above the box goes; identity moves into the header |
| Artist | Avatar, role, name, songs · years · ♥ N | ♥ + Mood, Years | year span | Panel above the box goes; identity moves into the header |
| Years | The year or era | Era, Year (§5.4), Mood | — | Box gains a title; picker moves into the box (§5.4) |

### 5.1 The rest of the app

| Page | Above the box | Title band | Filters | Play row |
|---|---|---|---|---|
| Artists | — | — (page `h1` stays above) | Singers · Music directors chips, with counts | none; the body is mood bubbles, then rows (`dashboard-artists.md`, 2026-12-08) |
| Charts · Artists on top | — | Artists on top | Singers · Music directors, divider, All years · Last 12 months | none |
| Charts · Mood through the years | — | Mood through the years · year range; colour key | — | none |
| Albums | — (§5.4) | The year or era · N albums · N songs | Era, Year (album counts) | none |
| Mixer | — (§5.4) | Mixer | ♥ + moods; Years chips (Last 12 months, All years, eras, From – to) | Play N · Shuffle · newest year first |

### 5.2 Search

The query is the page title ("“tum”"). Matching artists and albums each get a box above the songs: **Artists**, then
**Albums** (replaced the Top matches cards and "Also matching" links on 2026-12-10, `dashboard-fixes-2026-12-10.md`
F4/F5).
A **Songs** box follows: its title with "Also N in Telugu →" beside it, Play N · Shuffle · newest year first, then
the songs by year with the matched words highlighted. **Search has no chips** (user, 2026-12-07): it is a lookup,
and the big lists it can return (an artist's songs) are filtered on the artist's page, reached from the Artists box. A
song-name search with no artist or album match shows only the Songs box ([“kesariya”](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-SearchSong),
[“tum”](https://claude.ai/artifact/1dVSAjavweB7pm2xULeiST#artboard-SearchMany)).

**Matching is a plain substring (user, 2026-12-07).** The query, lowercased, must appear as typed in the song, film or credits; the highlight marks it. Matching that ignored spaces and punctuation ("newyork" finding "New York") was built and then reverted the same day: the user did not like it.

**Both languages (user, 2026-12-07).** Search looks in every language, but each language keeps its own box: one mixed
list would break the rule that every page, queue, Recent entry and Go to list belongs to one language, and would hide
which artist page (one per language) a name leads to.

- **Artists** and **Albums** (user, 2026-12-10) are one box each across all available languages, the current language
  first (artists then by catalog songs, albums by views). Artists holds singers and music directors together; a row
  says the role ("Singer", "Music director", or both) and, for another language, the language ("Singer · Telugu"), and
  opens the artist in their main role in that language. An album row shows the film, year, music director, songs and
  views. Each box shows 5 rows, then "Show all N", which expands it in place (rows load 200 at a time, each box on
  its own). Expansion is kept for the query and language through redraws; a new query or language starts collapsed.
- **Back from a result returns to the results** (2026-12-10): same query and language, boxes expanded as they were,
  same scroll position and focused row; the ‹ names the search. First focus is the first Artists row (else Albums,
  else Play); Back from a row in Artists or Albums goes to that box's first row, and from there on as Back on the page.
- The current language's Songs box is as above. Each other language with matches gets its own box after it: the first
  5 songs (newest year first, the year in the film line) and "See all N →", which switches language and keeps the
  query. A row there plays all of that language's matches, as a queue of that language.
- With two song boxes the titles name their language ("Hindi songs", "Telugu songs"); with one it is "Songs". A
  language with no matches shows no box; with no matches anywhere, "Songs" says "No matches".
- The "Also N in Telugu →" link beside the title is gone: the box replaces it. Search still has no chips (♥ included).

Health keeps its current layout (internal, to be hidden).

### 5.3 The ♥ filter on every song list (user, 2026-12-07)

The Artist page's heart chip is now on every song list except Favorites (already favorites) and the Daily Mix: Charts
(Trending, New hits, All time hits, Year in songs), Home tile pages, Era, Mixer, Years and Album. Search has none
(it has no chips, §5.2).

- It leads the box's first chip row, shows once the page holds a favorite (or while on), and is pink when on.
- Its count is what Play N becomes when pressed: the favorites the other chips select. The Artist chip now counts the
  same way; the artist header's ♥ N stays the artist's total.
- With it on, the other chips count favorites too, the queue is named "… · Favorites", and the recipe carries
  `fav: true`, so Recent and Go to list reopen it. Where the list would be neutral (Any mood) the box tints pink.
- Charts: on All time hits and Year in songs it narrows before the cut (your 50 / 10 most viewed favorites); on
  Trending and New hits it narrows the chart's list.
- It persists like the page's mood (Mixer, Years, Album, each Charts section); Home lists and Era keep it while their
  chips change and reset when reopened from Home; a new album opens with it off.

### 5.3 Build notes (2026-12-07)

- Mood through the years: the colour key moved into the header, so the labels beside the last column went (one key).
- Phones: a chip row scrolls its selected chip into view (a Home list opened on Workout, say), as the Years picker does.
- The phone sticky bar shows the box's title and the selected chips, since the Play row has no title of its own.
- Search ignores the mood and years of older Recent entries: it always lists every match.
- First focus is Play on Favorites, Album and Artist too (it was the selected chip); the chosen chip when nothing plays.

### 5.4 The pickers move into the box (user, 2026-12-08)

The first box on Mixer, Albums, Years and History was a picker with no title, unlike every other box. Canvas
"Muzic · First box headings", https://claude.ai/artifact/38YKRvbSHb7BYsiDgoLna3 (private to the user): the user chose
row C (the picker as chip rows inside the box) over A (a heading on the picker) and B (the full-size picker inside the
box), with one change: the Mixer's title stays "Mixer".

| Page | Title band | Chip rows | Play row |
|---|---|---|---|
| Mixer | Mixer (fixed, not the mood's name) | ♥ + All moods and the moods, counts in the chosen years; Years chips | Play N · Shuffle · newest year first |
| Years | Years · the year or era · the mood, if one is chosen | Eras (song counts); the open era's years (song counts); ♥ + Mood | Play N · Shuffle |
| Albums | Albums · the year or era · N albums · N songs | Eras (album counts); the open era's years (album counts) | none |
| History | Last 7 days or the day · N plays · N songs | The week strip (bars up to 88 px, 56 on phones); ♥ \| moods \| Played 2+ times | Play N · Shuffle |

- The open era is the chosen era, or the chosen year's era. An era chip chooses the whole era; while one of its years
  is chosen, the era chip is outlined, not filled.
- Mixer mood chips stay pressable at 0: a mood with nothing in the chosen years opens on all years, as the tiles did.
  With ♥ on, they count favorites.
- History's language chips stay above the box: they narrow the whole page.
- Gone: the mood tiles, the year buttons' mood-mix bars and the picker panel (`.cpanel`).
- Opening a page still focuses the chosen mood, year (or era) or day. Remote order: title → chip rows → Play → rows.
  The phone sticky bar leaves out a chip that repeats the title (the year on Years).

- Full-name titles (user, 2026-12-08): the Years, Albums and Eras boxes name the place first, then the year or era,
  then the chosen mood ("Years · 2026 · Party", "Albums · 2026", "Eras · 2015–19 · Party", the era as its chip writes it; Eras meta is "N years").
  Like Mixer, these are box titles, not page headings.
  The Home row pages (New hits, Moods, All-time hits) do the same: the row's name, then the chosen mood or JioSaavn
  tag ("Moods · Romantic", "All-time hits · Dance"); Any mood shows the row's name alone. The range stays as meta.

### 5.5 Page colours for Years, Albums and Artists; History grey (user, 2026-12-08)

The user asked for colour on the Years, Albums and Artists box headers, and a plain grey one on History.

| Page | Colour with no mood chosen | Also used on |
|---|---|---|
| Years | indigo `#8C93FF` | its queues and the page glow |
| Albums | gold `#E9C46A` | the Album page with Any mood |
| Artists | mint `#5ED39A` | the Artist page with Any mood |
| History | neutral grey (was coral) | queues keep coral |

- A chosen mood still tints the header in the mood's colour, and the ♥ filter on Any mood still tints it pink.
- The three colours sit apart from the moods, the JioSaavn tags (violet, red, teal), This Year lime and Favorites pink.
  They are first picks: change them in `PAGEC` in `dashboard.html`.
- Charts (same day): with Any mood, New hits is now coral and All time hits lime; the two colours were swapped.

### 5.6 Years into the Mixer, a Search tab, Back in the box title (user, 2026-12-08; ADR-030)

Canvas: "Muzic: Mixer years, search button, overlay back", https://claude.ai/artifact/2jvMaBD3JRSgr5pnFe3DHi. Built the
same day.

- **Mixer:** ♥ + moods, then Last 12 months · All years · the eras · From – to, then the open era's years (the chosen era,
  or the chosen year's era; its chip is outlined while one of its years is chosen). One year plays most viewed first
  with no year heading. Title "Mixer · <years> · <mood>"; All years and Any mood add nothing.
- **Years page removed** from the rail, the tabs and the place list. `#/<lang>/years/…`, Years queues in Recent and
  ⋯ → Year open the Mixer on that year. Albums keeps its own era and year chips.
- **Search:** phones show the field only on the Search tab (and while a search is open); the tab focuses it. The
  empty tab shows nothing below the field. A round ‹ before the field (and phone Back) returns to the page Search
  was opened from, at its scroll position. Web unchanged.
- **Back:** each page's back row ("‹ Home", "‹ Artists", "‹ Albums · 2023", "‹ <Home list>", More pages' "‹ Home") becomes a
  round ‹ before the first box's title, same target; on Artists (no title) it leads the Role chips. On phones a copy
  floats top-left after it scrolls away, and the slim bar starts with one. Health (no box) keeps its link. History keeps
  its listening total row.
- **Said once:** no year range beside Play on New hits, Moods, All-time hits (the range stays under the title) and
  Artist (the chosen years show on their chip, the span under the name); no "N albums · N songs" on Albums.

## 6. Build steps

1. **`actRow` → Play row.** Add a mode with no title: `Play N`, `Shuffle`, then a grey meta span. Charts, Home lists,
   Favorites, Daily Mix, Era, Album, Artist and Years switch to it. Search's Songs box uses it too; Search drops its `narrowBar`.
2. **Title band helper.** One helper for the title band (plain title, title + meta, or identity with picture or
   avatar), used as the first part of `selCard`'s head. Album and Artist drop their `.cpanel`.
   Artists, Artists on top and Albums use it with no Play row.
3. **Favorites.** Replace the `.seg` mood switch with `narrowBar` mood chips (counts as today, "Any mood" for All).
4. **Era.** Add mood chips. Switching mood keeps the era and swaps the mood in the page state and recipe
   (`{ kind: 'era', mood, era }`).
5. **Home tile pages.** Add chips from the tile's row: `new:<mood>` ↔ the moods; `all:<mood>` / `tag:<tag>` ↔
   moods | tags; `mood:<mood>` / `moodtag:<tag>` the same for Moods. A chip changes `S.home.key`. Back to Home works
   as today.
6. **Years.** Give the box the year or era as its title band.
7. **Chips for switches.** Artists' role switch and Artists on top's role and window switches become chips (`.seg`
   goes from these pages). Mixer's Years chips move from `.cpanel.mix` into the box.
8. **Phones.** Title band at 24 px with wrapping (no ellipsis, unlike today's `.actrow` titles); meta under the title;
   Play row extras wrap under the buttons.
9. **Remote.** Down goes title band → chip rows → Play → first row. The first focus on a page is still Play
   (`data-entry`).
10. Update `dashboard-look.md` §3.4 to point here, and set the status of this plan to built.

## 7. Verification

- Chrome at 1440, 1100 and 800 px; device emulation at 393 × 852.
- Each page: chips change the list and the tint; Play and Shuffle play what is shown; Recent replays reopen the same
  page and chip (Era and Home lists especially, since their recipes now change from the page).
- Long names: "Rocky Aur Rani Kii Prem Kahaani" (album), "Shankar–Ehsaan–Loy" (artist) on a phone.
- Remote: focus order of §6.9 on Charts, Album, Artist and a Home tile page.
