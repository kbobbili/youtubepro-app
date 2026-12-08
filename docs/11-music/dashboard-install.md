# Music dashboard: install on the phones' home screens

Status: **built 2026-12-07** (user asked for the plan; revised the same day after Codex's review, §8; user said to
build it the same day, §7). **Device pass (§5) not run yet.** Dashboard only
(`engine/src/music/dashboard.html`, `engine/src/music/dashboard.ts`): no engine, catalog, playlist, weekly-run or YouTube
quota change. The server keeps its 127.0.0.1 bind; phones keep reaching it through `tailscale serve`
(`dashboard-mobile.md`).

## 1. Request (user, 2026-12-07)

Put the dashboard's Home page on the home screen of both phones as an app, so it opens without the browser's address
bar, tabs and toolbar:
- **iPhone:** Brave (chosen for background audio, `dashboard-mobile.md` §3.8).
- **Android:** Firefox with the "Video Background Play Fix" add-on (same reason).

## 2. Findings

- **Both browsers can already add a home-screen icon,** but today it opens a normal browser tab. The page has no web
  app manifest, no app icon and no iOS web-app tags, so the phones treat it as a bookmark.
- **The page is ready for a full-screen app in every other way:** `viewport-fit=cover` and `env(safe-area-inset-*)`
  are in place, the phone layout has its own bottom tabs, and it is served over HTTPS on the `*.ts.net` address, which
  Firefox needs before it offers a true install.
- **Background play is the risk.** It depends on the browser reaching into YouTube's embedded frame (§3.8 of
  `dashboard-mobile.md`). A full-screen app may not run inside that browser:

| Phone | Where the full-screen app runs | Background play | Confidence |
| --- | --- | --- | --- |
| iPhone, Brave | iOS's own web-app container (WebKit), not Brave | Expected to be **lost**: Brave's background-audio script is not there | Likely; verify |
| Android, Firefox | Firefox's engine and profile, in its own window | **Unknown**: depends on whether the add-on's content script runs in app windows | Verify |

So each phone ends with one of two forms, decided on the device (§5):
- **App:** full screen, no browser chrome. Only if music keeps playing with the screen locked.
- **Shortcut:** a home-screen icon that opens the dashboard in a normal browser tab, with the toolbar. Background
  play kept.

Background play wins over the browser chrome if they conflict. That was the reason for picking these browsers.

**The shortcut is not yet known to work, so it is established first (§5.1), before anything is built.** Once the page
has a manifest, the browsers' menus may offer only the full-screen install, not a plain shortcut. Firefox's "Add to
shortcuts" (Mozilla's help page) pins the site to Firefox's own start page, not to the phone's launcher. So:
- Make the launcher shortcut on both phones **while the page still has no manifest**. Confirm that it opens a normal
  browser tab and that music keeps playing with the screen locked. Write down the exact menu steps per phone (§7).
- After the build, confirm that the shortcut still opens a browser tab rather than turning into the app.
- If neither holds on a phone, that phone has no shortcut fallback. The build then waits for a decision: keep the app
  without background play, or don't install on that phone.

## 3. What to build

### 3.1 Web app manifest

Served at `/manifest.webmanifest` with `content-type: application/manifest+json`:

| Field | Value |
| --- | --- |
| `name` / `short_name` | `Media Center` |
| `start_url` / `scope` | `/` (the same page as the browser; where it opens is §3.6) |
| `display` | `standalone` |
| `background_color` / `theme_color` | `#0E0F13` (`--bg`), so the launch screen and status bar match the dark page |
| `orientation` | not set: the player rotates to landscape (`dashboard-mobile.md`) |
| `icons` | 192 px and 512 px PNG (`purpose: any`), 512 px PNG (`purpose: maskable`) |

### 3.2 Icons

- Since 2026-12-07 (family logo, Option A; ADR-026 follow-up): the brand is a round coral badge (a diagonal gradient:
  `#FFB27D` top left, `#FA6E4E` at 55%, deepening to `#B8245E` in the bottom-right third) with the TV-and-play mark in near-black (`#17120F`); it was a rounded-square tile
  until the owner asked for a circle the same day. The same badge is the favicon, the PWA icons, the web
  menu's mark (38 px, beside a 28 px name) and the phone header's mark (37 px, beside a 30 px name). The z in the name
  ("Mu**z**ic") is drawn in a top-to-bottom version of the gradient (`#FFC48F`, `#FA6E4E`,
  ending in a softer `#C93F55`). Sister apps (Sportz, Finanz) reuse the badge and the gradient z with their own symbol and colour. `icons/make-icons.py` redraws the PNGs.
  Before: the coral outline mark on a `#0E0F13` square.
- PNG files, made once and checked in next to the page (for example `engine/src/music/icons/`), served at `/icons/…`:
  `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (the whole mark, corners included, inside a centred circle
  whose diameter is 80% of the icon's width: the manifest specification's maskable safe zone, so launchers that
  crop to a circle don't clip the TV's corners),
  `apple-touch-icon.png` (180 px, no transparency; iOS ignores the manifest's icons for the home screen).
- A small `favicon` from the same mark is a cheap extra for the laptop tab.

### 3.3 Tags in the page's `<head>`

```html
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#0E0F13">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Media Center">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
```

`black-translucent` puts the page under the iPhone status bar. The existing safe-area padding keeps content clear of
it. Check this on the device (§4).

### 3.4 Server routes

`serveDashboard` answers two new read-only paths besides `/` and `/api/*`:
- `/manifest.webmanifest` → the manifest (built in code or a checked-in file).
- `/icons/<name>.png` → only the known file names (no path taken from the URL), `content-type: image/png`,
  `cache-control: public, max-age=604800`.

These paths are static. They take no writes and need no `Origin` check. The app keeps the `*.ts.net` origin, so the
existing write checks for favorites and mood corrections are unchanged.

### 3.5 No service worker

The page has no offline mode, and its data is `no-store` on purpose. No service worker is planned. Add a minimal
pass-through worker (no caching) only if Firefox refuses to offer **Install** without one. Record that in §7 if it
happens.

### 3.6 Where the app opens (no change proposed)

`start_url` is `/`, but `/` doesn't always mean Home. When the page opens it goes back to the last place while a
queue is kept, and to Home otherwise (`dashboard-home.md` §9). Someone who last played from Albums opens in Albums.
**Superseded 2026-12-08 (ADR-028):** `/` now always opens Home; only a URL naming a page opens that page.

**Recommendation:** keep this for the app. It is a decided behaviour, and the icon resumes listening where the user
left off. If the icon should always open Home, that is a product change to §9. It would need its own launch handling
(for example a `start_url` of `/?launch=app` that the page reads once) and a test with a saved queue. Not part of this
plan unless the user asks.

## 4. Behaviour in the full-screen app to check

- **Separate storage on iPhone.** The home-screen app's `localStorage` is not Brave's. On first open, language,
  place, queue snapshot, recent items and volume start fresh, once. Favorites, mood corrections and the Daily Mix live
  in `user.db` on the server, so they are unaffected.
- **Device Back uses the existing contract; nothing new to build.** On phones, each open layer (Year, Artist or
  Album page, search, player, list, More, row menu) is already one history entry, and the device Back closes the top
  one (`dashboard-mobile.md` §3.2, `popstate` in the page). The place itself (the bottom tab) is not an entry. Verify
  in the app, on Android: Back closes menus, the player and opened pages first, one per press, and only exits the app
  at a bottom tab with nothing open. On iPhone (no Back gesture in the app), every layer can be closed from the page.
- **Fresh data:** the page reloads its data every 60 seconds while open and visible (screens only; the queue and playback
  are left alone), once when the page starts, and once on return if the data is older than a minute
  (`dashboard-mobile.md` §3.10). Opening the app from the icon may resume the suspended page instead of
  starting a new one. Check both after a weekly run: a cold start (app closed from the app switcher) and a resume
  after the phone has slept. Each should show the new week within a minute.
- **Status bar and notch:** content is not hidden under the status bar or home indicator, in portrait and in the
  player's landscape mode.
- **YouTube embed:** plays inline, and autoplay rules are the same as in the browser (first Play may need a tap).

## 5. Device pass (decides app or shortcut per phone)

Run together with the background-play check still open in `dashboard-mobile.md` §3.8. It is the same test.

### 5.1 Before the build: the shortcut fallback

1. Open `https://<machine>.<tailnet>.ts.net` in the phone's browser and confirm background play works in the browser
   tab (the baseline).
2. From that tab, put a launcher icon on the phone's home screen (not Firefox's start page): iPhone, Brave's Share →
   **Add to Home Screen**; Android, Firefox's ⋮ menu, whichever entry pins to the launcher. Record the exact steps.
3. Open it from the icon. Confirm that it opens a normal browser tab (Brave, not Safari, on iPhone) and that music
   keeps playing with the screen locked.

If a phone fails step 2 or 3, it has no shortcut fallback (§2). Note it before building.

### 5.2 After the build: the app

1. Install:
   - iPhone, Brave: Share → **Add to Home Screen** (keep **Open as Web App** on if iOS shows it).
   - Android, Firefox: ⋮ → **Add app to Home screen** / **Install**.
2. Open from the icon. Confirm there is no browser chrome, the icon and name are right, and the status bar is dark.
3. Play a queue, lock the screen, and let at least two songs pass. Then switch to another app and back. Use the
   lock-screen controls (play/pause, next).
4. Check that the shortcut from §5.1 still opens a normal browser tab, not the app.
5. Run the §4 checks (Back, fresh data, status bar, embed). Also open the app once with a saved queue, to confirm it
   resumes the last place (§3.6).
6. Record the result per phone in §7:
   - Music keeps playing → keep the **app**.
   - Music stops → remove the app and use the **shortcut** from §5.1.
   - Music stops and there is no shortcut → user decides (§2).

## 6. Out of scope

Offline use, push notifications, app-store packaging or a native wrapper, and any change to how phones reach the
server (Tailscale stays).

## 7. Build notes

**Built 2026-12-07.** The user chose to build before the §5.1 shortcut check, so the shortcut is first made on a page
that already has the manifest. Follow §5.1's steps anyway, and record whether each browser still offers a plain
launcher shortcut.

- **Icons** (`engine/src/music/icons/`): `icon-192.png`, `icon-512.png` (mark 68% of the width),
  `icon-maskable-512.png` (the mark's whole ink box inside a centred circle 76% of the width), `apple-touch-icon.png`
  (180 px), `favicon-32.png`. All opaque `#0E0F13` with the `#FF7A59` mark. `make-icons.py` (Pillow) redraws them from
  the rail's SVG geometry: `python -I engine/src/music/icons/make-icons.py`.
- **Server** (`dashboard.ts`): `installAsset` answers `/manifest.webmanifest` (`no-cache`), `/icons/<listed file>.png`
  (one week) and `/favicon.ico` (the 32 px PNG). Icon names are matched against a fixed list, so no other file in
  `icons/` (for example the script) or elsewhere can be read. The manifest is the `MANIFEST` constant.
- **Page** (`dashboard.html` `<head>`): the tags in §3.3, plus `mobile-web-app-capable` and the favicon link.
- **No service worker** (§3.5). Chromium accepts the page as installable without one.

**Verified:**
- Typecheck passes, and all music tests pass (188), including new tests: the manifest's content type and fields,
  every listed icon is a PNG, and other paths (traversal, the script, unknown names) answer nothing.
- On a live server, every route returns the expected type, and `/icons/make-icons.py` returns 404.
- Headless Chromium (Playwright, CDP `Page.getInstallabilityErrors` and `Page.getAppManifest`): no installability
  errors and no manifest errors.

**Not verified:** anything on the phones. That covers Brave (iPhone), Firefox (Android), background play in the app,
the shortcut fallback, and the §4 checks (§5).

## 8. Review (Codex, 2026-12-07)

All five points were accepted after checking them against the page:
1. The shortcut fallback was assumed, not established → it is now proven on the device before the build (§2, §5.1).
2. `/` does not always open Home → the existing "last place while a queue is kept" behaviour is kept and tested (§3.6).
3. Back navigation already exists (layer history entries, `popstate`) → the plan verifies that contract instead of
   proposing new history handling (§4).
4. Freshness: the page already reloads data every 60 seconds → test a cold start and a resume (§4).
5. The maskable icon's safe zone is an 80%-diameter circle (§3.2).
