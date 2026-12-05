import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import type { Store } from '../store.ts';
import { TAGGED_MOODS } from './config.ts';
import {
  addClaudeUsage, aliasesFor, excludeTags, filmsFor, mirroredVideosSince, replaceAliases, saveTags, setTagMoods, tagsFor, tagsForFilms, tracklistFor,
  type FilmRow, type MirroredVideo, type MusicTag, type TracklistRow,
} from './store.ts';
import { norm } from './text.ts';

/**
 * Claude tagging and merge pass (docs/11-music/plan.md §2 steps 4–5, §4 failure handling). Ported from the prototype.
 *
 * - Parse (`model`, e.g. Haiku): each candidate video of a film-release year → film, song (named from the verified track
 *   list), kind, exclusion. Saved per video after each chunk; never redone for the same prompt version.
 * - Merge (`moodModel`): one call per film without a verified track list, grouping different names for one song.
 * - Mood (`moodModel`, e.g. Opus): one decision per song, written to every video tag of that song. Mood is the hard,
 *   subjective part (model comparison, plan §4), so it gets the stronger model but only ~200 decisions a year.
 * - Failures: credits / key → ClaudeNeedsUser (stop at once, exit 4); rate limit or overload after the SDK's own
 *   retries → stop the batch, keep what is saved (degraded); refusal / truncation / no parsed output → retry the chunk
 *   once, then skip it and report (retried next run).
 */

/**
 * Bump when the parse or mood prompt, its schema or the configured models change: every video is then tagged again.
 * v1: one model tagged mood per video. v2: parse per video, mood per song. v3: the mood pass also confirms each song is
 * from its film (catches a cheap parse model matching an unrelated single to a same-name film). v4: devotional songs from a
 * film are kept (they lean Soulful); only standalone devotional releases are excluded (user, 2026-12-05). v5: Opus parses
 * too (user, 2026-12-05: cost no longer a constraint; better song names and fewer clips tagged as songs). v6: other-language
 * versions and dubs are excluded (ADR-025).
 * The version is per language: a language listed in TAG_PROMPT_VERSION_BY_LANGUAGE keeps that version's prompt, so a new
 * rule never re-tags it unless its entry is raised. Hindi stays on v5 (user, 2026-12-05: do not re-tag Hindi).
 */
export const TAG_PROMPT_VERSION = 6;
const TAG_PROMPT_VERSION_BY_LANGUAGE: Readonly<Record<string, number>> = { hindi: 5 };
/** The tag prompt version a language is tagged with (and its stored tags must carry to count as done). */
export const tagPromptVersion = (language: string): number => TAG_PROMPT_VERSION_BY_LANGUAGE[language] ?? TAG_PROMPT_VERSION;
/** Bump when the merge prompt changes: films are merged again. */
export const MERGE_PROMPT_VERSION = 1;

const CHUNK_SIZE = 80;
const MOOD_CHUNK_SIZE = 100;
const CONCURRENCY = 4;
const MAX_TOKENS = 16000;

/** Titles that are never one song (cheap pre-filter before Claude; the prototype's list). */
const JUNK = /\b(trailer|teaser|jukebox|making|behind the scenes|dialogue|promo|full movie|scene|interview|launch|reaction|mashup|back to back|non ?stop|karaoke|instrumental|ringtone|status)\b/i;

export const EXCLUSIONS = ['devotional', 'stage_qawwali', 'remix', 'jukebox', 'other_language'] as const;
/** Exclusions offered by a prompt version: other_language arrived in v6. */
const exclusionsFor = (version: number) => (version >= 6 ? EXCLUSIONS : EXCLUSIONS.filter((e) => e !== 'other_language'));

// ---- Claude boundary --------------------------------------------------------------

export interface ClaudeUsage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

export interface ClaudeParseRequest<S extends z.ZodType> {
  model: string;
  effort: string;
  system?: string;
  user: string;
  schema: S;
}

export interface ClaudeParseResult<T> {
  stop_reason: string | null;
  parsed_output: T | null;
  usage: ClaudeUsage;
}

/** The one Claude call music makes: a structured-output request. Faked in tests. */
export interface ClaudeClient {
  parse<S extends z.ZodType>(req: ClaudeParseRequest<S>): Promise<ClaudeParseResult<z.infer<S>>>;
}

/** Live client: the SDK retries 429 / 5xx / connection errors itself (maxRetries) before an error reaches us. */
export function anthropicClaude(o: { workspaceId?: string; maxRetries?: number } = {}): ClaudeClient {
  // A key created outside a workspace must name one on every request.
  const client = new Anthropic({ maxRetries: o.maxRetries ?? 4, ...(o.workspaceId ? { defaultHeaders: { 'anthropic-workspace-id': o.workspaceId } } : {}) });
  return {
    async parse(req) {
      const res = await client.messages.parse({
        model: req.model,
        max_tokens: MAX_TOKENS,
        ...(req.system ? { system: [{ type: 'text' as const, text: req.system, cache_control: { type: 'ephemeral' as const } }] } : {}),
        output_config: { effort: req.effort as 'low', format: zodOutputFormat(req.schema) },
        messages: [{ role: 'user', content: req.user }],
      });
      return { stop_reason: res.stop_reason, parsed_output: (res.parsed_output ?? null) as never, usage: res.usage };
    },
  };
}

/** Stop everything and tell the user: credits exhausted or key rejected (§4). */
export class ClaudeNeedsUser extends Error {}
/** Claude stayed unavailable after the SDK's retries (rate limit, overload, network): stop the batch, keep saved tags. */
export class ClaudeUnavailable extends Error {}

/** Classify an error from the SDK. Returns the error to throw, or undefined for a real failure. */
export function classifyClaudeError(err: unknown): ClaudeNeedsUser | ClaudeUnavailable | undefined {
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError || err instanceof Anthropic.PaymentRequiredError) {
    return new ClaudeNeedsUser(`Anthropic rejected the request (${err.status}): ${err.message}. Check ANTHROPIC_API_KEY / ANTHROPIC_WORKSPACE_ID and credits`);
  }
  // The API reports an exhausted credit balance as a 400 with no dedicated error type.
  if (err instanceof Anthropic.BadRequestError && /credit balance/i.test(err.message)) {
    return new ClaudeNeedsUser(`Anthropic credit balance is too low: add credits in the Claude Console (${err.message})`);
  }
  if (err instanceof Anthropic.RateLimitError || err instanceof Anthropic.InternalServerError || err instanceof Anthropic.APIConnectionError) {
    return new ClaudeUnavailable(`Claude unavailable after retries (${err instanceof Anthropic.APIConnectionError ? 'connection' : err.status}): ${err.message}`);
  }
  return undefined;
}

/** $ per million tokens (first-party API rates, checked 2026-12-04). Cache writes are 1.25× input (5-minute TTL). */
const PRICING: Record<string, { input: number; output: number; cacheWrite: number; cacheRead: number }> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  'claude-fable-5-2': { input: 8, output: 40, cacheWrite: 10, cacheRead: 0.2 },
  // Prompts up to 100K tokens. Cache prices not published in our reference: assumed 1.25× / 0.1× input.
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
};

export const isPriced = (model: string): boolean => model in PRICING;

export interface UsageTotals { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; costUsd: number }

/** Estimated cost; an unpriced model is estimated at Opus 5.5 rates (the report says so). */
export function estimateCost(model: string, u: ClaudeUsage): number {
  const p = PRICING[model] ?? PRICING['claude-opus-5-5']!;
  return (u.input_tokens * p.input + u.output_tokens * p.output + (u.cache_creation_input_tokens ?? 0) * p.cacheWrite + (u.cache_read_input_tokens ?? 0) * p.cacheRead) / 1e6;
}

// ---- Candidates ---------------------------------------------------------------------

export interface Candidate extends MirroredVideo {
  /** Films of the year whose name appears in the title. */
  tmdbIds: number[];
}

/**
 * Mirrored videos that may be a song from one of the year's films: US-playable, within the duration bounds, uploaded
 * from June of the previous year (soundtracks arrive before films), not an obvious non-song, and naming a film (or its
 * verified album) as whole words.
 */
export function selectCandidates(
  videos: MirroredVideo[],
  films: FilmRow[],
  tracklists: Map<number, TracklistRow>,
  year: number,
  duration: { min: number; max: number },
): Candidate[] {
  const names = new Map<string, Set<number>>();
  const add = (name: string | null | undefined, id: number) => {
    const k = name ? norm(name) : '';
    if (k.length < 3) return;
    (names.get(k) ?? names.set(k, new Set()).get(k)!).add(id);
  };
  for (const f of films) {
    add(f.title, f.tmdbId);
    for (const a of f.altTitles ?? []) add(a, f.tmdbId);
    const t = tracklists.get(f.tmdbId);
    if (t && isVerified(t)) add(String(t.detail.album ?? ''), f.tmdbId);
  }
  const since = `${year - 1}-06-01`;
  const out: Candidate[] = [];
  for (const v of videos) {
    const d = v.durationSeconds;
    if (!v.playableUs || d === null || d < duration.min || d > duration.max || v.publishedAt < since || JUNK.test(v.title)) continue;
    const t = ` ${norm(v.title)} `;
    const ids = new Set<number>();
    for (const [k, set] of names) if (t.includes(` ${k} `)) for (const id of set) ids.add(id);
    if (ids.size) out.push({ ...v, tmdbIds: [...ids] });
  }
  return out;
}

const isVerified = (t: TracklistRow) => t.verification === 'composer_match' || t.verification === 'exact_year';

/** Marker stored for a video checked against a year's films and found in none of them (tags are keyed by video only). */
export const notListedReason = (year: number) => `not_listed:${year}`;

/**
 * A tag is done for this year when it has the current prompt version and either names a film (whatever its year) or
 * was judged against this year's film list. A "no film" verdict from another year's run says nothing about this year.
 */
export function tagDoneFor(tag: MusicTag | undefined, year: number, anyVersion = false): boolean {
  return !!tag && (anyVersion || tag.promptVersion === tagPromptVersion(tag.language)) && (tag.tmdbId !== null || tag.excludedReason === notListedReason(year));
}

// ---- Tagging ------------------------------------------------------------------------

/** The structured output for one prompt version (its exclusion list is part of the prompt). */
export function tagOutputSchema(version: number) {
  return z.object({
    items: z.array(
      z.object({
        i: z.number().int(),
        film: z.number().int().nullable(),
        song: z.string().nullable(),
        kind: z.enum(['full_video', 'lyrical', 'audio', 'other']),
        is_song: z.boolean(),
        exclude: z.enum(exclusionsFor(version) as unknown as [string, ...string[]]).nullable(),
      }),
    ),
  });
}
type TagItem = { i: number; film: number | null; song: string | null; kind: 'full_video' | 'lyrical' | 'audio' | 'other'; is_song: boolean; exclude: string | null };

/** The film list (stable for a year, so it is the cached system prompt). Films are numbered from 1. */
export function tagSystemPrompt(language: string, year: number, films: FilmRow[], tracklists: Map<number, TracklistRow>): string {
  const lang = language[0]!.toUpperCase() + language.slice(1);
  const version = tagPromptVersion(language);
  const catalog = films
    .map((f, n) => {
      const t = tracklists.get(f.tmdbId);
      return t && isVerified(t) && t.tracks.length ? `[${n + 1}] ${f.title} | tracks: ${t.tracks.map((x) => x.title).join('; ')}` : `[${n + 1}] ${f.title}`;
    })
    .join('\n');
  return `You label YouTube videos from official Indian music-label channels.

For each numbered video title, decide whether it is one song from one of the ${year} ${lang} films listed below.
- film: the number in brackets of the film the song is from. null when the video is not from a listed film.
- song: when the film has a track list and the video is one of those tracks, copy the track name exactly. Otherwise give the song's name as it appears in the title. null when there is no single song.
- kind:
  full_video = the official song video (also "Video Song", "Full Song", "Official Video");
  lyrical = a lyric video;
  audio = audio-only or still-image upload ("Full Audio", "Audio Song");
  other = anything else: teasers, scenes, dialogue, jukeboxes, remixes, mashups, covers, unplugged versions by other artists, behind-the-scenes, a song from a different film.
- is_song: true only when film and song are both set and kind is not "other".
- exclude (else null): devotional = a standalone devotional release (a bhajan, aarti or prayer album track) that is not a song from the film; a devotional or prayer song that is part of the film's soundtrack is a normal song, not excluded; stage_qawwali = a qawwali performed on stage rather than a film song; remix = a remix or reprise remix; jukebox = several songs in one video.${version >= 6 ? `
- other_language (an exclusion, set it whenever it applies): the song is sung in a language other than ${lang}: another language's version of the film's song (for example a Hindi, Tamil, Kannada or Malayalam version of a ${lang} film's song, often marked "(Hindi)", "Tamil Version" or similar), or a song from a dubbed film. Still set film and song when they are clear.` : ''}
Return one item per input line, using its number as i.

Films (${year}, ${lang}):
${catalog}`;
}

const MOOD_GUIDE = `party = dance numbers, item songs, wedding and club bangers;
romantic = love songs and duets;
soulful = sad, slow, melancholic, sufi, devotional or prayer songs;
feel_good = upbeat but not party: friendship, travel, celebration, motivational.`;

/** Map one Claude item to the stored tag. Mood is decided later, per song (null until then). */
export function toStoredTag(c: Candidate, it: TagItem, films: FilmRow[], year: number, language: string, model: string, at: string): MusicTag {
  const film = it.film !== null ? films[it.film - 1] : undefined;
  const base = { videoId: c.videoId, language, promptVersion: tagPromptVersion(language), model, taggedAt: at };
  if (!film) return { ...base, tmdbId: null, song: null, kind: null, mood: null, excludedReason: notListedReason(year) };
  const song = it.song?.trim() || null;
  const usable = it.is_song && song !== null && it.kind !== 'other';
  return {
    ...base, tmdbId: film.tmdbId, song, kind: it.kind, mood: null,
    excludedReason: it.exclude ?? (usable ? null : 'not_song'),
  };
}

export interface TagReport {
  language: string;
  year: number;
  films: number;
  candidates: number;
  alreadyTagged: number;
  tagged: number;
  songs: number;
  skippedVideos: number;
  skippedChunks: number;
  merge: { films: number; calls: number; namesMerged: number; skippedFilms: number };
  mood: MoodReport;
  usage: UsageTotals;
  issues: string[];
  /** Set when the run stopped early: the next run continues from the saved tags. */
  stopped?: 'needs_user' | 'unavailable';
}

export interface TagDeps {
  store: Store;
  claude: ClaudeClient;
  runId: string;
  language: string;
  year: number;
  channelIds: string[];
  duration: { min: number; max: number };
  /** Parse model (per video). */
  model: string;
  effort: string;
  /** Mood and merge model (per song / per film). */
  moodModel: string;
  moodEffort: string;
  now: () => string;
  log?: (line: string) => void;
  concurrency?: number;
}

/** Tag the year's candidates, then run the merge pass. Throws ClaudeNeedsUser; reports ClaudeUnavailable as a stop. */
export async function tagYear(d: TagDeps): Promise<TagReport> {
  const { store, language, year } = d;
  const films = filmsFor(store, language, year);
  const report: TagReport = {
    language, year, films: films.length, candidates: 0, alreadyTagged: 0, tagged: 0, songs: 0, skippedVideos: 0, skippedChunks: 0,
    merge: { films: 0, calls: 0, namesMerged: 0, skippedFilms: 0 }, mood: emptyMoodReport(), usage: emptyUsage(), issues: [],
  };
  if (!films.length) {
    report.issues.push(`No films stored for ${language} ${year}: run \`pnpm music films --lang ${language} --year ${year}\` first`);
    return report;
  }
  for (const m of new Set([d.model, d.moodModel])) if (!isPriced(m)) report.issues.push(`No price table for ${m}; cost estimated at claude-opus-5-5 rates`);
  const tracklists = loadTracklists(store, language, films);
  const candidates = yearCandidates(d, films, tracklists);
  report.candidates = candidates.length;
  const existing = tagsFor(store, candidates.map((c) => c.videoId));
  const todo = candidates.filter((c) => !tagDoneFor(existing.get(c.videoId), year));
  report.alreadyTagged = candidates.length - todo.length;
  d.log?.(`${language} ${year}: ${films.length} films, ${candidates.length} candidate videos, ${report.alreadyTagged} already tagged, ${todo.length} to tag`);

  const record = usageRecorder(store, d.runId, d.model, report.usage);
  const recordMood = usageRecorder(store, d.runId, d.moodModel, report.usage);
  const filmIds = films.map((f) => f.tmdbId);

  try {
    if (todo.length) {
      await tagChunks(d, films, tracklists, todo, report, record, (tags) => saveTags(store, tags));
    }
    await mergePass(d, films, tracklists, report, recordMood);
    await moodPass(d, films, report.mood, report.issues, recordMood, {
      tags: () => applyAliases(store, language, tagsForFilms(store, language, filmIds)),
      setMood: (ids, mood) => setTagMoods(store, ids, mood),
      exclude: (ids, reason) => excludeTags(store, ids, reason),
      videos: new Map(candidates.map((c) => [c.videoId, c])),
    });
  } catch (err) {
    if (err instanceof ClaudeUnavailable) {
      report.stopped = 'unavailable';
      report.issues.push(`${err.message}; tags and moods saved so far are kept and the rest are done next run`);
    } else throw err;
  }
  const verifiedFilms = films.filter((f) => tracklists.get(f.tmdbId) && isVerified(tracklists.get(f.tmdbId)!)).map((f) => f.tmdbId);
  report.songs = tagsForFilms(store, language, films.map((f) => f.tmdbId)).filter((t) => t.excludedReason === null).length;
  if (report.skippedVideos) report.issues.push(`${report.skippedVideos} video(s) not tagged (refusal, truncation or missing items); they are retried next run`);
  const m = report.mood;
  if (m.skippedSongs) report.issues.push(`${m.skippedSongs} song(s) have no mood yet (refusal, truncation or missing items); retried next run`);
  d.log?.(`Tagged ${report.tagged} this run; ${report.songs} usable song videos for ${year} (${verifiedFilms.length} films with a verified track list)`);
  d.log?.(`Moods: ${m.songs} songs, ${m.decided} decided this run in ${m.calls} call(s), ${m.copied} new video(s) given their song's mood`);
  if (m.notFilmSongs.length) d.log?.(`Not from their film (excluded): ${m.notFilmSongs.join('; ')}`);
  return report;
}

export function loadTracklists(store: Store, language: string, films: FilmRow[]): Map<number, TracklistRow> {
  const out = new Map<number, TracklistRow>();
  for (const f of films) {
    const t = tracklistFor(store, language, f.tmdbId);
    if (t) out.set(f.tmdbId, t);
  }
  return out;
}

export function yearCandidates(d: Pick<TagDeps, 'store' | 'channelIds' | 'year' | 'duration'>, films: FilmRow[], tracklists: Map<number, TracklistRow>): Candidate[] {
  return selectCandidates(mirroredVideosSince(d.store, d.channelIds, `${d.year - 1}-06-01`), films, tracklists, d.year, d.duration);
}

export const emptyUsage = (): UsageTotals => ({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 });

/** Adds each response's usage to `totals` and to the run row (so `pnpm music status` shows the spend). */
export function usageRecorder(store: Store, runId: string, model: string, totals: UsageTotals): (u: ClaudeUsage) => void {
  return (u) => {
    const cost = estimateCost(model, u);
    totals.inputTokens += u.input_tokens;
    totals.outputTokens += u.output_tokens;
    totals.cacheReadTokens += u.cache_read_input_tokens ?? 0;
    totals.cacheWriteTokens += u.cache_creation_input_tokens ?? 0;
    totals.costUsd += cost;
    addClaudeUsage(store, runId, {
      inputTokens: u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), outputTokens: u.output_tokens, costUsd: cost,
    });
  };
}

/** Retry once on a refusal, truncation or unparsed output; then give up on this request (the caller skips it). */
async function parseWithRetry<S extends z.ZodType>(d: TagDeps, req: ClaudeParseRequest<S>, record: (u: ClaudeUsage) => void): Promise<{ out?: z.infer<S>; why?: string }> {
  let why = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: ClaudeParseResult<z.infer<S>>;
    try {
      res = await d.claude.parse(req);
    } catch (err) {
      throw classifyClaudeError(err) ?? err;
    }
    record(res.usage);
    if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens' || !res.parsed_output) {
      why = `stop_reason=${res.stop_reason}${res.parsed_output ? '' : ', no parsed output'}`;
      continue;
    }
    return { out: res.parsed_output };
  }
  return { why };
}

/** Tag `todo` in chunks; each chunk's tags go to `sink` (the store, or memory for a model comparison). */
export async function tagChunks(
  d: TagDeps, films: FilmRow[], tracklists: Map<number, TracklistRow>, todo: Candidate[],
  report: Pick<TagReport, 'tagged' | 'skippedChunks' | 'skippedVideos' | 'issues'>, record: (u: ClaudeUsage) => void, sink: (tags: MusicTag[]) => void,
): Promise<void> {
  const system = tagSystemPrompt(d.language, d.year, films, tracklists);
  const TagOutput = tagOutputSchema(tagPromptVersion(d.language));
  const chunks: Candidate[][] = [];
  for (let i = 0; i < todo.length; i += CHUNK_SIZE) chunks.push(todo.slice(i, i + CHUNK_SIZE));

  const runChunk = async (chunk: Candidate[]) => {
    const user = chunk.map((c, i) => `${i}\t${c.title} (${Math.floor(c.durationSeconds! / 60)}:${String(c.durationSeconds! % 60).padStart(2, '0')})`).join('\n');
    const { out, why } = await parseWithRetry(d, { model: d.model, effort: d.effort, system, user, schema: TagOutput }, record);
    if (!out) {
      report.skippedChunks++;
      report.skippedVideos += chunk.length;
      report.issues.push(`Chunk of ${chunk.length} skipped after 2 attempts (${why})`);
      return;
    }
    const at = d.now();
    const byIndex = new Map<number, TagItem>();
    for (const it of out.items as TagItem[]) if (chunk[it.i] && !byIndex.has(it.i)) byIndex.set(it.i, it);
    const tags = [...byIndex].map(([i, it]) => toStoredTag(chunk[i]!, it, films, d.year, d.language, d.model, at));
    sink(tags);
    report.tagged += tags.length;
    report.skippedVideos += chunk.length - tags.length;
  };

  // The first chunk writes the prompt cache; the rest run a few at a time. A stop lets in-flight chunks finish
  // (their tags are saved) and starts no new ones.
  let next = 0;
  let stop: unknown;
  const take = async () => {
    const c = chunks[next++]!;
    try {
      await runChunk(c);
    } catch (err) {
      if (stop === undefined || err instanceof ClaudeNeedsUser) stop = err;
    }
  };
  await take();
  await Promise.all(
    Array.from({ length: d.concurrency ?? CONCURRENCY }, async () => {
      while (next < chunks.length && stop === undefined) await take();
    }),
  );
  if (stop !== undefined) throw stop;
}

// ---- Merge pass -----------------------------------------------------------------------

const MergeOutput = z.object({ groups: z.array(z.object({ canonical: z.string(), aliases: z.array(z.string()) })) });

export function mergePrompt(language: string, film: string, names: string[]): string {
  return `Song names below were read from YouTube video titles for the ${language[0]!.toUpperCase() + language.slice(1)} film "${film}". Some names are the same song written differently (extra words, a subtitle in brackets, a different spelling). Return one group per distinct song: a canonical name (the common, shortest correct title) and every listed name that is that song as aliases (include the canonical itself if listed). Different songs, including reprise or sad versions, stay separate groups.

${names.map((n) => `- ${n}`).join('\n')}`;
}

/**
 * Films without a verified track list may name one song several ways. One call per film whose names are not all
 * merged at the current prompt version; the result maps every name to its canonical name.
 */
async function mergePass(d: TagDeps, films: FilmRow[], tracklists: Map<number, TracklistRow>, report: TagReport, record: (u: ClaudeUsage) => void): Promise<void> {
  const tags = tagsForFilms(d.store, d.language, films.filter((f) => !(tracklists.get(f.tmdbId) && isVerified(tracklists.get(f.tmdbId)!))).map((f) => f.tmdbId));
  const byFilm = new Map<number, Set<string>>();
  for (const t of tags) if (t.excludedReason === null && t.song) (byFilm.get(t.tmdbId!) ?? byFilm.set(t.tmdbId!, new Set()).get(t.tmdbId!)!).add(t.song);
  for (const f of films) {
    const names = byFilm.get(f.tmdbId);
    if (!names || names.size < 2) continue;
    const known = aliasesFor(d.store, d.language, f.tmdbId);
    if ([...names].every((n) => known.get(n)?.promptVersion === MERGE_PROMPT_VERSION)) continue;
    report.merge.films++;
    const list = [...names].sort();
    report.merge.calls++;
    const { out, why } = await parseWithRetry(d, { model: d.moodModel, effort: d.moodEffort, user: mergePrompt(d.language, f.title, list), schema: MergeOutput }, record);
    if (!out) {
      report.merge.skippedFilms++;
      report.issues.push(`Merge skipped for ${f.title} after 2 attempts (${why}); retried next run`);
      continue;
    }
    const listed = new Set(list);
    const map = new Map<string, string>();
    for (const g of out.groups) for (const a of g.aliases) if (listed.has(a) && !map.has(a) && g.canonical.trim()) map.set(a, g.canonical.trim());
    for (const n of list) if (!map.has(n)) map.set(n, n);
    replaceAliases(d.store, d.language, f.tmdbId, map, MERGE_PROMPT_VERSION, d.now());
    report.merge.namesMerged += [...map].filter(([a, c]) => a !== c).length;
  }
}

// ---- Mood pass (per song) -------------------------------------------------------------

export interface MoodReport { songs: number; decided: number; copied: number; calls: number; skippedSongs: number; notFilmSongs: string[] }
export const emptyMoodReport = (): MoodReport => ({ songs: 0, decided: 0, copied: 0, calls: 0, skippedSongs: 0, notFilmSongs: [] });

/** Exclusion set by the mood pass when the song is not from the film it was matched to. */
export const NOT_FILM_SONG = 'not_film_song';

/** Where the mood pass reads usable tags (song names already merged) and writes moods: the store, or memory. */
export interface MoodIO {
  tags: () => MusicTag[];
  setMood: (videoIds: string[], mood: string) => void;
  exclude: (videoIds: string[], reason: string) => void;
  /** Video titles and views, to show Claude the song's most-viewed upload. */
  videos: Map<string, { title: string; views: number | null }>;
}

const MoodOutput = z.object({ items: z.array(z.object({ k: z.number().int(), from_film: z.boolean(), mood: z.enum(TAGGED_MOODS) })) });

/** Song identity: film + normalized (merged) name. */
export const songKeyOf = (t: Pick<MusicTag, 'tmdbId' | 'song'>): string => `${t.tmdbId}|${norm(t.song ?? '')}`;

/** Replace each tag's song name with its merged canonical name (merge pass), so one song is one mood decision. */
export function applyAliases(store: Store, language: string, tags: MusicTag[]): MusicTag[] {
  const cache = new Map<number, Map<string, { canonical: string }>>();
  return tags.map((t) => {
    if (t.tmdbId === null || !t.song) return t;
    const a = cache.get(t.tmdbId) ?? cache.set(t.tmdbId, aliasesFor(store, language, t.tmdbId)).get(t.tmdbId)!;
    const canonical = a.get(t.song)?.canonical;
    return canonical ? { ...t, song: canonical } : t;
  });
}

export function moodPrompt(language: string, year: number, songs: { k: number; film: string; song: string; example?: string }[]): string {
  const lang = language[0]!.toUpperCase() + language.slice(1);
  return `Pick the mood of each ${year} ${lang} film song below, exactly one per song:
${MOOD_GUIDE}
Judge the song itself (its lyrics, tempo and how it is used in the film), not the video.
from_film: false only when the song is clearly not from that film (for example an independent single or a later film's song that shares the film's name); otherwise true.
Return one item per song, using its number as k.

${songs.map((s) => `[${s.k}] ${s.song} (${s.film})${s.example ? ` | e.g. "${s.example}"` : ''}`).join('\n')}`;
}

/**
 * One mood per song. A song that already has a mood (on any of its videos) passes it to its new videos without a
 * call; only songs with no mood at all go to Claude, in chunks.
 */
export async function moodPass(d: TagDeps, films: FilmRow[], report: MoodReport, issues: string[], record: (u: ClaudeUsage) => void, io: MoodIO): Promise<void> {
  const filmTitle = new Map(films.map((f) => [f.tmdbId, f.title]));
  const songs = new Map<string, MusicTag[]>();
  for (const t of io.tags()) {
    if (t.excludedReason !== null || !t.song || t.tmdbId === null || !filmTitle.has(t.tmdbId)) continue;
    const k = songKeyOf(t);
    (songs.get(k) ?? songs.set(k, []).get(k)!).push(t);
  }
  report.songs = songs.size;
  const pending: { key: string; tags: MusicTag[] }[] = [];
  for (const [key, tags] of songs) {
    const known = tags.find((t) => t.mood)?.mood;
    const missing = tags.filter((t) => !t.mood);
    if (known && missing.length) {
      io.setMood(missing.map((t) => t.videoId), known);
      report.copied += missing.length;
    } else if (!known) pending.push({ key, tags });
  }
  for (let i = 0; i < pending.length; i += MOOD_CHUNK_SIZE) {
    const chunk = pending.slice(i, i + MOOD_CHUNK_SIZE);
    const lines = chunk.map((s, k) => {
      const top = [...s.tags].map((t) => io.videos.get(t.videoId)).filter((v) => !!v).sort((a, b) => (b!.views ?? 0) - (a!.views ?? 0))[0];
      return { k, film: filmTitle.get(s.tags[0]!.tmdbId!)!, song: s.tags[0]!.song!, example: top?.title };
    });
    report.calls++;
    const { out, why } = await parseWithRetry(d, { model: d.moodModel, effort: d.moodEffort, user: moodPrompt(d.language, d.year, lines), schema: MoodOutput }, record);
    if (!out) {
      report.skippedSongs += chunk.length;
      issues.push(`Mood chunk of ${chunk.length} song(s) skipped after 2 attempts (${why})`);
      continue;
    }
    const done = new Set<number>();
    for (const it of out.items) {
      const s = chunk[it.k];
      if (!s || done.has(it.k)) continue;
      done.add(it.k);
      if (it.from_film) io.setMood(s.tags.map((t) => t.videoId), it.mood);
      else {
        io.exclude(s.tags.map((t) => t.videoId), NOT_FILM_SONG);
        report.notFilmSongs.push(`${s.tags[0]!.song} (${filmTitle.get(s.tags[0]!.tmdbId!)})`);
      }
      report.decided++;
    }
    report.skippedSongs += chunk.length - done.size;
  }
}
