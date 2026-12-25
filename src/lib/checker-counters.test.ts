import { describe, expect, it } from 'vitest';
import { countsAsNewAnswer, statsWithOneMore, STATS_READ_MS } from '@/lib/checker-counters';

describe('the checker counter by arithmetic', () => {
  it('a pass, a fix and the two asks add one; a skip adds nothing', () => {
    const none = new Set<string>();
    expect(countsAsNewAnswer('pass', 'q1', none)).toBe(true);
    expect(countsAsNewAnswer('fix', 'q1', none)).toBe(true);
    expect(countsAsNewAnswer('ask_help', 'q1', none)).toBe(true);
    expect(countsAsNewAnswer('ask_ai_redo', 'q1', none)).toBe(true);
    expect(countsAsNewAnswer('skip', 'q1', none)).toBe(false);
  });

  it('the same question answered again in this visit is not counted twice', () => {
    expect(countsAsNewAnswer('pass', 'q1', new Set(['q1']))).toBe(false);
    expect(countsAsNewAnswer('pass', 'q2', new Set(['q1']))).toBe(true);
  });

  it('adds one to today and to the total, and does nothing before the first read', () => {
    expect(statsWithOneMore({ today_count: 4, total_count: 90 })).toEqual({ today_count: 5, total_count: 91 });
    expect(statsWithOneMore(undefined)).toBeUndefined();
  });

  it('reads the real number at most every 30 seconds', () => {
    expect(STATS_READ_MS).toBe(30_000);
  });
});
