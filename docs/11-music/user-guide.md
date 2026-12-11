# Muzic: running the dev server and redeploying production

Each mode is one command. **`pnpm music dev`** is a safe sandbox; **`pnpm music prod`** restarts the real server so it
picks up the current code. Background: `sharing-and-profiles.md` §4.

## Dev vs prod

| | Dev | Prod |
| - | --- | ---- |
| Command | `pnpm music dev` | `pnpm music prod` |
| Laptop address | `http://localhost:4174` | `http://localhost:4173` |
| Phone address | `https://<machine>.<tailnet>.ts.net:8443` | same name, port 443 |
| Data | Its own copy, `data/dev/user.db` | The real `data/prod/user.db` |
| Code changes | Server restarts by itself; page edits show on a reload | Picked up only when you run `prod` |
| Who's affected | Only you | Everyone listening gets interrupted |

Because the two use different cookies, a browser can stay signed in to both.

## Develop

```powershell
pnpm music dev
```

It runs in that terminal; Ctrl+C stops it. Useful flags:

- `--invite owner` prints a sign-in link for dev. Needed the first time, because the dev copy signs every device out.
- `--invite "Ravi"` creates a dev test listener, handy for checking per-person behaviour.
- `--fresh` copies production's `user.db` again, so you test against real current data.
- `--local` prints the link as a `localhost` address instead of the tailnet one.

To use dev on a phone, `tailscale serve` must be set up once. If port 8443 doesn't load on the phone, run:

```powershell
tailscale serve --bg --https=8443 4174
```

## Redeploy prod

```powershell
pnpm music prod
```

What happens:

1. It stops the running server.
2. Task Scheduler starts the service again, so it doesn't depend on your terminal staying open.
3. It shows the live log. Ctrl+C stops showing the log; the server keeps running.

Add `--no-follow` to restart without watching the log.

> ⚠ **Prod serves whatever files are on disk, not what's committed.** Any uncommitted edits (including
> `dashboard.html`) go live at the restart, so commit them, or at least check them on dev, before redeploying.

If a restart applies a `user.db` migration, the server first copies the old file to
`data/prod/backups/user-v<n>-<time>.db`. Read that phase's deploy section before redeploying (for example
`sharing-phase-3-per-person.md` §10).

## The loop

```text
edit → pnpm music dev → check on laptop + phone → commit → pnpm music prod
```

Never start a second server on 4173 by hand. Both `dev` and the bare `dashboard-serve` refuse that port anyway, and the
watchdog restarts prod within 5 minutes if it ever crashes.
