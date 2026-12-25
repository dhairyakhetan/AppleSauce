import { describe, expect, it } from 'vitest';
import { EMPTY_SUBMIT_FORM, isBlankForm, parseSubmitDraft } from './submit-paper-draft';

describe('submit-a-paper draft', () => {
  it('sees a blank form as blank, and a typed one as not', () => {
    expect(isBlankForm(EMPTY_SUBMIT_FORM)).toBe(true);
    expect(isBlankForm({ ...EMPTY_SUBMIT_FORM, school: '  ' })).toBe(true);
    expect(isBlankForm({ ...EMPTY_SUBMIT_FORM, school: 'Birla High' })).toBe(false);
  });

  it('restores what was saved', () => {
    const raw = JSON.stringify({ ...EMPTY_SUBMIT_FORM, school: 'Birla High', subject: 'Maths' });
    expect(parseSubmitDraft(raw)).toEqual({ ...EMPTY_SUBMIT_FORM, school: 'Birla High', subject: 'Maths' });
  });

  it('gives nothing for empty, broken or blank saves', () => {
    expect(parseSubmitDraft(null)).toBeNull();
    expect(parseSubmitDraft('')).toBeNull();
    expect(parseSubmitDraft('{not json')).toBeNull();
    expect(parseSubmitDraft('[]')).toBeNull();
    expect(parseSubmitDraft(JSON.stringify(EMPTY_SUBMIT_FORM))).toBeNull();
  });

  it('ignores fields of the wrong type and keeps the rest', () => {
    const out = parseSubmitDraft(JSON.stringify({ school: 'Birla High', year: 2024, extra: 'x' }));
    expect(out).toEqual({ ...EMPTY_SUBMIT_FORM, school: 'Birla High' });
  });
});
