import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { loadCollections, repoRoot } from '../config.ts';

/** Moods Claude tags (ADR-022). Published playlists use a subset through `moods` mapping. */
export const TAGGED_MOODS = ['party', 'romantic', 'soulful', 'feel_good'] as const;
export type TaggedMood = (typeof TAGGED_MOODS)[number];

const ChannelId = z.string().regex(/^UC[\w-]{22}$/, 'a YouTube channel ID (UC + 22 characters)');

const Channel = z.object({ id: ChannelId, name: z.string().min(1) });

const SongsPerYear = z.array(z.object({ from: z.number().int(), songs: z.number().int().min(1) })).min(1);

const Language = z.object({
  /** TMDB original_language code. */
  tmdbLanguage: z.string().min(2),
  channels: z.array(Channel).min(1),
  /** Overrides ranking.songsPerYear for this language (Telugu: 50, user 2026-12-05). */
  songsPerYear: SongsPerYear.optional(),
});

const ClaudeStep = z.object({ model: z.string().min(1), effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']) });

/** Channel-restricted search recovery for a capped label (ADR-024). */
const SearchRecoveryRule = z.object({
  language: z.string(),
  /** Must be one of the language's configured channels: only videos it uploaded are stored. */
  channel: ChannelId,
  /** Case-insensitive pattern for the verified JioSaavn album label (e.g. "t-?series"). */
  albumLabel: z.string().min(1),
  from: z.number().int(),
  to: z.number().int(),
  labelled: z.object({ maxSongs: z.number().int().min(0), minPopularity: z.number().min(0) }),
  unlabelled: z.object({ maxSongs: z.number().int().min(0), minPopularity: z.number().min(0) }),
});
export type SearchRecoveryRule = z.infer<typeof SearchRecoveryRule>;

/** JioSaavn editorial tags (docs/11-music/jiosaavn-tags.md): overlapping lists beside Claude's one mood per song. */
export const SAAVN_TAGS = ['dance', 'workout', 'road_trip'] as const;
export type SaavnTag = (typeof SAAVN_TAGS)[number];

/** One approved JioSaavn editorial playlist: trusted by ID, `name` is for people. */
const TagList = z.object({ id: z.string().regex(/^\d+$/, 'a JioSaavn playlist ID (digits)'), name: z.string().min(1) });
/** Tag → language → approved lists. Keys are checked in parseMusicConfig so the errors name the bad key. */
const Tags = z.object({ lists: z.record(z.string(), z.record(z.string(), z.array(TagList))) }).default({ lists: {} });

const MusicCollection = z.discriminatedUnion('kind', [
  z.object({ id: z.string(), language: z.string(), kind: z.literal('this_year'), title: z.string().min(1) }),
  z.object({ id: z.string(), language: z.string(), kind: z.literal('mood'), mood: z.string(), title: z.string().min(1) }),
]);
export type MusicCollection = z.infer<typeof MusicCollection>;

const MusicFile = z.object({
  budget: z.object({
    sportsReserve: z.number().int().min(0),
    /** Temporary reserve (e.g. while the sports task is off), used before `until` (ISO date or time); then sportsReserve. */
    sportsReserveOverride: z.object({ units: z.number().int().min(0), until: z.string().regex(/^\d{4}-\d{2}-\d{2}/) }).optional(),
  }),
  mirror: z.object({ refreshAfterDays: z.number().int().min(1).max(30) }),
  languages: z.record(z.string(), Language),
  ranking: z.object({
    songsPerYear: SongsPerYear,
    durationSeconds: z.object({ min: z.number().int().min(0), max: z.number().int().min(1) }),
    thisYearMinViewsPerDay: z.number().min(0).nullable(),
    /** This Year size: the top N by views per day above the floor (null: every song above it). */
    thisYearSize: z.number().int().min(1).nullable().default(null),
    thisYearMinAgeDays: z.number().int().min(0),
  }),
  moods: z.record(z.enum(TAGGED_MOODS), z.string().min(1)),
  claude: z.object({ parse: ClaudeStep, mood: ClaudeStep }),
  publishing: z.object({ writesPerRun: z.number().int().min(0), writesPerLockSlice: z.number().int().min(1) }),
  weekly: z.object({
    languages: z.array(z.string()).min(1),
    thinFilms: z.object({ top: z.number().int().min(1), minSongs: z.number().int().min(1) }),
  }),
  recovery: z.object({ search: z.array(SearchRecoveryRule) }).default({ search: [] }),
  tags: Tags,
  collections: z.array(MusicCollection),
  /**
   * Languages the dashboard shows before their catalog exists (ADR-026 follow-up, user 2026-12-07: English ahead of its
   * catalog). Dashboard only: an empty language in the switch and the personal pages' chips. Never read by the weekly
   * run, mirror, ranking or publishing, and never a write-gate language.
   */
  dashboard: z.object({ previewLanguages: z.array(z.string().regex(/^[a-z]+$/)).default([]) }).default({ previewLanguages: [] }),
});
export type MusicConfig = z.infer<typeof MusicFile>;
export type MusicChannel = z.infer<typeof Channel> & { language: string };

/**
 * Parse and validate music config. Guards the boundary with sports (ADR-021): every collection id starts with
 * `music-` and none equals a sports collection id, so the shared reconciler can never be pointed at a sports playlist.
 */
export function parseMusicConfig(raw: unknown, sportsCollectionIds: Iterable<string>): MusicConfig {
  const c = MusicFile.parse(raw);
  const errors: string[] = [];
  const sports = new Set(sportsCollectionIds);
  const seenChannels = new Map<string, string>();
  for (const p of c.dashboard.previewLanguages) if (p in c.languages) errors.push(`dashboard.previewLanguages: ${p} is already a configured language`);
  for (const [lang, l] of Object.entries(c.languages)) {
    for (const ch of l.channels) {
      const prev = seenChannels.get(ch.id);
      if (prev) errors.push(`channel ${ch.id} (${ch.name}) is listed under both ${prev} and ${lang}`);
      seenChannels.set(ch.id, lang);
    }
  }
  for (const m of TAGGED_MOODS) if (!c.moods[m]) errors.push(`moods: no published playlist for tagged mood ${m}`);
  const published = new Set(Object.values(c.moods));
  const ids = new Set<string>();
  for (const col of c.collections) {
    if (!col.id.startsWith('music-')) errors.push(`collection ${col.id}: music collection ids must start with "music-"`);
    if (sports.has(col.id)) errors.push(`collection ${col.id}: collides with a sports collection id`);
    if (ids.has(col.id)) errors.push(`collection ${col.id}: duplicate id`);
    ids.add(col.id);
    if (!c.languages[col.language]) errors.push(`collection ${col.id}: unknown language ${col.language}`);
    if (col.kind === 'mood' && !published.has(col.mood)) errors.push(`collection ${col.id}: mood ${col.mood} is not a published mood (${[...published].join(', ')})`);
  }
  for (const l of c.weekly.languages) if (!c.languages[l]) errors.push(`weekly.languages: unknown language ${l}`);
  for (const r of c.recovery.search) {
    const lang = c.languages[r.language];
    if (!lang) errors.push(`recovery.search: unknown language ${r.language}`);
    else if (!lang.channels.some((ch) => ch.id === r.channel)) errors.push(`recovery.search: channel ${r.channel} is not a configured ${r.language} channel`);
    if (r.from > r.to) errors.push(`recovery.search (${r.channel}): from must not be after to`);
    try {
      new RegExp(r.albumLabel, 'i');
    } catch {
      errors.push(`recovery.search (${r.channel}): albumLabel is not a valid pattern`);
    }
  }
  for (const [where, list] of [['ranking.songsPerYear', c.ranking.songsPerYear], ...Object.entries(c.languages).map(([l, x]) => [`languages.${l}.songsPerYear`, x.songsPerYear] as const)] as const) {
    const years = (list ?? []).map((s) => s.from);
    if (years.some((y, i) => i > 0 && y <= years[i - 1]!)) errors.push(`${where}: \`from\` years must increase`);
  }
  for (const [tag, byLang] of Object.entries(c.tags.lists)) {
    if (!(SAAVN_TAGS as readonly string[]).includes(tag)) errors.push(`tags.lists: unknown tag ${tag} (${SAAVN_TAGS.join(', ')})`);
    for (const [lang, lists] of Object.entries(byLang)) {
      if (!c.languages[lang]) errors.push(`tags.lists.${tag}: unknown language ${lang}`);
      const seen = new Set<string>();
      for (const l of lists) {
        if (seen.has(l.id)) errors.push(`tags.lists.${tag}.${lang}: list ${l.id} (${l.name}) is listed twice`);
        seen.add(l.id);
      }
    }
  }
  if (c.ranking.durationSeconds.min >= c.ranking.durationSeconds.max) errors.push('ranking.durationSeconds: min must be below max');
  if (errors.length) throw new Error(`Invalid config/music.yaml:\n  ${errors.join('\n  ')}`);
  return c;
}

export function loadMusicConfig(root = repoRoot()): MusicConfig {
  const raw = parseYaml(fs.readFileSync(path.join(root, 'config', 'music.yaml'), 'utf8'));
  return parseMusicConfig(raw, loadCollections(root).collections.map((c) => c.id));
}

/** Channels of one language, or all languages. */
export function musicChannels(c: MusicConfig, language?: string): MusicChannel[] {
  if (language && !c.languages[language]) throw new Error(`Unknown language ${language} (configured: ${Object.keys(c.languages).join(', ')})`);
  return Object.entries(c.languages)
    .filter(([lang]) => !language || lang === language)
    .flatMap(([lang, l]) => l.channels.map((ch) => ({ ...ch, language: lang })));
}

/** Units kept for sports today: the temporary override while it lasts, else `budget.sportsReserve`. */
export function sportsReserveAt(c: MusicConfig, now: string): number {
  const o = c.budget.sportsReserveOverride;
  return o && now < o.until ? o.units : c.budget.sportsReserve;
}

/**
 * Songs kept for a film-release year: the last `songsPerYear` entry whose `from` is at or before the year, from the
 * language's own list when it has one, else `ranking.songsPerYear`.
 */
export function songsForYear(c: MusicConfig, year: number, language?: string): number {
  const list = (language && c.languages[language]?.songsPerYear) || c.ranking.songsPerYear;
  const entry = [...list].reverse().find((s) => s.from <= year) ?? list[0]!;
  return entry.songs;
}

/** The approved JioSaavn lists of one tag and language (none: the tag is not configured there). */
export function tagLists(c: MusicConfig, tag: SaavnTag, language: string): { id: string; name: string }[] {
  return c.tags.lists[tag]?.[language] ?? [];
}
