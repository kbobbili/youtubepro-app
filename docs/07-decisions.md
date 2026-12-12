# Media Center — Decision Log (ADR-lite)

ADR-001 to ADR-017 were written for SportsCenter and still govern the sports half. ADR-018 onward cover the move to Media Center (sports + music).

## ADR-001 — Custom React Native TV client
**Decision:** Build a purpose-built React Native TV app.  
**Why:** The differentiated product is the lean-back discovery UX.  
**Alternatives considered:** TiviMate (IPTV/EPG abstraction), Jellyfin (owned-library abstraction), Kodi (flexible but media-center UX), WebView (viable prototype, native TV preferred).
**Partly superseded by ADR-034 (2026-12-11):** the TV app is first an Android TV WebView shell around Muzic and Moviez; a native app only if that fails.

## ADR-002 — Event-first, not YouTube-first
Sports data determines what happened; YouTube supplies video after an event is selected.

## ADR-003 — Official/authorized sources only
No arbitrary YouTube results. Prefer missing content over questionable content.

## ADR-004 — Source registry by immutable IDs
Trust channel IDs, not names/logos.

## ADR-005 — Rolling 7-day Home
Unwatched content survives day boundaries. History metadata can persist ~90 days.

## ADR-006 — Spoiler-free by default
Do not lead with scores/winners. Use neutral generated event titles when source metadata spoils results.

## ADR-007 — Thin TV client
Keep intelligence in SportsCenter Engine. Do not build media-server/transcoding infrastructure.

## ADR-008 — Sport-specific eligibility and source resolution
Cricket, tennis, soccer, US leagues, and F1 have materially different rules; implement adapters rather than one generic heuristic.

## ADR-009 — No Shows/Movies/Live TV in V1
The earlier “personal TV hub” idea is deferred. First prove a focused sports-highlight product.  
**Partly superseded by ADR-018 (2026-12-04):** curated music videos are now in scope. Shows, movies and live TV stay out.
**Partly superseded by ADR-034 (2026-12-11):** full-length films are in scope as Moviez. Shows and live TV stay out.

## ADR-010 — Catch Me Up is the primary action
Quick/Standard/Everything queues support lean-back use; browsing is secondary.

## ADR-011 — Known uploads before search
Check approved channel uploads first; constrained channel-specific search is fallback.

## ADR-012 — Content reliability gates development
Before heavy polish, validate eligible-event-to-playable-highlight coverage over 7–14 days.

## ADR-013 — SportsCenter application name
**Decision:** The application is named SportsCenter.  
**History:** Pulse / PulseTV were brainstorming names, superseded by the final name in `intro.md`. Existing product and architecture decisions remain unchanged.  
**Note:** Private, sideloaded use only. "SportsCenter" is an existing ESPN brand; revisit the name if distribution is ever considered.  
**Superseded by ADR-018 (2026-12-04):** the project is now Media Center. "SportsCenter" remains the name of the sports half and of its playlists.

## ADR-014 — Engine runs on the home laptop
**Decision:** For now the SportsCenter Engine runs on the user's always-on home laptop and serves the TV over the LAN.  
**Why:** Simplest setup for one user and one TV; no cloud infrastructure before content coverage is proven.  
**Consequences:** The TV caches the last library so laptop sleep/outage degrades to stale content rather than an empty app. Hosting can move later without changing the library contract.

## ADR-015 — Viewer region is the US
**Decision:** Source resolution, rights mapping, and playability checks target a US viewer.  
**Why:** The TV and user are in the US; regional rights (e.g. US soccer broadcasters, US cricket rights) and region-blocked uploads depend on it.  
**Consequences:** Playability checks evaluate US availability. Region stays a configuration value so registry entries keep their `regions[]` scope.

## ADR-016 — ESPN-first event data behind per-sport adapters
**Decision:** Start each sport with ESPN's public scoreboard JSON (unofficial, undocumented, free), isolated behind a per-sport adapter so any sport can switch providers without touching eligibility, discovery, or the TV contract.
**Why:** Desk research on 2026-10-02 found no affordable aggregator covering all seven sports; tennis and cricket were the gaps for every low-cost option checked. This is a strategy choice, not proven coverage.
**Status:** Validated for NFL only (see `10-sport-integrations/nfl.md`). Coverage, freshness, and ranking quality for other sports remain open per sport. Candidate fallbacks (nflverse, Jolpica, CricketData.org, football-data.org) are unvalidated.
**Risk:** No service guarantee; ESPN can change or block endpoints. Adapters must report failed or incomplete fetches as such, never as "no events".

## ADR-017 — Engine runtime: Node 24 + TypeScript + SQLite
**Decision:** The engine is a TypeScript CLI on Node 24 (`tsx`, no build step) in a pnpm workspace, persisting to Node's built-in `node:sqlite` at `data/mediacenter.db` (named `sportscenter.db` until 2026-12-06; see ADR-018). The TV ↔ engine contract lives in `packages/contracts` (zod schema).
**Why:** One language across engine and React Native client; no native database dependency; a single file is easy to inspect and back up on the laptop.
**Note:** One YouTube API key (one Google Cloud project) is used. Keys are not rotated to stretch quota; measured usage is ~11 units per run.
**Update (user, 2026-12-05):** The key was replaced by a newly approved one (a replacement, not rotation: one key at a time). The quota ledger is now project-aware: it stores a fingerprint of the key in use (never the key) and, when the key changes, counts only usage recorded from that moment and ignores an exhaustion mark set under the previous key. Publishing uses OAuth, whose quota belongs to the OAuth client's project; check that project before Slice 7. The user replaced the key once more the same day (another project, which the user reports Google provided). ⚠ YouTube's policies forbid spreading one app over several projects to multiply quota; one project per app, with a quota increase on it, is the intended path.

## ADR-018 — Media Center: sports and music
**Decision (2026-12-04):** The project is renamed **Media Center** (folder `media-center`; the GitHub repository stays `youtubepro-app`). It now covers sports highlights **and** curated Hindi and Telugu music videos. Both are delivered as private YouTube playlists played in SmartTube.
**Why:** Music needs the same machinery the sports engine already has: channel-uploads listing, the daily quota budget, playlist reconciliation, OAuth, and the scheduler on the laptop.
**Preserves:** ADR-001 to ADR-017 still govern sports. Internal identifiers are deliberately unchanged: the playlist ownership marker `[sportscenter install=… collection=…]` (**must never change**, because existing playlists are recognized by it and would be recreated, breaking SmartTube pins), the `@sportscenter/*` packages, the scheduled task name, and the "SportsCenter · …" playlist titles.

**Update (user, 2026-12-06):** the engine database is renamed `data/sportscenter.db` → `data/mediacenter.db`, since it now holds music as well as sports. The file was backed up first (`data/backups/sportscenter-pre-rename-2026-12-07T023752Z.db`, integrity checked, row counts matched) and renamed with nothing running. The engine fails closed if it finds only the old name, so it never creates an empty database beside the real one. The other internal identifiers above stay unchanged.

**Update (user, 2026-12-10):** production's databases move into their own folder: `data/prod/mediacenter.db`, `data/prod/user.db` and their backups in `data/prod/backups` (the dev server's copy stays in `data/dev`). The files were moved with the server stopped and nothing else open, then checked (`quick_check` ok). Every entry point fails closed while a database is still at its old place in `data/`, so nothing creates an empty database in `data/prod`. Other files (`catalog.json`, `music-catalog.json`, `secrets/`, `state/`, `logs/`) stay where they were.

**Update (user, 2026-12-11):** delivery through YouTube playlists ends; see ADR-033. Full-length films come in as
Moviez (ADR-034).
**Still out of scope:** shows, live TV, and general YouTube browsing.

## ADR-019 — Music is catalog-first, not event-first
**Decision (updated 2026-12-04 after the prototype):** Songs have no event feed, so music does not use the sports adapters. **TMDB** lists each year's films (with composer credits); **YouTube views** of official label videos are the only ranking signal, compared within a release year (the rolling last 12 months use views per day); **Claude** matches video titles to film and song, merges duplicate names and assigns one mood. Song lists per film come from **JioSaavn** album track lists, accepted only when the album's composer matches TMDB, with **Wikipedia** track listings as the fallback.
**Why:** Upload dates are unreliable (labels re-upload old songs). In the Hindi 2012 prototype, YouTube views produced the better list; JioSaavn play counts agreed on 62 of the top 100 and added mostly unpublishable or wrong-film songs, so they are not used for ranking. Spotify closed its editorial, mood and popularity data to new apps; JioSaavn and Gaana have no official API.
**Consequences:** Official channels only, trusted by channel ID (same spirit as ADR-003/004). No hand curation. JioSaavn is optional: if it breaks, Wikipedia and then Claude's own names take over. Dependencies: `ANTHROPIC_API_KEY`, `TMDB_API_READ_TOKEN`. Details: `11-music/plan.md`.
**Amended 2026-12-06 (user approved the plan and asked for the build; lists picked by Claude at the user's request):** JioSaavn also supplies **tags** (Dance, Workout, Road trip) from configured **editorial playlists**, trusted by playlist ID as label channels are (`config/music.yaml` `tags.lists`). Tags choose which songs are in a list; **YouTube views still decide the order**; JioSaavn play counts are never used. Tags are a separate, overlapping layer: Claude's one mood per song is unchanged and keeps driving the published playlists, Moods, Eras and the Daily Mix. Tags appear only as three tiles in the dashboard's All-time hits row and are never published to YouTube. If JioSaavn changes for good, the tiles keep their last good songs and Health warns. Details: `11-music/jiosaavn-tags.md`.
**Amended 2026-12-06 (owner mood corrections and tags in Moods; plan approved after reviews by Claude and Codex, built the same day):** "No hand curation" becomes **"no hand curation beyond owner mood corrections."** In the dashboard the listener can change a song's published mood (Party, Romantic or Soulful). The correction is stored per song in the dashboard's own `data/user.db` (user schema v2, `mood_corrections`), not the engine database, kept matched across renames and merges as favorites are (the latest correction wins a merge), and wins over Claude's tag, which stays in `music_tags` so "Claude's choice" can restore it. A correction changes only a song's mood: it never adds, removes or reorders songs. It applies in the dashboard only; the weekly run, `data/music-catalog.json` and YouTube are unchanged (if publishing resumes, the weekly run would read `user.db` read-only). The tags also show in Home's **Moods** row (every tag song in the Moods years, most viewed first, no cap; own list key), and JioSaavn's **year lists** are allowed for years in that range, looked for each January. Details: `11-music/mood-corrections-and-tag-moods.md`.

## ADR-020 — Music runs weekly, not hourly
**Decision (user, 2026-12-04):** The hourly chain stays sports-only. Music runs on its own weekly schedule, and manually during the initial backfill.
**Why:** New songs don't need hourly freshness; a weekly run keeps cost and log noise low.
**Consequences:** Sports has priority on the shared daily YouTube quota: music only spends what is left after a fixed reserve for sports.

## ADR-021 — Music in the engine: own module, shared ledger and reconciler
**Decision (user, 2026-12-04):** Music is its own engine module with its own catalog file (`data/music-catalog.json`), config (`config/music.yaml`), commands (`pnpm music …`) and lock (`music.lock`). It shares three things with sports: `data/mediacenter.db` (named `sportscenter.db` until 2026-12-06; schema v4 adds music tables only), a project-wide YouTube quota ledger, and the playlist reconciler core, whose input is generalized to a list of desired collections. Sports waits up to ~60 s for the engine lock instead of failing; music takes the engine lock only to publish, in slices of about 10 writes. Phase 2 excludes the Wikipedia fallback and disappearing-video swaps.
**Why:** Putting music collections in `config/collections.yaml` would make the hourly chain publish music and drain the quota; no component recorded total units used per day; a long music run holding the single fail-fast lock would fail hourly sports steps.
**Preserves:** The hourly chain and `pnpm sync-playlists` stay sports-only. The ownership marker format and install ID are unchanged; music collection ids must start with `music-` and may not collide with sports ids. Dry run stays the default. The reconciler refactor lands only with green publisher tests and a sports dry run showing zero changes.
**Details:** `11-music/plan.md` §5.

## ADR-022 — Three music moods
**Decision (user, 2026-12-04):** Music playlists use three moods: Party, Romantic, Soulful. Claude still tags Feel-Good; those songs publish in Soulful through a config mapping, so the choice never requires re-tagging.
**Why:** Only 2 of the top 100 songs in the Hindi 2012 prototype were Feel-Good, too few for a playlist.

## ADR-023 — Music tagging: Haiku parses, Opus decides mood per song
**Decision (user, 2026-12-04, after a measured comparison):** Claude tagging is split. Claude Haiku 5.5 reads each video title (film, song name, video kind, exclusions); Claude Opus 5.5 decides one mood per song and merges duplicate song names. Models are configuration (`config/music.yaml` `claude.parse` / `claude.mood`); changing one bumps the tag prompt version.
**Why:** On Hindi 2012 every model parsed titles at 95–99% agreement with Opus, but mood (what the playlists are built on) agreed only 68% with Haiku and 73% with Sonnet, against Opus's own 89% re-run consistency. Haiku parsing plus one Opus decision per song (about 200 songs instead of about 450 videos) matched that 89% for $0.19 per language-year instead of $1.00.
**Consequences:** The full backfill is estimated at roughly $8–15 instead of $40–80, before the Batches API. Haiku names about 7% of songs differently from a film's track list (mostly dropped version suffixes such as "(Instrumental)") and tags a few video clips as songs; Slice 6 checks the effect on the top 100. The Claude API stays the backend; using the Claude Code subscription was considered and set aside (shared usage limits, unattended runs). `pnpm music compare-models` re-measures any model pair without changing stored tags.
**Update (user, 2026-12-05):** Claude API cost is no longer a constraint, so Opus 5.5 also parses titles (tag prompt v5; every video is re-tagged once). The split into a per-video parse and a per-song mood pass stays: one mood decision per song keeps a song's videos consistent. On Hindi 2012, Opus names 99.4% of songs as the track list does (Haiku 92.8%) and agrees on song or not 99.0% (Haiku 97.6%). The full backfill is roughly $40–80.

## ADR-024 — Music: channel-restricted search recovers a capped label's older uploads
**Decision (user, 2026-12-05):** For a label whose uploads listing is capped (YouTube lists only a channel's newest 20,000 uploads; T-Series stops at 2015-09-28), music may call `search.list` restricted to that label's channel ID (`channelId`, `type=video`) to find older uploads. It is used **only for recovery**: one search per film selected by a configured rule (`config/music.yaml` `recovery.search`; T-Series 2005–2015 albums with ≤2 songs found and TMDB popularity ≥ 0.5, plus films without a verified album with ≤1 song and popularity ≥ 1.0, about 150 films), resumable across days within the music budget. Every hit is re-read with `videos.list` and stored only when YouTube reports that same channel as the uploader; search snippets are never stored, ranked or published unverified.
**Why:** The long-form uploads list ends at the same 2015 upload, and the label's playlists recover only part of the older catalog (T-Series found 52% of its album tracks, against 65–74% for Zee, Sony and YRF). A 2026-12-05 probe found Lage Raho Munna Bhai's 2011 uploads by channel search.
**Preserves:** ADR-004 and ADR-019: official channels only, trusted by channel ID, never arbitrary search results. The rule's channel must be one of the language's configured channels (config validation). Search costs 100 units per call, counted at that weight by the quota ledger, so the sports reserve holds. Not part of the weekly run.
**Consequences:** About 15,000 units over 2–3 days of the music budget, once. `search.list` also has its own limit of 100 calls per project per day; reaching it stops the run cleanly without marking the shared quota day exhausted. Videos found this way are marked `found_via = 'search'` and refreshed like any mirrored video. Details: `11-music/plan.md` §5.11.

## ADR-025 — Music: songs from films first made in the language, in that language only
**Decision (user, 2026-12-05, planning Telugu):** A language's playlists contain songs from films whose original language is that language (TMDB `original_language`, as film lists are already chosen), sung in that language. Dubbed films (for example Telugu dubs of Tamil films) are out, and another language's version of a film's song (the Hindi version of a Telugu film's song, or the reverse) is never that song's chosen video and never counts toward its views.
**Why:** Pan-India films upload one song in four or five languages, often on the same label channel. Without this rule a Hindi upload could become a Telugu song's video and its views would decide the Telugu ranking.
**Consequences:** The Telugu tag prompt gets an explicit other-language exclusion before the Telugu prototype tags anything. **Hindi is not re-tagged (user, 2026-12-05):** the prompt version becomes per language, so the change touches only Telugu, which has no tags yet. Hindi needs no change: in its catalog only 7 ranked songs have a chosen video that names another language, none in any year's top 100. Details and the other Telugu risks: `11-music/plan.md` §5.12.

## ADR-026 — Music dashboard: language is a mode on catalog pages, a filter on personal pages
**Decision (user, 2026-12-07, ahead of adding English):** Catalog pages (Home, Mixer, Albums, Years, Artists, Charts) show one language at a time, chosen with the global switch in the top-right corner (हिंदी · తెలుగు, a third part when English arrives; a menu only at five or more languages). Personal pages (History, Favorites) span every language: each visit opens on **All**, and language chips with counts under the title narrow the page. The global switch is hidden on those pages, and a chip never changes the global language. Search keeps crossing languages (current language first).
**Why:** YouTube views are the only ranking signal and are not comparable across languages, so a mixed catalog list would bury the smaller ones. Your own listening and favorites can't bury anything, and an "All" inside the global switch would give one control two meanings. Canvas: https://claude.ai/artifact/BpN357YaNohi94F3zy6ESw.
**Consequences:** Page only; the server, `user.db` and plays keep storing per language. A queue started on All mixes languages; it is never put in Recent (Recent stays per language), and Go to list returns to the same chip. Home's Favorites tile still counts and plays the current language. Details: `11-music/listener-data.md` §9, `11-music/dashboard-home.md` §6.2.
**Amended (user, 2026-12-08): Favorites follows the global switch.** Only History spans languages. Favorites shows one language, the global switch stays visible there, and its chips and All are gone. **Why:** the user never wants favorites across languages; everything around them (Home tile, Recent) was already per language, and the All view caused a tile/page mismatch. History keeps All because a day's listening across languages is useful.
**Follow-up (user, 2026-12-07):** English is in the switch and chips ahead of its catalog, as a dashboard-only **preview language** (`config/music.yaml` `dashboard.previewLanguages`): the server sends it as an empty language (every year pending), Health leaves it out, and the weekly run, mirror, publishing and write gate never see it. It moves to `languages` when the English catalog is built. The app's visible name is **Muzic** for now (a placeholder; the final name will also be five letters), which leaves room for the three-part switch in the phone header.

**Follow-up 2026-12-07 (brand):** the app is named Muzic, the first of a planned family of personal apps (Sportz,
Finanz). The owner chose logo direction A: a round badge with a soft gradient, holding the TV frame, with a per-app symbol and colour
(Muzic: play, coral). The z every name shares is drawn in the app's gradient. In Muzic the name is larger: 28 px with a 38 px tile in the web menu, 30 px with a 37 px tile in
the phone header. Details: `docs/11-music/dashboard-install.md` §3.2.

**Follow-up 2026-12-07 (page chrome):** pages no longer show their place name (Home, Mixer, Albums, Years, Artists,
Charts, History, Health) on web or phone; the rail or tabs already say where you are, and the h1 stays for screen
readers. On phones, the places in the More sheet (Artists, Charts, History) open with a "‹ Home" back link naming the
tab they return to. A soft glow now tops every page but Health, in the mood's colour on mood lists; the contour lines stay
on Home (`docs/11-music/dashboard-home.md` §3).

## ADR-027 — Music dashboard: Charts shows what's winning; Home is what to play
**Decision (user, 2026-12-08):** Charts stops repeating Home. New hits and All time hits leave Charts (they stay on Home), and Charts leads with three weekly boxes built on the weekly view history: **Top 25 this week** (catalog songs of any year by this week's gain, with ▲/▼/NEW/BACK, weeks on the chart and best place; chips ♥, Top 25, Biggest jumps; the All years / This year filter was dropped from both boxes on 2026-12-08 as a confusing second time window), **Top 10 albums this week** (films by their songs' summed gain) and **Milestones** (songs that passed 100M, 500M or a billion this week, the next to cross, the 1B club). Year in songs, Artists on top and Mood through the years stay.
**Why:** Home answers "what should I play?"; Charts should answer "what's winning, and what changed?", which needs rank movement Home cannot show. Canvas: https://claude.ai/artifact/A12nyTJS4swVwbkvMRSLze.
**Consequences:** `/api/data` gains `weeks` per language (gains per song per week, this week's crossings); the page ranks. Until the second weekly reading (2026-12-12) both charts rank by views a day; movement starts with the third. Trending is now the Biggest jumps chip. Details: `11-music/charts-weekly.md`.
**Amended (user, 2026-12-08, direction C):** the boxes are **Top 25 Songs** (This week · Last 3 months · Biggest jumps) and **Top 10 Albums** (This week · Last 3 months); Last 3 months ranks by the total gained over the weeks kept (the 93-day view history), without movement; both chips are always shown, even while the history is too short to tell them apart. Milestones' second view is the **Recent 1B club** (songs seen crossing a billion in the history kept first, then the rest, newest release first; `weeks.joined`). **Year in songs is retired:** with lifetime views it repeated the Mixer on one year; its top singer and music director moved into the Mixer's header on one year. **Home gains a Trending now row** after Recent and before New hits, with Top 25 and Top 10 tiles that open the Charts boxes: two doors to one list, no copy on Home. Canvas boards "C · Home" and "C · Charts". **Amended (user, 2026-12-08):** a tile opens a Home page holding only its box (`#/<language>/top-25`, `top-10`), back to Home, with no link to the rest of Charts.

## ADR-028 — Music dashboard: the page lives in the URL; a fresh open starts on Home
**Decision (user, 2026-12-08):** the address always names the page on screen (`#/hindi/eras/romantic/2015-2019`,
`#/hindi/album/2026/<film>`, `#/hindi/years/2026/soulful`), so a reload keeps it and a link can be copied. A reload of the
same tab also gets its scroll and "‹ Home" return back (session storage). The bare address, which the home-screen icon
opens, always starts on Home; the old "last place while a queue is kept" rule is gone (the queue still shows in the player).
**Why:** a refresh landing on Home felt like a reset; Home stays the start of a new listening session.
**Consequences:** the URL is written with `replaceState` after each render, never pushed, so phone Back keeps its layer
entries; a URL pasted into the tab opens its page; on desktop Back/Forward moves only between such pasted URLs (the full
Back trail is still deferred). Only the page and its mood go in the URL; ♥ and other narrowing chips stay out. Format:
`11-music/dashboard-home.md` §9.

## ADR-029 — Music dashboard: compact phone sizes, set in one CSS block
**Decision (user, 2026-12-08; built 2026-12-08):** the whole phone app (pages, sheets, menus, mini bar, tabs, player in
both orientations) uses compact sizes: song thumbnails 80 × 45, song titles 14, top bar 52, tabs 50, Home tiles 132,
chips and Play drawn 32 and 38. Tap areas stay 44 px (extended past anything drawn smaller), song titles never go under
14 px, other running text under 12, short labels under 11, thumbnails under 80 wide; the search box stays 16 px. Every
phone size is a CSS variable in one `PHONE SIZES: edit here` block, and one knob, `--ph-k`, slides them all between the
old sizes (0) and the approved ones (1); a single size can be set outright. With it, the portrait player shows the
queue's name as a chip under the song (one-mood queues in that mood's colour, others grey; a tap is Go to list), its
queue heading reads "Up next", and mood words in box titles take their mood colour.
**Why:** phone pages showed about 5 songs at a time where music apps show 8–10; the owner wants to tune the result by
living with it, without code changes. Canvas: https://claude.ai/artifact/ULRSZcQWrwMRiCyci3BvTX.
**Consequences:** new phone styles read the `--ph-*` variables rather than fixed pixels; the web and TV layouts keep
their sizes. (Since P4b, 2026-12-12: sizes the laptop shares are role tokens set in the same block; `--ph-*` is
phone-only. `11-music/p4b-tokens-sizes.md`.) Go to list now also minimises an open player. Device pass on both phones pending. Details and build notes:
`11-music/dashboard-phone-compact.md`.

## ADR-030 — Music dashboard: Years joins the Mixer; a Search tab on phones; Back in the box title
**Decision (user, 2026-12-08; built 2026-12-08):** the Years page is gone. The Mixer box holds moods, eras and the open
era's years, and its title names them ("Mixer · 2023 · Romantic"). On phones the always-visible search box goes; a
Search tab sits between Mixer and Albums (Home, Mixer, Search, Albums, More) and opens with the field focused and a round ‹ back to the page it was opened from. The web
keeps its search box in the top bar. Every "‹ Home" / "‹ Artists" row goes: a round ‹ with the same target leads the
first box's title (or its first chip row), and on phones a copy floats top-left once it scrolls away (the slim bar
carries its own). Box headers say a fact once: no year range beside Play on Home's New hits, Moods and All-time hits or
on Artist, and no "N albums · N songs" line on Albums.
**Why:** Years and Mixer were two ways to pick the same songs; the search row and the back row cost phone height on
every page. Canvas: https://claude.ai/artifact/2jvMaBD3JRSgr5pnFe3DHi.
**Consequences:** old Years links (`#/<lang>/years/<year>/<mood>`), Recent queues and ⋯ → Year open the Mixer on that
year; the Mixer's years and mood are now in the URL (`#/hindi/mixer/2023/romantic`, ADR-028 amended). A page with no
box (Health) keeps its link. Details: `11-music/dashboard-list-box.md` §5.6.

## ADR-031 — Music dashboard: web page content 10% smaller, set by one knob
**Decision (user, 2026-12-08; built 2026-12-08):** on laptops and desktops with a mouse, the page content (search bar,
language switch, tiles, boxes, lists, chips) draws at 90% of its designed size. The rail, mini bar, side player, full
player, ⋯ menu and toasts keep their sizes. The content's widest extent stays 1240 px on screen, so the freed space fits
more tiles and rows rather than wider margins. One knob, `--web-k` in the `WEB SIZES: edit here` CSS block (0.9 now, 1
is the original), scales the content container with CSS `zoom`.
**Why:** the owner finds the laptop pages oversized but likes the players as they are; a uniform scale keeps every
approved proportion, where the phone needed per-element sizes and tap floors (ADR-029).
**Consequences:** phones (`body.phone`) and the TV are unaffected. (Since P4b, 2026-12-12: the block keys on
`body.web`, which tablets and touch laptops get too; the TV is `body.tv`, from `KappsTV/1` in the WebView's user agent
or `?screen=tv`, with its own `--tv-k` zoom.) Code that turns a screen
measurement inside the content into a scroll offset divides by the content's zoom (`wrapZoom()`): Home row arrows and
Recent's paging do. New code of that kind must too.

## ADR-032 — Music dashboard: shared over Tailscale Funnel, one profile per person, owner-only admin
**Decision (user, 2026-12-09; Phases 0–1 built 2026-12-09: always-on task, daily backup, smaller polls, headers; Phase 2, people and invite-link login, built and switched on for the owner 2026-12-09, `11-music/sharing-phase-2-login.md`):** Muzic is shared with family and close friends through a Tailscale Funnel
link (public HTTPS; only the owner's laptop runs Tailscale), served from the owner's always-on laptop as a start-up
service; no cloud hosting or domain. People sign in with one-time invite links the owner creates (no passwords); each
device keeps a year-long, renewed session. Favorites, Recent, plays and the Daily Mix become per person; mood
corrections stay one owner-written set. TVs pair with a 6-digit code and have no profile picker. Health, mood
corrections, people and invites are owner-only, enforced on the server. An owner admin view of each person's usage,
History and favorites follows later; its data is collected from the day profiles go live. Plays stay 90 days; `user.db` is
exported daily as text (no session or invite secrets) to a private git repo; invites last 7 days; the laptop is
renamed in Tailscale before Funnel goes on. Phase 3, per-person data, built 2026-12-09 (`11-music/sharing-phase-3-per-person.md`):
`user.db` v5 gives favorites, Recent, plays and the Daily Mix a `person_id` (plays also a `device_id`), today's rows
became the owner's, and listener data is reachable only through a per-person store view; every listener write names the
page's person (`as`) and a mismatch is refused with 409; on the device, plays and the saved queue are kept under the
person's name so a shared browser never mixes people. No sign-out: a device leaves when the owner removes it or after a year
unused, enforced by the server. Health and People are the owner's pages: in the web rail (below History, after a divider) and in More on phones, shown
to the owner only and hidden for everyone else; Charts no longer links them (owner, 2026-12-09, replacing the earlier
plan that both leave the menus for URL-only access).
**Why:** requiring everyone to join the owner's tailnet made sharing hard; a public link makes a login mandatory,
because the private network was the only lock.
**Consequences:** login ships before Funnel is turned on. The server keeps its 127.0.0.1 bind and never treats a
loopback address as the owner (Funnel traffic arrives from loopback). The page must not assume a secure context. The
catalog poll is compressed and cached (`ETag`/`304`) before going public. Plan: `11-music/sharing-and-profiles.md`.

## ADR-033 — No YouTube publishing; sports becomes a section of Muzic
**Decision (user, 2026-12-11):** Nothing is published to YouTube any more. Music is already played in its own app
(Muzic); sports will get one built the same way. YouTube stays a *source* (official channels, video IDs, the Data API
for discovery and metadata checks) but is no longer where playlists are delivered. Partly supersedes ADR-018's delivery
("private YouTube playlists played in SmartTube") and retires ADR-014's LAN library snapshot.
**Done the same day:** the hourly job no longer runs `snapshot` or `sync-playlists --apply`; `data/library.json`
(written for a native TV app that never shipped, read by nothing) and its code are removed; the music catalog is built
in memory for the weekly report and `data/music-catalog.json` is no longer written (the weekly roll-over report now
counts from the previous weekly run). The sports catalog moves to `data/prod/sports-catalog.json` and stays as the
sports app's input until that app decides how it reads its data.
**Still in place, to remove later:** the `sync-playlists`, `retire-playlist` and `youtube-login` commands, the OAuth token
in `data/secrets/`, and the existing playlists on the account (now frozen). The ownership-marker rule only matters
while that code remains.
**Consequences:** the YouTube write quota is no longer spent; sports on the TV via SmartTube stops updating until the
sports app exists (owner accepted).
**Amended (user, 2026-12-11, the same day):** no separate sports app. Sports becomes a **section of Muzic** that shows
the recent highlight videos (the last 7) of the owner's favorite teams. Its design is open (see Open decisions).

## ADR-034 — Moviez: full-length Indian films join Muzic's server as a second app
**Decision (user, 2026-12-11):** Full-length Indian films on YouTube (Telugu and Hindi first) come into scope as
**Moviez**, a second app built on Muzic's server. Partly supersedes ADR-009 and ADR-018: movies are in, shows and live
TV stay out. Design: `kapps-platform.md`.

- **One app, two paths.** One server process serves `/muzic/` and `/moviez/`; `/` opens the app used last (Muzic on a
  first visit). Muzic moves from `/` to `/muzic/`. One home-screen install with a Muzic / Moviez switch, one sign-in,
  one TV app. The API stays at `/api/` (movie endpoints under `/api/moviez/`). Existing installs are re-added (two
  people use it today, both fine with it).
- **Data.** Moviez has its own catalog database, `data/prod/moviez.db`, with its own migrations, weekly job, config
  and lock, so it never blocks music's writer. People, devices and invites stay in `user.db`, and Moviez's listener
  data (favorites, watch progress, plays) goes there too, per person. Films are keyed `(language, tmdb_id)`, the same
  key music uses, so a song can link to its film and a film to its songs.
- **Sources: any channel, checked automatically.** Unlike music (ADR-019, ADR-024), Moviez accepts any channel,
  aggregators included, and there is no channel review. Discovery may use YouTube search. A video is shown only after
  `videos.list` confirms it is: full length against the film's TMDB runtime, embeddable, available in the US, in the
  film's original language (ADR-025's rule), and not a trailer, scene, jukebox or part. A search snippet is never shown
  unchecked.
- **Bad videos leave by themselves.** A signed-in person can remove a film's video from the player (corrupted, cut,
  wrong film, wrong language, poor quality). A player error that means the video can't play (removed, private, embedding
  off) removes it automatically. A removed video is hidden at once, never chosen again, and its film moves to the next
  alternate that still passes the checks; with none left, the film is hidden and joins a **retry list**. The weekly run
  re-reads the retry list and looks for a new upload within its budget; a film comes back when one passes.
- **Seed.** The media-library project's `movies.json` (1,945 films, 1,617 people, TMDB-anchored, all found by search)
  is imported once; every primary and alternate video is re-read with `videos.list` on import. Its research file is
  archived, not imported. Its UI and code are not reused.
- **TV.** The TV runs the same pages in an Android TV WebView shell (starting from media-library's shell), with a TV
  layout mode per page where needed. A native app only if the WebView fails the go/no-go in
  `12-tv-app/tv-version-updates.md` §7.3. Partly supersedes ADR-001.
- **Order (user).** (1) Muzic performance (`11-music/performance-optimizations.md`); (2) move Muzic to `/muzic/` and
  try it on the TV in the WebView shell; (3) Moviez for web and phone, a working product first; (4) a TV layout for
  Moviez, and for Muzic if step 2 shows it needs one.
  **2026-12-12 (owner):** step 2 starts with the paths, and `/moviez/` arrives as an empty frame (sign-in, the
  shared rail or tabs, a Muzic / Moviez switch) before any film exists; `/` forwards to the last app used on the
  device, Muzic when there is none. The TV check follows, at the final address (`kapps-paths.md`).
  **Built 2026-12-12:** the paths, the forward page, the Moviez frame and the switch (`kapps-paths.md` §8); released
  with the next `pnpm music prod`.

**Why:** both apps want the same sign-in, look, player and TV shell, and two people use them; one server avoids moving
accounts into a shared database and extracting packages (`kapps-platform.md` §5's old questions). Rights holders' own
channels alone would leave too few films, so automatic checks plus easy removal take the place of channel review.
**Consequences:** aggregator uploads disappear more often than official ones, so availability is re-checked weekly and
alternates matter. Search costs 100 units a call; Moviez's weekly budget comes out of the one Google Cloud project's
quota, after sports and music. Music's sourcing rules are unchanged. `pnpm music prod` restarts both apps. A bug in
either can stop the shared server.

## ADR-035 — The web app stays framework-free, structured into modules, tokens, size blocks and components
**Decision (owner, 2026-12-11):** Muzic and Moviez keep plain HTML, CSS and JavaScript with no framework and no
required build step: no React, shadcn or Tailwind. Instead the page is structured so it scales to every screen and both
apps share it: native ES modules; one `tokens.css` for colours, type, spacing and motion; one size block per screen
(`WEB SIZES`, `PHONE SIZES`, a new `TV SIZES`), each with one knob, selected by exactly one screen class
(`body.web`/`body.phone`/`body.tv`) set in one place, the TV identified explicitly by the WebView shell; shared
components (box, list row, tile, chip, player, rail/tabs) that read tokens only. Plan: phases P4a–P4c of
`11-music/performance-optimizations.md`.
**Why:** a framework would mean rewriting ~5,000 lines of tuned behaviour (D-pad focus, scroll return, the phone
player, background play) and adds a build and a download, while the screen-size problem is a CSS problem a framework
doesn't solve. shadcn targets mouse-and-keyboard websites and would replace Muzic's look. The existing size blocks
(ADR-029, ADR-031) already prove the pattern.
**Consequences:** new styles use tokens, never fixed pixels; new UI is built from the shared components; the TV is
mostly a size block plus a few arrangements, not a second interface. If Moviez ever needs much more interactivity, a
small no-build library (Preact with `htm`, or Lit) is weighed first, by a new ADR.
**Built so far (2026-12-12):** P4a (modules) and P4b (tokens and size blocks). The TV marker is decided: the WebView
shell appends `KappsTV/1` to its user agent and `layout.js` then sets `body.tv` for the page's life (`?screen=tv` does
the same in a desktop browser, `?screen=auto` clears it). P4c (shared components, 2026-12-12): `engine/src/web/ui/`
draws every box, chip, list row, tile and menu; the player and rail share their look only. Their inputs, focus
markup and tokens: `11-music/p4c-shared-components.md` §14.

## ADR-036 — Muzic's data: the catalog built in a worker, served apart from the person (`/api/state` + `/api/catalog`)
**Decision (2026-12-11, P1 of `11-music/performance-optimizations.md`):** the server builds the catalog in a
`worker_threads` worker, never in a request, and keeps one generation at a time: per role (owner, listener) its version
(`etag`) and its bytes as JSON, Brotli and gzip, plus a small person kit (the Daily Mix pools, songs by key, Claude's mood
per song). A generation is swapped in in one step; requests see the old one or the new one, never a mix. The page asks
for two things:

| Request | Holds | Cache |
|---|---|---|
| `GET /api/state` | `etag` (the catalog this answer belongs to), `page` (the page version served), `generatedAt` (the real clock), `person`, `user` (per language: favorites, Daily Mix, Recent, plays), and for the owner `server` (Health's line) | `no-store`, built per request |
| `GET /api/catalog?v=<etag>` | the catalog of the session's role plus its `etag`; nothing personal | `no-store`, stored bytes by `Accept-Encoding` |

- The page calls `/api/state`; if `etag` is the catalog it holds, it applies the personal data and is done. Otherwise
  it fetches `/api/catalog?v=<etag>` and applies the catalog and the personal data together, never one without the
  other.
- The role comes from the session, never the URL. A `v` that is not the current version for that role (a swap since
  `/api/state`, or the other role's version) is **409**; the page starts over from `/api/state`, at most three tries,
  keeping what it shows meanwhile.
- **Rebuilds:** the hour turns (the catalog is built against the start of the hour); the engine database changed
  (`PRAGMA data_version` on a reader that stays open, checked on every `/api/state` and once a minute); a config file
  changed (modification time); a mood correction. A trigger during a build gives exactly one more build. A failed build
  keeps the last good generation; with none yet after a start, `/api/state` answers 503 and the page retries.
- **Waits:** only the first `/api/state` after a start (no generation yet) and a person's reload right after their own
  mood correction (it waits for the rebuild that correction started, at most 30 s).
- **One writer:** the worker opens both databases read-only. It reconciles mood corrections in memory to build; the main
  thread writes the same moves, and everyone's favorites reconcile, to `user.db` before the swap, so no one's favorites
  are read against a catalog they weren't reconciled with.
- **Page version:** the server writes a hash of the page file into the page it serves and names the version it serves
  in every `/api/state`. A page that sees another version reloads itself at a quiet moment (hidden, or not playing; at
  most once a minute), so later protocol changes need no transition of their own.
- **Pages from before this change:** `/api/data` keeps its contract (full, or `same` against `?have=`) from the current
  generation: the same `etag`, no build; a full answer splices the person's fields into the stored JSON and compresses
  off the main thread. Removed one release after the server log shows no `/api/data` calls for a week.
- **Redraw on a poll (2026-12-12, P5 slice 3, `11-music/p5-lighter-drawing.md`):** a successful poll always applies
  the personal data, but redraws the page only when the catalog `etag`, the personal data (`person` + `user`) or the
  day (the server's UTC day of `generatedAt`, and the device's local day) changed. Health and People, which show live
  per-minute data, redraw on every poll. **Consequence for new pages:** anything on screen that changes with the clock
  alone must be covered by the day compare or join that exception; it no longer refreshes once a minute by itself.
**Why:** the build (0.5–0.9 s warm, several seconds with cold caches or throttling) ran synchronously in every
`/api/data`, polls included, and blocked every other request meanwhile. It was 70–95% of a phone open (§3 of the plan).
The catalog can't be cached as one answer because it was mixed with per-person fields.
**Consequences:** `/api/state` answers in ~6 ms and `/api/catalog` in ~5 ms on production's catalog (from 1.2–2 s);
taking in a generation blocks the main thread 20–30 ms. The catalog stays out of the browser's HTTP cache (`no-store`):
a URL-keyed cache could hand the owner's catalog to a listener on a shared browser; P2's device copy is IndexedDB keyed
by person. Supersedes the one-endpoint design of `11-music/sharing-and-profiles.md` §5.1.

## Open decisions
These are unresolved questions, not replacements for accepted ADRs or the current architecture. In particular, ADR-007 and `05-architecture.md` currently assign queue generation and persistent watch state to the engine; a client-owned alternative would require an explicit decision.

- **Music dashboard: browse by mood × years × artist — resolved 2026-12-05 (user):** one narrowing bar (mood, years; no order switch, user) on every song list, Years as a mood × year map, and a "Recent" row of your own started queues; replaces the redesign's "moods only as Listen tiles and Search chips" rule. Built; `11-music/dashboard-redesign.md` §9.
- **Music dashboard: remote (D-pad) flow — built 2026-12-05 (user approved the design the same day):** every song page reads choose → narrow → action row (title, Play N, Shuffle) → list; collapsible 72/280 px menu with Now playing (the pin was retired 2026-12-07: a click on the strip opens the menu, a click outside closes it; places in one order on web and phone: Home, Mixer, Albums, Years, Artists, Charts, History, phones showing the first four plus More); हि / తె language glyphs; year steppers instead of dropdowns; arrow-key spatial navigation, focus memory and Back in the web dashboard; search stays at the top. Scope check: the user considered dropping the keyboard-only parts (the TV app is a separate React Native TV app with native focus) but kept them because they were already built and tested. The TV app starts from the same focus rules (§3) using native focus, not this code. Plan and build notes: `11-music/dashboard-remote.md`.
- **Music dashboard: Charts and internal Health — resolved and built 2026-12-05 (user approved the canvas boards the same day):** split Health into a listener-facing **Charts** page (Rising now, Biggest of all time, Year in songs, Artists on top, Mood through the years; Gaining this week appears once ranking history exists; no label share) and an internal **Health** page at the bottom of the menu (status strip, problems, how the catalog is built). The playlist-size preview and the runs/cost table are removed. Follow-ups chosen (user): chart sections show their full lists (25 / 50 / 10 / 10), and the Health verdict counts amber cards only (Problems carries its own count). Plan and build notes: `11-music/charts-health.md`.
- **Music: chart playlists — resolved and built 2026-12-05 (user approved the canvas boards the same day):** rename Rising now to **New hits**; replace Gaining this week with **Trending this week** (any film year, ranked by momentum: this week's view gain against the song's own usual weekly gain, with a 100k floor; not raw gain), backed by a new weekly view check of catalog songs (about 70 YouTube units a week, in music's budget); show the chart lists as a second row of tiles on Listen as well as on Charts. Dashboard only, not published to YouTube. Supersedes the `charts-health.md` rule that nothing from Charts appears on Listen. Definitions as built: Trending needs a fresh gain of at least 100k and at least 2× the median of up to 4 earlier weekly gains (up to 25 songs); New hits ranks This Year songs by last week's gain, falling back to views per day until gains exist; a song counts only if read in the latest collection cycle, and that cycle only within 9 days. **Numbers are current:** every page shows the newest view count, while rank, membership and order stay snapshot decisions. Schema v6 (`music_view_history`); the `views` step runs first in the weekly run. Thresholds are hypotheses to tune after a few weeks. **2026-12-07 (user):** Biggest of all time is renamed **All time hits**, and on Charts both New hits and All time hits get their own Mood chips (All time hits: top 50 within the chosen mood and years). Plan: `11-music/chart-playlists.md`.
- **Music dashboard: phone layout — resolved and built 2026-12-05 (user approved the design the same day):** below 600 px the rail becomes bottom tabs (Listen, Years, Artists, More; More opens Charts and Health); song rows drop the number and views for a 96 × 54 thumbnail with three text lines; the mini bar becomes a floating card (Pause, Next); the player puts the video edge to edge with controls over it and the queue as a vertical list, and landscape fills the screen with a slide-in vertical queue strip. A phone turned sideways keeps the phone layout (tabs, not the rail). On phones Health is reached through More (supersedes "Health is desktop only" for phones). Serving (user, same day): over Tailscale (`tailscale serve`); the server keeps its 127.0.0.1 bind. Playback is foreground only (iPhone Safari pauses embeds when the screen locks). Built in emulation; the real-device pass over Tailscale is still to run. Plan and build notes: `11-music/dashboard-mobile.md`.
- **Music dashboard: look (brand, type, grouping) — resolved and built 2026-12-05 (user approved the canvas the same day):** keep the icon and "Media Center" wordmark, sized up (web 28 px / 700 22 px, phone 26 px / 700 21 px, phone top bar 60 px); Figtree body and Space Grotesk headings one step larger, with one scale shared with the future TV app; one search hint, "Songs, films, artists"; every song page is a **choose panel** (moods and charts, a year, an artist) followed by a **selection card** whose header takes the colour of what it holds (mood, chart, Health status; neutral otherwise); no group labels on web or phone; Recent stays unboxed. Focus order and behaviour unchanged. Deviation: moods and charts share one row only from about 1080 px of panel, so mood names never truncate. Plan and build notes: `11-music/dashboard-look.md`.
- **Music dashboard: no pipeline terms on listener pages — resolved and built 2026-12-05 (user):** "ranked", "in the catalog", "below the cut", snapshot versions and "curated" are internal and appear only on Health. Listener pages count songs (catalog songs) and show film years: Artists has Songs ("163 songs") and Years columns only (artists with no songs drop out; years per role), the Artist page and the Search artist card read "N songs · years", Search has no below-the-cut option (old Recent searches replay catalog-only), a Year page lists its songs most viewed first with no rank, cut line or faded rows, the Years map drops Ranked, Catalog and This Year, Charts says "N songs", and the menu's curated/quota box is removed (Health keeps it). Notes: `11-music/dashboard-redesign.md` (top of §4).
- **Music dashboard: background playback on phones — decided and built 2026-12-06 (user), device check pending:** music keeps playing with the screen locked or another app in front, on Android and iPhone, without YouTube Premium (supersedes "Playback is foreground only" above). It relies on a browser that lets embedded YouTube play in the background: Firefox with the "Video Background Play Fix" add-on on Android, Brave (Enable Background Audio) on iPhone; Brave on Android does not work (its fix applies only on youtube.com itself; user-confirmed), Safari and Chrome stay foreground only. On phones the page loads the queue into YouTube's player as its own playlist (200 songs at a time; laptops keep one song at a time, since playlist mode makes YouTube draw its own buttons over the video) so it moves to the next song without the page, and sets lock-screen controls (Media Session). Extracting audio streams is ruled out (YouTube terms, official-sources rule). A workaround YouTube may break again. Notes: `11-music/dashboard-mobile.md` §3.8.
- **Music dashboard: mini bar and video preview — resolved and built 2026-12-05 (user approved option A on the canvas the same day):** the laptop mini bar is three zones (song left, transport centred over progress, queue label and buttons right); clicking anywhere but its buttons or progress line opens the player; a floating video preview (the same player box, shrunk in place) shows while the player is closed, can be hidden and is remembered, and the bar keeps its thumbnail. Phones unchanged. Spec: `dashboard-redesign.md`.
- **Music dashboard: Now playing column on wide windows — built 2026-12-05 (user chose "Monitor A" on the canvas the same day):** ≥1600 px while playing: the video docks in a right-hand column with a blurred thumbnail glow; the column shows Up next on other pages and the song's details on the queue's own page (no second song list there: an album list was rejected as confusing). Laptops and phones unchanged. Starting a song (a row, Play, Shuffle, Recent, a mood tile) plays it in place on laptops and monitors, leaving the page; the full player opens only from the bar, the preview or expand (user, 2026-12-05). Phones still open the player, as they have no preview. The details view also shows the film's synopsis (user chose board 4 of 5; mood visual and lyrics not taken): TMDB, not Wikipedia (keyed by the film's TMDB ID the catalog already holds, no title matching; 40/40 sampled films per language had one), read on demand through the local dashboard server and never stored (user); no source label and no Read more link (user).
- **Music dashboard: Years as one page — resolved and built 2026-12-05 (user chose board B the same day):** the Years map and the Year page become one page: a choose panel with one row per era (the era, then its years with a mood-mix bar) and a selection card (mood chips, title, Play N, Shuffle, songs). A year plays all its songs, most viewed first; an era plays newest year first, most viewed within a year. The This Year, Ranked and Catalog columns and the ◀ year ▶ stepper are gone. Plan and build notes: `11-music/dashboard-years.md`.
- **Music dashboard: Albums — resolved and built 2026-12-05 (user approved the board the same day):** an Albums place (main menu, fifth phone tab) lists a film year's albums, most viewed first; an album page plays the film's whole soundtrack: every song of the film found on the official label channels, playlist or not, one video each as the ranking picks it (video, else lyrical, else audio). It is the one listener page that shows more than the playlists; mood playlists, Years, artists, Charts and Search song results stay playlist-only. No extra title filter: jukeboxes, mashups and remixes are excluded at labelling, alternate versions are songs. The word is "Album" everywhere; a song's ⋯ menu lists Album first, then singers, music director, year. Grouping songs by film stays within ADR-018's music scope. Plan and build notes: `11-music/dashboard-albums.md`.
- **Music dashboard: player controls as one deck — resolved 2026-12-06 (user approved the canvas boards the same day), built 2026-12-06:** on laptops and monitors the video fills the window (only ⌄ Back on top) and one control deck at the bottom reads top to bottom: title and credits with the queue chip opposite (the chip replaces **List ↑** and opens the list), a full-width 6 px scrubber with knob, buffered part and hover time, then three zones (time, centred Previous / Play / Next, Mute + volume + Full screen), then an Up next strip of six equal tiles starting one song back (Playing badge, not a larger tile). Volume is new, laptops and monitors only. Idle leaves a 3 px progress line on every size. **Phones differ on purpose:** controls appear on the video only when it is tapped, with the transport in the middle of the video in portrait and landscape (touch reaches the middle; a mouse is better served by a deck at the bottom that keeps the picture clear). Supersedes the layout parts of `dashboard-redesign.md` §4 Player and `dashboard-mobile.md` §3.6; their behaviour rules stay. Plan: `11-music/dashboard-player.md`.
- **Music dashboard: Home page — resolved 2026-12-06 (approved for build by the user after reviews by Claude and Codex):** a Home page of tile rows in the user's order: New hits (last 12 months, one tile per mood, in New hits order), Made for you (one Daily Mix of new hits + favorites + all-time hits, not personalized; Favorites on All always shown; a Favorites tile per mood that has favorites), Moods (last 5 years), Eras (all 9 tiles: 2020s, 2010s, 2000s × Party, Romantic, Soulful, fixed, one row that scrolls sideways), Artists (initials monograms), All-time hits (top 50 within each mood). The rule "never a grid of large tiles" changes **for Home only**; every song list keeps small-thumbnail rows. Listen is renamed the **Mixer** and stays off Home; the language switch moves to the top-right corner; the menu is Home, Mixer, Albums, Years, Artists, Charts, Health; phone tabs are Home, Mixer, Albums, Years, More (Artists joins Charts and Health in More). Opening the app keeps returning to the last place while a queue is playing, otherwise it opens on Home. **Favorites** is app-wide: a heart on every song row and player surface, stored by the dashboard server in its own `data/user.db` (option B; the engine database stays read-only to the dashboard), keyed by the catalog's song key with the video as a fallback, writes checked by JSON content type and an Origin allowlist (localhost, 127.0.0.1, a configured Tailscale origin), backed up at start and on the first write of each day (14 kept). Hearted album-only songs count as favorites, the Daily Mix included; they list under All only, because a favorite's mood is its playlist mood. **Daily Mix:** 50 songs, target shares 40% new hits (the whole This Year list) / 30% favorites (at most a third of them) / 30% all-time hits (the per-mood top 50s), weighted by views, no new or all-time hit from yesterday's mix, no film twice in a row, generated once per language per server day in one transaction and stored (`daily_mixes`, 7 days); the page shows the actual split. No YouTube quota, no playlists published. Moods stay the three published ones; `[MOOD]` slots are board notes only. Artist photos (TMDB) wait for the user after the coverage check. Still open: the mood set and how JioSaavn's curated lists combine with Claude (would change ADR-019). Plan and build notes: `11-music/dashboard-home.md`.
- **Music dashboard: Home's Moods and Eras rows — resolved 2026-12-06 (approved by the user; floor 3 calendar years; built 2026-12-06):** Moods becomes the current decade's songs up to last year, with a floor of 3 calendar years (borrowed from the previous decade in a decade's first three years; boundaries from the calendar, not catalog contents); Eras become the earlier decades, trimmed by what Moods holds; the newest past decade splits into halves ("2015–19", "2010–14") and older decades stay whole, labelled by decade only ("2000s"; user, at build), so every mood-playlist song is on exactly one tile. Reviewed by Codex 2026-12-06. An Eras tile opens its own Home page (that mood, those years), not the Mixer and its filters (user, 2026-12-07). Removes the Moods / 2020s duplication. Current-year New hits, which also sit in their mood playlist, stay on the New hits tiles only (user, at build). Plan: `11-music/home-moods-eras.md`.
- **Music dashboard: Home's New albums row — resolved 2026-12-06 (approved by the user after reviews by Claude and Codex; built 2026-12-06):** a New albums row after Made for you (Home read New hits, Made for you, New albums, Moods, Eras, Artists, All-time hits; then Made for you moved to the top, user 2026-12-06: Home reads Made for you, New hits, New albums, Moods, Eras, Artists, All-time hits): films released in the last 6 months with at least 2 songs in their album (user; a one-song film is a single New hits already shows), top 12 per language (user). Score on one scale, views a week, summed per song: a song's valid fresh weekly gain, else an estimate of 7 × views ÷ max(7, days since its video was uploaded), so a film released this week is not held below older films (revised after Codex's second review: per song, so scores do not jump as gains arrive; upload age, not film release, so pre-release views do not inflate a new film). The estimate is a discovery boost, not a measurement. Ties by newer release, then album key. The score picks the 12; after the build the user chose to show them newest release first (ties: higher score, then key; 2026-12-06), so a quiet new film still cannot displace a hit. Ranked from the latest available readings, so the row mostly moves weekly but also when films age out, join, the cycle goes stale or a run is interrupted (accepted; no stored snapshot). A one-time scratch check of each language's top 12 (score, measured vs estimated songs) ran before the UI was built: with one reading date so far, every song was estimated; the user chose to build and rerun the check after the next weekly run (`11-music/dashboard-home.md` §13). No diagnostics in the UI. Computed on the server from the same songs the album page uses; tiles open the album page. Dashboard only. Plan: `11-music/home-new-albums.md`.
- **Music: Dance, Workout and Road trip from JioSaavn's editorial lists — resolved 2026-12-06 (user: "build this out fully"), built 2026-12-06:** ADR-019 amended. Lists picked by Claude at the user's request from the candidate table (`11-music/jiosaavn-tags-lists.md`): 2–3 evergreen editorial lists per tag and language. First refresh: Hindi Dance 72, Workout 72, Road trip 53; Telugu Dance 71, Workout 50, Road trip 50 (every tile 50). Still open: whether a tile with very few songs (under 10) should hide (proposed: show it). Original entry follows.
  **Proposal (2026-12-06, revised after three rounds of review by Claude and Codex):** three tags taken from JioSaavn editorial playlists the user approves by list ID (Happy and Chill dropped after the coverage check: Hindi happy lists are mostly festival greetings, Telugu has none; Throwback dropped earlier). Tags are a separate, overlapping layer: Claude's one mood per song stays and keeps driving playlists, Moods, Eras and the Daily Mix. Decided (user, 2026-12-06): match only against the ranked songs we hold (no YouTube search or backfill for now); refresh in the weekly run, never daily; shown only as three tiles in Home's All-time hits row (top 50 by views, all years), never as labels on song lists; Daily Mix unchanged; dashboard only. Every tile reaches 50 songs in both languages (coverage check, 2026-12-06). The revisions tighten the contracts: the dashboard's shown rankings as the matching pool; unambiguous matches only (±1 year, version qualifiers kept, the JioSaavn song's own language required for name matches); all-or-nothing refresh per tag with a per-tag refresh record; the step runs after a halted weekly run, as the catalog does; failing and stale (15 days without success) as separate warnings; a video ID fallback for each tagged song; yearly rotation of list IDs; list approval from a candidate table; `pnpm migrate` before the dashboard restarts. Before build: amend ADR-019 (JioSaavn becomes a tag source; views still decide order). Plan: `11-music/jiosaavn-tags.md`.
- **Music: owner mood corrections, and Dance/Workout/Road trip in the Moods row — approved 2026-12-06 (user, after reviews by Claude and Codex), built 2026-12-06:** ADR-019 amended. First correction: Ganga Theme (Bhogi, Telugu) → Soulful. Year lists added for the Moods range (Hindi Dance 2020–2025, Telugu Dance 2021–2025; no Workout or Road trip year lists exist) and six travel lists for Road trip ("Haaye Honeymoon" could not be found). Moods-range tag songs after the refresh: Hindi Dance 71, Workout 34, Road trip 18; Telugu Dance 75, Workout 16, Road trip 38. Build notes in the plan.
- **Music dashboard: the Mixer as mood × years, Recent on Home — resolved and built 2026-12-06 (user approved the canvas boards the same day):** the Mixer gets a page title and two parts: a mix panel (mood tiles: All moods and the published moods; then years chips: Last 12 months, All years, the eras, From – to) and the songs card. All moods × All years is offered (user). The chart tiles leave the Mixer (charts stay on Home and the Charts page; supersedes the chart tiles on Listen in `11-music/chart-playlists.md` §3), and This Year becomes All moods × Last 12 months. Home's Eras tiles still open the Mixer on their mood and years. Recent leaves the Mixer for Home: beside Made for you on the web (a 2 × 2 grid), under it on phones; the Daily Mix is never kept in Recent (user). Plan and build notes: `11-music/dashboard-mixer.md`.
  **Approved plan:** `docs/11-music/mood-corrections-and-tag-moods.md`. (A) The listener can change a song's published mood (Party, Romantic, Soulful) in the dashboard. The correction is stored per song in the dashboard's `data/user.db` beside favorites (the engine database stays read-only to the dashboard), kept matched across renames and merges like favorites (latest correction wins on a merge), wins over Claude's tag and survives re-tagging. It applies in the dashboard only: the weekly run doesn't read `user.db`, and YouTube publishing is deferred; if publishing resumes, the weekly run would read `user.db` read-only. It can't add, remove or reorder songs, so ADR-019's "no hand curation" becomes "no hand curation beyond owner mood corrections" (amended at build). (B) The three JioSaavn tags also get tiles in Home's Moods row (2020 to last year, own list key, year filter before the top 50), with JioSaavn's year lists allowed for years in that range and looked for each January. No minimum tile size; Road trip may stay small; Claude picks the new list IDs, the user can swap any.
- **Music dashboard: one large picture per Home list tile — decided and built 2026-12-06 (user chose option B2 on the canvas boards the same day):** Made for you, New hits, Moods and All-time hits tiles show their top song's thumbnail across the whole tile, with the tile's colour rising from the bottom behind the title. This replaces the strip of 4 (or 2) small stills. Each tile picks a film no earlier Home tile shows. Eras, New albums, Recent and Artists are unchanged. `11-music/dashboard-home.md` §7.1–7.2.
- **Music dashboard: player polish and light theme — proposed 2026-12-06 (user accepted the recommendations); chunks 1 (cursor, volume with bar option A) and 2 (open/minimise motion) built 2026-12-07; chunk 3 (list follows) dropped for Go to list (a button on the column's Up next line and the bar's list name open the queue's page at the playing song), built 2026-12-07:** hand cursor over the whole docked video; volume (speaker and slider) on the laptop bottom bar and the docked/floating video, one shared level; open/minimise animation on web and phone (reduced motion: none); on the queue's own page the list follows the playing song at row 5 on each song change, stops when the user scrolls away, resumes on playing from the list; a light theme, dark by default, toggle at the bottom of the left menu. Built in four chunks (cursor + volume, animation, follow, light theme). Plan: `docs/11-music/dashboard-player-polish.md`.
- **Music dashboard: install on the phones' home screens — built 2026-12-07 (user asked for the plan, revised after Codex's review, and said to build it the same day); device pass pending:** add a web app manifest (standalone, dark theme colour), icons drawn from the brand mark, iOS web-app tags and two static server routes, with no service worker, so the dashboard can open full screen from the home screen. Background play outranks the missing browser chrome: a full-screen app on iPhone likely runs outside Brave and loses background audio, and on Android it is unknown whether Firefox's add-on reaches app windows. The home-screen shortcut that opens a normal browser tab is proven on each phone before the build. After the build, a device pass picks the full-screen app or that shortcut for each phone. The app keeps the decided opening behaviour (since 2026-12-08: Home, or the page a link names, ADR-028) and the existing device-Back contract. Plan: `11-music/dashboard-install.md`.
- **Stop publishing music to YouTube (raised by the user, 2026-12-06):** "my app replaces youtube for me": the dashboard becomes the only way music is played, and nothing more is published from it. Would change ADR-018 and the weekly run's publish step, free the quota playlist edits use, and leave the existing private playlists to go stale or be removed; the TV path (dashboard on the TV vs the TV app, `12-tv-app/plan.md`) needs a look first. New lists (the JioSaavn tags) are dashboard-only either way.
- **Music playback in the TV app (future):** play music inside the TV client (YouTube embed) or keep handing it to SmartTube (ADR-018)? In-app playback cannot play videos whose label turned off embedding. Feature list and other open questions: `12-tv-app/plan.md`. **Direction (user, 2026-12-08):** WebView first: an Android TV app wrapping the web dashboard (in-app playback through the embed); a native React Native TV app only if the WebView fails the go/no-go in `12-tv-app/tv-version-updates.md` §7.3. **Settled by ADR-034 (2026-12-11):** one WebView shell for Muzic (sports
  section included) and Moviez, with a TV layout mode where needed.
- **Telugu songs per year (music) — resolved 2026-12-05:** at most 50 a year (user, after the three-year prototype; config `languages.telugu.songsPerYear`). Hindi stays at 100. No minimum view count: thin early years keep their top 50 even when the last songs have under 500k views (user 2026-12-05, after the full backfill; `11-music/plan.md` §5.12).
- **Sports section in Muzic (open, 2026-12-11):** **2026-12-12 (owner):** sports may become its own app at `/sportz/` in KAPZ later instead; not decided. The paths step keeps the app list open for it (`kapps-paths.md` §4). Earlier: the owner chose a sports section inside Muzic over a separate app (ADR-033, amended): the recent highlight videos (the last 7) of the favorite teams. To design: where it sits in Muzic, how it reads the sports state in `mediacenter.db`, and how the spoiler-free and 7-day guardrails apply. Backups need no change: `mediacenter.db` is already copied weekly (`docs/11-music/backups-plan.md` §1).
- **More personal apps on one host — resolved 2026-12-11 (user):** Moviez is built as a second app on Muzic's server
  (ADR-034); `kapps-platform.md` holds the design.
- Per-sport event provider validation beyond NFL (ADR-016), including tennis rankings and cricket series context.
- Exact YouTube playback integration in RN TV.
- Exact retry intervals and confidence thresholds.
- NFL preseason/postseason title formats (not yet observed; currently unmatched by design).
- Initial preferences beyond NFL (NFL: 49ers, Bills — see `10-sport-integrations/nfl.md`).
- Whether WWE belongs in V1.
- Where watch state and queue assembly live for a single-device setup (engine vs TV client).
- Spoiler policy for thumbnails, video duration, and YouTube player chrome (title overlay, end screens), not just titles.
- Source-tier precedence: `intro.md` lists four preferred categories, including a separate streaming/service tier; `04-source-registry.md` defines three tiers. Reconcile before encoding fallback precedence; publisher examples remain unverified.
- Seven-day window anchor: event completion, video publication, or discovery time, including treatment of late highlights.
- Watch-state identity and completion threshold: `06-data-model.md` keys progress by highlight; define whether watching one video also satisfies the event when an alternate source is selected.
- Ranking snapshot used for tennis eligibility (at event time vs latest available) and handling of stale or missing rankings.
- Queue behavior when a video fails: retry, alternate source, skip, or stop; define how the user is informed without silently marking it watched.
- **Tennis playlists and ATP title name order — resolved for the SmartTube experiment (2026-10-03).** ATP Tour titles name the match winner first in 39 of 64 checked titles (61%); SmartTube shows raw titles, so name order leaks a biased result hint no title screen can detect. The user accepted this hint: tennis is published (cap 10 in `this-week`). This applies to the playlist experiment only; it does not change the spoiler-free requirement for the TV client (ADR-006). See `10-sport-integrations/tennis.md`.
- **Best content over spoiler-free titles in the playlist experiment — resolved (2026-10-04).** The user prefers the longest, best highlight even when its title reveals what happened. The title-spoiler exclusion is off (`includeFlaggedTitles: true`), and primary selection prefers the configured source tier, then the longer cut: Tennis TV before ATP Tour, the home cricket board (ECB, Cricket Australia) before Willow, NBA "EXTENDED" cuts. Applies to the SmartTube experiment only; ADR-006 (spoiler-free TV client) is unchanged.
- **Champions League highlights in the US (2026-10-03).** No US-accessible match-highlight source was found (UEFA, CBS Sports Golazo, Paramount+, CBS Sports, TNT Sports US checked); Arsenal and Real Madrid Champions League matches show as unavailable until one is verified.
- **SmartTube/YouTube-playlist delivery experiment — under evaluation (2026-10-03).** The engine can publish catalog collections to the user's private YouTube playlists for viewing in SmartTube on the Onn, as an alternative to building the RN TV client. This does **not** accept the pivot or replace ADR-001, ADR-006, ADR-007 or ADR-010. Known gaps against accepted requirements: SmartTube shows raw publisher titles and thumbnails (the engine's title heuristic is not proof of spoiler safety); playlist membership provides no engine-owned watch state or Catch Me Up behavior. For this experiment, embedding-disabled videos are eligible because SmartTube plays them (user decision 2026-10-03); the v1 library export for the RN client still excludes them. Device observations go in `08-validation-plan.md`; a decision record is required if this becomes the chosen front end.
- **Music dashboard: listener data on the server (Favorites, Recent, History) — resolved and built 2026-12-07 (user approved the plan the same day; all five phases built: server foundation, listener layer and Recent, play counter and outbox, the History page, docs); a locked-phone spike on an iPhone and an Android phone showed no songs lost; the real-device acceptance checks in the plan's §13 remain for the owner:** one server-side home for listener data in the dashboard's own `data/user.db`, shared by every device: Favorites as built; Home's Recent moves from each browser's `localStorage` to a `recent_queues` table (12 per language, identity by recipe instead of label); a new History page below Years (phones: in More) reads a `plays` table. Both tables arrive in one migration (user schema v3), behind one shared write gate (the Favorites checks). The page holds all three in one in-memory layer; plays go through a `localStorage` outbox so locked phones and closed tabs don't lose them. Decided (user, 2026-12-07): Recent shared across devices, browsers' existing lists not imported; History option A (by day); plays kept 90 days, 7 shown; a play counts after 30 s heard (half of a song under a minute). Songs played in SmartTube on the TV are not recorded. Replaces the separate Recent-on-server and History plans; revised the same day after two review rounds (outbox versions and one outbox per tab, per-play acceptance, one calendar window, only provable listening credited, a phone spike before the play counter). Plan: `11-music/listener-data.md`.
- **Music dashboard: the pickers move into the list box — decided and built 2026-12-08 (user chose row C on the canvas "Muzic · First box headings", https://claude.ai/artifact/38YKRvbSHb7BYsiDgoLna3):** Mixer, Albums, Years and History lose the untitled picker panel above the list box. Mixer: one box titled "Mixer" (kept, not the mood's name) with ♥ + mood chips and the Years chips. Years and Albums: the year or era as the title, then era chips and the open era's year chips. History: the week strip under the box title; the language chips stay above. Amends the "two containers" rule of `docs/11-music/dashboard-list-box.md` §3.6; details in §5.4.
- **Music dashboard: peek stickers in box headers — decided and built 2026-12-08 (user chose B · Sticker on the canvas "Box header peek art", https://claude.ai/artifact/6FSKQd3cq55eaV1WJogjt9):** boxes get a picture rising from the header's bottom-right edge: Years and Era (year numbers), Albums (top-right on the list, bottom-right on an Album page), Favorites, Charts Trending, New hits and All time hits (and Home's New hits, All-time hits and Moods tile pages), the Artist page (microphone for a singer, keyboard for a music director), Mixer, History, Daily Mix. Artists (header too short; user, same day), Search, Health and the other Charts boxes have none. Stickers are drawn in the header's colour, so they follow page and mood colours when those change (the box colours are not final). Details: `docs/11-music/dashboard-peek-art.md`.
