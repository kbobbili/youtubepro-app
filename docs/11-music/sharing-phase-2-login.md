# Muzic Phase 2: people and login

Build plan, 2026-12-09; revised the same day after the owner's answers and a Codex review (§16). Status: **built
2026-12-09 (slices 1–7, §12.1) and switched on the same day** (§11 steps 1–4: the owner's laptop and phone signed in;
nobody else invited until Phase 3). Parent plan: `sharing-and-profiles.md` (§6 is this phase,
§5.3's Phase 2 bullets are in scope). Decision: ADR-032 in `docs/07-decisions.md`.

## 1. Outcome

After this phase, **nobody uses Muzic without being signed in as a named person**, the laptop included. The owner
invites people by name with one-time links, sees every signed-in device, and can remove any device or person.
Health, mood corrections and people management answer only the owner, on the server.

**In scope**

- People, devices, invites (and the pairing-code table, unused until Phase 5).
- Invite links, sessions (server-enforced expiry), removing devices and people. **No sign-out** (owner, 2026-12-09):
  a device stays signed in until the owner removes it or it goes a year unused.
- The owner role, enforced on every route; listener views of `/api/data` without Health data.
- The signed-out and invite screens; the People screen (owner only, hidden like Health).
- A backup that restores cleanly with the new tables (fixes to `user-backup.ts`).
- `pnpm music invite` and `pnpm music people` on the laptop.
- Rate limits on the sign-in endpoints; sign-in events in the log.

**Out of scope (later phases)**

| Later | Phase |
| ----- | ----- |
| Favorites, Recent, plays and Daily Mix per person (all still shared by everyone) | 3 |
| Turning on Funnel; renaming the laptop in Tailscale | 4 |
| TV pairing codes (the table is created now) | 5 |
| Per-person usage, History and favorites in People | 6 |

⚠ **Between Phase 2 and Phase 3, everyone signed in still shares one set of favorites, Recent and History.** Only
the owner should be invited until Phase 3 lands; Funnel stays off, so nobody outside the tailnet can reach Muzic
anyway.

## 2. How it works

### 2.1 The pieces

```text
person ──< device ──── session cookie (on that device's browser; expiry kept on the server)
   │
   └──< invite (one-time link → creates one device)
```

- A **person** is someone the owner named ("Amma", "Ravi"). Role `owner` (exactly one) or `listener`.
- A **device** is one browser on one phone, laptop or TV that signed in. It holds one session.
- An **invite** is a one-time link for a named person. Opening it creates a device for that person.

### 2.2 Inviting someone, end to end

```text
Owner (People ▸ Invite ▸ "Ravi")
   │  POST /api/admin/invites { name: "Ravi" }
   ▼
Server: creates person "Ravi" (invited), invite (token hash, expires in 7 days)
   │  returns https://<host>/i/<token>   ← shown once, with Copy / Share
   ▼
Owner sends it on WhatsApp
   │
   ▼
Ravi's phone: GET /i/<token>      → the normal page (no sign-in happens on GET)
   │  page script: POST /api/auth/redeem { token }
   ▼
Server: checks the invite (exists, unused, not expired, not revoked, person not removed)
   │  creates device, marks invite used, sets mz_session cookie
   ▼
Page: replaces the URL with / (the token leaves history), loads Muzic as Ravi
```

**Why redemption is a POST from the page, not the GET:** WhatsApp, iMessage and email scanners fetch links to build
previews. If the GET signed in, the preview robot would use up the single-use link before Ravi tapped it. Robots
fetch the page but do not run its script.

### 2.3 Every request

```text
request
  │ security headers (Phase 1)
  ├─ public route? (page shell, /i/<token>, manifest, icons, POST /api/auth/redeem) ──► answer
  │
  │ cookie mz_session → hash → device (cache 60 s) → person
  ├─ none, unknown, removed device or removed person ──► 401 (page shows the signed-out screen)
  │
  ├─ owner-only route and person is a listener ──► 403
  │
  └─ existing handlers (writes still need JSON + an allowed Origin) ──► answer
```

The page itself (`/`) stays public: it is the app's code, not data. Every bit of data comes from `/api/*`, and those
answer only signed-in people.

## 3. Data model (`user.db` migration v4)

Appended to `USER_MIGRATIONS` (append-only; never edit a shipped entry). Phase 3's `person_id` columns on favorites,
Recent, plays and Daily Mix are **not** part of this migration.

```sql
CREATE TABLE people (
  person_id   TEXT PRIMARY KEY,                 -- random UUID
  name        TEXT NOT NULL,                    -- what the owner typed, 1–40 characters
  role        TEXT NOT NULL CHECK (role IN ('owner', 'listener')),
  created_at  TEXT NOT NULL,
  removed_at  TEXT                              -- set: signed out everywhere, data kept
);
CREATE UNIQUE INDEX people_one_owner ON people (role) WHERE role = 'owner' AND removed_at IS NULL;

CREATE TABLE devices (
  device_id     TEXT PRIMARY KEY,               -- random UUID
  person_id     TEXT NOT NULL REFERENCES people (person_id),
  token_hash    TEXT NOT NULL UNIQUE,           -- SHA-256 (hex) of the session token; 'signed-out:<device_id>' after a restore
  label         TEXT NOT NULL,                  -- "Android · Chrome", from the User-Agent; owner can rename
  created_via   TEXT NOT NULL CHECK (created_via IN ('invite', 'pair')),
  created_at    TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,                  -- activity: updated at most every 5 minutes
  renewed_at    TEXT NOT NULL,                  -- when the session was last extended (at most once a day)
  expires_at    TEXT NOT NULL,                  -- renewed_at + 365 days; enforced by the server
  removed_at    TEXT
);
CREATE INDEX devices_person ON devices (person_id);

CREATE TABLE invites (
  invite_id     TEXT PRIMARY KEY,               -- random UUID (People refers to it; never the token)
  token_hash    TEXT NOT NULL UNIQUE,
  person_id     TEXT NOT NULL REFERENCES people (person_id),
  created_at    TEXT NOT NULL,
  expires_at    TEXT NOT NULL,                  -- created_at + 7 days
  used_at       TEXT,
  used_device   TEXT REFERENCES devices (device_id),
  revoked_at    TEXT
);
CREATE INDEX invites_person ON invites (person_id);

-- Phase 5 (TV pairing). Created now so the backup's secret list and the schema settle once.
CREATE TABLE pair_codes (
  code_hash      TEXT PRIMARY KEY,              -- SHA-256 of the 6-digit code + a server secret
  pending_hash   TEXT NOT NULL UNIQUE,          -- hash of the token the waiting TV polls with
  created_at     TEXT NOT NULL,
  expires_at     TEXT NOT NULL,                 -- 10 minutes
  approved_by    TEXT REFERENCES devices (device_id),
  device_id      TEXT REFERENCES devices (device_id)
);
```

**Rules the store enforces**

- At most one owner who is not removed (the partial unique index).
- The owner cannot be removed, and the owner's last device cannot be removed from the People screen (so the owner
  cannot lock themselves out from the app; the CLI recovery in §8 still works).
- Removing a person sets `removed_at` on the person, all their devices and their open invites in one transaction.
- Housekeeping at start and daily: delete invites expired or used more than 30 days ago; delete pair codes past
  expiry. Devices and people are never deleted in this phase (Phase 6 decides deletion of a person's data).

**Backup (fixed in slice 1; Codex review §16.1):** today's exporter would break a v4 restore in two ways. It writes
`''` for every device's token hash, which the `UNIQUE` constraint rejects as soon as there are two devices; and it
leaves out the *schemas* of `invites` and `pair_codes` while keeping `schema_version = 4`, so a restored database
starts without those tables and the migration never recreates them. The fix:

- `schema.sql` keeps **every** table and index, the secret tables included; only their **rows** are left out.
- `devices.token_hash` is exported as `'signed-out:' || device_id`: unique, stable from day to day (no git churn),
  and never equal to a SHA-256 hex hash, so no session can match it.
- `pnpm music backup-restore` then marks every device not already removed as removed (`removed_at` = the restore
  time) in the same step, so People shows them as signed out rather than as live devices that can never connect.
- People and device labels survive a restore; every device is signed out; the owner signs back in with
  `pnpm music invite --owner` (§8).
- **Required test:** a v4 database with an owner, a listener, three devices and open invites → export → restore →
  open with the store (as service start does) → all four tables present, devices removed → `invite --owner` →
  redeem → signed in.

## 4. Tokens and the session cookie

| Secret | Form | Stored as | Lives |
| ------ | ---- | --------- | ----- |
| Invite token | 32 random bytes, base64url (43 characters), in the link path `/i/<token>` | SHA-256 hex | 7 days, one use |
| Session token | 32 random bytes, base64url | SHA-256 hex in `devices.token_hash` | 1 year, renewed |
| Pair code (Phase 5) | 6 digits | SHA-256 of code + server secret | 10 minutes, one use |

- Lookup is by hash, so no secret is ever compared or stored in the clear; a copy of `user.db` cannot sign anyone in.
- Tokens never appear in logs. A log line names the invite or device by its ID.
- **Cookie:** `mz_session=<token>; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=31536000`.
- **Expiry is the server's, not the browser's** (Codex review §16.3). Each device row has `expires_at`; a request
  whose device is past it gets `401`, whatever the browser still holds, so a copied cookie cannot be replayed after
  a year.
- **Renewal is tracked apart from activity.** On a signed-in request, if `renewed_at` is more than a day old, the
  server sets `renewed_at = now`, `expires_at = now + 365 days` and sends the cookie again with a fresh `Max-Age`.
  `last_seen_at` (activity, every 5 minutes) plays no part. So a device used at least once a year never expires, and
  one left unused lapses a year after its last renewal.
  - `Secure` works on `https://…ts.net` and on `http://localhost` (Chrome, Edge and Firefox treat localhost as
    secure). **Check both in slice 3**; the laptop uses `http://localhost:4173`.
  - `SameSite=Lax` plus the Origin allowlist on writes means another site cannot post as a signed-in person.
- **Session cache:** token hash → `{ device, person }` in memory for 60 s, so the poll does not read the database on
  every request. Removing a device or person clears it at once (not after 60 s).
- **Invite link host:** `MUSIC_DASHBOARD_ORIGIN` from `.env` when set (the tailnet, later the Funnel hostname),
  else `http://localhost:4173`. After the Phase 4 rename the origin changes and old unused links stop working; that is
  acceptable (7-day links).

## 5. Endpoints

### 5.1 Public (no session)

| Route | Does | Answers |
| ----- | ---- | ------- |
| `GET /` | The page | HTML (as today) |
| `GET /i/<token>` | The same page; its script redeems the token | HTML, `Cache-Control: no-store`, `X-Robots-Tag: noindex` |
| `GET /manifest.webmanifest`, `/icons/*`, `/favicon.ico` | Install files | As today |
| `POST /api/auth/redeem` `{ token }` | Signs this browser in | `200 { person: { name, role } }` + cookie; `410 { error: "expired" }` for a used, expired, revoked or unknown token (one answer for all, so it reveals nothing); `429` when rate-limited |

### 5.2 Signed in (any person)

There is no sign-out endpoint (owner, 2026-12-09): a device leaves only when the owner removes it (§5.3) or its
session expires.

| Route | Does | Answers |
| ----- | ---- | ------- |
| `GET /api/me` | Who am I | `{ person: { id, name, role }, device: { id, label } }` |
| `GET /api/data` | As today; listeners get the listener view (§6) | As today |
| `/api/favorites`, `/api/recent`, `/api/plays` | As today (shared until Phase 3) | As today |
| `GET /api/film` | TMDB synopsis | As today |

### 5.3 Owner only (`403` for listeners)

| Route | Does |
| ----- | ---- |
| `POST`/`DELETE /api/mood` | Mood corrections (as today) |
| `GET /api/admin/people` | People with devices (id, label, created, last seen, how made) and open invites (id, created, expires) |
| `POST /api/admin/invites` `{ name }` or `{ personId }` | New person + invite, or a new invite for an existing person (another device). Returns `{ inviteId, link, expiresAt }`; the link is shown once and never again |
| `POST /api/admin/invites/<id>/revoke` | Revokes an unused invite |
| `POST /api/admin/devices/<id>/remove` | Signs that device out (refused for the owner's last device) |
| `POST /api/admin/devices/<id>/rename` `{ label }` | Renames a device ("Amma's phone") |
| `POST /api/admin/people/<id>/rename` `{ name }` | Renames a person |
| `POST /api/admin/people/<id>/remove` | Removes a listener: all devices signed out, open invites revoked |

All `POST`s keep the existing write checks: JSON content type, an Origin on the allowlist, the body size cap.

### 5.4 Validation

- Names: trimmed, 1–40 characters, no control characters; duplicates allowed (two "Ravi"s are the owner's choice).
- Labels: 1–40 characters.
- IDs in paths must be UUIDs; unknown IDs → `404`.

## 6. Owner-only, on the server

### 6.1 The listener view of `/api/data`

For listeners the server removes, before sending:

| Field | Why |
| ----- | --- |
| `health` (weekly runs, mirror) | Health page |
| `quota` | Health page; YouTube budget |
| `problems` | Pipeline problems list |
| `languages[].health` | Health per language (history, tags, corrections) |
| `server` | Health's Server card |

- The catalog version (`etag`) is computed **after** removing them, per role, so a listener's `?have=` never matches
  the owner's copy and the 17 KB poll keeps working for both.
- A test asserts the listener view contains none of these keys, at any depth that Health reads.
- Mood corrections still apply to everyone's moods (as today); only changing them is owner-only.

### 6.2 What the page hides for listeners

- The **Health** link at the bottom of Charts; the `#…/health` route falls back to Home.
- The mood choices in a song's **⋯** menu (`moodMenuHtml`); the song's corrected mood still shows.
- **People**: its Charts link, rail item and More item.

Hiding is for tidiness; §6.1 and §5.3 are the protection.

## 7. Screens

**These designs need the owner's approval before slice 6 is built** (owner preference: propose UI first). Sketches
below follow the house rules: no explainer text, no page titles, say each fact once, the box pattern of
`dashboard-list-box.md`, back as the round ‹ in the first box title.

### 7.1 Signed out (proposal)

Shown whenever `/api/data` or `/api/me` answers `401`: on first visit, after the owner removes the device (mid-use
too: playback stops, the queue is kept on the device), and after a year unused.

```text
┌──────────────────────────────┐
│                              │
│          ( Muzic badge )     │
│             Muzic            │
│                              │
│   Ask for an invite link.    │   ← the one line (approved by the owner, 2026-12-09)
│                              │
└──────────────────────────────┘
```

- Centered, the same background glow as Home, works at phone and laptop sizes.
- No form, no button: there is nothing a visitor can do without a link.

### 7.2 Opening an invite link (proposal)

- While redeeming: the badge and name with a small spinner, no text.
- Success: straight into Home, signed in. A toast "Signed in as Ravi" (toasts already exist) confirms who they are.
- Failure (`410`): the signed-out screen with the line "This link has expired. Ask for a new one."
- A browser already signed in opening a new invite: it signs in as the invite's person (the old device on that browser
  is marked removed first). With no sign-out, this is how a shared browser changes person: the owner sends a link.

### 7.3 People (owner only, proposal)

**Where (owner, 2026-12-09):** People is a hidden owner page, like Health. Route `#/people`. For now it is reached
three ways: a **People** link at the bottom of Charts beside Health, an item in the rail under History (web), and an
item in the More sheet after History (phone). **Once Phases 2–6 are built, Health and People both leave the app's
menus and links entirely and are reached only by their URLs** (`#/health`, `#/people`); listed in §12 as the last
step. It is not inside Health, because Phase 6 grows it into the admin view.

```text
┌ People ───────────────────────────────────── [ + Invite ] ┐
│  (you)           Owner     2 devices   now                │
│  Amma                      1 device    12 min ago         │
│  Ravi                      Invited     link expires Dec 16│
└───────────────────────────────────────────────────────────┘
```

- One box, title "People", the Invite button in its header. Each row: name, role (owner only), devices count or
  "Invited", last seen (newest of their devices) or the invite's expiry.
- **Invite:** a small sheet with a name field and Create. Then the link with **Copy** and, on phones, **Share** (the
  system share sheet, so WhatsApp is one tap). The link shows once; closing the sheet forgets it.

```text
┌ ‹  Amma ───────────────────────────────── [ New link ] ┐
│  Pixel 8 · Chrome          added Dec 10   seen 12 min ago   [ Remove ] │
│  Living room TV            added Dec 15   seen now          [ Remove ] │
│                                                       [ Remove Amma ]  │
└────────────────────────────────────────────────────────┘
```

- A person's page: their devices (tap a label to rename), Remove per device, **New link** (another device), and
  Remove person (with a confirm). The owner's page has no Remove person and no Remove on the last device.
- Phase 6 adds usage, History and favorites to this page.

### 7.4 No sign-out (owner, 2026-12-09)

The app has **no Sign out** button. Signing out would leave a person stuck at the signed-out screen until the owner
sent a new link, which is the same as the owner removing the device, with more flows to build and test. Instead:

- To take a device off Muzic, the owner removes it in People (immediate, §4).
- To change who a shared browser is signed in as, the owner sends that person a link (§7.2).
- A device unused for a year expires by itself.

## 8. CLI (laptop only)

| Command | Does |
| ------- | ---- |
| `pnpm music invite --owner "<name>"` | First run: creates the owner and prints an invite link. If an owner exists: prints a **new link for the existing owner** (recovery when the owner has lost every device). Never creates a second owner |
| `pnpm music invite --name "<name>"` | A listener invite from the terminal (the People screen does the same) |
| `pnpm music people` | People, roles, devices with last seen, open invites |

The CLI writes `user.db` directly while the service runs (SQLite handles the concurrent write); the server's session
cache does not matter for new invites.

## 9. Rate limits (revised after Codex review §16.4)

Invite tokens are 256-bit, so guessing one is hopeless, and checking a token is one hash and one indexed lookup. So
there is **no global lockout**: a flood of bad tokens from strangers must never stop a valid invite from working.

- **A valid token always signs in**, checked before any penalty, unless its own client is penalised (below).
- **Per-client penalty:** 10 failed redemptions in a minute from one client address → that address gets `429` on
  redeem for 15 minutes. Nobody else is affected.
- **Client address:** through Funnel every request arrives from 127.0.0.1, so the address must come from the header
  Funnel forwards (verify in Phase 4; until then `X-Forwarded-For` if present). **If no forwarded address is
  available, the per-client penalty is off** rather than becoming a lockout for everyone. The address is used only
  for this, **never for trust**.
- **Load protection, not lockout:** request bodies stay capped (existing), redeem bodies are tiny, and failed attempts
  are counted per day. Health's Server card shows "Failed sign-ins today"; amber above 100, so the owner sees an
  attack without anyone being locked out.
- Every `429` and failed redemption is logged with the invite ID when known (never the token).
- **Phase 5 note:** a 6-digit pairing code *can* be guessed, so pairing needs its own design there (attempts counted
  per pending code, and each code dies after 5 wrong tries), not this one.

## 10. Logging

Into the existing daily log: `signin: <person name> on <device label> (device <id>, invite <id>)`, `signin failed:
<reason>`, `invite created / revoked`, `device removed / renamed`, `person removed / renamed`,
`rate limited: redeem`. No tokens, no cookies.

## 11. Switching on without locking anyone out

The deploy changes every device to signed out at once, the owner's included. Order:

1. Deploy (restart the service with `pnpm music prod`).
2. On the laptop: `pnpm music invite --owner "<name>"`; open the printed link in the laptop browser → signed in.
3. People ▸ owner ▸ New link → open on the owner's phone (send to yourself) → signed in.
4. Same for any other owner device (the TV joins in Phase 5).
5. Nobody else is invited until Phase 3 (per-person data) lands.

**Rollback (revised after Codex review §16.2):** older code refuses a `user.db` newer than it knows (`user.db schema v4
is newer than this dashboard (v3)`), so reverting the code alone leaves Muzic down. The procedure:

1. Stop the service (`Stop-ScheduledTask` and stop the process; the watchdog would restart it in 5 minutes).
2. `git revert` the Phase 2 commits.
3. Put back the copy the store made just before migrating (`data/prod/backups/`, taken by `backupBeforeMigration`).
   **Everything written after the deploy is lost:** hearts, Recent and plays from that point on.
4. Start with `pnpm music prod`.

The test for this: open a v3 database with the v4 store (the pre-migration copy appears), then open that copy with
the v3 migrations list and check it works. Rolling back after Phase 3 is the same, with more loss, which is one more
reason to keep the gap between deploy and confidence short.

## 12. Build slices

Each slice: code, tests, `pnpm typecheck`, `pnpm test`, then commit.

| # | Slice | Done when |
| - | ----- | --------- |
| 1 | **Store and backup:** migration v4, `people`/`devices`/`invites` functions (create, redeem, lookup by token hash, renew, expire, remove, rename, list, housekeeping), the one-owner rule; `user-backup.ts` fixes (§3) | Unit tests for every rule in §3, the migration on a copy of the real `user.db`, and the full export → restore → start → owner recovery test with three devices |
| 2 | **Auth core:** token generation and hashing, cookie read/write, session cache with invalidation, `resolveSession(req)`, the request pipeline (§2.3), the public route list | Every `/api/*` route answers `401` without a cookie; with one, as before |
| 3 | **Redeem + me:** endpoints (§5.1–5.2), renewal and server-side expiry, rate limiter, logging, CLI `invite` and `people` | Invite from CLI → redeem in the browser at `localhost` and over `tailscale serve` → signed in; the `Secure` cookie is set in both; replayed link → `410`; expired session → `401` |
| 4 | **Owner rules:** listener view of `/api/data` with per-role etag, `/api/mood` owner-only, admin endpoints (§5.3) | Listener session: no Health keys anywhere, `403` on mood and admin; owner unchanged; listener poll still 17 KB |
| 5 | **Page, signed-out flow:** boot on `401`, signed-out screen, `/i/<token>` redemption with URL cleanup, toasts, hide Health/mood/People for listeners | Browser pass at phone and laptop sizes: first visit, invite, expired link, removal mid-use |
| 6 | **Page, People** (after the owner approves §7.3) | Invite → Copy/Share → redeem on another browser profile → appears in People with its device; rename; remove device; remove person |
| 7 | **Docs and rollback check:** the rollback test (§11); mark progress in `sharing-and-profiles.md` and ADR-032; this file's status | The daily backup in `muzic-backup` has `people.sql`, `devices.sql` with `signed-out:` hashes, schemas for all four tables, no invite or pair-code rows |
| ~~Later~~ | **Dropped** (owner, 2026-12-09): Health and People stay in the rail (after a divider below History) and in More, owner only; the Charts foot links went instead | — |

### 12.1 Progress (2026-12-09)

All seven slices are built, each with its tests, `pnpm typecheck` and `pnpm test` green (42 files, 631 tests after
slice 7). Checked in a browser against a test server on another port (real catalog, a scratch copy of `user.db`), at
laptop (1440×900) and phone (390×844) sizes: signed-out screen, invite from the CLI → redeem → Home, a replayed link,
a listener (no Health, no mood controls, `#/…/health` goes Home), a device removed mid-use (signed out on the next
load), and the People loop (invite → Copy / Share sheet → redeem in another browser profile → listed with its device →
rename → remove device → remove person). The migration ran on a copy of the real `user.db` (hearts and plays kept,
the v3 copy made); the export of that copy has `people.sql`, `devices.sql` with `signed-out:` hashes only, schemas for
all four tables and no invite or pair-code rows. The rollback test (§11) runs the real pre-Phase-2 store from git: it
refuses the v4 file and opens the pre-migration copy with the data as it stood.

Where the build differs from the plan, or a check waits:

- **`tailscale serve` check moved to switch-on** (slice 3): the serve config points at the live service, which keeps
  the old code until §11. The `Secure` cookie was checked on `http://localhost` in Chromium (stored and sent).
- **No `user.db`:** the page still loads but every `/api/` answer is `503` (nobody can sign in); the log says so.
- **A rate-limited redeem** (`429`) shows the expired-link line; the invite is not used up and works again after the
  pause.
- **`pnpm music invite`** prints the link on the public origin (when `MUSIC_DASHBOARD_ORIGIN` is set) and the
  `http://localhost:4173` one for the laptop.
- **No `Referrer-Policy` override on `/i/<token>`:** the existing `strict-origin-when-cross-origin` already strips the
  path, and the page moves to `/` right after redeeming.
- **People:** New link on a person opens the dialog at the link step; Remove person confirms in the same dialog.
  `#/people` and `#/health` work without a language in the URL.

## 13. Tests (in addition to the per-slice ones)

- **Isolation of secrets:** no response body, log line or backup file contains a token or token hash.
- **Replay:** a used invite cannot sign in a second browser; a removed device's cookie gets `401` immediately (not
  after the 60 s cache).
- **Session lifetime** (with a test clock): continuous use for 400 days → still signed in, renewed about daily;
  unused for 366 days → `401`; a cookie replayed after `expires_at` → `401` even though the browser would still send it;
  activity alone (`last_seen_at`) never extends `expires_at`.
- **Owner safety:** no second owner via API or CLI; the owner's last device cannot be removed via API; CLI recovery
  works after all owner devices are removed.
- **Preview robots:** `GET /i/<token>` alone never consumes the invite.
- **CSRF:** a POST with a valid cookie but a foreign Origin is refused (existing check still applies).
- **Rate limit:** the 11th failed redeem in a minute from one address gets `429`; a valid token from another address
  still works during any flood; with no forwarded address, no penalty applies at all.

## 14. Risks

| Risk | Mitigation |
| ---- | ---------- |
| Owner locked out | CLI `invite --owner` always works on the laptop; last owner device protected in the app |
| Link preview robots use up invites | Redeem by script POST, never on GET (§2.2) |
| Forwarded link signs in the wrong person | One use, 7 days, People shows every device, one-tap remove |
| `Secure` cookie refused on `http://localhost` by some browser | Checked in slice 3; if needed, drop `Secure` only for requests whose Host is `localhost`/`127.0.0.1` |
| Shared favorites/History between Phase 2 and 3 | Invite only the owner until Phase 3 |
| Rollback loses data | Only the pre-migration copy can run on old code (§11); writes since the deploy are lost |
| No sign-out on a shared browser | The owner removes the device, or sends the other person a link (§7.4) |
| TV WebView cookie handling | Phase 5 checks it; nothing in Phase 2 depends on the TV |

## 15. Owner answers and open question

| Question | Answer (owner, 2026-12-09) |
| -------- | -------------------------- |
| Where People lives | The owner's page beside Health: rail (after a divider below History) and More, owner only; no Charts links (owner, 2026-12-09, replacing "URL only after Phases 2–6") |
| Sign out | **None** (§7.4) |
| People layout (§7.3) | Canvas for review: "Muzic: People page", https://claude.ai/artifact/6vs9JBwHuHGAycoJULKX9h (laptop and phone: list, a person, invite). **Approved 2026-12-09**, with the box in the app's neutral grey (`--neutral`, as History and Health), title in body text colour |
| Signed-out line (§7.1) | "Ask for an invite link." (approved) |

## 16. Review log

**Codex review, 2026-12-09.** All four findings were checked against the code and accepted:

1. **Backup restore would fail (high).** Blank token hashes violate `UNIQUE` with two or more devices, and the secret
   tables' schemas were dropped while `schema_version` stayed 4. Fixed in §3: all schemas exported, a unique
   `signed-out:<device_id>` placeholder, restore marks devices removed, and a required export → restore → start →
   owner recovery test.
2. **Rollback cannot start (high).** `UserStore.migrate` refuses a newer schema. Fixed in §11: rollback means
   restoring the pre-migration copy, with the loss of later writes stated and tested.
3. **Renewal never fires; expiry not enforced (high).** Renewal keyed on `last_seen_at` (updated every 5 minutes)
   never ran, and only the browser enforced the year. Fixed in §3–§4: `renewed_at` and `expires_at` on the device,
   server-side `401` after expiry, lifetime tests.
4. **Global lockout lets anyone block sign-in (medium).** Fixed in §9: per-client penalties only, no global lockout,
   failed sign-ins counted on Health instead.
