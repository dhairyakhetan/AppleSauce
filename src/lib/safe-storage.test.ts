import { describe, expect, it } from 'vitest';
import { memoryStore, usableStore, type KeyStore } from '@/lib/safe-storage';

describe('usableStore', () => {
  it('hands back the real storage when it works', () => {
    const real = memoryStore();
    expect(usableStore(() => real)).toBe(real);
  });

  it('falls back to memory when even reading localStorage throws (all cookies blocked)', () => {
    const store = usableStore(() => {
      throw new DOMException('Access is denied for this document.', 'SecurityError');
    });
    store.setItem('a', '1');
    expect(store.getItem('a')).toBe('1');
    store.removeItem('a');
    expect(store.getItem('a')).toBeNull();
  });

  it('falls back to memory when it is there but refuses to be read, or is missing', () => {
    const refusing = { getItem: () => { throw new Error('no'); }, setItem: () => undefined, removeItem: () => undefined } as KeyStore;
    expect(usableStore(() => refusing)).not.toBe(refusing);
    expect(usableStore(() => null).getItem('x')).toBeNull();
  });
});
