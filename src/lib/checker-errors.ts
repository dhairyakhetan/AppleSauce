/**
 * What a paper checker is told when a save fails, and whether the page
 * should move on to the next question.
 *
 * Every failure used to blame the internet (now plain "taking longer" wording
 * from checker-timeout.ts). That was wrong for the commonest real failure: the question's
 * 10-minute lease ran out while a student read a long passage, the server
 * refused with 42501 "not currently assigned to you", and "try again" failed
 * the same way forever. Pure, so it is tested without a login.
 */

import { isSlowError, SLOW_ACTION_WORDS, SLOW_WORDS } from '@/lib/checker-timeout';

export interface CheckerErrorAdvice {
  message: string;
  /** Move on: this question can no longer be saved from this screen. */
  moveOn: boolean;
}

function parts(err: unknown): { code: string; text: string } {
  if (!err || typeof err !== 'object') return { code: '', text: String(err ?? '') };
  const e = err as { code?: unknown; message?: unknown; details?: unknown };
  return {
    code: typeof e.code === 'string' ? e.code : '',
    text: [e.message, e.details].filter((v) => typeof v === 'string').join(' '),
  };
}

export function checkerErrorAdvice(err: unknown): CheckerErrorAdvice {
  const { code, text } = parts(err);
  if (/not currently assigned/i.test(text) || /not routed to the paper checker/i.test(text)) {
    return {
      message: 'This question was open too long, or someone else took it, so it was not saved. Here is the next one, or this one again.',
      moveOn: true,
    };
  }
  if (/paper is not assigned to you/i.test(text)) {
    return {
      message: 'This paper is no longer assigned to you, so that answer was not saved. Ask your HOD to give it back, or pick another paper.',
      moveOn: true,
    };
  }
  // A paper put on hold (wrong PDF flagged) takes no more answers, even for a question
  // that was already open. Nothing is lost: earlier answers stay saved.
  if (/put on hold/i.test(text)) {
    return {
      message: 'This paper was put on hold by your HOD, so that answer was not saved. Your earlier answers on it are kept. Pick another paper for now.',
      moveOn: true,
    };
  }
  // Asked the HOD about a question that was answered in the meantime, usually by themselves in another tab.
  if (/already answered/i.test(text)) {
    return {
      message: 'This question was already answered, so it was not sent to the HOD. If that answer is wrong, press Undo, then Ask the HOD.',
      moveOn: true,
    };
  }
  // Every other refusal the server raises for a question (sent to the HOD,
  // question gone, paper not open for checking): retrying cannot change it, and
  // before this it was retried every 8 s while the screen sat on a skeleton.
  if (/sent to the HOD|question not found|not eligible for checking/i.test(text)) {
    return {
      message: 'This question can no longer be checked from your screen (it moved on), so it was not saved. Here is the next one.',
      moveOn: true,
    };
  }
  // Nobody else changed anything here: this question already has a split of its own waiting.
  if (/unapplied split/i.test(text)) {
    return {
      message: 'This question was already split once, so it was not split again. Press Ask the HOD and say where it should be split.',
      moveOn: false,
    };
  }
  if (code === '40001' || /stale question text/i.test(text)) {
    return {
      // After a stale save the lease is still this checker's, so the server
      // usually hands back the SAME question as it is now; "the next one"
      // alone read as if the question had been lost.
      message:
        'Someone else changed this question while you had it open, so nothing was saved. Here it is as it is now, or the next one.',
      moveOn: true,
    };
  }
  if (/changing options is not switched on/i.test(text)) {
    return { message: 'The options cannot be changed here. Press Ask the HOD and say what is wrong. Your typing is kept.', moveOn: false };
  }
  if (/emptying a box is not switched on/i.test(text)) {
    return {
      message: 'An emptied number or marks box cannot be saved yet, so nothing was saved. Press Ask the HOD and say what should not be there.',
      moveOn: false,
    };
  }
  if (/typo corrections are not switched on/i.test(text)) {
    return {
      message: 'A typo in the printed paper cannot be corrected here. Fix only reading mistakes, or press Ask the HOD.',
      moveOn: false,
    };
  }
  if (/printed typo fix must change the words/i.test(text)) {
    return { message: 'Change the words to correct the typo, or untick the typo box.', moveOn: false };
  }
  if (/has no words|empty question/i.test(text)) {
    return { message: "This question has no words, so it cannot be marked as right. Press Ask the HOD.", moveOn: false };
  }
  if (/split point out of range/i.test(text)) {
    return { message: 'Tap inside the words, between the two questions, then press Split here.', moveOn: false };
  }
  if (code === '42501' || /not authorized/i.test(text)) {
    return {
      message: 'Your account cannot check papers right now. Sign in again, or ask an admin.',
      moveOn: false,
    };
  }
  // The server's own plain sentence for a refusal it raised on purpose (for example "Say what is wrong in 500 characters or
  // fewer"): shown as it is, instead of "try again", which could never work (audit CK-14, 27 Nov 2026).
  if (code === '22023' && text.trim() !== '' && text.trim().length <= 300) {
    return { message: text.trim(), moveOn: false };
  }
  // A slow or hung request and any other unknown failure: never blame the internet, never show raw text.
  return { message: isSlowError(err) ? SLOW_ACTION_WORDS : 'That did not save this time. Try again in a minute.', moveOn: false };
}

export interface LoadFailure {
  title: string;
  /** One plain sentence. */
  note: string;
  /** Try again could work. False: the paper (or the account) is not available, so only a way out is offered. */
  canRetry: boolean;
}

/**
 * What a failed read of My papers, or of one paper's questions, says (audit CK-15, 27 Nov 2026). Every failure used to
 * read "This is taking longer than it should" with a Try again button, which never works for a paper that went back to
 * the pool: the server refuses it with 42501.
 */
export function listLoadFailure(err: unknown, what: 'list' | 'paper'): LoadFailure {
  const { code, text } = parts(err);
  if (code === '42501' || /not authorized|not assigned to you/i.test(text)) {
    return what === 'paper'
      ? {
          title: 'This paper is not on your list any more',
          note: 'You may have finished it, or it went back to the pool. Your earlier answers are kept. Pick another paper from your list.',
          canRetry: false,
        }
      : {
          title: 'Your account cannot check papers right now',
          note: 'Sign in again, or ask an admin or your HOD.',
          canRetry: false,
        };
  }
  return {
    title: what === 'paper' ? 'Could not load this paper' : 'Could not load your papers',
    note: SLOW_WORDS,
    canRetry: true,
  };
}

/** The message when the next question could not be fetched at all. Before,
 *  a failed fetch fell through to "All done for now", which told a checker
 *  the queue was empty when it was not. */
export const LOAD_FAILED_TITLE = 'Could not load the next question';
export const LOAD_FAILED_NOTE = SLOW_WORDS;

export type NextLoadProblem = 'none' | 'paper_gone' | 'no_access' | 'failed';

/** What a failed read of the next question means for the screen. `held` is the
 *  last answer the screen has: undefined = none yet, null = "Paper finished".
 *
 *  A paper that closed behind the verifier (they finished it, or it went back
 *  to the pool) answers 42501 "This paper is not assigned to you". That is not
 *  a sign-in problem, and the live channel asks for the next question again on
 *  any activity, so right after the last answer of a paper the finished screen
 *  was replaced by "Sign in again" (Nov 2026). Once the screen already says the
 *  paper is finished, that refusal changes nothing. */
export function nextLoadProblem(err: unknown, held: unknown): NextLoadProblem {
  if (err === null || err === undefined) return 'none';
  const { code, text } = parts(err);
  if (/paper is not assigned to you/i.test(text)) return held === null ? 'none' : 'paper_gone';
  if (code === '42501' || /not authorized/i.test(text)) return 'no_access';
  return 'failed';
}

/** The paper is no longer on the verifier's list (finished or returned), so its next question cannot be read. */
export const PAPER_GONE_TITLE = 'This paper is no longer on your list';
export const PAPER_GONE_NOTE = 'You may have finished it, or it went back to the pool. You are still signed in. Pick another paper from your list.';

/** Shown after a successful Undo (verifier_undo_last). */
export const UNDONE_NOTE = 'Undone. Here is that question again.';
/** Undo of a fix: the changes (words, number, marks, options) go with it, so the message says so. */
export const UNDONE_FIX_NOTE = 'Undone. Your changes were removed. Here is that question again, as it was.';

/**
 * What the verifier reads when Undo is refused or fails. The server's refusals
 * (errcode 22023) are already plain sentences ("Your last answer was more than
 * 30 minutes ago, ..."), so they are shown as they are; anything else gets a
 * generic line.
 */
export function undoErrorMessage(err: unknown): string {
  const { code, text } = parts(err);
  if (code === '22023' && text.trim() !== '') return text.trim();
  if (code === '42501' || /not authorized/i.test(text)) {
    return 'Your account cannot check papers right now. Sign in again, or ask an admin.';
  }
  return isSlowError(err) ? SLOW_ACTION_WORDS : 'Could not undo that. Try again in a minute.';
}

/**
 * What the verifier reads when "Ask your HOD for subjects" fails
 * (verifier_request_subjects). A subject the library has no papers in is refused
 * with errcode 22023 and a plain sentence ("No papers in X. Subjects with papers:
 * ..."), so it is shown as it is; before 2 November 2026 every failure read the
 * generic line and nobody could tell what to type instead.
 */
export function requestSubjectsErrorMessage(err: unknown): string {
  const { code, text } = parts(err);
  if (code === '22023' && text.trim() !== '') return text.trim();
  if (code === '42501' || /not authorized/i.test(text)) {
    return 'Your account cannot check papers right now. Sign in again, or ask an admin.';
  }
  return isSlowError(err) ? SLOW_ACTION_WORDS : 'Could not send that. Try again in a minute.';
}

/**
 * The line shown when "Edit" on a Done question is refused (verifier_reopen_question).
 * Same shape as undoErrorMessage: a 22023 refusal is already a plain sentence
 * ("That question is with the HOD ...", "This paper has already gone for
 * approval ..."), so it is shown as it is.
 */
export function reopenErrorMessage(err: unknown): string {
  const { code, text } = parts(err);
  if (code === '22023' && text.trim() !== '') return text.trim();
  if (code === '42501' || /not authorized|not on a paper you hold/i.test(text)) {
    return 'That question is not on a paper you hold, so it cannot be edited here.';
  }
  return isSlowError(err) ? SLOW_ACTION_WORDS : 'Could not open that question to edit. Try again in a minute.';
}
