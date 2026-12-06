import type { MixEntry, MixSource } from './user-store.ts';

/**
 * The Daily Mix (docs/11-music/dashboard-home.md §5): one mix of N songs a day per language, drawn from three pools.
 * Pure: the caller supplies the pools, yesterday's mix and the random source; storing it is the user store's job.
 *
 * Rules (§5.2): weighted picks (more views, more likely; any song can be picked); no New hits or All-time hits song from
 * yesterday's mix; a song counts once (Favorites first, then New hits, then All-time hits); at most about a third of
 * the favorites, the unused share going to New hits; no film twice in a row, sources interleaved; when a pool falls
 * short: (1) pick after removing duplicates and yesterday's songs, (2) give the missing songs to New hits, then
 * All-time hits, (3) allow yesterday's songs again, (4) make a shorter mix.
 */

export interface MixSong {
  tmdbId: number;
  songKey: string;
  videoId: string;
  film: string;
  views: number;
}

export interface MixInput {
  /** The whole This Year list (last 12 months, any mood). */
  newHits: MixSong[];
  /** The listener's hearted songs that play now, album-only songs included. */
  favorites: MixSong[];
  /** The All-time hits × mood lists together (top 50 per mood). */
  allTime: MixSong[];
  /** Song keys in yesterday's mix. */
  yesterday: Set<string>;
  size?: number;
  /** Target shares (hypotheses, §5.1). */
  shares?: { new: number; favorite: number; allTime: number };
  random?: () => number;
}

export const MIX_SIZE = 50;
export const MIX_SHARES = { new: 0.4, favorite: 0.3, allTime: 0.3 };

const keyOf = (s: MixSong) => `${s.tmdbId}\u0000${s.songKey}`;

/**
 * Weighted sample without replacement (Efraimidis–Spirakis): key = u^(1/w), keep the k largest. Weight is the square
 * root of views: the most viewed songs are favoured without one billion-view song crowding out the rest every day.
 */
function weightedPick(pool: MixSong[], k: number, random: () => number): MixSong[] {
  if (k <= 0 || !pool.length) return [];
  return pool
    .map((s) => ({ s, key: Math.pow(Math.max(random(), 1e-12), 1 / Math.max(1, Math.sqrt(Math.max(0, s.views)))) }))
    .sort((a, b) => b.key - a.key)
    .slice(0, k)
    .map((x) => x.s);
}

export function makeDailyMix(i: MixInput): MixEntry[] {
  const n = i.size ?? MIX_SIZE, shares = i.shares ?? MIX_SHARES, random = i.random ?? Math.random;
  const taken = new Set<string>();
  const uniq = (xs: MixSong[]) => xs.filter((s) => { const k = keyOf(s); if (taken.has(k)) return false; taken.add(k); return true; });
  // A song counts once: Favorites, then New hits, then All-time hits.
  const fav = uniq(i.favorites), news = uniq(i.newHits), all = uniq(i.allTime);

  const favTarget = Math.min(Math.round(n * shares.favorite), Math.ceil(fav.length / 3));
  const newTarget = Math.round(n * shares.new) + (Math.round(n * shares.favorite) - favTarget);
  const allTarget = Math.max(0, n - newTarget - favTarget);
  const fresh = (xs: MixSong[]) => xs.filter((s) => !i.yesterday.has(s.songKey));

  // (1) Each pool after removing duplicates and yesterday's songs (Favorites are exempt from the yesterday rule).
  const picked: Record<MixSource, MixSong[]> = { favorite: weightedPick(fav, favTarget, random), new: [], all_time: [] };
  const left = { new: fresh(news), all_time: fresh(all) };
  const take = (src: 'new' | 'all_time', k: number) => {
    const got = weightedPick(left[src], k, random);
    const ks = new Set(got.map(keyOf));
    left[src] = left[src].filter((s) => !ks.has(keyOf(s)));
    picked[src].push(...got);
    return got.length;
  };
  take('new', newTarget);
  take('all_time', allTarget);
  const missing = () => n - picked.favorite.length - picked.new.length - picked.all_time.length;
  // (2) Missing songs go to New hits first, then All-time hits.
  take('new', missing());
  take('all_time', missing());
  // (3) Allow yesterday's songs again.
  if (missing() > 0) {
    const used = new Set([...picked.new, ...picked.all_time].map(keyOf));
    left.new = news.filter((s) => !used.has(keyOf(s)));
    left.all_time = all.filter((s) => !used.has(keyOf(s)));
    take('new', missing());
    take('all_time', missing());
  }
  // (4) Whatever is still missing makes a shorter mix.
  return interleave(picked, random);
}

/**
 * Order: sources interleaved in proportion (the source furthest behind its share goes next), never the same film twice
 * in a row when another song can go there instead.
 */
function interleave(picked: Record<MixSource, MixSong[]>, random: () => number): MixEntry[] {
  const queues = Object.fromEntries(Object.entries(picked).map(([k, v]) => [k, [...v]])) as Record<MixSource, MixSong[]>;
  const total = Object.values(queues).reduce((a, q) => a + q.length, 0);
  const share = Object.fromEntries(Object.entries(queues).map(([k, q]) => [k, total ? q.length / total : 0])) as Record<MixSource, number>;
  const used: Record<MixSource, number> = { new: 0, favorite: 0, all_time: 0 };
  const out: MixEntry[] = [];
  let lastFilm: number | null = null;
  for (let pos = 0; pos < total; pos++) {
    const order = (Object.keys(queues) as MixSource[]).filter((s) => queues[s].length)
      .sort((a, b) => (share[b] * (pos + 1) - used[b]) - (share[a] * (pos + 1) - used[a]) || random() - 0.5);
    let chosen: { src: MixSource; idx: number } | null = null;
    for (const src of order) {
      const idx = queues[src].findIndex((s) => s.tmdbId !== lastFilm);
      if (idx >= 0) { chosen = { src, idx }; break; }
    }
    chosen ??= { src: order[0]!, idx: 0 }; // only one film left anywhere
    const [s] = queues[chosen.src].splice(chosen.idx, 1);
    used[chosen.src]++;
    lastFilm = s!.tmdbId;
    out.push({ position: pos + 1, tmdbId: s!.tmdbId, songKey: s!.songKey, videoId: s!.videoId, source: chosen.src });
  }
  return out;
}

/** A seeded random source (mulberry32), for tests and reproducible runs. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
