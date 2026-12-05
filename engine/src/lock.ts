import fs from 'node:fs';
import path from 'node:path';

export class LockBusyError extends Error {}

export interface LockOptions {
  /** How long to wait for a live holder to finish before giving up. 0 fails immediately. */
  waitMs?: number;
  pollMs?: number;
  /** Called once when the lock is held by a live process and the caller starts waiting. */
  onWait?: (holderPid: number) => void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Exclusive lock file `<dir>/<name>.lock` holding the owner's PID. A lock whose PID is dead (or unreadable) is
 * stale and reclaimed. A live holder is waited for up to `waitMs` (ADR-021: sports waits about 60 s for a music
 * publish slice instead of failing); after that the call fails with LockBusyError, so runs never overlap.
 */
export async function withLock<T>(dir: string, name: string, fn: () => Promise<T>, o: LockOptions = {}): Promise<T> {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}.lock`);
  const deadline = Date.now() + (o.waitMs ?? 0);
  let waiting = false;
  for (;;) {
    try {
      fs.writeFileSync(file, String(process.pid), { flag: 'wx' });
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
    let pid = NaN;
    try {
      pid = Number(fs.readFileSync(file, 'utf8'));
    } catch {
      continue; // released between our attempt and the read: try again
    }
    if (!isAlive(pid)) {
      fs.rmSync(file, { force: true });
      continue;
    }
    if (Date.now() >= deadline) {
      throw new LockBusyError(`Another ${name} run is in progress (pid ${pid})${waiting ? ` after waiting ${Math.round((o.waitMs ?? 0) / 1000)}s` : ''}; exiting without running.`);
    }
    if (!waiting) o.onWait?.(pid);
    waiting = true;
    await sleep(Math.min(o.pollMs ?? 1000, Math.max(0, deadline - Date.now())));
  }
  try {
    return await fn();
  } finally {
    fs.rmSync(file, { force: true });
  }
}
