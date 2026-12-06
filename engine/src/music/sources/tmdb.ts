import { z } from 'zod';
import { getJson, HttpError, type Transport } from '../../http.ts';

/**
 * TMDB (docs/11-music/plan.md §2): the anchor for which films were released when. Films per original language and
 * primary-release year, most-voted first, with music credits for the JioSaavn composer check. Read-only API v3 with
 * a read-access bearer token (sent as a header by the transport, never in the URL).
 */

const API = 'https://api.themoviedb.org/3/';

export class TmdbAuthError extends Error {}

const DiscoverResponse = z.object({
  page: z.number(),
  total_pages: z.number(),
  results: z.array(
    z.object({
      id: z.number(),
      title: z.string(),
      original_title: z.string().optional(),
      release_date: z.string().optional(),
      popularity: z.number().optional(),
    }),
  ),
});

const CreditsResponse = z.object({ crew: z.array(z.object({ name: z.string(), job: z.string() })).optional() });
const AltTitlesResponse = z.object({ titles: z.array(z.object({ title: z.string() })).optional() });
const MovieResponse = z.object({ overview: z.string().nullable().optional() });

/**
 * Alternative titles usable as names in Latin-script YouTube titles: printable ASCII, not the main title, deduplicated.
 * TMDB's original_title for Telugu films is in Telugu script, and some main titles differ from the common name
 * ("(Tillu)²" for Tillu Square), so these catch songs the main title misses.
 */
export function usableAltTitles(title: string, alts: string[]): string[] {
  const key = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const seen = new Set([key(title)]);
  const out: string[] = [];
  for (const a of alts.map((t) => t.trim())) {
    const k = key(a);
    if (!/^[ -~]+$/.test(a) || k.length < 3 || seen.has(k)) continue;
    seen.add(k);
    out.push(a);
  }
  return out;
}

export interface TmdbFilm {
  tmdbId: number;
  title: string;
  originalTitle?: string;
  /** Primary release date, YYYY-MM-DD. */
  releaseDate: string;
  year: number;
  popularity?: number;
  composers: string[];
  altTitles?: string[];
}

/** Music credits as the prototype matched them (job mentions music, composer or songs). */
export const isMusicCredit = (job: string): boolean => /music|composer|songs/i.test(job);

async function call(transport: Transport, endpoint: string, params: Record<string, string> = {}): Promise<unknown> {
  const url = new URL(endpoint, API);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  try {
    return await getJson(transport, url, { retries: 3, backoffMs: 1000 });
  } catch (err) {
    if (err instanceof HttpError && (err.status === 401 || err.status === 403)) throw new TmdbAuthError(`TMDB rejected the token (HTTP ${err.status}); check TMDB_API_READ_TOKEN`);
    throw err;
  }
}

/** A film's English synopsis ('' when TMDB has none). Read on demand by the dashboard; never stored. */
export async function fetchOverview(transport: Transport, tmdbId: number): Promise<string> {
  const res = MovieResponse.parse(await call(transport, `movie/${tmdbId}`, { language: 'en-US' }));
  return (res.overview ?? '').trim();
}

/** Every film with a primary release in `year` for one original language, with composer credits. Throws on any failure. */
export async function fetchFilms(transport: Transport, language: string, year: number, o: { maxPages?: number } = {}): Promise<TmdbFilm[]> {
  const films: TmdbFilm[] = [];
  for (let page = 1; ; page++) {
    const res = DiscoverResponse.parse(
      await call(transport, 'discover/movie', { with_original_language: language, primary_release_year: String(year), sort_by: 'vote_count.desc', page: String(page) }),
    );
    for (const f of res.results) {
      // A film without a release date cannot be placed in a year: never guessed.
      if (!f.release_date || !f.release_date.startsWith(`${year}-`)) continue;
      films.push({ tmdbId: f.id, title: f.title, originalTitle: f.original_title, releaseDate: f.release_date, year, popularity: f.popularity, composers: [] });
    }
    if (page >= res.total_pages || page >= (o.maxPages ?? 500)) break;
  }
  for (const f of films) {
    const credits = CreditsResponse.parse(await call(transport, `movie/${f.tmdbId}/credits`));
    f.composers = [...new Set((credits.crew ?? []).filter((c) => isMusicCredit(c.job)).map((c) => c.name))];
    const alts = AltTitlesResponse.parse(await call(transport, `movie/${f.tmdbId}/alternative_titles`));
    f.altTitles = usableAltTitles(f.title, (alts.titles ?? []).map((t) => t.title));
  }
  return films;
}
