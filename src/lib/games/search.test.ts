import { describe, expect, it } from 'vitest';
import { matchesSearch, type BankQuestion } from './rows';

const q = (over: Partial<BankQuestion> = {}): BankQuestion => ({
  id: 'CBSE10SCI01T01Q001', batch: 'b1', status: 'rejected', note: 'Write the formula too.', reviewedAt: null,
  chapter_id: 'CBSE10SCI01', topic_id: 'CBSE10SCI01T01', board: 'CBSE', class: 10, subject: 'Science', chapter_no: 1,
  chapter: 'Chemical Reactions', topic_no: 1, topic: 'Corrosion', question_no: 1, question: 'What is rust?', answer: 'Iron oxide',
  also: ['Fe2O3'], fill: null, wrong_options: ['Copper sulphate'], difficulty: null, line: 0, ...over,
});

describe('search on the Approved and Rejected tabs', () => {
  it('finds a word anywhere: question, answers, options, chapter, topic and the reason', () => {
    for (const w of ['rust', 'IRON', 'fe2o3', 'copper', 'chemical', 'corrosion', 'formula', 'chapter 1']) expect(matchesSearch(q(), w), w).toBe(true);
  });
  it('needs every word typed, in any order, and ignores case, accents and extra spaces', () => {
    expect(matchesSearch(q(), '  oxide   iron ')).toBe(true);
    expect(matchesSearch(q(), 'iron gold')).toBe(false);
    expect(matchesSearch(q({ question: 'What is a café?' }), 'cafe')).toBe(true);
  });
  it('an empty search shows everything', () => {
    expect(matchesSearch(q(), '   ')).toBe(true);
  });
});
