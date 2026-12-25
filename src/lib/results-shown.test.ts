import { describe, expect, it } from 'vitest';
import { readShown, writeShown } from './results-shown';

function store() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe('results shown', () => {
  it('starts at the first step for a search not seen before', () => {
    expect(readShown('q=a', 48, store())).toBe(48);
  });
  it('brings back how far the list was opened, per search', () => {
    const s = store();
    writeShown('q=a', 144, s);
    expect(readShown('q=a', 48, s)).toBe(144);
    expect(readShown('q=b', 48, s)).toBe(48);
  });
  it('ignores junk and works without storage', () => {
    const s = store();
    s.setItem('paper-results-shown:q=a', 'abc');
    expect(readShown('q=a', 48, s)).toBe(48);
    expect(readShown('q=a', 48, null)).toBe(48);
    expect(() => writeShown('q=a', 96, null)).not.toThrow();
  });
});
