import { describe, expect, it } from 'vitest';

import { filterSubmittedPapers, subjectPromoCounts } from '@/lib/browse-papers';
import type { SubmittedPaper } from '@/lib/submitted-papers';

const row = (o: Partial<SubmittedPaper>): SubmittedPaper => ({
  id: 'p', title: 't', school: 'S', subject: 'Maths', class: '10', board: 'ICSE', exam_type: 'Final', year: 2024, created_at: '2026-01-01', ...o,
});
const none = { subjects: [], classes: [], boards: [], schools: [], examTypes: [] };

describe('filterSubmittedPapers', () => {
  const rows = [
    row({ id: 'a', year: 2022, school: 'B' }),
    row({ id: 'b', year: 2024, school: 'B' }),
    row({ id: 'c', year: 2024, school: 'A', subject: 'Physics', board: 'CBSE' }),
  ];

  it('no filter keeps all, newest year first then by school', () => {
    expect(filterSubmittedPapers(rows, none).map((p) => p.id)).toEqual(['c', 'b', 'a']);
  });

  it('each facet narrows, and several values in one facet are alternatives', () => {
    expect(filterSubmittedPapers(rows, { ...none, subjects: ['Physics'] }).map((p) => p.id)).toEqual(['c']);
    expect(filterSubmittedPapers(rows, { ...none, boards: ['CBSE', 'ICSE'] })).toHaveLength(3);
    expect(filterSubmittedPapers(rows, { ...none, subjects: ['Maths'], boards: ['CBSE'] })).toHaveLength(0);
  });

  it('matches exactly, as the database equality did', () => {
    expect(filterSubmittedPapers(rows, { ...none, subjects: ['maths'] })).toHaveLength(0);
  });

  it('does not change the list it was given', () => {
    const copy = [...rows];
    filterSubmittedPapers(rows, none);
    expect(rows).toEqual(copy);
  });
});

describe('subjectPromoCounts', () => {
  const bank = [
    { subject: 'Mathematics', school: 'X', hasSchool: true, needsReview: false },
    { subject: 'Mathematics', school: 'Y', hasSchool: true, needsReview: true },
    { subject: 'Mathematics', school: 'Z', hasSchool: false, needsReview: false },
  ];

  it('counts only papers a reader can open, never the coming soon ones', () => {
    expect(subjectPromoCounts('Maths', [], bank)).toEqual({ count: 2, schools: 1 });
  });

  it('adds submitted papers whose subject contains the label in any case', () => {
    expect(subjectPromoCounts('Maths', [{ subject: 'maths ', school: 'P' }], bank)).toEqual({ count: 3, schools: 2 });
  });

  it('is null, not zero, when nothing matches', () => {
    expect(subjectPromoCounts('Bengali', [], bank)).toBeNull();
  });
});
