# TV WebView shell: the work

**Status:** approved by the owner (2026-12-12), with the decisions in §10. Builds the "minimal WebView wrapper" step of
`tv-version-updates.md` §8 and the shell in `kapps-platform.md` §6 (ADR-034: WebView first, a native app only if it
fails). Runs alongside P4b (`docs/11-music/p4b-tokens-sizes.md`) and touches none of its files. The TV
check and go/no-go (formerly P6 of `performance-optimizations.md`, moved here 2026-12-12) needs this shell, and runs
after Muzic moves to `/muzic/` (`kapps-paths.md`); the shell starts at `/`, which forwards. Revised 2026-12-12 after two review
rounds (§12).

**Goal:** a small Android TV app, **KAPZ**, that opens Muzic full screen on the Google TV and passes the remote's keys to the
page. It holds **no app logic**: the page owns focus, layout, playback, sign-in and Back's meaning. When this plan
ends, the shell is installed on the TV, signed in, and ready for P6's measurements and the §7.3 go/no-go.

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
| A "Can't reach KAPZ" screen with Retry | Sizes and layout (`body.tv`, `--tv-k`, P4b and P6) |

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
- **Toolchain already on this laptop:** Android SDK platform 37, build-tools 36, `adb`, JDK 25, and a Google TV
  emulator image (`Television_1080p`, Android 36).
- **Application id:** `com.kapps.tv`, chosen once: changing it later means a new app on the TV and a fresh sign-in.
  **Label:** "KAPZ", the one app for both Muzic and Moviez (ADR-034); the banner shows the same name. It opens
  Muzic until Moviez exists, and the app switch inside the page moves between them later.
- **Origin from local config, not git:** the Funnel address goes in `apps/tv/local.properties` (gitignored) as
  `kapps.appOrigin=https://…ts.net`; the build fails with a clear message if it's missing. The shell treats exactly
  that origin (scheme, host, port) as the app; any other main-frame link opens in an outside app.
- **One origin for the emulator and the TV: production through Funnel** (port 443 → 4173; public by the owner's
  decision in §10). The shell never uses port 8443. The dev server stays P4b's: an emulator playing songs there
  would change its History between a capture's "before" and "after". Production use has normal listener-data effects (plays, History, Recent
  under the owner's profile), the same as the owner's phone.
- **Debug builds only** for now, sideloaded with `adb install -r`. They turn on WebView remote debugging, so
  `chrome://inspect` on the laptop sees the TV's page: console, user agent, viewport, and Health's Speed card. A store
  release is out of scope.

### 3.1 Signing in without pairing

TV pairing (ADR-032 Phase 5) isn't built: only its table exists, with no endpoint or screen. Typing an invite link
with a remote isn't realistic, and the WebView has no address bar. So for the owner's TV and the emulator:

- **The shell opens a link handed to it at launch, if it is on the app's origin:**
  `adb shell am start -S -n com.kapps.tv/.MainActivity -d "https://…ts.net/i/<token>"` loads that address instead of
  the start page. `-S` stops a running copy first, so the link always arrives as a fresh launch; the shell reads it in
  `onCreate` only and doesn't handle `onNewIntent`. Any other origin is ignored and the start page loads. There is no intent filter for web links, so only
  an explicit launch reaches it.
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
- **Back never closes the app.** At Home with nothing open it does nothing; the remote's Home button leaves, as on
  every Google TV app. This meets go/no-go criterion 1 ("never exits by accident") with no bridge and no page
  change.

**Decision (owner, 2026-12-12):** Back never exits (above). Not chosen: exit on Back at Home, which would need the
page to tell the shell it is at Home.

## 5. Viewport and size: state nothing in v1

- The shell **doesn't set a viewport width or zoom.** The WebView lays out at the TV's CSS size; on a 1080p panel at
  density 2 that is likely 960×540. The page then picks its own layout, and `KappsTV/1` gives it `body.tv` once P4b's
  slice 1 is live.
- **Record what the TV reports** (viewport, `devicePixelRatio`) through `chrome://inspect`. That number feeds P4b's
  viewport risk (the `max-width: 1000px` rules and the narrow player at 999 px) and P6's choice: tune `--tv-k` at
  960, or have the shell state a wider viewport the way media-library did.
- `textZoom` stays at 100 so the TV's accessibility font setting doesn't fight the page's sizes (revisit only if the
  owner wants the system setting honoured).

## 6. Other behaviour

- **Settings:** JavaScript on, DOM storage on (the queue, Recent, the language), IndexedDB (P2's stored catalog
  copy, on by default), `mediaPlaybackRequiresUserGesture = false` (the next song starts without a press), first-party
  cookies on (the session). Cookies are flushed when the app goes to the background, so a sign-in survives the TV
  ending the app.
- **Full screen:** immersive mode (no system bars); `onShowCustomView` hosts the player's HTML5 full screen.
- **Media keys** (play/pause, next, previous) are expected to reach the page as `MediaPlayPause` and
  `MediaTrackNext/Previous`, which `remote.js` handles. If the device shows they don't, the shell dispatches them the
  way it dispatches `GoBack`.
- **Can't reach KAPZ** (laptop off, Funnel down): a plain full-screen message with a Retry button, focused, instead
  of the WebView's error page. **Only for the main document:** `onReceivedError` fires for images and iframes too,
  so the screen shows only when `request.isForMainFrame`. A failed thumbnail or YouTube resource is left to the page
  and the player. The page keeps its own handling for a server that answers with an error.
- **Background: an explicit pause.** `WebView.onPause()` only suspends processing on a best-effort basis; it doesn't
  promise to stop playback. So when the app goes to the background (Home, another app, the screensaver), the shell
  dispatches a `MediaPause` key (`remote.js` pauses only if something plays, so it is safe to send every time) and
  calls `WebView.onPause()` from that script's completion callback: `evaluateJavascript` is asynchronous, and this
  keeps the pause ahead of the suspend. On return it calls `onResume()` and leaves playback paused, so the remote's
  play key resumes it.
- ⚠ **Screensaver while music plays** is unknown. The screensaver usually takes the Activity to the background, and
  then the shell's own pause (above) stops the music, as intended for Home. So the real question is whether **the
  screen stays on while a song plays** (the WebView may hold it on during video). If it doesn't, the simple fix is
  keeping the screen on while the app is in front, but that also keeps an idle Home screen lit all evening; keeping
  it on only while playing would need a bridge, which this plan rules out. Checked in §8; the owner decides then.

## 7. Work, in slices

| # | Slice | Done when |
|---|---|---|
| 1 | Project: Gradle files, manifest (launcher, banner, `configChanges`, landscape), origin from `local.properties`, one Activity with a full-screen WebView and the settings in §6; the `KappsTV/1` user agent set before the first load; the launch link of §3.1 | `gradlew assembleDebug` builds; the TV emulator opens production's sign-in page, then signs in with an owner link passed at launch |
| 2 | Keys and Back: the back callback and `GoBack` dispatch, full-screen video exit, `MediaPause` before `onPause()`; immersive mode | In the emulator, signed in: Back closes the ⋯ menu, the player and a list, and does nothing at Home; a playing song stops when Home is pressed |
| 3 | "Can't reach KAPZ" screen with Retry, main frame only | A build pointed at a dead origin shows it, and Retry loads once it answers; on production, a blocked thumbnail host (or a failed image) does **not** show it |
| 4 | On the TV: `adb connect`, install, sign in with an owner link passed at launch (§3.1), `chrome://inspect` check of the user agent and viewport | Signed in on the TV; the user agent ends with `KappsTV/1`; viewport recorded; `body.tv` set **if** P4b slice 1 is in production by then, else recorded as pending (§9) |
| 5 | Device checklist (`tv-version-updates.md` §9) | Results written into §9 there; failures listed for P6 |
| 6 | Docs | `apps/tv/README.md` (build, install, update, the rules in §2), `kapps-platform.md` §6, `tv-version-updates.md` §8, a decision entry in `docs/07-decisions.md` (app id, Back policy, user-agent contract, the launch link); in `sharing-and-profiles.md` §3, mark Phase 4 as on for production only (no family invited until Phase 3 is live; dev stays tailnet-only, §10) and note that Phase 5 is still to build |

**Depends on:** slices 1–3 need only the emulator, production on Funnel and an owner sign-in link. Slices 4–5 also
need the TV in developer mode with network debugging on (`adb connect <tv-ip>:5555`); media-library's notes list a
Sony Bravia (Android TV) at a LAN address that may have changed. Nothing here waits for TV pairing (§3.1).

## 8. Checks on the TV (slice 5)

The §9 checklist of `tv-version-updates.md`, plus what the shell itself must prove:

- Back at every level (list, album, player, ⋯ menu, rail menu, search with the keyboard up); never leaves the app.
- Three songs auto-advance with no press; play/pause and next/previous from the remote. If a song won't play, check
  the console before blaming autoplay: the WebView refuses third-party cookies, which the embed usually doesn't need.
- Play → Home → silence; reopen → still paused, and the remote's play key and the page's controls work.
- Full-screen video opens, fills the panel (the media-library defect), and Back leaves it.
- The sign-in survives force-stopping the app and reopening it.
- A long song with no key presses: does the screen stay on until it ends? If the screensaver starts, the music stops
  by the shell's design (§6); the question is only whether the screen keeps it from starting.
- The viewport and `devicePixelRatio` the page reports, and Health's Speed card for one open.

The 30-minute playback run, smoothness and legibility from the sofa are P6's go/no-go (§7.3), after P4b.

## 9. Order with P4b

- **No shared files, and no page change.** The shell lives in `apps/tv/`; P4b changes `engine/src/web/` CSS,
  `layout.js`, `artists.js` and `page-check.mjs`. Everything the shell needs from the page already exists: the
  `GoBack`, `MediaPause` and media keys in `remote.js`, the invite flow, and `KappsTV/1` → `body.tv` in `layout.js`
  (P4b slice 1, committed).
- **Its own worktree and branch** (`tv-shell`, from the current branch, not `main`), so commits don't mix. It needs no
  `data/` and no `.env`, only the Funnel address in `local.properties`.
- **It points at production through Funnel** (§3). Never restart production for shell work.
- `body.tv` appears on the TV once P4b's slice 1 is **in production**; until then the TV draws the web layout without
  the zoom, which is fine for slices 4–5.

## 10. Decided (owner, 2026-12-12)

- **Build fresh,** using media-library only as lessons (§2).
- **Back never exits the app** (§4); leaving is the remote's Home button.
- **Application id `com.kapps.tv`** (permanent) and **label "KAPZ"** (§3): the app will hold both Muzic and Moviez,
  so the launcher name is the family's, not one app's.
- **Funnel: production public, dev not.** Production (443 → 4173) stays on Funnel, which the TV needs; it is low risk
  (sign-in required, nobody invited until Phase 3 is live). Dev (8443 → 4174) comes off Funnel: it has no use in
  public and breaks the rule "never run anything untrusted on any port of the kapps hostname" (cookies go by host,
  not port). This replaces the 2026-12-10 rule "Muzic goes on Funnel only after Phase 3 is live", which the found
  state had already overtaken. **Applied 2026-12-12:** `tailscale funnel --https=8443 off` removed 8443 from the
  tailnet too, so `tailscale serve --bg --https=8443 4174` put it back; `tailscale serve status` shows 443 on Funnel and
  8443 tailnet only.

## 11. Risks

- ⚠ **YouTube embed in the WebView** (R3 in `tv-version-updates.md`): autoplay, the embed's origin and full screen.
  Loading the page from its real https address is expected to satisfy the embed; slice 5 proves it or not. If
  playback fails, the cheaper fallback in §7.3 there (hand playback to the YouTube app) comes before any native app.
- ⚠ **960×540 layout** (§5): may draw the narrow layouts until P6 tunes it.
- ⚠ **The TV's address changes** with DHCP; `adb connect` then fails until the new address is read from the TV's
  network settings.
- • **Funnel and the laptop** must be up for the TV to work at all (R7); the "can't reach" screen makes that clear.
- • **The launch link** (§3.1) can be sent by any app on the TV that names the shell explicitly, but only for an
  address on the app's own origin. Accepted for a family TV; it goes away or stays debug-only once pairing exists.

## 12. Reviews (2026-12-12)

Two agents reviewed the plan against the code and Android's documentation; each point was checked:

- **Home doesn't reliably stop playback** (`onPause()` is best effort) → explicit `MediaPause` first (§6), checked in §8.
- **The outage screen must ignore subresource failures** → main frame only (§6), both cases tested in slice 3.
- **Injected keys must bubble** → `bubbles: true, cancelable: true` (§4).
- **Production use writes listener data** → stated in §3; "the shell only reads pages" removed.
- **Sign-in and reachability:** Funnel was found already on (production and dev), so that part was out of date in
  `sharing-and-profiles.md` §3. TV pairing is genuinely not built → an owner sign-in link passed at launch (§3.1);
  pairing stays Phase 5.
- **Back on Android 16** → an always-enabled `OnBackPressedCallback` (§4).
- **The emulator needs an origin and a sign-in** → production plus the launch link (§3, §3.1, slice 1).
- **Committed debug keystore** → dropped (§2): one laptop builds everything.
- **Screensaver fix's trade-off** and **third-party cookies** → §6, §8.

Round 2 (two more agents):

- **Funnel on for production and dev without a recorded decision** → owner decided: production stays public, dev
  comes off Funnel (§10); slice 6 records it.
- **`--owner` needs a name** → `pnpm music invite --owner "<name>"` (§3.1).
- **The pause could lose a race with `onPause()`** → `onPause()` runs from the pause script's completion callback (§6).
- **The screensaver likely backgrounds the app, so the shell's pause stops the music** → the check is now "does the
  screen stay on while a song plays" (§6, §8).
- **A second launch link goes to `onNewIntent`** → `am start -S` always launches fresh (§3.1); no `onNewIntent` code.
- **Slice 4 needed `body.tv` before P4b is in production** → conditional, recorded as pending if not live (slice 4).
- Confirmed against the code: the invite redeems with no click, `MediaPause` is safe when nothing plays, and the Back
  design matches how `remote.js` listens.
