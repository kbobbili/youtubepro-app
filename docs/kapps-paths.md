# kapps paths: Muzic at `/muzic/`, an empty Moviez at `/moviez/`

**Status:** approved and built 2026-12-12; checked on the dev server (§8); in production 2026-12-12. This is step 2a of ADR-034's order (`kapps-platform.md` §7):
the two paths come before the TV try, so the TV is checked once, against the final URLs. Design: `kapps-platform.md` §1–§2.
Nothing in Muzic's pages or behaviour changes apart from its address.

## 1. What changes for a person

```text
before                                   after
https://kapps…ts.net/#/hindi/mixer       https://kapps…ts.net/muzic/#/hindi/mixer
https://kapps…ts.net/                    https://kapps…ts.net/  → forwards to the last app used (Muzic on a first visit)
https://kapps…ts.net/?screen=tv          https://kapps…ts.net/muzic/?screen=tv  (the query is kept)
(nothing)                                https://kapps…ts.net/moviez/  → Moviez's frame, empty
https://kapps…ts.net/i/<token>           unchanged; after sign-in it lands on / and forwards
```

- **The home-screen icon keeps working.** The manifest's `start_url` is already `/`, and `/` now forwards.
- **Old links keep working, even after a visit to Moviez.** Only Muzic ever lived at `/`, so `/` with a hash always
  forwards to `/muzic/` with the hash kept; only a bare `/` follows the last app. The hash never reaches the server,
  so the page at `/` does the forward.
- **Settings, the saved queue and the sign-in carry over.** localStorage, IndexedDB and the cookie belong to the
  host, not the path. The stored catalog carries over too, but the release changes the page version, so the first
  open after it downloads the catalog once (as after any release); the open after that reads the stored copy.
- **A switch between the two apps:** in the rail on the web and in the phone header, beside the language switch.

## 2. Decided (owner, 2026-12-12)

| Question | Decision |
|---|---|
| What `/moviez/` holds now | A real but empty frame: sign-in, the shared rail or tabs, the switch, and an empty Home outline. It proves one sign-in, one install and the switch before any film exists |
| Where `/` goes | The app last used on this device (`kapps-platform.md` §9's default); Muzic when there is none |
| The TV check (was P6 of the perf plan) | Moved to the TV plan (`12-tv-app/`), after this step |
| The install name | **KAPZ** ("Kalyan's apps"), for the whole platform, the same as the TV launcher. Muzic and Moviez stay the apps' names inside it |

## 3. Server

- **`/muzic/`** serves today's page, with the identity in the page as now (`p2-instant-open.md`). `/muzic` without
  the slash redirects to `/muzic/`.
- **`/`** serves a tiny forward page: no catalog, no identity. Its inline script picks the app (a hash → `muzic`;
  otherwise the last app from localStorage, if it is on the app list; else `muzic`) and calls
  `location.replace('/' + app + '/' + location.search + location.hash)`. It is `no-store` like the page.
- **`/moviez/`** serves Moviez's shell: the same identity-in-page step, its own stylesheet and module list, under the
  same `/assets/<page version>/` route. A signed-out visitor gets the same signed-out screen as Muzic.
- **Invite links (`/i/<token>`)** stay at the root. After redeeming, the page already goes to `/`, which forwards.
- **Assets, the manifest, icons and `/api/…`** are unchanged: every path is already absolute.
- **The page version** covers both shells' files. Open Muzic pages notice a release through `/api/state`, as today.
  The Moviez frame makes no such check yet: it has nothing that can go stale, and its first real data brings the
  check (step 3).

## 4. Pages

- **Muzic:** one address-bar write changes: an expired invite link's `history.replaceState(null, '', '/')` becomes
  `/muzic/`, because the page showing "This link has expired" is Muzic. A successful redeem keeps
  `location.replace('/')`, which forwards. Routes stay hashes (ADR-028). Opening `/muzic/` stores `muzic` as the last
  app.
- **Sign-in is split first.** Today's `signin.js` is Muzic's: it imports the catalog loader, the player (to save the
  queue, show a toast) and the stored-copy cleanup, so Moviez can't use it and may not copy it (CLAUDE.md). It
  becomes a shared module (the signed-out screen and its markup, redeeming an invite link, reading the identity the
  page carries) that takes the app's hooks: Muzic passes "save the queue, clear the stored copy, load the catalog";
  Moviez passes nothing yet.
- **Moviez's frame:** `moviez/main.js` builds from shared parts only: tokens and size blocks, `ui/html.js`, box and
  tile, the rail and tabs look (`ui/nav.css`) and the shared sign-in. It draws its own small rail (web) or tabs
  (phone) with that look, the switch and one Home box outline. **It doesn't use `layout.js`,** which is Muzic's: it
  draws Muzic's rail and pulls in the router and the player. No catalog, no player, no API beyond sign-in. Opening it
  stores `moviez` as the last app.
- **The switch** is one shared piece, in Muzic's rail and phone header and in Moviez's. It is a plain link, so
  D-pad focus reaches it like any rail entry. It is drawn from one list of apps (name, path), not as a two-way
  toggle, and the forward page at `/` accepts only names from that list, so a third app (a possible `/sportz/`,
  owner 2026-12-12) is one more entry.
- **What stays Muzic-only:** Health, People and the language switch (Moviez's languages come with its catalog).
- **The install name becomes KAPZ:** the manifest's `name` and `short_name`, and the iPhone home-screen title
  (`apple-mobile-web-app-title`). The tab title stays the app's own (Muzic, Moviez). The icon stays Muzic's badge
  until a KAPZ mark is designed. An icon already on a home screen may keep the label "Muzic" until it is re-added;
  Chrome on Android usually renames it by itself, other browsers' shortcuts don't.

## 5. Work, then one check

Built in this order, with no check between steps (owner, 2026-12-12: no over-engineering, no testing at each step):

1. **Server:** `/muzic/`, `/moviez/`, the forward page at `/`, the slash redirect, the install name KAPZ.
2. **Muzic at `/muzic/`:** the expired-link address, the last-app record.
3. **Sign-in split** into the shared part and Muzic's hooks; then the **Moviez frame** and the **switch**.
4. **Docs:** `kapps-platform.md` §1–§2 as built, ADR-034's order.

**One check at the end, on the dev server:**
- the existing engine tests pass (updated where they name `/`), plus one test of the new routes: each path's answer,
  `/` carrying no catalog or identity, `/i/<token>` unchanged;
- the browser acceptance check (`p4a-module-split.md`) passes at `/muzic/`;
- by hand in the browser: an old `/#/…` link after a visit to Moviez lands in Muzic; `/?screen=tv` keeps TV mode;
  the switch goes both ways; Moviez makes no catalog request; signed out, both apps show the same screen.

**Release:** `pnpm music prod` at a quiet moment, when the owner says so. Expect one catalog download on the first
open from the home-screen icon (as after any release), the stored copy after that.

## 6. Risks

- ⚠ **A page already open across the release** reloads into the new version at a quiet moment, as today. At `/`, that
  reload gets the forward page and lands in Muzic: one extra hop, once.
- • The TV shell allows the whole origin and starts at `/muzic/`, not `/`: the Moviez frame has no remote handling yet
  (`12-tv-app/webview-shell.md` §3).

## 7. Reviews (2026-12-12)

Two reviews checked the plan against the routing, sign-in, caching and update code. Adopted:

- Old links could land in Moviez (the forward followed the last app) → a hash on `/` always means Muzic (§1, §3).
- The forward dropped the query, so `?screen=tv` was lost → the query is kept (§3).
- `signin.js` and `layout.js` are Muzic's, not shared → sign-in is split into a shared part and Muzic's hooks before
  the frame; Moviez draws its own small rail with the shared look (§4, step 3).
- The stored copy is tied to the page version, so the release's first open downloads the catalog → the release expects
  one download, then the stored copy; no migration for this move (§1).
- Nothing reloads an open Moviez frame on a release → deferred: the frame has nothing to go stale (§3).
- Smaller: the expired-link address named as Muzic's one change; the TV start URL is a fact, not a risk.

Nothing was removed: the slash redirect, the last-app record and the forward page are each one small piece, and none
repeats an existing check.

## 8. As built (2026-12-12)

All of §3–§5 is built. Where the build settled a detail the plan left open:

- **Shared pieces Moviez needed, pulled out rather than copied:** `ui/signin.js` (the signed-out screen, invite
  redeem, `pageIdentity`, moved from `core/person.js`), `ui/screen.js` (the web / phone / tv body class, moved from
  `layout.js`), `ui/apps.js` (the app list, the last-app record, the switch), `ui/gate.css` (the signed-out screen's
  rules, from `home-people.css`), and the phone top bar and tab look, moved from `phone.css` into `ui/nav.css`. Their
  sizes became tokens (`tokens.css`). Muzic's `signin.js` is now its hooks only.
- **The switch:** in the rail, one entry per app above the places, like a place (icon, name when the rail opens); the
  app you are in is drawn brighter, without the fill that marks the page. On the phone, the header shows only the
  other apps, as a round icon beside the language switch (the header has no room for both names).
- **The app list is in two files:** `ui/apps.js` (the switch) and `dashboard.ts` `KAPPS` (the forward page, which runs
  before any module loads). A test keeps them equal.
- **Moviez's frame:** its shell is `engine/src/moviez/moviez.html`; its code `web/moviez/main.js` and
  `web/moviez/moviez.css`. Its Home is one empty neutral box titled "Films". It asks `/api/me` only when the page
  could not say who it is for. Its asset-failure handler reloads once, then shows a Reload button.
- **Smaller:** `/muzic` and `/moviez` without the slash answer 301 (query kept). The install name KAPZ is
  in the manifest and both shells' `apple-mobile-web-app-title`.

**Checked:** engine tests (one new file, `engine/test/kapps-paths.test.ts`: each path's answer, `/` with no identity
or page files, `/i/<token>` unchanged, the forward rules, the two app lists equal); the browser acceptance check
(`engine/scripts/page-check.mjs`, now at `/muzic/`) passes on desktop and phone; and, scripted on the dev server: an
invite lands on `/` and forwards to `/muzic/`; an old `/#/hindi/mixer` after a visit to Moviez lands in Muzic with the
hash; a bare `/` after Moviez opens Moviez; `/?screen=tv` keeps TV mode; the switch goes both ways on web and phone;
Moviez makes no API call when the page names the person; a spent invite shows "expired" at `/muzic/`; signed out, both
apps show the same screen and nothing else.

⚠ `music-admin-view.test.ts` fails intermittently when run alone (a timeout, or a random port Windows refuses); the
same happens on the commit before this work, and the full suite passed.
