# Moviez: the big picture

**Status:** direction set 2026-12-11 (ADR-034); nothing built. This is the long-range plan: where Moviez is heading,
what it is made of, and the order it gets built in. Details will be refined section by section (owner, 2026-12-11).
The shared server, sign-in, paths and the bad-video loop are specified in `docs/kapps-platform.md`; this file does not
repeat them.

## 1. Where we want to be

**One sentence:** open Moviez on the TV, pick a Telugu or Hindi film, and it plays full screen, full length, in good
quality, from where you left off.

```text
Open Moviez → Continue watching, or something good to start → choose a film → it plays → leave
```

The end state, in product terms:

- **A large, trustworthy catalog** of full-length Telugu and Hindi films on YouTube, every one checked to be the real
  film, whole, in its own language, and playable. Thousands of films, from the classics to recent releases.
- **It keeps itself healthy.** Broken or bad uploads leave on their own or with one tap, and the weekly run finds
  replacements. Nobody reviews channels or curates lists by hand.
- **Easy to browse without typing.** Language, decade, star, director and genre narrow the catalog. Home always offers
  something to watch. Search is there, but a TV remote never needs it.
- **Personal across devices.** Favorites, Watch later and resume points follow the person from phone to laptop to
  TV, because they live on the server, as Muzic's do.
- **The same family as Muzic.** One install, one sign-in, one look, a switch between the two. Music and film link to
  each other: an album opens its film, a film offers its songs.
- **TV is the main screen.** The layout is designed for a remote on a 10-foot screen. Phone and laptop are fitted from
  it, even though they are built first.

### 1.1 Product principles

1. **The catalog is the product.** Accuracy beats size: a wrong film or a 40-minute cut is worse than a missing one.
2. **Never fabricate film data.** Titles, years, cast, runtimes and posters come from TMDB; video facts come from
   YouTube's API. Unknown stays unknown.
3. **No hand curation, no channel review.** Automatic checks decide what's shown; people only remove what's bad.
4. **Viewing, not maintenance, on listener pages.** Channels, check dates and pipeline terms live on Health only (as
   Muzic's "no pipeline terms in the UI" rule).
5. **Never circumvent YouTube.** The official embed player only; its ads, controls and branding stay. No downloads, no
   stream extraction.
6. **Keep it simple.** A family app for a few people: no machinery for rare cases a manual fix with Claude handles.

### 1.2 Out of scope

Shows, web series, live TV, short films, trailers-as-content, general YouTube browsing, ratings, comments, social
features, and recommendation algorithms beyond simple rules.

## 2. Where we are today

| | State |
|---|---|
| Muzic | Live at `/` on 4173, D-pad ready, invite and TV-pairing sign-in, listener data in `user.db`. One 6,800-line `dashboard.html` |
| Shared platform | Decided (ADR-034, `kapps-platform.md`); not built. Shared look, player and sign-in still live inside Muzic's page |
| Movie catalog | None in this repo. The media-library project holds 1,945 films (1,530 Telugu, 415 Hindi, 1951–2024) and 1,617 people in a JSON file, found by YouTube search, TMDB-anchored, each with up to ~5 alternate videos |
| Movie pipeline | None here. Media-library has a working TMDB harvest, a search ladder, an eligibility gate and identity rules in plain JavaScript |
| TV | Muzic's D-pad paths checked in a headless browser; media-library has a working Android TV WebView shell |
| Pages and look for Moviez | Not designed |

## 3. The catalog: how films get in

### 3.1 The pipeline

```text
TMDB: which films exist          (language × year, original language only)
        │
        ▼
YouTube: candidate uploads        (search ladder + uploads of channels that already supplied films)
        │
        ▼
videos.list: facts                (duration, embeddable, region, HD, channel, views)
        │
        ▼
checks: is it this film, whole?   (identity + playability, §3.3)
        │
        ▼
rank: best upload + alternates    (§3.4)
        │
        ▼
moviez.db: shown films
```

### 3.2 Which films exist (the universe)

- **TMDB lists each language-year's films**, original language only (no dubs), the same way music lists films for
  songs. Music already stores Telugu and Hindi films per year (`music_films`) and has a TMDB client; Moviez reuses the
  client and may read music's list rather than fetch it twice.
- Media-library built its universe from actor filmographies (lead actors with three or more films). Language × year
  is simpler and more complete; actor seeds can still decide which films are searched first.
- **Years:** 1951 to the present. Recent releases appear on YouTube months after the cinema, so recent years are
  re-checked often.
- **Priority:** films with more TMDB votes or popularity are searched first, so the budget goes to films people know.

### 3.3 Checks a video must pass

Ported from media-library's gate and identity rules (`scripts/research/lib/gate.js`, `identity-rules.js`), which
already name these rejection reasons:

| Check | Rule (thresholds are configuration) |
|---|---|
| Identity | The title matches the film (folded titles, alternate titles from TMDB); the year doesn't contradict; the listed cast doesn't contradict |
| Language | Not declared as another language; not dubbed (ADR-025's rule) |
| Full length | At least 90 minutes and close to the TMDB runtime; a truncated upload ranks last or is rejected |
| Playable | Public, embeddable, available in the US (ADR-015) |
| Quality | HD preferred; SD allowed only when nothing better passes (to decide) |
| Kind | Not a trailer, scene, song jukebox, "part 1/2" or review |

**Claude for unclear cases (option):** title matching is where search-found uploads go wrong. As music uses Claude to
match titles to films, Moviez can ask Claude to judge candidates the rules can't settle (Anthropic cost is not a
constraint). To decide after measuring the rules on the seed.

### 3.4 Ranking uploads of one film

One upload is primary; the rest that pass are alternates, ready for when the primary goes. Order (to tune): the film's
rights holder first when known, then HD, then the longest that fits the runtime, then the most viewed. A removed
video is never ranked again (`kapps-platform.md` §5.2).

### 3.5 Learned channels (cheap discovery, no review)

Search costs 100 units per call; a channel's uploads list costs about 1 unit per 50 videos. A channel that has
already supplied films that passed the checks becomes a **learned channel**: the weekly run lists its new uploads and
puts them through the same checks. This is automatic: no channel is approved or reviewed, and a learned channel's
upload still has to pass every check. Channels whose uploads keep getting removed stop being listed.

### 3.6 Seed from media-library

Step one of the catalog (`kapps-platform.md` §5.4): import `movies.json` into `moviez.db`, re-read every primary and
alternate video with `videos.list` (about 10,000 videos, roughly 200 units), re-run the checks, and report how many
films survive and why the others failed. That report sets the first thresholds.

### 3.7 Quota

One Google Cloud project, 10,000 units a day, shared with sports and music.

| Work | Cost |
|---|---|
| Seed import | ~200 units, once |
| Weekly availability re-check of every shown and alternate video | ~1 unit per 50 videos: ~250 units for the seed |
| Learned channels' new uploads | ~1 unit per 50 uploads |
| Search for new films and the retry list | 100 units per search: the main cost; a weekly budget (to set) |

## 4. The experience

**Not designed yet.** Pages get designed on a canvas first, as Muzic's were. This is the starting outline.

### 4.1 Places

| Place | What it does |
|---|---|
| **Home** | A launchpad: Continue watching, then rows that always offer something to start (ideas: Recently added, Popular, a decade, a star, a random pick with refresh, Watch later, Films from your music favorites) |
| **Browse** | One language's catalog as a poster grid, narrowed by decade/year, star, director, genre; sort newest first (media-library's default) or popular |
| **Film page** | Poster/backdrop, title, original title, year, runtime, genres, cast, director, synopsis; Play (or Resume), Favorite, Watch later; "Songs from this film" when Muzic has its album |
| **Player** | Full screen, the shared player; Resume; a menu with Remove video (reason) |
| **Search** | Films and people; a person narrows Browse (people are a way to find a film, not a page; media-library's rule) |
| **My films** | Favorites, Watch later, History (watched and in progress), per person, across devices |
| **Health** (owner) | Moviez's section of the one Health page: catalog size, last run, retry list, recent removals, quota |

Language follows the global switch (ADR-026). The Muzic / Moviez switch sits in the rail and phone header.

### 4.2 Watching

- **Resume** through the embed's start time; progress saved periodically and on leaving.
- **Watched** when most of the film is seen (threshold to decide, e.g. 90% or within the last ten minutes).
- **Continue watching** shows in-progress films, newest first, and drops a film once watched.
- **Recovery:** when the embed fails, the shared player removes the video if the error means it can't play, then offers
  the film's next upload. No "Watch on YouTube" link (Muzic's no-link rule) unless decided otherwise.
- Background audio does not matter for films; full-screen video does.

### 4.3 Ordering signal (open)

YouTube views measure an upload, not a film, and are split across re-uploads; TMDB votes and popularity measure the
film. Proposal: TMDB for "Popular", release year for the default order. To decide with the page design.

### 4.4 Music links

Films are keyed `(language, tmdb_id)` in both apps. A Muzic album can show "Watch the film" when Moviez has it; a
Moviez film can play its songs in Muzic. Both are cheap joins once the two catalogs exist.

## 5. Data

### 5.1 `moviez.db` (catalog)

| Table | Holds |
|---|---|
| `films` | `(language, tmdb_id)`, title, original title, year, release date, runtime, genres, synopsis, poster and backdrop paths, TMDB popularity and votes |
| `people`, `credits` | TMDB people (name, photo), role (actor, actress, director), billing order |
| `videos` | video ID, film, channel ID and name, duration, HD, embeddable, US-available, views, status, checked at, rank (primary or alternate), found via (seed, search, channel) |
| `removed_videos` | video ID, film, reason, by (person or player), at |
| `retry_films` | film, since, last searched, attempts |
| `channels` | learned channels: ID, name, films supplied, removals, last listed |
| `runs` | weekly run log for Health |

### 5.2 `user.db` (per person, shared with Muzic)

`movie_favorites`, `movie_watch_later`, `movie_progress` (position, duration, updated, watched), `movie_plays`
(started, device). Same per-person rules and write gate as Muzic's listener data (ADR-032).

## 6. Server

- The same process and router as Muzic, endpoints under `/api/moviez/` (`kapps-platform.md` §1).
- **Catalog payload:** a few thousand films fits one compressed, cached index (ETag/304, as Muzic's catalog poll),
  with detail (cast, synopsis) fetched per film. Measure before choosing paging.
- Posters from TMDB's image CDN, thumbnails from YouTube's; never stored locally.
- Writes: progress, favorites, watch later, remove video, all through the shared write gate.

## 7. Operations

- **Weekly run** (`pnpm moviez weekly`, own lock and config), at a different time from music's:
  1. re-check availability of every shown and alternate video; promote alternates for anything gone;
  2. list learned channels' new uploads and check them;
  3. search for the retry list and for new or unsearched films, within the budget;
  4. refresh TMDB for recent years (new films, posters, runtimes).
- **Health:** last run, films shown and hidden, retry list size, removals this week, quota spent.
- **Backups:** `moviez.db` joins the backup list (`backups-plan.md`). Listener data is already covered by `user.db`.
- **Dev:** `pnpm music dev` (4174) serves both apps with its own `user.db` copy; Moviez's dev catalog is a copy of prod's.

## 8. TV

Option B (`kapps-platform.md` §6): the same pages in the WebView shell, with a TV layout mode. Moviez's layouts are
drawn at TV size first: poster rows that scroll sideways with the D-pad, a large film page, Play focused on arrival,
Back up one level. Built after web and phone work.

## 9. Milestones

Order set by the owner (ADR-034). Each milestone ends with something that can be used or measured.

| # | Milestone | Ends when |
|---|---|---|
| M0 | **Ground work (Muzic):** performance work splits `dashboard.html`; shared look, player and sign-in pulled out; Muzic moves to `/muzic/`; the TV try in the WebView shell | Muzic works at `/muzic/` on phone, laptop and TV; shared code ready for a second page |
| M1 | **Catalog foundation:** `moviez.db`, the importer, the checks ported, the seed re-verified | A survival report: how many seed films pass, and why the rest fail; thresholds set |
| M2 | **First playable page:** `/moviez/` with a plain Browse and the player; the app switch | You can pick a film on phone or laptop and watch it |
| M3 | **Designed product (web and phone):** canvas, then Home, Browse, Film page, Search, My films; resume and Continue watching | A working Moviez you'd use daily |
| M4 | **Self-healing:** Remove video, automatic removal on player errors, alternates, retry list, weekly run, Health section | Bad videos leave without anyone fixing them; a week of runs looks healthy |
| M5 | **Catalog growth:** TMDB universe beyond the seed, learned channels, search budget, Claude for unclear matches if measured useful | The catalog grows weekly without new failure types |
| M6 | **TV layout:** Moviez TV screens (and Muzic's if M0's try asks for it), shell installed on the TV | Moviez is pleasant with a remote on the TV |
| M7 | **Links and extras:** film ↔ songs links, owner admin view of movie watching, other languages | As chosen then |

M4 can start alongside M3: the removal path matters as soon as people watch.

## 10. Risks

| Risk | Effect | Handling |
|---|---|---|
| Takedowns (aggregators) | Films vanish | Weekly re-check, alternates, retry list, learned channels |
| Wrong film or wrong version | Trust drops fast | Identity checks, runtime check, Claude for unclear cases, Remove video |
| Dubbed uploads | Wrong language | Language rules (ADR-025), TMDB original language |
| Low quality uploads | Poor viewing on TV | Prefer HD; SD only when nothing else (to decide) |
| Search quota | Slow catalog growth | Learned channels first, popular films first, a fixed weekly budget |
| Ads in long films | Mid-roll interruptions | Accepted (official player rule) |
| TV performance | Sluggish on a cheap TV box | M0's TV try; a lean Moviez page; posters sized for TV |
| One shared server | A bug or restart stops both apps | Accepted (ADR-034); dev server for all work |

## 11. Open decisions

- Ordering signal for Popular and Home rows (§4.3).
- Watched threshold (§4.2).
- SD fallback, and the full-length margin against TMDB runtime (from M1's report).
- Claude for identity checks: yes or no (after M1).
- Moviez's weekly search budget.
- "Watch on YouTube" as a last resort when every upload fails.
- Home rows and page design (canvas, M3).
- Languages after Telugu and Hindi (Tamil, Malayalam, English?), and whether a language's catalog starts at 1951.
- Whether Moviez reads music's TMDB film lists or keeps its own.

## 12. What comes from media-library

| Take | Leave |
|---|---|
| The 1,945-film seed (`movies.json`) | The UI and its gold palette |
| Identity rules and rejection reasons (`identity-rules.js`, `gate.js`, `validate/shared.js`) | Vanilla JS + Tailwind front-end code |
| The search ladder (`ladder.js`) and title folding (`title.js`) | Device-only storage (`localStorage` collections) |
| Product rules: one language at a time, people as filters, Continue watching, random picks, Home as a launchpad | The JSON catalog files and the 30 MB research file (archived) |
| The Android TV shell (`android/`) and its real-TV lessons (`docs/specialized/TV-VALIDATION.md`, decision log) | Its static Vercel hosting |
| Playback lessons: resume via start time, the player frame never takes focus, a minimal app transport | |
