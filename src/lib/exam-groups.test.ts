import { describe, expect, it } from 'vitest';
import { EXAM_GROUPS, examGroup, examMatches } from './exam-groups';

describe('exam names on papers', () => {
  it.each([
    ['Half Yearly Examination', 'Half-yearly Examination'],
    ['Half-yearly Examination', 'Half-yearly Examination'],
    ['HALF-YEARLY EXAMINATION', 'Half-yearly Examination'],
    ['Pre-board Examination', 'Pre-board Examination'],
    ['PREBOARD EXAMINATION', 'Pre-board Examination'],
    ['PRE BOARD- II EXAMINATION', 'Pre-board Examination'],
    ['PRE-ISC EXAMINATION', 'Pre-board Examination'],
    ['Rehearsal Examination', 'Pre-board Examination'],
    ['Selection Examination', 'Pre-board Examination'],
    ['Prelims', 'Pre-board Examination'],
    ['Board Examination', 'Board Examination'],
    ['ANNUAL EXAMINATION', 'Annual Examination'],
    ['FINAL TERM EXAMINATION', 'Annual Examination'],
    ['PERIODIC TEST - I', 'Unit Test'],
    ['ASSESSMENT II', 'Unit Test'],
    ['Sample paper', 'Sample Paper'],
    ['Specimen', 'Sample Paper'],
    ['Unknown', null],
    ['chapterwise', null],
    ['FIRST TERM EXAMINATION', null],
    [null, null],
  ])('%s goes to %s', (exam, group) => {
    expect(examGroup(exam)).toBe(group);
  });

  it('each choice stands for itself', () => {
    for (const g of EXAM_GROUPS) expect(examGroup(g)).toBe(g);
  });

  it('one choice finds every spelling, and an old link still works', () => {
    expect(examMatches(['Half-yearly Examination'], 'HALF YEARLY EXAMINATION')).toBe(true);
    expect(examMatches(['Half-Yearly'], 'Half-yearly Examination')).toBe(true);
    expect(examMatches(['Board Examination'], 'Pre-board Examination')).toBe(false);
    expect(examMatches(['Board Examination'], 'Unknown')).toBe(false);
    expect(examMatches([], 'Unknown')).toBe(true);
  });
});
