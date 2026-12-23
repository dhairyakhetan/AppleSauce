import { describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));

import { filterSubmittedPapers } from './submitted-paper-filter';
import type { SubmittedPaper } from './submitted-papers';

const row = (o: Partial<SubmittedPaper>): SubmittedPaper => ({
  id: 'a', title: 'Class 10 Maths', school: 'Sample School', subject: 'Maths', class: '10',
  board: 'ICSE', exam_type: 'Prelims', year: 2024, created_at: '2026-01-01', ...o,
});
const none = { subjects: [], classes: [], boards: [], schools: [], years: [], freeText: '' };

describe('filterSubmittedPapers', () => {
  const rows = [row({ id: '1' }), row({ id: '2', subject: 'Physics', board: 'CBSE', year: 2023 })];

  it('returns everything with no filters', () => {
    expect(filterSubmittedPapers(rows, none)).toHaveLength(2);
  });
  it('matches subject, board and year, ignoring case', () => {
    expect(filterSubmittedPapers(rows, { ...none, subjects: ['physics'] }).map((p) => p.id)).toEqual(['2']);
    expect(filterSubmittedPapers(rows, { ...none, boards: ['icse'] }).map((p) => p.id)).toEqual(['1']);
    expect(filterSubmittedPapers(rows, { ...none, years: [2023] }).map((p) => p.id)).toEqual(['2']);
  });
  it('matches free text against title, school and subject', () => {
    expect(filterSubmittedPapers(rows, { ...none, freeText: 'sample' })).toHaveLength(2);
    expect(filterSubmittedPapers(rows, { ...none, freeText: 'zzqx' })).toHaveLength(0);
  });
});
