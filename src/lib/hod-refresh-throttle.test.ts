import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { HOD_COUNTS_INTERVAL_MS, refreshHod } from '@/lib/hod-refresh';

/* The strip of counts and the paper trail are the slowest desk reads. After a run of actions they are read about once
   per few seconds, and once more after the last action. The lists on screen are still read at once. */

function spy(qc: QueryClient) {
  const calls: Array<{ part: string; refetchType?: string }> = [];
  vi.spyOn(qc, 'invalidateQueries').mockImplementation((f) => {
    const filter = f as { queryKey: string[]; refetchType?: string };
    calls.push({ part: String(filter.queryKey[2]), refetchType: filter.refetchType });
    return Promise.resolve();
  });
  return (part: string) => calls.filter((c) => c.part === part && c.refetchType !== 'none').length;
}

describe('refreshHod reads the counts and the trail at most once per few seconds', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('one save reads each of them once, and the lists at once', () => {
    const qc = new QueryClient();
    const reads = spy(qc);
    refreshHod(qc, 'real', 'needs-you');
    expect(reads('counts')).toBe(1);
    expect(reads('trail')).toBe(1);
    expect(reads('needs-you')).toBe(1);
    expect(reads('ready')).toBe(1);
  });

  it('twenty quick saves read them a handful of times, never once per save', () => {
    const qc = new QueryClient();
    const reads = spy(qc);
    for (let i = 0; i < 20; i += 1) {
      refreshHod(qc, 'real', 'needs-you');
      vi.advanceTimersByTime(1_000);
    }
    vi.advanceTimersByTime(HOD_COUNTS_INTERVAL_MS);
    expect(reads('needs-you')).toBe(20);
    expect(reads('counts')).toBeLessThanOrEqual(7);
    expect(reads('counts')).toBeGreaterThanOrEqual(5);
    expect(reads('trail')).toBe(reads('counts'));
  });

  it('always reads once more after the last action', () => {
    const qc = new QueryClient();
    const reads = spy(qc);
    refreshHod(qc, 'real', 'needs-you');
    vi.advanceTimersByTime(2_000);
    refreshHod(qc, 'real', 'needs-you');
    expect(reads('counts')).toBe(1);
    vi.advanceTimersByTime(HOD_COUNTS_INTERVAL_MS);
    expect(reads('counts')).toBe(2);
    expect(reads('trail')).toBe(2);
  });

  it('a different client or a different desk has its own timing', () => {
    const a = new QueryClient();
    const b = new QueryClient();
    const readsA = spy(a);
    const readsB = spy(b);
    refreshHod(a, 'real', 'uploads');
    refreshHod(b, 'real', 'uploads');
    expect(readsA('counts')).toBe(1);
    expect(readsB('counts')).toBe(1);
  });
});
