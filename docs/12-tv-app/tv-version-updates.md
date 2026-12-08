# TV version: D-pad readiness of the music dashboard, and the WebView-first path

Status: **analysis done 2026-12-08; G1, G2 and G4 fixed the same day** (user: "go ahead and fix those small problems"). G3 and
the device test (§8a) remain.
Related: `docs/11-music/dashboard-remote.md` (the D-pad design, built 2026-12-05), `docs/12-tv-app/plan.md` (the TV app
feature list), `docs/11-music/dashboard-scroll-return.md` (Back keeps your place; a remote check is still pending).

## 1. Direction (user, 2026-12-08)

The user wants a **TV app** in the end. The order of preference:

1. **An Android TV app that wraps the existing web dashboard in a WebView.** If it works well, keep it.
2. **A native TV app built from the ground up** only if the WebView is not good enough. The user would rather not build
   a second app unless it is needed.

This changes the plan's starting assumption. `plan.md` assumes a React Native TV app that reuses the dashboard's rules
but not its code. WebView-first reuses the dashboard itself, so every page, the player, favorites, History and the
Mixer arrive on the TV at once, and there is only one UI to maintain.

Still open (to be recorded in `docs/07-decisions.md` when settled):

- **ADR-001** chose a custom React Native TV client for sports. A music WebView app is either a separate app or a shell
  that sports later joins. "One app or two" in `plan.md` stays open.
- **Where music plays on TV** (`plan.md`, first open question): WebView-first means in-app playback through the
  YouTube embed, the same as on the phone and laptop. Videos whose label turned off embedding cannot play this way;
  the dashboard already skips them.
- The §6 go/no-go criteria decide whether the WebView is good enough.

## 2. Bottom line

**The dashboard was built for the D-pad and it mostly holds up.** The design from 2026-12-05 is in place:

- one column per page;
- arrows choose, narrow, act, then reach the list;
- Left opens the menu;
- Back goes up a level;
- each page remembers its focus.

Pages added since then follow the same rules. The checks found **two navigation bugs, one tedious page and one minor
oddity**. The remaining TV questions can only be settled on a real device. A WebView wrapper answers the biggest of
them (the Back button and text size) by design, because the app, not a TV browser, owns those.

## 3. How it was tested

- Headless Chromium (Playwright), at two viewports:
  - **960×540 at 2× pixel density.** This is what a 1080p Google TV usually reports to a WebView; confirm on the
    device.
  - **1920×1080 at 1×.** This is what some TV browsers report.
- Only arrow keys, Enter, Escape and Backspace were used, with no mouse or Tab, and focus was followed from every
  control.
- A script walked each page's focus graph to find controls arrows cannot reach. Every control the script flagged as
  unreachable was then checked by hand, and most of them turned out to be script artifacts.
- Not tested: a real TV, a real remote, a TV browser, an Android WebView, or TV hardware performance.

## 4. What already works

| Area | Result |
|---|---|
| Spatial navigation | Arrows reach nearly every control on every page: Home and its lists, Mixer, Albums, Album, Years, Artists (including the bubbles), Artist, Charts, History and Search |
| Focus ring | A visible 3 px ring on every control type checked: tiles, chips, Play buttons, song rows, Recent cards, artist circles and bubbles. Checked at TV size |
| Focus memory | Each page keeps its last focused control. Back lands on the control you left from |
| Menu | Left from the leftmost control opens the menu. Its places and Now playing can all be reached |
| Row actions | Right on a song opens its ⋯ menu: Favorites, Mood, Album, artists, Year. Arrows move through the menu and Back closes it, returning focus to the row |
| Player | Menu → Now playing → OK opens it. Arrows move through the queue and controls, and Back closes it. Media keys work |
| Back keys | Escape, Backspace, `GoBack` and `BrowserBack` all step back one level, for example from a Home list to Home |
| Mouse-only details | Hearts, a row's mood and the ‹ › row arrows are mouse-only by design. The remote reaches the same actions through ⋯, and moving focus scrolls the row |

## 5. Gaps found (verified)

### G1. The language switch can't be reached with a remote ✓ fixed 2026-12-08

- **Symptom:** Hindi / Telugu / English in the top bar can only be reached with Tab, which a remote does not have. This
  happens at both viewports.
  - Up from the search box stays in the search box.
  - Right moves the text cursor.
  - The menu does not contain the switch.
- **Impact:** on a TV you are stuck in whichever language was last chosen.
- **Fix options:**
  - (a) Make the search box hand focus to the switch: Right at the end of the text, or Up.
  - (b) Add the language switch to the menu, under the places.
  - **Built: (a), not the earlier recommendation (b).** Right past the end of the search text moves to the language
    switch beside it, which lands on the current language first. Left goes back to search, and Down goes into the page.
    Up from the top of any page already lands on the switch or on search.
  - **Why (a):** it needs no new UI in the menu. It also matches where the switch already sits on screen, so the remote
    goes where the eye goes.
  - **Kept:** Right in the middle of typed text still moves the cursor.

### G2. At 1920×1080, Up from the top of Home loops ✓ fixed 2026-12-08

- **Symptom:** Up moves between Made for you (Favorites) and Recent instead of reaching the search box and top bar.
  At 960×540 it works.
- **Impact:** from Home, search and the top bar are unreachable at that viewport. If the WebView reports 960×540,
  users would not hit this, but the bug is real.
- **Cause:** Home's Up and Down picked the next row by **page order**. At full width Made for you and Recent sit side
  by side, so Made for you treated Recent as the row below it, and Recent treated Made for you as the row above it.
- **Fix:** Home's Up and Down now pick the next row by **position on screen**. The candidates are all rows of the next
  line above or below, and the tile nearest across wins. Past the first or last line, focus leaves Home's rows and never
  moves sideways.

### G3. Charts takes many presses ⚠

- **Symptom:** from the top of Charts, Milestones is **41** Down presses away and Year in songs is **50**, because the
  Top 25 rows are each a stop.
- **Impact:** nothing is broken, but it is tedious with a remote. Other long lists have the same shape. The mini bar
  comes after the last row, and the menu's Now playing is the shortcut to it.
- **Fix options:**
  - (a) Let Down from a section's header jump to the next section's header. Entering a list stays one press.
  - (b) Page Down / Up on the channel or ⏩ keys, if the remote sends them.
  - (a) is enough for Charts.

### G4. Down from Made for you goes sideways ✓ fixed 2026-12-08 (with G2)

- **Symptom:** Down from Made for you lands on Recent, to its right, before New hits below it.
- **Fixed by the G2 change.** At full width, Down from Made for you now reaches New hits. At 960×540, Recent is
  stacked below Made for you, so Down still visits Recent first, which is correct there.

### Verification (2026-12-08, Playwright, 960×540 at 2× and 1920×1080)

- **Home at 1920×1080:**
  - Down from Made for you → New hits → New albums.
  - Up from New hits → Made for you → search.
  - Up from Recent → search.
- **Home at 960×540:** Made for you → Recent → New hits, and back up to search.
- **Language switch:** search → Right at the end of the text → Hindi → Telugu, and Enter switches the language.
  Right in the middle of the text stays in the box. On search results, Up from the first result reaches the switch.
- **Regression:** the whole-app probe still reaches every control on Home, the Home lists, Mixer, Albums, Album,
  Years and Artists. The Artist, Charts, History and Search counts are the probe's known artifacts, which were
  checked by hand earlier.

## 6. Risks only a real TV can settle

| # | Risk | In a TV browser | In a WebView app |
|---|---|---|---|
| R1 | **Back button leaves the page** | Many TV browsers turn Back into "go back in history". The dashboard adds history steps only on phone layouts, so Back would leave the dashboard | **Solved by design.** The app receives the Back key and tells the page to step back. It closes the app only when the page reports it is at Home |
| R2 | **Text too small from across the room** | Depends on the browser. At 1920×1080 at 1×, everything is half the size it is at 960×540 | The app sets the zoom, so the page can be pinned to the 960×540 layout |
| R3 | **YouTube embed** | Usually works in a TV browser | Main WebView risk. See §7: autoplay, the embed's origin, and fullscreen |
| R4 | **Performance on a cheap box** | Same in both: the Artists bubbles, Home's faint contours, the glow, long lists and thumbnails | Same. The page can turn heavy effects off in TV mode |
| R5 | **Typing in search** | The on-screen keyboard appears when the search box is focused | Same, plus voice typing through the TV keyboard. Check that Enter and Back leave the keyboard cleanly |
| R6 | **Overscan** | Some TVs crop the edges | Add a TV-mode safe margin (about 5%) if the edges are cut |
| R7 | **Server must be reachable** | The dashboard runs on the home laptop and is reached through Tailscale | Same: the TV needs Tailscale, or the laptop must serve on the LAN, and the laptop must be on. An offline state is needed when it isn't |
| R8 | **Scroll return** (built 2026-12-08) | Untested with a remote | Untested. Part of the device checklist in §9 |

## 7. The WebView path

### 7.1 What the wrapper is

A small Android TV app with one screen and one WebView that loads the dashboard's Tailscale URL:

- **Launcher entry.** It appears on the Google TV home row, with a banner image. It does not require a touchscreen.
- **WebView settings.**
  - JavaScript and DOM storage are on. DOM storage keeps the queue, Recent and the language.
  - Media playback does not require a user gesture, so the first song can autoplay.
  - Fullscreen video is allowed, for the player's theater view.
- **Back key.** The app hands Back to the page through a small script call, for example by dispatching Escape. When the
  page reports it is at Home with nothing open, the app exits.
- **TV flag.** The app tells the page it is running on a TV, through a query parameter or a small bridge object. The
  page then switches on TV mode:
  - pinned layout;
  - safe margins;
  - lighter effects;
  - no hover-only controls.
- **Remote keys.** The D-pad arrives as arrow keys, which the dashboard already handles. Media keys (play/pause,
  next, previous) need a check: they may reach the app rather than the page, and the app forwards them if so.

The page keeps one codebase. TV mode is a few rules gated on the flag, like the phone layout today.

### 7.2 YouTube embed in a WebView (R3)

- Load the dashboard from its real https address (the Tailscale URL), not from a local file. The embed then sees a
  proper origin and referrer, which YouTube expects. This is a hypothesis: confirm it on the device.
- Autoplay of the next song in the queue must work without a press. This is the most important playback check.
- Videos that refuse embedding are skipped already. The count on TV should match the laptop.
- YouTube shows its own ads and branding in the embed, as on the laptop today. `plan.md` asks for a terms check for
  in-app playback, and that still applies.

### 7.3 Go / no-go: when is the WebView "good enough"?

Keep the WebView app if all of these hold on the real TV box:

1. **Back** always steps back one level and never exits by accident.
2. **Playback:** songs start, play through and auto-advance for at least 30 minutes with no stuck or errored embed. The
   player's controls work from the remote.
3. **Navigation:** every page can be reached and used with the remote. G1 and G2 are fixed.
4. **Smoothness:** moving focus feels immediate, with no visible lag on Home, a 100-song list or Artists. Opening the
   player takes under about a second.
5. **Legibility:** song titles and controls can be read from the sofa.
6. **Start-up:** the app opens to Home in a few seconds while the laptop is on, and shows a clear state when it is off.

**If a criterion fails,** try the cheaper steps in order before rebuilding:

1. Fix the failure in TV mode. This covers effects, sizing and key handling.
2. Keep the WebView for browsing, but hand playback to the YouTube or SmartTube app with an intent. This only matters
   if R3 fails.
3. Only then build the native React Native TV app from `plan.md`. Its focus rules are already written in
   `dashboard-remote.md` §3, and the dashboard's catalog API is the data source.

## 8. Proposed work, in order

| | Work | Size |
|---|---|---|
| ✓ | Fix G1 (Right from search reaches the language switch), G2 and G4 (Home's rows by position). Done 2026-12-08 | Small |
| ○ | Build a minimal WebView wrapper (§7.1, Back bridge included), sideload it over ADB, and run the §9 checklist. This replaces the "TV browser first" step; see §8a | Small to medium |
| ○ | Add TV mode to the page: pinned layout, safe margins, lighter effects, Back bridge | Medium |
| ○ | Fix G3 (section jumps on Charts) | Small |
| ○ | Run the §7.3 go/no-go on the wrapper, then record the decision in `07-decisions.md` | About 1 hour |

## 8a. How to test on the Google TV: a sideloaded APK, not a TV browser

**Decision (2026-12-08):** test with a minimal WebView APK installed over ADB. Do not test in a TV browser first.

- **Why not a TV browser:** Google TV has no Chrome. Most third-party TV browsers (TV Bro, Puffin TV, the Downloader
  app's browser) drive the page with a **virtual mouse cursor** that the D-pad moves. That consumes the arrow keys, so
  the page's own spatial navigation never sees them. This matches the user's earlier failed attempts. A browser also
  owns the Back button (R1) and the zoom (R2). A browser test would measure the browser, not the app.
- **Why the APK:** it is the planned product (WebView first), so the test is the real thing. The app delivers the
  arrow keys to the page as normal key events, and it owns Back and zoom.
- **What this PC already has:** Android Studio with its bundled JDK, SDK platform 37, build-tools 36 and `adb`. The
  user has used ADB to the TV before (network ADB: `adb connect <tv-ip>:5555` after enabling developer options and
  network debugging on the TV).
- **What the TV needs:** to reach the dashboard. The simplest route is the Tailscale app on the TV with the existing
  `https://…ts.net` address. The fallback is the laptop's LAN address, which needs the dashboard to listen on more
  than `127.0.0.1`.

## 9. Device checklist (run in the sideloaded APK)

1. **Home:**
   - Arrows reach every row.
   - Up reaches search and the language switch.
   - Left opens the menu.
2. **Lists and Back:**
   - Open a Home list, scroll down, press Back. You should be back on Home at the same row, with the same tile
     focused (R8).
   - Repeat from Albums → album → Back.
3. **Back button:**
   - Press the remote's Back on every level: list, album, player, ⋯ menu, menu.
   - Note any level where Back leaves the page.
4. **Player:**
   - Play a mood list. Let three songs auto-advance.
   - Use play/pause, next and previous from the remote.
   - Open and close the player.
5. **Search:** type a song with the on-screen keyboard, then by voice. Pick a result and press Back.
6. **Language:** switch Hindi → Telugu with the remote only.
7. **Performance:**
   - Scroll a 100-song list.
   - Open Artists (bubbles) and Home.
   - Watch for lag or dropped frames.
8. **Legibility and edges:**
   - Read titles from the sofa.
   - Check that nothing is cut off at the screen edges.
9. **Write down** the TV model, the browser, and the viewport the page reports.

## 10. Docs to align when decisions land

- `docs/07-decisions.md`, open decisions:
  - "Music playback in the TV app" now leans toward in-app playback through the WebView.
  - Add the WebView-first direction and the ADR-001 question.
- `docs/12-tv-app/plan.md`: change the Context section from "React Native TV app" to "WebView first, native as the
  fallback". The feature list stays as the fallback's scope.
- `docs/11-music/dashboard-remote.md` §6–§7: the TV now reuses the dashboard itself, not only its rules.
