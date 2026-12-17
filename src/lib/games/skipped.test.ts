import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SKIP_DAYS, skipBatchHere, skippedBatches, skipsEndAt } from './skipped';

/* Skip batch: which batches a person skipped is kept on their own device and forgotten two weeks after the first one. */
const store = new Map<string, string>();
const DAY = 86_400_000;
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
});

describe('the batches a person skipped', () => {
  it('starts empty, remembers each batch once, and says when the list starts again', () => {
    const t0 = Date.UTC(2026, 11, 10);
    expect(skippedBatches(t0)).toEqual([]);
    expect(skipsEndAt(t0)).toBeNull();
    expect(skipBatchHere('B1', t0)).toEqual(['B1']);
    expect(skipBatchHere('B2', t0 + DAY)).toEqual(['B1', 'B2']);
    expect(skipBatchHere('B1', t0 + 2 * DAY)).toEqual(['B1', 'B2']); // not twice
    expect(skippedBatches(t0 + 3 * DAY)).toEqual(['B1', 'B2']);
    expect(skipsEndAt(t0 + 3 * DAY)).toBe(t0 + SKIP_DAYS * DAY); // two weeks from the FIRST one, not the last
  });

  it('forgets everything two weeks after the first batch was skipped, and then starts a new list', () => {
    const t0 = Date.UTC(2026, 11, 10);
    skipBatchHere('B1', t0);
    skipBatchHere('B2', t0 + 10 * DAY);
    expect(skippedBatches(t0 + 13 * DAY)).toEqual(['B1', 'B2']);
    expect(skippedBatches(t0 + SKIP_DAYS * DAY)).toEqual([]); // two weeks since the first
    expect(store.size).toBe(0);
    expect(skipBatchHere('B3', t0 + 15 * DAY)).toEqual(['B3']); // a new list, with its own two weeks
    expect(skipsEndAt(t0 + 15 * DAY)).toBe(t0 + 15 * DAY + SKIP_DAYS * DAY);
  });

  it('keeps at most 500 and shrugs off storage that is blocked or holds rubbish', () => {
    const t0 = Date.UTC(2026, 11, 10);
    for (let i = 0; i < 505; i++) skipBatchHere(`B${i}`, t0);
    const ids = skippedBatches(t0);
    expect(ids).toHaveLength(500);
    expect(ids.at(-1)).toBe('B504');
    store.set('games.skippedBatches', '{not json');
    expect(skippedBatches(t0)).toEqual([]);
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } });
    expect(skippedBatches(t0)).toEqual([]);
    expect(skipBatchHere('X', t0)).toEqual(['X']); // skipped for this visit at least
  });
});
