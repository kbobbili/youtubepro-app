import type { Transport } from '../http.ts';
import type { Store } from '../store.ts';
import { fetchTracklist } from './sources/jiosaavn.ts';
import { fetchFilms, TmdbAuthError } from './sources/tmdb.ts';
import { filmsFor, replaceFilms, saveTracklist, tracklistFor, type FilmRow } from './store.ts';

/**
 * Films and track lists for one language-year (docs/11-music/plan.md §2 steps 1–2).
 * - TMDB failure keeps the last stored film list (degraded, not fatal); a rejected token needs the user.
 * - A verified track list is kept for good. A film with no accepted album is retried after `retryAfterDays`, when
 *   JioSaavn may have added it or TMDB may have gained a composer credit.
 * - JioSaavn failure keeps every stored track list; after several consecutive errors it is skipped for the rest of
 *   the run. A missing track list only degrades naming (Claude names + merge pass).
 */

export interface FilmsReport {
  language: string;
  year: number;
  films: number;
  filmsFromStore: boolean;
  tracklists: { kept: number; fetched: number; composer_match: number; exact_year: number; not_found: number; rejected: number; errors: number; skipped: number };
  issues: string[];
}

const MAX_CONSECUTIVE_SAAVN_ERRORS = 5;

export async function refreshFilms(o: {
  store: Store;
  tmdb: Transport;
  saavn: Transport;
  language: string;
  tmdbLanguage: string;
  year: number;
  now: () => string;
  tracklists?: boolean;
  retryAfterDays?: number;
  saavnPauseMs?: number;
  log?: (line: string) => void;
}): Promise<FilmsReport> {
  const { store, language, year } = o;
  const report: FilmsReport = {
    language, year, films: 0, filmsFromStore: false,
    tracklists: { kept: 0, fetched: 0, composer_match: 0, exact_year: 0, not_found: 0, rejected: 0, errors: 0, skipped: 0 }, issues: [],
  };
  let films: FilmRow[];
  try {
    const fetched = await fetchFilms(o.tmdb, o.tmdbLanguage, year);
    replaceFilms(store, language, year, fetched.map((f) => ({ ...f, originalTitle: f.originalTitle ?? null, popularity: f.popularity ?? null, altTitles: f.altTitles ?? [] })), o.now());
    films = filmsFor(store, language, year);
  } catch (err) {
    if (err instanceof TmdbAuthError) throw err;
    films = filmsFor(store, language, year);
    report.filmsFromStore = true;
    report.issues.push(`TMDB failed (${(err as Error).message}); using ${films.length} stored film(s) for ${year}`);
  }
  report.films = films.length;
  o.log?.(`${language} ${year}: ${films.length} film(s)${report.filmsFromStore ? ' (stored list)' : ' from TMDB'}, ${films.filter((f) => f.composers.length).length} with a composer credit`);
  if (o.tracklists === false) return report;

  const retryBefore = Date.parse(o.now()) - (o.retryAfterDays ?? 30) * 86_400_000;
  let consecutiveErrors = 0;
  for (const f of films) {
    const existing = tracklistFor(store, language, f.tmdbId);
    const verified = existing && (existing.verification === 'composer_match' || existing.verification === 'exact_year');
    if (verified || (existing && Date.parse(existing.fetchedAt) > retryBefore)) {
      report.tracklists.kept++;
      continue;
    }
    if (consecutiveErrors >= MAX_CONSECUTIVE_SAAVN_ERRORS) {
      report.tracklists.skipped++;
      continue;
    }
    try {
      const r = await fetchTracklist(o.saavn, { title: f.title, originalTitle: f.originalTitle ?? undefined, year: f.year, composers: f.composers }, language, { pauseMs: o.saavnPauseMs });
      consecutiveErrors = 0;
      report.tracklists.fetched++;
      report.tracklists[r.verification]++;
      saveTracklist(store, {
        language, tmdbId: f.tmdbId, fetchedAt: o.now(), verification: r.verification,
        ...(r.verification === 'composer_match' || r.verification === 'exact_year'
          ? { source: 'jiosaavn' as const, sourceRef: r.albumId, tracks: r.tracks, detail: { album: r.album, albumYear: r.albumYear, label: r.label, candidates: r.candidates } }
          : { source: 'none' as const, sourceRef: null, tracks: [], detail: { candidates: r.candidates } }),
      });
    } catch (err) {
      consecutiveErrors++;
      report.tracklists.errors++;
      if (consecutiveErrors === MAX_CONSECUTIVE_SAAVN_ERRORS) {
        report.issues.push(`JioSaavn failed ${MAX_CONSECUTIVE_SAAVN_ERRORS} times in a row (last: ${(err as Error).message}); remaining films keep their stored track lists`);
      }
    }
  }
  if (report.tracklists.errors && consecutiveErrors < MAX_CONSECUTIVE_SAAVN_ERRORS) report.issues.push(`JioSaavn errors for ${report.tracklists.errors} film(s); they are retried next run`);
  return report;
}
