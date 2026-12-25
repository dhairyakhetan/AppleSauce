import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ACTIVITY_EVENTS, holdLost, unsavedMessage, unsavedWords } from './unsaved';

const none = { editing: null, draft: null, why: null, reason: '' };
const edit = (text: string, start = 'Q: What?\nA: Rust') => ({ editing: 'q1', draft: { id: 'q1', start, text }, why: null, reason: '' });

describe('words typed on Approve that a batch going back would take away', () => {
  it('keeps the words of an open Edit box when its question has left the page', () => {
    const got = unsavedWords(edit('Q: What?\nA: Rusting'), new Set(['q2', 'q3']));
    expect(got).toEqual({ kind: 'edit', text: 'Q: What?\nA: Rusting' });
  });

  it('keeps nothing while the question is still on the page, or when nothing was changed', () => {
    expect(unsavedWords(edit('Q: What?\nA: Rusting'), new Set(['q1']))).toBeNull();
    expect(unsavedWords(edit('Q: What?\nA: Rust'), new Set())).toBeNull();
    expect(unsavedWords(edit('  Q: What?\nA: Rust  \n'), new Set())).toBeNull(); // only spaces added
    expect(unsavedWords(none, new Set())).toBeNull();
  });

  it('does not take another question\'s words for the open one', () => {
    const open = { editing: 'q1', draft: { id: 'q9', start: 'a', text: 'b' }, why: null, reason: '' };
    expect(unsavedWords(open, new Set())).toBeNull();
  });

  it('keeps a typed reason when every question it was for has left the page, and not when one is still there', () => {
    const open = { editing: null, draft: null, why: { ids: ['q1', 'q2'] }, reason: 'The answer should be Rusting.' };
    expect(unsavedWords(open, new Set())).toEqual({ kind: 'reason', text: 'The answer should be Rusting.' });
    expect(unsavedWords(open, new Set(['q2']))).toBeNull();
    expect(unsavedWords({ ...open, reason: '   ' }, new Set())).toBeNull();
    expect(unsavedWords({ ...open, why: null }, new Set())).toBeNull();
  });

  it('says plainly what happened and what to do', () => {
    const m = unsavedMessage({ kind: 'edit', text: 'x' });
    expect(m).toMatch(/batch went back/);
    expect(m).toMatch(/copy them/);
    expect(m).toMatch(/Get questions/);
    expect(unsavedMessage({ kind: 'reason', text: 'x' })).toMatch(/reason for rejecting/);
    expect(m + unsavedMessage({ kind: 'reason', text: 'x' })).not.toMatch(/[\u2013\u2014]/);
  });
});

describe('a hold the database says is gone', () => {
  it('is recognised from what Edit and Approve are told', () => {
    expect(holdLost('This question is not waiting in a batch you were given. Press Get questions.')).toBe(true);
    expect(holdLost('Some of these questions are not in a batch you were given. Press Get questions.')).toBe(true);
    expect(holdLost('This chapter already has that question, waiting or approved.')).toBe(false);
    expect(holdLost('Only people on the games team can approve questions.')).toBe(false);
  });
});

describe('what counts as being on the page', () => {
  it('includes typing, even from a keyboard that only fires input events', () => {
    expect(ACTIVITY_EVENTS).toEqual(expect.arrayContaining(['keydown', 'input', 'pointerdown', 'scroll', 'touchstart']));
  });

  it('is what the page listens to, and the page keeps the words when a batch goes back', () => {
    const src = readFileSync(new URL('../../components/games/ApproveQuestions.tsx', import.meta.url), 'utf8');
    expect(src).toContain('ACTIVITY_EVENTS');
    expect(src).toMatch(/unsavedWords\(/);
    expect(src).toMatch(/holdLost\(/);
    expect(src).toContain('Copy my words');
  });
});
