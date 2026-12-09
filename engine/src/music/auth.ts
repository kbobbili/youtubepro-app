import type http from 'node:http';
import { hashToken, SESSION_DAYS, TOKEN_RE, type Device, type People, type Person } from './people.ts';

/**
 * Sign-in for the dashboard server (docs/11-music/sharing-phase-2-login.md §2.3, §4): the session cookie, a short
 * session cache in front of `user.db`, and which routes answer without a session. Who someone is comes only from the
 * cookie: never from the client address (Funnel traffic arrives from loopback, so loopback is never trusted).
 */

export const COOKIE = 'mz_session';
/** The dev server's cookie (`pnpm music dev`): browsers share cookies across ports on one host, so a dev sign-in on
 *  localhost:4174 must not replace the production session of localhost:4173. */
export const DEV_COOKIE = 'mz_dev_session';
export const COOKIE_MAX_AGE_S = SESSION_DAYS * 86_400;
/** How long a looked-up session is trusted before `user.db` is read again (§4). Removals clear it at once. */
export const SESSION_CACHE_MS = 60_000;

/** The session token from a Cookie header, or null. Only a well-formed token is returned. */
export function readSessionCookie(header: string | undefined, name = COOKIE): string | null {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0 || part.slice(0, i).trim() !== name) continue;
    const v = part.slice(i + 1).trim();
    return TOKEN_RE.test(v) ? v : null;
  }
  return null;
}

/** The Set-Cookie value for a session (§4): HttpOnly, Secure, SameSite=Lax, a year. */
export function sessionCookie(token: string, name = COOKIE): string {
  return `${name}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${COOKIE_MAX_AGE_S}`;
}

export interface Session { person: Person; device: Device }

/**
 * Session lookup with a 60-second cache (token hash → session), so the page's poll does not read `user.db` on every
 * request. Each resolve also touches the device (last seen, daily renewal); `renewed` tells the server to send the
 * cookie again. `clear()` after any removal, rename or new sign-in, so a removed device is refused at once.
 */
export class Sessions {
  private cache = new Map<string, { at: number; session: Session }>();
  constructor(private readonly people: People, private readonly clock: () => Date = () => new Date(), private readonly ttlMs = SESSION_CACHE_MS) {}

  resolve(token: string | null): { session: Session; renewed: boolean } | null {
    if (!token) return null;
    const hash = hashToken(token), now = this.clock().getTime();
    let hit = this.cache.get(hash);
    if (hit && (now - hit.at >= this.ttlMs || Date.parse(hit.session.device.expiresAt) <= now)) {
      this.cache.delete(hash);
      hit = undefined;
    }
    if (!hit) {
      const s = this.people.session(hash);
      if (!s) return null;
      hit = { at: now, session: s };
      if (this.cache.size > 1000) this.cache.clear();
      this.cache.set(hash, hit);
    }
    const t = this.people.touch(hit.session.device);
    const device: Device = { ...hit.session.device, lastSeenAt: t.lastSeenAt, renewedAt: t.renewedAt, expiresAt: t.expiresAt ?? hit.session.device.expiresAt };
    hit.session = { ...hit.session, device };
    return { session: hit.session, renewed: t.renewed };
  }

  clear(): void {
    this.cache.clear();
  }
}

/** An invite link's path: `/i/<token>`. */
export const INVITE_PATH = /^\/i\/([A-Za-z0-9_-]{43})$/;

/**
 * Routes that answer without a session (§2.3, §5.1): the page (it is the app's code, not data), an invite link (the same
 * page; its script redeems), the install files and the redeem POST. Everything under /api/ other than redeem needs one.
 */
export function isPublicRoute(method: string, pathname: string, isInstallAsset: (p: string) => boolean): boolean {
  if (pathname === '/' || INVITE_PATH.test(pathname) || isInstallAsset(pathname)) return true;
  return pathname === '/api/auth/redeem' && method === 'POST';
}

/**
 * The client address for per-client rate limits only (§9), never for trust. Through Funnel every request comes from
 * 127.0.0.1, so it is the forwarded address when one is present; with none, null (the per-client penalty is then off,
 * rather than one lockout for everyone).
 */
export function clientAddress(req: Pick<http.IncomingMessage, 'headers'>): string | null {
  const fwd = req.headers['x-forwarded-for'];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim();
  return first ? first.slice(0, 64) : null;
}

/** §9: failed redemptions per client per minute before a penalty, and the penalty's length. */
export const REDEEM_FAILS_PER_MINUTE = 10;
export const REDEEM_PENALTY_MS = 15 * 60_000;

/**
 * Per-client penalty on failed redemptions (§9, revised after Codex review §16.4). No global lockout: a flood of bad
 * tokens from strangers never stops a valid invite from another client. A client with no known address (no forwarded
 * header) is never penalised. Failed attempts are also counted per local day for Health.
 */
export class RedeemLimiter {
  private fails = new Map<string, number[]>();
  private penalised = new Map<string, number>();
  private day = '';
  private failedToday = 0;
  constructor(private readonly clock: () => Date = () => new Date(), private readonly dayOf: (d: Date) => string = (d) => d.toISOString().slice(0, 10)) {}

  /** True when this client is serving a penalty (answer 429 without checking the token). */
  blocked(address: string | null): boolean {
    if (!address) return false;
    const until = this.penalised.get(address);
    if (until === undefined) return false;
    if (this.clock().getTime() < until) return true;
    this.penalised.delete(address);
    return false;
  }

  /** A failed redemption: counted for the day, and per client; the 10th in a minute starts the penalty. */
  fail(address: string | null): void {
    const now = this.clock();
    this.rollDay(now);
    this.failedToday++;
    if (!address) return;
    const t = now.getTime();
    const recent = (this.fails.get(address) ?? []).filter((x) => t - x < 60_000);
    recent.push(t);
    if (recent.length >= REDEEM_FAILS_PER_MINUTE) {
      this.penalised.set(address, t + REDEEM_PENALTY_MS);
      this.fails.delete(address);
    } else this.fails.set(address, recent);
    if (this.fails.size > 10_000) this.fails.clear(); // a spray of addresses cannot grow memory without end
  }

  /** Failed sign-ins on the server's current day (Health). */
  failedSignInsToday(): number {
    this.rollDay(this.clock());
    return this.failedToday;
  }

  private rollDay(now: Date): void {
    const d = this.dayOf(now);
    if (d !== this.day) { this.day = d; this.failedToday = 0; }
  }
}
