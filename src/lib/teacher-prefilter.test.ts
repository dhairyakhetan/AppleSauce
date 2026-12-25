import { describe, expect, it } from 'vitest';

import type { FilterState } from '@/components/FilterPanel';
import { applyServerPrefilters, escOrValue, orColumn, orIlike, prefilterOrStrings } from '@/lib/teacher-prefilter';

const none: FilterState = {
  subjects: [], classes: [], boards: [], classSize: [], areas: [], modeOfTeaching: [], placeOfTeaching: [],
  minFees: null, maxFees: null, minExperience: null, schools: [], examTypes: [],
};

describe('.or() column names', () => {
  it('quotes a name with brackets, a slash or a space, and leaves a plain word alone', () => {
    expect(orColumn('Class Size (Group/ Solo)')).toBe('"Class Size (Group/ Solo)"');
    expect(orColumn('Min Fees')).toBe('"Min Fees"');
    expect(orColumn('Area')).toBe('Area');
    expect(orColumn('Subjects')).toBe('Subjects');
  });

  it('builds the class size condition the live database accepts', () => {
    expect(orIlike('Class Size (Group/ Solo)', ['Solo'])).toBe('"Class Size (Group/ Solo)".ilike.%Solo%');
  });

  it('every column that needs quotes is quoted in every string the filters can build', () => {
    const all: FilterState = {
      ...none,
      subjects: ['Maths'], classes: ['10'], boards: ['ICSE'], classSize: ['Solo', 'Group'], areas: ['Salt Lake'],
      modeOfTeaching: ['Online'], placeOfTeaching: ['Home'], minFees: 1000, maxFees: 5000,
    };
    const strings = prefilterOrStrings(all);
    expect(strings).toHaveLength(9);
    for (const s of strings) {
      // Every "column.operator." must have a column that is either a bare word or quoted.
      for (const m of s.matchAll(/(^|,)(.*?)\.(ilike|lte|gte|is)\./g)) {
        const col = m[2];
        expect(col, s).toMatch(/^([A-Za-z_][A-Za-z0-9_]*|"[^"]+")$/);
      }
    }
  });

  it('quotes both fee conditions', () => {
    expect(prefilterOrStrings({ ...none, maxFees: 4000 })).toEqual(['"Min Fees".lte.4000,"Min Fees".is.null']);
    expect(prefilterOrStrings({ ...none, minFees: 2000 })).toEqual(['"Max Fees".gte.2000,"Max Fees".is.null']);
  });

  it('leaves a fee that is not a number out of the request', () => {
    expect(prefilterOrStrings({ ...none, maxFees: NaN })).toEqual([]);
  });
});

describe('values', () => {
  it('strips the characters that mean something inside .or()', () => {
    expect(escOrValue('a%b_c,d(e)f')).toBe('abcdef');
  });

  it('widens the subject aliases that share no substring', () => {
    expect(prefilterOrStrings({ ...none, subjects: ['Accountancy'] })).toEqual(['Subjects.ilike.%Accountancy%,Subjects.ilike.%Accounts%']);
    expect(prefilterOrStrings({ ...none, subjects: ['Social Studies'] })[0]).toContain('Geography');
  });

  it('searches both class columns', () => {
    expect(prefilterOrStrings({ ...none, classes: ['10'] })).toEqual([
      '"Classes Taught for Backend".ilike.%10%,"Classes Taught".ilike.%10%',
    ]);
  });
});

describe('applyServerPrefilters', () => {
  it('adds one .or() per active group, in order', () => {
    const seen: string[] = [];
    const q = { or(s: string) { seen.push(s); return q; } };
    applyServerPrefilters(q, { ...none, areas: ['Howrah'], boards: ['CBSE'] });
    expect(seen).toEqual(['"School Boards Catered".ilike.%CBSE%', 'Area.ilike.%Howrah%']);
  });
});
