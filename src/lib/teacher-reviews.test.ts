import { describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));

import { readFileSync } from 'node:fs';
import { reviewAverage, reviewerFirstName, reviewTextsForMarkup, teacherReviewsKey } from './teacher-reviews';

const row = (comment: string, approved: boolean, created_at: string, rating: number | null = null) => ({ comment, approved, created_at, rating });

describe('reviewTextsForMarkup', () => {
  it('keeps approved reviews with words, newest first', () => {
    const texts = reviewTextsForMarkup([
      row('old one', true, '2026-01-01T00:00:00Z'),
      row('waiting', false, '2026-03-01T00:00:00Z'),
      row('   ', true, '2026-02-01T00:00:00Z'),
      row('new one', true, '2026-02-15T00:00:00Z'),
    ]);
    expect(texts).toEqual(['new one', 'old one']);
  });

  it('caps the list', () => {
    const many = Array.from({ length: 30 }, (_, i) => row(`r${i}`, true, `2026-01-${String(i + 1).padStart(2, '0')}T00:00:00Z`));
    expect(reviewTextsForMarkup(many, 20)).toHaveLength(20);
  });
});

describe('what a review shows about its writer', () => {
  it('is the first name only', () => {
    expect(reviewerFirstName('Asha Banerjee')).toBe('Asha');
    expect(reviewerFirstName('  Ritwik  Kumar Sen ')).toBe('Ritwik');
    expect(reviewerFirstName('   ')).toBeNull();
    expect(reviewerFirstName(null)).toBeNull();
  });

  it('no public page asks for the school of the person who wrote it', () => {
    for (const file of ['src/lib/teacher-reviews.ts', 'src/pages/Index.tsx', 'src/pages/TeacherDashboard.tsx']) {
      const asked = [...readFileSync(file, 'utf8').matchAll(/from\('public_profiles'\)\s*\.select\('([^']+)'/g)].map((m) => m[1]);
      expect(asked).toHaveLength(1);
      expect(asked[0]).not.toContain('school_college');
    }
  });
});

describe('reviewAverage', () => {
  it('needs three ratings before it shows an average', () => {
    expect(reviewAverage([row('a', true, 'x', 5), row('b', true, 'x', 4)])).toEqual({ rated: 2, average: null });
    expect(reviewAverage([row('a', true, 'x', 5), row('b', true, 'x', 4), row('c', true, 'x', 4)])).toEqual({ rated: 3, average: 4.3 });
  });

  it('ignores reviews with no stars', () => {
    expect(reviewAverage([row('a', true, 'x', null), row('b', true, 'x', 0)])).toEqual({ rated: 0, average: null });
  });
});

describe('teacherReviewsKey', () => {
  it('is the same key for the list and the page markup, and differs per person', () => {
    expect(teacherReviewsKey('t1', 'u1')).toEqual(teacherReviewsKey('t1', 'u1'));
    expect(teacherReviewsKey('t1', 'u1')).not.toEqual(teacherReviewsKey('t1', null));
  });
});
