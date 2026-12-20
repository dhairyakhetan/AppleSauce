import { describe, expect, it } from 'vitest';
import { amountOf, dayOf, daysLeft, endFor, endOfDay, roundOf, share, timeLeft } from './target';

describe("the team's target in words", () => {
  it('names the amount', () => {
    expect([amountOf(1, 'batches'), amountOf(6, 'batches'), amountOf(1, 'questions'), amountOf(40, 'questions')]).toEqual(['1 batch', '6 batches', '1 question', '40 questions']);
  });
  it('takes a typed day to its last moment, and refuses what is not a date', () => {
    const end = new Date(endOfDay('2026-12-27')!);
    expect([end.getFullYear(), end.getMonth(), end.getDate(), end.getHours(), end.getMinutes()]).toEqual([2026, 11, 27, 23, 59]);
    expect(dayOf(endOfDay('2026-12-27')!)).toBe('2026-12-27');
    expect([endOfDay(''), endOfDay('27/12/2026'), endOfDay('2026-02-30')]).toEqual([null, null, null]);
  });
  it('says how long is left, rounded up, and when it ended', () => {
    const now = new Date(2026, 11, 20, 12).getTime();
    expect(daysLeft({ endsAt: new Date(now + 5 * 86_400_000 - 1000).toISOString() }, now)).toBe(5);
    expect(timeLeft({ endsAt: new Date(now + 3 * 3_600_000).toISOString() }, now)).toBe('1 day left');
    expect(timeLeft({ endsAt: new Date(now + 2.5 * 86_400_000).toISOString() }, now)).toBe('3 days left');
    expect(timeLeft({ endsAt: new Date(now - 1000).toISOString() }, now)).toMatch(/^Ended /);
  });
  it('fills the bar up to full, never past it', () => {
    expect([share(0, 6), share(3, 6), share(9, 6), share(1, 0)]).toEqual([0, 0.5, 1, 0]);
  });
  it('works out the end as the database does: 7 days or a month on, the last day of a short month, or the day typed', () => {
    const at = (iso: string) => new Date(iso).getTime();
    expect(endFor('week', '2026-12-20T10:00:00.000Z', '', at('2026-12-20T10:00:00.000Z'))).toBe('2026-12-27T10:00:00.000Z');
    expect(endFor('month', '2026-12-20T10:00:00.000Z', '', at('2026-12-20T10:00:00.000Z'))).toBe('2027-01-20T10:00:00.000Z');
    expect(endFor('month', '2027-01-31T10:00:00.000Z', '', at('2027-01-31T10:00:00.000Z'))).toBe('2027-02-28T10:00:00.000Z');
    expect(endFor('date', 0, '2026-12-31')).toBe(endOfDay('2026-12-31'));
    expect(endFor('date', 0, '')).toBeNull();
  });
  it('starts a 7 day or 1 month target again by itself, from its first start, as the database does; a date target just ends', () => {
    const at = (iso: string) => new Date(iso).getTime();
    expect(roundOf('week', '2026-12-01T10:00:00.000Z', '2026-12-08T10:00:00.000Z', at('2026-12-20T09:00:00.000Z')))
      .toEqual({ startsAt: '2026-12-15T10:00:00.000Z', endsAt: '2026-12-22T10:00:00.000Z' });
    expect(roundOf('week', '2026-12-01T10:00:00.000Z', '2026-12-08T10:00:00.000Z', at('2026-12-05T09:00:00.000Z')).startsAt).toBe('2026-12-01T10:00:00.000Z');
    expect(roundOf('month', '2027-01-31T10:00:00.000Z', '2027-02-28T10:00:00.000Z', at('2027-03-05T00:00:00.000Z')))
      .toEqual({ startsAt: '2027-02-28T10:00:00.000Z', endsAt: '2027-03-31T10:00:00.000Z' });
    expect(roundOf('date', '2026-12-01T10:00:00.000Z', '2026-12-08T10:00:00.000Z', at('2026-12-20T09:00:00.000Z')).endsAt).toBe('2026-12-08T10:00:00.000Z');
    expect(endFor('week', '2026-12-01T10:00:00.000Z', '', at('2026-12-20T09:00:00.000Z'))).toBe('2026-12-22T10:00:00.000Z');
  });
});
