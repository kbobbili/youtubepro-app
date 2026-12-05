import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../src/config.ts';
import type { JsonResponse, Transport } from '../src/http.ts';
import { musicYouTube, MusicStop } from '../src/music/budget.ts';
import { parseMusicConfig, type MusicChannel, type SearchRecoveryRule } from '../src/music/config.ts';
import { recoverBySearch, searchListId, searchQuery, searchTargets, type SearchRecoveryReport } from '../src/music/search-recovery.ts';
import { mirrorProgress, replaceFilms, saveRanking, saveTracklist, startMusicRun } from '../src/music/store.ts';
import { quotaDay, unitsUsedOn } from '../src/quota.ts';
import { Store } from '../src/store.ts';
import { QuotaLedger } from '../src/youtube/client.ts';

const NOW = '2026-12-05T20:00:00.000Z';
const TS = 'UCq-Fj5jknLsUf-MWSy4_brA';
const OTHER = 'UCbbbbbbbbbbbbbbbbbbbbbb';
const channel: MusicChannel = { id: TS, name: 'T-Series', language: 'hindi' };
const rule: SearchRecoveryRule = {
  language: 'hindi', channel: TS, albumLabel: 't-?series', from: 2005, to: 2015,
  labelled: { maxSongs: 2, minPopularity: 0.5 }, unlabelled: { maxSongs: 1, minPopularity: 1 },
};

function film(id: number, title: string, year: number, popularity: number) {
  return { tmdbId: id, title, originalTitle: null, releaseDate: `${year}-06-01`, year, composers: [], popularity };
}

function album(store: Store, tmdbId: number, label: string | null, name: string, verification: 'composer_match' | 'rejected' = 'composer_match') {
  saveTracklist(store, { language: 'hindi', tmdbId, source: 'jiosaavn', sourceRef: null, tracks: [], verification, detail: { album: name, label }, fetchedAt: NOW });
}

/** Films for 2006: four T-Series albums (0, 2, 3 songs; one too obscure), one Zee album, two without an album. */
function seed(store: Store) {
  replaceFilms(store, 'hindi', 2006, [
    film(1, 'Lage Raho Munna Bhai', 2006, 1.3), film(2, 'Krrish', 2006, 2.4), film(3, 'Fanaa', 2006, 2.0), film(4, 'Obscure', 2006, 0.2),
    film(5, 'Zee Film', 2006, 3.0), film(6, 'Golmaal – Fun Unlimited', 2006, 1.4), film(7, 'Tiny', 2006, 0.4),
  ], NOW);
  album(store, 1, 'T-Series', 'Lage Raho Munna Bhai');
  album(store, 2, 'T-Series', 'Krrish');
  album(store, 3, 'T-Series', 'Fanaa');
  album(store, 4, 'T-Series', 'Obscure');
  album(store, 5, 'Zee Music Company', 'Zee Film');
  album(store, 6, null, 'x', 'rejected'); // a rejected album counts as no album
  const s = (tmdbId: number, n: number) => Array.from({ length: n }, (_, i) => ({ tmdbId, rank: i + 1 }));
  saveRanking(store, { language: 'hindi', year: 2006, complete: true, songs: [...s(2, 2), ...s(3, 3)], issues: [], createdAt: NOW });
}

/** Fake YouTube: search returns the configured hits; videos.list knows each hit's real uploader. */
class FakeYouTube {
  requests: URL[] = [];
  hits = new Map<string, { id: string; channelId: string }[]>();
  uploader = new Map<string, string>();
  transport: Transport = async (url): Promise<JsonResponse> => {
    this.requests.push(url);
    const q = url.searchParams;
    const ep = url.pathname.split('/').pop();
    if (ep === 'search') {
      expect(q.get('channelId')).toBe(TS);
      expect(q.get('type')).toBe('video');
      const items = (this.hits.get(q.get('q')!) ?? []).map((h) => ({ id: { kind: 'youtube#video', videoId: h.id }, snippet: { title: h.id, channelId: h.channelId, publishedAt: '2011-01-01T00:00:00Z' } }));
      return { status: 200, body: { items } };
    }
    if (ep === 'videos') {
      const items = q.get('id')!.split(',').filter((id) => this.uploader.has(id)).map((id) => ({
        id, snippet: { title: `Song ${id}`, channelId: this.uploader.get(id)!, publishedAt: '2011-01-01T00:00:00Z' }, contentDetails: { duration: 'PT4M' }, statistics: { viewCount: '1000' },
      }));
      return { status: 200, body: { items } };
    }
    throw new Error(`unexpected ${ep}`);
  };
  calls(ep: string) {
    return this.requests.filter((u) => u.pathname.endsWith(`/${ep}`)).length;
  }
}

let runs = 0;
function client(store: Store, fake: FakeYouTube, maxUnits?: number) {
  const id = `r${++runs}`;
  startMusicRun(store, { id, step: 'recover-search', language: 'hindi', startedAt: NOW, quotaDay: quotaDay(NOW) });
  return musicYouTube({ store, transport: fake.transport, apiKey: 'k', runId: id, now: () => NOW, dailyBudgetUnits: 10_000, sportsReserve: 3000, maxUnits }).youtube;
}

const emptyReport = (): SearchRecoveryReport => ({ searched: [], rejected: 0, added: 0, remaining: 0 });

describe('search recovery (ADR-024)', () => {
  it('selects thin label albums and thin films without an album, most popular first', () => {
    const store = new Store(':memory:');
    seed(store);
    const t = searchTargets(store, rule);
    // Krrish (2 songs) and Lage Raho (0) qualify; Fanaa has 3 songs, Obscure is below the floor, Zee is another label,
    // Golmaal has no verified album and popularity ≥ 1, Tiny is below the unlabelled floor.
    expect(t.map((x) => x.title)).toEqual(['Krrish', 'Golmaal – Fun Unlimited', 'Lage Raho Munna Bhai']);
    expect(t.map((x) => x.query)).toEqual(['Krrish song', 'Golmaal song', 'Lage Raho Munna Bhai song']);
  });

  it('builds the query from the album name, else the title without its subtitle', () => {
    expect(searchQuery('Lage Raho Munna Bhai', 'Lage Raho Munna Bhai')).toBe('Lage Raho Munna Bhai song');
    expect(searchQuery('Matrubhoomi: A Nation Without Women', null)).toBe('Matrubhoomi song');
    expect(searchQuery('Commando - A One Man Army', null)).toBe('Commando song');
    expect(searchQuery('PK', null)).toBe('PK song');
  });

  it('stores only hits that videos.list confirms were uploaded by the channel, and marks each film done', async () => {
    const store = new Store(':memory:');
    seed(store);
    const fake = new FakeYouTube();
    fake.hits.set('Lage Raho Munna Bhai song', [{ id: 'a', channelId: TS }, { id: 'b', channelId: TS }, { id: 'gone', channelId: TS }]);
    fake.hits.set('Krrish song', [{ id: 'c', channelId: TS }]);
    fake.uploader.set('a', TS).set('b', OTHER).set('c', TS); // 'b' claims T-Series in the snippet but another channel uploaded it
    const r = await recoverBySearch({ store, youtube: client(store, fake), now: () => NOW }, channel, searchTargets(store, rule), emptyReport());
    expect(r.added).toBe(2);
    expect(r.rejected).toBe(2); // other uploader + unavailable
    const ids = (store.db.prepare("SELECT video_id, found_via FROM music_videos ORDER BY video_id").all() as { video_id: string; found_via: string }[]);
    expect(ids).toEqual([{ video_id: 'a', found_via: 'search' }, { video_id: 'c', found_via: 'search' }]);
    expect(mirrorProgress(store, TS, searchListId(1))?.phase).toBe('done');
    expect(searchTargets(store, rule).every((t) => t.done)).toBe(true);
    // Three searches (100 each) and two videos.list batches (Golmaal had no hits): 302 units in the ledger.
    expect(fake.calls('search')).toBe(3);
    expect(unitsUsedOn(store, quotaDay(NOW)).byComponent.music).toBe(302);
  });

  it('stops before a search that would pass the budget and resumes with the next film', async () => {
    const store = new Store(':memory:');
    seed(store);
    const fake = new FakeYouTube();
    const report = emptyReport();
    // 150 units: the first search (100) fits, the second would pass the cap and is never sent.
    await expect(recoverBySearch({ store, youtube: client(store, fake, 150), now: () => NOW }, channel, searchTargets(store, rule), report)).rejects.toBeInstanceOf(MusicStop);
    expect(fake.calls('search')).toBe(1);
    expect(report.searched.map((s) => s.title)).toEqual(['Krrish']);
    const next = new FakeYouTube();
    const r2 = await recoverBySearch({ store, youtube: client(store, next), now: () => NOW }, channel, searchTargets(store, rule), emptyReport());
    expect(r2.searched.map((s) => s.title)).toEqual(['Golmaal – Fun Unlimited', 'Lage Raho Munna Bhai']);
  });

  it('weighs search.list at 100 units in the ledger', () => {
    const seen: number[] = [];
    const ledger = new QuotaLedger(undefined, (_e, cost) => seen.push(cost));
    ledger.record('search');
    ledger.record('videos');
    expect(seen).toEqual([100, 1]);
    expect(ledger.units).toBe(101);
  });

  it('config rejects a recovery channel that is not a configured channel of the language', () => {
    const r = parseYaml(fs.readFileSync(path.join(repoRoot(), 'config', 'music.yaml'), 'utf8'));
    r.recovery.search[0].channel = OTHER;
    expect(() => parseMusicConfig(r, [])).toThrow(/not a configured hindi channel/);
  });
});

describe('quota project and temporary sports reserve', () => {
  it('a new API key starts a new quota project: earlier usage and exhaustion stop counting', async () => {
    const { noteQuotaProject, unitsUsedOn: used, markQuotaExhausted, quotaExhausted } = await import('../src/quota.ts');
    const store = new Store(':memory:');
    noteQuotaProject(store, 'old-key', '2026-12-05T10:00:00.000Z');
    startMusicRun(store, { id: 'a', step: 'mirror', startedAt: '2026-12-05T15:00:00.000Z', quotaDay: '2026-12-05' });
    store.db.prepare("UPDATE music_runs SET youtube_units = 6900 WHERE id = 'a'").run();
    markQuotaExhausted(store, '2026-12-05T16:00:00.000Z', 'music');
    expect(used(store, '2026-12-05').total).toBe(6900);
    expect(noteQuotaProject(store, 'old-key', '2026-12-05T17:00:00.000Z').since).toBe(''); // same key: unchanged
    noteQuotaProject(store, 'new-key', '2026-12-05T18:00:00.000Z');
    expect(used(store, '2026-12-05').total).toBe(0);
    expect(quotaExhausted(store, '2026-12-05T19:00:00.000Z')).toBeUndefined();
    startMusicRun(store, { id: 'b', step: 'mirror', startedAt: '2026-12-05T18:30:00.000Z', quotaDay: '2026-12-05' });
    store.db.prepare("UPDATE music_runs SET youtube_units = 40 WHERE id = 'b'").run();
    expect(used(store, '2026-12-05').byComponent.music).toBe(40);
    expect(store.getMeta('quota_project')).not.toContain('new-key'); // only a fingerprint is stored
  });

  it('the temporary sports reserve applies until its date, then the normal reserve returns', async () => {
    const { sportsReserveAt } = await import('../src/music/config.ts');
    const r = parseYaml(fs.readFileSync(path.join(repoRoot(), 'config', 'music.yaml'), 'utf8'));
    r.budget.sportsReserveOverride = { units: 0, until: '2026-12-12T08:00:00Z' };
    const cfg = parseMusicConfig(r, []);
    expect(sportsReserveAt(cfg, '2026-12-06T00:00:00.000Z')).toBe(0);
    expect(sportsReserveAt(cfg, '2026-12-12T08:00:01.000Z')).toBe(3000);
  });
});

describe('search daily limit', () => {
  it("search.list's own per-day limit stops the run cleanly without marking the quota day exhausted", async () => {
    const { classifyStop } = await import('../src/music/budget.ts');
    const { quotaExhausted } = await import('../src/quota.ts');
    const store = new Store(':memory:');
    seed(store);
    const fake = new FakeYouTube();
    const limited: Transport = async (url) =>
      url.pathname.endsWith('/search')
        ? { status: 429, body: { error: { code: 429, message: "Quota exceeded for quota metric 'Search Queries' and limit 'Search Queries per day'", details: [{ metadata: { quota_limit: 'defaultSearchListPerDayPerProject' } }] } } }
        : fake.transport(url);
    startMusicRun(store, { id: 'lim', step: 'recover-search', startedAt: NOW, quotaDay: quotaDay(NOW) });
    const { youtube } = musicYouTube({ store, transport: limited, apiKey: 'k', runId: 'lim', now: () => NOW, dailyBudgetUnits: 10_000, sportsReserve: 0 });
    const err = await recoverBySearch({ store, youtube, now: () => NOW }, channel, searchTargets(store, rule), emptyReport()).catch((e) => e);
    expect(classifyStop(store, err, NOW)?.status).toBe('budget_limited');
    expect(quotaExhausted(store, NOW)).toBeUndefined();
  });
});

describe('quota project switch inside a run', () => {
  it('the run that first uses a new key counts toward the new project', async () => {
    const { noteQuotaProject } = await import('../src/quota.ts');
    const store = new Store(':memory:');
    noteQuotaProject(store, 'old-key', '2026-12-05T10:00:00.000Z');
    startMusicRun(store, { id: 'n1', step: 'recover-search', startedAt: NOW, quotaDay: quotaDay(NOW) });
    const later = '2026-12-05T20:00:00.500Z'; // the guard is built a moment after the run row is written
    const { youtube } = musicYouTube({ store, transport: new FakeYouTube().transport, apiKey: 'new-key', runId: 'n1', now: () => later, dailyBudgetUnits: 10_000, sportsReserve: 0 });
    await youtube.searchChannelVideos(TS, 'x song');
    expect(unitsUsedOn(store, quotaDay(NOW)).byComponent.music).toBe(100);
  });
});
