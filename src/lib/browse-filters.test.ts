import { describe, expect, it } from 'vitest';

import type { FilterState } from '@/components/FilterPanel';
import {
  anyFilterOn,
  EMPTY_FILTERS,
  extractTextFilters,
  filtersEqual,
  filtersToParams,
  leftoverQueryText,
  mergeTextAndPicked,
  parseFilterParams,
  picksBeyondText,
  resolveTeacherRequest,
  textHasFilters,
} from '@/lib/browse-filters';

const subjects = [
  { name: 'Maths', slug: 'maths' },
  { name: 'Physics', slug: 'physics' },
];
const sp = (q: string) => new URLSearchParams(q);
const f = (o: Partial<FilterState>): FilterState => ({ ...EMPTY_FILTERS, ...o });

describe('mergeTextAndPicked: picks and text together', () => {
  it('uses what the text says for a group nobody picked in', () => {
    const m = mergeTextAndPicked({ subjects: ['Maths'] }, f({ areas: ['Howrah'] }));
    expect(m.subjects).toEqual(['Maths']);
    expect(m.areas).toEqual(['Howrah']);
  });

  it('a pick in a group beats the text for that group only', () => {
    const m = mergeTextAndPicked({ subjects: ['Maths'], classes: ['10'] }, f({ subjects: ['Physics'] }));
    expect(m.subjects).toEqual(['Physics']);
    expect(m.classes).toEqual(['10']);
  });

  it('works for fees and experience too', () => {
    const m = mergeTextAndPicked({ maxFees: 3000, minExperience: '5' }, f({ maxFees: 2000 }));
    expect(m.maxFees).toBe(2000);
    expect(m.minExperience).toBe('5');
    expect(m.minFees).toBeNull();
  });

  it('does not hand back the arrays it was given', () => {
    const picked = f({ boards: ['ICSE'] });
    const m = mergeTextAndPicked({}, picked);
    m.boards.push('CBSE');
    expect(picked.boards).toEqual(['ICSE']);
  });
});

describe('the address and the filters round-trip', () => {
  it('parses what it writes', () => {
    const filters = f({ subjects: ['Maths', 'Physics'], classes: ['10'], minFees: 1000, maxFees: 5000, minExperience: '5', schools: ['La Martiniere'] });
    const out = filtersToParams(sp('q=hello&sort=name'), filters);
    expect(out.get('q')).toBe('hello');
    expect(out.get('sort')).toBe('name');
    expect(parseFilterParams(out)).toEqual(filters);
  });

  it('removes a filter key once its group is empty', () => {
    const out = filtersToParams(sp('filter_subjects=Maths&filter_minFees=100'), EMPTY_FILTERS);
    expect(out.toString()).toBe('');
  });

  it('a fee that is not a number reads as unset, not NaN', () => {
    expect(parseFilterParams(sp('filter_minFees=abc')).minFees).toBeNull();
  });

  it('filtersEqual ignores the order of values', () => {
    expect(filtersEqual(f({ subjects: ['a', 'b'] }), f({ subjects: ['b', 'a'] }))).toBe(true);
    expect(filtersEqual(f({ subjects: ['a'] }), f({ subjects: ['b'] }))).toBe(false);
    expect(filtersEqual(f({ schools: ['x'] }), f({}))).toBe(false);
  });
});

describe('resolveTeacherRequest', () => {
  it('without text, the effective filters are the picked ones', () => {
    const r = resolveTeacherRequest(sp('filter_subjects=Maths&filter_areas=Howrah'), subjects);
    expect(r.effective.subjects).toEqual(['Maths']);
    expect(r.effective.areas).toEqual(['Howrah']);
    expect(r.hasQuery).toBe(false);
    expect(r.hasEffective).toBe(true);
  });

  it('with text, picked chips are kept and the text fills the other groups', () => {
    const r = resolveTeacherRequest(sp('q=maths&filter_areas=Howrah'), subjects);
    expect(r.effective.areas).toEqual(['Howrah']);
    expect(r.effective.subjects).toEqual(['Maths']);
  });

  it('a picked group wins over the text for that group', () => {
    const r = resolveTeacherRequest(sp('q=maths&filter_subjects=Physics'), subjects);
    expect(r.effective.subjects).toEqual(['Physics']);
  });

  it('the subject and class quick-picks count as picks', () => {
    const r = resolveTeacherRequest(sp('subject=physics&class=9&q=maths'), subjects);
    expect(r.effective.subjects).toEqual(['Physics']);
    expect(r.effective.classes).toEqual(['9']);
    expect(r.hasPicked).toBe(true);
  });

  it('waits for the subject list when a subject slug cannot be named yet', () => {
    expect(resolveTeacherRequest(sp('subject=maths'), []).waitingForSubjects).toBe(true);
    expect(resolveTeacherRequest(sp('subject=maths'), subjects).waitingForSubjects).toBe(false);
    expect(resolveTeacherRequest(sp('subject=all'), []).waitingForSubjects).toBe(false);
  });

  it('"neet" and "ap" are subjects, not names', () => {
    expect(extractTextFilters('neet', subjects).subjects).toContain('NEET');
    expect(extractTextFilters('ap', subjects).subjects).toContain('AP');
  });

  it('text under three letters is not a name search, under two is not read at all', () => {
    expect(resolveTeacherRequest(sp('q=ab'), subjects).isNameSearch).toBe(false);
    expect(resolveTeacherRequest(sp('q=ab'), subjects).hasQuery).toBe(true);
    expect(resolveTeacherRequest(sp('q=a'), subjects).hasQuery).toBe(false);
    expect(textHasFilters(extractTextFilters('a', subjects))).toBe(false);
  });
});

describe('picksBeyondText', () => {
  it('leaves out a filter the page read in the typed words, and keeps a real choice', () => {
    const text = { subjects: ['Sanskrit'] };
    expect(anyFilterOn(picksBeyondText(text, parseFilterParams(sp('filter_subjects=Sanskrit'))))).toBe(false);
    expect(picksBeyondText(text, parseFilterParams(sp('filter_subjects=Sanskrit&filter_classes=9'))).classes).toEqual(['9']);
    expect(picksBeyondText(text, parseFilterParams(sp('filter_subjects=English'))).subjects).toEqual(['English']);
  });
});

describe('the request key: the same ask is the same key', () => {
  const key = (q: string, list = subjects) => resolveTeacherRequest(sp(q), list).key;

  it('ignores the sort, the order of values and unrelated address keys', () => {
    expect(key('filter_subjects=Maths')).toBe(key('filter_subjects=Maths&sort=name'));
    expect(key('filter_subjects=Maths,Physics')).toBe(key('filter_subjects=Physics,Maths'));
    expect(key('filter_subjects=Maths')).toBe(key('utm_source=x&filter_subjects=Maths'));
  });

  it('the subject page asking for Maths by its slug and by its filter is one request once the list is in', () => {
    expect(key('subject=maths')).toBe(key('filter_subjects=Maths'));
  });

  it('the subject list arriving does not change a request that never used it', () => {
    expect(key('filter_subjects=Maths', [])).toBe(key('filter_subjects=Maths', subjects));
  });

  it('different filters, or different search text, are different requests', () => {
    expect(key('filter_subjects=Maths')).not.toBe(key('filter_subjects=Physics'));
    expect(key('q=neeta')).not.toBe(key('q=neeta2'));
    expect(key('filter_areas=Howrah')).not.toBe(key('q=neeta&filter_areas=Howrah'));
  });

  it('text read against the subject list is asked again when the list arrives', () => {
    expect(key('q=maths', [])).not.toBe(key('q=maths', subjects));
  });
});

describe('leftoverQueryText: words that became filters do not stay behind', () => {
  const all = [...subjects, { name: 'English', slug: 'english' }, { name: 'Science', slug: 'science' }, { name: 'Commerce', slug: 'commerce' }];
  const rest = (q: string) => leftoverQueryText(q, extractTextFilters(q, all), all);

  it.each([
    'online maths',
    'offline classes',
    'solo maths',
    'group maths',
    '2nd language',
    'third language tutor',
    'competitive exams',
    'humanities',
    'literature',
    'science class 8',
    'commerce',
    'sst',
    'maths coaching classes',
    'phyics online',
  ])('"%s" leaves nothing that would hand the chip straight back', (q) => {
    expect(textHasFilters(extractTextFilters(rest(q), all))).toBe(false);
    expect(rest(q)).toBe('');
  });

  it("keeps a teacher's name", () => {
    expect(rest('online maths sharma')).toBe('sharma');
    expect(rest('Aparna Sen 2nd language')).toBe('aparna sen');
    // The words only go when the text really was read as filters.
    expect(leftoverQueryText('groupta', {}, all)).toBe('groupta');
  });
});
