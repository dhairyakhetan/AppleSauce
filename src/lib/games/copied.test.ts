import { beforeEach, describe, expect, it } from 'vitest';
import { markCopied, readCopied } from './copied';

describe('the rejected questions already copied for the AI', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } } as Storage;
  });
  it('remembers them, takes them off again, and keeps at most 5000, the newest', () => {
    expect(readCopied().size).toBe(0);
    markCopied(['a', 'b']);
    expect([...readCopied()]).toEqual(['a', 'b']);
    markCopied(['a'], false);
    expect([...readCopied()]).toEqual(['b']);
    markCopied(Array.from({ length: 5001 }, (_, i) => `q${i}`));
    const all = readCopied();
    expect(all.size).toBe(5000);
    expect(all.has('b')).toBe(false);
    expect(all.has('q5000')).toBe(true);
  });
  it('reads a broken value as nothing copied', () => {
    localStorage.setItem('games.copiedRejected', '{oops');
    expect(readCopied().size).toBe(0);
  });
});
