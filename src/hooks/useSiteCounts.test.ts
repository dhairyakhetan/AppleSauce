import { describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));

import { isMissingFunction, parseSiteCountsRow } from './useSiteCounts';

describe('parseSiteCountsRow', () => {
  it('reads teachers, papers and schools from the one row', () => {
    expect(parseSiteCountsRow([{ teachers: 147, papers: '1200', schools: 110 }])).toEqual({
      teachers: 147,
      papers: 1200,
      schools: 110,
    });
  });

  it('draws nothing for a missing or zero figure, never a zero', () => {
    expect(parseSiteCountsRow([{ teachers: 0, papers: null }])).toEqual({
      teachers: null,
      papers: null,
      schools: null,
    });
  });

  it('gives three nulls for an empty answer', () => {
    expect(parseSiteCountsRow([])).toEqual({ teachers: null, papers: null, schools: null });
    expect(parseSiteCountsRow(null)).toEqual({ teachers: null, papers: null, schools: null });
  });
});

describe('isMissingFunction', () => {
  it('is true only when the function is not there', () => {
    expect(isMissingFunction({ code: 'PGRST202', message: 'x' })).toBe(true);
    expect(isMissingFunction({ message: 'function public.site_counts() does not exist' })).toBe(true);
  });

  it('is false for a timeout or any other error, so the heavy path stays off', () => {
    expect(isMissingFunction({ code: '57014', message: 'canceling statement due to statement timeout' })).toBe(false);
    expect(isMissingFunction({ message: 'Failed to fetch' })).toBe(false);
    expect(isMissingFunction(null)).toBe(false);
  });
});
