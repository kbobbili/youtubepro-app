# Media Center

Media Center is a personal setup for phone, laptop and Google TV:
- **Muzic** (`/muzic/`): curated Hindi and Telugu music videos (`docs/11-music/plan.md`), with a sports section to come
  (spoiler-free highlights of favorite teams, ADR-033).
- **Moviez** (`/moviez/`): full-length Indian films on YouTube (ADR-034, `docs/kapps-platform.md`). Decided, not built.

Both are one app on one server, with one sign-in and one install; nothing is published to YouTube.

## Read first
- `docs/00-product-vision.md`
- `docs/01-prd.md`
- `docs/02-ux-spec.md`
- `docs/03-content-discovery.md`
- `docs/04-source-registry.md`
- `docs/05-architecture.md`
- `docs/07-decisions.md`

As relevant: `docs/06-data-model.md`, `docs/08-validation-plan.md`, `docs/09-roadmap.md`. Where the work stands: `docs/milestones.md`.

Use `docs/10-sport-integrations/` when working on a sport, `docs/11-music/` when working on music, and
`docs/13-moviez/` for Moviez, and `docs/kapps-platform.md` for anything the two apps share.

## Critical guardrails
Sports (ADR-001 to ADR-017):
- TV-first and D-pad-first.
- TV through an Android TV WebView shell around the web app; native React Native TV only if it fails (ADR-034).
- Official/authorized highlight sources only.
- Never surface arbitrary/untrusted YouTube search results.
- Sports data determines events; YouTube provides highlights.
- Spoiler-free by default.
- Rolling 7-day Home/Catch-Up experience.
- Prefer “highlight unavailable” over questionable content.
- Keep the TV client thin.
- Scope is sports highlights, curated music and full-length films (ADR-018, ADR-034): no general media center; Shows and Live TV stay out unless an explicit product decision changes this.
Music (ADR-019 to ADR-025):
- Official label channels only, trusted by channel ID. Search only as capped-label recovery, restricted to a configured channel, every hit re-verified by `videos.list` (ADR-024).
- Catalog-first: TMDB anchors films to years; YouTube views are the only ranking signal; Claude matches titles and tags mood; JioSaavn (composer-verified) or Wikipedia supply track lists for naming; JioSaavn editorial lists approved by ID supply the Dance/Workout/Road trip tags (dashboard only, views still order them; ADR-019 amended). No hand curation beyond owner mood corrections (dashboard only, stored in `data/prod/user.db`; they change a song's mood, never its membership or order).
- Songs only from films first made in the language, in that language: no dubs, no other-language versions (ADR-025). Telugu risks: `docs/11-music/plan.md` §5.12.
- Weekly, never part of the hourly sports chain; sports has priority on the shared quota.
- Own module, catalog, config and lock (ADR-021): never add music collections to `config/collections.yaml`.
- Never change the playlist ownership marker `[sportscenter install=…]` (publishing is off, ADR-033, but the code remains).

Movies (ADR-034):
- Any channel, aggregators included, but a video is shown only after `videos.list` confirms full length (against TMDB runtime), embeddable, US-available, the film's original language (no dubs) and not a trailer/scene/jukebox/part. Never show a search snippet unchecked. These wider rules never apply to music.
- Bad videos: a person's "Remove video" or a can't-play player error removes it for good; the next passing alternate takes over, else the film is hidden on the retry list for the weekly run to re-find.
- Own catalog `data/prod/moviez.db`, config, weekly job and lock; listener data in `user.db`; films keyed `(language, tmdb_id)` like music.

Both:
- One server serves both apps: production is the service on 4173 (`pnpm music prod` restarts it and interrupts everyone); develop with `pnpm music dev` (4174, own `user.db` copy). Never start a second server on 4173.
- Shared look, player and sign-in live in one place; neither app copies the other's.
- The web app stays framework-free (ADR-035): ES modules, tokens and per-screen size blocks (web, phone, TV); new styles use tokens, not fixed pixels; new UI uses the shared components.
- Treat exact retry timings, vendor choices, and rights mappings as hypotheses/configuration until validated.

## Keep it simple
This is a family app on one laptop. Build and plan the simplest design that keeps the guarantees above.
- Add a mechanism (flag, counter, state, race, extra test) only for a failure nothing in the design already catches.
  Before adding one, ask which existing check covers it, and say so if one does.
- Rare paths (other tabs' timing, restore, unusual failures) need correct behaviour, not prevention machinery; a manual
  fix with Claude is acceptable.
- When reviewing plans or code, propose removals as readily as additions.
- For execution, treat the slices as implementation order, **not separate test gates**.

## Keep documentation aligned
Update the relevant specification when product or architecture decisions change; record durable decisions in `docs/07-decisions.md`. Keep unresolved proposals in its open-decisions section until resolved, preserve existing work from other agents, and keep this file concise.
