# Music dashboard: phone layout — plan

Status: **built 2026-12-05** (design approved by the user and plan revised after review the same day). Verified in
Chrome device emulation; the device pass over Tailscale (§4) has not run yet. Build notes: §7. Builds on
`dashboard-redesign.md`, `dashboard-remote.md`, `charts-health.md` and `chart-playlists.md`. Desktop, the 800 px tablet
layout and the remote (D-pad) flow stay as they are.

**Design canvas (source of truth for the look):** "Music catalog dashboard redesign",
https://claude.ai/artifact/G48MBdjWCdPd9T93Ezn7ud (private to the user), row **"Mobile (iPhone 16, 393 × 852)"**:

| Board | Shows |
|---|---|
| `MobileListen` | Top bar, search, Recent, mood tiles, Years chips, action row, rows, mini bar, tab bar |
| `MobileListScrolled` | Scrolled list: the slim sticky bar (title, Shuffle, Play N) |
| `MobilePlayer` | Portrait player: video edge to edge, controls over the video, vertical queue |
| `MobilePlayerLand` | Landscape player: video fills the height, controls over it |
| `MobilePlayerLandList` | Landscape player with the vertical queue strip slid in from the right |
| `MobileYearsMap` | Years as a compact year × mood grid |
| `MobileSearch` | Search results, artist card, mood chips |
| `MobileMore` | The More sheet: Charts, Health (since 2026-12-07 the built sheet holds Years, History, Charts) |
| `MobileRailAlt` | Rejected alternative (72 px rail on a phone), kept for comparison |

The canvas uses sample data and colour blocks for thumbnails; the build uses live data. The canvas board
"Health (internal, desktop only)" predates this plan: on phones Health is reached through More (§2).

## 1. Problem

Opened at iPhone width (Chrome device emulation), the dashboard is the 800 px layout squeezed:

- Song text is cut off: the row spends its width on the number, views and a 72 px rail.
- The mini bar wraps into a disorganised block (transport, progress, queue label, expand).
- The rail takes about 18% of a 393 px screen and sits away from the thumb.
- The player keeps the desktop shape: a small video and a horizontal strip of tiny thumbnails.

## 2. Decisions (user, 2026-12-05)

| Decision | Detail |
|---|---|
| Bottom tabs on phones | **Home, Mixer, Albums, Years, More** (Artists, Charts and History in More, then Health and People for the owner only (2026-12-09; Health was linked from the foot of Charts before); user, 2026-12-07, later the same day: the tabs follow the web menu's order, Home, Mixer, Albums, Years, Artists, Charts, History, cut at four places plus More. Briefly Home, Mixer, Artists, Albums, More with Years in More. Was Home, Mixer, Albums, Years, More, `dashboard-home.md` §9, 2026-12-06; before that Listen, Years, Artists, More). The rail is hidden on phones, in portrait and landscape (§3.1). TV, desktop and tablets keep the rail. |
| More holds the less-used places | A bottom sheet with **Charts** and **Health** (Health's line carries years curated and today's quota, which the rail's status card showed). **Changed 2026-12-07 (user):** Health left the sheet; it is reached from the link at the foot of Charts (`charts-health.md` §2), so the sheet holds Years and Charts. **Changed 2026-12-07 (user):** History joins it below Years (`listener-data.md`
§9): Years, History, Charts. **Changed 2026-12-07 (user):** the sheet holds the menu's last three places in its order: Artists, Charts, History. **Changed 2026-12-07 (user):** Artists, Charts and History each carry a back arrow beside the title (phones only) that returns to the tab page last shown (Home, Mixer, Albums or Years; Home after a fresh load), not to the sheet. **Changed 2026-12-07 (user):** place names are no longer shown on any page (web or phone; the h1 stays for screen readers), so on phones that back arrow became a "‹ Home" link naming the tab it returns to, styled like a detail page's back link. **Supersedes** "Health is desktop only" in `charts-health.md` §1 and §3 and `dashboard-remote.md` §3 for phones. |
| Top bar | App name and icon, हि / తె switch on the right; search box below it on Home and the Mixer. Search stays out of the tabs (as in `dashboard-remote.md` §2). |
| Song rows on phones | No number and no views. Thumbnail 96 × 54 with three lines: song, film · year, singers · music director; ⋯ at the right edge (a read-only heart in its place on favorites, §3.9). Playing row highlighted in the mood colour. Overflow rule: §3.3. |
| Scrolled lists | The narrowing area scrolls away; a slim sticky bar keeps the title, Shuffle (icon) and Play N. |
| Mini bar | A floating card above the tabs: thumbnail, song, film · singers, Pause, Next; a 2 px progress line on its top edge. Previous, times and the queue label move to the player. Tap opens the player. |
| Portrait player | Video full width (16:9) directly under the safe area, no header row. Previous / Pause / Next and the scrubber sit on the video and auto-hide (~3 s, as on desktop). Below: title, one credits line, the queue name with "N of M", then the **queue as a vertical list** in the same row style, scrolled to the playing song, played songs faded. Swipe down on the video → mini bar (portrait: drag to minimise, `dashboard-phone-drag.md`). |
| Landscape player | Turning the phone fills the screen height with the video; title, controls and queue label over it, auto-hiding. **List** slides in a vertical queue strip (112 × 63 thumbnails) over the video, which keeps playing at full size; it closes on a pick, ✕, or ~8 s without input (as the desktop list). |
| No horizontal strip on phones | It shows ~3 tiny songs and fights horizontal swipes. The video is never cropped to gain height (§3.6). |
| Serving | **Tailscale** (user): the dashboard is reached from the phone over the user's tailnet. The server keeps listening on 127.0.0.1 only (§3.0). |
| Background playback (2026-12-06, user; supersedes "foreground only") | Music keeps playing with the screen locked or another app in front, on Android and iPhone, without YouTube Premium, using a browser that lets embedded YouTube play in the background: Firefox with the "Video Background Play Fix" add-on on Android, Brave (Settings → Media → Enable Background Audio) on iPhone. Safari and Chrome stay foreground only. See §3.8. |

## 3. Work

### 3.0 Serving over Tailscale
- `tailscale serve` on the computer proxies the tailnet HTTPS address to the local dashboard port. The server's
  `127.0.0.1` bind does not change: nothing new listens on the home LAN, and only the user's tailnet devices can reach
  the page. The phone needs the Tailscale app, signed in to the same tailnet.
- HTTPS from Tailscale gives a secure context (needed by the Fullscreen and Screen Orientation APIs on Android).
- The page and `/api/data` already use relative URLs and `origin: location.origin` for the embed; check the embed plays
  from the `*.ts.net` origin. `localStorage` (language, scope, queue snapshot) is per origin, so the phone keeps its
  own state.
- Setup steps go in the build notes (§7), not in code. This is the user's setup; the build only verifies through it.

### 3.1 Phone layout and shell
> **Sizes (2026-12-08, built):** every phone size (top bar, tabs, mini bar, rows, chips, buttons, Home tiles, player)
> now comes from the `PHONE SIZES` block and its `--ph-k` knob: `dashboard-phone-compact.md`. Pixel sizes below are the
> original (`--ph-k: 0`) values.
- **One phone layout**, chosen by `(max-width: 599px), (max-height: 500px) and (pointer: coarse)`: portrait phones,
  and phones turned sideways. A rotated phone (852 × 393) keeps the bottom tabs and phone rows on every page, so
  minimising the landscape player never swaps the navigation for the rail. The 600–1000 px tablet layout is unchanged
  for everything else.
- **Landscape browse** (phone layout, short and wide): the top bar scrolls away with the page; the tab bar stays, with
  `env(safe-area-inset-left/right)` padding; rows keep the phone template at the wider width. The player uses its
  landscape variant (§3.6).
- `viewport-fit=cover` and `env(safe-area-inset-*)` paddings for the notch and home indicator; `100dvh` instead of
  `100vh` so the browser bars do not hide the tabs.
- Hide `#rail` and the scrim on phones; add a bottom `<nav>` tab bar (Listen, Years, Artists, More) with
  `aria-current` on the active place (More stays current while Charts or Health is shown).
- Top bar: brand and the language switch move out of the rail into a header on phones (same buttons, same
  `localStorage` key).
- `overscroll-behavior-y: none` on the page while the player is open, and on the More sheet, so a swipe down never
  triggers Android Chrome's pull-to-refresh (which reloads the page and stops playback).

### 3.2 Back and dialogs (phone navigation contract)
The dashboard handles keyboard Back keys (`goBack()`) but writes no browser history, so the device Back today leaves
the page. On phones:

- **Layers.** Opening one of these pushes one history entry: the row ⋯ menu, the More sheet, the player, the landscape
  queue strip, search results, a Year page (from the Years map), an Artist page (from the Artists list). Switching tabs
  replaces the entry instead, so Back does not walk back through tabs.
- **Device / browser Back** (Android Back, iPhone edge swipe, the browser button) → `popstate` closes the top open layer,
  in this order: ⋯ menu → More sheet → queue strip → player (to the mini bar; playback continues) → search → Year or
  Artist page (back to the page it was opened from, at the scroll position it left: the Years map, the Artists list,
  or Listen when an artist was opened from a row's ⋯). With no layer open, Back is left to the browser.
- **Back lands where you left (2026-12-08, `dashboard-scroll-return.md`).** Every return (device Back, the "‹" links,
  minimising the player, leaving search) puts the page back at its scroll position, Home's sideways rows included. Tabs and More pages remember
  theirs until reload; tapping the one you are on goes to its top. Opening something new starts at the top. The
  browser's own scroll restoration is off (it wrote "top" over the app's restore).
- **Closing from the page** (✕, scrim tap, swipe down, picking an item) calls `history.back()` so the history entries
  stay in step with what is on screen.
- **Esc and keyboard Back** keep `goBack()`. On phones its last step (open the rail) does nothing, because there is no
  rail.
- **More sheet as a dialog:** opening moves focus to its first item (Artists); focus stays inside the sheet; the page and tab bar behind it
  are `inert` (no taps, no scroll, not announced). The scrim tap, swipe down, Back or Esc closes it and focus returns
  to the More tab. Picking Artists, Charts or History closes the sheet and opens that page. The mini bar, when shown, stays
  visible above the scrim but is inert while the sheet is open.
- **Player focus:** opening from the mini bar or a row moves focus to the minimise button; closing returns focus to the
  element that opened it (as today, `playerReturn`).
- After a reload no layer is reopened; the place, scope and queue snapshot restore as today.

### 3.3 Rows and lists
> **Compact rows (2026-12-08, built):** thumbnail 80 × 45, title 14, second line 12, chips drawn 32 (tapped 44):
> `dashboard-phone-compact.md` §3.
- Phone row template for Listen, Year, Artist, Search and chart lists: 96 × 54 thumbnail, three text lines, ⋯ (44 px
  target); no number or views column. Same `mountRows` chunking and focus keys.
- **Overflow rule.** At 360 px the text gets about 176 px (360 − 2 × 16 padding − 96 thumbnail − 12 gap − 44 ⋯).
  - Line 1, song: one line, ellipsis at the end.
  - Line 2, film · year: the film name takes the ellipsis; "· year" is a separate, never-shrinking part, always visible.
  - Line 3, singers · music director: one line, ellipsis at the end.
  - Full text is always available in the player's details block (title and credits wrap, never truncate) and in the
    header of the row's ⋯ menu.
  - Nothing wraps, overlaps the ⋯ button or pushes it off the row.
- Year page: the cut line and faded below-the-cut rows stay; the rank number goes (the cut line still shows the
  boundary).
- Chart lists (New hits, Trending, Biggest): their figure (e.g. "+1.2M this week") replaces the credits line; the credits
  stay in the ⋯ menu header and the player.
- Mood and chart tiles: two columns. Recent, Years and Mood chips: one horizontally scrolling row each (no wrap).
- Since `dashboard-look.md` (2026-12-05): the tiles sit in a choose panel and the chips, action row and rows in a
  mood-tinted selection card, both 12 px from the screen edge; the top bar is 60 px with a 26 px icon and a 21 px
  title (since 2026-12-07: 68 px, 37 px round badge, 30 px name; `dashboard-install.md` §3.2); body text is Figtree; the search hint is "Songs, films, artists".
- Action row: title and count on the left, Shuffle as a 48 px icon button, Play N as the accent button.
- Sticky slim bar once the action row scrolls out of view, with the mood dot, title, count,
  Shuffle and Play N. Since 2026-12-09: Albums (no Play row) shows it, title only, once the year chips scroll away;
  Charts shows the bar of the box on screen (its title, chips and Play, which play that box's list), changing as you
  scroll; while searching, the ‹ and the search field stay pinned at the top instead and no slim bar shows.

### 3.4 Pages not drawn on the canvas
- **Years map:** the compact grid on `MobileYearsMap` (year column + four mood columns, era rows tinted). Superseded
  2026-12-05 by the one-page Years (`dashboard-years.md`): era rows that scroll sideways, then the selection card; no
  Year page layer.
- **Year, Artist:** Listen's order (stepper / artist card → chips → action row → rows) in the phone row style.
- **Artists list, Charts, Health:** single column; cards stack. No new design: follow the phone row and chip styles. Artists since 2026-12-08: 20 mood bubbles in a tall cluster, then rows (`dashboard-artists.md`).

### 3.5 Mini bar
- Phone variant of `#mini`: floating card 8 px from the edges above the tab bar; thumbnail, two lines, Pause, Next;
  progress as a 2 px line on the top edge. Tap outside the buttons opens the player. `--mini-h` keeps the list's
  bottom padding in sync as today.

### 3.6 Player
> **Compact player and list chip (2026-12-08, built):** title 17, transport 44 + 54, the queue's name as a chip under
> the song (Go to list), "Up next" heading: `dashboard-phone-compact.md` §3–4.
> **Layout superseded (2026-12-06, user; built 2026-12-06):** `dashboard-player.md` §3.4–3.5 (canvas row "Player
> controls"). Portrait shows a clean video with a 3 px progress line, and a tap brings the controls onto the video;
> the title moves below the video and the details block loses its transport; landscape's **List** becomes the queue
> chip. The video box, touch, queue, rotation and full-screen rules below still apply.

- **Video box and the overlay crop.** Today `#ytHost` is 128 px taller than its box (64 px above, 64 px below) so YouTube's
  title and overlays fall outside the visible area. That only hides overlays without cutting the picture when the box
  is exactly 16:9, because YouTube then fits the video to the width and letterboxes the extra height out of view. Rule
  on phones: **keep the overscan, and keep the video box exactly 16:9 in both orientations.**
  - Portrait: the box is full width × width·9/16 (393 × 221) under the top safe area.
  - Landscape: the box is full height × height·16/9 (about 699 × 393), centred; the black bars sit outside the box. A
    full-width landscape box would crop about 43 px from the top and bottom of the picture.
  - If the overlays or a cut picture still show on a device, a phone-specific override of the `#ytHost` offsets is the
    fallback; record which in the build notes.
- **Portrait:** the controls zone overlays the video (centre transport, scrubber on the bottom edge, minimise top-left,
  full screen top-right). Under it a details block (title and full credits, the canvas's ⋯ opens the row menu for the
  playing song) and the queue list in the phone row style. The horizontal strip is not shown.
- **Portrait queue rules** (unlike the desktop pulled-up list):
  - It is always visible: never closes on a pick and never closes after inactivity.
  - A pick plays that song; the list stays where it is and only the highlight moves.
  - It scrolls independently of the video, and scrolling or tapping it never resets or shows the video controls.
  - On a song change it scrolls to the playing song, unless the user scrolled the queue in the last ~10 s.
- **Touch on the video:**
  - A tap shows the controls without pausing; a tap while they are shown hides them. Play and pause only through the
    Pause button (on desktop a click on the video closes the player back to the mini bar; 2026-12-08, user).
  - A pointer that moves more than ~10 px is a swipe, not a tap: a completed swipe never also fires a tap, a seek or a
    control.
  - **Swipe down** on the video closes the player to the mini bar (same as Back / Esc). In portrait this is now a drag
    that follows the finger, from the video or the title block, and the mini bar can be dragged up to open
    (`dashboard-phone-drag.md`, built 2026-12-07); landscape keeps the 60 px swipe.
  - The ~3 s auto-hide timer and the focus/pointer pause rules from `dashboard-redesign.md` §4 still apply.
  - The video zone uses `touch-action: none` so the browser does not scroll or zoom; the shield keeps every gesture away
    from the iframe.
- **Scrubber:** the visible line stays thin (3 px), with a 44 px tall hit area; dragging previews the position and seeks
  on release.
- **Landscape:** overlay top bar (minimise, title, credits, **List**), centre transport, bottom scrubber with times and
  queue label. **List** opens the vertical queue strip (`openList()` with a phone variant); closing rules as the desktop
  list (pick, ✕, ~8 s idle). No right-edge swipe: on iPhone Safari that edge can mean "history forward".
- **Rotation** is a layout change by CSS only: the YouTube player is not re-created, so the playback position, queue
  order and playing song carry over, and the portrait queue opens scrolled to the playing song.
- **Full screen button:** requests full screen and `screen.orientation.lock('landscape')` where the browser allows
  (Android Chrome); where it does not (iPhone Safari), the landscape layout still applies when the user turns the
  phone.
- Embedding refused, queue snapshot, resume after reload: unchanged.

### 3.7 Docs
- `dashboard-redesign.md`: point at this plan for phone widths.
- `charts-health.md` and `dashboard-remote.md`: note that on phones Health is reached through More (this plan, §2).
- `docs/07-decisions.md`: move the open-decision line to resolved when built.
- Build notes in a §7 here, including the Tailscale setup and which checks ran on a device.

### 3.8 Background playback (2026-12-06, user)

**Why a browser choice is needed.** The embedded player pauses itself when the page is hidden (YouTube reserves
background play for Premium, enforced since January 2026), and the page cannot reach into YouTube's cross-origin frame
to stop that. A browser has to make the frame believe it is still visible:
- **Android: Firefox + "Video Background Play Fix"** (add-on 1.8.1). Its content script runs in all frames on
  `youtube.com` and `youtube-nocookie.com`, so it reaches our embed: it reports the page as visible, swallows
  `visibilitychange`, and fakes a key press every minute against "Are you still watching?".
- **iPhone: Brave**, Enable Background Audio. Brave iOS injects its media-backgrounding script in all frames on every
  site. Reported (Oct 2026): after locking, playback may need one Play on the lock screen.
- **Not Brave on Android:** its background script runs only when the tab itself is on youtube.com, main frame only
  (brave-core `youtube_script_injector_tab_helper.cc`, `IsYouTubeDomain`); the user confirmed it does not work here.

**What the page does.**
- **The queue lives in the player (phones and tablets only).** The page loads the queue into YouTube's player as its own playlist
  (`loadPlaylist` with video IDs), so the player moves to the next song by itself; a hidden page's scripts are throttled
  and may not be allowed to start a video. Queues of up to 200 songs are loaded whole and loop in the player; longer ones
  load 200 at a time, from 10 songs before the playing one, and the page loads the next 200 when the last of a batch
  ends (the one hand-off a locked phone might miss). Next, Previous and picks inside the loaded batch use
  `playVideoAt`; the page follows the player's index for the mini bar, lists and resume. Blocked videos are still
  skipped with a toast. Laptops and monitors keep loading one song at a time: a desktop browser keeps a background tab
  playing anyway, and in playlist mode YouTube draws its own play / previous / next over the video on every play or
  pause, which `controls: 0` does not hide (user, 2026-12-06). Covering the paused video with the thumbnail, and moving
  our buttons off the video's centre, were both rejected (user, 2026-12-06).
- **Lock-screen controls (Media Session):** song, singers, film · year and the thumbnail; play, pause, next, previous
  and seek. The sound comes from YouTube's frame, so a browser may show that frame's controls instead.

**Verified (2026-12-06, desktop Chrome, automation):** natural advance, Next/Previous, loop at the end, skip of a
blocked video, the 200-song batch hand-off and resume after reload. Label videos refuse to play in an automated
browser, so the check used YouTube's demo videos. **Still to run on the phones:** lock and app switch through at least
two songs, lock-screen controls, Firefox (Android) and Brave (iPhone).

### 3.9 Favorites on the phone (2026-12-07, user; built 2026-12-07)

Design canvas: "Phone: where the favorite heart goes", https://claude.ai/artifact/AtcYzupnsdL5zu3Ajga4SD (boards
[`Main`](https://claude.ai/artifact/AtcYzupnsdL5zu3Ajga4SD#artboard-Main) = A, the player;
[`ListHold`](https://claude.ai/artifact/AtcYzupnsdL5zu3Ajga4SD#artboard-ListHold) = E, lists;
[`PlayerList`](https://claude.ai/artifact/AtcYzupnsdL5zu3Ajga4SD#artboard-PlayerList) = F, the player's queue). The
user rejected a chip row, a heart on the video controls, a tappable heart on every row (titles drop to about 160 px)
and double-tap to favorite.

- **Player (portrait):** a tappable heart beside the title in the details block, left of ⋯. It is the deck's
  heart: same pop and four-heart burst, hidden for a song with no song key.
- **Song rows:** a favorite shows a **read-only** orange heart in the ⋯ slot; other rows keep ⋯. A tap on the heart
  is a tap on the row (it plays). Thumbnails, type and the three lines (song, film · year, credits) are unchanged.
- **The Favorites page keeps ⋯** on every row, since every row there is a favorite.
- **The player's queue rows** have no ⋯: a favorite gets a 24 px column with an 18 px heart, the other rows keep their
  full width. The hearts follow every change made elsewhere (title heart, mini bar, menu).
- **Press and hold any song row** (every list and the player's queue) for 500 ms to open its ⋯ menu, anchored under
  the row. The row lightens after 120 ms; Android vibrates briefly. A move past 10 px (a scroll), a release or a
  cancel stops it. The click that follows a hold is swallowed, so the song does not also play. The row blocks text
  selection, the iOS callout, image drag and the context menu.
- Desktop, tablet and the remote are unchanged.

### 3.9a Tapping a song plays it, minimised (2026-12-08, user; built 2026-12-08)

- Listening is mostly audio, so a tap on a song or Play starts it with the player minimised: the mini bar shows it,
  and a tap on the mini bar opens the video. If the player is already open, it stays open and plays the new song.
- Replaces the earlier rule that phones open the player on every play.

### 3.10 Coming back to the app (2026-12-07, user; built 2026-12-07)

- **Coming back keeps the page you were on (2026-12-08, user; built 2026-12-08).** However long you were away, the
  player stays as you left it; a minimised player is not opened. Replaces the earlier rule that opened the player after
  10 minutes away with music playing (dropped with §3.9a: the phone is audio-first). The user had rejected "always open
  the player" before: a quick app switch must not lose the page.
- **Tapping the notification does nothing (user's phone, 2026-12-07), and the page cannot change that.** Media Session
  sets the notification's title, artwork and Play / Pause / Next / Previous; there is no action for a tap on its body.
  What a tap does is the browser's choice, and the sound comes from YouTube's frame, so the notification may be the
  frame's. Return through the app switcher instead.
- **No error flash after the lock screen (2026-12-07, user; built 2026-12-07).** Coming back from a locked phone showed
  "Could not load the catalog: NetworkError…" for a few seconds: the overdue 60 s refresh fired before Wi-Fi was back.
  Now the refresh pauses while the page is hidden. On return it runs once after 1.5 s, if the data is more than 60 s
  old. It waits for the browser's `online` event if the phone is offline. A failed refresh with songs already on screen
  says nothing (the user chose silence) and retries every 5 s. The banner, now "Can't reach Media Center. Trying
  again…", shows only when there is nothing on screen yet, or after 10 minutes of failures while the page is visible
  (time hidden does not count). The raw error goes to the console only.

## 4. Verification

Two levels, reported separately in the build notes. Anything not exercised on a device stays marked **unverified**.

**Emulation (layout confidence).** Chrome device emulation at iPhone 16 (393 × 852, both orientations) and a 360 px
Android width, Hindi and Telugu:
- Browse every tab, open More, play from Listen, Year, Search and a chart list; scroll a long list (the sticky bar
  appears); mini bar → player → swipe down; portrait controls auto-hide and come back on tap, without pausing.
- Portrait queue: pick a song (list stays, highlight moves), wait past 8 s (list stays), scroll it (video controls stay
  hidden).
- **Rotation journey:** play in portrait → rotate to landscape (song and position continue) → open and auto-close the
  queue strip → minimise → still bottom tabs and phone rows → rotate back.
- **Back journey** (emulated Back button): ⋯ menu → More sheet → player → Year page → Years map, in that dismissal order;
  Back with nothing open leaves the page.
- **Rows:** take the 20 longest song titles and the 20 longest credit lines per language from the catalog; at 360 px each
  row keeps the year and the ⋯ visible, truncates only as §3.3 allows, and the full text reads correctly in the player
  details and ⋯ menu.
- A 60 s poll during playback leaves the song and queue alone.
- Touch targets ≥ 44 px (scrubber included); focus ring still visible.
- 1440 px and 800 px layouts unchanged (spot check Listen, Player, menu, keyboard navigation, click-to-pause).
- `pnpm typecheck` and `pnpm test` pass.

**Device (over Tailscale, §3.0).** A real iPhone (Safari) and, if available, an Android phone (Chrome):
- First play with autoplay blocked; video fills the box with no YouTube title or overlay and no cut picture, in both
  orientations.
- Safe areas and browser bars: tabs and mini bar are never hidden behind the home indicator or toolbar.
- Landscape without the Fullscreen API (iPhone); full screen with orientation lock (Android).
- Gestures: swipe down closes the player and never reloads the page; the device Back follows §3.2.

## 5. Risks and open points

- **iPhone Safari limits:** no element full screen or orientation lock for the page; YouTube's own controls may appear
  on first tap if autoplay is blocked (`playsinline` is already set); in Safari playback stops when the screen locks (background play needs Brave, §3.8). The
  landscape layout must work without the Fullscreen API.
- **Background play is a workaround, not a feature:** YouTube may break it again; the fix then comes from the browser
  or add-on, not from us. The Firefox add-on was last updated November 2024.
- **Overlay crop on a device:** the 16:9 rule in §3.6 is reasoned from how the embed letterboxes; it needs the device
  check in §4.
- **History entries vs the current state model:** the dashboard keeps its place in memory and `localStorage`, not the URL.
  The history entries in §3.2 mark layers only; they must not become a second source of truth for the place.
- **Remote / keyboard on phones:** spatial navigation stays active but is not designed for the tab bar; arrow keys on
  phones are not a goal.

## 7. Build notes (2026-12-05)

All in `engine/src/music/dashboard.html`; no server or data change.

- **One switch.** `applyLayout()` sets `body.phone` (and `body.land` when sideways) from the §3.1 media query; every
  phone rule is scoped to those classes, so the desktop, 800 px and remote layouts keep their own rules. Layout changes
  and rotation are CSS only: the YouTube player is never re-created.
- **Shared markup with desktop.** New elements are hidden off phones (`.pbar`, `#tabs`, `#moreSheet`, `#sticky`,
  `#pInfo`, `#pListTop`, `#pFs`, `#lPos`); the transport and scrubber gained `display: contents` wrappers
  (`.ptrans`, `.pscrub`) that leave the desktop layout unchanged. Rows reuse the existing markup with a phone grid
  (thumbnail spanning two rows, `.tt` then `.cr`); chart rows carry a `chart` class so their figure takes the credits
  line. Small desktop-visible changes: "film · year" keeps the year when the film name is cut off, the Shuffle button
  carries a hidden icon, and the scrubber seeks on pointer release (drag to preview) instead of on click.
- **Back.** `pushLayer` / `dropLayer` / `syncLayers` keep one history entry per open layer (`mcDepth` in
  `history.state`); `popstate` closes layers down to that depth. Closing a layer from the page queues `history.go(-n)`
  after the tap; a layer opened in the same tap reuses the entry (`replaceState`), because a `history.back()` queued
  before a `pushState` landed on the wrong entry in Chrome (found in testing: Back from an Artist opened through ⋯ would
  have left the page).
- **Player rules.** On phones only the controls themselves (and the open landscape strip) wake the auto-hide timer;
  `holding()` ignores `:hover` (touch leaves it stuck); a pick from the portrait queue plays without waking the
  controls (`playAt(..., wake)`), as does a skipped song. The portrait queue follows the playing song unless touched in
  the last 10 s.
- **Full screen button** shows only where `requestFullscreen` exists (not iPhone Safari).

**Verified (Chrome device emulation, iPhone 14 390 × 844 and 360 × 780; Hindi, with the longest entries of both
languages):**
- Listen, Years map, Year page, Search, Charts through More; sticky bar on scroll; More sheet (focus to Charts, page
  inert, Back / Esc / pick closes it, More tab highlighted).
- Portrait player: video 390 × 219 under the top, no YouTube title bar, queue below with played songs faded and
  "N of M"; auto-hide after 3 s; tap shows and hides without pausing; queue scroll and pick leave the controls hidden and
  the list in place; still there after 8 s; swipe down closes to the mini bar without a tap.
- Landscape (844 × 390, phone classes set by hand because the emulator reports a fine pointer): tabs kept on browse
  pages; video pillarboxed at exactly 16:9 (693 × 390); List opens the strip over the full-size video, closes after
  ~8 s; Back then closes the player.
- Back journeys: ⋯ menu; Year page → map; player → More → Year page → map; Artist opened from ⋯ → back to Listen.
- Rows at 360 px: the 20 longest titles, 20 longest credit lines and 5 longest film names per language: year and ⋯
  always visible, one row height (73 px), nothing wraps.
- 1440 px and 800 px: rail, text Shuffle, mini bar and the desktop player with its strip unchanged; no history entries.
- `pnpm typecheck` and `pnpm test` (399 tests) pass.

**Not verified yet (needs the device pass, §4):** iPhone Safari playback and autoplay, safe areas and browser bars,
the `(pointer: coarse)` landscape rule on a real phone, landscape without the Fullscreen API, Android full screen with
orientation lock, pull-to-refresh suppression, device Back gestures, and the embed from the Tailscale origin.

**Small deviations from the canvas:** chips and the language buttons are 44 px tall (touch targets) instead of 40 / 36;
the Years map hides the playlist dots in its header so the names fit at 360 px; the action row's count line wraps to
two lines at 360 px.

**Fixes after the user's first test (2026-12-05):** the portrait scrubber knob was cut by the details panel below the
video (the controls layer now sits above it; landscape lifts the scrubber 8 px off the screen edge); artist rows
(Artists, Charts' Artists on top) picked up the song rows' named grid areas, which pushed the name to the right, and
now use their own columns, centred; Artists on top keeps its rank and views on phones; the landscape queue button is
icon only (user). Raising the controls layer then covered the top buttons, because a desktop rule (`#pBottom > *`)
made its full-video wrapper catch taps; the wrapper now lets taps through and the top bar sits above it.

**Landscape zoom, considered and declined (user, 2026-12-05):** many film songs carry black bands inside their 16:9
frame, so landscape shows them small. Zoom-to-fill (crops the top and bottom of normal videos), a per-video toggle,
and an automatic zoom that trims only measured bands were all offered; the user chose to keep never zooming.
