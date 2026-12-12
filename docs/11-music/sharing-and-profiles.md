# Muzic: sharing, profiles and an always-on server

Plan, 2026-12-09. Status (checked against production 2026-12-12): **Phases 0–3 live; Phase 4 on (production on
Funnel, one listener invited); Phase 6 slices 1–4 live; Phase 5 (TV pairing) not built.** Phase-by-phase status: §3. Decision record: ADR-032 in `docs/07-decisions.md`.
Related: `dashboard-home.md` §6 (favorites, the write checks), `listener-data.md` (Recent, plays, History),
`dashboard-install.md` (installing as an app), `charts-health.md` (Health).

## 1. What the owner decided (user, 2026-12-09)

| Topic | Decision |
| ----- | -------- |
| Who uses Muzic | Family and close friends |
| How they reach it | **Tailscale Funnel**: a fixed public HTTPS link; only the owner's laptop runs Tailscale |
| Hosting | The owner's laptop, always on. No cloud hosting, no domain purchase |
| Login | **Invite links, no passwords**. Each person has their own profile |
| TV | Paired with a code; **no profile picker**: one profile per device |
| Owner only | Health, mood corrections, inviting and removing people, the admin view |
| Admin view | Later, but the owner must be able to see who each person is and their usage, History and favorites |
| Always running | The dashboard becomes a start-up service that restarts itself |
| Public-link fixes | Fix what breaks off localhost (IDs for play counts and similar) |

Why: Tailscale alone (today's setup) makes everyone install Tailscale and join the owner's network, so the app is
hard to share. Funnel removes that, but a public link means the app needs its own lock: until now the private network
*was* the login.

## 2. How it fits together

```text
 Family phone / friend's laptop / TV
              │  https://<machine>.<tailnet>.ts.net
              ▼
     Tailscale Funnel (public HTTPS, Tailscale's relay)
              │
              ▼
   Owner's laptop: tailscaled ──► 127.0.0.1:4173  Muzic server (start-up service)
                                      │
                    ┌─────────────────┼──────────────────┐
                    ▼                 ▼                  ▼
              Session check     Catalog (read-only)   user.db
              (cookie → person)  data/media-center.db  people, devices,
                                                       favorites, plays, …
              │
              ▼
   Videos play from YouTube directly to each device (not through the laptop)
```

**Invariants this plan preserves**

- The server keeps its 127.0.0.1 bind. The only way in from outside is Funnel.
- The engine database stays read-only to the dashboard. Everything personal lives in `data/prod/user.db`.
- Writes keep the JSON content type and Origin allowlist checks (`dashboard-home.md` §6.3). Login is added on top of
  them, not instead of them.
- Music stays out of the sports chain and its quota: nothing here uses YouTube API quota.

## 3. Build order

The order matters: **login must exist before the public link goes on.** The Funnel hostname appears in public
certificate logs, so scanners will find it within days.

| Phase | What | Depends on | Status |
| ----- | ---- | ---------- | ------ |
| 0 | Always-on server (start-up service, restarts, logs) | — | ✓ **Done** 2026-12-09 (§4); dev and production split the same day: `pnpm music prod` / `pnpm music dev` |
| 1 | Make the page fit for a public link (data size, IDs, headers) | — | ✓ **Done** 2026-12-09 (§5) |
| 2 | People and login (invite links, sessions, owner role, sign-in screen) | — | ✓ **Done and live** 2026-12-09 for the owner's devices only (`sharing-phase-2-login.md`); the People page is built |
| 3 | Per-person data (favorites, Recent, plays, Daily Mix per person) | 2 | ✓ **Live**: deployed with the production restarts after 2026-12-09 (`sharing-phase-3-per-person.md`); production's plays are kept per person (checked 2026-12-12) |
| 4 | Turn on Funnel; invite family | 0, 1, 2, 3 | ◐ **On**: production (443 → 4173) is on Funnel and one listener is invited; dev (8443 → 4174) is tailnet only (taken off Funnel 2026-12-12, `12-tv-app/webview-shell.md` §10). More invites are the owner's call |
| 5 | TV pairing code | 2, 4 | ○ **Not built**: only the `pair_codes` table and its housekeeping exist, no endpoints or screens. The TV check doesn't need it (the shell signs in with an owner link, `12-tv-app/webview-shell.md` §3.1); it is needed when someone else's TV joins |
| 6 | Admin view: each person's usage, History and favorites | 3 (data is collected from Phase 3 on) | ◐ Slices 1–4 **live** (`sharing-phase-6-admin-view.md`); removed people (slice 5) and its docs (slice 6) remain |
| ~~Later~~ | ~~Health and People leave the menus~~ | | **Dropped** (owner, 2026-12-09): both stay in the rail (after a divider below History) and in More, for the owner only |

Production is public through Funnel at `https://<machine>.<tailnet>.ts.net`; dev stays on port 8443 of the same
name, tailnet only. Browsers send cookies by host, not port, so nothing untrusted ever runs on any port of this
hostname.

## 4. Phase 0: always-on server

**Goal:** Muzic is up whenever the laptop is on, survives crashes and reboots, and leaves a log to check.

**Built 2026-12-09:** a Windows Task Scheduler task, copied from the sastatv-redirector's "Inflix - start VOD proxy"
task, which has been reliable on this laptop (user, 2026-12-09). It replaces the draft's start-up/S4U trigger and
restart loop: the watchdog trigger does that job with less machinery.

- `scripts/register-music-dashboard-task.ps1` registers **"Media Center music dashboard"**: at logon (2 minutes'
  delay, so networking settles) and every 5 minutes as a watchdog; runs as the signed-in user, no admin; hidden
  through `conhost --headless` (no console flash every 5 minutes). Never stops on battery, no time limit, one instance.
- **Power throttling (2026-12-11):** Windows runs a task-started, windowless Node ~3× slower on this laptop (2 fast +
  8 efficiency cores), whatever the task priority. Fix: `powercfg /powerthrottling disable /path
  "%LOCALAPPDATA%\Volta\tools\image\node\<version>\node.exe"` once, as admin, then `pnpm music prod`. The path
  names the Node version, so **redo it after every Node upgrade**. Sign it's needed: Health's Speed card shows a
  server build of ~2.5 s or more instead of under 1 s (`performance-optimizations.md` §3).
- `scripts/start-music-dashboard.ps1` exits at once if port 4173 is listening, so the watchdog never starts a second
  copy; otherwise it starts `cli.ts dashboard-serve` hidden, detached. A crashed server is back within 5 minutes.
  To put new code live run `pnpm music prod` (below): production serves `dashboard.html` as it was at its last
  start, so page edits too go live only then (owner, 2026-12-09).
- **Production and development are separate (user, 2026-12-09):**
  - `pnpm music prod` (was `pnpm music dashboard`, which now only points here) restarts the production service on 4173:
    it stops the running server, has Task Scheduler start the service again (so the service is never a child of the
    terminal), and shows the service's log; Ctrl+C stops showing it, the service keeps running. `--no-follow`
    restarts only. A restart interrupts everyone listening, and once login is on it is a deliberate deploy.
  - `pnpm music dev` runs a dev server on 4174 in the terminal, restarted by `tsx watch` when server code changes. It
    has its own `data/dev/user.db` (a copy of production's, made on the first run or with `--fresh`, every device
    signed out), no git backup, no log files, no start history, and its own cookie `mz_dev_session` (browsers share
    cookies across ports on one host, so a dev sign-in must not replace the production session). `--invite owner`
    prints a dev sign-in link. It refuses 4173. Page edits show on a reload; each restart reads `.env` afresh.
  - **Dev on the phone (owner, 2026-12-09):** `tailscale serve --bg --https=8443 4174` (set once; tailnet only) puts the
    dev server at `https://<machine>.<tailnet>.ts.net:8443`; the dev server accepts writes and makes its invite links
    for that address (`MUSIC_DEV_ORIGIN` overrides it). Production stays on port 443 of the same name; the two cookies
    have different names, so a phone can be signed in to both.
  - `pnpm music invite` prints one link, on the tailnet address (it works on the laptop too); `--local` prints the
    `http://localhost:4173` one instead. Two printed copies of one single-use link invited opening the wrong one.
  - `pnpm music dashboard-serve` is the production server itself, which the service runs; it refuses a port already in
    use, so nobody starts a second server on 4173.
- Requires the laptop to be **signed in** (like the redirector): it starts about 2 minutes after sign-in, keeps
  running while the screen is locked, pauses while the laptop sleeps, and stops at sign-out. After a Windows Update reboot, the server comes back
  at the next sign-in.
- Logs: one shared file per local day, `data/logs/YYYY-MM-DD.log` (14 days kept), written by every process with a tag
  per line: `[muzic]` the server (starts, stops, crashes with their stack, refused writes, backups), `[service]` the
  start script, `[sports]` the hourly chain, `[music-weekly]` the weekly run (owner, 2026-12-10). Node's own console
  output (a crash before the log opens) goes to `%TEMP%\muzic-service.out/.err`, outside `data/logs` because Windows
  holds them open while the server runs; the start script folds them into the daily log before the next start. As a
  service the server prints nothing to the console (`MUSIC_DASHBOARD_QUIET=1`). `pnpm music prod` shows only the
  `[muzic]` and `[service]` lines.
- Health's records live in `data/state/`, not the logs folder: `server-starts.json` (the server's start times) and
  `last-backup.json` (the last backup attempt, success and error).
- Health has a **Server** card: up since, starts in the last 7 days, when the backup last pushed and its last error.
  Amber after more than 3 starts in a week (crashes) or a backup older than 2 days.
- Checked: the task brought a killed server back; the start script leaves a running one alone.

### 4.1 Off-laptop backup to a private git repo (user, 2026-12-09)

`user.db` now holds every person's data, so a copy leaves the laptop every day.

- **Built 2026-12-09.** Private repo `kbobbili/muzic-backup`, cloned next to this project
  (`../muzic-backup`; another place: `MUSIC_BACKUP_REPO` in `.env`), never inside `media-center` and never public.
  Code: `engine/src/music/user-backup.ts`. The first backup was pushed and restored to a scratch file with identical
  row counts in every table.
- Once a day (and on demand: `pnpm music backup`), the server writes a **text export** of `user.db`: one `.sql`
  file per table, rows sorted by key, then commits and pushes. Text, not the binary database: git stores only what
  changed, so the repo stays small (`user.db` is ~120 KB today) and every day can be compared or restored.
- **Never exported:** session, invite and pairing-code hashes (`devices.token_hash`, `invites`, `pair_codes`). A
  restore signs everyone out once; the owner re-invites with fresh links. People, devices' labels, favorites,
  Recent, plays, Daily Mix and mood corrections are exported.
- `pnpm music backup-restore [--from <commit>] [--dir <folder>]` rebuilds `user.db` from the repo's latest commit (or
  `--from`), or from an export folder, keeping the current file in `data/prod/backups`. Stop the dashboard first
  (Stop-ScheduledTask and stop the process; the watchdog restarts it within 5 minutes once you are done).
- The dashboard checks hourly and backs up once per local day, the first check 5 minutes after it starts. A push takes
  a few seconds and holds the server meanwhile; git calls time out after 60 s.
- A failed push is logged and shown on Health ("Backup: last pushed …"); the next day retries. Pushing uses the
  owner's existing git credentials; the repo is created during the build, with the owner's go-ahead.
- The local backups (14 kept, `data/prod/backups`) stay as they are.
- The weekly music run and the dashboard already share files safely (the dashboard reads the engine database and
  opens a fresh `Store` per request), so a weekly run never needs the dashboard stopped.

**Power settings (owner, once):** on AC power the laptop never sleeps; closing the lid does nothing. Tailscale runs
as a Windows service already, so it comes back by itself after a reboot.

⚠ **Caveat:** if the laptop is off or loses internet, Muzic is down for everyone. This is accepted for now (§1).

## 5. Phase 1: fit for a public link

### 5.1 Data size (must fix)

Every open page downloads `/api/data` at start and **every 60 seconds** while visible. Today that answer is
**7.3 MB, uncompressed**, the whole catalog every time. One visible device moves about 440 MB an hour, and a TV left
on for a day moves about 10 GB. Funnel's bandwidth is limited (Tailscale does not publish the numbers), and family
phones may be on mobile data.

- **Compress** JSON and HTML (gzip or Brotli by `Accept-Encoding`). Catalog JSON usually shrinks about 8–10×.
- **Split what changes from what doesn't.** The catalog changes once a week (the weekly run); personal data changes
  all the time. `/api/catalog` gets an `ETag` from the engine database's last write; the 60 s poll sends
  `If-None-Match` and gets `304 Not Modified` (a few hundred bytes) until the weekly run lands. `/api/me` carries
  the person's favorites, Recent, plays and Daily Mix, and is small.
- Target: a poll with no catalog change costs **under 50 KB**; a full first load under 1.5 MB.

**Built 2026-12-09, simpler than the draft:** one endpoint, not two. `/api/data` answers with the catalog's version
(`etag`, a hash of the catalog without its clock); the page sends it back as `?have=`; while it matches, the answer is
`{ same, etag, generatedAt, server, user }` and the page keeps its catalog and swaps in the listener's data. The
catalog is built against the start of the hour (views per day otherwise change every second), so it keeps one
version an hour: at most one full download an hour per device, plus whenever the weekly run or a mood correction
changes it. Answers over 1 KB are Brotli (quality 5) or gzip by `Accept-Encoding`.

**Superseded 2026-12-11 by ADR-036** (performance P1): the catalog is built in a worker and served apart from the
person's data, as `/api/state` (small, per request) and `/api/catalog?v=<etag>` (stored bytes). `/api/data` stays only
for pages opened before that change.

| Measured (Hindi + Telugu, 2026-12-09) | Before | After |
| ------------------------------------- | ------ | ----- |
| First load | 7.35 MB | 0.94 MB (Brotli) |
| Poll, catalog unchanged | 7.35 MB | 17 KB |
| One visible device, an hour | ~440 MB | ~2 MB |

### 5.2 Play-count IDs and other browser rules

Browsers allow some features only on a **secure context** (HTTPS or localhost). Through Funnel the page is HTTPS, so
these work. They would break on a plain-HTTP address such as a home-Wi-Fi IP or a TV WebView pointed at one.

| Feature | Used for | Fix |
| ------- | -------- | --- |
| `crypto.randomUUID()` | Each play's ID and each tab's ID (play counting, the outbox) | **Built:** `uuid()` falls back to `crypto.getRandomValues`, which works everywhere |
| Install as an app (manifest) | Home-screen install (`dashboard-install.md`) | Works on HTTPS; nothing to do |
| `Secure` cookies | The session (§6.4) | Allowed on HTTPS and on `localhost`; check the TV WebView in Phase 5 |

The rule from now on: **the page never assumes a secure context.** Any new feature that needs one either has a
fallback or is checked in the TV WebView first.

### 5.3 Headers and the unauthenticated surface

- **Built 2026-12-09:** security headers on every answer: `Content-Security-Policy` (inline script and style, since the
  page is one file; outside hosts only the YouTube player, `i.ytimg.com` thumbnails and Google Fonts; frames from
  YouTube only; `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, and `Referrer-Policy:
  strict-origin-when-cross-origin` (not `same-origin`: the YouTube embed needs the page's origin as referrer). No
  policy violations in a browser pass over Home, Charts, the player and Health.
- **Phase 2** (needs sessions):
  - Without a session the server answers only: the sign-in screen, the invite and pairing endpoints, the manifest and
  icons. Everything under `/api/` returns `401`.
  - Request limits stay (the existing body cap). Add per-address rate limits on invite redemption and pairing
  (e.g. 10 tries a minute, then a 15-minute pause), logged. Note: through Funnel every request reaches the server
  from 127.0.0.1, so the "address" is whatever Funnel forwards (to verify in the build). **Never treat a loopback
  address as proof of the owner.**
  - The TMDB synopsis proxy (`/api/film`) answers signed-in people only.

## 6. Phase 2: people and login

**Build plan:** `sharing-phase-2-login.md` (tables, endpoints, screens, slices, tests). Where it is more specific
than this section, it wins.

### 6.1 Who is who

The owner creates every person, so the owner always knows who each one is: they type the name when inviting.

| Table (in `user.db`) | Holds |
| -------------------- | ----- |
| `people` | `person_id`, display name ("Amma"), role (`owner` or `listener`), created at, removed at |
| `invites` | Hash of the invite token, for whom, created at, expires at, used at, used by which device |
| `devices` | `device_id`, person, hash of the session token, label ("Pixel 8 · Chrome", from the browser), created at, last seen, removed at |
| `pair_codes` | TV pairing: hash of the 6-digit code, the TV's pending device, expires at, approved by which device |

Tokens are stored only as hashes (SHA-256), never in the clear, so a copy of `user.db` cannot be used to sign in.

### 6.2 Inviting someone

```text
Owner: People ▸ Invite ▸ "Ravi"          → server makes a one-time link, valid 7 days
Owner sends the link (WhatsApp, etc.)
Ravi opens it on their phone             → server checks it, marks it used,
                                           creates a device + session cookie
Ravi is in, as "Ravi", from now on       → the link no longer works for anyone
```

- One link signs in **one device**. A second device needs a new link, or the person can add it from a signed-in
  device (Phase 5's pairing code works for phones and laptops too, not only TVs).
- A used, expired or removed link shows the sign-in screen with one line: the link has expired.
- **First owner sign-in:** `pnpm music invite --owner "<name>"` on the laptop prints a link. That is the only way to
  create the owner, and it runs only on the laptop itself.

### 6.3 Removing someone

People ▸ a person ▸ remove a device, or remove the person (every device signed out at once). Their data is kept
(marked removed), so History totals and the admin view stay honest; the owner can delete it outright from the same
screen.

### 6.4 Sessions

- Cookie `mz_session`: random 256-bit token, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`.
- Lifetime: **one year, renewed on use**. Family should never have to sign in again on their own phone.
- Each request: cookie → device → person; a removed device or person gets `401` and the sign-in screen.
- `last_seen` updates at most once every 5 minutes per device, so the poll does not write every minute.
- Writes keep the Origin check. With `SameSite=Lax` plus the Origin check, another site cannot post as the person.
- **No sign-out** (owner, 2026-12-09): a device leaves when the owner removes it or after a year unused; expiry is
  enforced by the server (`sharing-phase-2-login.md` §4).

### 6.5 Owner only

Enforced **on the server**, not only by hiding buttons:

| Owner-only | Server rule |
| ---------- | ----------- |
| Health | `health` data is left out of `/api/catalog` for listeners; the Health page and its link are not drawn |
| Mood corrections | `/api/mood` writes need the owner; the mood control in the ⋯ menu is not drawn for listeners. Corrections still apply to everyone's moods, as today |
| People, invites, devices | Every `/api/admin/*` route needs the owner |

Listeners can heart, play, and use History, Recent and Daily Mix: everything about *their own* listening.

### 6.6 What a signed-out visitor sees

The Muzic badge and name, and "Ask the person who shared Muzic with you for an invite link." Nothing else: no
catalog, no counts, no search. (The no-explainer-text rule covers the signed-in app; a signed-out screen needs this
one line to be usable.)

## 7. Phase 3: per-person data

**Built 2026-12-09.** **Build plan:** `sharing-phase-3-per-person.md`. Where it is more specific than this section, it wins: the
migration is **v5** (Phase 2 used v4), and with no sign-out the page handles a browser *changing person* instead
(its §6).

A `user.db` migration (v5, append-only as `USER_MIGRATIONS` requires) adds `person_id` and moves today's rows to the
owner:

| Table | Change |
| ----- | ------ |
| `favorites` | `person_id` joins the primary key: each person has their own hearts |
| `recent_queues` | `person_id` joins the primary key: each person's Recent |
| `plays` | `person_id` and `device_id` on every play: each person's History and counts; the admin view's raw data |
| `daily_mixes` | `person_id` joins the key: each person's Daily Mix uses **their** favorites (30% share) |
| `mood_corrections` | **Unchanged**: one set for everyone, owner-written |

- The migration runs in one transaction, after the normal start-up backup. Existing data becomes the owner's.
- The page's listener layer and play counter keep working as they do; the server attaches the person from the
  session, so the page never *chooses* a person and one person can never write as another. (As built, every write
  also names the person the page loaded as, `as`, and the server refuses a mismatch with 409; it never uses `as` to
  pick whose data to write. Phase 3 plan §5.1.)
- **Plays retention: 90 days, unchanged** (user, 2026-12-09). The admin view's per-person history covers the last 90
  days; favorites are kept until removed.
- Per-device state stays per device in `localStorage` (queue, volume, chips, language). On sign-out the page clears
  its plays outbox and saved queue, so a shared laptop browser never mixes two people. (Superseded: there is no
  sign-out; a change of person does this, `sharing-phase-3-per-person.md` §6.)

## 8. Phase 4: turn on Funnel

1. Owner, once: enable HTTPS certificates and MagicDNS in the Tailscale admin console, and add the `funnel` node
   attribute in the tailnet policy file ([Tailscale Funnel docs](https://tailscale.com/docs/features/tailscale-funnel)).
2. On the laptop: `tailscale funnel 4173` on port 443 (Funnel allows only ports 443, 8443 and 10000). Run it so the
   setting persists across reboots; check the current CLI for its background option
   ([funnel CLI reference](https://tailscale.com/docs/reference/tailscale-cli/funnel)).
3. `MUSIC_DASHBOARD_ORIGIN` in `.env` stays the same `https://<machine>.<tailnet>.ts.net`: Funnel and `tailscale
   serve` use the same hostname, so the Origin allowlist needs no change.
4. Check from a phone **off** the tailnet (mobile data, Tailscale app off): sign-in screen without a cookie; full app
   after an invite.
5. Invite family one at a time; watch the log for refused writes or errors for a day.

The hostname shows the machine and tailnet names. **The laptop is renamed in Tailscale before Funnel goes on**
(user, 2026-12-09); `MUSIC_DASHBOARD_ORIGIN` then changes to the new hostname, in the same step.

**Rollback:** `tailscale funnel off` (or the reset command in the current CLI) closes the public link at once; the
tailnet link keeps working.

## 9. Phase 5: TV pairing (with next week's TV work)

The TV app (ADR: TV WebView first) loads the Funnel link. No typing on the TV:

```text
TV opens Muzic, no session      → shows a 6-digit code (valid 10 minutes) and "muzic link ▸ More ▸ Pair a TV"
Someone opens More ▸ Pair a TV  → types the code on their signed-in phone
Server approves                 → the TV's pending device becomes that person's device; the TV polls and gets its cookie
TV is signed in as that person  → for a year, renewed on use; no picker
```

- Codes: 6 digits, single use, 10 minutes, rate limited (§5.3), shown only on the TV.
- The same flow adds any second device (a laptop browser) without a new invite.
- To verify in the WebView: cookies persist across app restarts and TV reboots (Android `CookieManager`), and
  `Secure` cookies work there.

## 10. Phase 6: admin view (People), owner only

**Build plan:** `sharing-phase-6-admin-view.md`. Where it is more specific than this section, it wins: ranges are
7 / 30 / 90 days (plays are kept 90 days), counts say songs, every language shows together, and there is no
Everyone view and no privacy line (owner, 2026-12-09).

Built later; **the data it needs is collected from Phase 3 on**, so it will show history from the day profiles go
live, not from the day this page is built.

- **People list:** each person, their devices (label, last seen), plays this week, last played song.
- **Person page:** their History (the existing History page, for that person), their favorites, top songs, artists and
  moods over 7 / 30 / 365 days, and the devices with remove.
- **Everyone:** total plays by day, most played songs across the family.
- Lives in More on the phone and in the rail on the web, beside Health; listeners never see it.

**Privacy:** no line in the app says the owner can see people's listening (owner, 2026-12-09: family and close
friends are told in person). Nothing is shared outside the laptop.

## 11. Testing

- Unit (vitest, beside the existing `checkFavoriteWrite` tests): token hashing, invite expiry and single use, session
  lookup, owner-only refusals, per-person isolation (person A's write never changes person B's rows), the v4
  migration on a copy of the real `user.db`.
- Server: every `/api/*` route answers `401` without a session; listener sessions get `403` on owner routes;
  `/api/catalog` answers `304` on a matching `ETag`; compressed size under target.
- Browser (phone-size and desktop): invite → signed in; sign out; a removed device lands on sign-in; Health and mood
  control absent for a listener.
- Real devices before Phase 4 ends: a family phone on mobile data, the owner's phone, the laptop. TV in Phase 5.

## 12. Risks

| Risk | Impact | Mitigation |
| ---- | ------ | ---------- |
| A forwarded invite link | The wrong person signs in | Single use, 7 days, People shows every device, one-tap remove |
| Funnel bandwidth limits | Slow or cut-off app | §5.1: compression, `304`s, small personal poll |
| Laptop off or offline | Muzic down for everyone | Accepted; start-up service brings it back fast |
| Scanners on the public hostname | Load, log noise | Nothing without a session, rate limits, no catalog to anonymous visitors |
| `user.db` is now everyone's data | Losing it loses every profile | Local daily backups (14 kept) plus a daily text export pushed to a private git repo (§4.1) |
| Funnel or CLI details change | Setup steps differ | Each Tailscale step is checked against current docs at build time |

## 13. Resolved (user, 2026-12-09)

1. **Plays retention:** 90 days, unchanged.
2. **Backups off the laptop:** a daily text export to a new private git repo (§4.1).
3. **Machine name:** the laptop is renamed in Tailscale before Phase 4.
4. **Invite expiry:** 7 days for everyone.

No open questions remain for Phases 0–4.
