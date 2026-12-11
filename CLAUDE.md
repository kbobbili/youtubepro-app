# Media Center

Media Center is a personal Google TV setup with two halves:
- **Sports** (SportsCenter): personalized, spoiler-free sports highlights.
- **Music**: curated Hindi and Telugu music-video playlists (`docs/11-music/plan.md`).

Each half is played in its own app (Muzic today, a sports app to come); nothing is published to YouTube (ADR-033).

## Read first
- `docs/00-product-vision.md`
- `docs/01-prd.md`
- `docs/02-ux-spec.md`
- `docs/03-content-discovery.md`
- `docs/04-source-registry.md`
- `docs/05-architecture.md`
- `docs/07-decisions.md`

As relevant: `docs/06-data-model.md`, `docs/08-validation-plan.md`, `docs/09-roadmap.md`.

Use `docs/10-sport-integrations/` when working on a sport and `docs/11-music/` when working on music.

## Critical guardrails
Sports (ADR-001 to ADR-017):
- TV-first and D-pad-first.
- React Native TV.
- Official/authorized highlight sources only.
- Never surface arbitrary/untrusted YouTube search results.
- Sports data determines events; YouTube provides highlights.
- Spoiler-free by default.
- Rolling 7-day Home/Catch-Up experience.
- Prefer “highlight unavailable” over questionable content.
- Keep the TV client thin.
- Scope is sports highlights and curated music only (ADR-018): no general media center; Shows/Movies/Live TV stay out unless an explicit product decision changes this.
Music (ADR-019 to ADR-025):
- Official label channels only, trusted by channel ID. Search only as capped-label recovery, restricted to a configured channel, every hit re-verified by `videos.list` (ADR-024).
- Catalog-first: TMDB anchors films to years; YouTube views are the only ranking signal; Claude matches titles and tags mood; JioSaavn (composer-verified) or Wikipedia supply track lists for naming; JioSaavn editorial lists approved by ID supply the Dance/Workout/Road trip tags (dashboard only, views still order them; ADR-019 amended). No hand curation beyond owner mood corrections (dashboard only, stored in `data/prod/user.db`; they change a song's mood, never its membership or order).
- Songs only from films first made in the language, in that language: no dubs, no other-language versions (ADR-025). Telugu risks: `docs/11-music/plan.md` §5.12.
- Weekly, never part of the hourly sports chain; sports has priority on the shared quota.
- Own module, catalog, config and lock (ADR-021): never add music collections to `config/collections.yaml`.
- Never change the playlist ownership marker `[sportscenter install=…]` (publishing is off, ADR-033, but the code remains).
- The Muzic dashboard: production is the service on 4173 (`pnpm music prod` restarts it and interrupts listeners); develop with `pnpm music dev` (4174, own `user.db` copy). Never start a second server on 4173.

Both:
- Treat exact retry timings, vendor choices, and rights mappings as hypotheses/configuration until validated.

## Keep documentation aligned
Update the relevant specification when product or architecture decisions change; record durable decisions in `docs/07-decisions.md`. Keep unresolved proposals in its open-decisions section until resolved, preserve existing work from other agents, and keep this file concise.
