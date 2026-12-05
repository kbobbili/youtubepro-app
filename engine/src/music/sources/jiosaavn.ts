import { z } from 'zod';
import { getJson, type Transport } from '../../http.ts';
import { decodeEntities, norm, sleep } from '../text.ts';

/**
 * JioSaavn album track lists (unofficial API, docs/11-music/plan.md §2). Used only to name songs consistently,
 * never to rank them, so play counts are not kept. An album is accepted only when it passes the composer check:
 * its music credit must share a name with a TMDB music credit (this rejected Ghost 2019 for Ghost 2012). When TMDB
 * lists no composer, only an album dated exactly the release year is accepted. If JioSaavn breaks, naming falls back
 * to Wikipedia (Phase 3) and then Claude's own names; nothing else depends on it.
 */

const API = 'https://www.jiosaavn.com/api.php';

const AlbumSearch = z.object({
  results: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        year: z.union([z.string(), z.number()]).nullish(),
        language: z.string().nullish(),
        // JioSaavn sends null for missing fields (e.g. an album with no composer credit).
        more_info: z.object({ music: z.string().nullish(), song_count: z.union([z.string(), z.number()]).nullish() }).passthrough().nullish(),
      }).passthrough(),
    )
    .optional(),
});

const AlbumDetails = z.object({
  title: z.string().nullish(),
  list: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        subtitle: z.string().nullish(),
        more_info: z
          .object({
            duration: z.union([z.string(), z.number()]).nullish(),
            /** The record label that owns the album (maps to a YouTube label channel). */
            label: z.string().nullish(),
            /** Per-track credits with stable JioSaavn artist IDs: role singer, music, lyricist, starring, … */
            artistMap: z.object({ artists: z.array(z.object({ id: z.string(), name: z.string(), role: z.string() }).passthrough()).nullish() }).passthrough().nullish(),
          })
          .passthrough()
          .nullish(),
      }).passthrough(),
    )
    .optional(),
});

export type AlbumCandidate = z.infer<typeof AlbumSearch>['results'] extends (infer T)[] | undefined ? T : never;

/** A credited artist of one track. `role` is JioSaavn's: singer, music (composer), lyricist, starring. */
export interface TrackArtist {
  id: string;
  name: string;
  role: string;
}

export interface Track {
  title: string;
  /** JioSaavn's display line ("Singer, Singer - Album"); `artists` is the structured form. */
  singers: string;
  durationSeconds: number;
  saavnId: string;
  artists?: TrackArtist[];
}

export interface FilmRef {
  title: string;
  originalTitle?: string;
  year: number;
  composers: string[];
}

export type TracklistResult =
  | { verification: 'composer_match' | 'exact_year'; albumId: string; album: string; albumYear: number; label: string | null; tracks: Track[]; candidates: number }
  | { verification: 'not_found' | 'rejected'; candidates: number };

async function call<T>(transport: Transport, params: Record<string, string>, schema: z.ZodType<T>): Promise<T> {
  const url = new URL(API);
  url.search = new URLSearchParams({ ...params, _format: 'json', _marker: '0', api_version: '4', ctx: 'web6dot0' }).toString();
  const parsed = schema.safeParse(await getJson(transport, url, { retries: 2, backoffMs: 1000 }));
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new Error(`JioSaavn ${params.__call} returned an unexpected shape (${first?.path.join('.')}: ${first?.message})`);
  }
  return parsed.data;
}

/** Title variants searched for a film ("OMG: Oh My God!" → "OMG", "Oh My God!"). */
export function titleVariants(f: FilmRef): string[] {
  return [...new Set([f.title, f.originalTitle ?? '', ...f.title.split(':')].map((s) => s.trim()).filter((s) => norm(s).length >= 3))];
}

/**
 * The acceptance rule, pure. Returns the best album or why none was accepted. Album years are unreliable (a year
 * early, or a re-release), so the composer check carries the weight; title and year only narrow the search.
 */
export function pickAlbum(f: FilmRef, language: string, candidates: AlbumCandidate[]): { album?: AlbumCandidate; verification: 'composer_match' | 'exact_year' | 'not_found' | 'rejected' } {
  if (!candidates.length) return { verification: 'not_found' };
  const wants = new Set(titleVariants(f).map(norm));
  const credit = new Set(f.composers.flatMap((n) => norm(n).split(' ')).filter((t) => t.length >= 4));
  const composerOk = (a: AlbumCandidate) =>
    credit.size ? norm(decodeEntities(a.more_info?.music ?? '')).split(' ').some((t) => credit.has(t)) : Number(a.year) === f.year;
  const titleOk = (a: AlbumCandidate) => {
    const t = norm(decodeEntities(a.title));
    // Exact title, or a suffixed album name ("Raaz 3 The Third Dimension") when the album year is close.
    return wants.has(t) || (Math.abs(Number(a.year) - f.year) <= 1 && [...wants].some((w) => t.startsWith(`${w} `) || w.startsWith(`${t} `)));
  };
  const album = candidates
    .filter((a) => composerOk(a))
    .filter((a) => a.language === language && Number(a.more_info?.song_count ?? 0) >= 3 && Number(a.year) >= f.year - 1 && titleOk(a))
    .sort((a, b) => Math.abs(Number(a.year) - f.year) - Math.abs(Number(b.year) - f.year))[0];
  if (!album) return { verification: 'rejected' };
  return { album, verification: credit.size ? 'composer_match' : 'exact_year' };
}

/** One album's tracks with structured credits, and its record label. */
export async function fetchAlbumTracks(transport: Transport, albumId: string): Promise<{ title: string | null; label: string | null; tracks: Track[] }> {
  const d = await call(transport, { __call: 'content.getAlbumDetails', albumid: albumId }, AlbumDetails);
  const list = d.list ?? [];
  return {
    title: d.title ? decodeEntities(d.title) : null,
    label: list.map((s) => s.more_info?.label).find((l) => !!l) ? decodeEntities(list.map((s) => s.more_info?.label).find((l) => !!l)!) : null,
    tracks: list.map((s) => ({
      title: decodeEntities(s.title), singers: decodeEntities(s.subtitle ?? ''), durationSeconds: Number(s.more_info?.duration ?? 0), saavnId: s.id,
      artists: (s.more_info?.artistMap?.artists ?? []).map((a) => ({ id: a.id, name: decodeEntities(a.name), role: a.role })),
    })),
  };
}

/** Search JioSaavn for a film's album and read its track list when one passes the acceptance rule. */
export async function fetchTracklist(transport: Transport, f: FilmRef, language: string, o: { pauseMs?: number } = {}): Promise<TracklistResult> {
  const pause = o.pauseMs ?? 150;
  const seen = new Map<string, AlbumCandidate>();
  for (const q of titleVariants(f)) {
    const res = await call(transport, { __call: 'search.getAlbumResults', q, p: '1', n: '10' }, AlbumSearch);
    for (const a of res.results ?? []) seen.set(a.id, a);
    await sleep(pause);
  }
  const candidates = [...seen.values()];
  const { album, verification } = pickAlbum(f, language, candidates);
  if (!album || (verification !== 'composer_match' && verification !== 'exact_year')) return { verification: verification as 'not_found' | 'rejected', candidates: candidates.length };
  const d = await fetchAlbumTracks(transport, album.id);
  await sleep(pause);
  return {
    verification, albumId: album.id, album: d.title ?? decodeEntities(album.title), albumYear: Number(album.year), label: d.label, candidates: candidates.length, tracks: d.tracks,
  };
}
