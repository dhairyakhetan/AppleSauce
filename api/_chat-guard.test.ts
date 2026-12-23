import { describe, expect, it } from 'vitest';
import {
  CHAT_LIMIT,
  createRateLimiter,
  hostOf,
  isAllowedHost,
  isFromThisSite,
  visitorKey,
} from './_chat-guard';

describe('isFromThisSite', () => {
  it.each([
    'https://www.shikshaq.in',
    'https://shikshaq.in',
    'https://staging.shikshaq.in',
    'https://shikshaq-git-fix-abc123.vercel.app',
    'http://localhost:8080',
    'http://127.0.0.1:4180',
  ])('answers %s', (origin) => {
    expect(isFromThisSite({ origin })).toBe(true);
  });

  it('falls back to the Referer when there is no Origin', () => {
    expect(isFromThisSite({ referer: 'https://www.shikshaq.in/faq' })).toBe(true);
    expect(isFromThisSite({ referer: 'https://example.com/shikshaq.in' })).toBe(false);
  });

  it.each([
    'https://example.com',
    'https://shikshaq.in.example.com',
    'https://notshikshaq.in',
    'https://evilshikshaq.in',
    'https://vercel.app.example.com',
    'null',
    'not an address',
  ])('refuses %s', (origin) => {
    expect(isFromThisSite({ origin })).toBe(false);
  });

  it('refuses a request with no Origin and no Referer', () => {
    expect(isFromThisSite({})).toBe(false);
    expect(isFromThisSite(undefined)).toBe(false);
    expect(isFromThisSite({ origin: '', referer: '' })).toBe(false);
  });

  it('judges by Origin when both are present', () => {
    expect(isFromThisSite({ origin: 'https://example.com', referer: 'https://www.shikshaq.in/' })).toBe(false);
  });
});

describe('hostOf / isAllowedHost', () => {
  it('reads the host and ignores the port', () => {
    expect(hostOf('https://WWW.Shikshaq.in:443/x')).toBe('www.shikshaq.in');
    expect(hostOf('nonsense')).toBeNull();
  });
  it('allows only the site, previews and the developer machine', () => {
    expect(isAllowedHost('shikshaq.in')).toBe(true);
    expect(isAllowedHost('vercel.app')).toBe(false);
    expect(isAllowedHost('localhost')).toBe(true);
  });
});

describe('visitorKey', () => {
  it('uses the first forwarded address', () => {
    expect(visitorKey({ headers: { 'x-forwarded-for': '1.2.3.4, 10.0.0.1' } })).toBe('1.2.3.4');
  });
  it('falls back to the real-ip header, then the socket, then a shared bucket', () => {
    expect(visitorKey({ headers: { 'x-real-ip': '5.6.7.8' } })).toBe('5.6.7.8');
    expect(visitorKey({ headers: {}, socket: { remoteAddress: '9.9.9.9' } })).toBe('9.9.9.9');
    expect(visitorKey({})).toBe('unknown');
  });
});

describe('createRateLimiter', () => {
  it('allows the limit and then asks the visitor to wait', () => {
    const t = 0;
    const limiter = createRateLimiter(CHAT_LIMIT.max, CHAT_LIMIT.windowMs, () => t);
    for (let i = 0; i < CHAT_LIMIT.max; i++) expect(limiter.hit('a').ok).toBe(true);
    const refused = limiter.hit('a');
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.retryAfterSec).toBe(CHAT_LIMIT.windowMs / 1000);
  });

  it('counts each visitor on their own', () => {
    const limiter = createRateLimiter(1, 1000, () => 0);
    expect(limiter.hit('a').ok).toBe(true);
    expect(limiter.hit('b').ok).toBe(true);
    expect(limiter.hit('a').ok).toBe(false);
  });

  it('lets a visitor back in once the window has passed', () => {
    let t = 0;
    const limiter = createRateLimiter(2, 1000, () => t);
    limiter.hit('a');
    t = 500;
    limiter.hit('a');
    expect(limiter.hit('a').ok).toBe(false);
    t = 1001; // the first message has aged out, the second has not
    expect(limiter.hit('a').ok).toBe(true);
    expect(limiter.hit('a').ok).toBe(false);
  });

  it('does not count a refused message against the visitor', () => {
    let t = 0;
    const limiter = createRateLimiter(1, 1000, () => t);
    limiter.hit('a');
    limiter.hit('a');
    limiter.hit('a');
    t = 1001;
    expect(limiter.hit('a').ok).toBe(true);
  });

  it('stays bounded when many different visitors arrive', () => {
    const limiter = createRateLimiter(1, 1000, () => 0, 3);
    for (let i = 0; i < 10; i++) limiter.hit(`v${i}`);
    // The oldest visitors were forgotten, so they may send again; the newest are still counted.
    expect(limiter.hit('v0').ok).toBe(true);
    expect(limiter.hit('v9').ok).toBe(false);
  });
});
