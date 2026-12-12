import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { loadCollections, loadEnv, repoRoot, youtubeApiKey } from '../config.ts';
import { liveTransport } from '../http.ts';
import { LockBusyError, withLock } from '../lock.ts';
import { quotaDay, quotaExhausted, unitsUsedOn } from '../quota.ts';
import { Store, engineDbFile, prodDir } from '../store.ts';
import { classifyStop, musicYouTube } from './budget.ts';
import { loadMusicConfig, musicChannels, sportsReserveAt, type MusicConfig } from './config.ts';
import { refreshFilms, type FilmsReport } from './films.ts';
import { mirrorChannels, type MirrorSummary } from './mirror.ts';
import { TmdbAuthError } from './sources/tmdb.ts';
import { channelProgress, channelVideoStats, isRecoveryMarker, claudeSpendSince, filmYearStats, finishMusicRun, rankingStatus, recentMusicRuns, startMusicRun, tagYearStats, type MusicRunStatus } from './store.ts';
import { compareModels, formatAgreement } from './compare.ts';
import { curateYear, musicCatalog } from './curate.ts';
import { anthropicClaude, ClaudeNeedsUser, tagYear, type TagReport } from './tag.ts';
import { backfill, liveSteps, recent, weekly, type PipelineReport } from './pipeline.ts';
import { homeRanges, serveDashboard } from './dashboard.ts';
import { DEV_COOKIE } from './auth.ts';
import { refreshCredits } from './credits.ts';
import { recoverBySearch, searchTargets, type SearchRecoveryReport } from './search-recovery.ts';
import { collectViews, newViewsReport, trackedVideoIds } from './views.ts';
import { refreshTags, tagCandidates, type TagRefreshReport } from './tags-saavn.ts';
import { localDay, UserStore } from './user-store.ts';
import { backupToGit, buildFromExport, readBackupStatus, readExportAt, readExportDir } from './user-backup.ts';
import { dailyLog, readStarts, recordStart, serviceOutputFiles, startsWithin7Days } from './server-log.ts';

/**
 * Curated music commands (docs/11-music/plan.md §5.7). Weekly / by hand; never part of the hourly sports chain.
 * Music runs hold `music.lock` (music vs music only).
 *
 * Exit codes (§4): 0 finished, or stopped cleanly at the budget or quota (the next run continues);
 * 3 finished with degraded steps; 4 needs the user (credentials); 2 failed.
 */

const USAGE = `Usage:
  pnpm music status
  pnpm music channels [--lang hindi|telugu]          verify configured channel IDs (1 unit per 50 channels)
  pnpm music mirror   [--lang hindi|telugu] [--channel UC…] [--playlists TEXT …] [--max-units N]
      Resumable. --playlists also reads the channel's playlists whose titles contain TEXT (case-insensitive),
      reaching videos past the 20,000-upload listing cap. --max-units caps this run's own units.
  pnpm music recover-search --lang hindi|telugu [--dry-run] [--max-units N]
      Capped labels (config recovery.search, ADR-024): one channel-restricted search per selected film (100 units),
      every hit re-verified by videos.list before it is mirrored. Resumable across days; stops at the music budget.
      --dry-run lists the films and their search text without any YouTube call. Re-curate afterwards (backfill).
  pnpm music films    --lang hindi|telugu --year YYYY [--no-tracklists]
      TMDB films with composer credits, then composer-verified JioSaavn track lists. No YouTube quota.
  pnpm music tag      --lang hindi|telugu --year YYYY
      Claude tags the year's candidate videos (film, song, kind, mood), then merges duplicate song names per film.
      Resumable; a video is never tagged twice for the same prompt version. No YouTube quota.
  pnpm music curate   --lang hindi|telugu --year YYYY [--skip-tag]
      tag → merge → mood → rank → ranking snapshot for one film year. --skip-tag only re-ranks (fresh views).
      A snapshot is complete only when every candidate is tagged and every song has a mood.
  pnpm music backfill --lang hindi|telugu --from YYYY --to YYYY [--redo]
      Newest year first: mirror (incremental) → per year films (if none stored) → playlist recovery for capped channels
      → curate (unless the latest snapshot is complete and nothing new arrived; --redo curates anyway) → catalog.
      Stops cleanly at the music budget; the next run continues. Does not publish (deferred).
  pnpm music recent   --lang hindi|telugu
      Re-curates the film years still inside the rolling 12-month window, then scores This Year (views/day ≥ T) and
      suggests the T that admits about 100/125/150 songs. No YouTube quota.
  pnpm music weekly   [--lang hindi|telugu]
      Views first (one reading per tracked song, for Trending and New hits); then per weekly language (config
      weekly.languages): films + track lists → mirror → recent; then catalog (roll-over at each film's anniversary)
      and JioSaavn tags (both also after a budget or quota stop). Reports roll-overs since the last catalog and big films with few songs found.
      Publishing is deferred until the YouTube quota increase.
  pnpm music views    [--lang hindi|telugu]
      Re-reads the views of every catalog song plus the re-ranked years' songs (1 unit per 50 songs) and keeps one
      reading per song per quota day (Trending this week, New hits). Run by weekly; by hand only to seed the history.
  pnpm music credits  --lang hindi|telugu [--redo]
      Re-reads verified JioSaavn albums to add per-track singers, music director and lyricist, and each album's record
      label. Resumable (albums already carrying credits are skipped; --redo re-reads all). No YouTube quota.
  pnpm music tags     [--lang hindi|telugu]
      Dance, Workout and Road trip from the approved JioSaavn editorial lists (config tags.lists): reads every page
      of every list, matches our shown songs, replaces each tag only when all its lists read in full. Run by weekly.
      No YouTube quota.
  pnpm music tag-candidates --lang hindi|telugu
      Review table of JioSaavn editorial lists that search proposes per tag (ID, title, songs, our matches, top
      matches), for approving list IDs (docs/11-music/jiosaavn-tags-lists.md). Reads JioSaavn only; writes nothing.
  pnpm music prod [--no-follow]
      Production Muzic at http://localhost:4173. Restarts the always-on service (scheduled task "Media Center music
      dashboard", docs/11-music/sharing-and-profiles.md §4) so it runs the current code, then shows its log here;
      Ctrl+C stops showing the log, the service keeps running. --no-follow: restart only. Off Windows: runs in this
      terminal. Production serves dashboard.html as it was at this restart, so page edits go live here too.
      Restarting interrupts everyone listening; while building, use dev.
  pnpm music dev [--port 4174] [--fresh] [--invite owner|"<name>"] [--local]
      A dev server at http://localhost:4174, in this terminal, and on phones at the tailnet address on port 8443
      (MUSIC_DEV_ORIGIN overrides; set up once with: tailscale serve --bg --https=8443 4174). Restarts itself when
      server code changes; dashboard.html edits show on a reload. Its own user.db (data/dev/user.db, a copy of data/prod/user.db made on the first run; --fresh
      copies again), every copied device signed out; no git backup, no log files, no start history; its own cookie, so it
      never signs a browser out of production. --invite owner: a sign-in link for the dev owner; --invite "<name>": a
      dev listener; the link is on the tailnet address (--local: localhost). Never on 4173.
  pnpm music dashboard-serve [--port 4173]
      The production server itself, in this terminal (what the service runs; not needed by hand). Refuses a port that
      is already in use.
  pnpm music backup
      Exports data/prod/user.db as text (no sign-in secrets) into the private backup repo (MUSIC_BACKUP_REPO, default
      ../muzic-backup), commits and pushes. The dashboard does this once a day by itself.
  pnpm music backup-restore [--from <commit>|--dir <folder>]
      Rebuilds data/prod/user.db from the backup repo (its latest commit, or --from) or from an export folder. Stop the
      dashboard first; the current file is kept in data/prod/backups.
  pnpm music invite --owner "<name>" | --name "<name>" [--local]
      A one-time sign-in link (7 days) printed here, on the tailnet address (--local: http://localhost:4173) (docs/11-music/sharing-phase-2-login.md §8). --owner: the first run
      creates the owner; later runs make a new link for the existing owner (recovery), never a second owner.
      --name: a new listener (People ▸ Invite does the same).
  pnpm music people
      People, roles, signed-in devices with last seen, and open invites.
  pnpm music catalog
      Prints the music catalog built from each year's latest complete snapshot (mood playlists + This Year). Writes no file.
  pnpm music compare-models --lang hindi|telugu --year YYYY --models claude-haiku-5-5+claude-opus-5-5,claude-sonnet-5-5 [--limit N]
      Each entry is PARSE+MOOD models (one model = both).
      Tags the year's already-tagged videos with other models in memory and reports agreement with the stored tags
      (film, song, kind, mood; per video and per song) and cost. Never changes stored tags. Full report in data/.`;

const root = repoRoot();
/** The terminal's environment before .env is loaded: `dev` hands it to each restart, so a restart reads .env afresh
 *  (loadEnvFile never replaces a value that is already set). */
const shellEnv = { ...process.env };
const dataDir = path.join(root, 'data');
const fmt = (n: number) => n.toLocaleString('en-US');
const day10 = (iso: string | null | undefined) => iso?.slice(0, 10) ?? '-';
const exitFor: Record<MusicRunStatus, number> = { ok: 0, budget_limited: 0, quota_exhausted: 0, degraded: 3, needs_user: 4, failed: 2 };

/**
 * Prints the service's lines (`[muzic]` and `[service]`) of the shared daily log as it grows, from lines written at or
 * after `fromMs`, and follows it across midnight to the next day's file. Ends with 0 on Ctrl+C.
 */
async function followLog(dir: string, fromMs: number): Promise<number> {
  let file = '', pos = 0, partial = '';
  const tick = () => {
    const today = path.join(dir, `${localDay()}.log`);
    if (today !== file) { file = today; pos = 0; partial = ''; }
    let size = 0;
    try { size = fs.statSync(file).size; } catch { return; }
    if (size < pos) pos = 0;
    if (size === pos) return;
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(size - pos);
    fs.readSync(fd, buf, 0, buf.length, pos);
    fs.closeSync(fd);
    pos = size;
    const lines = (partial + buf.toString('utf8')).split('\n');
    partial = lines.pop() ?? '';
    for (const l of lines) {
      if (!/^\S+ \[(muzic|service)\] /.test(l)) continue; // the sports and weekly jobs share the file
      const at = Date.parse(l.slice(0, 24));
      if (!Number.isNaN(at) && at < fromMs) continue;
      console.log(l);
    }
  };
  return await new Promise<number>((resolve) => {
    const timer = setInterval(tick, 500);
    tick();
    process.on('SIGINT', () => { clearInterval(timer); console.log('\nStopped showing the log; the service keeps running.'); resolve(0); });
  });
}

/** The private backup repo's local clone (sharing-and-profiles.md §4.1). */
const DEV_PORT = 4174;
/** The tailnet port that reaches the dev server (`tailscale serve --bg --https=8443 4174`, once). */
const DEV_TAILNET_PORT = 8443;
/** The dev server's tailnet origin, for phones: MUSIC_DEV_ORIGIN, else the production origin on port 8443. */
function devOrigin(): string | undefined {
  if (process.env.MUSIC_DEV_ORIGIN) return new URL(process.env.MUSIC_DEV_ORIGIN).origin;
  if (!process.env.MUSIC_DASHBOARD_ORIGIN) return undefined;
  const u = new URL(process.env.MUSIC_DASHBOARD_ORIGIN);
  u.port = String(DEV_TAILNET_PORT);
  return u.origin;
}
const devDir = path.join(dataDir, 'dev');
/** The config files the server's catalog is built from: an edit rebuilds it (performance-optimizations.md P1). */
const musicConfigFiles = [path.join(root, 'config', 'music.yaml'), path.join(root, 'config', 'collections.yaml')];
const devStartedAt = new Date().toISOString();

/** True when something already listens on the port on this machine. */
function portInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect({ port, host: '127.0.0.1' });
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => resolve(false));
    s.setTimeout(1000, () => { s.destroy(); resolve(false); });
  });
}

/** The dev server's user.db: a copy of production's made once (or again with fresh), then signed out everywhere, so
 *  no production session or open invite works on the dev server. Returns the file and whether it was copied now. */
function prepareDevUserDb(fresh: boolean): { file: string; copied: boolean } {
  const file = path.join(devDir, 'user.db'), prod = path.join(prodDir(dataDir), 'user.db');
  if (fs.existsSync(file) && !fresh) return { file, copied: false };
  fs.mkdirSync(devDir, { recursive: true });
  for (const ext of ['', '-wal', '-shm']) fs.rmSync(file + ext, { force: true });
  if (fs.existsSync(prod)) {
    const src = new DatabaseSync(prod, { readOnly: true });
    try { src.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`); } finally { src.close(); }
  }
  const user = new UserStore(file, { backupDir: null }); // migrates the copy like a deploy would
  try {
    const now = new Date().toISOString();
    user.db.prepare('UPDATE devices SET removed_at = ? WHERE removed_at IS NULL').run(now);
    user.db.prepare('UPDATE invites SET revoked_at = ? WHERE used_at IS NULL AND revoked_at IS NULL').run(now);
  } finally {
    user.close();
  }
  return { file, copied: true };
}

function backupRepo(): string {
  return process.env.MUSIC_BACKUP_REPO || path.join(root, '..', 'muzic-backup');
}

function runId(step: string, now: string): string {
  return `music-${step}-${now.slice(0, 19).replace(/[:T]/g, '')}-${randomUUID().slice(0, 8)}`;
}

function apiKeyOrExit(): string | undefined {
  try {
    return youtubeApiKey();
  } catch (err) {
    console.log(`NEEDS USER: ${(err as Error).message}`);
    return undefined;
  }
}

function printQuota(store: Store, cfg: MusicConfig, now: string): void {
  const day = quotaDay(now);
  const daily = loadCollections(root).publishing.dailyBudgetUnits;
  const used = unitsUsedOn(store, day);
  const reserve = sportsReserveAt(cfg, now);
  const limit = daily - reserve;
  console.log(`Quota ${day} (Pacific): ${fmt(used.total)} of ${fmt(daily)} used — ${Object.entries(used.byComponent).map(([k, v]) => `${k} ${fmt(v)}`).join(', ')}`);
  console.log(`Music limit ${fmt(limit)} (${fmt(daily)} − sports reserve ${fmt(reserve)}${reserve !== cfg.budget.sportsReserve ? `, temporary until ${cfg.budget.sportsReserveOverride!.until}` : ''}): ${fmt(Math.max(0, limit - used.total))} units left for music today`);
  const exhausted = quotaExhausted(store, now);
  if (exhausted) console.log(`YouTube quota EXHAUSTED for ${exhausted.day} (by ${exhausted.source} at ${exhausted.at}); resumes after midnight Pacific`);
}

function printPipeline(r: PipelineReport): void {
  console.log(`\nSteps: ${r.steps.map((s) => `${[s.step, s.language, s.year].filter(Boolean).join(' ')} ${s.status === 'ok' ? '✓' : s.status}`).join(' · ')}`);
  for (const t of r.thisYear) {
    console.log(`\nThis Year · ${t.language} (film years ${t.years.join(', ')}): ${t.inWindow} released song(s) in the window, ${t.oldEnough} old enough to judge`);
    console.log(`  Floor = ${t.threshold === null ? 'not set (ranking.thisYearMinViewsPerDay)' : `${fmt(t.threshold)} views/day → ${t.qualifying} song(s) above it`}; size ${t.size ?? 'uncapped'} → This Year keeps ${t.qualifying === null ? 0 : Math.min(t.qualifying, t.size ?? Infinity)}`);
    console.log(`  T for ${t.suggestions.map((s) => `${s.target} songs: ${s.threshold === null ? 'not enough songs yet' : fmt(s.threshold)}`).join(' · ')}`);
    for (const s of t.top) console.log(`    ${fmt(s.viewsPerDay).padStart(9)}/day  ${s.song} (${s.film})`);
  }
  if (r.rollOvers.length) {
    console.log('\nRolled over (left This Year at the film anniversary):');
    for (const ro of r.rollOvers) console.log(`  ${ro.anniversary}  ${ro.language} ${ro.film}: ${ro.kept.length} kept in mood playlists, ${ro.dropped.length} dropped (outside the ${ro.year} top)`);
  }
  if (r.thinFilms.length) {
    console.log('\nBig films with few songs found (check channels and listing caps):');
    for (const y of r.thinFilms) for (const f of y.films) console.log(`  ${y.language} ${y.year}  ${f.title} (${f.releaseDate}, popularity ${f.popularity.toFixed(1)}): ${f.songs} song(s)`);
  }
  if (r.views) console.log(`\nViews ${r.views.checkedOn}: ${fmt(r.views.read)} of ${fmt(r.views.tracked)} tracked song(s) read${r.views.removed ? `, ${r.views.removed} removed` : ''}`);
  for (const t of r.tags ?? []) console.log(t.status === 'ok' ? `Tags ${t.language} ${t.tag}: ${t.matched} songs (+${t.joined} −${t.left})` : `Tags ${t.language} ${t.tag}: FAILED, kept the previous songs (${t.note})`);
  if (r.catalog) console.log(`\nCatalog: ${r.catalog.collections.map((c) => `${c.id.replace(/^music-/, '')} ${c.songs}`).join(', ')}`);
  for (const i of r.issues) console.log(`ISSUE ${i}`);
  if (r.halted) console.log(`HALTED ${r.halted} (the next run continues from here)`);
}

function printMirror(s: MirrorSummary): void {
  for (const c of s.channels) {
    const u = c.uploads;
    console.log(
      `  ${c.language.padEnd(6)} ${c.name.padEnd(18)} ${u ? `uploads ${u.complete ? 'done' : 'stopped, resumes next run'}: ${u.pages} page(s), ${fmt(u.listed)} listed, ${fmt(u.added)} new` : 'uploads not read'}` +
        (c.playlistIndex ? `; playlists ${c.playlistIndex.matched}/${c.playlistIndex.total} matched, ${c.playlists.reduce((n, l) => n + l.added, 0)} new from ${c.playlists.length} read` : ''),
    );
    for (const n of c.notes) console.log(`         note: ${n}`);
  }
  console.log(`  refreshed ${fmt(s.refreshed)} stored video(s)`);
  for (const i of s.issues) console.log(`ISSUE ${i}`);
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  const { values } = parseArgs({
    args: rest,
    options: {
      lang: { type: 'string' }, channel: { type: 'string', multiple: true }, playlists: { type: 'string', multiple: true },
      'max-units': { type: 'string' }, db: { type: 'string' }, now: { type: 'string' }, year: { type: 'string' }, 'no-tracklists': { type: 'boolean' }, 'skip-tag': { type: 'boolean' },
      from: { type: 'string' }, to: { type: 'string' }, redo: { type: 'boolean' }, 'dry-run': { type: 'boolean' },
      models: { type: 'string' }, limit: { type: 'string' }, port: { type: 'string' }, fresh: { type: 'boolean' }, invite: { type: 'string' }, local: { type: 'boolean' }, dir: { type: 'string' }, 'no-follow': { type: 'boolean' },
      owner: { type: 'string' }, name: { type: 'string' },
    },
  });
  loadEnv(root);
  const now = () => values.now ?? new Date().toISOString();
  // Production's databases and backups: data/prod (the dev server's user.db is in data/dev).
  const prod = prodDir(dataDir), prodUserDb = path.join(prod, 'user.db'), prodBackups = path.join(prod, 'backups');
  const dbFile = values.db ?? engineDbFile(prod);

  switch (command) {
    case 'status': {
      const cfg = loadMusicConfig(root);
      const store = new Store(dbFile);
      try {
        printQuota(store, cfg, now());
        console.log('\nMirror:');
        for (const ch of musicChannels(cfg)) {
          const v = channelVideoStats(store, ch.id);
          const progress = channelProgress(store, ch.id);
          const up = progress.find((p) => p.listId === '');
          const lists = progress.filter((p) => p.listId !== '' && !isRecoveryMarker(p.listId));
          console.log(
            `  ${ch.language.padEnd(6)} ${ch.name.padEnd(18)} ${fmt(v.available).padStart(6)} videos${v.viaPlaylists ? ` (${fmt(v.viaPlaylists)} via playlists)` : ''}${v.viaSearch ? ` (${fmt(v.viaSearch)} via search)` : ''}  ${day10(v.oldest)} → ${day10(v.newest)}` +
              `  uploads: ${up ? (up.phase === 'done' ? `done ${day10(up.completedAt)}` : `IN PROGRESS (${up.pages} pages)`) : 'not started'}` +
              (lists.length ? `  playlists: ${lists.filter((l) => l.phase === 'done').length}/${lists.length} done` : '') +
              (v.oldestRefresh ? `  oldest refresh ${day10(v.oldestRefresh)}` : ''),
          );
        }
        const years = filmYearStats(store);
        if (years.length) {
          console.log('\nFilms (TMDB) and verified track lists (JioSaavn):');
          for (const y of years) console.log(`  ${y.language.padEnd(6)} ${y.year}  ${String(y.films).padStart(4)} films, ${String(y.withComposer).padStart(4)} with composer, ${String(y.verifiedTracklists).padStart(4)} track lists  (updated ${day10(y.fetchedAt)})`);
        }
        const tagged = tagYearStats(store);
        if (tagged.length) {
          console.log('\nTags (Claude), by film release year:');
          for (const t of tagged) console.log(`  ${t.language.padEnd(6)} ${t.year}  ${String(t.tagged).padStart(5)} videos tagged to a film, ${String(t.songs).padStart(5)} usable song videos from ${t.filmsWithSongs} films`);
        }
        const ranked = rankingStatus(store);
        if (ranked.length) {
          console.log('\nRankings (snapshots per film year; the catalog uses the latest complete one):');
          for (const r of ranked) {
            console.log(`  ${r.language.padEnd(6)} ${r.year}  v${r.latestVersion} ${r.latestComplete ? 'complete' : 'INCOMPLETE'}, ${String(r.songs).padStart(4)} songs ranked (${day10(r.latestAt)})${r.latestComplete ? '' : `; catalog uses ${r.completeVersion ? `v${r.completeVersion}` : 'nothing yet'}`}`);
          }
        }
        const runs = recentMusicRuns(store, 8);
        if (runs.length) {
          console.log('\nRecent runs:');
          for (const r of runs) console.log(`  ${r.startedAt.slice(0, 16).replace('T', ' ')}Z  ${r.step.padEnd(8)} ${(r.language ?? '').padEnd(6)} ${(r.status ?? 'RUNNING').padEnd(15)} ${fmt(r.youtubeUnits)} units${r.claudeCostUsd ? `  $${r.claudeCostUsd.toFixed(2)}` : ''}`);
        }
        const since = new Date(Date.parse(now()) - 30 * 86_400_000).toISOString();
        console.log(`\nClaude spend, last 30 days: $${claudeSpendSince(store, since).toFixed(2)}`);
        return 0;
      } finally {
        store.close();
      }
    }

    case 'films': {
      const cfg = loadMusicConfig(root);
      const language = values.lang;
      const year = Number(values.year);
      if (!language || !cfg.languages[language]) throw new Error(`--lang is required (${Object.keys(cfg.languages).join('|')})`);
      if (!Number.isInteger(year) || year < 1950 || year > new Date(now()).getUTCFullYear() + 1) throw new Error('--year must be a release year, e.g. --year 2012');
      const token = process.env.TMDB_API_READ_TOKEN;
      if (!token) {
        console.log('NEEDS USER: missing TMDB_API_READ_TOKEN in .env');
        return exitFor.needs_user;
      }
      try {
        return await withLock(dataDir, 'music', async () => {
          const store = new Store(dbFile);
          const id = runId('films', now());
          startMusicRun(store, { id, step: 'films', language, year, startedAt: now(), quotaDay: quotaDay(now()) });
          let status: MusicRunStatus = 'ok';
          let report: FilmsReport | undefined;
          const issues: string[] = [];
          try {
            report = await refreshFilms({
              store, language, year, tmdbLanguage: cfg.languages[language]!.tmdbLanguage, now, tracklists: !values['no-tracklists'],
              tmdb: liveTransport(20_000, { authorization: `Bearer ${token}` }),
              saavn: liveTransport(20_000, { 'user-agent': 'Mozilla/5.0' }),
              log: (l) => console.log(l),
            });
            issues.push(...report.issues);
            if (issues.length) status = 'degraded';
            const t = report.tracklists;
            console.log(`Track lists: ${t.composer_match + t.exact_year} accepted this run (${t.composer_match} composer match, ${t.exact_year} exact year), ${t.rejected} rejected, ${t.not_found} not found, ${t.kept} kept from earlier runs, ${t.errors} error(s)${t.skipped ? `, ${t.skipped} skipped` : ''}`);
          } catch (err) {
            status = err instanceof TmdbAuthError ? 'needs_user' : 'failed';
            issues.push((err as Error).message);
          }
          for (const i of issues) console.log(`${status === 'needs_user' ? 'NEEDS USER' : 'ISSUE'} ${i}`);
          finishMusicRun(store, id, now(), status, report ?? { issues });
          console.log(`Status ${status.toUpperCase()}`);
          store.close();
          return exitFor[status];
        });
      } catch (err) {
        if (err instanceof LockBusyError) {
          console.log(`${err.message} (another music run is doing the work)`);
          return 0;
        }
        throw err;
      }
    }

    case 'credits': {
      const cfg = loadMusicConfig(root);
      const language = values.lang;
      if (!language || !cfg.languages[language as keyof typeof cfg.languages]) throw new Error('--lang must be a configured language');
      const store = new Store(dbFile);
      try {
        const r = await refreshCredits({ store, transport: liveTransport(20_000, { 'user-agent': 'Mozilla/5.0' }), language, now, log: (l) => console.log(l), all: !!values.redo });
        console.log(`${language}: ${fmt(r.albums)} verified album(s), ${fmt(r.refreshed)} refreshed, ${r.failed.length} failed`);
        for (const f of r.failed.slice(0, 10)) console.log(`  FAILED tmdb ${f.tmdbId}: ${f.error}`);
        return r.failed.length ? 3 : 0;
      } finally {
        store.close();
      }
    }

    case 'tags': {
      const cfg = loadMusicConfig(root);
      const languages = values.lang ? [values.lang] : cfg.weekly.languages;
      if (languages.some((l) => !cfg.languages[l])) throw new Error(`--lang must be a configured language (${Object.keys(cfg.languages).join('|')})`);
      try {
        return await withLock(dataDir, 'music', async () => {
          const store = new Store(dbFile);
          const id = runId('tags', now());
          startMusicRun(store, { id, step: 'tags', language: languages.join(','), startedAt: now(), quotaDay: quotaDay(now()) });
          const reports: TagRefreshReport[] = [];
          try {
            const transport = liveTransport(20_000, { 'user-agent': 'Mozilla/5.0' });
            const cache = new Map();
            for (const language of languages) reports.push(...(await refreshTags({ store, cfg, transport, language, now, log: (l) => console.log(l), cache })));
          } catch (err) {
            finishMusicRun(store, id, now(), 'failed', { issues: [(err as Error).message] });
            store.close();
            throw err;
          }
          const status: MusicRunStatus = reports.some((r) => r.status === 'failed') ? 'degraded' : 'ok';
          if (!reports.length) console.log('No tag lists configured (config tags.lists).');
          finishMusicRun(store, id, now(), status, { tags: reports });
          store.close();
          return exitFor[status];
        });
      } catch (err) {
        if (err instanceof LockBusyError) {
          console.log(`${err.message} (another music run is doing the work)`);
          return 0;
        }
        throw err;
      }
    }

    case 'tag-candidates': {
      const cfg = loadMusicConfig(root);
      const language = values.lang;
      if (!language || !cfg.languages[language]) throw new Error('--lang must be a configured language');
      const store = new Store(dbFile);
      try {
        // Year lists are allowed for the Moods range (mood-corrections-and-tag-moods.md B.2): search each of its years too.
        const r = homeRanges(Number(localDay().slice(0, 4)), cfg.ranking.songsPerYear[0]!.from).moods;
        const years = Array.from({ length: r.to - r.from + 1 }, (_, i) => r.to - i);
        const out = await tagCandidates({ store, cfg, transport: liveTransport(20_000, { 'user-agent': 'Mozilla/5.0' }), language, now: now(), years });
        for (const t of out) {
          console.log(`
### ${language} · ${t.tag}
`);
          console.log('| List ID | Title | Songs | Ours | Top matches |');
          console.log('| --- | --- | --- | --- | --- |');
          for (const l of t.lists) {
            const yearLabel = l.year ? (l.year >= r.from && l.year <= r.to ? `year ${l.year}, Moods range` : `year ${l.year}`) : l.dated && 'dated';
            const flags = [l.configured && 'configured', yearLabel, l.read < l.total && `read ${l.read}`].filter(Boolean).join(', ');
            console.log(`| ${l.id} | ${l.title}${flags ? ` (${flags})` : ''} | ${l.total} | ${l.matched} | ${l.sample.join(' · ').replace(/\|/g, '/')} |`);
          }
        }
        return 0;
      } finally {
        store.close();
      }
    }

    case 'dashboard':
      console.log('Renamed (user, 2026-12-09): pnpm music prod restarts the production service; pnpm music dev runs a dev server.');
      return 2;
    case 'prod': {
      // Production runs as the always-on service on 4173, so `prod` restarts the service instead of starting a second
      // server (user, 2026-12-09). Development uses `dev` (port 4174, its own user.db).
      if (process.platform === 'win32') {
        const port = values.port === undefined ? 4173 : Number(values.port);
        if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('--port must be a TCP port');
        if (port !== 4173) { console.log('The service runs on 4173 only; --port is for dashboard-serve.'); return 2; }
        const startedAt = Date.now();
        // Stop the running server, then let Task Scheduler start it: the service is always launched by Windows, never
        // as a child of this terminal (a child would inherit and hold its handles open).
        const ps = (cmd: string) => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 60_000 });
        const task = 'Media Center music dashboard';
        if (ps(`Get-ScheduledTask -TaskName '${task}' -ErrorAction Stop | Out-Null`).status !== 0) {
          console.log(`No scheduled task "${task}": run scripts/register-music-dashboard-task.ps1 once.`);
          return 2;
        }
        const listening = `Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue`;
        ps(`$p = ${listening} | Select-Object -ExpandProperty OwningProcess -Unique; foreach ($i in $p) { Stop-Process -Id $i -Force -ErrorAction SilentlyContinue }; for ($n = 0; $n -lt 40 -and (${listening}); $n++) { Start-Sleep -Milliseconds 250 }`);
        const run = ps(`Start-ScheduledTask -TaskName '${task}'; for ($n = 0; $n -lt 120 -and -not (${listening}); $n++) { Start-Sleep -Milliseconds 250 }; if (${listening}) { 'up' } else { 'down' }`);
        if (!run.stdout.includes('up')) {
          console.log(`The service did not come up within 30 s. Its lines are in data/logs/${localDay()}.log ([service], [muzic]).`);
          for (const f of serviceOutputFiles()) {
            const text = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim() : '';
            if (text) console.log(`--- ${f}\n${text}`);
          }
          return 2;
        }
        console.log(`Restarted the service: http://localhost:${port}`);
        if (values['no-follow']) return 0;
        console.log('Showing the log (Ctrl+C stops showing it; the service keeps running).');
        return await followLog(path.join(dataDir, 'logs'), startedAt - 2000);
      }
    }
    // falls through off Windows: the server in this terminal
    case 'dashboard-serve': {
      const port = values.port === undefined ? 4173 : Number(values.port);
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('--port must be a TCP port');
      // Before the start is recorded or user.db opened: never a second server on a port in use (4173 is the service's).
      if (await portInUse(port)) { console.log(`Port ${port} is already in use${port === 4173 ? ' (the production service): pnpm music prod restarts it' : ''}.`); return 2; }
      loadMusicConfig(root); // fail fast on a bad config
      const token = process.env.TMDB_API_READ_TOKEN;
      if (!token) console.log('No TMDB_API_READ_TOKEN in .env: film synopses are left out of the Now playing column');
      const tmdb = token ? liveTransport(10_000, { authorization: `Bearer ${token}` }) : null;
      // Favorites writes from the phone arrive with the Tailscale origin (dashboard-home.md §6.3): set it in .env.
      const tailscaleOrigin = process.env.MUSIC_DASHBOARD_ORIGIN || undefined;
      if (!tailscaleOrigin) console.log('No MUSIC_DASHBOARD_ORIGIN in .env: favorites can be changed from this computer only');
      // Always-on service (sharing-and-profiles.md §4): lines in the shared daily log, the start history and backup
      // status for Health in data/state (records, not logs), a daily backup.
      const toFile = dailyLog(path.join(dataDir, 'logs'), 'muzic'), stateDir = path.join(dataDir, 'state');
      // Run as a service (start-music-dashboard.ps1 sets MUSIC_DASHBOARD_QUIET): the file only, so the redirected console
      // output cannot grow without end.
      const quiet = process.env.MUSIC_DASHBOARD_QUIET === '1';
      const log = (l: string) => { if (!quiet) console.log(l); toFile(l); };
      process.on('uncaughtException', (err) => { log(`dashboard: crashed (${err.stack ?? err.message})`); process.exit(1); });
      const startedAt = new Date().toISOString(), startsFile = path.join(stateDir, 'server-starts.json');
      recordStart(startsFile, startedAt);
      log(`dashboard: starting (pid ${process.pid})`);
      const userDbFile = prodUserDb;
      const server = serveDashboard({
        dbFile, userDbFile, backupDir: prodBackups, cfg: () => loadMusicConfig(root),
        dailyBudgetUnits: loadCollections(root).publishing.dailyBudgetUnits, port, tmdb, tailscaleOrigin, log, pageAtStart: true,
        buildAtStart: true, configFiles: musicConfigFiles,
        server: () => ({ startedAt, startsLast7Days: startsWithin7Days(readStarts(startsFile), new Date().toISOString()), backup: readBackupStatus(stateDir) }),
      });
      // Once per local day, checked hourly (and 5 minutes after start). A push takes a few seconds and blocks the
      // server meanwhile: acceptable once a day.
      const backupDue = () => {
        const last = readBackupStatus(stateDir)?.lastPushedAt;
        if (last && localDay(new Date(last)) === localDay()) return;
        backupToGit({ userDbFile, repoDir: backupRepo(), logDir: stateDir, now: new Date().toISOString(), log });
      };
      const first = setTimeout(backupDue, 5 * 60_000), hourly = setInterval(backupDue, 60 * 60_000);
      first.unref(); hourly.unref();
      return await new Promise<number>((resolve) => {
        server.on('error', (err) => {
          console.log(`Error: ${err.message}`);
          resolve(2);
        });
        process.on('SIGINT', () => { log('dashboard: stopping'); server.close(() => resolve(0)); });
      });
    }

    case 'dev': {
      const port = values.port === undefined ? DEV_PORT : Number(values.port);
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('--port must be a TCP port');
      if (port === 4173) { console.log('4173 is production. The dev server runs on 4174 (or another --port).'); return 2; }
      if (await portInUse(port)) { console.log(`Port ${port} is already in use: is a dev server already running?`); return 2; }
      const { file, copied } = prepareDevUserDb(Boolean(values.fresh));
      if (copied) console.log(`Dev user.db: a fresh copy of data/prod/user.db at ${path.relative(root, file)} (every device signed out).`);
      if (values.invite !== undefined) {
        const user = new UserStore(file, { backupDir: null }); // dev's user.db is a throwaway copy: no backups
        try {
          const made = values.invite === 'owner' ? user.people.inviteOwner('Dev owner') : { ...user.people.inviteNew(values.invite), created: true };
          const base = !values.local && devOrigin() ? devOrigin()! : `http://localhost:${port}`;
          console.log(`Dev sign-in link for ${made.person.name} (${made.person.role}, one use, any device on the tailnet):`);
          console.log(`  ${base}/i/${made.token}`);
        } finally {
          user.close();
        }
      }
      // tsx watch restarts dev-serve when any server module changes; the page file is read per request.
      const tsxCli = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
      const child = spawn(process.execPath, [tsxCli, 'watch', '--clear-screen=false', path.join(root, 'engine', 'src', 'music', 'cli.ts'), 'dev-serve', '--port', String(port)], { stdio: 'inherit', cwd: root, env: shellEnv });
      process.on('SIGINT', () => { /* Ctrl+C reaches the child too; wait for it */ });
      return await new Promise<number>((resolve) => child.on('exit', (code) => resolve(code ?? 0)));
    }
    case 'dev-serve': { // what `dev` runs under tsx watch
      const port = values.port === undefined ? DEV_PORT : Number(values.port);
      if (!Number.isInteger(port) || port === 4173) throw new Error('dev-serve never runs on 4173');
      const token = process.env.TMDB_API_READ_TOKEN;
      const server = serveDashboard({
        dbFile, userDbFile: path.join(devDir, 'user.db'), backupDir: null, cfg: () => loadMusicConfig(root),
        dailyBudgetUnits: loadCollections(root).publishing.dailyBudgetUnits, port,
        tmdb: token ? liveTransport(10_000, { authorization: `Bearer ${token}` }) : null,
        log: (l) => console.log(`${new Date().toTimeString().slice(0, 8)} ${l}`), cookieName: DEV_COOKIE, tailscaleOrigin: devOrigin(),
        buildAtStart: true, configFiles: musicConfigFiles,
        server: () => ({ startedAt: devStartedAt, startsLast7Days: 0, backup: null }),
      });
      return await new Promise<number>((resolve) => {
        server.on('error', (err) => { console.log(`Error: ${err.message}`); resolve(2); });
        process.on('SIGINT', () => server.close(() => resolve(0)));
      });
    }

    case 'backup': {
      const s = backupToGit({ userDbFile: prodUserDb, repoDir: backupRepo(), logDir: path.join(dataDir, 'state'), now: new Date().toISOString(), log: (l) => console.log(l) });
      return s.error ? 2 : 0;
    }
    case 'backup-restore': {
      const userDbFile = prodUserDb;
      const files = values.dir ? readExportDir(values.dir) : readExportAt(backupRepo(), values.from ?? 'HEAD');
      const tmp = `${userDbFile}.restore-${Date.now()}`;
      buildFromExport(files, tmp);
      if (fs.existsSync(userDbFile)) {
        const keep = path.join(prodBackups, `user-before-restore-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
        fs.mkdirSync(path.dirname(keep), { recursive: true });
        fs.copyFileSync(userDbFile, keep);
        for (const ext of ['-wal', '-shm']) fs.rmSync(userDbFile + ext, { force: true });
        console.log(`kept the current file as ${keep}`);
      }
      fs.renameSync(tmp, userDbFile);
      console.log(`restored ${userDbFile} from ${values.dir ?? `${backupRepo()} @ ${values.from ?? 'HEAD'}`}`);
      console.log('Every device is signed out (sessions are never backed up). Sign back in with: pnpm music invite --owner "<your name>"');
      console.log('Restart the service: pnpm music prod');
      return 0;
    }
    case 'invite': {
      if ((values.owner === undefined) === (values.name === undefined)) { console.log('Give exactly one of --owner "<name>" or --name "<name>".'); return 2; }
      const user = new UserStore(prodUserDb, { backupDir: prodBackups });
      try {
        const made = values.owner !== undefined ? user.people.inviteOwner(values.owner) : { ...user.people.inviteNew(values.name!), created: true };
        // One link, so nobody opens the wrong copy of a one-use link: the tailnet address (it works on this laptop
        // too), or with --local (or no MUSIC_DASHBOARD_ORIGIN) this laptop's localhost.
        const origin = !values.local && process.env.MUSIC_DASHBOARD_ORIGIN ? new URL(process.env.MUSIC_DASHBOARD_ORIGIN).origin : 'http://localhost:4173';
        console.log(made.created ? `New ${made.person.role}: ${made.person.name}` : `A new link for the owner, ${made.person.name} (no second owner is ever made)`);
        console.log(`Link (one use, expires ${made.invite.expiresAt.slice(0, 10)}):`);
        console.log(`  ${origin}/i/${made.token}`);
        return 0;
      } catch (err) {
        console.log(`Error: ${(err as Error).message}`);
        return 2;
      } finally {
        user.close();
      }
    }
    case 'people': {
      const user = new UserStore(prodUserDb, { backupDir: prodBackups });
      try {
        const list = user.people.list();
        if (!list.length) console.log('Nobody yet: pnpm music invite --owner "<your name>"');
        for (const p of list) {
          console.log(`${p.name}${p.role === 'owner' ? ' (owner)' : ''}: ${p.devices.length} device${p.devices.length === 1 ? '' : 's'}`);
          for (const d of p.devices) console.log(`  ${d.label.padEnd(24)} added ${day10(d.createdAt)}  last seen ${d.lastSeenAt.slice(0, 16).replace('T', ' ')}  (${d.id})`);
          for (const i of p.invites) console.log(`  open invite, expires ${day10(i.expiresAt)}  (${i.id})`);
        }
        return 0;
      } finally {
        user.close();
      }
    }
    case 'catalog': {
      const cfg = loadMusicConfig(root);
      const store = new Store(dbFile);
      try {
        const c = musicCatalog(store, cfg, now());
        for (const [lang, ys] of Object.entries(c.years)) console.log(`${lang}: ${ys.length} curated year(s): ${ys.map((y) => `${y.year} (v${y.version})`).join(', ')}`);
        for (const col of c.collections) {
          console.log(`  ${col.id.padEnd(24)} ${String(col.songs.length).padStart(5)} songs${col.issues.length ? `  — ${col.issues.join('; ')}` : ''}`);
        }
        for (const i of c.issues) console.log(`ISSUE ${i}`);
        return 0;
      } finally {
        store.close();
      }
    }

    case 'curate':
    case 'tag': {
      const cfg = loadMusicConfig(root);
      const language = values.lang;
      const year = Number(values.year);
      if (!language || !cfg.languages[language]) throw new Error(`--lang is required (${Object.keys(cfg.languages).join('|')})`);
      if (!Number.isInteger(year) || year < 1950 || year > new Date(now()).getUTCFullYear() + 1) throw new Error('--year must be a release year, e.g. --year 2012');
      if (!process.env.ANTHROPIC_API_KEY && !(command === 'curate' && values['skip-tag'])) {
        console.log('NEEDS USER: missing ANTHROPIC_API_KEY in .env');
        return exitFor.needs_user;
      }
      try {
        return await withLock(dataDir, 'music', async () => {
          const store = new Store(dbFile);
          const id = runId(command, now());
          startMusicRun(store, { id, step: command, language, year, startedAt: now(), quotaDay: quotaDay(now()) });
          let status: MusicRunStatus = 'ok';
          let report: TagReport | undefined;
          let summary: unknown;
          const issues: string[] = [];
          try {
            const deps = {
              store, claude: anthropicClaude({ workspaceId: process.env.ANTHROPIC_WORKSPACE_ID }), runId: id, language, year,
              channelIds: musicChannels(cfg, language).map((c) => c.id), duration: cfg.ranking.durationSeconds,
              model: cfg.claude.parse.model, effort: cfg.claude.parse.effort, moodModel: cfg.claude.mood.model, moodEffort: cfg.claude.mood.effort,
              now, log: (l: string) => console.log(l),
            };
            if (command === 'curate') {
              const c = await curateYear({ ...deps, cfg, skipTag: values['skip-tag'] });
              report = c.tag;
              summary = c;
              if (report) issues.push(...report.issues);
              console.log(`Ranking v${c.version} ${c.complete ? 'COMPLETE' : 'INCOMPLETE'}: ${c.songs} songs ranked (top ${c.topN} kept for past years)${c.droppedSongs ? `, ${c.droppedSongs} song(s) with no eligible video` : ''}`);
              for (const i of c.incomplete) issues.push(`incomplete: ${i}; the catalog keeps this year's last complete snapshot`);
            } else {
              report = await tagYear(deps);
              summary = report;
              issues.push(...report.issues);
            }
            if (issues.length) status = 'degraded';
            if (report) {
              const m = report.merge;
              console.log(`Merge: ${m.calls} film(s) merged this run, ${m.namesMerged} alternate name(s)${m.skippedFilms ? `, ${m.skippedFilms} skipped` : ''}`);
              console.log(`Models: parse ${cfg.claude.parse.model} (${cfg.claude.parse.effort}), mood and merge ${cfg.claude.mood.model} (${cfg.claude.mood.effort})`);
            }
          } catch (err) {
            status = err instanceof ClaudeNeedsUser ? 'needs_user' : 'failed';
            issues.push((err as Error).message);
          }
          for (const i of issues) console.log(`${status === 'needs_user' ? 'NEEDS USER' : 'ISSUE'} ${i}`);
          finishMusicRun(store, id, now(), status, summary ?? { issues });
          const u = report?.usage;
          console.log(`Status ${status.toUpperCase()}${u ? `; Claude ${fmt(u.inputTokens)} input (${fmt(u.cacheReadTokens)} cache read, ${fmt(u.cacheWriteTokens)} cache write), ${fmt(u.outputTokens)} output ≈ $${u.costUsd.toFixed(2)}` : ''}`);
          store.close();
          return exitFor[status];
        });
      } catch (err) {
        if (err instanceof LockBusyError) {
          console.log(`${err.message} (another music run is doing the work)`);
          return 0;
        }
        throw err;
      }
    }

    case 'backfill':
    case 'recent':
    case 'weekly': {
      const cfg = loadMusicConfig(root);
      const languages = values.lang ? [values.lang] : command === 'weekly' ? cfg.weekly.languages : [];
      if (!languages.length || languages.some((l) => !cfg.languages[l])) throw new Error(`--lang is required (${Object.keys(cfg.languages).join('|')})`);
      let from = 0;
      let to = 0;
      if (command === 'backfill') {
        from = Number(values.from);
        to = Number(values.to);
        const maxYear = new Date(now()).getUTCFullYear();
        if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1950 || to > maxYear || from > to) throw new Error(`--from and --to must be release years with from ≤ to ≤ ${maxYear}, e.g. --from 2024 --to 2025`);
      }
      const missing = [!process.env.ANTHROPIC_API_KEY && 'ANTHROPIC_API_KEY', command !== 'recent' && !process.env.TMDB_API_READ_TOKEN && 'TMDB_API_READ_TOKEN'].filter(Boolean);
      if (missing.length) {
        console.log(`NEEDS USER: missing ${missing.join(', ')} in .env`);
        return exitFor.needs_user;
      }
      // `recent` never calls YouTube; its client exists only to satisfy the step interface.
      const apiKey = command === 'recent' ? 'unused' : apiKeyOrExit();
      if (!apiKey) return exitFor.needs_user;
      try {
        return await withLock(dataDir, 'music', async () => {
          const store = new Store(dbFile);
          const id = runId(command, now());
          const startedAt = now();
          startMusicRun(store, { id, step: command, language: languages.join(','), startedAt, quotaDay: quotaDay(startedAt) });
          const { youtube, budget } = musicYouTube({
            store, transport: liveTransport(30_000), apiKey, runId: id, now, dailyBudgetUnits: loadCollections(root).publishing.dailyBudgetUnits, sportsReserve: sportsReserveAt(cfg, now()),
          });
          // Roll-overs are reported since the previous weekly run finished (none before the first one).
          const since = (store.db.prepare("SELECT finished_at FROM music_runs WHERE step = 'weekly' AND finished_at IS NOT NULL AND id != ? ORDER BY started_at DESC LIMIT 1").get(id) as { finished_at: string } | undefined)?.finished_at;
          const log = (l: string) => console.log(l);
          const steps = liveSteps({
            store, cfg, runId: id, now, log, youtube, claude: anthropicClaude({ workspaceId: process.env.ANTHROPIC_WORKSPACE_ID }),
            tmdb: liveTransport(20_000, { authorization: `Bearer ${process.env.TMDB_API_READ_TOKEN ?? ''}` }), saavn: liveTransport(20_000, { 'user-agent': 'Mozilla/5.0' }),
            runStartedAt: startedAt,
          });
          if (command !== 'recent') console.log(`Run ${id}: ${fmt(budget.usedAtStart)} units used today; YouTube work stops at ${fmt(budget.limit)}.`);
          const ctx = { store, cfg, steps, now, log };
          let report: PipelineReport;
          try {
            report =
              command === 'backfill' ? await backfill(ctx, { language: languages[0]!, from, to, redo: values.redo })
              : command === 'recent' ? await recent(ctx, { language: languages[0]! })
              : await weekly(ctx, { languages, since });
          } catch (err) {
            finishMusicRun(store, id, now(), 'failed', { issues: [(err as Error).message] });
            store.close();
            throw err;
          }
          printPipeline(report);
          finishMusicRun(store, id, now(), report.status, report);
          const cost = (store.db.prepare('SELECT claude_cost_usd AS c FROM music_runs WHERE id = ?').get(id) as { c: number }).c;
          console.log(`Status ${report.status.toUpperCase()}; ${fmt(youtube.ledger.units)} YouTube units, Claude ≈ $${cost.toFixed(2)} this run`);
          store.close();
          return exitFor[report.status];
        });
      } catch (err) {
        if (err instanceof LockBusyError) {
          console.log(`${err.message} (another music run is doing the work)`);
          return 0;
        }
        throw err;
      }
    }

    case 'compare-models': {
      const cfg = loadMusicConfig(root);
      const language = values.lang;
      const year = Number(values.year);
      if (!language || !cfg.languages[language]) throw new Error(`--lang is required (${Object.keys(cfg.languages).join('|')})`);
      if (!Number.isInteger(year)) throw new Error('--year is required, e.g. --year 2012');
      const models = (values.models ?? '').split(',').map((m) => m.trim()).filter(Boolean);
      if (!models.length) throw new Error('--models is required, e.g. --models claude-haiku-5-5+claude-opus-5-5');
      const limit = values.limit === undefined ? undefined : Number(values.limit);
      if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) throw new Error('--limit must be a positive integer');
      if (!process.env.ANTHROPIC_API_KEY) {
        console.log('NEEDS USER: missing ANTHROPIC_API_KEY in .env');
        return exitFor.needs_user;
      }
      try {
        return await withLock(dataDir, 'music', async () => {
          const store = new Store(dbFile);
          const id = runId('compare', now());
          startMusicRun(store, { id, step: 'compare', language, year, startedAt: now(), quotaDay: quotaDay(now()) });
          let status: MusicRunStatus = 'ok';
          try {
            const r = await compareModels({
              store, claude: anthropicClaude({ workspaceId: process.env.ANTHROPIC_WORKSPACE_ID }), runId: id, language, year,
              channelIds: musicChannels(cfg, language).map((c) => c.id), duration: cfg.ranking.durationSeconds,
              effort: cfg.claude.parse.effort, moodEffort: cfg.claude.mood.effort,
              now, log: (l) => console.log(l), models, limit, moodMap: cfg.moods,
            });
            console.log(`\nReference: stored tags by ${r.referenceModels.join(', ')}; ${r.sample} of ${r.candidates} candidate videos compared (effort ${cfg.claude.parse.effort} / ${cfg.claude.mood.effort}).`);
            for (const m of r.results) {
              const v = m.perVideo;
              const s = m.perSong;
              console.log(`\n${m.model}: ${m.answered}/${m.videos} answered in ${m.seconds.toFixed(0)} s, $${m.usage.costUsd.toFixed(3)}${m.priced ? '' : ' (unpriced: Opus rates)'} → ≈ $${m.projectedYearUsd.toFixed(2)} for the whole year`);
              console.log(`  per video  film ${formatAgreement(v.film)} | song or not ${formatAgreement(v.usable)} | kind ${formatAgreement(v.kind)}`);
              console.log(`             song name ${formatAgreement(v.songVerified)} with a track list, ${formatAgreement(v.song)} without`);
              console.log(`             mood ${formatAgreement(v.mood)} | published mood ${formatAgreement(v.publishedMood)}`);
              console.log(`  per song   ${s.shared} shared of ${s.referenceSongs} reference / ${s.modelSongs} model songs | mood ${formatAgreement(s.mood)} | published mood ${formatAgreement(s.publishedMood)}`);
              for (const e of m.examples.filter((x) => x.field === 'mood' || x.field === 'usable').slice(0, 6)) console.log(`    ${e.field.padEnd(6)} ${e.reference} → ${e.model}   ${e.title}`);
              for (const i of m.issues) console.log(`  ISSUE ${i}`);
              if (m.issues.length) status = 'degraded';
            }
            const out = path.join(dataDir, `music-compare-${language}-${year}-${now().slice(0, 19).replace(/[:T]/g, '')}.json`);
            fs.writeFileSync(out, JSON.stringify(r, null, 1));
            console.log(`\nFull report (all disagreement examples): ${out}`);
            finishMusicRun(store, id, now(), status, { models, sample: r.sample, results: r.results.map(({ examples, ...rest }) => rest) });
          } catch (err) {
            status = err instanceof ClaudeNeedsUser ? 'needs_user' : 'failed';
            console.log(`${status === 'needs_user' ? 'NEEDS USER' : 'ISSUE'} ${(err as Error).message}`);
            finishMusicRun(store, id, now(), status, { issues: [(err as Error).message] });
          }
          store.close();
          return exitFor[status];
        });
      } catch (err) {
        if (err instanceof LockBusyError) {
          console.log(`${err.message} (another music run is doing the work)`);
          return 0;
        }
        throw err;
      }
    }

    case 'recover-search': {
      const cfg = loadMusicConfig(root);
      const language = values.lang;
      if (!language || !cfg.languages[language]) throw new Error(`--lang is required (${Object.keys(cfg.languages).join(', ')})`);
      const rules = cfg.recovery.search.filter((r) => r.language === language);
      if (!rules.length) {
        console.log(`No recovery.search rule for ${language} in config/music.yaml`);
        return 0;
      }
      const maxUnits = values['max-units'] === undefined ? undefined : Number(values['max-units']);
      if (maxUnits !== undefined && !(Number.isInteger(maxUnits) && maxUnits > 0)) throw new Error('--max-units must be a positive integer');
      if (values['dry-run']) {
        const store = new Store(dbFile);
        for (const rule of rules) {
          const ch = musicChannels(cfg, language).find((c) => c.id === rule.channel)!;
          const targets = searchTargets(store, rule);
          const todo = targets.filter((t) => !t.done);
          console.log(`${ch.name}: ${targets.length} film(s) selected, ${targets.length - todo.length} searched, ${todo.length} left (~${fmt(todo.length * 101)} units)`);
          for (const t of targets) console.log(`  ${t.done ? '✓' : ' '} ${t.year} ${t.title.padEnd(40)} pop ${t.popularity.toFixed(1).padStart(4)}  songs ${t.songs}  ${t.label ?? 'no album'}  q="${t.query}"`);
        }
        store.close();
        return 0;
      }
      const apiKey = apiKeyOrExit();
      if (!apiKey) return exitFor.needs_user;
      try {
        return await withLock(dataDir, 'music', async () => {
          const store = new Store(dbFile);
          const id = runId(command, now());
          const startedAt = now();
          startMusicRun(store, { id, step: command, language, startedAt, quotaDay: quotaDay(startedAt) });
          const { youtube, budget } = musicYouTube({
            store, transport: liveTransport(30_000), apiKey, runId: id, now, dailyBudgetUnits: loadCollections(root).publishing.dailyBudgetUnits,
            sportsReserve: sportsReserveAt(cfg, now()), maxUnits,
          });
          console.log(`Run ${id}: ${fmt(budget.usedAtStart)} units used today; this run stops at ${fmt(budget.limit)}.`);
          let status: MusicRunStatus = 'ok';
          const report: SearchRecoveryReport = { searched: [], rejected: 0, added: 0, remaining: 0 };
          const issues: string[] = [];
          try {
            for (const rule of rules) {
              const ch = musicChannels(cfg, language).find((c) => c.id === rule.channel)!;
              const targets = searchTargets(store, rule);
              console.log(`${ch.name}: ${targets.length} film(s) selected, ${targets.filter((t) => !t.done).length} not searched yet`);
              await recoverBySearch({ store, youtube, now, log: (l) => console.log(l) }, ch, targets, report);
            }
          } catch (err) {
            const stop = classifyStop(store, err, now());
            if (!stop) {
              status = 'failed';
              issues.push((err as Error).message);
            } else {
              status = stop.status;
              console.log(`STOPPED: ${stop.message}`);
            }
          }
          for (const i of issues) console.log(`ISSUE ${i}`);
          console.log(`
Searched ${report.searched.length} film(s): ${fmt(report.added)} new verified video(s), ${report.rejected} hit(s) rejected (other uploader or unavailable); ${report.remaining} film(s) left`);
          finishMusicRun(store, id, now(), status, { ...report, issues, units: youtube.ledger.units, calls: youtube.ledger.calls });
          console.log(`Status ${status.toUpperCase()}; ${fmt(youtube.ledger.units)} YouTube units this run ${JSON.stringify(youtube.ledger.calls)}`);
          store.close();
          return exitFor[status];
        });
      } catch (err) {
        if (err instanceof LockBusyError) {
          console.log(`${err.message} (another music run is doing the work)`);
          return 0;
        }
        throw err;
      }
    }

    case 'views': {
      const cfg = loadMusicConfig(root);
      const languages = values.lang ? [values.lang] : Object.keys(cfg.languages);
      if (languages.some((l) => !cfg.languages[l])) throw new Error(`--lang must be one of ${Object.keys(cfg.languages).join('|')}`);
      const apiKey = apiKeyOrExit();
      if (!apiKey) return exitFor.needs_user;
      try {
        return await withLock(dataDir, 'music', async () => {
          const store = new Store(dbFile);
          const id = runId(command, now());
          const startedAt = now();
          startMusicRun(store, { id, step: command, language: languages.join(','), startedAt, quotaDay: quotaDay(startedAt) });
          const { youtube, budget } = musicYouTube({
            store, transport: liveTransport(30_000), apiKey, runId: id, now, dailyBudgetUnits: loadCollections(root).publishing.dailyBudgetUnits, sportsReserve: sportsReserveAt(cfg, now()),
          });
          console.log(`Run ${id}: ${fmt(budget.usedAtStart)} units used today; this run stops at ${fmt(budget.limit)}.`);
          let status: MusicRunStatus = 'ok';
          const report = newViewsReport(startedAt);
          const issues: string[] = [];
          try {
            await collectViews({ store, youtube, now, log: (l) => console.log(l) }, trackedVideoIds(store, cfg, now(), languages), report);
          } catch (err) {
            const stop = classifyStop(store, err, now());
            if (!stop) {
              status = 'failed';
              issues.push((err as Error).message);
            } else {
              status = stop.status;
              console.log(`STOPPED: ${stop.message} (${fmt(report.read)} of ${fmt(report.tracked)} read; rerun today to finish this cycle)`);
            }
          }
          for (const i of issues) console.log(`ISSUE ${i}`);
          finishMusicRun(store, id, now(), status, { ...report, issues, units: youtube.ledger.units, calls: youtube.ledger.calls });
          console.log(`Views ${report.checkedOn}: ${fmt(report.read)} of ${fmt(report.tracked)} tracked song(s) read${report.removed ? `, ${report.removed} removed` : ''}`);
          console.log(`Status ${status.toUpperCase()}; ${fmt(youtube.ledger.units)} YouTube units this run`);
          store.close();
          return exitFor[status];
        });
      } catch (err) {
        if (err instanceof LockBusyError) {
          console.log(`${err.message} (another music run is doing the work)`);
          return 0;
        }
        throw err;
      }
    }

    case 'channels':
    case 'mirror': {
      const cfg = loadMusicConfig(root);
      let channels = musicChannels(cfg, values.lang);
      if (values.channel?.length) {
        const unknown = values.channel.filter((id) => !channels.some((c) => c.id === id));
        if (unknown.length) throw new Error(`Not a configured channel${values.lang ? ` for ${values.lang}` : ''}: ${unknown.join(', ')}`);
        channels = channels.filter((c) => values.channel!.includes(c.id));
      }
      const maxUnits = values['max-units'] === undefined ? undefined : Number(values['max-units']);
      if (maxUnits !== undefined && !(Number.isInteger(maxUnits) && maxUnits > 0)) throw new Error('--max-units must be a positive integer');
      const apiKey = apiKeyOrExit();
      if (!apiKey) return exitFor.needs_user;
      try {
        return await withLock(dataDir, 'music', async () => {
          const store = new Store(dbFile);
          const id = runId(command, now());
          const startedAt = now();
          startMusicRun(store, { id, step: command, language: values.lang, startedAt, quotaDay: quotaDay(startedAt) });
          const { youtube, budget } = musicYouTube({
            store, transport: liveTransport(30_000), apiKey, runId: id, now, dailyBudgetUnits: loadCollections(root).publishing.dailyBudgetUnits,
            sportsReserve: sportsReserveAt(cfg, now()), maxUnits,
          });
          let status: MusicRunStatus = 'ok';
          const summary: MirrorSummary = { channels: [], refreshed: 0, issues: [] };
          try {
            console.log(`Run ${id}: ${fmt(budget.usedAtStart)} units used today; this run stops at ${fmt(budget.limit)}.`);
            if (command === 'channels') {
              const infos = await youtube.channels(channels.map((c) => c.id));
              for (const ch of channels) {
                const i = infos.get(ch.id);
                if (!i) summary.issues.push(`${ch.name} (${ch.id}): NOT FOUND`);
                console.log(`  ${ch.language.padEnd(6)} ${ch.id}  ${ch.name.padEnd(18)} ${i ? `${i.title} | ${i.handle ?? '-'} | ${fmt(i.subscriberCount ?? 0)} subscribers | ${fmt(i.videoCount ?? 0)} videos | ${i.country ?? '-'}${i.title === ch.name ? '' : '  (title differs)'}` : 'NOT FOUND'}`);
              }
            } else {
              const needles = (values.playlists ?? []).map((t) => t.toLowerCase());
              await mirrorChannels(
                { store, youtube, now, log: (l) => console.log(l) },
                channels,
                {
                  refreshBefore: new Date(Date.parse(now()) - cfg.mirror.refreshAfterDays * 86_400_000).toISOString(),
                  playlistMatch: needles.length ? (title) => needles.some((n) => title.toLowerCase().includes(n)) : undefined,
                },
                summary,
              );
            }
            if (summary.issues.length) status = 'degraded';
          } catch (err) {
            const stop = classifyStop(store, err, now());
            if (!stop) {
              status = 'failed';
              summary.issues.push((err as Error).message);
            } else {
              status = stop.status;
              console.log(`STOPPED: ${stop.message}`);
            }
          }
          if (command === 'mirror') printMirror(summary);
          else for (const i of summary.issues) console.log(`ISSUE ${i}`);
          finishMusicRun(store, id, now(), status, { ...summary, units: youtube.ledger.units, calls: youtube.ledger.calls });
          console.log(`Status ${status.toUpperCase()}; ${fmt(youtube.ledger.units)} YouTube units this run ${JSON.stringify(youtube.ledger.calls)}`);
          store.close();
          return exitFor[status];
        });
      } catch (err) {
        if (err instanceof LockBusyError) {
          console.log(`${err.message} (another music run is doing the work)`);
          return 0;
        }
        throw err;
      }
    }

    default:
      console.log(USAGE);
      return command ? 2 : 0;
  }
}

// Set exitCode rather than calling process.exit (see engine/src/cli.ts: libuv assertion on Windows after fetch).
main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    console.error(`Error: ${(err as Error).message}`);
    process.exitCode = 2;
  },
);
