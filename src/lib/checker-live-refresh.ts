/**
 * When the live channel tells the checking screen that something happened, does that mean "ask for the next question
 * again"? Only on the screen that has nothing open (the paper finished, or only skipped questions left).
 *
 * Not for my own answers: the answer to my last verdict already said there was nothing next, and asking again got
 * "This paper is not assigned to you" once the paper had closed behind me. Not for another paper either. An action
 * with no paper named (or by someone else on this paper) may mean new questions, so those still ask.
 */

import type { PaperReviewActivity } from '@/lib/paper-review-realtime';

export function shouldAskForQuestionsAgain(
  event: Pick<PaperReviewActivity, 'paperId' | 'actorUserId'>,
  screenPaperId: string,
  myUserId: string | null | undefined,
): boolean {
  if (event.actorUserId && myUserId && event.actorUserId === myUserId) return false;
  if (event.paperId && event.paperId !== screenPaperId) return false;
  return true;
}
