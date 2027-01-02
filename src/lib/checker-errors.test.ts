import { describe, expect, it } from 'vitest';

import {
  checkerErrorAdvice,
  LOAD_FAILED_NOTE,
  LOAD_FAILED_TITLE,
  nextLoadProblem,
  PAPER_GONE_NOTE,
  PAPER_GONE_TITLE,
  requestSubjectsErrorMessage,
} from './checker-errors';
import { RequestTimeoutError, SLOW_ACTION_WORDS, SLOW_WORDS } from './checker-timeout';

describe('requestSubjectsErrorMessage', () => {
  it('shows the server\'s own sentence when a subject has no papers (tracker bug, 2 Nov 2026)', () => {
    const sentence = 'No papers in Typing. Subjects with papers: English, History, Economics';
    expect(requestSubjectsErrorMessage({ code: '22023', message: `  ${sentence}  ` })).toBe(sentence);
  });

  it('says plainly when the account is not a checker, without the code', () => {
    const m = requestSubjectsErrorMessage({ code: '42501', message: 'Not authorized' });
    expect(m).toMatch(/cannot check papers/);
    expect(m).not.toMatch(/42501/);
  });

  it('keeps the generic line for a network failure or an empty refusal', () => {
    for (const e of [{ code: '22023', message: '   ' }, null]) {
      expect(requestSubjectsErrorMessage(e)).toBe('Could not send that. Try again in a minute.');
    }
    expect(requestSubjectsErrorMessage(new TypeError('Failed to fetch'))).toBe(SLOW_ACTION_WORDS);
  });
});

describe('checkerErrorAdvice', () => {
  it('moves on when the lease ran out, instead of blaming the internet', () => {
    const a = checkerErrorAdvice({ code: '42501', message: 'This question is not currently assigned to you' });
    expect(a.moveOn).toBe(true);
    expect(a.message).not.toMatch(/internet/);
  });

  it('says plainly when the paper itself is no longer assigned (12 Oct 2026: admin self-assign was swept away)', () => {
    const a = checkerErrorAdvice({ code: '42501', message: 'This paper is not assigned to you' });
    expect(a.moveOn).toBe(true);
    expect(a.message).toMatch(/no longer assigned to you/);
    expect(a.message).not.toMatch(/internet|42501/);
  });

  it('moves on for a question sent to the HOD, gone, or on a paper not open for checking', () => {
    for (const message of [
      'This question was sent to the HOD',
      'Question not found',
      'This paper is not eligible for checking',
    ]) {
      expect(checkerErrorAdvice({ code: '42501', message }).moveOn, message).toBe(true);
    }
  });

  it('moves on when someone else changed the question (40001)', () => {
    expect(checkerErrorAdvice({ code: '40001', message: 'stale question text, reload and retry' }).moveOn).toBe(true);
  });

  it('a question that was already split stays on screen and does not blame someone else', () => {
    const a = checkerErrorAdvice({ code: '40001', message: 'This question already has an unapplied split pending; resolve it before splitting again' });
    expect(a.moveOn).toBe(false);
    expect(a.message).toMatch(/already split once/);
  });

  it('asking the HOD about an answered question says what to do, and does not blame someone else', () => {
    const a = checkerErrorAdvice({ code: '40001', message: 'This question was already answered, so it was not sent to the HOD.' });
    expect(a.moveOn).toBe(true);
    expect(a.message).toMatch(/not sent to the HOD.*press Undo, then Ask the HOD/);
  });

  it('explains a split point the server refused', () => {
    const a = checkerErrorAdvice({ code: 'P0001', message: 'Split point out of range' });
    expect(a.moveOn).toBe(false);
    expect(a.message).toMatch(/Tap inside the words/);
  });

  it('explains a refused blank pass', () => {
    const a = checkerErrorAdvice({ code: '22023', message: 'This question has no words; it cannot be passed' });
    expect(a.message).toMatch(/Ask the HOD/);
  });

  it('says it is taking longer for a slow or lost request, and never blames the internet', () => {
    for (const e of [new TypeError('Failed to fetch'), new RequestTimeoutError(), { code: '57014', message: 'canceling statement due to statement timeout' }]) {
      const a = checkerErrorAdvice(e);
      expect(a.moveOn).toBe(false);
      expect(a.message).toBe(SLOW_ACTION_WORDS);
      expect(a.message).not.toMatch(/internet|statement|57014/i);
    }
  });

  it('gives a calm line for any other unknown failure', () => {
    const a = checkerErrorAdvice({ code: 'XX000', message: 'relation "audit_questions" does not exist' });
    expect(a.moveOn).toBe(false);
    expect(a.message).toBe('That did not save this time. Try again in a minute.');
  });

  it('never shows a raw error, code or SQL text', () => {
    for (const e of [
      { code: '42501', message: 'Not authorized' },
      { code: 'XX000', message: 'relation "audit_questions" does not exist' },
      null,
      'boom',
    ]) {
      const m = checkerErrorAdvice(e).message;
      expect(m).not.toMatch(/42501|XX000|relation|audit_|null|boom/);
      expect(m).not.toMatch(/[–—]/);
    }
  });

  it('the load-failure note is the shared slow wording, not "check your internet"', () => {
    expect(LOAD_FAILED_NOTE).toBe(SLOW_WORDS);
    expect(LOAD_FAILED_NOTE).not.toMatch(/internet/i);
  });

  it('has load-failure copy with no dashes', () => {
    expect(`${LOAD_FAILED_TITLE} ${LOAD_FAILED_NOTE}`).not.toMatch(/[–—]/);
  });
});

describe('nextLoadProblem (a failed read of the next question)', () => {
  const notAssigned = { code: '42501', message: 'This paper is not assigned to you' };

  it('is not a problem when the paper was already finished: a closed paper refuses the next read, and the finished screen stays (Nov 2026: "asks me to sign in again after each paper")', () => {
    // The screen holds null = "Paper finished". Any activity on the live channel asks for the next
    // question again, and the paper, now closed, answers 42501 "not assigned to you".
    expect(nextLoadProblem(notAssigned, null)).toBe('none');
  });

  it('says the paper is gone when it was never loaded, or a question was still up', () => {
    expect(nextLoadProblem(notAssigned, undefined)).toBe('paper_gone');
    expect(nextLoadProblem(notAssigned, { id: 'q1' })).toBe('paper_gone');
  });

  it('keeps "sign in again" for a real refusal of the account, and the retry screen for the rest', () => {
    expect(nextLoadProblem({ code: '42501', message: 'Not authorized' }, undefined)).toBe('no_access');
    expect(nextLoadProblem(new TypeError('Failed to fetch'), undefined)).toBe('failed');
    expect(nextLoadProblem(new TypeError('Failed to fetch'), null)).toBe('failed');
  });

  it('is none when nothing failed', () => {
    expect(nextLoadProblem(null, undefined)).toBe('none');
  });

  it('has plain copy with no dashes and no sign-in wording', () => {
    expect(`${PAPER_GONE_TITLE} ${PAPER_GONE_NOTE}`).not.toMatch(/[–—]|sign in/i);
  });
});
