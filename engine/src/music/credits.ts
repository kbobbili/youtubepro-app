import type { Transport } from '../http.ts';
import type { Store } from '../store.ts';
import { norm, sleep } from './text.ts';
import { fetchAlbumTracks } from './sources/jiosaavn.ts';
import { saveTracklist, tracklistFor, type TracklistRow } from './store.ts';

/**
 * Per-song artist credits (docs/11-music/plan.md §5.10). Naming data only: credits never change which songs are kept,
 * how they rank or which videos play.
 *
 * - Singers, music director and lyricist come from the song's verified JioSaavn track: the song is named exactly as its
 *   track (ADR-022), so `tmdbId|norm(title)` joins a ranked song to its track. Each artist carries JioSaavn's stable
 *   artist ID, which is the identity used to group songs by artist (spelling variants of one ID merge).
 * - When a song has no track credit, the music director falls back to the film's TMDB composer credits (film level:
 *   a film with several composers credits each song to all of them).
 */

export interface Artist {
  /** `saavn:<id>` for JioSaavn artists, `name:<normalized name>` for TMDB-only names. */
  id: string;
  name: string;
}

export interface SongCredits {
  singers: Artist[];
  composers: Artist[];
  lyricists: Artist[];
  /** track: from the song's verified track; film: composers only, from TMDB film credits; none. */
  source: 'track' | 'film' | 'none';
}

/**
 * JioSaavn music-director identities by normalized name, so TMDB-only names join them. TMDB's full names
 * ("Pritam Chakraborty") also map when the JioSaavn name is a leading part of them and is unique.
 */
function musicArtistsByName(albums: Iterable<TracklistRow['tracks']>, n: (s: string) => string): { get(name: string): Artist | undefined } {
  const counts = new Map<string, Map<string, { a: Artist; n: number }>>();
  for (const tracks of albums) {
    for (const tr of tracks) {
      for (const x of tr.artists ?? []) {
        if (x.role !== 'music') continue;
        const k = n(x.name);
        const ids = counts.get(k) ?? new Map();
        const e = ids.get(x.id) ?? { a: saavnArtist(x), n: 0 };
        e.n++;
        ids.set(x.id, e);
        counts.set(k, ids);
      }
    }
  }
  // The most credited ID wins when JioSaavn has several for one name.
  const best = new Map([...counts].map(([k, ids]) => [k, [...ids.values()].sort((a, b) => b.n - a.n)[0]!.a]));
  return {
    get(name: string) {
      if (best.has(name)) return best.get(name);
      const prefixes = [...best.keys()].filter((k) => name.startsWith(`${k} `) && k.length >= 4);
      return prefixes.length === 1 ? best.get(prefixes[0]!) : undefined;
    },
  };
}

const NONE: SongCredits = { singers: [], composers: [], lyricists: [], source: 'none' };

/** Track title variants that a song name may match: exact, and without a trailing "(…)" / "- …" qualifier. */
function titleKeys(title: string, n: (s: string) => string = norm): string[] {
  const base = title.replace(/\s*[([].*?[)\]]\s*$/, '').replace(/\s+-\s+.*$/, '');
  return [...new Set([n(title), n(base)].filter(Boolean))];
}

const saavnArtist = (a: { id: string; name: string }): Artist => ({ id: `saavn:${a.id}`, name: a.name });
const uniq = (xs: Artist[]): Artist[] => [...new Map(xs.map((a) => [a.id, a])).values()];

/**
 * Credits for every song of a language, keyed by song key (`tmdbId|norm(song)`, as `songKeyOf`). Reads track lists and
 * films once; songs without an entry have no credits.
 */
export function creditsIndex(store: Store, language: string, songs: { key: string; tmdbId: number; song: string }[]): Map<string, SongCredits> {
  const ids = [...new Set(songs.map((s) => s.tmdbId))];
  const tracksByFilm = new Map<number, Map<string, SongCredits>>();
  const composersByFilm = new Map<number, Artist[]>();
  // Names repeat across thousands of tracks: normalize each once (performance-optimizations.md P1a).
  const normed = new Map<string, string>();
  const n = (x: string): string => { let v = normed.get(x); if (v === undefined) normed.set(x, (v = norm(x))); return v; };
  // Every verified album of the language, read and parsed once: the name index needs them all, the songs their own.
  const albums = new Map<number, TracklistRow['tracks']>();
  for (const r of store.db.prepare(`SELECT tmdb_id, tracks_json FROM music_tracklists WHERE language = ? AND verification IN ('composer_match','exact_year')`).all(language) as { tmdb_id: number; tracks_json: string }[]) {
    albums.set(r.tmdb_id, JSON.parse(r.tracks_json) as TracklistRow['tracks']);
  }
  const filmRow = store.db.prepare('SELECT composers_json FROM music_films WHERE language = ? AND tmdb_id = ?');
  const byName = musicArtistsByName(albums.values(), n);
  const saavnByName = (name: string): Artist | undefined => byName.get(n(name));
  for (const id of ids) {
    const tracks = albums.get(id);
    if (tracks) {
      const m = new Map<string, SongCredits>();
      for (const tr of tracks) {
        if (!tr.artists?.length) continue;
        const by = (role: string) => uniq(tr.artists!.filter((a) => a.role === role).map(saavnArtist));
        const composers = by('music');
        // JioSaavn often lists the composer among the singers too. Keep a composer as singer only when no one else
        // is credited as singer (Himesh Reshammiya's solo songs), so duets aren't credited to the music director.
        const allSingers = by('singer');
        const others = allSingers.filter((a) => !composers.some((c) => c.id === a.id));
        const c: SongCredits = { singers: others.length ? others : allSingers, composers, lyricists: by('lyricist'), source: 'track' };
        for (const k of titleKeys(tr.title, n)) if (!m.has(k)) m.set(k, c);
      }
      tracksByFilm.set(id, m);
    }
    // Fallback music director: the album's own music credits when the film has a verified album (a song missing from
    // it, e.g. a promotional single), else TMDB's composers, mapped to a JioSaavn artist of the same name when one exists.
    const albumComposers = uniq([...(tracksByFilm.get(id)?.values() ?? [])].flatMap((c) => c.composers));
    const f = albumComposers.length ? undefined : filmRow.get(language, id) as { composers_json: string } | undefined;
    composersByFilm.set(id, albumComposers.length ? albumComposers : (f ? (JSON.parse(f.composers_json) as string[]) : []).map((x) => saavnByName(x) ?? { id: `name:${n(x)}`, name: x }));
  }

  const out = new Map<string, SongCredits>();
  for (const s of songs) {
    const fromTrack = titleKeys(s.song, n).map((k) => tracksByFilm.get(s.tmdbId)?.get(k)).find(Boolean);
    const filmComposers = composersByFilm.get(s.tmdbId) ?? [];
    if (fromTrack) out.set(s.key, fromTrack.composers.length ? fromTrack : { ...fromTrack, composers: filmComposers });
    else out.set(s.key, filmComposers.length ? { ...NONE, composers: filmComposers, source: 'film' } : NONE);
  }
  return out;
}

export interface CreditsRefreshReport {
  albums: number;
  refreshed: number;
  failed: { tmdbId: number; error: string }[];
}

/**
 * Re-read verified JioSaavn albums whose stored tracks predate structured credits, adding per-track artists and the
 * album's record label. No YouTube quota; resumable (albums already carrying credits are skipped unless `all`).
 */
export async function refreshCredits(o: {
  store: Store;
  transport: Transport;
  language: string;
  now: () => string;
  log: (line: string) => void;
  all?: boolean;
  pauseMs?: number;
}): Promise<CreditsRefreshReport> {
  const rows = o.store.db
    .prepare(`SELECT tmdb_id FROM music_tracklists WHERE language = ? AND source = 'jiosaavn' AND source_ref IS NOT NULL AND verification IN ('composer_match','exact_year') ORDER BY tmdb_id`)
    .all(o.language) as { tmdb_id: number }[];
  const report: CreditsRefreshReport = { albums: rows.length, refreshed: 0, failed: [] };
  for (const { tmdb_id } of rows) {
    const t = tracklistFor(o.store, o.language, tmdb_id)!;
    if (!o.all && t.tracks.length && t.tracks.every((tr) => tr.artists !== undefined) && 'label' in t.detail) continue;
    try {
      const d = await fetchAlbumTracks(o.transport, t.sourceRef!);
      saveTracklist(o.store, { ...t, tracks: d.tracks, detail: { ...t.detail, label: d.label }, fetchedAt: o.now() });
      report.refreshed++;
      if (report.refreshed % 100 === 0) o.log(`  credits: ${report.refreshed} album(s) refreshed`);
    } catch (err) {
      report.failed.push({ tmdbId: tmdb_id, error: (err as Error).message });
      if (report.failed.length >= 10 && report.failed.length > report.refreshed) throw new Error(`JioSaavn credits refresh failing: ${(err as Error).message}`);
    }
    await sleep(o.pauseMs ?? 150);
  }
  return report;
}
