import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { deserialize } from 'node:v8';
import { Worker } from 'node:worker_threads';
import type { BuildRequest, BuiltGeneration } from './catalog-worker.ts';
import type { MusicConfig } from './config.ts';
import type { PersonKit } from './dashboard.ts';
import type { PlayableSong } from './user-store.ts';

/**
 * The catalog as the server serves it (performance-optimizations.md P1): built in a worker thread, kept as one
 * generation at a time, and swapped in one step. Requests read the current generation and never wait for a build,
 * except the first after a start (there is none yet) and a person's reload right after their own mood correction.
 */

/** One role's catalog: its version and the bytes per encoding. */
export interface ServedRole { etag: string; raw: Buffer; br: Buffer; gzip: Buffer }

export interface Generation {
  /** The start of the hour the catalog was built against. */
  at: string;
  owner: ServedRole;
  listener: ServedRole;
  kit: PersonKit;
}

/** Why a build started (logged). */
export type Trigger = 'start' | 'hour' | 'database' | 'config' | 'mood' | 'retry' | 'queued';

export interface CatalogCacheOptions {
  dbFile: string;
  /** null: no user.db (no corrections, nothing to reconcile). */
  userDbFile: string | null;
  cfg: () => MusicConfig;
  dailyBudgetUnits: number;
  log: (line: string) => void;
  /**
   * Before a new generation is served, on the main thread: write the reconciles it was built with (mood corrections,
   * everyone's favorites) to user.db. The only writer of user.db is the main thread.
   */
  reconcile: (playable: Record<string, PlayableSong[]>) => void;
  /** Files whose change rebuilds the catalog (config/music.yaml, config/collections.yaml); none in tests. */
  configFiles?: string[];
  /** The clock (tests). */
  now?: () => number;
  /** Tests: every build takes this long in the worker, holding a read on user.db. */
  buildDelayMs?: number;
  /** Build at once (the services), rather than on the first request that needs the catalog (tests). */
  buildAtStart?: boolean;
}

const HOUR_MS = 3_600_000;
const WORKER = new URL('./catalog-worker.mjs', import.meta.url);

const toBuffer = (u: Uint8Array): Buffer => Buffer.from(u.buffer, u.byteOffset, u.byteLength);
const served = (r: BuiltGeneration['owner']): ServedRole => ({ etag: r.etag, raw: toBuffer(r.raw), br: toBuffer(r.br), gzip: toBuffer(r.gzip) });

export class CatalogCache {
  private gen: Generation | null = null;
  private worker: Worker | null = null;
  private building = false;
  /** Builds asked for, and the last one a finished build covered: a trigger during a build gives exactly one more. */
  private asked = 0;
  private covered = 0;
  private waiters: { seq: number; done: () => void }[] = [];
  private firstTry: Promise<void>;
  private resolveFirst!: () => void;
  /** The engine database's change counter, on a reader of its own that stays open (no writes, microseconds a check). */
  private readonly watch: DatabaseSync;
  private seenVersion = -1;
  private seenHour = -1;
  private seenConfig = '';
  private readonly timer: NodeJS.Timeout;
  private closed = false;
  private nextId = 0;
  private pending: { id: number; resolve: (m: { ok: true; g: BuiltGeneration } | { ok: false; error: string }) => void } | null = null;
  /** Builds done and how long the last one blocked the main thread (Health, tests). */
  stats = { builds: 0, failures: 0, lastBlockMs: 0, lastBuildMs: 0 };

  constructor(private readonly o: CatalogCacheOptions) {
    this.firstTry = new Promise((r) => { this.resolveFirst = r; });
    this.watch = new DatabaseSync(o.dbFile, { readOnly: true });
    this.seenConfig = this.configStamp();
    this.timer = setInterval(() => { if (this.asked) this.check(); }, 60_000);
    this.timer.unref();
    if (o.buildAtStart) this.trigger('start');
  }

  /** The current generation, or null before the first build finished. */
  current(): Generation | null {
    return this.gen;
  }

  /** The current generation; right after a start, waits for the first build. Null when that build failed. */
  async ready(): Promise<Generation | null> {
    if (!this.asked) this.trigger('start');
    if (!this.gen) await this.firstTry;
    return this.gen;
  }

  /** Ask for a build. A build already running finishes first and then exactly one more runs. Returns the build's number. */
  trigger(why: Trigger): number {
    const seq = ++this.asked;
    if (this.building) this.o.log(`dashboard: catalog rebuild queued (${why})`);
    else void this.run(why);
    return seq;
  }

  /** Resolves once a build that started after build number `seq` was asked for has finished (or failed). */
  until(seq: number): Promise<void> {
    if (this.covered >= seq || this.closed) return Promise.resolve();
    return new Promise((done) => this.waiters.push({ seq, done }));
  }

  /**
   * Starts a build when the catalog may be out of date: the hour turned (it is built against the start of the hour),
   * the engine database changed (`PRAGMA data_version`: a weekly run, a refresh, quota spent; exact, unlike file times
   * on Windows), or a config file changed. Cheap: run on every /api/state and once a minute.
   */
  check(): void {
    if (this.closed) return;
    if (!this.asked) { this.trigger('start'); return; }
    if (!this.gen && !this.building) { this.trigger('retry'); return; } // the first build failed: try again
    const hour = Math.floor(this.clock() / HOUR_MS);
    const version = this.dataVersion();
    const config = this.configStamp();
    const why: Trigger | null = version !== this.seenVersion ? 'database' : config !== this.seenConfig ? 'config' : hour !== this.seenHour ? 'hour' : null;
    if (!why) return;
    this.seenVersion = version; this.seenConfig = config; this.seenHour = hour;
    this.trigger(why);
  }

  /** Stops the worker; resolves once it has exited, so its database files are closed (Windows keeps open files). */
  async close(): Promise<void> {
    this.closed = true;
    clearInterval(this.timer);
    const w = this.worker;
    this.worker = null;
    try { this.watch.close(); } catch { /* already closed */ }
    for (const x of this.waiters.splice(0)) x.done();
    this.resolveFirst();
    if (w) await w.terminate();
  }

  private clock(): number {
    return this.o.now ? this.o.now() : Date.now();
  }

  private dataVersion(): number {
    return (this.watch.prepare('PRAGMA data_version').get() as { data_version: number }).data_version;
  }

  private configStamp(): string {
    return (this.o.configFiles ?? []).map((f) => { try { return String(fs.statSync(f).mtimeMs); } catch { return '-'; } }).join('|');
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(WORKER, { workerData: { catalogWorker: true, dbFile: this.o.dbFile, userDbFile: this.o.userDbFile } });
    w.unref();
    w.on('message', (m: { id: number; ok: true; g: BuiltGeneration } | { id: number; ok: false; error: string }) => {
      if (this.pending?.id === m.id) { const p = this.pending; this.pending = null; p.resolve(m); }
    });
    const lost = (why: string) => {
      if (this.worker !== w) return;
      this.worker = null;
      if (!this.closed) this.o.log(`dashboard: catalog worker stopped (${why})`);
      if (this.pending) { const p = this.pending; this.pending = null; p.resolve({ ok: false, error: `worker stopped (${why})` }); }
    };
    w.on('error', (err) => lost(err.stack ?? err.message));
    w.on('exit', (code) => lost(`exit ${code}`));
    this.worker = w;
    return w;
  }

  private async run(why: Trigger): Promise<void> {
    if (this.building || this.closed) return;
    this.building = true;
    const seq = this.asked, t0 = performance.now();
    // What this build covers: the database as it is now, the config now, this hour.
    const real = this.clock();
    this.seenVersion = this.dataVersion(); this.seenConfig = this.configStamp(); this.seenHour = Math.floor(real / HOUR_MS);
    const at = new Date(real - (real % HOUR_MS)).toISOString();
    let note = '';
    try {
      const req: BuildRequest = { id: ++this.nextId, cfg: this.o.cfg(), dailyBudgetUnits: this.o.dailyBudgetUnits, at, delayMs: this.o.buildDelayMs };
      const worker = this.ensureWorker();
      const m = await new Promise<{ ok: true; g: BuiltGeneration } | { ok: false; error: string }>((resolve) => {
        this.pending = { id: req.id, resolve };
        worker.postMessage(req);
      });
      if (this.closed) return;
      if (!m.ok) throw new Error(m.error);
      // Taking it in blocks the main thread: measured (P1 exit: under ~100 ms).
      const b0 = performance.now();
      const kit = deserialize(toBuffer(m.g.kit)) as PersonKit;
      const r0 = performance.now();
      this.o.reconcile(m.g.playable);
      const r1 = performance.now();
      this.gen = { at: m.g.at, owner: served(m.g.owner), listener: served(m.g.listener), kit }; // the swap: one step
      const block = performance.now() - b0;
      this.stats = { ...this.stats, builds: this.stats.builds + 1, lastBlockMs: block, lastBuildMs: performance.now() - t0 };
      const kb = (n: number) => `${Math.round(n / 1000)} KB`;
      note = `dashboard: catalog built (${why}) in ${Math.round(performance.now() - t0)} ms (${m.g.steps}) · main thread ${Math.round(block)} ms`
        + ` (kit ${Math.round(r0 - b0)}, reconcile ${Math.round(r1 - r0)}) · build: ${m.g.build}`
        + ` · owner ${kb(m.g.owner.raw.byteLength)} → ${kb(m.g.owner.br.byteLength)} br, listener ${kb(m.g.listener.raw.byteLength)} → ${kb(m.g.listener.br.byteLength)} br`;
    } catch (err) {
      // Keep serving the last good generation; the next trigger tries again.
      this.stats = { ...this.stats, failures: this.stats.failures + 1 };
      note = `dashboard: catalog build failed (${why}), ${this.gen ? 'still serving the last one' : 'nothing to serve yet'}: ${(err as Error).message}`;
    } finally {
      this.building = false;
      this.covered = Math.max(this.covered, seq);
      if (note) this.o.log(note);
      this.resolveFirst();
      const done = this.waiters.filter((w) => w.seq <= this.covered);
      this.waiters = this.waiters.filter((w) => w.seq > this.covered);
      for (const w of done) w.done();
      if (!this.closed && this.asked > seq) void this.run('queued');
    }
  }
}
