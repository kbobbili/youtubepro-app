# KAPZ milestones: the big picture

**Updated:** 2026-12-12. The order is ADR-034's (`07-decisions.md`, `kapps-platform.md` §7). Each milestone links to its
detailed plan, where one exists; this file holds only the status and the gist. Update a milestone's status here when its
plan changes state. (`09-roadmap.md` is the original SportsCenter roadmap, not this one.)

Status: ✓ done · ◐ in progress · ○ not started · ? needs a decision first

```text
 1 ✓          2a ✓           2b ○             3 ○                   4 ○
Muzic ──────► paths ──────► TV shell + ────► Moviez web/phone ───► TV layout mode
speed         /muzic/       TV check         (catalog, checks,     (Moviez, Muzic
              /moviez/      (go/no-go)       pages)                if 2b says so)
```

| # | Milestone | Status | Detailed plan |
|---|---|---|---|
| 1 | Muzic speed | ✓ Done 2026-12-12 | [`11-music/performance-optimizations.md`](11-music/performance-optimizations.md) |
| 2a | Muzic at `/muzic/`, an empty Moviez at `/moviez/` | ✓ In production 2026-12-12 | [`kapps-paths.md`](kapps-paths.md) |
| 2b | The TV shell and TV check | ○ Approved, not started | [`12-tv-app/webview-shell.md`](12-tv-app/webview-shell.md) |
| 3 | Moviez for web and phone | ○ Direction set; pages need design first | [`13-moviez/plan.md`](13-moviez/plan.md), [`kapps-platform.md`](kapps-platform.md) §5 |
| 4 | TV layout mode | ○ Not planned yet | none yet; [`kapps-platform.md`](kapps-platform.md) §6 |

## 1. Muzic speed ✓

Split the one-file page into modules and shared components (look, player, sign-in) that Moviez builds on; phone open
in about 0.7 s. Closed at P5. Plan: [`11-music/performance-optimizations.md`](11-music/performance-optimizations.md).

## 2a. The two paths ✓

- **Built 2026-12-12, checked on the dev server and on the owner's phone.** Muzic at `/muzic/`, an empty Moviez frame
  at `/moviez/`, `/` forwards to the app used last (old `/#/…` links always to Muzic), the Muzic / Moviez switch, the
  install named KAPZ.
- **In production 2026-12-12.**

Plan and as-built notes: [`kapps-paths.md`](kapps-paths.md) (§8).

## 2b. The TV shell and TV check ○

- **What:** a small Android TV app called KAPZ (`com.kapps.tv`). It opens the site full screen and passes the remote's
  keys to the page. It contains no app logic: Back never exits the app, and it starts at `/muzic/` (not `/`, which could forward to the Moviez frame, which has no
  remote handling yet).
- **Sign-in on the TV:** an owner sign-in link passed when the app launches. Typing a 6-digit code on the TV (pairing,
  ADR-032 Phase 5) isn't built yet, and the TV check doesn't need it.
- **Ends with:** the speed measurements on the real TV and the go/no-go. A pass keeps the WebView shell; a fail means a
  native TV app (ADR-034).

Plan: [`12-tv-app/webview-shell.md`](12-tv-app/webview-shell.md) (approved 2026-12-12). Background:
[`12-tv-app/plan.md`](12-tv-app/plan.md), [`12-tv-app/tv-version-updates.md`](12-tv-app/tv-version-updates.md) §7.3 (the
go/no-go).

## 3. Moviez for web and phone ○

- **Catalog:** its own `moviez.db`, importing the media-library seed: about 1,945 films, every video re-checked through
  YouTube.
- **Checks:** a video must pass them before anyone sees it (full length, embeddable, US, original language). Then the
  "Remove video" and retry list, and its own weekly run and quota budget.
- ? **Design first:** Moviez's pages and Home layout aren't designed yet. Muzic's pages started from a canvas, and
  Moviez needs one before its pages can be built.
- **Open, to settle during this phase:** the full-length and language thresholds (set from the seed import's numbers)
  and the weekly search budget.

Plans: [`13-moviez/plan.md`](13-moviez/plan.md) (the long-range plan), [`kapps-platform.md`](kapps-platform.md) §4–§5
(catalog, sources, the bad-video loop).

## 4. TV layout mode ○

- For Moviez, which is mainly watched on the TV: its screens are designed at TV size first.
- For Muzic too, only if milestone 2b shows it needs one.

No plan yet. Background: [`kapps-platform.md`](kapps-platform.md) §6, [`11-music/p4b-tokens-sizes.md`](11-music/p4b-tokens-sizes.md)
(the TV size block that already exists).

## Smaller items still open

| Item | Status | Plan |
|---|---|---|
| Recheck after the 12-12 weekly run (New albums check, New hits freshness) | ○ | [`11-music/home-new-albums.md`](11-music/home-new-albums.md) |
| Backups to Google Drive: the Drive test | ○ | [`11-music/backups-plan.md`](11-music/backups-plan.md) |
| Admin view, Phase 6: removed people (slice 5) and its docs (slice 6) | ◐ Slices 1–4 live | [`11-music/sharing-phase-6-admin-view.md`](11-music/sharing-phase-6-admin-view.md) |
| TV pairing, ADR-032 Phase 5: the family's way to sign in on the TV; can follow the TV check | ○ | [`11-music/sharing-and-profiles.md`](11-music/sharing-and-profiles.md) §3 |
| Sports: a section inside Muzic, or its own app at `/sportz/` | ? Undecided | [`07-decisions.md`](07-decisions.md) open decisions |
