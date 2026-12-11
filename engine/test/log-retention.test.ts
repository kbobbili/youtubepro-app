import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../src/config.ts';
import { dailyLog } from '../src/music/server-log.ts';
import { localDay } from '../src/music/user-store.ts';

/** The local day `n` days before today, as every writer names the shared daily log. */
const daysAgo = (n: number) => localDay(new Date(Date.now() - n * 86_400_000));
const ps = (file: string, ...args: string[]) => ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, ...args];

/** Seed a log folder, run the script in -Simulate mode against it, and return the folder and the files left. */
function runWith(scriptName: string, seed: string[]): { left: string[]; today: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-logs-'));
  try {
    for (const f of seed) fs.writeFileSync(path.join(dir, f), 'x');
    const res = spawnSync('powershell.exe', ps(path.join(repoRoot(), 'scripts', scriptName), '-Simulate', '-LogDir', dir), { encoding: 'utf8', windowsHide: true });
    expect(res.status).toBe(0);
    return { left: fs.readdirSync(dir).sort(), today: fs.readFileSync(path.join(dir, `${daysAgo(0)}.log`), 'utf8') };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const others = ['notes.txt', `music-${daysAgo(200)}.log`, `dashboard-${daysAgo(200)}.log`];

describe.skipIf(process.platform !== 'win32')('the shared daily log, PowerShell writers', () => {
  it.each([
    ['run-hourly.ps1', 'sports'],
    ['run-music-weekly.ps1', 'music-weekly'],
  ])('%s writes tagged lines to today\'s file and keeps 14 days of daily logs, nothing else touched', (script, tag) => {
    const { left, today } = runWith(script, [`${daysAgo(15)}.log`, `${daysAgo(120)}.log`, `${daysAgo(13)}.log`, ...others]);
    expect(left).toEqual([`${daysAgo(0)}.log`, `${daysAgo(13)}.log`, ...others].sort());
    expect(today).toMatch(new RegExp(`^\\S+Z \\[${tag}\\] `, 'm'));
    expect(today.charCodeAt(0)).not.toBe(0xfeff); // no byte-order mark
  });

  it('the server and a PowerShell job writing at the same moment both land whole, never mixed', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-logs-'));
    try {
      const script = path.join(dir, 'burst.ps1');
      fs.writeFileSync(script, `. '${path.join(repoRoot(), 'scripts', 'log.ps1')}'\n1..200 | ForEach-Object { Write-DailyLog '${dir}' ("ps line $_ " + ('p' * 300) + "\`nps second line $_") }\n`);
      const job = spawn('powershell.exe', ps(script), { windowsHide: true });
      const log = dailyLog(dir, 'muzic');
      const until = Date.now() + 1500;
      let n = 0;
      while (Date.now() < until) log(`node line ${n++} ${'n'.repeat(300)}`);
      expect(await new Promise((r) => job.on('exit', r))).toBe(0);
      const lines = fs.readFileSync(path.join(dir, `${daysAgo(0)}.log`), 'utf8').split('\n').filter(Boolean);
      expect(lines.filter((l) => /^ps line \d+ p{300}$/.test(l))).toHaveLength(200);
      expect(lines.filter((l) => /^ps second line \d+$/.test(l))).toHaveLength(200);
      expect(lines.filter((l) => /^\S+Z \[muzic\] node line \d+ n{300}$/.test(l))).toHaveLength(n);
      expect(lines).toHaveLength(400 + n);
      // A block is written in one append: its second line always follows its first.
      lines.forEach((l, i) => { const m = /^ps line (\d+) /.exec(l); if (m) expect(lines[i + 1]).toBe(`ps second line ${m[1]}`); });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
