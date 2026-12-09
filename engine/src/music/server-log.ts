import fs from 'node:fs';
import path from 'node:path';
import { localDay } from './user-store.ts';

/**
 * The always-on dashboard's own records (docs/11-music/sharing-and-profiles.md §4): a log file per local day, 14 kept,
 * and a list of start times so Health can say how often it restarted.
 */

export const LOG_DAYS_KEPT = 14;
const STARTS_KEPT = 200;
const DAY_MS = 86_400_000;

/** A logger that appends `<time> <line>` to `<dir>/<name>-YYYY-MM-DD.log` and removes files older than `keep` days. */
export function dailyLog(dir: string, name: string, keep = LOG_DAYS_KEPT, now: () => Date = () => new Date()): (line: string) => void {
  let day = '';
  return (line: string) => {
    try {
      const t = now(), d = localDay(t);
      if (d !== day) {
        day = d;
        fs.mkdirSync(dir, { recursive: true });
        pruneLogs(dir, name, keep, t);
      }
      fs.appendFileSync(path.join(dir, `${name}-${d}.log`), `${t.toISOString()} ${line}\n`);
    } catch { /* logging never stops the server */ }
  };
}

/** Removes `<name>-YYYY-MM-DD.log` files dated more than `keep` days before `now`. */
export function pruneLogs(dir: string, name: string, keep: number, now: Date): void {
  const cutoff = localDay(new Date(now.getTime() - keep * DAY_MS));
  const re = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d{4}-\\d{2}-\\d{2})\\.log$`);
  for (const f of fs.readdirSync(dir)) {
    const d = re.exec(f)?.[1];
    if (d && d < cutoff) fs.rmSync(path.join(dir, f), { force: true });
  }
}

/** Records a start and returns the starts kept (oldest first). */
export function recordStart(file: string, at: string): string[] {
  const starts = readStarts(file);
  starts.push(at);
  const kept = starts.slice(-STARTS_KEPT);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${kept.join('\n')}\n`);
  return kept;
}

export function readStarts(file: string): string[] {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

/** Starts within the 7 days before `now`. */
export function startsWithin7Days(starts: string[], now: string): number {
  const from = Date.parse(now) - 7 * DAY_MS;
  return starts.filter((s) => Date.parse(s) >= from).length;
}
