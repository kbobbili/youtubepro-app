/**
 * Music prototype (docs/11-music/plan.md §7): one language-year, two rankings compared.
 *   A. YouTube views of official label videos
 *   JioSaavn (unofficial) supplies composer-verified track lists only, never ranking.
 * Throwaway code: state lives in data/prototype/music/*.json, never in the sports database.
 *
 *   tsx engine/prototype/music/proto.ts films | saavn | mirror | candidates | parse | rank | publish
 */
import fs from 'node:fs';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { loadEnv, repoRoot, youtubeApiKey } from '../../src/config.ts';
import { quotaDay } from '../../src/quota.ts';
import { parseIsoDuration } from '../../src/youtube/client.ts';
import { authorizedTransport, oauthClientFromEnv, TokenProvider } from '../../src/youtube/oauth.ts';

const root = repoRoot();
loadEnv(root);
const DIR = path.join(root, 'data', 'prototype', 'music');
fs.mkdirSync(DIR, { recursive: true });

const YEAR = Number(process.env.PROTO_YEAR ?? 2012);
const TOP_N = Number(process.env.PROTO_TOP ?? 100);
/** Prototype's own cap on YouTube units per Pacific day, leaving room for the sports runs. */
const BUDGET = Number(process.env.PROTO_BUDGET ?? 6500);
const MODEL = 'claude-opus-5-5';

const LABELS = [
  { slug: 't-series', name: 'T-Series', uploads: 'UUq-Fj5jknLsUf-MWSy4_brA', videoCount: 27669 },
  { slug: 'sony', name: 'Sony Music India', uploads: 'UU56gTxNs4f9xZ7Pa2i5xNzg', videoCount: 12877 },
  { slug: 'yrf', name: 'YRF', uploads: 'UUbTLwN10NoCU4WDzLf1JMOA', videoCount: 5232 },
];

// ---- small helpers -----------------------------------------------------------

const file = (n: string) => path.join(DIR, n);
const save = (n: string, d: unknown) => fs.writeFileSync(file(n), JSON.stringify(d, null, 1));
const load = <T>(n: string): T => JSON.parse(fs.readFileSync(file(n), 'utf8')) as T;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (...a: unknown[]) => console.log(...a);

export const norm = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\(?original motion picture soundtrack\)?/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const decode = (s: string) =>
  s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

function quota(): { day: string; units: number } {
  const day = quotaDay(new Date().toISOString());
  const q = fs.existsSync(file('quota.json')) ? load<{ day: string; units: number }>('quota.json') : { day, units: 0 };
  return q.day === day ? q : { day, units: 0 };
}
function spend(units: number): void {
  const q = quota();
  if (q.units + units > BUDGET) throw new Error(`Prototype YouTube budget reached (${q.units}/${BUDGET} units today); resume after midnight Pacific`);
  q.units += units;
  save('quota.json', q);
}

async function yt(endpoint: string, params: Record<string, string>): Promise<any> {
  const u = new URL(endpoint, 'https://www.googleapis.com/youtube/v3/');
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set('key', youtubeApiKey());
  for (let attempt = 0; ; attempt++) {
    spend(1);
    const r = await fetch(u, { signal: AbortSignal.timeout(30_000) });
    const j = (await r.json()) as any;
    if (r.ok) return j;
    if (r.status >= 500 && attempt < 2) {
      await sleep(1000 * (attempt + 1));
      continue;
    }
    throw new Error(`YouTube ${endpoint} ${r.status}: ${JSON.stringify(j.error?.errors?.[0] ?? j).slice(0, 200)}`);
  }
}

// ---- 1. films (TMDB) ---------------------------------------------------------

interface Film { id: number; title: string; original: string; date: string; votes: number; composers: string[] }

async function films(): Promise<void> {
  const out: Film[] = [];
  for (let page = 1; ; page++) {
    const u = new URL('https://api.themoviedb.org/3/discover/movie');
    u.search = new URLSearchParams({ with_original_language: 'hi', primary_release_year: String(YEAR), sort_by: 'vote_count.desc', page: String(page) }).toString();
    const r = await fetch(u, { headers: { authorization: `Bearer ${process.env.TMDB_API_READ_TOKEN}` } });
    if (!r.ok) throw new Error(`TMDB ${r.status}`);
    const j = (await r.json()) as any;
    out.push(...j.results.map((f: any) => ({ id: f.id, title: f.title, original: f.original_title, date: f.release_date, votes: f.vote_count })));
    if (page >= j.total_pages) break;
  }
  for (const f of out) {
    const r = await fetch(`https://api.themoviedb.org/3/movie/${f.id}/credits`, { headers: { authorization: `Bearer ${process.env.TMDB_API_READ_TOKEN}` } });
    const j = (await r.json()) as any;
    f.composers = [...new Set(((j.crew ?? []) as any[]).filter((c) => /music|composer|songs/i.test(c.job)).map((c) => c.name as string))];
  }
  save('films.json', out);
  log(`Composers listed for ${out.filter((f) => f.composers.length).length}/${out.length} films`);
  log(`TMDB: ${out.length} Hindi films released in ${YEAR}`);
}

// ---- 2. JioSaavn albums + play counts (unofficial) ---------------------------

interface Track { id: string; title: string; plays: number; singers: string; duration: number; label?: string }
interface Album { film: string; albumId: string; album: string; year: number; tracks: Track[] }

async function saavnCall(params: Record<string, string>): Promise<any> {
  const u = new URL('https://www.jiosaavn.com/api.php');
  u.search = new URLSearchParams({ ...params, _format: 'json', _marker: '0', api_version: '4', ctx: 'web6dot0' }).toString();
  const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`JioSaavn ${r.status}`);
  return r.json();
}

async function saavn(): Promise<void> {
  const fl = load<Film[]>('films.json');
  const albums: Album[] = [];
  const misses: string[] = [];
  for (const f of fl) {
    // JioSaavn dates soundtracks loosely (a year early, or by a re-release) and titles vary ("OMG: Oh My God!" → "Oh My God").
    const variants = [...new Set([f.title, f.original, ...f.title.split(':')].map((s) => s.trim()).filter((s) => norm(s).length >= 3))];
    const wants = new Set(variants.map(norm));
    const seen = new Map<string, any>();
    for (const q of variants) {
      const res = await saavnCall({ __call: 'search.getAlbumResults', q, p: '1', n: '10' });
      for (const a of (res.results ?? []) as any[]) seen.set(a.id, a);
      await sleep(150);
    }
    // The album's composer must match a TMDB music credit: rejects same-title films from other years.
    const credit = new Set(f.composers.flatMap((n) => norm(n).split(' ')).filter((t) => t.length >= 4));
    // Without a TMDB composer credit, only an album dated exactly the release year is trusted.
    const composerOk = (a: any) => (credit.size ? norm(decode(a.more_info?.music ?? '')).split(' ').some((t) => credit.has(t)) : Number(a.year) === YEAR);
    const pick = [...seen.values()]
      .filter((a) => composerOk(a))
      .filter((a) => {
        if (a.language !== 'hindi' || Number(a.more_info?.song_count ?? 0) < 3 || Number(a.year) < YEAR - 1) return false;
        const t = norm(decode(a.title));
        // Exact title, or a suffixed album name ("Raaz 3 The Third Dimension") when the album year is close.
        return wants.has(t) || (Math.abs(Number(a.year) - YEAR) <= 1 && [...wants].some((w) => t.startsWith(`${w} `) || w.startsWith(`${t} `)));
      })
      .sort((a, b) => Math.abs(Number(a.year) - YEAR) - Math.abs(Number(b.year) - YEAR))[0];
    if (!pick) {
      if (f.composers.length) misses.push(f.title);
      continue;
    }
    const d = await saavnCall({ __call: 'content.getAlbumDetails', albumid: pick.id });
    albums.push({
      film: f.title,
      albumId: pick.id,
      album: decode(d.title ?? pick.title),
      year: Number(pick.year),
      tracks: ((d.list ?? []) as any[]).map((s) => ({
        id: s.id, title: decode(s.title), plays: Number(s.play_count || 0), singers: decode(s.subtitle ?? ''),
        duration: Number(s.more_info?.duration || 0), label: s.more_info?.label,
      })),
    });
    await sleep(250);
  }
  save('saavn.json', albums);
  log(`JioSaavn: matched ${albums.length}/${fl.length} films, ${albums.reduce((n, a) => n + a.tracks.length, 0)} tracks`);
  const offYear = albums.filter((a) => a.year !== YEAR).map((a) => `${a.film} (${a.year})`);
  if (offYear.length) log(`Matched with a different album year: ${offYear.join('; ')}`);
  if (misses.length) log(`No verified album for (composer listed on TMDB): ${misses.join('; ')}`);
}

// ---- 3. mirror label uploads (YouTube) ---------------------------------------

interface Video { id: string; title: string; published: string; views: number; dur: number; usBlocked: boolean; label: string }

async function mirror(): Promise<void> {
  for (const L of LABELS) {
    if (fs.existsSync(file(`mirror-${L.slug}.json`))) { log(`${L.name}: already mirrored`); continue; }
    const items: { id: string; title: string; published: string }[] = [];
    let token: string | undefined;
    let pages = 0;
    do {
      const j = await yt('playlistItems', { part: 'contentDetails,snippet', playlistId: L.uploads, maxResults: '50', ...(token ? { pageToken: token } : {}) });
      pages++;
      for (const it of j.items) items.push({ id: it.contentDetails.videoId, title: it.snippet.title, published: it.contentDetails.videoPublishedAt ?? '' });
      token = j.nextPageToken;
    } while (token);
    const rows: Video[] = [];
    for (let i = 0; i < items.length; i += 50) {
      const batch = items.slice(i, i + 50);
      const j = await yt('videos', { part: 'contentDetails,statistics', id: batch.map((x) => x.id).join(',') });
      const byId = new Map<string, any>((j.items as any[]).map((v) => [v.id, v]));
      for (const x of batch) {
        const v = byId.get(x.id);
        if (!v) continue; // deleted or private
        const rr = v.contentDetails?.regionRestriction;
        rows.push({
          ...x, views: Number(v.statistics?.viewCount ?? 0), dur: parseIsoDuration(v.contentDetails?.duration) ?? 0,
          usBlocked: Boolean(rr?.blocked?.includes('US') || (rr?.allowed && !rr.allowed.includes('US'))), label: L.name,
        });
      }
    }
    save(`mirror-${L.slug}.json`, rows);
    log(`${L.name}: listed ${items.length} of ${L.videoCount} channel videos (${pages} pages), ${rows.length} available`);
  }
  log(`YouTube units used today by the prototype: ${quota().units}`);
}

// ---- 3b. channel playlists: reach videos older than the 20,000-item uploads cap ----

async function playlists(): Promise<void> {
  const L = LABELS[0]!; // T-Series: its uploads listing stops at 20,000 videos (back to 2015-09)
  const channelId = `UC${L.uploads.slice(2)}`;
  const fl = load<Film[]>('films.json');
  const names = [...new Set(fl.map((f) => norm(f.title)))].filter((n) => n.length >= 4);
  const all: { id: string; title: string }[] = [];
  let token: string | undefined;
  do {
    const j = await yt('playlists', { part: 'snippet', channelId, maxResults: '50', ...(token ? { pageToken: token } : {}) });
    for (const p of j.items) all.push({ id: p.id, title: p.snippet.title });
    token = j.nextPageToken;
  } while (token);
  const picked = all.filter((p) => { const t = ` ${norm(p.title)} `; return names.some((n) => t.includes(` ${n} `)) || t.includes(` ${YEAR} `); });
  log(`${L.name}: ${all.length} playlists, ${picked.length} mention a ${YEAR} film or the year`);
  const known = new Set(load<Video[]>(`mirror-${L.slug}.json`).map((v) => v.id));
  const ids = new Set<string>();
  for (const p of picked) {
    let t: string | undefined;
    do {
      const j = await yt('playlistItems', { part: 'contentDetails', playlistId: p.id, maxResults: '50', ...(t ? { pageToken: t } : {}) });
      for (const it of j.items) if (!known.has(it.contentDetails.videoId)) ids.add(it.contentDetails.videoId);
      t = j.nextPageToken;
    } while (t);
  }
  const rows: Video[] = [];
  const list = [...ids];
  for (let i = 0; i < list.length; i += 50) {
    const j = await yt('videos', { part: 'snippet,contentDetails,statistics', id: list.slice(i, i + 50).join(',') });
    for (const v of j.items as any[]) {
      if (v.snippet.channelId !== channelId) continue; // official T-Series uploads only
      const rr = v.contentDetails?.regionRestriction;
      rows.push({
        id: v.id, title: v.snippet.title, published: v.snippet.publishedAt, views: Number(v.statistics?.viewCount ?? 0),
        dur: parseIsoDuration(v.contentDetails?.duration) ?? 0, usBlocked: Boolean(rr?.blocked?.includes('US') || (rr?.allowed && !rr.allowed.includes('US'))), label: L.name,
      });
    }
  }
  save(`mirror-${L.slug}-playlists.json`, rows);
  const oldest = rows.map((r) => r.published).sort()[0];
  log(`Added ${rows.length} T-Series videos not in the uploads listing (oldest ${oldest}). Units today: ${quota().units}`);
}

// ---- 4. candidate videos for the year ----------------------------------------

const JUNK = /\b(trailer|teaser|jukebox|making|behind the scenes|dialogue|promo|full movie|scene|interview|launch|reaction|mashup|back to back|non ?stop|karaoke|instrumental|ringtone|status)\b/i;

function candidates(): void {
  const fl = load<Film[]>('films.json');
  const al = load<Album[]>('saavn.json');
  const names = new Map<string, string>();
  for (const f of fl) names.set(norm(f.title), f.title);
  for (const a of al) names.set(norm(a.album), a.film);
  for (const k of [...names.keys()]) if (k.length < 3) names.delete(k);
  const extra = fs.existsSync(file('mirror-t-series-playlists.json')) ? load<Video[]>('mirror-t-series-playlists.json') : [];
  const all = [...LABELS.flatMap((L) => load<Video[]>(`mirror-${L.slug}.json`)), ...extra];
  const out: (Video & { films: string[] })[] = [];
  for (const v of all) {
    if (v.usBlocked || v.dur < 120 || v.dur > 600 || v.published < `${YEAR - 1}-06-01` || JUNK.test(v.title)) continue;
    const t = ` ${norm(v.title)} `;
    const hits = [...new Set([...names].filter(([k]) => t.includes(` ${k} `)).map(([, f]) => f))];
    if (hits.length) out.push({ ...v, films: hits });
  }
  save('candidates.json', out);
  log(`Candidates: ${out.length} of ${all.length} mirrored videos mention a ${YEAR} film`);
}

// ---- 5. parse + tag with Claude ----------------------------------------------

const Parsed = z.object({
  items: z.array(
    z.object({
      i: z.number().int(),
      is_song: z.boolean(),
      film: z.string().nullable(),
      song: z.string().nullable(),
      kind: z.enum(['full_video', 'lyrical', 'audio', 'other']),
      mood: z.enum(['party', 'romantic', 'soulful', 'feel_good']).nullable(),
    }),
  ),
});
type ParsedItem = z.infer<typeof Parsed>['items'][number];

function systemPrompt(): string {
  const fl = load<Film[]>('films.json');
  const al = new Map(load<Album[]>('saavn.json').map((a) => [a.film, a]));
  const catalog = fl
    .map((f) => {
      const a = al.get(f.title);
      return a ? `- ${f.title} | tracks: ${a.tracks.map((t) => t.title).join('; ')}` : `- ${f.title}`;
    })
    .join('\n');
  return `You label YouTube videos from official Indian music-label channels.

For each numbered video title, decide whether it is one song from one of the ${YEAR} Hindi films listed below.
- film: copy the film name exactly as written in the list (the text before " | tracks"). null when the video is not from a listed film.
- song: when the film has a track list and the video is one of those tracks, copy the track name exactly. Otherwise give the song's name as it appears in the title. null when there is no single song.
- kind:
  full_video = the official song video (also "Video Song", "Full Song", "Official Video");
  lyrical = a lyric video;
  audio = audio-only or still-image upload ("Full Audio", "Audio Song");
  other = anything else: teasers, scenes, dialogue, jukeboxes, remixes, mashups, covers, unplugged versions by other artists, behind-the-scenes, a song from a different film.
- is_song: true only when film and song are both set and kind is not "other".
- mood (for songs only, else null), exactly one:
  party = dance numbers, item songs, wedding and club bangers;
  romantic = love songs and duets;
  soulful = sad, slow, melancholic, sufi, devotional-leaning;
  feel_good = upbeat but not party: friendship, travel, celebration, motivational.
Return one item per input line, using its number as i.

Films (${YEAR}, Hindi):
${catalog}`;
}

async function parse(): Promise<void> {
  const cands = load<(Video & { films: string[] })[]>('candidates.json');
  const done: Record<string, ParsedItem> = fs.existsSync(file('parsed.json')) ? load('parsed.json') : {};
  const todo = cands.filter((c) => !done[c.id]);
  log(`Parsing ${todo.length} titles (${Object.keys(done).length} already done)`);
  // A key created outside a workspace must name one on every request.
  const workspace = process.env.ANTHROPIC_WORKSPACE_ID;
  const client = new Anthropic(workspace ? { defaultHeaders: { 'anthropic-workspace-id': workspace } } : {});
  const system = systemPrompt();
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const chunks: (typeof todo)[] = [];
  for (let i = 0; i < todo.length; i += 80) chunks.push(todo.slice(i, i + 80));

  const runChunk = async (chunk: typeof todo) => {
    const lines = chunk.map((c, i) => `${i}\t${c.title} (${Math.floor(c.dur / 60)}:${String(c.dur % 60).padStart(2, '0')})`).join('\n');
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await client.messages.parse({
        model: MODEL,
        max_tokens: 16000,
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        output_config: { effort: 'low', format: zodOutputFormat(Parsed) },
        messages: [{ role: 'user', content: lines }],
      });
      usage.input += res.usage.input_tokens;
      usage.output += res.usage.output_tokens;
      usage.cacheRead += res.usage.cache_read_input_tokens ?? 0;
      usage.cacheWrite += res.usage.cache_creation_input_tokens ?? 0;
      if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens' || !res.parsed_output) {
        log(`  chunk retry (stop_reason=${res.stop_reason})`);
        continue;
      }
      for (const it of res.parsed_output.items) if (chunk[it.i]) done[chunk[it.i]!.id] = it;
      return;
    }
    log('  chunk skipped after 2 attempts');
  };

  // Write the cache once with the first chunk, then run the rest 4 at a time.
  let next = 0;
  if (chunks.length) await runChunk(chunks[next++]!);
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (next < chunks.length) {
        const c = chunks[next++]!;
        await runChunk(c);
        save('parsed.json', done);
        process.stdout.write('.');
      }
    }),
  );
  save('parsed.json', done);
  // Claude Opus 5.5: $4 / MTok input, $20 output, cache write 1.25x input, cache read $0.20.
  const cost = (usage.input * 4 + usage.output * 20 + usage.cacheWrite * 5 + usage.cacheRead * 0.2) / 1e6;
  const prev = fs.existsSync(file('cost.json')) ? load<{ usd: number }>('cost.json').usd : 0;
  save('cost.json', { usd: prev + cost, usage });
  log(`\nParsed ${Object.keys(done).length}/${cands.length}. Tokens ${JSON.stringify(usage)} ≈ $${cost.toFixed(2)} (running total $${(prev + cost).toFixed(2)})`);
}

// ---- 6. rank by YouTube views + report ---------------------------------------

interface SongRow {
  key: string; film: string; song: string; mood: string | null;
  videos: { id: string; title: string; kind: string; views: number; label: string }[];
  views: number; best?: { id: string; title: string; kind: string; views: number; label: string };
}
const KIND_ORDER: Record<string, number> = { full_video: 0, lyrical: 1, audio: 2 };

const Merge = z.object({ groups: z.array(z.object({ film: z.string(), canonical: z.string(), aliases: z.array(z.string()) })) });

/** One Claude pass that groups different spellings of the same song within a film (no track list to anchor names). */
async function mergeNames(byFilm: Map<string, Set<string>>): Promise<Map<string, string>> {
  const cacheFile = 'merge.json';
  const cache: Record<string, string> = fs.existsSync(file(cacheFile)) ? load(cacheFile) : {};
  const todo = [...byFilm].filter(([film, names]) => names.size > 1 && [...names].some((n) => !(`${film}|${n}` in cache)));
  if (todo.length) {
    const workspace = process.env.ANTHROPIC_WORKSPACE_ID;
    const client = new Anthropic(workspace ? { defaultHeaders: { 'anthropic-workspace-id': workspace } } : {});
    const res = await client.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      output_config: { effort: 'low', format: zodOutputFormat(Merge) },
      messages: [{
        role: 'user',
        content: `Song names below were read from YouTube video titles, grouped by Hindi film. Some names are the same song written differently (extra words, a subtitle in brackets, a different spelling). For each film, return one group per distinct song: a canonical name (the common, shortest correct title) and every listed name that is that song as aliases (include the canonical itself if listed). Different songs, including reprise or sad versions, stay separate groups.\n\n${todo.map(([film, names]) => `${film}: ${[...names].join(' | ')}`).join('\n')}`,
      }],
    });
    for (const g of res.parsed_output?.groups ?? []) for (const a of g.aliases) cache[`${g.film}|${a}`] = g.canonical;
    for (const [film, names] of todo) for (const n of names) cache[`${film}|${n}`] ??= n;
    save(cacheFile, cache);
  }
  return new Map(Object.entries(cache));
}

async function rank(): Promise<void> {
  const cands = new Map(load<Video[]>('candidates.json').map((v) => [v.id, v]));
  const parsed = load<Record<string, ParsedItem>>('parsed.json');
  const verified = new Set(load<Album[]>('saavn.json').map((a) => a.film));
  const usable = Object.entries(parsed).filter(([id, p]) => cands.has(id) && p.is_song && p.film && p.song && p.kind !== 'other');

  // Films without a verified track list may name one song two ways; merge those names first.
  const byFilm = new Map<string, Set<string>>();
  for (const [, p] of usable) if (!verified.has(p.film!)) (byFilm.get(p.film!) ?? byFilm.set(p.film!, new Set()).get(p.film!)!).add(p.song!);
  const canon = await mergeNames(byFilm);

  const songs = new Map<string, SongRow & { moods: (string | null)[] }>();
  for (const [id, p] of usable) {
    const v = cands.get(id)!;
    const name = canon.get(`${p.film}|${p.song}`) ?? p.song!;
    const key = `${norm(p.film!)}|${norm(name)}`;
    const s = songs.get(key) ?? { key, film: p.film!, song: name, mood: null, videos: [], views: 0, moods: [] };
    s.videos.push({ id, title: v.title, kind: p.kind, views: v.views, label: v.label });
    s.moods.push(p.mood);
    songs.set(key, s);
  }
  for (const s of songs.values()) {
    const m = s.moods.filter(Boolean) as string[];
    s.mood = m.sort((a, b) => m.filter((x) => x === b).length - m.filter((x) => x === a).length)[0] ?? null;
    s.views = Math.max(...s.videos.map((v) => v.views));
    s.best = [...s.videos].sort((a, b) => KIND_ORDER[a.kind]! - KIND_ORDER[b.kind]! || b.views - a.views)[0];
  }

  const top = [...songs.values()].sort((a, b) => b.views - a.views).slice(0, TOP_N);
  const csv = (x: unknown) => `"${String(x).replace(/"/g, '""')}"`;
  const header = ['rank', 'film', 'song', 'mood', 'video_kind', 'youtube_views', 'videos_found', 'track_list', 'video_id', 'label', 'video_title'];
  const rows = top.map((s, i) => [i + 1, s.film, s.song, s.mood ?? '', s.best!.kind, s.views, s.videos.length, verified.has(s.film) ? 'jiosaavn' : 'none', s.best!.id, s.best!.label, s.best!.title]);
  fs.writeFileSync(file(`report-${YEAR}.csv`), [header.join(','), ...rows.map((r) => r.map(csv).join(','))].join('\n'));
  save('ranking.json', {
    ytTop: top.map((s) => s.best!.id),
    ytRows: top.map((s, i) => ({ rank: i + 1, song: s.song, film: s.film, mood: s.mood, views: s.views, kind: s.best!.kind, video: s.best!.id, label: s.best!.label, videos: s.videos.length, trackList: verified.has(s.film) })),
  });

  const moodCount = top.reduce<Record<string, number>>((m, s) => ({ ...m, [s.mood ?? 'none']: (m[s.mood ?? 'none'] ?? 0) + 1 }), {});
  const merged = [...canon].filter(([k, v]) => k.split('|')[1] !== v).length;
  log(`Songs with an official video: ${songs.size} from ${new Set([...songs.values()].map((s) => s.film)).size} films; ${merged} alternate names merged.`);
  log(`Top ${TOP_N}: ${top.filter((s) => verified.has(s.film)).length} from films with a verified track list. Moods: ${JSON.stringify(moodCount)}`);
  log(`Kinds: ${JSON.stringify(top.reduce<Record<string, number>>((m, s) => ({ ...m, [s.best!.kind]: (m[s.best!.kind] ?? 0) + 1 }), {}))}`);
  top.forEach((s, i) => log(`${String(i + 1).padStart(3)}. ${s.song} — ${s.film} [${s.mood}] ${(s.views / 1e6).toFixed(0)}M (${s.best!.kind})`));
  log(`\nReport: ${file(`report-${YEAR}.csv`)}`);
}

// ---- 7. publish test playlists -----------------------------------------------

async function publish(): Promise<void> {
  const r = load<{ ytTop: string[] }>('ranking.json');
  const state: Record<string, { playlistId: string; inserted: string[] }> = fs.existsSync(file('published.json')) ? load('published.json') : {};
  const api = authorizedTransport(new TokenProvider(oauthClientFromEnv(), path.join(root, 'data', 'secrets', 'youtube-token.json')));
  const post = async (endpoint: string, body: unknown) => {
    spend(50);
    const res = await api({ method: 'POST', url: new URL(`https://www.googleapis.com/youtube/v3/${endpoint}`), body });
    if (res.status >= 300) throw new Error(`YouTube ${endpoint} ${res.status}: ${JSON.stringify(res.body).slice(0, 300)}`);
    return res.body as any;
  };
  const lists = [
    { key: 'yt', title: `Music TEST · Hindi ${YEAR} · Top ${TOP_N}`, videos: r.ytTop },
  ];
  for (const l of lists) {
    let s = state[l.key];
    if (!s) {
      const pl = await post('playlists?part=snippet,status', { snippet: { title: l.title, description: 'Music prototype (media-center docs/11-music/plan.md). Safe to delete.' }, status: { privacyStatus: 'private' } });
      s = state[l.key] = { playlistId: pl.id, inserted: [] };
      save('published.json', state);
      await sleep(3000); // new playlists can take a moment to accept items
    }
    for (const v of l.videos) {
      if (s.inserted.includes(v)) continue;
      await post('playlistItems?part=snippet', { snippet: { playlistId: s.playlistId, resourceId: { kind: 'youtube#video', videoId: v } } });
      s.inserted.push(v);
      save('published.json', state);
    }
    log(`${l.title}: ${s.inserted.length}/${l.videos.length} videos (playlist ${s.playlistId})`);
  }
  log(`YouTube units used today by the prototype: ${quota().units}`);
}

const steps: Record<string, () => Promise<void> | void> = { films, saavn, mirror, playlists, candidates, parse, rank, publish };
const step = process.argv[2] ?? '';
if (!steps[step]) {
  console.error(`Usage: proto.ts ${Object.keys(steps).join(' | ')}`);
  process.exit(2);
}
await steps[step]!();
