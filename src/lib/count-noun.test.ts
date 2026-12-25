import { describe, expect, it } from 'vitest';
import { countNoun } from './count-noun';

describe('countNoun', () => {
  it('uses the singular for one', () => {
    expect(countNoun(1, 'question')).toBe('1 question');
    expect(countNoun(1, 'chapter')).toBe('1 chapter');
  });
  it('uses the plural for zero and many', () => {
    expect(countNoun(0, 'question')).toBe('0 questions');
    expect(countNoun(12, 'chapter')).toBe('12 chapters');
  });
  it('takes an irregular plural', () => {
    expect(countNoun(2, 'school match', 'schools match')).toBe('2 schools match');
  });
});
