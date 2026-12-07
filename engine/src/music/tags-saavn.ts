import type { Transport } from '../http.ts';
import type { Store } from '../store.ts';
import { SAAVN_TAGS, tagLists, type MusicConfig, type SaavnTag } from './config.ts';
import type { RankedSong } from './rank.ts';
import { fetchPlaylist, searchPlaylists, SAAVN_EDITOR_UID, type PlaylistRead, type PlaylistSong } from './sources/jiosaavn.ts';
import { shownRankings, type TracklistRow } from './store.ts';
import { norm, sleep } from './text.ts';

/**
 * Dance, Workout and Road trip from JioSaavn's editorial lists (docs/11-music/jiosaavn-tags.md). A separate,
 * overlapping layer beside Claude's one mood per song: tags choose which songs are in a list; YouTube views still decide
 * the order. JioSaavn only, no YouTube quota; weekly (and `pnpm music tags`), never in the hourly sports chain.
 *
 * - Lists are trusted by ID (config `tags.lists`, approved by the user); songs come from whatever the editors put there.
 * - A JioSaavn song matches at most one of our songs, and only unambiguously (§5.3): by its JioSaavn ID through an
 *   accepted track list, else by film and song name when its own language is the tag's language, the film name is
 *   unique within ±1 year, and the song name is exact. Version qualifiers ("Remix", "Reprise") are never removed.
 * - All or nothing per tag and language (§5.4): one failed or short list keeps the tag's previous songs.
 */

/** Songs JioSaavn may report but not serve: a read this many songs short of the total is still accepted (§5.4). */
export const SHORT_READ_SLACK = 2;
/** A tag is stale when its last successful refresh is older than this (two missed weekly runs plus a day; §5.4). */
export const TAG_STALE_DAYS = 15;

/** A song the tags step can match: the songs the dashboard shows (§5.2), album-only songs included. */
export interface PoolSong {
  key: string;
  tmdbId: number;
  song: string;
  videoId: string;
  film: string;
  views: number;
}

/** The shown rankings' songs of one language, from the first configured year to the current one (as the dashboard). */
export function tagPool(store: Store, cfg: MusicConfig, language: string, now: string): PoolSong[] {
  const first = cfg.ranking.songsPerYear[0]!.from;
  const out = new Map<string, PoolSong>();
  for (const y of shownRankings<RankedSong>(store, language, first, Number(now.slice(0, 4)))) {
    for (const s of y.shown?.songs ?? []) if (!out.has(s.key)) out.set(s.key, { key: s.key, tmdbId: s.tmdbId, song: s.song, videoId: s.videoId, film: s.film, views: s.views });
  }
  return [...out.values()];
}

// ---- Matching (§5.3) ----------------------------------------------------------------------------------------------

/** `(From "Film")`, `[From Film]`, `- From "Film"`: names the film, and is the one suffix that may be removed. */
const FROM = /\s*(?:[([]\s*|-\s+)from\s+(?:the\s+)?(?:(?:film|movie)\s+)?["“']?([^"”'()[\]]+?)["”']?\s*(?:[)\]]|$)/i;

/** The film a `Song (From "Film")` title or album names, if any. */
export const fromFilm = (s: string): string | undefined => FROM.exec(s)?.[1]?.trim();
/** A title without its `(From "Film")` suffix. Nothing else is removed: version qualifiers stay (§5.3 rule 3). */
export const withoutFrom = (s: string): string => s.replace(FROM, ' ').trim();

export type MatchResult =
  | { kind: 'matched'; key: string; by: 'saavn_id' | 'film_song' }
  /** The film is ours but the song is not (a later backfill could add it). */
  | { kind: 'missing' }
  | { kind: 'ambiguous' }
  | { kind: 'unmatched' };

export type Matcher = (s: PlaylistSong) => MatchResult;

/** Builds the matcher for one language over the pool. Reads track lists, aliases and films once. */
export function tagMatcher(store: Store, language: string, pool: PoolSong[]): Matcher {
  const byKey = new Set(pool.map((s) => s.key));
  const filmIds = [...new Set(pool.map((s) => s.tmdbId))];

  // Claude's merged names (music_aliases): a track or JioSaavn title may carry an alias of the ranked song name.
  const aliasRows = store.db.prepare('SELECT tmdb_id, alias, canonical FROM music_aliases WHERE language = ?').all(language) as { tmdb_id: number; alias: string; canonical: string }[];
  const alias = new Map(aliasRows.map((r) => [`${r.tmdb_id}|${norm(r.alias)}`, `${r.tmdb_id}|${norm(r.canonical)}`]));
  /** Our song key for a film and a title, exact (after the `From` suffix only), else through an alias. */
  const songKey = (tmdbId: number, title: string): string | undefined => {
    for (const k of new Set([norm(title), norm(withoutFrom(title))])) {
      if (!k) continue;
      const key = `${tmdbId}|${k}`;
      if (byKey.has(key)) return key;
      const a = alias.get(key);
      if (a && byKey.has(a)) return a;
    }
    return undefined;
  };

  // Rule 1: JioSaavn song ID → our song, only through accepted (composer-verified) track lists of this language.
  const bySaavnId = new Map<string, string | null>(); // null: the film is ours, the song is not
  const trackRow = store.db.prepare(`SELECT tracks_json FROM music_tracklists WHERE language = ? AND tmdb_id = ? AND verification IN ('composer_match','exact_year')`);
  for (const id of filmIds) {
    const t = trackRow.get(language, id) as { tracks_json: string } | undefined;
    if (!t) continue;
    for (const tr of JSON.parse(t.tracks_json) as TracklistRow['tracks']) if (tr.saavnId) bySaavnId.set(tr.saavnId, songKey(id, tr.title) ?? null);
  }

  // Rule 2: our films by name (title and original title), with their release year.
  const films = new Map<string, { tmdbId: number; year: number }[]>();
  const filmRows = store.db.prepare('SELECT tmdb_id, title, original_title, year FROM music_films WHERE language = ?').all(language) as { tmdb_id: number; title: string; original_title: string | null; year: number }[];
  for (const f of filmRows) {
    for (const n of new Set([norm(f.title), norm(f.original_title ?? '')])) if (n) (films.get(n) ?? films.set(n, []).get(n)!).push({ tmdbId: f.tmdb_id, year: f.year });
  }
  const inPool = new Set(filmIds);

  return (s) => {
    if (bySaavnId.has(s.saavnId)) {
      const key = bySaavnId.get(s.saavnId);
      return key ? { kind: 'matched', key, by: 'saavn_id' } : { kind: 'missing' };
    }
    // A title without a language marker proves nothing about the recording's language: JioSaavn's own field must agree.
    if (s.language !== language || !s.year) return { kind: 'unmatched' };
    const film = norm(fromFilm(s.title) ?? fromFilm(s.album) ?? s.album);
    const cands = (films.get(film) ?? []).filter((f) => Math.abs(f.year - s.year!) <= 1);
    if (cands.length > 1) return { kind: 'ambiguous' };
    if (!cands.length) return { kind: 'unmatched' };
    const f = cands[0]!;
    if (!inPool.has(f.tmdbId)) return { kind: 'missing' };
    const key = songKey(f.tmdbId, s.title);
    return key ? { kind: 'matched', key, by: 'film_song' } : { kind: 'missing' };
  };
}

// ---- Membership and refresh rows (§6) -------------------------------------------------------------------------------

export interface TagMember {
  songKey: string;
  tmdbId: number;
  videoId: string;
  /** Sorted list IDs and JioSaavn song IDs that put the song in the tag. */
  refs: { lists: string[]; songs: string[] };
  matchedBy: 'saavn_id' | 'film_song';
  firstSeenAt: string;
}

export interface TagSummary {
  lists: number;
  read: number;
  matched: number;
  joined: number;
  left: number;
  missing: number;
  ambiguous: number;
  unmatched: number;
}

export interface TagRefreshRow {
  language: string;
  tag: string;
  lastAttemptAt: string;
  lastAttemptStatus: 'ok' | 'failed';
  lastAttemptNote: string | null;
  lastSuccessAt: string | null;
  failingSince: string | null;
  listsRead: Record<string, string[]> | null;
  summary: TagSummary | null;
}

export function tagMembers(store: Store, language: string, tag: string): TagMember[] {
  const rows = store.db.prepare(`SELECT * FROM music_song_tags WHERE language = ? AND tag = ? AND source = 'jiosaavn' ORDER BY song_key`).all(language, tag) as {
    song_key: string; tmdb_id: number; video_id: string; source_refs_json: string; matched_by: TagMember['matchedBy']; first_seen_at: string;
  }[];
  return rows.map((r) => ({ songKey: r.song_key, tmdbId: r.tmdb_id, videoId: r.video_id, refs: JSON.parse(r.source_refs_json), matchedBy: r.matched_by, firstSeenAt: r.first_seen_at }));
}

export function tagRefreshRows(store: Store): TagRefreshRow[] {
  const rows = store.db.prepare('SELECT * FROM music_tag_refresh ORDER BY language, tag').all() as {
    language: string; tag: string; last_attempt_at: string; last_attempt_status: 'ok' | 'failed'; last_attempt_note: string | null; last_success_at: string | null;
    failing_since: string | null; lists_read_json: string | null; summary_json: string | null;
  }[];
  return rows.map((r) => ({
    language: r.language, tag: r.tag, lastAttemptAt: r.last_attempt_at, lastAttemptStatus: r.last_attempt_status, lastAttemptNote: r.last_attempt_note,
    lastSuccessAt: r.last_success_at, failingSince: r.failing_since, listsRead: r.lists_read_json ? JSON.parse(r.lists_read_json) : null, summary: r.summary_json ? JSON.parse(r.summary_json) : null,
  }));
}

/** A failed attempt: membership untouched; `failing_since` keeps the first failure after the last success. */
function recordFailure(store: Store, language: string, tag: string, at: string, note: string): void {
  store.db.prepare(
    `INSERT INTO music_tag_refresh (language, tag, last_attempt_at, last_attempt_status, last_attempt_note, failing_since) VALUES (?,?,?,'failed',?,?)
     ON CONFLICT(language, tag) DO UPDATE SET last_attempt_at = excluded.last_attempt_at, last_attempt_status = 'failed', last_attempt_note = excluded.last_attempt_note,
       failing_since = COALESCE(music_tag_refresh.failing_since, excluded.failing_since)`,
  ).run(language, tag, at, note, at);
}

/**
 * Replace one tag's membership with `next` as a diff, in one transaction with its refresh row: songs no longer matched
 * are deleted, new ones inserted with `first_seen_at = at`, continuing ones keep `first_seen_at` and are updated only
 * when their video, refs or rule changed. A rerun with the same lists changes no membership row.
 */
function writeMembership(store: Store, language: string, tag: string, next: Map<string, Omit<TagMember, 'firstSeenAt'>>, at: string, listsRead: Record<string, string[]>, summary: Omit<TagSummary, 'joined' | 'left'>): TagSummary {
  return store.tx(() => {
    const prev = new Map(tagMembers(store, language, tag).map((m) => [m.songKey, m]));
    const del = store.db.prepare(`DELETE FROM music_song_tags WHERE language = ? AND tag = ? AND song_key = ? AND source = 'jiosaavn'`);
    const ins = store.db.prepare(`INSERT INTO music_song_tags (language, tag, song_key, tmdb_id, video_id, source, source_refs_json, matched_by, first_seen_at) VALUES (?,?,?,?,?,'jiosaavn',?,?,?)`);
    const upd = store.db.prepare(`UPDATE music_song_tags SET video_id = ?, source_refs_json = ?, matched_by = ? WHERE language = ? AND tag = ? AND song_key = ? AND source = 'jiosaavn'`);
    let joined = 0, left = 0;
    for (const key of prev.keys()) if (!next.has(key)) { del.run(language, tag, key); left++; }
    for (const [key, m] of next) {
      const refs = JSON.stringify(m.refs);
      const p = prev.get(key);
      if (!p) { ins.run(language, tag, key, m.tmdbId, m.videoId, refs, m.matchedBy, at); joined++; }
      else if (p.videoId !== m.videoId || JSON.stringify(p.refs) !== refs || p.matchedBy !== m.matchedBy) upd.run(m.videoId, refs, m.matchedBy, language, tag, key);
    }
    const full: TagSummary = { ...summary, joined, left };
    store.db.prepare(
      `INSERT INTO music_tag_refresh (language, tag, last_attempt_at, last_attempt_status, last_attempt_note, last_success_at, failing_since, lists_read_json, summary_json)
       VALUES (?,?,?,'ok',NULL,?,NULL,?,?)
       ON CONFLICT(language, tag) DO UPDATE SET last_attempt_at = excluded.last_attempt_at, last_attempt_status = 'ok', last_attempt_note = NULL,
         last_success_at = excluded.last_success_at, failing_since = NULL, lists_read_json = excluded.lists_read_json, summary_json = excluded.summary_json`,
    ).run(language, tag, at, at, JSON.stringify(listsRead), JSON.stringify(full));
    return full;
  });
}

/** Whether a read is complete enough to replace a tag (§5.4): not empty, and at most `SHORT_READ_SLACK` short. */
export function readProblem(r: PlaylistRead): string | undefined {
  if (!r.songs.length) return `list ${r.id} came back empty`;
  if (r.songs.length < r.total - SHORT_READ_SLACK) return `list ${r.id} read short: ${r.songs.length} of ${r.total} songs`;
  return undefined;
}

export interface TagRefreshReport extends Partial<TagSummary> {
  language: string;
  tag: SaavnTag;
  status: 'ok' | 'failed';
  note?: string;
}

/**
 * Refresh every configured tag of one language (§5.1): read every page of every list, match, write. A failure keeps
 * that tag as it is and the next tag goes ahead. Only database errors throw.
 */
export async function refreshTags(o: {
  store: Store;
  cfg: MusicConfig;
  transport: Transport;
  language: string;
  now: () => string;
  log?: (line: string) => void;
  pauseMs?: number;
  /** Lists read in this run, shared across languages and tags (a list configured twice is read once). */
  cache?: Map<string, PlaylistRead>;
}): Promise<TagRefreshReport[]> {
  const { store, cfg, language } = o;
  const tags = SAAVN_TAGS.filter((t) => tagLists(cfg, t, language).length);
  if (!tags.length) return [];
  const pool = tagPool(store, cfg, language, o.now());
  const byKey = new Map(pool.map((s) => [s.key, s]));
  const match = tagMatcher(store, language, pool);
  const cache = o.cache ?? new Map<string, PlaylistRead>();
  const out: TagRefreshReport[] = [];
  for (const tag of tags) {
    const lists = tagLists(cfg, tag, language);
    const reads: PlaylistRead[] = [];
    let problem: string | undefined;
    for (const l of lists) {
      try {
        let r = cache.get(l.id);
        if (!r) {
          r = await fetchPlaylist(o.transport, l.id, { pauseMs: o.pauseMs });
          cache.set(l.id, r);
          await sleep(o.pauseMs ?? 200);
        }
        problem = readProblem(r);
        if (problem) break;
        reads.push(r);
      } catch (err) {
        problem = `list ${l.id} (${l.name}): ${(err as Error).message}`;
        break;
      }
    }
    const at = o.now();
    if (problem) {
      store.tx(() => recordFailure(store, language, tag, at, problem!));
      out.push({ language, tag, status: 'failed', note: problem });
      o.log?.(`  tags ${language} ${tag}: FAILED, kept the previous songs (${problem})`);
      continue;
    }
    const next = new Map<string, Omit<TagMember, 'firstSeenAt'>>();
    const seen = new Set<string>();
    let missing = 0, ambiguous = 0, unmatched = 0, read = 0;
    for (const r of reads) {
      for (const s of r.songs) {
        read++;
        const m = match(s);
        if (m.kind !== 'matched') {
          if (!seen.has(s.saavnId)) { if (m.kind === 'missing') missing++; else if (m.kind === 'ambiguous') ambiguous++; else unmatched++; }
          seen.add(s.saavnId);
          continue;
        }
        seen.add(s.saavnId);
        const song = byKey.get(m.key)!;
        const e = next.get(m.key) ?? { songKey: m.key, tmdbId: song.tmdbId, videoId: song.videoId, refs: { lists: [], songs: [] }, matchedBy: m.by };
        if (!e.refs.lists.includes(r.id)) e.refs.lists.push(r.id);
        if (!e.refs.songs.includes(s.saavnId)) e.refs.songs.push(s.saavnId);
        if (m.by === 'saavn_id') e.matchedBy = 'saavn_id';
        next.set(m.key, e);
      }
    }
    for (const e of next.values()) { e.refs.lists.sort(); e.refs.songs.sort(); }
    const listsRead = Object.fromEntries(reads.map((r) => [r.id, r.songs.map((s) => s.saavnId)]));
    const summary = writeMembership(store, language, tag, next, at, listsRead, { lists: reads.length, read, matched: next.size, missing, ambiguous, unmatched });
    out.push({ language, tag, status: 'ok', ...summary });
    o.log?.(`  tags ${language} ${tag}: ${summary.matched} songs (+${summary.joined} −${summary.left}) from ${summary.lists} list(s), ${summary.read} read; missing ${summary.missing}, ambiguous ${summary.ambiguous}, unmatched ${summary.unmatched}`);
  }
  return out;
}

// ---- Health (§5.4, §7) -----------------------------------------------------------------------------------------------

/** Failing (latest attempt failed) and stale (no success for `TAG_STALE_DAYS`, by time) are separate warnings. */
export function tagWarnings(row: TagRefreshRow | undefined, now: string): { failing: boolean; stale: boolean; never: boolean } {
  if (!row?.lastSuccessAt) return { failing: row?.lastAttemptStatus === 'failed', stale: false, never: true };
  return {
    failing: row.lastAttemptStatus === 'failed',
    stale: Date.parse(now) - Date.parse(row.lastSuccessAt) > TAG_STALE_DAYS * 86_400_000,
    never: false,
  };
}

// ---- Candidate lists (§4.1): search proposes, the user approves IDs -------------------------------------------------

/**
 * Search text per tag, the words an editorial list's title must contain to be proposed, and the search text for one
 * year of the Moods range (year lists are allowed there, mood-corrections-and-tag-moods.md B.2).
 */
export const TAG_SEARCH: Record<SaavnTag, { terms: string[]; words: string[]; yearTerms: (year: number) => string[] }> = {
  dance: { terms: ['dance', 'dance hits'], words: ['dance'], yearTerms: (y) => [`dance hits ${y}`, `${y} dance`] },
  workout: { terms: ['workout', 'gym'], words: ['workout', 'gym'], yearTerms: (y) => [`workout ${y}`, `gym ${y}`] },
  road_trip: { terms: ['road trip', 'drive'], words: ['road', 'drive', 'trip'], yearTerms: (y) => [`road trip hits ${y}`, `road trip ${y}`] },
};
const LANG_SEARCH: Record<string, string[]> = { hindi: ['hindi', 'bollywood'], telugu: ['telugu', 'tollywood'] };

export interface TagCandidate {
  id: string;
  title: string;
  owner: string | null;
  total: number;
  read: number;
  matched: number;
  /** Already in config `tags.lists`. */
  configured: boolean;
  /** Decade or year lists ("90s Dance Dhamaaka", "Dance Hits 2023"): labelled, not dropped. */
  dated: boolean;
  /** The year a year list names ("Dance Hits 2023"), else null. Year lists for the Moods range are allowed (B.2). */
  year: number | null;
  /** The list's top matches by views: "Song (Film)". */
  sample: string[];
}

/**
 * Editorial lists that search proposes for each tag of one language, read in full and matched by the same rules as the
 * refresh, most matches first. Configured lists are always included. `years` (the Moods range) adds a search per year
 * (B.2). Reads JioSaavn only; writes nothing.
 */
export async function tagCandidates(o: { store: Store; cfg: MusicConfig; transport: Transport; language: string; now: string; pauseMs?: number; years?: number[] }): Promise<{ tag: SaavnTag; lists: TagCandidate[] }[]> {
  const pool = tagPool(o.store, o.cfg, o.language, o.now);
  const byKey = new Map(pool.map((s) => [s.key, s]));
  const match = tagMatcher(o.store, o.language, pool);
  const out: { tag: SaavnTag; lists: TagCandidate[] }[] = [];
  for (const tag of SAAVN_TAGS) {
    const configured = new Set(tagLists(o.cfg, tag, o.language).map((l) => l.id));
    const ids = new Set(configured);
    for (const p of LANG_SEARCH[o.language] ?? [o.language]) {
      for (const t of [...TAG_SEARCH[tag].terms, ...(o.years ?? []).flatMap((y) => TAG_SEARCH[tag].yearTerms(y))]) {
        for (const c of await searchPlaylists(o.transport, `${p} ${t}`)) {
          const title = c.title.toLowerCase();
          if (c.editorial && c.language === o.language && TAG_SEARCH[tag].words.some((w) => title.includes(w))) ids.add(c.id);
        }
        await sleep(o.pauseMs ?? 300);
      }
    }
    const lists: TagCandidate[] = [];
    for (const id of ids) {
      const r = await fetchPlaylist(o.transport, id, { pauseMs: o.pauseMs });
      await sleep(o.pauseMs ?? 300);
      if (r.owner !== SAAVN_EDITOR_UID && !configured.has(id)) continue;
      const keys = [...new Set(r.songs.map(match).flatMap((m) => (m.kind === 'matched' ? [m.key] : [])))];
      const top = keys.map((k) => byKey.get(k)!).sort((a, b) => b.views - a.views).slice(0, 5);
      lists.push({
        id, title: r.title, owner: r.owner, total: r.total, read: r.songs.length, matched: keys.length, configured: configured.has(id),
        dated: /\b\d0s\b|\b(19|20)\d\d\b/i.test(r.title), year: Number(/\b((?:19|20)\d\d)\b/.exec(r.title)?.[1]) || null, sample: top.map((s) => `${s.song} (${s.film})`),
      });
    }
    out.push({ tag, lists: lists.sort((a, b) => b.matched - a.matched || a.id.localeCompare(b.id)) });
  }
  return out;
}
