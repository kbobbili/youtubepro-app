import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../src/config.ts';

const script = path.join(repoRoot(), 'scripts', 'run-hourly.ps1');

/** Run the hourly chain in -Simulate mode (no engine calls) and return its exit code and the steps it logged. */
function simulate(fail: string[], hidden = false): { code: number | null; steps: string[]; log: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-hourly-'));
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Simulate', '-LogDir', dir];
  if (fail.length) args.push('-SimulateFail', fail.join(','));
  const res = hidden
    ? spawnSync('wscript.exe', ['//B', '//NoLogo', path.join(repoRoot(), 'scripts', 'run-hourly-hidden.vbs'), ...args.slice(6)], { encoding: 'utf8', timeout: 30_000 })
    : spawnSync('powershell.exe', args, { encoding: 'utf8', windowsHide: true });
  const log = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('');
  fs.rmSync(dir, { recursive: true, force: true });
  return { code: res.status, steps: [...log.matchAll(/:: \[([\w-]+)\]/g)].map((m) => m[1]!), log };
}

const ALL = ['discover-nfl', 'discover-f1', 'discover-soccer', 'discover-tennis', 'discover-cricket', 'discover-nba', 'discover-mlb', 'snapshot', 'catalog', 'publish', 'diagnostic'];

it.skipIf(process.platform !== 'win32')('creates PowerShell hidden from startup, before it can flash a console', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc hidden startup '));
  try {
    fs.copyFileSync(path.join(repoRoot(), 'scripts', 'run-hourly-hidden.vbs'), path.join(dir, 'run-hourly-hidden.vbs'));
    // Inspect the Win32 startup settings, not visibility after PowerShell has hidden itself.
    fs.writeFileSync(path.join(dir, 'run-hourly.ps1'), `
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class StartupProbe {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
  public static extern void GetStartupInfoW(IntPtr info);
}
'@
$buffer = [Runtime.InteropServices.Marshal]::AllocHGlobal(104)
try {
  [StartupProbe]::GetStartupInfoW($buffer)
  $offset = if ([IntPtr]::Size -eq 8) { 60 } else { 44 }
  $flags = [Runtime.InteropServices.Marshal]::ReadInt32($buffer, $offset)
  $show = [Runtime.InteropServices.Marshal]::ReadInt16($buffer, ($offset + 4))
  @{ useShowWindow = (($flags -band 1) -ne 0); showWindow = $show } |
    ConvertTo-Json | Set-Content (Join-Path $PSScriptRoot 'startup.json')
} finally { [Runtime.InteropServices.Marshal]::FreeHGlobal($buffer) }
`);
    const res = spawnSync('wscript.exe', ['//B', '//NoLogo', path.join(dir, 'run-hourly-hidden.vbs')], { timeout: 30_000 });
    expect(res.status).toBe(0);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'startup.json'), 'utf8').replace(/^\uFEFF/, '')))
      .toEqual({ useShowWindow: true, showWindow: 0 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe.skipIf(process.platform !== 'win32').each([false, true])('hourly chain (hidden launcher: %s)', (hidden) => {
  it('runs every step and exits 0 when all succeed', () => {
    const r = simulate([], hidden);
    expect(r.code).toBe(0);
    expect(r.steps).toEqual(ALL);
    expect(r.log).toMatch(/CHAIN OK/);
  });

  it("a failed sport's discovery does not stop the catalog (it marks only that sport's collections incomplete), but the run exits non-zero", () => {
    const r = simulate(['discover-nfl'], hidden);
    expect(r.code).toBe(3);
    expect(r.steps).toEqual(ALL);
    expect(r.log).toMatch(/CHAIN DONE WITH FAILURES: discover-nfl=3/);
  });

  it('a catalog that fails to build is a gate: publishing never runs', () => {
    const r = simulate(['catalog'], hidden);
    expect(r.code).toBe(3);
    expect(r.steps).toEqual(ALL.filter((s) => s !== 'publish'));
    expect(r.log).toMatch(/GATE FAILED: \[catalog\] exit=3; skipped: publish/);
  });

  it('a diagnostic-only failure never affects the exit code', () => {
    const r = simulate(['diagnostic'], hidden);
    expect(r.code).toBe(0);
    expect(r.steps).toEqual(ALL);
  });
});
