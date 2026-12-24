// Checks the chat endpoint runs before it spends any quota. Kept free of any
// Vercel or Gemini types so it can be tested on its own. The leading
// underscore keeps Vercel from serving this file as an endpoint.

type Headers = Record<string, string | string[] | undefined>;

/** Messages one internet connection may send in one window. A school or a home shares one connection, so this is set for a group, not one person. */
export const CHAT_LIMIT = { max: 60, windowMs: 10 * 60 * 1000 } as const;

export const CHAT_REFUSED_SITE = 'This chat only answers requests that come from the Shikshaq site.';
export const CHAT_REFUSED_BUSY =
  'The chat is getting a lot of messages from your connection right now. Please wait a few minutes and try again.';

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

/** The host name of an address, or null when it is not a usable address. */
export function hostOf(address: string): string | null {
  try {
    const host = new URL(address).hostname.toLowerCase();
    return host || null;
  } catch {
    return null;
  }
}

/** shikshaq.in and its subdomains, Vercel preview addresses, and the developer's own machine. */
export function isAllowedHost(host: string): boolean {
  return (
    host === 'shikshaq.in' ||
    host.endsWith('.shikshaq.in') ||
    host.endsWith('.vercel.app') ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '[::1]' ||
    host === '::1'
  );
}

/** True when the request names this site in Origin (or, failing that, Referer). With neither, it is refused. */
export function isFromThisSite(headers: Headers | undefined): boolean {
  const origin = first(headers?.origin);
  const referer = first(headers?.referer);
  const named = origin || referer;
  if (!named) return false;
  const host = hostOf(named);
  return host !== null && isAllowedHost(host);
}

/** Who a request counts against: the first forwarded address, else the socket's. */
export function visitorKey(req: { headers?: Headers; socket?: { remoteAddress?: string } }): string {
  const forwarded = first(req.headers?.['x-forwarded-for']).split(',')[0]?.trim();
  return forwarded || first(req.headers?.['x-real-ip']).trim() || req.socket?.remoteAddress || 'unknown';
}

export interface RateLimiter {
  /** Counts one message for `key`. ok=false means the limit is reached; retryAfterSec says how long to wait. */
  hit: (key: string) => { ok: true } | { ok: false; retryAfterSec: number };
}

/** A per-visitor limit held in memory (it resets when the function instance does, which is fine for a courtesy limit). */
export function createRateLimiter(
  max: number = CHAT_LIMIT.max,
  windowMs: number = CHAT_LIMIT.windowMs,
  now: () => number = Date.now,
  maxKeys = 5000,
): RateLimiter {
  const seen = new Map<string, number[]>();
  return {
    hit(key) {
      const t = now();
      const recent = (seen.get(key) ?? []).filter((at) => t - at < windowMs);
      if (recent.length >= max) {
        seen.set(key, recent);
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil((recent[0] + windowMs - t) / 1000)) };
      }
      recent.push(t);
      seen.delete(key); // re-insert so the oldest visitors are first in line to be dropped
      seen.set(key, recent);
      if (seen.size > maxKeys) {
        for (const [k, stamps] of seen) {
          if (stamps.every((at) => t - at >= windowMs)) seen.delete(k);
        }
        // Still too many live visitors: drop the longest-quiet ones.
        while (seen.size > maxKeys) {
          const oldest = seen.keys().next().value;
          if (oldest === undefined) break;
          seen.delete(oldest);
        }
      }
      return { ok: true };
    },
  };
}
