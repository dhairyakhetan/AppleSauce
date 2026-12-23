import { describe, expect, it } from 'vitest';

import { createTtlCache } from '@/lib/ttl-cache';

describe('createTtlCache', () => {
  it('returns what was kept until it expires', () => {
    let t = 0;
    const c = createTtlCache<string>(1000, 20, () => t);
    c.set('a', 'x');
    t = 999;
    expect(c.get('a')).toBe('x');
    t = 1000;
    expect(c.get('a')).toBeUndefined();
  });

  it('drops the oldest entry when full', () => {
    const c = createTtlCache<number>(1000, 2);
    c.set('a', 1);
    c.set('b', 2);
    c.set('c', 3);
    expect(c.get('a')).toBeUndefined();
    expect(c.get('b')).toBe(2);
    expect(c.get('c')).toBe(3);
  });

  it('clear forgets everything', () => {
    const c = createTtlCache<number>(1000);
    c.set('a', 1);
    c.clear();
    expect(c.get('a')).toBeUndefined();
  });
});
