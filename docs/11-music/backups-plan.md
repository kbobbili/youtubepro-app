# Muzic backups to Google Drive: plan

**Status:** proposal, revised 2026-12-10 after two reviews and 2026-12-11 after four more (daily trigger, temp-file
cleanup, status files, a large-file Drive test, restore versions). The restore command was then cut back to a simple
one (owner, 2026-12-11: a family app; failures are fixed by hand). A multi-app version (a registry of databases for
4–5 apps) was drafted the same day and dropped: **sports becomes a section of Muzic, not a separate app** (owner,
2026-12-11), so Muzic stays the only app and its two databases stay the whole list. Owner decisions so far: Google
Drive, one copy per file, about 30 days of history accepted, sign-in secrets may leave the laptop, GitHub
`muzic-backup` repo to be deleted. Owner, 2026-12-11: the Drive version-history test (§8 step 2, details in §8.1) is
approved and runs before any feature code; the restore command takes `user` or `mediacenter`; registering the weekly
music job waits until these backups are live (§8 step 8). The Drive test passed on 2026-12-11 (§9): method B. No
feature code is built yet.
**Replaces:** the backup rules in `sharing-and-profiles.md` §4.1, the Backups lines in `listener-data.md`, and the
`data/prod/backups` copies made before catalog migrations.

## 1. The whole policy

Four files in one Drive folder: two rolling copies and the latest upgrade copy of each database:

```text
G:\My Drive\kapps\backup\
  user.db             daily (each day there are changes)
  mediacenter.db      after each weekly music run
  user-v5.db          user.db at schema v5, saved just before it was upgraded to v6
  mediacenter-v7.db   mediacenter.db at schema v7, saved just before pnpm migrate upgraded it to v8
```

- The two rolling files are overwritten in place. **Google Drive's version history is their undo** (about 30 days).
- **Upgrade copies are named by the schema version they hold** (owner, 2026-12-11), so each upgrade makes a new file
  instead of a new version of one file. **Only the newest is kept per database** (owner, 2026-12-11): once
  `mediacenter-v8.db` is written and checked, `mediacenter-v7.db` is deleted (it sits in Drive's trash for 30 days). A
  current Drive file isn't subject to the 30-day version limit, so the latest upgrade copy stays until the next
  upgrade. The name also says which app version can open it, which a rollback needs (§5): the code from just before
  the upgrade to v<N+1>. Today production is at `user.db` v5 and `mediacenter.db` v7.
- If a migration is retried (the first attempt failed and was rolled back), the same name is written again: the
  database is still at that version, so the newer copy replaces the older one.
- Separate files also mean a rollback point never depends on version history. At startup the server makes the
  pre-migration copy and then, minutes later, the daily copy (§3). If both went to one file, Drive could merge the two
  uploads, and the pre-migration state might never reach Drive.
- The live databases never sit in the Drive folder. Only finished, checked copies go there.
- `mediacenter.db` holds sports state as well as the music catalog, so sports data is copied weekly too. Sports has no
  separate backup and needs none: it can be fetched again. This stays true when Muzic gets its sports section: the
  section reads the same database, and anything new it stores there (shared settings such as which leagues to follow)
  is covered by the same weekly copy. Per-person data, such as each person's favorite teams, belongs in `user.db`,
  which is copied nightly.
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
| `user.db` | **Nightly, after 03:00** (owner, 2026-12-11: one copy a night at a fixed time). Built on the server's existing check, which runs 5 minutes after start and then hourly (it pushes today's GitHub export): at each run, copy when the database has changed since the last good copy **and** that copy is older than the most recent 03:00. That one rule gives the nightly copy, catch-up after sleep or a restart, and retry after a failure; no separate 03:00 timer, which Node may not fire reliably after the laptop sleeps. Most runs do nothing: they read two modified times. "Changed" is read from the modified times of `user.db` and its `-wal`, so it covers every writer (the CLI commands too) and survives restarts with no extra state. A restart can bump the modified time with no new data (SQLite folds the WAL back in on close), which costs at most one extra copy | Muzic server |
| `user-v<N>.db` | Before a user.db migration from v<N>, when the server starts | Muzic server |
| `mediacenter.db` | At the end of each weekly run, including one stopped by budget or quota | `pnpm music weekly` |
| `mediacenter-v<N>.db` | Before a catalog migration from v<N> | `pnpm migrate` |

**Why nightly, not "before the first change of a day"** (today's rule, and this plan's first draft): that rule saves
the state as it was *before* today's changes, so Monday evening's favorites wait for the next write, which may be days
later. Today the GitHub export covers that gap, and §6 removes it. With a nightly copy, a day's changes reach Drive
that night even if nobody uses the app again, and Drive gets at most one version a day, well under its 100-version
limit. It also fixes today's bug where the day is marked done *before* the copy (`user-store.ts`, `backup()`), so one
failure skipped the whole day: here a copy counts only once it has succeeded.

**Pre-migration copies are mandatory in production.** If the Drive folder is unset or
missing, or the copy fails its check, the migration does not run. Ordinary daily and weekly copies never block
anything: a failure is logged and shown on Health. In practice: if `pnpm music prod` brings a user.db migration while
Drive is unavailable, the server starts without the user store (as it does today when the store won't open), logs why
and shows it on Health. Fix Drive and run `pnpm music prod` again. **That's the only way back:** the server doesn't
retry a refused migration on its own, and the watchdog restarts only a server that has stopped. So a reboot that
starts the server before Drive is mounted, while a migration is pending, leaves the user store off (Health shows it
red) until `pnpm music prod` runs.

**Explicit exemptions:** tests (no backup folder) and the dev server (`pnpm music dev`, port 4174), which makes
no backups at all (its `user.db` is a throwaway copy of production's; owner, 2026-12-10) and never writes to Drive. Dev
reads the same `.env`, so it ignores `MUSIC_BACKUP_DIR` explicitly (tested, §8 step 3).

## 4. How a copy is made

```text
VACUUM INTO → data/backup-<name>.<pid>.tmp   (local disk, outside Drive)
      │
      ▼
verifyIntegrity ── fails → keep the existing Drive copy, log it, show on Health
      │ ok
      ▼
replace G:\My Drive\kapps\backup\<name>   (method B, chosen by the test in §8.1; retried if Drive holds the file)
```

1. **`VACUUM INTO` a temporary file in `data/`**, named with the process id. It's consistent while the server or a
   job is writing, which is what every copy uses today. It's built outside Drive because `VACUUM INTO` refuses to
   overwrite an existing file, and `G:\My Drive` is a streamed virtual drive where SQLite shouldn't do its work.
2. **Check it with the existing `verifyIntegrity`** (`store.ts`: `integrity_check` plus `foreign_key_check`), the
   function the catalog's pre-migration copy already uses. One definition of "a good copy" for all four files. This
   is new for `user.db`, whose copies are unchecked today.
3. **Replace the Drive file: method B** (test result 2026-12-11, §9). The two candidates were:
   - **A:** copy to `<name>.partial`, then rename over `<name>`. Drive never sees a half-written file, but Drive may
     treat the rename as delete-and-create, which would lose the version history.
   - **B:** copy straight over `<name>`. This keeps one Drive file. Drive uploads after the file is closed, and the
     local copy takes moments, so a half-upload is unlikely. **Chosen:** the test confirmed this for the 160 MB
     case too.

   If Windows refuses the write because Drive still holds the file (the test saw no refusal, but a rename was held for
   5 seconds during an upload), the copy retries a few times over about 30 seconds. If it's still refused, the copy
   fails like any other (§3): logged, shown on Health, retried at the next trigger, and an upgrade copy blocks its
   migration.
4. **Delete the temporary file.** At startup, the server and the weekly job also delete
   `data/backup-*.tmp` files left by a crash, **but only those whose process (the pid in the name) is no longer
   running, or that are more than 6 hours old** (in case Windows reused the pid; a copy takes seconds, so no live copy
   is ever that old). Deleting every `.tmp` would break a copy in progress: the watchdog can restart the server while
   the weekly job is still building its 160 MB copy.

**Where:** `MUSIC_BACKUP_DIR` in `.env` = `G:\My Drive\kapps\backup` (owner, 2026-12-11: `kapps` may hold
other things later).

## 5. Restoring

### Two different jobs

| Job | When | What it takes |
|---|---|---|
| **Recover lost data** into the current version | A bug or a mistake wiped favorites; the laptop died | Restore the right version of the file, keep the current code |
| **Roll back a bad upgrade** | A new version broke the data or won't run | Restore the upgrade copy (`user-v<N>.db` or `mediacenter-v<N>.db`) **and** check out the app version from before the upgrade to v<N+1> first, then restore with that version's command (below). The user store migrates automatically on open, so restarting the same faulty code would only repeat the bad upgrade. The catalog refuses an outdated schema, so it needs matching code too |

Either way, verify afterwards: the server starts, Health is clean, and one listener journey works (Home loads,
favorites show, a song plays and appears in History).

**Getting the file:** for the latest copy, use the file in `G:\My Drive\kapps\backup`. For an older version, use
drive.google.com → the file → Manage versions → download. After a laptop loss, download from the web, or install
Drive on the new machine.

### `pnpm music restore user|mediacenter --file <path>`

A small command, because a hand-made restore can corrupt the database (leftover `-wal`/`-shm` side files) or race a
writer. **Kept deliberately simple** (owner, 2026-12-11: a personal family app; if a restore goes wrong, it's fixed by
hand, with Claude's help).
It doesn't journal its steps, resume, or roll itself back. Its one safety net: the current files are moved aside
untouched, never deleted, so any failure can be undone by hand.

**The schema version must match this code** (decided 2026-12-11). The command accepts only a file whose schema
version equals the version of the code it runs from, and it opens the file without migrating it. Otherwise a rollback
would undo itself: the user store migrates on open, so restoring `user-v5.db` with the v6 code would bring it to v6
again before the old code could use it. So:

- **Recover lost data:** run the command from the current code with a recent copy (same version).
- **Roll back a bad upgrade:** check out the code from before the upgrade *first*, then run *its* `pnpm music restore`
  with the `-v<N>` upgrade copy. This only works back to a version that includes this command; versions older than
  this feature are restored by hand.

Steps:

1. **Stop everything that writes.** Note whether the dashboard's scheduled task is enabled, then disable it (it
   doubles as a 5-minute watchdog, so stopping the server alone isn't enough) and stop the server; then take the
   engine and music locks, refusing if a job holds one. The task runs as the owner with normal rights, so this works
   from an ordinary shell. **With `--data-dir`** (a rehearsal on a scratch copy, §8 step 9) the task, the server and
   the locks are left alone: nothing live opens that folder. Don't run user-data commands (`invite`, `people`, …)
   during a restore: they take neither lock (accepted).
2. **Check the incoming file:** `verifyIntegrity`; the right kind of database (`user.db` has its `meta` table and the
   people tables; `mediacenter.db` has the engine schema); its schema version equals this code's. The versions are
   stored differently: `user.db` in its `meta` table (`schema_version`; its `PRAGMA user_version` reads 0),
   `mediacenter.db` in `PRAGMA user_version`. Nothing is touched if a check fails.
3. **Move the current files aside:** rename `<name>` and whichever of `<name>-wal` and `<name>-shm` exist into a new
   folder, `data/prod/before-restore-<time>/`. A rename keeps the raw files exactly as they were (WAL changes
   included) and works even when the database is too damaged to open. If Windows refuses the rename, something still
   has the database open: the command stops there and says so. With no current database (a laptop loss), this step
   is skipped.
4. **Copy the incoming file into place** as `<name>`.
5. **Check and restart:** open it read-only, run `verifyIntegrity`, release the locks. If the task was enabled before
   the restore, re-enable it and start it straight away (otherwise the watchdog would take up to 5 minutes). Then do
   the listener journey above.

If any step fails, the command stops and prints what it did. Put things right by hand: the before-restore folder
holds the original files; move them back (deleting any `-wal`/`-shm` the failed attempt left next to `<name>`) and
re-enable and start the task. The owner deletes the before-restore folder after checking the restored data.

**Restoring the catalog also rolls back sports state** by up to a week, since `mediacenter.db` holds both. The
hourly sports chain fetches it again on its next runs; until then the sports section shows older highlights.

**Sign-in after a restore:** sessions return to the snapshot's state. Devices added after the snapshot are gone (sign
in again with a new invite), and access revoked after the snapshot comes back (revoke it again). Today's
`pnpm music backup-restore` is different: it rebuilds from the GitHub export, which leaves sign-in hashes out, so it
signs everyone out. That command goes away with the export (§6).

**Restore needs the internet** for older versions and after a laptop loss. Today's only local copies are the daily
`user-<date>.db` rotation (the pre-migration copies were deleted 2026-12-10, §6). That's a deliberate trade (§10).

## 6. What is removed

Nothing below is removed until §8 step 9 has passed. Until then the old copies and the GitHub export keep running
alongside the Drive copies.

- `data/prod/backups/` entirely: the 14 daily `user-<date>.db`, the `user-v<N>-*.db` copies and the 9 catalog copies
  (926 MB). (Already done 2026-12-10, by the owner's choice, ahead of the Drive copies; `data/dev/backups` removed
  too.) The server's daily rotation still runs, so new `user-<date>.db` copies have appeared there since
  (2026-12-10 and 2026-12-11). They are the only quick undo until the Drive copies are proven, and go in step 9.
- The 14-copy daily rotation in `UserStore.backup()`. It becomes the single Drive copy.
- The GitHub export: `user-backup.ts` (`backupToGit`, export and restore-from-export), `pnpm music backup`,
  `pnpm music backup-restore`, the git push in the server's hourly check (the check itself stays: it runs the nightly
  copy, §3), the single `last-backup.json` status file, and `MUSIC_BACKUP_REPO`.
- The `kbobbili/muzic-backup` repo and its local clone `../muzic-backup`: **deleted** (owner, 2026-12-10). This
  can't be undone, so it's the very last step.
- The rule that sign-in secrets never leave the laptop.

## 7. Health

The existing Server card's backup line becomes two lines. Each shows the time of the last good copy.

- **User data:** amber when the last attempt failed, or when the database changed more than 26 hours ago and that
  change is still uncopied (the nightly copy was missed). A quiet day with nobody listening changes nothing, so
  it's never a warning.
- **Catalog:** amber when the last weekly run's copy failed, or when there's been no good copy in 8 days (a missed
  weekly run).

Status lives in `data/state`, **one small JSON file per Health line** (`last-backup-user.json`,
`last-backup-mediacenter.json`), each written atomically (temp file, then rename). Upgrade copies have none: a failed
one already shows, because the migration is refused (§3). One shared file could be written by the server and the
weekly job at the same moment. This replaces today's single `last-backup.json`. Health can't see whether Drive itself
is syncing.

## 8. Build steps

1. ✓ **Prerequisite:** Google Drive for desktop is installed and running at `G:\My Drive` (seen 2026-12-10). The
   build creates `kapps\backup` and sets `MUSIC_BACKUP_DIR`.
2. ✓ **Test Drive's version history first** (approved, owner 2026-12-11), before writing the feature. Passed
   2026-12-11; both methods passed and B was chosen. Results in §9, procedure in §8.1.
3. **One shared copy function** (§4) used by all four triggers. Tests: copying while another connection writes; a copy
   that fails the check keeps the old one; a missing folder is reported, not thrown; a target held by another process
   is retried, then reported; leftover `.tmp` files of dead processes are cleaned up, a live process's file under 6
   hours old is left alone; the check copies after 03:00 following a change by the server or by a CLI command, doesn't
   copy when nothing changed or when this night's copy exists, catches up at start after a missed night, and retries
   at the next run after a failure; status files are written atomically; the dev server ignores `MUSIC_BACKUP_DIR`.
4. **Wire the triggers** (§3), including the rule that a pre-migration copy is mandatory. The old copies and the GitHub
   export keep running for now.
5. **`pnpm music restore`** (§5), with a `--data-dir <folder>` option (default `data/prod`) so step 9 can rehearse on a
   scratch copy without touching production. Tests: refused while a job holds the engine or music lock; a wrong-type,
   corrupt or other-version file is refused with nothing touched; a restored `user.db` is not migrated by the command;
   an open connection makes the move-aside rename fail cleanly (Windows sharing rule); a missing current database can
   still be restored; the replaced database's WAL contents survive in the before-restore folder; `--data-dir` changes
   only files in that folder and leaves the task and the server alone; the task is re-enabled and started only if it
   was enabled before.
6. **Health lines** (§7).
7. **Deploy:** `pnpm music prod`, at a quiet time (it interrupts listeners). The Drive copies start running; the old
   copies and the GitHub export keep running alongside (§6), so nothing is lost if the new copies misbehave.
8. **Register the weekly job** (`scripts/register-music-task.ps1`, Sunday 23:00), now that backups are live
   (deferred by the owner until then, 2026-12-11). Its first run makes the first real `mediacenter.db` copy, which
   step 9 needs. Until it's registered, the catalog copy is made only when the weekly run is started by hand.
9. **Prove it end to end**, by hand, after a few days of real copies including one weekly run. Download an earlier
   version of each file from drive.google.com and restore it with `--data-dir` into a scratch copy of `data/prod`.
   Check startup and the listener journey there. Rehearse a rollback the same way: on a scratch branch, add a dummy
   migration and run it against the scratch data, then switch back to `main` and restore the `-v<N>` upgrade copy.
   Only then remove what §6 lists, and delete the GitHub repo last.
10. **Docs:** add an ADR to `docs/07-decisions.md`; replace `sharing-and-profiles.md` §4.1 with a pointer here; update
    the Backups lines in `listener-data.md` and the user guide.

### 8.1 The Drive version-history test (step 2)

**Question it answers:** when a backup file in the Drive folder is replaced again and again, does Google Drive keep
each earlier version so it can be downloaded and opened, and which replacement method (§4 step 3) keeps that history?

**Setup.** A throwaway script outside the repo (no feature code). It writes to a scratch folder,
`G:\My Drive\Muzic backups test\`, never to the real backup folder or `data/prod`. Each version is a small SQLite file
built with `VACUUM INTO` into a local temp file, exactly as §4 does, holding one row: its version number and the time it
was written. Four files are tested side by side, two small and two the catalog's size:

| File | Size | Replacement method |
|---|---|---|
| `a.db` | small | A: copy to `a.db.partial`, then rename over `a.db` |
| `b.db` | small | B: copy straight over `b.db` |
| `c.db` | about 150 MB (padded with random data, so it can't be compressed) | A |
| `d.db` | about 150 MB | B |

The large files cover the riskiest case, which small files can't: writing over a file **while Drive is still
uploading the previous version**. That happens with the real 160 MB catalog, and it's also when Windows may refuse the
write because Drive holds the file.

**Procedure for the small files** (about 15 minutes, most of it waiting for uploads):

| # | Write | Then |
|---|---|---|
| 1 | version 1 of each file | wait until the Drive tray icon shows everything uploaded |
| 2 | version 2 | wait for upload |
| 3 | version 3 | wait for upload |
| 4 | version 4, then version 5 **about 5 seconds later** (checks whether Drive merges two quick writes into one version) | wait for upload |

**Procedure for the large files** (about 15 minutes more): write version 1 and wait for the upload; write version 2,
and while Drive's tray shows it still uploading, write version 3; wait until everything is uploaded. The script records
whether each write succeeded or was refused, and with what error.

The script records each write time and how long Drive took to upload it. Then the owner, **on drive.google.com**:
opens each file's **Manage versions**, notes which versions are listed, and downloads versions 2 and 3 of each small
file and every listed version of each large file. Claude opens every download with SQLite, runs `integrity_check`, and
reads the version number inside.

**Pass criteria for the large files, per method:**

- ✓ each overwrite during an upload either succeeds or is refused with an error a retry can wait out (a sharing
  violation), never a half-written local file;
- ✓ every version Drive lists opens cleanly, and the current one holds the last version written successfully.

**Pass criteria for the small files, per method:**

- ✓ versions 1, 2 and 3 are listed separately, and the downloads of 2 and 3 open cleanly and hold the right number;
- ✓ the current file is version 5;
- ✓ the file keeps one history: for method A, the rename did not start a new file with an empty history;
- version 4 may be merged into 5 (two writes seconds apart). That's recorded, not a failure: the upgrade copies
  are separate files (§1), so a merge never costs a rollback point.

**Result:** pick the method that passes both parts (B if both do: it's simpler). Record the outcome, upload times,
whether version 4 survived and how refused writes behaved in §9, and set the retry in §4 step 3 to match. Then delete
the scratch folder from Drive and its local temp files.

## 9. Decided, and still open

- **How far back you can go (decided: accept).** Google says older versions of uploaded files **may be deleted after
  30 days or after 100 newer versions** ([Google Drive Help](https://support.google.com/drive/answer/2409045)). That's
  a retention threshold, not a promise: Drive may delete versions once either is reached, and nothing guarantees it
  keeps them that long. A daily file stays well under 100 versions, so about 30 days is the working limit. A mistake
  noticed later can't be undone, unless that version was marked **Keep forever** in Manage versions.
- **GitHub repo (decided: delete),** after step 9.
- **Replacement method (decided: B, copy straight over the file;** test 2026-12-11, §8.1). Both methods passed, so the
  simpler one won. Results:
  - **Small files:** Drive listed 4 versions for each file. Versions 1, 2 and 3 downloaded cleanly and held the right
    numbers. Version 4 was merged into 5 (two writes 6 seconds apart), as expected. Method A's rename kept the file's
    history.
  - **150 MB files:** each written three times, version 3 only 10 seconds after version 2, during its upload. No write
    was refused or left half-written. Drive kept versions 1 and 3; version 2 was replaced before its upload finished,
    so it never became a version. Every listed version opened cleanly. Method A's rename was held for 5 seconds;
    method B wasn't delayed.
  - **What this means:** a copy made while the previous one is still uploading replaces it. Drive keeps the newer one,
    never a broken mix. Uploads were quick: small files in under a minute, 150 MB within 3 minutes.
- **Upgrade-copy names (decided: by schema version,** owner 2026-12-11): `user-v<N>.db`, `mediacenter-v<N>.db` (§1).
- **How many upgrade copies to keep (decided: the newest one per database,** owner 2026-12-11). The older copy is
  deleted only after the new one has passed its check and is in place, so there's never a moment with none. Trade:
  only the most recent upgrade can be rolled back from Drive; an earlier one only within its 30 days in Drive's trash.
- **Drive space (to watch): roughly 1–3 GB.** Versions count against the quota. The 160 MB catalog has about 5
  weekly versions a month, plus one 160 MB upgrade copy (the latest only), plus small `user.db` versions and its
  upgrade copy. **The account has about 5 GB free** (`G:` shows 11 of 15 GB used on 2026-12-11, shared with Gmail and
  the photos and videos already there), so this fits. Check the Drive storage page after a month.

## 10. Risks and accepted trades

| Risk | Effect | Handling |
|---|---|---|
| Drive version history behaves differently than expected | Undo doesn't work | Tested before building (§8 step 2) and proven end to end (step 9) |
| Drive not mounted yet after a reboot | First copy attempts fail | Retried at the next hourly check; a pending migration is refused and needs `pnpm music prod` afterwards (§3) |
| Drive holds a file while uploading it | An overwrite is refused | Short retry (§4 step 3), then a normal failure; tested with large files (§8.1) |
| **Accepted:** a restore fails or is interrupted | Database moved aside, restored file maybe not in place | No automatic recovery: the originals sit untouched in `before-restore-<time>/`; fix by hand (§5) |
| Drive account fills up (about 5 GB free, shared with Gmail) | New copies stop uploading | Check after a month (§9) |
| Drive app signed out or paused | Copies are written but never uploaded | Health can't see it; glance at the Drive tray icon now and then |
| A copy taken after a silent bug | Drive's newest version holds wrong but valid data | Earlier versions; the check catches corruption, not wrong data |
| Weekly job not running (not scheduled until the backups are live, §8 step 8) | No catalog copy, view history stalls | Health amber after 8 days; run `pnpm music weekly` by hand meanwhile |
| **Accepted:** restore needs the internet | Can't undo while offline | Rare for a home laptop; the live data stays untouched |
| **Accepted:** about 30 days of history | Older mistakes can't be undone | Keep forever, by hand, when it matters |
| **Accepted:** laptop off for long periods | No copies while off | Nothing changes while it's off either |
| **Accepted:** laptop lost or disk dead | Up to about a day of listener changes lost (everything since the last nightly copy) | Today's GitHub export has the same daily limit |
