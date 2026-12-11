# Muzic backups to Google Drive: plan

**Status:** proposal, revised 2026-12-10 after two reviews. Owner decisions so far: Google Drive, one copy per file,
about 30 days of history accepted, sign-in secrets may leave the laptop, GitHub `muzic-backup` repo to be deleted.
Nothing is built yet.
**Replaces:** the backup rules in `sharing-and-profiles.md` §4.1, the Backups lines in `listener-data.md`, and the
`data/prod/backups` copies made before catalog migrations.

## 1. The whole policy

Four files in one Drive folder, nothing else:

```text
G:\My Drive\Muzic backups\
  user.db                          daily (each day there are changes)
  user-before-upgrade.db           just before a user.db migration
  mediacenter.db                   after each weekly music run
  mediacenter-before-upgrade.db    just before a catalog migration (pnpm migrate)
```

- Each file is overwritten in place. **Google Drive's version history is the undo.**
- The upgrade copies are separate files so a rollback point never depends on version history. At startup the server
  makes the pre-migration copy and then, seconds later, the daily copy. If both went to one file, Drive could merge
  the two uploads, and the pre-migration state might never reach Drive.
- The live databases never sit in the Drive folder. Only finished, checked copies go there.
- `mediacenter.db` holds sports state as well as the music catalog, so sports data is copied weekly too. Sports has no
  separate backup and needs none: it can be fetched again.
- Sign-in secrets are copied like everything else (owner, 2026-12-10: not a sensitive app).

## 2. Today, and why change it

**What runs today (checked in the code, 2026-12-10):**

| Copy | When | Where | Kept |
|---|---|---|---|
| `user.db` (`VACUUM INTO`, no integrity check) | At server start, then before the first change of each day | `data/prod/backups/user-<date>.db` | Newest 14 |
| `user.db` text export, secrets left out | Once a day, by the server | GitHub `muzic-backup` | Forever (git history) |
| `user.db` before a migration | Each user.db migration | `data/prod/backups/user-v<N>-*.db` | Forever |
| `mediacenter.db` before a migration (integrity and foreign keys checked) | Each `pnpm migrate` | `data/prod/backups/` | Forever (9 files, 926 MB) |
| `mediacenter.db` regular copy | Never | n/a | n/a |

So listener data is already copied daily, on the laptop and off it. The catalog is not, although losing it means
redoing the backfill: days of YouTube quota and about $20–30 per language in Claude tagging (`plan.md` §5). The weekly
job only adds new films and songs and refreshes view counts; it builds on the stored catalog and can't recreate it.
The rest also grew piece by piece: personal data in 5 places, 4 retention rules, 3 triggers, a growing pile of
pre-migration copies, and a weekly job that was never registered.

Options considered and not chosen:

| Option | Why not |
|---|---|
| Move to Railway (managed hosting, backups built in) | Moves hosting, jobs and sharing; monthly bill. Only worth it if the laptop being off matters |
| Litestream to Cloudflare R2 (real-time, rewind to any moment) | New account, bucket, token and Windows service: more than a family app needs |
| Hand-built dated folders with retention | Code and rules to maintain |
| Keep the GitHub text export | `user.db` only, keeps deleted rows forever, restores by rebuilding from text |
| rclone to Drive instead of the Drive app | Another tool, an expiring sign-in token, another scheduled task; one-way upload matters little when the Drive folder holds only copies |
| OneDrive | Not installed (only an empty leftover folder). Google Drive is installed and running at `G:\My Drive` |

## 3. When each copy is made

| File | Trigger | Run by |
|---|---|---|
| `user.db` | Before the first change of a day. **Changed:** the day counts as done only after a successful copy. A failed copy is retried on a later write, at most every 10 minutes. Today the day is marked done *before* the copy (`user-store.ts`, `backup()`), so one failure, e.g. Drive not yet mounted after a reboot, skips the whole day | Muzic server |
| `user-before-upgrade.db` | Before a user.db migration, when the server starts | Muzic server |
| `mediacenter.db` | At the end of each weekly run, including one stopped by budget or quota | `pnpm music weekly` |
| `mediacenter-before-upgrade.db` | Before a catalog migration | `pnpm migrate` |

**Pre-migration copies are mandatory in production.** If the Drive folder is unset or missing, or the copy fails
its check, the migration does not run. Ordinary daily and weekly copies never block anything: a failure is logged
and shown on Health. In practice: if `pnpm music prod` brings a user.db migration while Drive is unavailable, the
server starts without the user store (as it does today when the store won't open), logs why and shows it on Health.
Fix Drive and run `pnpm music prod` again.

**Explicit exemptions:** tests (no backup folder) and the dev server (`pnpm music dev`, port 4174), which keeps its
no backups at all (its `user.db` is a throwaway copy of production's; owner, 2026-12-10) and never writes to Drive.

## 4. How a copy is made

```text
VACUUM INTO → data/<name>.<pid>.tmp   (local disk, outside Drive)
      │
      ▼
verifyIntegrity ── fails → keep the existing Drive copy, log it, show on Health
      │ ok
      ▼
replace G:\My Drive\Muzic backups\<name>   (method chosen by the test in §8 step 2)
```

1. **`VACUUM INTO` a temporary file in `data/`**, named with the process id. It's consistent while the server or a
   job is writing, which is what every copy uses today. It's built outside Drive because `VACUUM INTO` refuses to
   overwrite an existing file, and `G:\My Drive` is a streamed virtual drive where SQLite shouldn't do its work.
2. **Check it with the existing `verifyIntegrity`** (`store.ts`: `integrity_check` plus `foreign_key_check`), the
   function the catalog's pre-migration copy already uses. One definition of "a good copy" for all four files. This
   is new for `user.db`, whose copies are unchecked today.
3. **Replace the Drive file.** Two candidates, chosen by the test in §8 step 2:
   - **A:** copy to `<name>.partial`, then rename over `<name>`. Drive never sees a half-written file, but Drive may
     treat the rename as delete-and-create, which would lose the version history.
   - **B:** copy straight over `<name>`. This keeps one Drive file. Drive uploads after the file is closed, and the
     local copy takes moments, so a half-upload is unlikely.
4. **Delete the temporary file.** At startup, the server and the weekly job also delete any `data/*.tmp` copies left
   by a crash, so a crash never leaves 160 MB files behind.

**Where:** `MUSIC_BACKUP_DIR` in `.env` = `G:\My Drive\Muzic backups`.

## 5. Restoring

### Two different jobs

| Job | When | What it takes |
|---|---|---|
| **Recover lost data** into the current version | A bug or a mistake wiped favorites; the laptop died | Restore the right version of the file, keep the current code |
| **Roll back a bad upgrade** | A new version broke the data or won't run | Restore `*-before-upgrade.db` **and** check out the previous app version. The user store migrates automatically on open, so restarting the same faulty code would only repeat the bad upgrade. The catalog refuses an outdated schema, so it needs matching code too |

Either way, verify afterwards: the server starts, Health is clean, and one listener journey works (Home loads,
favorites show, a song plays and appears in History).

**Getting the file:** for the latest copy, use the file in `G:\My Drive\Muzic backups`. For an older version, use
drive.google.com → the file → Manage versions → download. After a laptop loss, download from the web, or install
Drive on the new machine.

### `pnpm music restore user|catalog --file <path>`

A command, because a hand-made restore can corrupt the database (leftover `-wal`/`-shm` side files) or race a writer.

1. **Exclusive access for the whole operation.** The command creates `data/restore.lock`. While it exists, every
   opener refuses to start: the Muzic server, CLI commands that write `user.db` (`invite`, `people`, …), music jobs
   (`music.lock`) and engine jobs and migrations (engine lock). The command stops the dashboard service and its
   watchdog task, then holds the engine and music locks until it finishes. Checking that nothing is running isn't
   enough, because a job could start afterwards.
2. **Validate the incoming file before touching anything:** `verifyIntegrity`; the right kind of database (`user.db`
   has its `meta` table and the people tables; `mediacenter.db` has the engine schema); a schema version this code
   can open. For a rollback, the version must match the code checked out.
3. **Keep the current database:** `VACUUM INTO data/<name>.before-restore.db`. That's a consistent snapshot that
   includes changes still in the WAL, not a raw file copy.
4. **Swap:** delete the current `-wal` and `-shm` files, then move the restored file into place.
5. **If the swap fails partway**, put the before-restore snapshot back and report it. Nothing is left half-restored.
6. **Verify:** open the database with the app's own code, run `verifyIntegrity`, and compare key table counts with
   the incoming file. Then remove `restore.lock`, restart the service, and do the listener journey above. Row counts
   alone are not proof.

**Sign-in after a restore:** sessions return to the snapshot's state. Devices added after the snapshot are gone (sign
in again with a new invite), and access revoked after the snapshot comes back (revoke it again). Today's
`pnpm music backup-restore` is different: it rebuilds from the GitHub export, which leaves sign-in hashes out, so it
signs everyone out. That command goes away with the export (§6).

**Restore needs the internet** for older versions and after a laptop loss. Today a bad upgrade can be undone from
local copies. That's a deliberate trade (§10).

## 6. What is removed

Nothing below is removed until §8 step 8 has passed. Until then the old copies and the GitHub export keep running
alongside the Drive copies.

- `data/prod/backups/` entirely: the 14 daily `user-<date>.db`, the `user-v<N>-*.db` copies and the 9 catalog copies
  (926 MB). (Already done 2026-12-10, by the owner's choice, ahead of the Drive copies; `data/dev/backups` removed
  too.)
- The 14-copy daily rotation in `UserStore.backup()`. It becomes the single Drive copy.
- The GitHub export: `user-backup.ts` (`backupToGit`, export and restore-from-export), `pnpm music backup`,
  `pnpm music backup-restore`, the server's hourly backup check, and `MUSIC_BACKUP_REPO`.
- The `kbobbili/muzic-backup` repo and its local clone `../muzic-backup`: **deleted** (owner, 2026-12-10). This
  can't be undone, so it's the very last step.
- The rule that sign-in secrets never leave the laptop.

## 7. Health

The existing Server card's backup line becomes two lines. Each shows the time of the last good copy.

- **User data:** amber only when the last attempt failed, or when changes made more than 24 hours ago are still
  uncopied. A quiet day with nobody listening, and so nothing to copy, is not a warning.
- **Catalog:** amber when the last weekly run's copy failed, or when there's been no good copy in 8 days (a missed
  weekly run).

Status lives in a small JSON file in `data/state`, written by whichever process made the copy. This is the same pattern
as today's backup status. Health can't see whether Drive itself is syncing.

## 8. Build steps

1. ✓ **Prerequisite:** Google Drive for desktop is installed and running at `G:\My Drive` (seen 2026-12-10). The
   build creates `Muzic backups` and sets `MUSIC_BACKUP_DIR`.
2. **Test Drive's version history first**, before writing the feature. The whole undo story depends on it. With a
   scratch SQLite file and each replacement method (§4 step 3, A and B), write five distinguishable versions,
   including two within a few seconds (as at a startup with a migration). Then, **on drive.google.com**, open Manage
   versions, download two earlier versions and open each with SQLite. Pick the method that keeps every version. If
   neither does, stop and revisit the plan (dated files would be the fallback).
3. **Register the weekly job** (`scripts/register-music-task.ps1`, Sunday 23:00) and check that it appears in Task
   Scheduler. Without it the catalog copy never happens and view history never grows.
4. **One shared copy function** (§4) used by all four triggers. Tests: copying while another connection writes; a copy
   that fails the check keeps the old one; a missing folder is reported, not thrown; leftover `.tmp` files are cleaned
   up; the daily trigger retries after a failure and marks the day done only on success.
5. **Wire the triggers** (§3), including the rule that a pre-migration copy is mandatory. The old copies and the GitHub
   export keep running for now.
6. **`pnpm music restore`** (§5) and the `restore.lock` checks in every opener. Tests: a restore refuses while the
   server or a job runs; a job can't start during a restore; a wrong-type, corrupt or too-new file is refused; a failed
   swap puts the original back; the WAL contents of the replaced database are in its before-restore snapshot.
7. **Health lines** (§7).
8. **Prove it end to end**, by hand: let real copies run for a few days, including one weekly run. Then download an
   earlier version of each file from drive.google.com and restore it with the command into a scratch copy of `data/`.
   Check startup and the listener journey there, and roll back one test migration (old code + before-upgrade copy).
   Only then remove what §6 lists, and delete the GitHub repo last.
9. **Deploy:** `pnpm music prod`, at a quiet time (it interrupts listeners).
10. **Docs:** add an ADR to `docs/07-decisions.md`; replace `sharing-and-profiles.md` §4.1 with a pointer here; update
    the Backups lines in `listener-data.md` and the user guide.

## 9. Decided, and still open

- **How far back you can go (decided: accept).** Google says older versions of uploaded files **may be deleted after
  30 days or after 100 newer versions** ([Google Drive Help](https://support.google.com/drive/answer/2409045)). That's
  an upper bound, not a guarantee of a month. A daily file stays well under 100 versions, so about 30 days is the
  working limit. A mistake noticed later can't be undone, unless that version was marked **Keep forever** in Manage
  versions.
- **GitHub repo (decided: delete),** after step 8.
- **Replacement method (open):** settled by the test in §8 step 2.
- **Drive space (to watch):** roughly 1–3 GB. The 160 MB catalog has about 5 weekly versions a month, plus a
  160 MB version for each catalog migration (heavy-development weeks have had several), plus small `user.db`
  versions. That fits in the free 15 GB, which Gmail shares. Check after a month.

## 10. Risks and accepted trades

| Risk | Effect | Handling |
|---|---|---|
| Drive version history behaves differently than expected | Undo doesn't work | Tested before building (§8 step 2) and proven end to end (step 8) |
| Drive not mounted yet after a reboot | First copy attempts fail | Retried, never counted as done; a pending migration is refused (§3) |
| Drive app signed out or paused | Copies are written but never uploaded | Health can't see it; glance at the Drive tray icon now and then |
| A copy taken after a silent bug | Drive's newest version holds wrong but valid data | Earlier versions; the check catches corruption, not wrong data |
| Weekly job not running | No catalog copy, view history stalls | Health amber after 8 days |
| **Accepted:** restore needs the internet | Can't undo while offline | Rare for a home laptop; the live data stays untouched |
| **Accepted:** about 30 days of history | Older mistakes can't be undone | Keep forever, by hand, when it matters |
| **Accepted:** laptop off for long periods | No copies while off | Nothing changes while it's off either |
