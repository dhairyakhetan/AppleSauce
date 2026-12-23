import { describe, expect, it } from 'vitest';
import { amountOf, dayOf, daysLeft, endFor, endOfDay, indiaDayOf, longDay, roundOf, shortDay, share, timeLeft } from './target';

describe("the team's target in words", () => {
  it('names the amount', () => {
    expect([amountOf(1, 'batches'), amountOf(6, 'batches'), amountOf(1, 'questions'), amountOf(40, 'questions')]).toEqual(['1 batch', '6 batches', '1 question', '40 questions']);
  });
  it('takes a typed day to its last moment in India (UTC+5:30), whatever the device clock says, and refuses what is not a date', () => {
    // 23:59:59.999 in India is 18:29:59.999 the same day in UTC: a fixed answer, not read off this machine's clock
    expect(endOfDay('2026-12-27')).toBe('2026-12-27T18:29:59.999Z');
    expect(endOfDay(' 2027-01-01 ')).toBe('2027-01-01T18:29:59.999Z');
    expect(endOfDay('2028-02-29')).toBe('2028-02-29T18:29:59.999Z');
    expect(indiaDayOf(endOfDay('2026-12-27')!)).toBe('2026-12-27');
    expect([endOfDay(''), endOfDay('27/12/2026'), endOfDay('2026-02-30'), endOfDay('2027-02-29')]).toEqual([null, null, null, null]);
  });
  it('reads a moment as its India day (one tick later is the next day there)', () => {
    expect(indiaDayOf('2026-12-27T18:29:59.999Z')).toBe('2026-12-27');
    expect(indiaDayOf('2026-12-27T18:30:00.000Z')).toBe('2026-12-28');
    expect(indiaDayOf('2026-12-27T00:00:00.000Z')).toBe('2026-12-27');
  });
  it('writes a date target in India time when asked', () => {
    expect(longDay('2026-12-27T18:29:59.999Z', true)).toBe('Sunday 27 December');
    expect(shortDay('2026-12-27T18:29:59.999Z', true)).toBe('Sun 27 Dec');
  });
  it('reads a device day as the device sees it', () => {
    expect(dayOf(new Date(2026, 11, 27, 23, 59).toISOString())).toBe('2026-12-27');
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
