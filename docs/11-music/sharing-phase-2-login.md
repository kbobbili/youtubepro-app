# Muzic Phase 2: people and login

Build plan, 2026-12-09. Status: **planned, not started.** Parent plan: `sharing-and-profiles.md` (§6 is this phase,
§5.3's Phase 2 bullets are in scope). Decision: ADR-032 in `docs/07-decisions.md`.

## 1. Outcome

After this phase, **nobody uses Muzic without being signed in as a named person**, the laptop included. The owner
invites people by name with one-time links, sees every signed-in device, and can remove any device or person.
Health, mood corrections and people management answer only the owner, on the server.

**In scope**

- People, devices, invites (and the pairing-code table, unused until Phase 5).
- Invite links, sessions, sign-out, removing devices and people.
- The owner role, enforced on every route; listener views of `/api/data` without Health data.
- The signed-out and invite screens; the People screen (owner only).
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
person ──< device ──── session cookie (on that device's browser)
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
  token_hash    TEXT NOT NULL UNIQUE,           -- SHA-256 (hex) of the session token
  label         TEXT NOT NULL,                  -- "Android · Chrome", from the User-Agent; owner can rename
  created_via   TEXT NOT NULL CHECK (created_via IN ('invite', 'pair')),
  created_at    TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,                  -- updated at most every 5 minutes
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

**Backup:** `user-backup.ts` already skips `invites` and `pair_codes` and blanks `devices.token_hash`. Keep the names
above exactly, and extend the backup test to the real v4 tables. A restore keeps people and device labels but signs
every device out.

## 4. Tokens and the session cookie

| Secret | Form | Stored as | Lives |
| ------ | ---- | --------- | ----- |
| Invite token | 32 random bytes, base64url (43 characters), in the link path `/i/<token>` | SHA-256 hex | 7 days, one use |
| Session token | 32 random bytes, base64url | SHA-256 hex in `devices.token_hash` | 1 year, renewed |
| Pair code (Phase 5) | 6 digits | SHA-256 of code + server secret | 10 minutes, one use |

- Lookup is by hash, so no secret is ever compared or stored in the clear; a copy of `user.db` cannot sign anyone in.
- Tokens never appear in logs. A log line names the invite or device by its ID.
- **Cookie:** `mz_session=<token>; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=31536000`.
  - Renewed (sent again with a fresh `Max-Age`) when the device was last seen more than a day ago, so an active device
    never expires and an unused one lapses after a year.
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

| Route | Does | Answers |
| ----- | ---- | ------- |
| `GET /api/me` | Who am I | `{ person: { id, name, role }, device: { id, label } }` |
| `POST /api/auth/signout` | Ends this device's session | `204`, cookie cleared, device `removed_at` set |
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
- **People** (rail on the web, More on the phone).

Hiding is for tidiness; §6.1 and §5.3 are the protection.

## 7. Screens

**These designs need the owner's approval before slice 6 is built** (owner preference: propose UI first). Sketches
below follow the house rules: no explainer text, no page titles, say each fact once, the box pattern of
`dashboard-list-box.md`, back as the round ‹ in the first box title.

### 7.1 Signed out (proposal)

Shown whenever `/api/data` or `/api/me` answers `401`: on first visit, after sign-out, and after removal (mid-use too:
playback stops, the queue is kept on the device for when they sign back in).

```text
┌──────────────────────────────┐
│                              │
│          ( Muzic badge )     │
│             Muzic            │
│                              │
│   Ask for an invite link.    │   ← the one line (allowed: §6.6 of the parent plan)
│                              │
└──────────────────────────────┘
```

- Centered, the same background glow as Home, works at phone and laptop sizes.
- No form, no button: there is nothing a visitor can do without a link.

### 7.2 Opening an invite link (proposal)

- While redeeming: the badge and name with a small spinner, no text.
- Success: straight into Home, signed in. A toast "Signed in as Ravi" (toasts already exist) confirms who they are.
- Failure (`410`): the signed-out screen with the line "This link has expired. Ask for a new one."
- A browser already signed in opening a new invite: it signs in as the invite's person (the old device session on
  that browser is signed out first). Rare; this keeps one rule.

### 7.3 People (owner only, proposal)

**Where:** a **People** place, owner only: in the rail under History (web) and in the More sheet after History
(phone). Route `#/people`. It is not inside Health, because Phase 6 grows it into the admin view.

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

### 7.4 Sign out

- Web: at the bottom of the rail, under the language switch area: "Sign out" for the signed-in person, with their
  name shown once there.
- Phone: the last item in the More sheet ("Sign out · <your name>").
- Confirm dialog: "Sign out of Muzic on this device?" Sign-out clears this device's saved queue and plays outbox.

## 8. CLI (laptop only)

| Command | Does |
| ------- | ---- |
| `pnpm music invite --owner "<name>"` | First run: creates the owner and prints an invite link. If an owner exists: prints a **new link for the existing owner** (recovery when the owner has lost every device). Never creates a second owner |
| `pnpm music invite --name "<name>"` | A listener invite from the terminal (the People screen does the same) |
| `pnpm music people` | People, roles, devices with last seen, open invites |

The CLI writes `user.db` directly while the service runs (SQLite handles the concurrent write); the server's session
cache does not matter for new invites.

## 9. Rate limits

Invite tokens are 256-bit, so guessing is hopeless; the limits are for noise and for Phase 5's 6-digit codes.

- **Redeem:** a failed redemption counts against the client address and against a global counter. 10 failures a minute
  from one address, or 30 a minute in total → `429` on redeem for 15 minutes (for that address, or for everyone).
  Successful redemptions do not count.
- **Client address:** through Funnel every request arrives from 127.0.0.1. Use the forwarding header Funnel sets
  (to verify in Phase 4; until then `X-Forwarded-For` if present, else the socket address), only for rate limiting,
  **never for trust**.
- Every `429` and every failed redemption is logged with the invite ID when known (never the token).
- Pairing (Phase 5) gets its own, stricter global limit.

## 10. Logging

Into the existing daily log: `signin: <person name> on <device label> (device <id>, invite <id>)`, `signin failed:
<reason>`, `signout`, `invite created / revoked`, `device removed / renamed`, `person removed / renamed`,
`rate limited: redeem`. No tokens, no cookies.

## 11. Switching on without locking anyone out

The deploy changes every device to signed out at once, the owner's included. Order:

1. Deploy (restart the service with `pnpm music dashboard`).
2. On the laptop: `pnpm music invite --owner "<name>"`; open the printed link in the laptop browser → signed in.
3. People ▸ owner ▸ New link → open on the owner's phone (send to yourself) → signed in.
4. Same for any other owner device (the TV joins in Phase 5).
5. Nobody else is invited until Phase 3 (per-person data) lands.

**Rollback:** `git revert` the Phase 2 commits and restart. The v4 tables stay (migrations are append-only); the older
code ignores them.

## 12. Build slices

Each slice: code, tests, `pnpm typecheck`, `pnpm test`, then commit.

| # | Slice | Done when |
| - | ----- | --------- |
| 1 | **Store:** migration v4, `people`/`devices`/`invites` functions (create, redeem, lookup by token hash, remove, rename, list, housekeeping), the one-owner rule | Unit tests for every rule in §3, including the migration on a copy of the real `user.db` |
| 2 | **Auth core:** token generation and hashing, cookie read/write, session cache with invalidation, `resolveSession(req)`, the request pipeline (§2.3), the public route list | Every `/api/*` route answers `401` without a cookie; with one, as before |
| 3 | **Redeem + me + signout:** endpoints (§5.1–5.2), rate limiter, logging, CLI `invite` and `people` | Invite from CLI → redeem in the browser at `localhost` and over `tailscale serve` → signed in; the `Secure` cookie is set in both; replayed link → `410` |
| 4 | **Owner rules:** listener view of `/api/data` with per-role etag, `/api/mood` owner-only, admin endpoints (§5.3) | Listener session: no Health keys anywhere, `403` on mood and admin; owner unchanged; listener poll still 17 KB |
| 5 | **Page, signed-out flow:** boot on `401`, signed-out screen, `/i/<token>` redemption with URL cleanup, sign-out, toasts, hide Health/mood/People for listeners | Browser pass at phone and laptop sizes: first visit, invite, expired link, sign-out, removal mid-use |
| 6 | **Page, People** (after the owner approves §7.3) | Invite → Copy/Share → redeem on another browser profile → appears in People with its device; rename; remove device; remove person |
| 7 | **Docs and backup:** backup test on real v4 tables; mark progress in `sharing-and-profiles.md` and ADR-032; this file's status | Backup export has `people.sql` and `devices.sql` with blank token hashes, no `invites.sql` or `pair_codes.sql` |

## 13. Tests (in addition to the per-slice ones)

- **Isolation of secrets:** no response body, log line or backup file contains a token or token hash.
- **Replay:** a used invite cannot sign in a second browser; a removed device's cookie gets `401` immediately (not
  after the 60 s cache).
- **Owner safety:** no second owner via API or CLI; the owner's last device cannot be removed via API; CLI recovery
  works after all owner devices are removed.
- **Preview robots:** `GET /i/<token>` alone never consumes the invite.
- **CSRF:** a POST with a valid cookie but a foreign Origin is refused (existing check still applies).
- **Rate limit:** the 11th failed redeem in a minute from one address gets `429`; a valid token from another address
  still works unless the global limit tripped.

## 14. Risks

| Risk | Mitigation |
| ---- | ---------- |
| Owner locked out | CLI `invite --owner` always works on the laptop; last owner device protected in the app |
| Link preview robots use up invites | Redeem by script POST, never on GET (§2.2) |
| Forwarded link signs in the wrong person | One use, 7 days, People shows every device, one-tap remove |
| `Secure` cookie refused on `http://localhost` by some browser | Checked in slice 3; if needed, drop `Secure` only for requests whose Host is `localhost`/`127.0.0.1` |
| Shared favorites/History between Phase 2 and 3 | Invite only the owner until Phase 3 |
| TV WebView cookie handling | Phase 5 checks it; nothing in Phase 2 depends on the TV |

## 15. Questions for the owner (before slices 5–6)

1. **People screen (§7.3):** approve the layout and its place (rail under History / More after History)?
2. **Sign-out placement (§7.4):** rail bottom on the web and last item in More on the phone?
3. **Signed-out line (§7.1):** "Ask for an invite link." or other wording?
