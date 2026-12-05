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

const Language = z.object({
  /** TMDB original_language code. */
  tmdbLanguage: z.string().min(2),
  channels: z.array(Channel).min(1),
});

const ClaudeStep = z.object({ model: z.string().min(1), effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']) });

const MusicCollection = z.discriminatedUnion('kind', [
  z.object({ id: z.string(), language: z.string(), kind: z.literal('this_year'), title: z.string().min(1) }),
  z.object({ id: z.string(), language: z.string(), kind: z.literal('mood'), mood: z.string(), title: z.string().min(1) }),
]);
export type MusicCollection = z.infer<typeof MusicCollection>;

const MusicFile = z.object({
  budget: z.object({ sportsReserve: z.number().int().min(0) }),
  mirror: z.object({ refreshAfterDays: z.number().int().min(1).max(30) }),
  languages: z.record(z.string(), Language),
  ranking: z.object({
    songsPerYear: z.array(z.object({ from: z.number().int(), songs: z.number().int().min(1) })).min(1),
    durationSeconds: z.object({ min: z.number().int().min(0), max: z.number().int().min(1) }),
    thisYearMinViewsPerDay: z.number().min(0).nullable(),
    thisYearMinAgeDays: z.number().int().min(0),
  }),
  moods: z.record(z.enum(TAGGED_MOODS), z.string().min(1)),
  claude: z.object({ parse: ClaudeStep, mood: ClaudeStep }),
  publishing: z.object({ writesPerRun: z.number().int().min(0), writesPerLockSlice: z.number().int().min(1) }),
  collections: z.array(MusicCollection),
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
  const years = c.ranking.songsPerYear.map((s) => s.from);
  if (years.some((y, i) => i > 0 && y <= years[i - 1]!)) errors.push('ranking.songsPerYear: `from` years must increase');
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

/** Songs kept for a film-release year (the last `songsPerYear` entry whose `from` is at or before the year). */
export function songsForYear(c: MusicConfig, year: number): number {
  const entry = [...c.ranking.songsPerYear].reverse().find((s) => s.from <= year) ?? c.ranking.songsPerYear[0]!;
  return entry.songs;
}
