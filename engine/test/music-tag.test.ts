import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { aliasesFor, replaceFilms, saveTracklist, startMusicRun, tagsFor, upsertMusicVideo, type MirroredVideo } from '../src/music/store.ts';
import {
  ClaudeNeedsUser, estimateCost, notListedReason, selectCandidates, tagSystemPrompt, tagYear, tagPromptVersion,
  type ClaudeClient, type ClaudeParseRequest, type ClaudeParseResult, type TagDeps,
} from '../src/music/tag.ts';
import { compareModels, spreadSample } from '../src/music/compare.ts';
import { Store } from '../src/store.ts';

const NOW = '2026-12-04T20:00:00.000Z';
const CH = 'UCaaaaaaaaaaaaaaaaaaaaaa';
const USAGE = { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };

type Req = ClaudeParseRequest<z.ZodType>;
type Handler = (req: Req, call: number) => ClaudeParseResult<unknown> | Promise<ClaudeParseResult<unknown>>;

/** Fake Claude: records requests; the handler answers (or throws) per call. */
class FakeClaude implements ClaudeClient {
  requests: Req[] = [];
  constructor(public handler: Handler = tagEverything) {}
  async parse<S extends z.ZodType>(req: ClaudeParseRequest<S>): Promise<ClaudeParseResult<z.infer<S>>> {
    this.requests.push(req as Req);
    return (await this.handler(req as Req, this.requests.length)) as ClaudeParseResult<z.infer<S>>;
  }
  get tagCalls() { return this.requests.filter((r) => kindOf(r) === 'tag').length; }
  get mergeCalls() { return this.requests.filter((r) => kindOf(r) === 'merge').length; }
  get moodCalls() { return this.requests.filter((r) => kindOf(r) === 'mood').length; }
}

const kindOf = (req: Req) => (req.system ? 'tag' : req.user.startsWith('Pick the mood') ? 'mood' : 'merge');

/** Mood requests: "[k] Song (Film) | e.g. ..." lines. */
function moodLines(req: Req): { k: number; song: string }[] {
  return [...req.user.matchAll(/^\[(\d+)\] (.+?) \(/gm)].map((m) => ({ k: Number(m[1]), song: m[2]! }));
}

function moodAll(req: Req, mood: (song: string) => string = () => 'romantic'): ClaudeParseResult<unknown> {
  return { stop_reason: 'end_turn', usage: USAGE, parsed_output: { items: moodLines(req).map(({ k, song }) => ({ k, from_film: !song.startsWith('Indie'), mood: mood(song) })) } };
}

/** Parse "i\tTitle (m:ss)" lines; a title "Film - Song" is tagged as film number `filmNo(Film)`, song Song. */
function lines(req: Req): { i: number; title: string }[] {
  return req.user.split('\n').map((l) => {
    const [i, rest] = l.split('\t');
    return { i: Number(i), title: rest!.replace(/ \(\d+:\d\d\)$/, '') };
  });
}

function filmNumber(req: Req, name: string): number | null {
  const m = req.system!.match(new RegExp(`^\\[(\\d+)\\] ${name}( \\||$)`, 'm'));
  return m ? Number(m[1]) : null;
}

/** Default answers: parse "Film - Song" titles, merge nothing, every song romantic. */
function tagEverything(req: Req): ClaudeParseResult<unknown> {
  if (kindOf(req) === 'merge') return mergeNothing(req);
  if (kindOf(req) === 'mood') return moodAll(req);
  return {
    stop_reason: 'end_turn', usage: USAGE,
    parsed_output: {
      items: lines(req).map(({ i, title }) => {
        const [film, song] = title.split(' - ');
        const n = filmNumber(req, film!);
        const remix = /remix/i.test(title);
        return { i, film: n, song: n ? song!.replace(/ (Lyrical|Audio)$/, '') : null, kind: /Lyrical/.test(title) ? 'lyrical' : /Audio/.test(title) ? 'audio' : remix ? 'other' : 'full_video', is_song: !!n && !remix, exclude: remix ? 'remix' : null };
      }),
    },
  };
}

function mergeNothing(req: Req): ClaudeParseResult<unknown> {
  const names = req.user.split('\n').filter((l) => l.startsWith('- ')).map((l) => l.slice(2));
  return { stop_reason: 'end_turn', usage: USAGE, parsed_output: { groups: names.map((n) => ({ canonical: n, aliases: [n] })) } };
}

const apiError = (status: number, message: string) => Anthropic.APIError.generate(status, { type: 'error', error: { type: 'x', message } }, message, new Headers());

function setup(o: { videos?: [string, string][]; extraFilms?: { id: number; title: string; year: number }[] } = {}) {
  const store = new Store(':memory:');
  replaceFilms(store, 'hindi', 2012, [
    { tmdbId: 1, title: 'Ghost', originalTitle: null, releaseDate: '2012-10-12', year: 2012, composers: ['Shamir Tandon'], popularity: 5 },
    { tmdbId: 2, title: 'Barfi', originalTitle: null, releaseDate: '2012-09-14', year: 2012, composers: ['Pritam'], popularity: 9 },
  ], NOW);
  for (const f of o.extraFilms ?? []) replaceFilms(store, 'hindi', f.year, [{ tmdbId: f.id, title: f.title, originalTitle: null, releaseDate: `${f.year}-05-01`, year: f.year, composers: [], popularity: 1 }], NOW);
  // Barfi has a verified track list (named from it, never merged); Ghost has none.
  saveTracklist(store, { language: 'hindi', tmdbId: 2, source: 'jiosaavn', sourceRef: 'a', tracks: [{ title: 'Ala Barfi', singers: '', durationSeconds: 200 }], verification: 'composer_match', detail: { album: 'Barfi!' }, fetchedAt: NOW });
  const videos = o.videos ?? [['v1', 'Ghost - Tu Hi Hai'], ['v2', 'Ghost - Tu Hi Hai Lyrical'], ['v3', 'Barfi - Ala Barfi'], ['v4', 'Ghost - Remix Song Remix'], ['v5', 'Ghostly - Not A Film']];
  videos.forEach(([id, title], n) => upsertMusicVideo(store, { videoId: id, channelId: CH, title, publishedAt: `2012-0${1 + (n % 9)}-01T00:00:00Z`, durationSeconds: 240, views: 1000, playableUs: true, foundVia: 'uploads' }, NOW));
  startMusicRun(store, { id: 'run1', step: 'tag', language: 'hindi', year: 2012, startedAt: NOW, quotaDay: '2026-12-04' });
  return store;
}

const deps = (store: Store, claude: ClaudeClient, over: Partial<TagDeps> = {}): TagDeps => ({
  store, claude, runId: 'run1', language: 'hindi', year: 2012, channelIds: [CH], duration: { min: 120, max: 600 }, model: 'claude-haiku-5-5', effort: 'low',
  moodModel: 'claude-opus-5-5', moodEffort: 'low', now: () => NOW, concurrency: 2, ...over,
});

describe('candidate selection', () => {
  const v = (title: string, o: Partial<MirroredVideo> = {}): MirroredVideo => ({ videoId: title, channelId: CH, title, publishedAt: '2012-03-01T00:00:00Z', durationSeconds: 240, views: 1, playableUs: true, ...o });
  const films = [{ language: 'hindi', tmdbId: 1, title: 'Ghost', originalTitle: null, releaseDate: '2012-10-12', year: 2012, composers: [], popularity: 1, fetchedAt: NOW }];
  const albums = new Map([[1, { language: 'hindi', tmdbId: 1, source: 'jiosaavn' as const, sourceRef: 'a', tracks: [], verification: 'composer_match' as const, detail: { album: 'Ghost Returns' }, fetchedAt: NOW }]]);

  it('keeps US-playable, in-bounds, recent uploads that name a film as whole words, skipping obvious non-songs', () => {
    const got = selectCandidates([
      v('Tu Hi Hai | Ghost | Video Song'), v('Ghostly Tales'), v('Ghost Official Trailer'), v('Ghost song', { playableUs: false }),
      v('Ghost song 2', { durationSeconds: 60 }), v('Ghost song 3', { durationSeconds: null }), v('Ghost song 4', { publishedAt: '2011-05-31T00:00:00Z' }),
      v('Ghost song 5', { publishedAt: '2011-06-01T00:00:00Z' }), v('Song | Ghost Returns Album'),
    ], films, albums, 2012, { min: 120, max: 600 });
    expect(got.map((c) => c.videoId)).toEqual(['Tu Hi Hai | Ghost | Video Song', 'Ghost song 5', 'Song | Ghost Returns Album']);
    expect(got[0]!.tmdbIds).toEqual([1]);
  });
});

describe('tagging', () => {
  it('tags each candidate once, names songs, records exclusions, and costs nothing on a second run', async () => {
    const store = setup();
    const claude = new FakeClaude();
    const r = await tagYear(deps(store, claude));
    expect(r).toMatchObject({ candidates: 4, alreadyTagged: 0, tagged: 4, skippedVideos: 0, issues: [] });
    const tags = tagsFor(store, ['v1', 'v2', 'v3', 'v4', 'v5']);
    expect(tags.get('v1')).toMatchObject({ tmdbId: 1, song: 'Tu Hi Hai', kind: 'full_video', mood: 'romantic', excludedReason: null, promptVersion: tagPromptVersion('hindi'), model: 'claude-haiku-5-5' });
    expect(tags.get('v2')).toMatchObject({ tmdbId: 1, kind: 'lyrical', excludedReason: null });
    expect(tags.get('v3')).toMatchObject({ tmdbId: 2, song: 'Ala Barfi' });
    expect(tags.get('v4')).toMatchObject({ tmdbId: 1, excludedReason: 'remix', mood: null });
    expect(tags.has('v5')).toBe(false); // "Ghostly" is not the film's name: never sent to Claude
    // The cached system prompt carries the verified track list.
    expect(claude.requests[0]!.system).toContain('[1] Barfi | tracks: Ala Barfi');

    const again = new FakeClaude();
    const r2 = await tagYear(deps(store, again));
    expect(again.requests).toHaveLength(0);
    expect(r2).toMatchObject({ alreadyTagged: 4, tagged: 0, usage: { costUsd: 0 } });
  });

  it('records tokens and estimated cost on the run', async () => {
    const store = setup();
    const r = await tagYear(deps(store, new FakeClaude()));
    const row = store.db.prepare('SELECT claude_input_tokens, claude_output_tokens, claude_cost_usd FROM music_runs WHERE id = ?').get('run1') as Record<string, number>;
    expect(row.claude_output_tokens).toBe(r.usage.outputTokens);
    expect(row.claude_cost_usd).toBeCloseTo(r.usage.costUsd);
    expect(estimateCost('claude-opus-5-5', { input_tokens: 1e6, output_tokens: 1e6, cache_read_input_tokens: 1e6, cache_creation_input_tokens: 1e6 })).toBeCloseTo(4 + 20 + 0.2 + 5);
  });

  it('re-tags a video when the prompt version changes', async () => {
    const store = setup();
    await tagYear(deps(store, new FakeClaude()));
    store.db.prepare('UPDATE music_tags SET prompt_version = 0 WHERE video_id = ?').run('v1');
    const claude = new FakeClaude();
    expect(await tagYear(deps(store, claude))).toMatchObject({ alreadyTagged: 3, tagged: 1 });
  });

  it('judges a "no film" verdict per year: a 2012 miss is tagged again against the 2019 film list', async () => {
    const store = setup({ videos: [['g19', 'Ghost - New Song']], extraFilms: [{ id: 19, title: 'Ghost', year: 2019 }] });
    store.db.prepare("UPDATE music_videos SET published_at = '2019-04-01T00:00:00Z'").run();
    // In the 2012 run Claude says the 2019 upload is from no listed film.
    const miss = new FakeClaude((req) => kindOf(req) === 'tag' ? ({ stop_reason: 'end_turn', usage: USAGE, parsed_output: { items: lines(req).map(({ i }) => ({ i, film: null, song: null, kind: 'other', is_song: false, exclude: null })) } }) : tagEverything(req));
    await tagYear(deps(store, miss));
    expect(tagsFor(store, ['g19']).get('g19')).toMatchObject({ tmdbId: null, excludedReason: notListedReason(2012) });
    expect(await tagYear(deps(store, new FakeClaude()))).toMatchObject({ alreadyTagged: 1, tagged: 0 }); // same year: done
    const y2019 = new FakeClaude();
    expect(await tagYear(deps(store, y2019, { year: 2019 }))).toMatchObject({ alreadyTagged: 0, tagged: 1 });
    expect(tagsFor(store, ['g19']).get('g19')).toMatchObject({ tmdbId: 19, song: 'New Song' });
  });

  it('needs the year\'s films first', async () => {
    const store = new Store(':memory:');
    const r = await tagYear(deps(store, new FakeClaude()));
    expect(r.issues[0]).toMatch(/pnpm music films --lang hindi --year 2012/);
  });
});

describe('Claude failure handling (§4)', () => {
  const many = (n: number): [string, string][] => Array.from({ length: n }, (_, i) => [`v${i}`, `Ghost - Song ${i}`]);

  it('retries a refused or truncated chunk once, then skips and reports it; the next run retries those videos', async () => {
    const store = setup();
    const refuse = new FakeClaude((req) => (kindOf(req) === 'tag' ? { stop_reason: 'refusal', parsed_output: null, usage: USAGE } : tagEverything(req)));
    const r = await tagYear(deps(store, refuse));
    expect(refuse.tagCalls).toBe(2);
    expect(r).toMatchObject({ tagged: 0, skippedChunks: 1, skippedVideos: 4 });
    expect(r.issues.join('\n')).toMatch(/skipped after 2 attempts \(stop_reason=refusal, no parsed output\)/);

    // Truncated once, then fine: saved on the retry.
    const flaky = new FakeClaude((req, call) => (call === 1 && kindOf(req) === 'tag' ? { stop_reason: 'max_tokens', parsed_output: null, usage: USAGE } : tagEverything(req)));
    expect(await tagYear(deps(store, flaky))).toMatchObject({ tagged: 4, skippedVideos: 0 });
  });

  it('stops at once on exhausted credits or a rejected key, keeping tags already saved', async () => {
    for (const err of [apiError(400, 'Your credit balance is too low to access the Anthropic API.'), apiError(401, 'invalid x-api-key'), apiError(403, 'forbidden')]) {
      const store = setup({ videos: many(200) });
      const claude = new FakeClaude((req, call) => {
        if (call === 1) return tagEverything(req);
        throw err;
      });
      await expect(tagYear(deps(store, claude))).rejects.toBeInstanceOf(ClaudeNeedsUser);
      expect(claude.tagCalls).toBeLessThanOrEqual(3); // first chunk + at most the in-flight ones
      expect([...tagsFor(store, many(200).map(([id]) => id)).values()]).toHaveLength(80);
    }
  });

  it('a plain 400 (not credits) is a real failure, not a needs-user stop', async () => {
    const store = setup();
    await expect(tagYear(deps(store, new FakeClaude(() => { throw apiError(400, 'bad schema'); })))).rejects.not.toBeInstanceOf(ClaudeNeedsUser);
  });

  it('stops the batch on rate limit or overload after the SDK retries, keeping saved tags (degraded)', async () => {
    for (const status of [429, 529]) {
      const store = setup({ videos: many(200) });
      const claude = new FakeClaude((req, call) => {
        if (call === 1) return tagEverything(req);
        throw apiError(status, 'overloaded');
      });
      const r = await tagYear(deps(store, claude, { concurrency: 1 }));
      expect(r.stopped).toBe('unavailable');
      expect(r.tagged).toBe(80);
      expect(claude.tagCalls).toBe(2);
      expect(r.issues.join('\n')).toMatch(/Claude unavailable after retries \(\d+\).*done next run/);
      // The next run continues with the untagged videos only.
      expect(await tagYear(deps(store, new FakeClaude()))).toMatchObject({ alreadyTagged: 80, tagged: 120 });
    }
  });
});

describe('merge pass', () => {
  it('merges names once per film without a verified track list, and never again for the same names', async () => {
    const store = setup({ videos: [['a', 'Ghost - Tu Hi Hai'], ['b', 'Ghost - Tu Hi Hai (From Ghost)'], ['c', 'Ghost - Other Song'], ['d', 'Barfi - Ala Barfi'], ['e', 'Barfi - Ala Barfi Again']] });
    const claude = new FakeClaude((req) =>
      kindOf(req) !== 'merge' ? tagEverything(req) : { stop_reason: 'end_turn', usage: USAGE, parsed_output: { groups: [{ canonical: 'Tu Hi Hai', aliases: ['Tu Hi Hai', 'Tu Hi Hai (From Ghost)'] }, { canonical: 'Other Song', aliases: ['Other Song'] }] } },
    );
    const r = await tagYear(deps(store, claude));
    expect(claude.mergeCalls).toBe(1); // Ghost only: Barfi's names come from its track list
    expect(claude.requests.find((q) => !q.system)!.user).toContain('"Ghost"');
    expect(r.merge).toMatchObject({ films: 1, calls: 1, namesMerged: 1 });
    expect(Object.fromEntries([...aliasesFor(store, 'hindi', 1)].map(([k, v]) => [k, v.canonical]))).toEqual({
      'Tu Hi Hai': 'Tu Hi Hai', 'Tu Hi Hai (From Ghost)': 'Tu Hi Hai', 'Other Song': 'Other Song',
    });

    const again = new FakeClaude();
    await tagYear(deps(store, again));
    expect(again.requests).toHaveLength(0);
  });

  it('skips a film whose merge is refused twice and retries it next run', async () => {
    const store = setup({ videos: [['a', 'Ghost - One'], ['b', 'Ghost - Two']] });
    const claude = new FakeClaude((req) => (kindOf(req) !== 'merge' ? tagEverything(req) : { stop_reason: 'refusal', parsed_output: null, usage: USAGE }));
    const r = await tagYear(deps(store, claude));
    expect(r.merge).toMatchObject({ calls: 1, skippedFilms: 1 });
    expect(claude.mergeCalls).toBe(2);
    expect(aliasesFor(store, 'hindi', 1).size).toBe(0);
    const next = new FakeClaude();
    await tagYear(deps(store, next));
    expect(next.mergeCalls).toBe(1);
  });
});

describe('model comparison', () => {
  const moodMap = { party: 'party', romantic: 'romantic', soulful: 'soulful', feel_good: 'soulful' };

  it('tags in memory, never touches stored tags, and scores agreement per video and per song', async () => {
    const store = setup();
    await tagYear(deps(store, new FakeClaude()));
    const before = JSON.stringify([...tagsFor(store, ['v1', 'v2', 'v3', 'v4']).values()]);
    // The candidate pair agrees on films and songs, calls v3 not a song, and gives Tu Hi Hai (v1 + v2) feel_good.
    const other = new FakeClaude((req) => {
      if (kindOf(req) === 'mood') return moodAll(req, () => 'feel_good');
      const r = tagEverything(req) as { parsed_output: { items: { i: number; is_song: boolean }[] } } & ClaudeParseResult<unknown>;
      const ls = lines(req);
      for (const it of r.parsed_output.items) if (ls[it.i]!.title.startsWith('Barfi')) it.is_song = false;
      return r;
    });
    const { results, sample, referenceModels } = await compareModels({ ...deps(store, other), models: ['claude-haiku-5-5+claude-opus-5-5'], moodMap, clock: () => 0 });
    expect(JSON.stringify([...tagsFor(store, ['v1', 'v2', 'v3', 'v4']).values()])).toBe(before);
    expect(referenceModels).toEqual(['claude-haiku-5-5']);
    expect(other.moodCalls).toBe(1); // one mood call for the one song
    expect(sample).toBe(4);
    const r = results[0]!;
    expect(r).toMatchObject({ model: 'claude-haiku-5-5+claude-opus-5-5', priced: true, answered: 4 });
    expect(r.perVideo.film).toEqual({ agree: 4, total: 4 });
    expect(r.perVideo.usable).toEqual({ agree: 3, total: 4 });
    expect(r.perVideo.mood).toEqual({ agree: 0, total: 2 }); // romantic vs feel_good on v1 and v2
    expect(r.perVideo.publishedMood).toEqual({ agree: 0, total: 2 }); // romantic vs soulful still differ
    expect(r.perSong).toMatchObject({ referenceSongs: 2, modelSongs: 1, shared: 1, mood: { agree: 0, total: 1 } });
    expect(r.examples.some((e) => e.field === 'usable' && e.title.startsWith('Barfi'))).toBe(true);
    expect(r.projectedYearUsd).toBeGreaterThan(0);
  });

  it('needs reference tags first, and samples evenly', async () => {
    const store = setup();
    await expect(compareModels({ ...deps(store, new FakeClaude()), models: ['claude-haiku-5-5'], moodMap })).rejects.toThrow(/pnpm music tag/);
    expect(spreadSample([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 3)).toEqual([0, 3, 6]);
    expect(spreadSample([1, 2], 5)).toEqual([1, 2]);
  });
});

describe('mood per song', () => {
  it('decides one mood per song (merged names included) in one call, and gives a new video its song\'s mood without a call', async () => {
    const store = setup({ videos: [['a', 'Ghost - Tu Hi Hai'], ['b', 'Ghost - Tu Hi Hai (Lyrical)'], ['c', 'Ghost - Party Song'], ['d', 'Barfi - Ala Barfi']] });
    const claude = new FakeClaude((req) => {
      if (kindOf(req) === 'merge') return { stop_reason: 'end_turn', usage: USAGE, parsed_output: { groups: [{ canonical: 'Tu Hi Hai', aliases: ['Tu Hi Hai', 'Tu Hi Hai (Lyrical)'] }, { canonical: 'Party Song', aliases: ['Party Song'] }] } };
      if (kindOf(req) === 'mood') return moodAll(req, (song) => (song === 'Party Song' ? 'party' : 'romantic'));
      return tagEverything(req);
    });
    const r = await tagYear(deps(store, claude));
    expect(claude.moodCalls).toBe(1);
    expect(claude.requests.find((q) => kindOf(q) === 'mood')!.model).toBe('claude-opus-5-5');
    expect(claude.requests.find((q) => kindOf(q) === 'tag')!.model).toBe('claude-haiku-5-5');
    expect(r.mood).toMatchObject({ songs: 3, decided: 3, calls: 1, skippedSongs: 0 }); // Tu Hi Hai counted once
    const tags = tagsFor(store, ['a', 'b', 'c', 'd']);
    expect([tags.get('a')!.mood, tags.get('b')!.mood, tags.get('c')!.mood, tags.get('d')!.mood]).toEqual(['romantic', 'romantic', 'party', 'romantic']);
    // The mood request shows the song's upload title for context.
    expect(claude.requests.find((q) => kindOf(q) === 'mood')!.user).toMatch(/\] Party Song \(Ghost\) \| e\.g\. "Ghost - Party Song"/);

    // A new upload of a known song: parsed, then given the song's mood with no mood call.
    upsertMusicVideo(store, { videoId: 'e', channelId: CH, title: 'Ghost - Party Song Audio', publishedAt: '2012-09-01T00:00:00Z', durationSeconds: 240, views: 5, playableUs: true, foundVia: 'uploads' }, NOW);
    const next = new FakeClaude();
    const r2 = await tagYear(deps(store, next));
    expect(next.moodCalls).toBe(0);
    expect(r2.mood).toMatchObject({ copied: 1, decided: 0 });
    expect(tagsFor(store, ['e']).get('e')!.mood).toBe('party');
  });

  it('skips a refused mood chunk and decides it next run; a song without a mood is reported', async () => {
    const store = setup();
    const claude = new FakeClaude((req) => (kindOf(req) === 'mood' ? { stop_reason: 'refusal', parsed_output: null, usage: USAGE } : tagEverything(req)));
    const r = await tagYear(deps(store, claude));
    expect(claude.moodCalls).toBe(2);
    expect(r.mood.skippedSongs).toBe(2);
    expect(r.issues.join('\n')).toMatch(/2 song\(s\) have no mood yet/);
    expect(tagsFor(store, ['v1']).get('v1')!.mood).toBeNull();
    const next = new FakeClaude();
    expect((await tagYear(deps(store, next))).mood).toMatchObject({ decided: 2 });
  });
});

describe('mood pass film check', () => {
  it('excludes a song the mood model says is not from its film (a same-name single), and reports it', async () => {
    const store = setup({ videos: [['a', 'Ghost - Tu Hi Hai'], ['x', 'Ghost - Indie Single']] });
    const r = await tagYear(deps(store, new FakeClaude()));
    expect(r.mood.notFilmSongs).toEqual(['Indie Single (Ghost)']);
    expect(tagsFor(store, ['x']).get('x')).toMatchObject({ excludedReason: 'not_film_song', mood: null });
    expect(tagsFor(store, ['a']).get('a')).toMatchObject({ excludedReason: null, mood: 'romantic' });
    // Done: the next run neither re-tags nor re-asks.
    const next = new FakeClaude();
    await tagYear(deps(store, next));
    expect(next.requests).toHaveLength(0);
  });
});

describe('per-language tag prompt version (ADR-025)', () => {
  const films = [{ language: 'telugu', tmdbId: 1, title: 'Ala Vaikunthapurramuloo', originalTitle: null, releaseDate: '2020-01-12', year: 2020, composers: [], popularity: 1, fetchedAt: NOW }];

  it('keeps Hindi on v5 so its stored tags stay current', () => {
    expect(tagPromptVersion('hindi')).toBe(5);
    expect(tagSystemPrompt('hindi', 2020, films, new Map())).not.toContain('other_language');
  });

  it('tags Telugu with v6, which excludes other-language versions', () => {
    expect(tagPromptVersion('telugu')).toBe(6);
    expect(tagSystemPrompt('telugu', 2020, films, new Map())).toContain('other_language');
  });
});

describe('candidate names', () => {
  it('matches a video by a film alternative title', () => {
    const films = [{ language: 'telugu', tmdbId: 9, title: '(Tillu)²', originalTitle: null, releaseDate: '2024-03-29', year: 2024, composers: [], popularity: 1, altTitles: ['Tillu Square'], fetchedAt: NOW }];
    const v = { videoId: 'x', channelId: CH, title: 'Ticket Eh Konakunda Lyrical Song | Tillu Square | Siddu', publishedAt: '2024-01-01T00:00:00Z', durationSeconds: 200, viewCount: 1, playableUs: true } as unknown as MirroredVideo;
    expect(selectCandidates([v], films, new Map(), 2024, { min: 120, max: 600 }).map((c) => c.tmdbIds)).toEqual([[9]]);
  });
});
