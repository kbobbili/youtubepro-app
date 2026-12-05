import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LockBusyError, withLock } from '../src/lock.ts';

const dirs: string[] = [];
const children: { kill: () => void }[] = [];
afterEach(() => {
  children.splice(0).forEach((c) => c.kill());
  dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
});

function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-lock-'));
  dirs.push(d);
  return d;
}

/** A live process that is not us, to stand in for another engine run holding the lock. */
function liveProcess(): number {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  children.push(child);
  return child.pid!;
}

describe('engine lock', () => {
  it('runs the work, then releases the lock', async () => {
    const dir = tmp();
    const out = await withLock(dir, 'engine', async () => {
      expect(fs.readFileSync(path.join(dir, 'engine.lock'), 'utf8')).toBe(String(process.pid));
      return 42;
    });
    expect(out).toBe(42);
    expect(fs.existsSync(path.join(dir, 'engine.lock'))).toBe(false);
  });

  it('releases the lock when the work fails', async () => {
    const dir = tmp();
    await expect(withLock(dir, 'engine', async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(fs.existsSync(path.join(dir, 'engine.lock'))).toBe(false);
  });

  it('reclaims a stale lock left by a dead process', async () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'engine.lock'), '999999999');
    expect(await withLock(dir, 'engine', async () => 'ran')).toBe('ran');
  });

  it('fails immediately on a live holder when not waiting', async () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'engine.lock'), String(liveProcess()));
    await expect(withLock(dir, 'engine', async () => 'ran')).rejects.toBeInstanceOf(LockBusyError);
  });

  it('waits for a live holder to release, then runs', async () => {
    const dir = tmp();
    const file = path.join(dir, 'engine.lock');
    const pid = liveProcess();
    fs.writeFileSync(file, String(pid));
    const waitedFor: number[] = [];
    setTimeout(() => fs.rmSync(file), 150);
    const out = await withLock(dir, 'engine', async () => 'ran', { waitMs: 5000, pollMs: 20, onWait: (p) => waitedFor.push(p) });
    expect(out).toBe('ran');
    expect(waitedFor).toEqual([pid]); // reported once
  });

  it('gives up after the wait limit and leaves the holder\'s lock in place', async () => {
    const dir = tmp();
    const file = path.join(dir, 'engine.lock');
    const pid = liveProcess();
    fs.writeFileSync(file, String(pid));
    const started = Date.now();
    await expect(withLock(dir, 'engine', async () => 'ran', { waitMs: 200, pollMs: 20 })).rejects.toThrow(/in progress .*after waiting/);
    expect(Date.now() - started).toBeGreaterThanOrEqual(190);
    expect(fs.readFileSync(file, 'utf8')).toBe(String(pid));
  });

  it('serializes two waiting runs in the same process', async () => {
    const dir = tmp();
    const order: string[] = [];
    const run = (name: string) =>
      withLock(dir, 'engine', async () => {
        order.push(`${name}:start`);
        await new Promise((r) => setTimeout(r, 50));
        order.push(`${name}:end`);
      }, { waitMs: 5000, pollMs: 10 });
    // Our own PID is "alive", so the second run waits rather than reclaiming.
    await Promise.all([run('a'), new Promise((r) => setTimeout(r, 5)).then(() => run('b'))]);
    expect(order).toEqual(['a:start', 'a:end', 'b:start', 'b:end']);
  });
});
