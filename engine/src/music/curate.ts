import fs from 'node:fs';
import path from 'node:path';
import type { Store } from '../store.ts';
import { songsForYear, type MusicConfig } from './config.ts';
import { buildCatalog, rankYear, type MusicCatalog, type RankedSong } from './rank.ts';
import { filmsFor, latestCompleteRankings, saveRanking, tagsFor, tagsForFilms, videoStates } from './store.ts';
import { applyAliases, loadTracklists, tagDoneFor, tagYear, yearCandidates, type TagDeps, type TagReport } from './tag.ts';

/**
 * `curate` = tag → merge → mood → rank → snapshot for one language-year; `catalog` = latest complete snapshot per year →
 * `data/music-catalog.json` (docs/11-music/plan.md §5.3, §5.9 Slice 6).
 */

export interface CurateReport {
  tag?: TagReport;
  version: number;
  complete: boolean;
  songs: number;
  topN: number;
  incomplete: string[];
  droppedSongs: number;
}

/**
 * A snapshot is complete only when every candidate is tagged at the current prompt version and every song has a mood.
 * An incomplete snapshot is still saved (for status) but the catalog ignores it and keeps the year's last complete one.
 */
export async function curateYear(d: TagDeps & { cfg: MusicConfig; skipTag?: boolean }): Promise<CurateReport> {
  const { store, language, year } = d;
  const tag = d.skipTag ? undefined : await tagYear(d);
  const films = filmsFor(store, language, year);
  const tracklists = loadTracklists(store, language, films);
  const candidates = yearCandidates(d, films, tracklists);
  const stored = tagsFor(store, candidates.map((c) => c.videoId));
  const untagged = candidates.filter((c) => !tagDoneFor(stored.get(c.videoId), year)).length;
  const tags = applyAliases(store, language, tagsForFilms(store, language, films.map((f) => f.tmdbId)));
  const ranking = rankYear({ films, tags, videos: videoStates(store, tags.map((t) => t.videoId)), duration: d.cfg.ranking.durationSeconds });

  const incomplete: string[] = [];
  if (!films.length) incomplete.push(`no films stored for ${language} ${year}`);
  if (untagged) incomplete.push(`${untagged} candidate video(s) not tagged at the current prompt version`);
  if (ranking.songsWithoutMood) incomplete.push(`${ranking.songsWithoutMood} song(s) without a mood`);
  if (tag?.stopped) incomplete.push(`tagging stopped early (${tag.stopped})`);
  const complete = incomplete.length === 0;
  const version = saveRanking<RankedSong>(store, { language, year, complete, songs: ranking.songs, issues: incomplete, createdAt: d.now() });
  return { tag, version, complete, songs: ranking.songs.length, topN: songsForYear(d.cfg, year, d.language), incomplete, droppedSongs: ranking.droppedSongs };
}

/** The catalog from each year's latest complete snapshot (all languages, or one). */
export function musicCatalog(store: Store, cfg: MusicConfig, now: string, language?: string): MusicCatalog {
  const languages = language ? [language] : Object.keys(cfg.languages);
  const rankings = languages.flatMap((l) =>
    latestCompleteRankings<RankedSong>(store, l).map((r) => ({ language: l, year: r.year, version: r.version, createdAt: r.createdAt, songs: r.songs })),
  );
  return buildCatalog({
    now, collections: cfg.collections.filter((c) => languages.includes(c.language)), moods: cfg.moods, songsPerYear: (y, l) => songsForYear(cfg, y, l),
    thisYear: { minViewsPerDay: cfg.ranking.thisYearMinViewsPerDay, minAgeDays: cfg.ranking.thisYearMinAgeDays, size: cfg.ranking.thisYearSize }, rankings,
  });
}

/** Build the catalog from each year's latest complete snapshot and write it atomically. */
export function writeCatalog(store: Store, cfg: MusicConfig, file: string, now: string): MusicCatalog {
  const catalog = musicCatalog(store, cfg, now);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(catalog, null, 1));
  fs.renameSync(tmp, file);
  return catalog;
}
