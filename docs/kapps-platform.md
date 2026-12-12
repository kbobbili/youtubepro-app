# kapps: Muzic and Moviez in one app

**Status:** decided 2026-12-11 (ADR-034). Step 1 (Muzic performance) done 2026-12-12; step 2a, the two paths, built
2026-12-12 (`kapps-paths.md`), waiting for its release. Moviez, full-length Indian films on YouTube, joins Muzic
as a second app on the same server. Sports stays a section of Muzic (ADR-033). Moviez's long-range plan: `docs/13-moviez/plan.md`. Read with `docs/07-decisions.md`
(ADR-032, ADR-033, ADR-034), `docs/11-music/backups-plan.md` and `docs/11-music/performance-optimizations.md`.

## 1. Shape

One laptop, one Tailscale host, one server process, two apps at their own paths:

```text
https://kapps.tail1bc450.ts.net/          → the app used last (Muzic on a first visit)
https://kapps.tail1bc450.ts.net/muzic/    → Muzic
https://kapps.tail1bc450.ts.net/moviez/   → Moviez
https://kapps.tail1bc450.ts.net/api/…     → one API (movie endpoints under /api/moviez/)

                 one Node server (prod 4173, dev 4174)
             ┌───────────────┴───────────────┐
         /muzic/ page                    /moviez/ page
             └── shared: sign-in, look, player, TV shell, Health, backups ──┘
             │                               │
       mediacenter.db                    moviez.db
       music job + lock                  movie job + lock
                         user.db
       people, devices, invites + each app's listener data
```

- **One install, named KAPZ** ("Kalyan's apps", owner 2026-12-12; the TV launcher's name too; manifest `scope: /`) with a Muzic / Moviez switch in the rail and the phone header, like the
  language switch. One TV app.
- **One sign-in.** The session cookie covers the whole site, so nobody signs in twice. Invite links and TV pairing
  codes work for both apps.
- **Muzic moves from `/` to `/muzic/`.** The home-screen icon keeps working, since its start address `/` forwards.
  Its hash routes (ADR-028) are unchanged under the new path. The bare `/` remembers the last app on the device.

## 2. What moving Muzic to `/muzic/` touches

Built 2026-12-12 (`kapps-paths.md` §8):

- The page is served at `/muzic/` (`/muzic` redirects); the manifest's `start_url` stays `/` (a small forward page:
  a hash goes to Muzic, a bare `/` to the last app, the query kept) and `scope` stays `/`. The install is named KAPZ.
- `/moviez/` serves Moviez's empty frame: the shared sign-in, rail or tabs, the switch and an empty Home box.
- API calls already use absolute `/api/…` paths and keep working. Asset and icon URLs are checked.
- Invite links and the pairing page open on `/` and land in the app used last.
- An old `/#/hindi/…` link: the page at `/` forwards to `/muzic/` keeping the hash (the hash never reaches the server,
  so the forward is done in the page).
- Tailscale Funnel needs no change: the whole host already proxies to 4173.

## 3. What the two apps share

| Area | Shared |
|---|---|
| Server | One process: routing, compression, JSON helpers, Origin allowlist, error pages, the watchdog task, `pnpm music prod`/`dev` |
| Sign-in | People, devices, invites, TV pairing codes, owner-only routes, the loopback-is-not-owner rule (ADR-032) |
| Look | The logo family, type (Figtree, Space Grotesk), colour tokens, boxes and lists, the player shell, phone and TV sizing blocks (`11-music/dashboard-look.md`) |
| Player | One YouTube embed wrapper: queue, Media Session, error handling, resume |
| Health | One Health page with a section per app; the Server card (uptime, backups, disk) once |
| Backups | The one copy function (`VACUUM INTO` → check → Drive) over a list of databases: `mediacenter.db`, `user.db`, `moviez.db` |
| Pipeline patterns | TMDB anchoring, `videos.list` re-verification, Claude matching, budgets, locks |

The shared front-end code (look, player, sign-in, layout shell) is pulled out of `dashboard.html` during the
performance work, before Moviez starts, so Moviez is built on it from the first line. **Built (P4c, 2026-12-12):** the
components live in `engine/src/web/ui/`; their inputs, focus markup and tokens are listed in
`11-music/p4c-shared-components.md` §14 ("The note Moviez starts from").

## 4. What stays per app

| Area | Muzic | Moviez |
|---|---|---|
| Catalog | `data/prod/mediacenter.db` | `data/prod/moviez.db` (own migrations and schema version) |
| Listener data | `user.db` music tables | `user.db` movie tables: favorites, watch progress (resume position, watched), plays |
| Config, job, lock | `config/music.yaml`, weekly music run, `music.lock` | own config, own weekly run, own lock |
| Sources | Official label channels by ID (ADR-019, ADR-024) | Any channel, checked automatically (§5) |
| Pages | Home, Mixer, Albums, Artists, Charts, History… | its own pages, built TV-first in layout, web and phone first in order (§7) |
| Quota | music's weekly budget | its own weekly budget from the same project, after sports and music |

A separate catalog file means the two weekly jobs never wait on one SQLite writer, and either catalog can be
rebuilt, migrated or restored alone.

## 5. Moviez: sources and the bad-video loop

### 5.1 What a film's video must pass

Any channel may supply a film, aggregators included; there is no channel review. A video is shown only after
`videos.list` confirms:

- **full length:** duration close to the film's TMDB runtime (a truncated upload is not the film; thresholds are
  configuration to tune);
- **embeddable** and **available in the US** (ADR-015);
- **in the film's original language** (ADR-025's rule): no dubs;
- **not** a trailer, scene, song jukebox or "part 1/2".

Discovery may use YouTube search (media-library's query ladder: `"<title>" <language> full movie`, then with year,
lead actor, alternate titles). A search snippet is never shown before these checks.

### 5.2 Removing a bad video

```text
player error (can't play)  ─┐
                            ├─► video removed ─► next alternate that passes? ─ yes ─► film plays it
person taps "Remove video" ─┘   (hidden at once,         │
                                 never picked again)     no
                                                         ▼
                                              film hidden, joins the retry list
                                                         │
                                         weekly run: look for a new upload
                                         (within budget) ─► passes §5.1 ─► film back
```

- **Who:** any signed-in person, from the player's menu, with a reason (corrupted, cut, wrong film, wrong language,
  poor quality). No confirmation step beyond the menu.
- **Automatic:** a player error meaning the video can't play (removed, private, embedding off) removes it the same way.
  A plain network error does not.
- **Stored:** the removed video ID, film, reason, who or what removed it, and when. A removed video is never chosen
  again for that film. Health shows the retry list and recent removals; no action is needed there.
- **Weekly run:** re-checks every shown video's availability (`videos.list`, about 1 unit per 50), then searches for
  films on the retry list, oldest first, within the search budget.

### 5.3 Catalog tables (first draft)

| Table | Holds |
|---|---|
| `films` | `(language, tmdb_id)` key, title, original title, year, runtime, genres, synopsis, poster |
| `people`, `credits` | cast and directors from TMDB |
| `videos` | video ID, film, channel ID and name, duration, embeddable, region, status, checked at, primary or alternate |
| `removed_videos` | video ID, film, reason, by (person or player), at |
| `retry_films` | film, since, last searched, attempts |

### 5.4 Seed from media-library

The media-library project (`MYWS/media-library`, a static Telugu/Hindi movie site, 2026-09) is mined, not reused:

- **Imported once:** `src/data/movies.json`: 1,945 films (1,530 Telugu, 415 Hindi, 1951–2024) and 1,617 people,
  TMDB-anchored, every video over 80 minutes, each with up to ~5 alternate videos. Every primary and alternate is
  re-read with `videos.list` on import (about 10,000 videos, roughly 200 units), which also fills in the channel IDs
  the file lacks.
- **Archived, not imported:** `movies-research.json` (30 MB of search evidence).
- **Lessons kept:** the query ladder; a truncated upload ranks last; language-qualified film IDs; one language at a
  time (ADR-026); people as a way to find a film; Continue Watching with resume through the embed's start time; random
  picks. Its decision log also holds tested Android TV lessons (see §6).
- **Not reused:** its UI, its vanilla-JS + Tailwind code, its device-only storage (Muzic keeps listener data on the
  server).

## 6. TV

- **Option B:** the same pages in an Android TV WebView shell, with a TV layout mode (like `body.phone`) where a page
  needs it. **Built (P4b, 2026-12-12):** the shell appends `KappsTV/1` to its user agent, which gives the page
  `body.tv` and the TV SIZES zoom `--tv-k` (1 = designed sizes; P6 tunes it). `?screen=tv` tests it in a desktop
  browser. A native app only if the WebView fails the go/no-go in `12-tv-app/tv-version-updates.md` §7.3.
- **Shell:** start from media-library's `android/` shell (about 765 lines of Kotlin, no app logic): full screen, real
  key events, HTML5 full-screen video, autoplay allowed, only the app's own origin inside the WebView. Point its one
  origin setting at the Funnel address; the TV signs in with a pairing code and needs no Tailscale.
- **Lessons from that project's real-TV work:** the YouTube frame is never a focus target (the app draws a minimal
  transport); the first arrow press only places focus; a search field waits for OK before the keyboard opens; the page
  states the panel size, and full-screen playback has to escape that sizing.
- **Muzic is phone- and laptop-first; Moviez is watched on the TV.** Moviez screens are designed at TV size, then
  fitted to phone and laptop, even though web and phone are built first.

## 7. Order of work (user, 2026-12-11)

1. **Muzic performance** (`11-music/performance-optimizations.md`): split the 6,800-line `dashboard.html`, pulling out
   the shared look, player and sign-in that Moviez will use.
2. **Muzic to `/muzic/`** (§2) with an empty Moviez frame at `/moviez/` (`kapps-paths.md`, owner 2026-12-12), then
   try it on the TV in the WebView shell (the check that was P6 of the perf plan). If it feels poor there, add a
   Muzic TV layout later.
3. **Moviez for web and phone:** `moviez.db`, the importer, the checks and bad-video loop, the pages. A working product
   first.
4. **TV layout mode** for Moviez, and for Muzic if step 2 calls for it.

## 8. Rules of thumb

- Each app keeps its own catalog, job and lock, so one app's long job never stops the other.
- Shared code lives in one place from step 1 on; neither app copies the other's.
- Never start a second server on 4173 (CLAUDE.md).
- Music's sourcing rules don't loosen because Moviez's are wider.

## 9. Open

- ~~`/` forwarding~~: **resolved 2026-12-12 (owner):** the last app on this device, Muzic when there is none.
- Moviez's pages and home layout: to design (a canvas first, as Muzic's pages were).
- Full-length and language thresholds: set from the seed import's numbers.
- Moviez's weekly search budget (each search costs 100 units).
- Languages beyond Telugu and Hindi.
