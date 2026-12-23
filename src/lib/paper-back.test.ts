import { describe, expect, it } from 'vitest';
import { paperBackState, readPaperBackFrom } from './paper-back';

describe('paper back state', () => {
  it('carries the path and the filters', () => {
    expect(paperBackState({ pathname: '/past-papers/results', search: '?filter_subjects=Maths' })).toEqual({
      from: '/past-papers/results?filter_subjects=Maths',
    });
    expect(paperBackState({ pathname: '/past-papers' })).toEqual({ from: '/past-papers' });
  });

  it('reads it back, and only our own paths', () => {
    expect(readPaperBackFrom({ from: '/past-papers/results?q=x' })).toBe('/past-papers/results?q=x');
    expect(readPaperBackFrom({ from: 'https://elsewhere.example' })).toBeNull();
    expect(readPaperBackFrom({ from: '//elsewhere.example' })).toBeNull();
    expect(readPaperBackFrom(null)).toBeNull();
    expect(readPaperBackFrom(undefined)).toBeNull();
    expect(readPaperBackFrom({ from: 5 })).toBeNull();
  });
});
