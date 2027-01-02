import { describe, expect, it } from 'vitest';
import { isFutureDate } from './date-helpers';

describe('isFutureDate', () => {
  const today = new Date(2026, 11, 31, 9, 0);
  it('is true only after today', () => {
    expect(isFutureDate('15-03-2030', today)).toBe(true);
    expect(isFutureDate('01-01-2027', today)).toBe(true);
    expect(isFutureDate('31-12-2026', today)).toBe(false);
    expect(isFutureDate('15-03-2010', today)).toBe(false);
  });
  it('leaves a badly written date to the format check', () => {
    expect(isFutureDate('31-02-2030', today)).toBe(false);
    expect(isFutureDate('', today)).toBe(false);
  });
});
