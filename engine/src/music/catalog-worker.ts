import { serialize } from 'node:v8';
import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';
import zlib from 'node:zlib';
import { Store } from '../store.ts';
import { listenerView } from './admin.ts';
import type { MusicConfig } from './config.ts';
import { catalogTag, dashboardData, formatTimings, personKit, timed, type DashboardData, type Timings } from './dashboard.ts';
import { readCorrections, reconciledCorrections, type PlayableSong } from './user-store.ts';

/**
 * Muzic's catalog worker (performance-optimizations.md P1): builds the catalog off the server's thread, so no request
 * ever waits behind a build. It only reads: the engine database and user.db are opened read-only and stay open (their
 * page caches keep the catalog's rows warm between builds). Mood corrections are reconciled in memory; the main thread
 * writes the same moves, and everyone's favorites reconcile, before it serves the result, so only one thread ever
 * writes user.db.
 */

/** One role's catalog as served: its version, and the JSON as is, Brotli and gzip. */
export interface RoleBytes { etag: string; raw: Uint8Array; br: Uint8Array; gzip: Uint8Array }

export interface BuiltGeneration {
  /** The start of the hour it was built against (the catalog's clock). */
  at: string;
  owner: RoleBytes;
  listener: RoleBytes;
  /** The person kit (dashboard.ts PersonKit), v8-serialized so the main thread can time taking it in. */
  kit: Uint8Array;
  /** Per language, the songs the catalog plays: the main thread reconciles user.db against them before the swap. */
  playable: Record<string, PlayableSong[]>;
  /** Milliseconds per step: build, tag, json, compress, kit; and the build's sections. */
  steps: string;
  build: string;
}

export interface BuildRequest { id: number; cfg: MusicConfig; dailyBudgetUnits: number; at: string; delayMs?: number }

/** Bytes that own their whole buffer, so they can be transferred to the main thread instead of copied. */
const own = (b: Uint8Array): Uint8Array => (b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? b : new Uint8Array(b));

function roleBytes(view: DashboardData | ReturnType<typeof listenerView<DashboardData>>, t: Timings): RoleBytes {
  const etag = timed(t, 'tag', () => catalogTag(view as DashboardData));
  const raw = timed(t, 'json', () => Buffer.from(JSON.stringify({ ...view, etag })));
  const br = timed(t, 'compress', () => zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }));
  const gzip = timed(t, 'compress', () => zlib.gzipSync(raw, { level: 6 }));
  return { etag, raw: own(raw), br: own(br), gzip: own(gzip) };
}

/**
 * One generation: the catalog built with the corrected moods, the owner's and the listener's version of it, each hashed
 * and compressed, and the person kit. `userDb` null: no user.db (no corrections; Health shows none).
 */
export function buildGeneration(store: Store, userDb: DatabaseSync | null, r: Omit<BuildRequest, 'id'>): BuiltGeneration {
  const steps: Timings = new Map(), build: Timings = new Map();
  const corrections = userDb ? (language: string, songs: PlayableSong[]) => reconciledCorrections(readCorrections(userDb, language), songs) : undefined;
  const data = timed(steps, 'build', () => dashboardData(store, r.cfg, r.at, { dailyBudgetUnits: r.dailyBudgetUnits, corrections, timings: build }));
  const owner = roleBytes(data, steps);
  const listener = roleBytes(listenerView(data), steps);
  const kit = timed(steps, 'kit', () => own(serialize(personKit(data))));
  const playable: Record<string, PlayableSong[]> = {};
  for (const L of data.languages) if (!L.preview) playable[L.language] = L.years.flatMap((y) => y.songs.map((s) => ({ tmdbId: s.tmdbId, songKey: s.songKey, videoId: s.videoId })));
  return { at: r.at, owner, listener, kit, playable, steps: formatTimings(steps), build: formatTimings(build) };
}

// ---- The worker's message loop (only when started as a worker) ------------------------------------------------------

if (parentPort && workerData?.catalogWorker) {
  const port = parentPort;
  const { dbFile, userDbFile } = workerData as { dbFile: string; userDbFile: string | null };
  let store: Store | null = null, userDb: DatabaseSync | null = null;
  port.on('message', (r: BuildRequest) => {
    try {
      store ??= new Store(dbFile, { readOnly: true });
      if (userDbFile && !userDb) {
        userDb = new DatabaseSync(userDbFile, { readOnly: true });
        userDb.exec('PRAGMA busy_timeout = 5000;');
      }
      if (r.delayMs) {
        // Tests: a slow build, holding a read on user.db the whole time (a reader never blocks the main thread's writes).
        userDb?.exec('BEGIN');
        userDb?.prepare('SELECT COUNT(*) FROM mood_corrections').get();
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, r.delayMs);
        userDb?.exec('COMMIT');
      }
      const g = buildGeneration(store, userDb, r);
      port.postMessage({ id: r.id, ok: true, g }, [g.owner.raw, g.owner.br, g.owner.gzip, g.listener.raw, g.listener.br, g.listener.gzip, g.kit].map((b) => b.buffer as ArrayBuffer));
    } catch (err) {
      // Open again next time: the database may have been migrated or replaced underneath.
      try { store?.close(); } catch { /* already closed */ }
      try { userDb?.close(); } catch { /* already closed */ }
      store = null; userDb = null;
      port.postMessage({ id: r.id, ok: false, error: (err as Error).stack ?? (err as Error).message });
    }
  });
}
