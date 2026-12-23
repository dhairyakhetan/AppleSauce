/**
 * The checker's own "questions checked" counter, kept right on screen by arithmetic.
 *
 * The number only moves with this checker's own answers, which the screen already knows, so it is worked out here
 * instead of being read from the server after every answer. The real number is read now and then (at most every
 * STATS_READ_MS while working), when a paper ends, on Undo and on coming back to the list, and it replaces the
 * worked-out one, so a small slip never lasts.
 *
 * What the server counts (checker_my_stats): one per DIFFERENT question that got a pass, a fix, a split, an Ask the
 * HOD or a send back to the computer. A skip is not counted, and answering the same question again is not counted twice.
 */

import type { CheckerStats } from '@/lib/checker-api';
import type { VerdictKind } from '@/lib/checker-outbox';

/** How often the real numbers are read while the checker is working. */
export const STATS_READ_MS = 30_000;

const COUNTED: readonly VerdictKind[] = ['pass', 'fix', 'ask_help', 'ask_ai_redo'];

/** True when this verdict adds to the counter, given the questions already counted in this visit. */
export function countsAsNewAnswer(kind: VerdictKind, questionId: string, counted: ReadonlySet<string>): boolean {
  return COUNTED.includes(kind) && !counted.has(questionId);
}

/** The counter with one more answer. Nothing before the first read (there is no number to add to). */
export function statsWithOneMore(prev: CheckerStats | undefined): CheckerStats | undefined {
  if (!prev) return prev;
  return { today_count: prev.today_count + 1, total_count: prev.total_count + 1 };
}
