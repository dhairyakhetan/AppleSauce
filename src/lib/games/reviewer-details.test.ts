import { afterEach, describe, expect, it, vi } from 'vitest';
import { boardsOf, detailsProblem, gradesOf, readDetails, saveDetails, subjectsOf } from './reviewer-details';

const store = new Map<string, string>();
const stub = () => vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
afterEach(() => { store.clear(); vi.unstubAllGlobals(); });

describe('the details Get questions works from', () => {
  it('are kept for next time, and nothing saved means none', () => {
    stub();
    expect(readDetails()).toBeNull();
    saveDetails({ board: 'CBSE', grade: 10, subjects: ['Science'] });
    expect(readDetails()).toEqual({ board: 'CBSE', grade: 10, subjects: ['Science'] });
  });

  it('a value that is not usable is treated as none, and a browser without storage does not break it', () => {
    stub();
    for (const bad of ['{', '"x"', '{"board":"","grade":10}', '{"board":"CBSE","grade":13}', '{"board":"CBSE","grade":"10"}']) { store.set('games.reviewerDetails', bad); expect(readDetails(), bad).toBeNull(); }
    store.set('games.reviewerDetails', '{"board":"CBSE","grade":9,"subjects":["Maths",3]}');
    expect(readDetails()).toEqual({ board: 'CBSE', grade: 9, subjects: ['Maths'] });
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    expect(readDetails()).toBeNull();
    expect(() => saveDetails({ board: 'CBSE', grade: 9, subjects: [] })).not.toThrow();
  });

  it('asks for what is missing in plain words', () => {
    expect(detailsProblem('', 10)).toBe('Pick your board.');
    expect(detailsProblem('CBSE', null)).toBe('Pick your grade.');
    expect(detailsProblem('CBSE', 13)).toBe('Pick your grade.');
    expect(detailsProblem('CBSE', 10)).toBeNull();
  });

  it('offers the boards, the grades a board has, and the subjects at or below a grade', () => {
    const list = [
      { board: 'ICSE', class: 8, subject: 'English' }, { board: 'CBSE', class: 10, subject: 'Science' },
      { board: 'CBSE', class: 8, subject: 'Maths' }, { board: 'CBSE', class: 12, subject: 'Physics' },
    ];
    expect(boardsOf(list)).toEqual(['CBSE', 'ICSE']);
    expect(gradesOf(list, 'CBSE')).toEqual([8, 10, 12]);
    expect(subjectsOf(list, 'CBSE', 10)).toEqual(['Maths', 'Science']);
    expect(subjectsOf(list, 'CBSE', 12)).toEqual(['Maths', 'Physics', 'Science']);
  });
});
