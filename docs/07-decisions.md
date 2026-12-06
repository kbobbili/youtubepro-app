# Media Center — Decision Log (ADR-lite)

ADR-001 to ADR-017 were written for SportsCenter and still govern the sports half. ADR-018 onward cover the move to Media Center (sports + music).

## ADR-001 — Custom React Native TV client
**Decision:** Build a purpose-built React Native TV app.  
**Why:** The differentiated product is the lean-back discovery UX.  
**Alternatives considered:** TiviMate (IPTV/EPG abstraction), Jellyfin (owned-library abstraction), Kodi (flexible but media-center UX), WebView (viable prototype, native TV preferred).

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
**Decision:** The engine is a TypeScript CLI on Node 24 (`tsx`, no build step) in a pnpm workspace, persisting to Node's built-in `node:sqlite` at `data/sportscenter.db`. The TV ↔ engine contract lives in `packages/contracts` (zod schema).
**Why:** One language across engine and React Native client; no native database dependency; a single file is easy to inspect and back up on the laptop.
**Note:** One YouTube API key (one Google Cloud project) is used. Keys are not rotated to stretch quota; measured usage is ~11 units per run.
**Update (user, 2026-12-05):** The key was replaced by a newly approved one (a replacement, not rotation: one key at a time). The quota ledger is now project-aware: it stores a fingerprint of the key in use (never the key) and, when the key changes, counts only usage recorded from that moment and ignores an exhaustion mark set under the previous key. Publishing uses OAuth, whose quota belongs to the OAuth client's project; check that project before Slice 7. The user replaced the key once more the same day (another project, which the user reports Google provided). ⚠ YouTube's policies forbid spreading one app over several projects to multiply quota; one project per app, with a quota increase on it, is the intended path.

## ADR-018 — Media Center: sports and music
**Decision (2026-12-04):** The project is renamed **Media Center** (folder `media-center`; the GitHub repository stays `youtubepro-app`). It now covers sports highlights **and** curated Hindi and Telugu music videos. Both are delivered as private YouTube playlists played in SmartTube.
**Why:** Music needs the same machinery the sports engine already has: channel-uploads listing, the daily quota budget, playlist reconciliation, OAuth, and the scheduler on the laptop.
**Preserves:** ADR-001 to ADR-017 still govern sports. Internal identifiers are deliberately unchanged: the playlist ownership marker `[sportscenter install=… collection=…]` (**must never change**, because existing playlists are recognized by it and would be recreated, breaking SmartTube pins), `data/sportscenter.db`, the `@sportscenter/*` packages, the scheduled task name, and the "SportsCenter · …" playlist titles.
**Still out of scope:** shows, movies, live TV, and general YouTube browsing.

## ADR-019 — Music is catalog-first, not event-first
**Decision (updated 2026-12-04 after the prototype):** Songs have no event feed, so music does not use the sports adapters. **TMDB** lists each year's films (with composer credits); **YouTube views** of official label videos are the only ranking signal, compared within a release year (the rolling last 12 months use views per day); **Claude** matches video titles to film and song, merges duplicate names and assigns one mood. Song lists per film come from **JioSaavn** album track lists, accepted only when the album's composer matches TMDB, with **Wikipedia** track listings as the fallback.
**Why:** Upload dates are unreliable (labels re-upload old songs). In the Hindi 2012 prototype, YouTube views produced the better list; JioSaavn play counts agreed on 62 of the top 100 and added mostly unpublishable or wrong-film songs, so they are not used for ranking. Spotify closed its editorial, mood and popularity data to new apps; JioSaavn and Gaana have no official API.
**Consequences:** Official channels only, trusted by channel ID (same spirit as ADR-003/004). No hand curation. JioSaavn is optional: if it breaks, Wikipedia and then Claude's own names take over. Dependencies: `ANTHROPIC_API_KEY`, `TMDB_API_READ_TOKEN`. Details: `11-music/plan.md`.

## ADR-020 — Music runs weekly, not hourly
**Decision (user, 2026-12-04):** The hourly chain stays sports-only. Music runs on its own weekly schedule, and manually during the initial backfill.
**Why:** New songs don't need hourly freshness; a weekly run keeps cost and log noise low.
**Consequences:** Sports has priority on the shared daily YouTube quota: music only spends what is left after a fixed reserve for sports.

## ADR-021 — Music in the engine: own module, shared ledger and reconciler
**Decision (user, 2026-12-04):** Music is its own engine module with its own catalog file (`data/music-catalog.json`), config (`config/music.yaml`), commands (`pnpm music …`) and lock (`music.lock`). It shares three things with sports: `data/sportscenter.db` (schema v4 adds music tables only), a project-wide YouTube quota ledger, and the playlist reconciler core, whose input is generalized to a list of desired collections. Sports waits up to ~60 s for the engine lock instead of failing; music takes the engine lock only to publish, in slices of about 10 writes. Phase 2 excludes the Wikipedia fallback and disappearing-video swaps.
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

## Open decisions
These are unresolved questions, not replacements for accepted ADRs or the current architecture. In particular, ADR-007 and `05-architecture.md` currently assign queue generation and persistent watch state to the engine; a client-owned alternative would require an explicit decision.

- **Music dashboard: browse by mood × years × artist — resolved 2026-12-05 (user):** one narrowing bar (mood, years; no order switch, user) on every song list, Years as a mood × year map, and a "Recent" row of your own started queues; replaces the redesign's "moods only as Listen tiles and Search chips" rule. Built; `11-music/dashboard-redesign.md` §9.
- **Music dashboard: remote (D-pad) flow — built 2026-12-05 (user approved the design the same day):** every song page reads choose → narrow → action row (title, Play N, Shuffle) → list; collapsible 72/280 px menu with pin and Now playing; हि / తె language glyphs; year steppers instead of dropdowns; arrow-key spatial navigation, focus memory and Back in the web dashboard; search stays at the top. Scope check: the user considered dropping the keyboard-only parts (the TV app is a separate React Native TV app with native focus) but kept them because they were already built and tested. The TV app starts from the same focus rules (§3) using native focus, not this code. Plan and build notes: `11-music/dashboard-remote.md`.
- **Music dashboard: Charts and internal Health — resolved and built 2026-12-05 (user approved the canvas boards the same day):** split Health into a listener-facing **Charts** page (Rising now, Biggest of all time, Year in songs, Artists on top, Mood through the years; Gaining this week appears once ranking history exists; no label share) and an internal **Health** page at the bottom of the menu (status strip, problems, how the catalog is built). The playlist-size preview and the runs/cost table are removed. Follow-ups chosen (user): chart sections show their full lists (25 / 50 / 10 / 10), and the Health verdict counts amber cards only (Problems carries its own count). Plan and build notes: `11-music/charts-health.md`.
- **Music: chart playlists — resolved and built 2026-12-05 (user approved the canvas boards the same day):** rename Rising now to **New hits**; replace Gaining this week with **Trending this week** (any film year, ranked by momentum: this week's view gain against the song's own usual weekly gain, with a 100k floor; not raw gain), backed by a new weekly view check of catalog songs (about 70 YouTube units a week, in music's budget); show the chart lists as a second row of tiles on Listen as well as on Charts. Dashboard only, not published to YouTube. Supersedes the `charts-health.md` rule that nothing from Charts appears on Listen. Definitions as built: Trending needs a fresh gain of at least 100k and at least 2× the median of up to 4 earlier weekly gains (up to 25 songs); New hits ranks This Year songs by last week's gain, falling back to views per day until gains exist; a song counts only if read in the latest collection cycle, and that cycle only within 9 days. **Numbers are current:** every page shows the newest view count, while rank, membership and order stay snapshot decisions. Schema v6 (`music_view_history`); the `views` step runs first in the weekly run. Thresholds are hypotheses to tune after a few weeks. Plan: `11-music/chart-playlists.md`.
- **Music dashboard: phone layout — resolved and built 2026-12-05 (user approved the design the same day):** below 600 px the rail becomes bottom tabs (Listen, Years, Artists, More; More opens Charts and Health); song rows drop the number and views for a 96 × 54 thumbnail with three text lines; the mini bar becomes a floating card (Pause, Next); the player puts the video edge to edge with controls over it and the queue as a vertical list, and landscape fills the screen with a slide-in vertical queue strip. A phone turned sideways keeps the phone layout (tabs, not the rail). On phones Health is reached through More (supersedes "Health is desktop only" for phones). Serving (user, same day): over Tailscale (`tailscale serve`); the server keeps its 127.0.0.1 bind. Playback is foreground only (iPhone Safari pauses embeds when the screen locks). Built in emulation; the real-device pass over Tailscale is still to run. Plan and build notes: `11-music/dashboard-mobile.md`.
- **Music dashboard: look (brand, type, grouping) — resolved and built 2026-12-05 (user approved the canvas the same day):** keep the icon and "Media Center" wordmark, sized up (web 28 px / 700 22 px, phone 26 px / 700 21 px, phone top bar 60 px); Figtree body and Space Grotesk headings one step larger, with one scale shared with the future TV app; one search hint, "Songs, films, artists"; every song page is a **choose panel** (moods and charts, a year, an artist) followed by a **selection card** whose header takes the colour of what it holds (mood, chart, Health status; neutral otherwise); no group labels on web or phone; Recent stays unboxed. Focus order and behaviour unchanged. Deviation: moods and charts share one row only from about 1080 px of panel, so mood names never truncate. Plan and build notes: `11-music/dashboard-look.md`.
- **Music dashboard: no pipeline terms on listener pages — resolved and built 2026-12-05 (user):** "ranked", "in the catalog", "below the cut", snapshot versions and "curated" are internal and appear only on Health. Listener pages count songs (catalog songs) and show film years: Artists has Songs ("163 songs") and Years columns only (artists with no songs drop out; years per role), the Artist page and the Search artist card read "N songs · years", Search has no below-the-cut option (old Recent searches replay catalog-only), a Year page lists its songs most viewed first with no rank, cut line or faded rows, the Years map drops Ranked, Catalog and This Year, Charts says "N songs", and the menu's curated/quota box is removed (Health keeps it). Notes: `11-music/dashboard-redesign.md` (top of §4).
- **Music dashboard: mini bar and video preview — resolved and built 2026-12-05 (user approved option A on the canvas the same day):** the laptop mini bar is three zones (song left, transport centred over progress, queue label and buttons right); clicking anywhere but its buttons or progress line opens the player; a floating video preview (the same player box, shrunk in place) shows while the player is closed, can be hidden and is remembered, and the bar keeps its thumbnail. Phones unchanged. Spec: `dashboard-redesign.md`.
- **Music dashboard: Now playing column on wide windows — built 2026-12-05 (user chose "Monitor A" on the canvas the same day):** ≥1600 px (1800 pinned) while playing: the video docks in a right-hand column with a blurred thumbnail glow; the column shows Up next on other pages and the song's details on the queue's own page (no second song list there: an album list was rejected as confusing). Laptops and phones unchanged. Starting a song (a row, Play, Shuffle, Recent, a mood tile) plays it in place on laptops and monitors, leaving the page; the full player opens only from the bar, the preview or expand (user, 2026-12-05). Phones still open the player, as they have no preview. The details view also shows the film's synopsis (user chose board 4 of 5; mood visual and lyrics not taken): TMDB, not Wikipedia (keyed by the film's TMDB ID the catalog already holds, no title matching; 40/40 sampled films per language had one), read on demand through the local dashboard server and never stored (user); no source label and no Read more link (user).
- **Music dashboard: Years as one page — resolved and built 2026-12-05 (user chose board B the same day):** the Years map and the Year page become one page: a choose panel with one row per era (the era, then its years with a mood-mix bar) and a selection card (mood chips, title, Play N, Shuffle, songs). A year plays all its songs, most viewed first; an era plays newest year first, most viewed within a year. The This Year, Ranked and Catalog columns and the ◀ year ▶ stepper are gone. Plan and build notes: `11-music/dashboard-years.md`.
- **Music dashboard: Albums — resolved and built 2026-12-05 (user approved the board the same day):** an Albums place (main menu, fifth phone tab) lists a film year's albums, most viewed first; an album page plays the film's whole soundtrack: every song of the film found on the official label channels, playlist or not, one video each as the ranking picks it (video, else lyrical, else audio). It is the one listener page that shows more than the playlists; mood playlists, Years, artists, Charts and Search song results stay playlist-only. No extra title filter: jukeboxes, mashups and remixes are excluded at labelling, alternate versions are songs. The word is "Album" everywhere; a song's ⋯ menu lists Album first, then singers, music director, year. Grouping songs by film stays within ADR-018's music scope. Plan and build notes: `11-music/dashboard-albums.md`.
- **Music playback in the TV app (future):** play music inside the TV client (YouTube embed) or keep handing it to SmartTube (ADR-018)? In-app playback cannot play videos whose label turned off embedding. Feature list and other open questions: `12-tv-app/plan.md`.
- **Telugu songs per year (music) — resolved 2026-12-05:** at most 50 a year (user, after the three-year prototype; config `languages.telugu.songsPerYear`). Hindi stays at 100. No minimum view count: thin early years keep their top 50 even when the last songs have under 500k views (user 2026-12-05, after the full backfill; `11-music/plan.md` §5.12).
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
