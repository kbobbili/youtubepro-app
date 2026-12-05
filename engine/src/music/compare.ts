import { filmsFor, tagsFor, type MusicTag } from './store.ts';
import {
  ClaudeUnavailable, emptyMoodReport, emptyUsage, isPriced, loadTracklists, moodPass, tagChunks, tagDoneFor, usageRecorder, yearCandidates,
  type Candidate, type TagDeps, type UsageTotals,
} from './tag.ts';
import { norm } from './text.ts';

/**
 * Model comparison (cost decision, docs/11-music/plan.md §4 Claude cost): tag a year's candidates with other models,
 * in memory only, and measure agreement with the stored tags (the reference model). Stored tags are never changed.
 */

export interface Agreement { agree: number; total: number }

export interface ModelComparison {
  model: string;
  priced: boolean;
  videos: number;
  answered: number;
  seconds: number;
  usage: UsageTotals;
  /** Projected cost of tagging every candidate of the year with this model. */
  projectedYearUsd: number;
  perVideo: { film: Agreement; usable: Agreement; song: Agreement; songVerified: Agreement; kind: Agreement; mood: Agreement; publishedMood: Agreement };
  perSong: {
    referenceSongs: number;
    modelSongs: number;
    /** Songs found by both (same film, same normalized name). */
    shared: number;
    /** Majority mood per shared song. */
    mood: Agreement;
    publishedMood: Agreement;
  };
  examples: { field: string; title: string; reference: string; model: string }[];
  issues: string[];
}

export interface CompareDeps extends Omit<TagDeps, 'model' | 'moodModel'> {
  /** Each entry is `PARSE+MOOD` models, or one model for both. */
  models: string[];
  /** Published playlist per tagged mood (config `moods`). */
  moodMap: Record<string, string>;
  /** Compare a spread sample of at most this many videos (default: every tagged candidate). */
  limit?: number;
  examplesPerField?: number;
  clock?: () => number;
}

const pct = (a: Agreement) => (a.total ? a.agree / a.total : 1);
export const formatAgreement = (a: Agreement): string => `${(pct(a) * 100).toFixed(1)}% (${a.agree}/${a.total})`;

/** Evenly spread sample, deterministic: keeps the year's spread of films and channels. */
export function spreadSample<T>(items: T[], limit?: number): T[] {
  if (!limit || items.length <= limit) return items;
  const step = items.length / limit;
  return Array.from({ length: limit }, (_, i) => items[Math.floor(i * step)]!);
}

const usable = (t: MusicTag | undefined) => !!t && t.excludedReason === null && t.song !== null;
const songKey = (t: MusicTag) => `${t.tmdbId}|${norm(t.song!)}`;

function majorityMoods(tags: MusicTag[]): Map<string, string> {
  const counts = new Map<string, Map<string, number>>();
  for (const t of tags) {
    if (!usable(t) || !t.mood) continue;
    const m = counts.get(songKey(t)) ?? counts.set(songKey(t), new Map()).get(songKey(t))!;
    m.set(t.mood, (m.get(t.mood) ?? 0) + 1);
  }
  // Ties break alphabetically so the result is stable.
  return new Map([...counts].map(([k, m]) => [k, [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0]]));
}

/** Pure scoring of one model's tags against the reference tags for the same videos. */
export function scoreAgainstReference(
  sample: Candidate[], reference: Map<string, MusicTag>, model: Map<string, MusicTag>, verifiedFilms: Set<number>, moodMap: Record<string, string>, examplesPerField = 8,
): Pick<ModelComparison, 'perVideo' | 'perSong' | 'examples' | 'answered'> {
  const a = () => ({ agree: 0, total: 0 });
  const v = { film: a(), usable: a(), song: a(), songVerified: a(), kind: a(), mood: a(), publishedMood: a() };
  const examples: ModelComparison['examples'] = [];
  const counted = new Map<string, number>();
  const note = (field: string, c: Candidate, r: string, m: string) => {
    if ((counted.get(field) ?? 0) >= examplesPerField) return;
    counted.set(field, (counted.get(field) ?? 0) + 1);
    examples.push({ field, title: c.title, reference: r, model: m });
  };
  const tally = (x: Agreement, ok: boolean) => {
    x.total++;
    if (ok) x.agree++;
  };
  let answered = 0;
  for (const c of sample) {
    const r = reference.get(c.videoId)!;
    const m = model.get(c.videoId);
    if (!m) continue; // not answered (skipped chunk): reported separately, not scored
    answered++;
    tally(v.film, r.tmdbId === m.tmdbId);
    if (r.tmdbId !== m.tmdbId) note('film', c, String(r.tmdbId), String(m.tmdbId));
    tally(v.usable, usable(r) === usable(m));
    if (usable(r) !== usable(m)) note('usable', c, r.excludedReason ?? `song: ${r.song}`, m.excludedReason ?? `song: ${m.song}`);
    if (!(usable(r) && usable(m) && r.tmdbId === m.tmdbId)) continue;
    const sameSong = norm(r.song!) === norm(m.song!);
    tally(verifiedFilms.has(r.tmdbId!) ? v.songVerified : v.song, sameSong);
    if (!sameSong) note('song', c, r.song!, m.song!);
    tally(v.kind, r.kind === m.kind);
    if (r.kind !== m.kind) note('kind', c, String(r.kind), String(m.kind));
    tally(v.mood, r.mood === m.mood);
    if (r.mood !== m.mood) note('mood', c, String(r.mood), String(m.mood));
    tally(v.publishedMood, moodMap[r.mood!] === moodMap[m.mood!]);
  }
  // Song level: the playlists are built from songs, each with one (majority) mood.
  const answeredRef = sample.filter((c) => model.has(c.videoId)).map((c) => reference.get(c.videoId)!);
  const refMoods = majorityMoods(answeredRef);
  const modelMoods = majorityMoods([...model.values()]);
  const shared = [...refMoods.keys()].filter((k) => modelMoods.has(k));
  const mood = { agree: shared.filter((k) => refMoods.get(k) === modelMoods.get(k)).length, total: shared.length };
  const publishedMood = { agree: shared.filter((k) => moodMap[refMoods.get(k)!] === moodMap[modelMoods.get(k)!]).length, total: shared.length };
  return { perVideo: v, perSong: { referenceSongs: refMoods.size, modelSongs: modelMoods.size, shared: shared.length, mood, publishedMood }, examples, answered };
}

/** Tag the year's already-tagged candidates with each model (in memory) and score them against the stored tags. */
export async function compareModels(d: CompareDeps): Promise<{ referenceModels: string[]; candidates: number; sample: number; results: ModelComparison[] }> {
  const films = filmsFor(d.store, d.language, d.year);
  if (!films.length) throw new Error(`No films stored for ${d.language} ${d.year}: run \`pnpm music films\` first`);
  const tracklists = loadTracklists(d.store, d.language, films);
  const candidates = yearCandidates(d, films, tracklists);
  const stored = tagsFor(d.store, candidates.map((c) => c.videoId));
  // The reference is whatever is stored, at any prompt version (e.g. the v1 single-model Opus tags).
  const tagged = candidates.filter((c) => tagDoneFor(stored.get(c.videoId), d.year, true));
  if (!tagged.length) throw new Error(`No stored tags for ${d.language} ${d.year}: run \`pnpm music tag\` first (the reference)`);
  const sample = spreadSample(tagged, d.limit);
  const verified = new Set([...tracklists].filter(([, t]) => t.verification === 'composer_match' || t.verification === 'exact_year').map(([id]) => id));
  const referenceModels = [...new Set(sample.map((c) => stored.get(c.videoId)!.model))];
  const clock = d.clock ?? Date.now;
  const results: ModelComparison[] = [];
  for (const model of d.models) {
    const [parseModel, moodModel = parseModel] = model.split('+').map((m) => m.trim()) as [string, string?];
    d.log?.(`${model}: tagging ${sample.length} video(s) in memory…`);
    const usage = emptyUsage();
    const out = new Map<string, MusicTag>();
    const progress = { tagged: 0, skippedChunks: 0, skippedVideos: 0, issues: [] as string[] };
    const started = clock();
    const deps: TagDeps = { ...d, model: parseModel, moodModel };
    try {
      await tagChunks(deps, films, tracklists, sample, progress, usageRecorder(d.store, d.runId, parseModel, usage), (tags) => {
        for (const t of tags) out.set(t.videoId, t);
      });
      // Mood per song, in memory (no merge pass: names are compared as normalized).
      const mood = emptyMoodReport();
      await moodPass(deps, films, mood, progress.issues, usageRecorder(d.store, d.runId, moodModel, usage), {
        tags: () => [...out.values()],
        setMood: (ids, m) => {
          for (const id of ids) out.set(id, { ...out.get(id)!, mood: m });
        },
        exclude: (ids, reason) => {
          for (const id of ids) out.set(id, { ...out.get(id)!, mood: null, excludedReason: reason });
        },
        videos: new Map(sample.map((c) => [c.videoId, c])),
      });
      if (mood.skippedSongs) progress.issues.push(`${mood.skippedSongs} song(s) got no mood`);
    } catch (err) {
      if (!(err instanceof ClaudeUnavailable)) throw err;
      progress.issues.push(`${err.message}; scored on the ${out.size} video(s) answered`);
    }
    const seconds = (clock() - started) / 1000;
    const scored = scoreAgainstReference(sample, stored, out, verified, d.moodMap, d.examplesPerField);
    results.push({
      model, priced: isPriced(parseModel) && isPriced(moodModel), videos: sample.length, seconds, usage,
      projectedYearUsd: scored.answered ? (usage.costUsd / scored.answered) * candidates.length : 0,
      ...scored, issues: progress.issues,
    });
  }
  return { referenceModels, candidates: candidates.length, sample: sample.length, results };
}
