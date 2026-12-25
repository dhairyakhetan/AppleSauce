import { describe, expect, it } from 'vitest';
import { bankPaperToCard, readPapersForCards } from './my-paper-reads-cards';
import type { BankPaper } from './question-bank';

const paper = (id: string, over: Partial<BankPaper> = {}): BankPaper => ({
  id,
  school: 'La Martiniere for Boys',
  schoolRaw: null,
  isBoardPaper: false,
  hasSchool: true,
  year: '2024',
  exam: 'Pre-board',
  cls: '10',
  subject: 'Mathematics',
  board: 'ICSE',
  questionCount: 20,
  marks: 80,
  needsReview: false,
  allowedTimeMinutes: null,
  generalInstructions: null,
  incompleteNote: null,
  ...over,
});

describe('readPapersForCards', () => {
  it('keeps the newest-first order of the reads', () => {
    const out = readPapersForCards(
      [{ paperId: 'b', readAt: '2026-12-02' }, { paperId: 'a', readAt: '2026-12-01' }],
      [paper('a'), paper('b')],
    );
    expect(out.map((r) => r.paper.id)).toEqual(['b', 'a']);
    expect(out[0].read_at).toBe('2026-12-02');
  });

  it('leaves out a paper that is no longer listed', () => {
    const out = readPapersForCards(
      [{ paperId: 'gone', readAt: '2026-12-02' }, { paperId: 'a', readAt: '2026-12-01' }],
      [paper('a')],
    );
    expect(out.map((r) => r.paper.id)).toEqual(['a']);
  });

  it('draws a paper opened twice once', () => {
    const out = readPapersForCards(
      [{ paperId: 'a', readAt: '2026-12-02' }, { paperId: 'a', readAt: '2026-12-01' }],
      [paper('a')],
    );
    expect(out).toHaveLength(1);
  });

  it('stops at the limit', () => {
    const ids = Array.from({ length: 5 }, (_, i) => `p${i}`);
    const out = readPapersForCards(
      ids.map((id) => ({ paperId: id, readAt: '2026-12-01' })),
      ids.map((id) => paper(id)),
      3,
    );
    expect(out).toHaveLength(3);
  });
});

describe('bankPaperToCard', () => {
  it('fills the fields the card draws', () => {
    const c = bankPaperToCard(paper('a'));
    expect(c).toMatchObject({ id: 'a', subject: 'Mathematics', class: '10', board: 'ICSE', exam_type: 'Pre-board', year: 2024 });
    expect(c.title).toBe('Class 10 Mathematics');
  });

  it('gives an undated paper year 0, which the card never prints', () => {
    expect(bankPaperToCard(paper('a', { year: 'year-unknown' })).year).toBe(0);
    expect(bankPaperToCard(paper('a', { year: '' })).year).toBe(0);
  });
});
