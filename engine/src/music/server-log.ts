import fs from 'node:fs';
import path from 'node:path';
import { localDay } from './user-store.ts';

/**
 * The always-on dashboard's own records (docs/11-music/sharing-and-profiles.md §4) and the one shared daily log.
 *
 * Every process writes to the same file per local day, `data/logs/YYYY-MM-DD.log`: the Muzic server `[muzic]`, its
 * start script `[service]`, the hourly sports chain `[sports]` and the weekly music run `[music-weekly]`
 * (scripts/log.ps1 is the PowerShell side). 14 days are kept; every writer prunes. Appends are atomic per write, so
 * concurrent writers interleave whole lines or blocks, never characters.
 */

export const LOG_DAYS_KEPT = 14;
const STARTS_KEPT = 200;
const DAY_MS = 86_400_000;

/** A logger that appends `<time> [<tag>] <line>` to `<dir>/YYYY-MM-DD.log` and removes days older than `keep`. */
export function dailyLog(dir: string, tag: string, keep = LOG_DAYS_KEPT, now: () => Date = () => new Date()): (line: string) => void {
  let day = '';
  return (line: string) => {
    const t = now(), d = localDay(t);
    try {
      if (d !== day) {
        day = d;
        fs.mkdirSync(dir, { recursive: true });
        pruneLogs(dir, keep, t);
      }
    } catch { /* a failed prune never stops the line */ }
    const file = path.join(dir, `${d}.log`), text = `${t.toISOString()} [${tag}] ${line}\n`;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        fs.appendFileSync(file, text); // flag 'a': an atomic append, safe beside the PowerShell writers
        return;
      } catch { /* another writer held the file for a moment: try again */ }
    }
    // logging never stops the server
  };
}

/** Removes `YYYY-MM-DD.log` files dated more than `keep` days before `now`. Other files are never touched. */
export function pruneLogs(dir: string, keep: number, now: Date): void {
  const cutoff = localDay(new Date(now.getTime() - keep * DAY_MS));
  for (const f of fs.readdirSync(dir)) {
    const d = /^(\d{4}-\d{2}-\d{2})\.log$/.exec(f)?.[1];
    if (d && d < cutoff) fs.rmSync(path.join(dir, f), { force: true });
  }
}

/**
 * Where the service's raw console output goes (start-music-dashboard.ps1 redirects Node there): outside data/logs,
 * because Windows holds the files open while the server runs. The start script folds anything in them into the daily
 * log before the next start; `pnpm music prod` prints them when the service fails to come up.
 */
export function serviceOutputFiles(): string[] {
  const dir = process.env.TEMP ?? process.env.TMP ?? '.';
  return [path.join(dir, 'muzic-service.out'), path.join(dir, 'muzic-service.err')];
}

/** Records a start in `{ "starts": [iso, …] }` and returns the starts kept (oldest first). */
export function recordStart(file: string, at: string): string[] {
  const starts = readStarts(file);
  starts.push(at);
  const kept = starts.slice(-STARTS_KEPT);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ starts: kept }, null, 2)}\n`);
  return kept;
}

export function readStarts(file: string): string[] {
  try {
    const { starts } = JSON.parse(fs.readFileSync(file, 'utf8')) as { starts?: unknown };
    return Array.isArray(starts) ? starts.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

/** Starts within the 7 days before `now`. */
export function startsWithin7Days(starts: string[], now: string): number {
  const from = Date.parse(now) - 7 * DAY_MS;
  return starts.filter((s) => Date.parse(s) >= from).length;
}
