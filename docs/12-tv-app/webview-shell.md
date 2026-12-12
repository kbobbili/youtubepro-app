# TV WebView shell: the work

**Status:** approved by the owner (2026-12-12), with the decisions in §10. Builds the "minimal WebView wrapper" step of
`tv-version-updates.md` §8 and the shell in `kapps-platform.md` §6 (ADR-034: WebView first, a native app only if it
fails). Everything it needs from the page is in production: P4b's TV class (`docs/11-music/p4b-tokens-sizes.md`)
and Muzic at `/muzic/` (`kapps-paths.md`), where the shell starts (§3). The TV check and go/no-go (formerly P6 of
`performance-optimizations.md`, moved here 2026-12-12) needs this shell. Revised 2026-12-12 after four review rounds
and a recheck against the code (§12).

**Goal:** a small Android TV app, **KAPZ**, that opens Muzic full screen on the Google TV and passes the remote's keys to the
page. It holds **no app logic**: the page owns focus, layout, playback, sign-in and Back's meaning. When this plan
ends, the shell is installed on the TV, signed in and checked, ready for the TV measurements and the go/no-go
(`tv-version-updates.md` §7.3).

## 1. What the shell does, and doesn't

```text
TV remote ──► Android ──► shell (one Activity, one WebView) ──► Muzic page (Funnel URL)
                            │ full screen, no browser bar
                            │ D-pad and media keys reach the page as key events
                            │ Back → the page's own Back (§4)
                            │ user agent + " KappsTV/1"  → the page sets body.tv (P4b)
                            │ HTML5 full-screen video has somewhere to go
                            └ only the app's origin loads inside; other links open outside
```

| The shell owns | The page owns (unchanged) |
|---|---|
| Full screen, launcher entry and banner | D-pad focus and spatial navigation (`remote.js`) |
| WebView settings (JavaScript, storage, autoplay) | What Back closes, layer by layer |
| Routing the hardware Back key; pausing on Home | Sign-in (an owner sign-in link for now, §3.1; a 6-digit pairing code later, ADR-032 Phase 5) |
| Hosting full-screen video | The player and the YouTube embed |
| A "Can't reach KAPZ" screen with Retry | Sizes and layout (`body.tv`, `--tv-k`, P4b and the TV check) |

**No JavaScript bridge** (`addJavascriptInterface`): nothing on the page can call into Android. The one way the shell
talks to the page is a key event it dispatches (§4).

## 2. Built fresh, not copied

**Decision (owner, 2026-12-12):** write a new shell (roughly 200–300 lines of Kotlin) instead of copying media-library's
`android/` shell. The owner was unhappy with that project's result; most of it came from its pages, not its shell,
but a fresh start carries none of its leftovers (ad-blocking switch, panel-size reporting, heavy debug logging) and
is small enough to write and review in a sitting. Its **lessons** are kept as rules, because they were each learned
on a real TV:

| Lesson from media-library | Rule here |
|---|---|
| A View scale transform drew the YouTube picture in only part of the panel, though every measurement read correct | **No View transforms.** Sizes come from the page (`--tv-k`), never from scaling the WebView |
| Replacing the user agent changes which YouTube embed build loads | **Append** `KappsTV/1` to the default string, never replace it; no parentheses |
| Changing the user agent on a loaded WebView reloads it | Set it **before** the first `loadUrl` |
| Without `configChanges`, any configuration change recreates the Activity and reloads the page | Declare `configChanges` for every change a TV can send |
| An APK signed with another machine's debug key won't install over the existing one; uninstalling deletes the sign-in and stored data | **Not needed here:** every build happens on this one laptop with its own default debug key. If the laptop ever changes, copy `~/.android/debug.keystore` across (or reinstall and sign in again) |
| A launcher entry needs `touchscreen required="false"` and `LEANBACK_LAUNCHER` | Same manifest entries, plus a banner |
| `useWideViewPort` without `loadWithOverviewMode` lays out wrongly | Leave **both off** in v1 (§5) |
| The YouTube frame must never take focus; the first arrow press only places focus; search waits for OK before the keyboard | Already the page's behaviour (`dashboard-remote.md`); checked on the device (§8) |

## 3. Where it lives and how it's built

- **Folder:** `apps/tv/` in this repo, replacing the retired placeholder README. A plain Gradle Android project,
  built from the command line (`gradlew assembleDebug`); Android Studio optional.
- **Toolchain already on this laptop:** Android SDK platform 37, build-tools 36, `adb`, JDK 25 (Android Studio's
  bundled JDK is 25 too), and a Google TV emulator image (`Television_1080p`, Android 36).
- **Versions, pinned in slice 1:** Gradle 9.1 or later (the first that runs on JDK 25) through the wrapper, with the
  Android Gradle Plugin release that pairs with it; `compileSdk` and `targetSdk` 37; `minSdk` 23, the lowest the
  shell's calls need (the outage screen's HTTP-error callback, §6).
- **Application id:** `com.kapps.tv`, chosen once: changing it later means a new app on the TV and a fresh sign-in.
  **Label:** "KAPZ", the one app for both Muzic and Moviez (ADR-034); the banner shows the same name. It opens
  Muzic until Moviez exists, and the app switch inside the page moves between them later.
- **Origin from local config, not git:** the Funnel address goes in `apps/tv/local.properties` (gitignored) as
  `kapps.appOrigin=https://…ts.net`; the build fails with a clear message if it's missing. The shell treats exactly
  that origin (scheme, host, port) as the app; any other main-frame link opens in an outside app.
- **Start address: `/muzic/`, not `/`** (owner, 2026-12-12). `/` forwards to the app last used on the device, and
  the Moviez frame has no remote handling yet (no D-pad focus, no `GoBack`): one visit to Moviez through the switch
  would open it on every launch, with no sure way out. Starting at `/muzic/` means a relaunch always lands in Muzic.
  The start moves to `/` once Moviez works with a remote (milestone 4); that is one rebuild and reinstall. Any page
  on the origin may still load inside, so the switch and the invite flow (which lands on `/`) work as on a phone.
- **One origin for the emulator and the TV: production through Funnel** (port 443 → 4173; public by the owner's
  decision in §10). The shell never uses port 8443: the dev server is for development, with its own copy of the
  listener data. Production use has normal listener-data effects (plays, History, Recent under the owner's
  profile), the same as the owner's phone.
- **Debug builds only** for now, sideloaded with `adb install -r`. They turn on WebView remote debugging, so
  `chrome://inspect` on the laptop sees the TV's page: console, user agent, viewport, and Health's Speed card. A store
  release is out of scope.

### 3.1 Signing in without pairing

TV pairing (ADR-032 Phase 5) isn't built: only its table exists, with no endpoint or screen. Typing an invite link
with a remote isn't realistic, and the WebView has no address bar. So for the owner's TV and the emulator:

- **The shell opens a link handed to it at launch, if it is on the app's origin:**
  `adb shell am start -S -n com.kapps.tv/.MainActivity -d "https://…ts.net/i/<token>"` loads that address instead of
  the start page. After redeeming, the page goes to `/`, which forwards to Muzic on a device that has never opened
  Moviez. `-S` stops a running copy first, so the link always arrives as a fresh launch; the shell doesn't handle
  `onNewIntent`. Any other origin is ignored and the start page loads. There is no intent filter for web links, so
  only an explicit launch reaches it.
- **Read once, on a fresh launch only** (`savedInstanceState == null`). Android keeps the launching intent: when the
  TV ends the app in the background and it is reopened from the launcher, the Activity is rebuilt with the same
  `/i/<token>` link. Loading it again would show "This link has expired" (a spent token signs out the page, though
  the session cookie is still good) on a screen with nothing to press. A rebuilt Activity loads the start page.
- **The token is an owner sign-in link** (People → add a device, or `pnpm music invite --owner "<name>"`, which
  makes a new link for the existing owner and never a second owner), so the TV becomes one of the owner's devices.
  The page signs in on its own: `/i/<token>` is redeemed and the page reloads signed in, with no button to reach. The page's existing invite flow does the rest; the session cookie is first-party
  and `Secure` over https, so it is kept.
- **Phase 5 (a 6-digit code typed on the TV) stays the family's way in,** built later as page and server work in its
  own plan; this shell needs no change for it.

## 4. Back

Muzic adds history entries for its layers **only on phones** (`layout.js` `pushLayer`), so the media-library approach
(`WebView.goBack()`) would do nothing useful on the TV. Instead:

- **Back is caught with an always-enabled AndroidX `OnBackPressedCallback`,** never `onBackPressed()` or a
  `KEYCODE_BACK` key handler. On apps targeting Android 16 (SDK 36+, as this one does) Back arrives only through the
  back-callback API, while the Sony TV likely runs an older Android; the callback behaves the same on both. Being
  always enabled, it also makes "never exits" hold by construction.
- **The callback dispatches a `GoBack` key event to the page** (`evaluateJavascript`): a `keydown` created with
  `bubbles: true, cancelable: true` on `document.activeElement` (or `document` when nothing is focused). `remote.js`
  listens on `document` and already treats `GoBack` as Back: it closes the top layer, ends search, or steps up a
  level. No page change is needed. Other synthetic keys (§6) are dispatched the same way.
- **Full-screen video first:** if a video is full screen, Back leaves full screen and goes no further.
- **Back never closes the app.** At Home with nothing open, Back opens the rail and the next Back closes it
  (`remote.js` today); it never goes further. The remote's Home button leaves, as on every Google TV app. This meets go/no-go criterion 1 ("never exits by accident") with no bridge and no page
  change.

**Decision (owner, 2026-12-12):** Back never exits (above). Not chosen: exit on Back at Home, which would need the
page to tell the shell it is at Home.

## 5. Viewport and size: state nothing in v1

- The shell **doesn't set a viewport width or zoom.** The WebView lays out at the TV's CSS size; on a 1080p panel at
  density 2 that is likely 960×540. The page then picks its own layout, and `KappsTV/1` gives it `body.tv` (P4b).
- **Record what the TV reports** (viewport, `devicePixelRatio`) through `chrome://inspect`. That number feeds P4b's
  viewport risk (the `max-width: 1000px` rules and the narrow player at 999 px) and the TV check's choice: tune `--tv-k` at
  960, or have the shell state a wider viewport the way media-library did.
- `textZoom` stays at 100 so the TV's accessibility font setting doesn't fight the page's sizes (revisit only if the
  owner wants the system setting honoured).

## 6. Other behaviour

- **Settings:** JavaScript on, DOM storage on (the queue, Recent, the language), IndexedDB (P2's stored catalog
  copy, on by default), `mediaPlaybackRequiresUserGesture = false` (the next song starts without a press), first-party
  cookies on (the session). Cookies are flushed when the app goes to the background, so a sign-in survives the TV
  ending the app.
- **Full screen:** a full-screen Activity theme (Google TV shows no system bars over an app, so no immersive mode);
  `onShowCustomView` hosts the player's HTML5 full screen.
- **Media keys** (play/pause, next, previous) are expected to reach the page as `MediaPlayPause` and
  `MediaTrackNext/Previous`, which `remote.js` handles. If the device shows they don't, the shell dispatches them the
  way it dispatches `GoBack`.
- **Can't reach KAPZ** (laptop off, Funnel down, production restarting): a plain full-screen message with a Retry
  button, focused, instead of the WebView's error page. Two triggers: a network failure (`onReceivedError`), and an
  answer of 500 or above (`onReceivedHttpError`), which is what Funnel gives while `pnpm music prod` restarts the
  server; before the page has loaded, nothing else would offer a Retry. **Only for the main document:** both
  callbacks fire for images and iframes too, so the screen shows only when `request.isForMainFrame`. A failed
  thumbnail or YouTube resource is left to the page and the player.
- **Background: an explicit pause, in `onStop`.** `onStop` runs only when the app is really hidden (Home, another
  app, the screensaver); `onPause` also runs when Google TV's quick-settings panel opens over the app, and pausing
  there would cut the music while someone changes the picture or sound. `WebView.onPause()` only suspends processing
  on a best-effort basis; it doesn't promise to stop playback. So in `onStop` the shell dispatches a `MediaPause` key
  (`remote.js` pauses only if something plays, so it is safe to send every time) and calls `WebView.onPause()` from
  that script's completion callback: `evaluateJavascript` is asynchronous, and this keeps the pause ahead of the
  suspend. In `onStart` it calls `onResume()` and leaves playback paused, so the remote's play key resumes it.
- • **Accepted gap:** Home pressed in the moment a song is loading (the player is not yet "playing", so `MediaPause`
  does nothing) can let that song start behind the launcher. It is a rare moment with a manual fix: reopen KAPZ and
  pause. No page change for it (CLAUDE.md, rare paths).
- ⚠ **Screensaver while music plays** is unknown. The screensaver usually takes the Activity to the background, and
  then the shell's own pause (above) stops the music, as intended for Home. So the real question is whether **the
  screen stays on while a song plays** (the WebView may hold it on during video). If it doesn't, the simple fix is
  keeping the screen on while the app is in front, but that also keeps an idle Home screen lit all evening; keeping
  it on only while playing would need a bridge, which this plan rules out. Checked in §8; the owner decides then.

## 7. Work, in slices

Slices are the build order, **not test gates** (owner: test once, at the end). Slices 1–3 are done when they are
built; slice 4 is the one check, on the real TV.

| # | Slice | Done when |
|---|---|---|
| 1 | Project: Gradle files with the pinned versions (§3), manifest (launcher, banner, `configChanges`, landscape), origin from `local.properties`, start address `/muzic/`, one Activity with a full-screen WebView and the settings in §6; the `KappsTV/1` user agent set before the first load; the launch link of §3.1, fresh launches only | Built |
| 2 | Keys and Back: the back callback and `GoBack` dispatch, full-screen video exit, `MediaPause` before `WebView.onPause()` in `onStop` | Built |
| 3 | "Can't reach KAPZ" screen with Retry: main frame only, network failure or 5xx | Built |
| 4 | **The one check, on the TV:** `adb connect`, install, sign in with an owner link passed at launch (§3.1), then §8 and the device checklist (`tv-version-updates.md` §9) | Results written into §9 there; failures listed for the go/no-go |
| 5 | Docs | `apps/tv/README.md` (build, install, update, the rules in §2), `kapps-platform.md` §6, `tv-version-updates.md` §8, a decision entry in `docs/07-decisions.md` (app id, Back policy, user-agent contract, the launch link, the `/muzic/` start), `milestones.md` 2b. (`sharing-and-profiles.md` already records Funnel and Phase 5.) |

**Depends on:** slices 1–3 need only the laptop. Slice 4 needs the TV in developer mode with network debugging on
(`adb connect <tv-ip>:5555`), production on Funnel and an owner sign-in link; media-library's notes list a Sony Bravia
(Android TV) at a LAN address that may have changed. The emulator is the fallback only if the TV can't be reached.
Nothing here waits for TV pairing (§3.1).

## 8. Checks on the TV (slice 4)

One pass, after the build. Repeat a check only for a failure or the fix it needed. The §9 checklist of
`tv-version-updates.md`, plus what the shell itself must prove:

- Through `chrome://inspect`: the user agent ends with `KappsTV/1` and `body.tv` is set; record the viewport, the
  `devicePixelRatio` and the **WebView's Chrome version** (in the same user agent). The page's narrow and phone
  styles use `:has()`, which needs Chrome 105 or later: if the TV is older, update Android System WebView from the
  Play Store first. Health's Speed card for one open.
- Back at every level (list, album, player, ⋯ menu, rail, search with the keyboard up); at Home it opens and closes
  the rail; never leaves the app.
- Three songs auto-advance with no press; play/pause and next/previous from the remote. If a song won't play, check
  the console before blaming autoplay: the WebView refuses third-party cookies, which the embed usually doesn't need.
- Play → Home → silence; reopen → still paused, and the remote's play key and the page's controls work. The
  quick-settings panel opened during a song doesn't stop it.
- Full-screen video opens, fills the panel (the media-library defect), and Back leaves it.
- **The TV ending the app:** Home, then `adb shell am kill com.kapps.tv` (what the TV does to free memory), then reopen
  from the launcher: signed in, in Muzic, not on "This link has expired". This also proves the cookie survives.
- **Can't reach KAPZ:** with the TV's network off, open the app: the screen shows; network back on, Retry loads. Turning the network off also drops `adb`: `adb connect` again afterwards.
- A long song with no key presses: does the screen stay on until it ends? If the screensaver starts, the music stops
  by the shell's design (§6); the question is only whether the screen keeps it from starting.

The 30-minute playback run, smoothness and legibility from the sofa are the go/no-go (`tv-version-updates.md` §7.3).

## 9. What it needs from the page, and where it's built

- **No page change.** The shell lives in `apps/tv/`. Everything it needs from the page is in production: the
  `GoBack`, `MediaPause` and media keys in `remote.js`, the invite flow (`ui/signin.js`), and `KappsTV/1` →
  `body.tv` with the TV zoom in `ui/screen.js` (P4b).
- **Its own worktree and branch** (`tv-shell`, from the current branch, not `main`, which is far behind), so commits
  don't mix. It needs no `data/` and no `.env`, only the Funnel address in `local.properties`.
- **It points at production through Funnel** (§3). Never restart production for shell work.

## 10. Decided (owner, 2026-12-12)

- **Build fresh,** using media-library only as lessons (§2).
- **Back never exits the app** (§4); leaving is the remote's Home button.
- **Application id `com.kapps.tv`** (permanent) and **label "KAPZ"** (§3): the app will hold both Muzic and Moviez,
  so the launcher name is the family's, not one app's.
- **Start address `/muzic/`** (§3), until Moviez works with a remote.
- **Funnel: production public, dev not.** Production (443 → 4173) stays on Funnel, which the TV needs; it is low risk
  (sign-in required; Phase 3 is live, so each invited person has their own data). Dev (8443 → 4174) comes off Funnel: it has no use in
  public and breaks the rule "never run anything untrusted on any port of the kapps hostname" (cookies go by host,
  not port). This replaces the 2026-12-10 rule "Muzic goes on Funnel only after Phase 3 is live", which the found
  state had already overtaken. **Applied 2026-12-12:** `tailscale funnel --https=8443 off` removed 8443 from the
  tailnet too, so `tailscale serve --bg --https=8443 4174` put it back; `tailscale serve status` shows 443 on Funnel and
  8443 tailnet only.

## 11. Risks

- ⚠ **YouTube embed in the WebView** (R3 in `tv-version-updates.md`): autoplay, the embed's origin and full screen.
  Loading the page from its real https address is expected to satisfy the embed; slice 4 proves it or not. If
  playback fails, the cheaper fallback in §7.3 there (hand playback to the YouTube app) comes before any native app.
- ⚠ **960×540 layout** (§5): may draw the narrow layouts until the TV check tunes it.
- ⚠ **An old WebView** on the Sony: the page's `:has()` rules need Chrome 105+; updating the WebView is the fix (§8).
- ⚠ **The TV's address changes** with DHCP; `adb connect` then fails until the new address is read from the TV's
  network settings.
- • **Funnel and the laptop** must be up for the TV to work at all (R7); the "can't reach" screen makes that clear.
- • **The launch link** (§3.1) can be sent by any app on the TV that names the shell explicitly, but only for an
  address on the app's own origin. Accepted for a family TV; it goes away or stays debug-only once pairing exists.

## 12. Reviews (2026-12-12)

Four review rounds against the code and Android's documentation, then a recheck after P4b, P4c, P5 and the `/muzic/`
move reached production. What they changed, in short:

- **Playback and Home:** an explicit `MediaPause` before the best-effort `WebView.onPause()`, run from its completion
  callback, in `onStop` rather than `onPause` so the quick-settings panel doesn't cut the music (§6). A song caught
  mid-load is an accepted gap, not a page change.
- **Sign-in:** an owner link passed at launch, since pairing isn't built; read on a fresh launch only, so a rebuilt
  Activity doesn't replay the spent token (§3.1).
- **Outage screen:** main frame only, for network failures and 5xx answers such as Funnel's during a restart (§6).
- **Back:** an always-enabled `OnBackPressedCallback` (Android 16), a bubbling `GoBack`; at Home it toggles the rail (§4).
- **Start at `/muzic/`:** `/` follows the last app, and the Moviez frame has no remote handling (§3).
- **Funnel:** production public, dev tailnet only (§10).
- **Removed:** the committed debug keystore, immersive mode, and per-slice emulator checks (one pass on the TV, §8).
- Confirmed in the code: the invite redeems with no click; `MediaPause` is safe when nothing plays; layers push
  history only on phones; `remote.js` listens on `document`.
