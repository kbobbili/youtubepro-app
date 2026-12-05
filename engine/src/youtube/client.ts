import { z } from 'zod';
import { getJson, HttpError, type Transport } from '../http.ts';

/**
 * YouTube Data API v3, documented paths only:
 * channels.list(contentDetails) → relatedPlaylists.uploads → paginated playlistItems.list → batched videos.list.
 * Every call costs 1 quota unit (documented 2026-10-02) except search.list, which costs 100 and is used only by the
 * music T-Series recovery (ADR-024); the ledger counts calls per endpoint and weighs them by cost.
 */

const API = 'https://www.googleapis.com/youtube/v3/';

export class QuotaExceededError extends Error {}

/**
 * One endpoint's own daily limit is reached (HTTP 429 with a per-day quota limit, e.g. search.list's 100 calls per
 * project per day), while the project's unit quota and every other endpoint still work.
 */
export class EndpointDailyLimitError extends Error {
  constructor(
    readonly endpoint: string,
    message: string,
  ) {
    super(message);
  }
}

/** Quota units per call. Every endpoint this engine uses costs 1 except search.list (documented cost 100). */
export const ENDPOINT_COST: Record<string, number> = { search: 100 };
export const endpointCost = (endpoint: string): number => ENDPOINT_COST[endpoint] ?? 1;

export class QuotaLedger {
  readonly calls: Record<string, number> = {};
  /**
   * `guard` runs before a call is counted and may throw to stop it (music budget guard); it receives the call's
   * cost in units. `onRecord` receives the run's totals after the call is counted, before the request is sent, so
   * attempted calls are persisted.
   */
  constructor(
    private readonly onRecord?: (units: number, calls: Record<string, number>) => void,
    private readonly guard?: (endpoint: string, cost: number) => void,
  ) {}
  record(endpoint: string): void {
    this.guard?.(endpoint, endpointCost(endpoint));
    this.calls[endpoint] = (this.calls[endpoint] ?? 0) + 1;
    this.onRecord?.(this.units, this.calls);
  }
  /** Estimated units: calls weighted by each endpoint's cost. */
  get units(): number {
    return Object.entries(this.calls).reduce((a, [endpoint, n]) => a + n * endpointCost(endpoint), 0);
  }
}

const ChannelsResponse = z.object({
  items: z
    .array(z.object({ id: z.string(), contentDetails: z.object({ relatedPlaylists: z.object({ uploads: z.string() }) }) }))
    .optional(),
});

const PlaylistItemsResponse = z.object({
  nextPageToken: z.string().optional(),
  items: z.array(
    z.object({
      snippet: z.object({ title: z.string(), channelId: z.string() }),
      contentDetails: z.object({ videoId: z.string(), videoPublishedAt: z.string().optional() }),
    }),
  ),
});

const VideosResponse = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      snippet: z.object({
        title: z.string(),
        channelId: z.string(),
        publishedAt: z.string(),
        liveBroadcastContent: z.string().optional(),
      }),
      contentDetails: z
        .object({
          duration: z.string().optional(),
          regionRestriction: z.object({ allowed: z.array(z.string()).optional(), blocked: z.array(z.string()).optional() }).optional(),
          contentRating: z.object({ ytRating: z.string().optional() }).passthrough().optional(),
        })
        .optional(),
      status: z
        .object({ embeddable: z.boolean().optional(), privacyStatus: z.string().optional(), uploadStatus: z.string().optional() })
        .optional(),
    }),
  ),
});

export type VideoMetadata = z.infer<typeof VideosResponse>['items'][number];

const ChannelInfoResponse = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        snippet: z.object({ title: z.string(), customUrl: z.string().optional(), country: z.string().optional() }),
        contentDetails: z.object({ relatedPlaylists: z.object({ uploads: z.string() }) }),
        statistics: z.object({ videoCount: z.string().optional(), subscriberCount: z.string().optional() }).optional(),
      }),
    )
    .optional(),
});

const ChannelPlaylistsResponse = z.object({
  nextPageToken: z.string().optional(),
  items: z.array(z.object({ id: z.string(), snippet: z.object({ title: z.string() }), contentDetails: z.object({ itemCount: z.number().optional() }).optional() })),
});

const VideoDetailsResponse = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      snippet: z.object({ title: z.string(), channelId: z.string(), publishedAt: z.string(), liveBroadcastContent: z.string().optional() }),
      contentDetails: z
        .object({
          duration: z.string().optional(),
          regionRestriction: z.object({ allowed: z.array(z.string()).optional(), blocked: z.array(z.string()).optional() }).optional(),
        })
        .optional(),
      statistics: z.object({ viewCount: z.string().optional() }).optional(),
    }),
  ),
});

export interface ChannelInfo {
  id: string;
  title: string;
  handle?: string;
  country?: string;
  uploadsPlaylistId: string;
  videoCount?: number;
  subscriberCount?: number;
}

export interface SearchHit {
  videoId: string;
  channelId: string;
  title: string;
  publishedAt: string;
}

const SearchResponse = z.object({
  nextPageToken: z.string().optional(),
  items: z.array(
    z.object({
      id: z.object({ kind: z.string(), videoId: z.string().optional() }),
      snippet: z.object({ title: z.string(), channelId: z.string(), publishedAt: z.string() }),
    }),
  ),
});

export interface PlaylistPageItem {
  videoId: string;
  title: string;
  /** Upload time; absent for private or deleted entries. */
  publishedAt?: string;
}

export interface VideoDetails {
  videoId: string;
  channelId: string;
  title: string;
  publishedAt: string;
  durationSeconds?: number;
  views?: number;
  /** False when region restrictions block playback in `region`. */
  playableIn: (region: string) => boolean;
  live: boolean;
}

export interface UploadItem {
  videoId: string;
  title: string;
  channelId: string;
  publishedAt: string;
}

export interface UploadScan {
  playlistId: string;
  items: UploadItem[];
  pages: number;
  /** True only when the scan provably reached content older than `since` or the end of the playlist. */
  complete: boolean;
  stopReason: 'reached_window_start' | 'end_of_playlist' | 'page_limit' | 'error';
  error?: string;
}

export class YouTubeClient {
  constructor(
    private readonly transport: Transport,
    private readonly apiKey: string,
    readonly ledger = new QuotaLedger(),
  ) {}

  private async call(endpoint: string, params: Record<string, string>): Promise<unknown> {
    const url = new URL(endpoint, API);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    url.searchParams.set('key', this.apiKey);
    this.ledger.record(endpoint);
    try {
      return await getJson(this.transport, url);
    } catch (err) {
      if (err instanceof HttpError && err.status === 429) {
        const e = (err.body as { error?: { message?: string; details?: { metadata?: { quota_limit?: string } }[] } })?.error;
        const limit = e?.details?.find((d) => d.metadata?.quota_limit)?.metadata?.quota_limit;
        if (limit?.includes('PerDay') || /per day/i.test(e?.message ?? '')) throw new EndpointDailyLimitError(endpoint, `YouTube ${endpoint} daily limit reached (${limit ?? 'per-day limit'})`);
      }
      if (err instanceof HttpError && err.status === 403) {
        const reason = (err.body as { error?: { errors?: { reason?: string }[] } })?.error?.errors?.[0]?.reason;
        if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') throw new QuotaExceededError(`YouTube quota exceeded (${endpoint})`);
        throw new Error(`YouTube ${endpoint} forbidden: ${reason ?? 'unknown reason'}`);
      }
      throw err;
    }
  }

  async uploadsPlaylistId(channelId: string): Promise<string> {
    const res = ChannelsResponse.parse(await this.call('channels', { part: 'contentDetails', id: channelId }));
    const item = res.items?.find((i) => i.id === channelId);
    if (!item) throw new Error(`Channel ${channelId} not found`);
    return item.contentDetails.relatedPlaylists.uploads;
  }

  /**
   * Page through the uploads playlist until a full page is older than `since`.
   * Requiring a whole page (not one item) tolerates small ordering irregularities,
   * since playlist order is not a documented guarantee.
   */
  async scanUploads(playlistId: string, since: string, maxPages = 20): Promise<UploadScan> {
    const items: UploadItem[] = [];
    let pageToken: string | undefined;
    let pages = 0;
    try {
      while (pages < maxPages) {
        const params: Record<string, string> = { part: 'snippet,contentDetails', playlistId, maxResults: '50' };
        if (pageToken) params.pageToken = pageToken;
        const page = PlaylistItemsResponse.parse(await this.call('playlistItems', params));
        pages++;
        let pageAllOlder = page.items.length > 0;
        for (const it of page.items) {
          const publishedAt = it.contentDetails.videoPublishedAt;
          // Missing publish time (e.g. private/deleted entries): keep scanning, never treat as old.
          if (!publishedAt || publishedAt >= since) pageAllOlder = false;
          if (publishedAt && publishedAt >= since) {
            items.push({ videoId: it.contentDetails.videoId, title: it.snippet.title, channelId: it.snippet.channelId, publishedAt });
          }
        }
        if (pageAllOlder) return { playlistId, items, pages, complete: true, stopReason: 'reached_window_start' };
        if (!page.nextPageToken) return { playlistId, items, pages, complete: true, stopReason: 'end_of_playlist' };
        pageToken = page.nextPageToken;
      }
      return { playlistId, items, pages, complete: false, stopReason: 'page_limit' };
    } catch (err) {
      if (err instanceof QuotaExceededError) throw err;
      return { playlistId, items, pages, complete: false, stopReason: 'error', error: (err as Error).message };
    }
  }

  /** channels.list for up to 50 channel IDs: title, handle, uploads playlist, video count. Missing IDs are absent. */
  async channels(ids: string[]): Promise<Map<string, ChannelInfo>> {
    const out = new Map<string, ChannelInfo>();
    for (let i = 0; i < ids.length; i += 50) {
      const res = ChannelInfoResponse.parse(await this.call('channels', { part: 'snippet,contentDetails,statistics', id: ids.slice(i, i + 50).join(','), maxResults: '50' }));
      for (const c of res.items ?? []) out.set(c.id, toChannelInfo(c));
    }
    return out;
  }

  /** channels.list(forHandle): the channel a handle (e.g. "@tseries") points to, or undefined. 1 unit. */
  async channelByHandle(handle: string): Promise<ChannelInfo | undefined> {
    const res = ChannelInfoResponse.parse(await this.call('channels', { part: 'snippet,contentDetails,statistics', forHandle: handle }));
    const c = res.items?.[0];
    return c ? toChannelInfo(c) : undefined;
  }

  /**
   * search.list restricted to one channel's videos (100 units). Hits are search results, not trusted data: callers
   * must re-read each with videos.list and check its channel ID before storing it (ADR-024).
   */
  async searchChannelVideos(channelId: string, q: string, maxResults = 50): Promise<SearchHit[]> {
    const res = SearchResponse.parse(
      await this.call('search', { part: 'snippet', channelId, q, type: 'video', maxResults: String(maxResults), order: 'relevance' }),
    );
    return res.items
      .filter((i) => i.id.kind === 'youtube#video' && i.id.videoId)
      .map((i) => ({ videoId: i.id.videoId!, channelId: i.snippet.channelId, title: i.snippet.title, publishedAt: i.snippet.publishedAt }));
  }

  /** One page of a channel's public playlists. */
  async channelPlaylistsPage(channelId: string, pageToken?: string): Promise<{ items: { id: string; title: string; itemCount?: number }[]; nextPageToken?: string }> {
    const res = ChannelPlaylistsResponse.parse(
      await this.call('playlists', { part: 'snippet,contentDetails', channelId, maxResults: '50', ...(pageToken ? { pageToken } : {}) }),
    );
    return { items: res.items.map((p) => ({ id: p.id, title: p.snippet.title, itemCount: p.contentDetails?.itemCount })), nextPageToken: res.nextPageToken };
  }

  /** One page (50) of any playlist, in playlist order. */
  async playlistPage(playlistId: string, pageToken?: string): Promise<{ items: PlaylistPageItem[]; nextPageToken?: string }> {
    const res = PlaylistItemsResponse.parse(
      await this.call('playlistItems', { part: 'snippet,contentDetails', playlistId, maxResults: '50', ...(pageToken ? { pageToken } : {}) }),
    );
    return {
      items: res.items.map((it) => ({ videoId: it.contentDetails.videoId, title: it.snippet.title, publishedAt: it.contentDetails.videoPublishedAt })),
      nextPageToken: res.nextPageToken,
    };
  }

  /** Batched videos.list with view counts (50 per call, 1 unit each). IDs absent from the response are unavailable. */
  async videoDetails(ids: string[]): Promise<Map<string, VideoDetails>> {
    const out = new Map<string, VideoDetails>();
    for (let i = 0; i < ids.length; i += 50) {
      const res = VideoDetailsResponse.parse(await this.call('videos', { part: 'snippet,contentDetails,statistics', id: ids.slice(i, i + 50).join(',') }));
      for (const v of res.items) {
        const rr = v.contentDetails?.regionRestriction;
        out.set(v.id, {
          videoId: v.id, channelId: v.snippet.channelId, title: v.snippet.title, publishedAt: v.snippet.publishedAt,
          durationSeconds: parseIsoDuration(v.contentDetails?.duration),
          views: v.statistics?.viewCount === undefined ? undefined : Number(v.statistics.viewCount),
          playableIn: (region) => !(rr?.blocked?.includes(region) || (rr?.allowed && !rr.allowed.includes(region))),
          live: v.snippet.liveBroadcastContent === 'live' || v.snippet.liveBroadcastContent === 'upcoming',
        });
      }
    }
    return out;
  }

  /** Batched videos.list (50 per call). IDs absent from the response are unavailable (deleted/private). */
  async videos(ids: string[]): Promise<Map<string, VideoMetadata>> {
    const out = new Map<string, VideoMetadata>();
    for (let i = 0; i < ids.length; i += 50) {
      const batch = ids.slice(i, i + 50);
      const res = VideosResponse.parse(await this.call('videos', { part: 'snippet,contentDetails,status', id: batch.join(',') }));
      for (const v of res.items) out.set(v.id, v);
    }
    return out;
  }
}

/** ISO 8601 duration (PT#H#M#S, optional days) → seconds. Undefined when unparseable. */
export function parseIsoDuration(iso: string | undefined): number | undefined {
  if (!iso) return undefined;
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso);
  if (!m) return undefined;
  const [, d, h, min, s] = m.map((x) => Number(x ?? 0));
  return d! * 86400 + h! * 3600 + min! * 60 + s!;
}

function toChannelInfo(c: NonNullable<z.infer<typeof ChannelInfoResponse>['items']>[number]): ChannelInfo {
  const n = (v?: string) => (v === undefined ? undefined : Number(v));
  return {
    id: c.id, title: c.snippet.title, handle: c.snippet.customUrl, country: c.snippet.country, uploadsPlaylistId: c.contentDetails.relatedPlaylists.uploads,
    videoCount: n(c.statistics?.videoCount), subscriberCount: n(c.statistics?.subscriberCount),
  };
}
