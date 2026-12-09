import type http from 'node:http';
import { hashToken, SESSION_DAYS, TOKEN_RE, type Device, type People, type Person } from './people.ts';

/**
 * Sign-in for the dashboard server (docs/11-music/sharing-phase-2-login.md §2.3, §4): the session cookie, a short
 * session cache in front of `user.db`, and which routes answer without a session. Who someone is comes only from the
 * cookie: never from the client address (Funnel traffic arrives from loopback, so loopback is never trusted).
 */

export const COOKIE = 'mz_session';
export const COOKIE_MAX_AGE_S = SESSION_DAYS * 86_400;
/** How long a looked-up session is trusted before `user.db` is read again (§4). Removals clear it at once. */
export const SESSION_CACHE_MS = 60_000;

/** The session token from a Cookie header, or null. Only a well-formed token is returned. */
export function readSessionCookie(header: string | undefined): string | null {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0 || part.slice(0, i).trim() !== COOKIE) continue;
    const v = part.slice(i + 1).trim();
    return TOKEN_RE.test(v) ? v : null;
  }
  return null;
}

/** The Set-Cookie value for a session (§4): HttpOnly, Secure, SameSite=Lax, a year. */
export function sessionCookie(token: string): string {
  return `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${COOKIE_MAX_AGE_S}`;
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
