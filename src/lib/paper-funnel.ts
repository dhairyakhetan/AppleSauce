/**
 * The paper-page drop-off funnel, in three steps:
 *
 *   paper_gate_shown          a signed-out visitor met the sign-in sheet
 *   paper_gate_signin_clicked they pressed a sign-in button on it
 *   paper_tutor_link_clicked  they pressed a "find a tutor" link instead
 *
 * Comparing the three answers the question this exists for: of the people who
 * reach a paper and stop at the sign-in wall, how many leave, how many sign in,
 * and how many go to a teacher without signing in.
 *
 * WHAT IS SENT. A subject (a word from the site's own list) and, for the tutor
 * link, which of three places it sat. Never the paper's title, its id, its
 * address or anything the visitor typed. The mirror in
 * src/lib/intent/analytics-mirror.ts enforces the same thing on its side, so
 * a future caller that passes more still cannot send more.
 *
 * All three go through `recordSignal`, the one chokepoint, so they follow the
 * same allowlist as every other event. They are weak signals: they do not move
 * the reader's journey stage or fill any facet slot.
 */

import { recordSignal } from '@/lib/intent/signals';
import type { TutorLinkPlacement } from '@/lib/intent/types';

/** The sign-in sheet appeared. */
export function recordGateShown(subject: string | null | undefined): void {
  recordSignal('paper_gate_shown', { subject });
}

/** A sign-in button on the sheet was pressed (Google or other ways). */
export function recordGateSignInClicked(subject: string | null | undefined): void {
  recordSignal('paper_gate_signin_clicked', { subject });
}

/** A "find a tutor" link on a paper page was pressed. */
export function recordPaperTutorLinkClicked(
  subject: string | null | undefined,
  placement: TutorLinkPlacement,
): void {
  recordSignal('paper_tutor_link_clicked', { subject, placement });
}
