import { describe, expect, it } from 'vitest';
import { deriveExperienceYears } from '@/lib/experience-years';
import { startYearFromExperience, stepProblems } from '@/lib/join-apply-steps';
import { fillFilterStateDefaults, filterShikshaqRecords } from '@/lib/teacher-facet-match';

const thisYear = new Date().getFullYear();

describe('years of experience', () => {
  it('reads a start year, and a plain number of years saved by the old form', () => {
    expect(deriveExperienceYears(String(thisYear - 11))).toBe(11);
    expect(deriveExperienceYears('12')).toBe(12);
    expect(deriveExperienceYears(null)).toBeNull();
    expect(deriveExperienceYears('200')).toBeNull();
    expect(deriveExperienceYears(String(thisYear + 1))).toBeNull();
  });

  it('does not let "12" pass the 20+ years filter', () => {
    const rows = [{ Slug: 'a', 'Years they started teaching': '12' }, { Slug: 'b', 'Years they started teaching': '1990' }];
    const kept = filterShikshaqRecords(rows, fillFilterStateDefaults({ minExperience: '20' }));
    expect(kept.map((r) => r.Slug)).toEqual(['b']);
  });

  it('the form stores 12 years as the year they started, and keeps a year as typed', () => {
    expect(startYearFromExperience('12', 2026)).toBe('2014');
    expect(startYearFromExperience('2014', 2026)).toBe('2014');
    expect(startYearFromExperience('')).toBeNull();
  });
});

describe('teacher form checks', () => {
  const step1 = {
    name: 'Anjali Basu', email: 'anjali@example.com', sir_maam: "Ma'am", phone_number: '9830012345', subjects: '', school_boards_catered: '',
    classes_taught_for_backend: '', class_size: '', location_v2: '', students_home_areas: '', tutors_home_areas: '', mode_of_teaching: '', min_fees: '3500',
  };
  it('refuses a number that cannot be a mobile', () => {
    expect(stepProblems(0, step1)).toEqual([]);
    expect(stepProblems(0, { ...step1, phone_number: '0983001234' })).toEqual(['WhatsApp number must start with 6, 7, 8 or 9']);
  });
  it('refuses years that make no sense', () => {
    expect(stepProblems(0, { ...step1, years_started_teaching: '12' })).toEqual([]);
    expect(stepProblems(0, { ...step1, years_started_teaching: '200' })).toHaveLength(1);
  });
  it('asks about a highest fee below the lowest', () => {
    expect(stepProblems(3, { ...step1, max_fees: '3000' })).toHaveLength(1);
    expect(stepProblems(3, { ...step1, max_fees: '3500' })).toEqual([]);
    expect(stepProblems(3, { ...step1, max_fees: '' })).toEqual([]);
  });
});
