import { isSafeRedirect } from '@/lib/safe-redirect';

/* Who still has to answer "who's using Shikshaq?" or accept the teacher terms,
   and where to send them. One rule, read by every page that asks (it used to
   live twice: in useRequireRole and again in Browse, and the two had drifted).

   Two faults this file exists to stop, both reproduced in a browser on
   22 Dec 2026:
   - "Skip for now" went to a page that sent the person straight back.
   - A person sent here from a teacher's page lost that teacher, because no
     return address was passed along. */

const SKIP_KEY = 'shikshaq_role_skipped';

/** Remember, for this visit, that this person chose "Skip for now". Kept per
 *  person: the next one to sign in on the same phone is still asked. */
export function markRoleSkipped(userId: string): void {
  try {
    sessionStorage.setItem(SKIP_KEY, userId);
  } catch {
    /* Storage is off: they will be asked again, which is where we started. */
  }
}

export function hasSkippedRole(userId: string): boolean {
  try {
    return sessionStorage.getItem(SKIP_KEY) === userId;
  } catch {
    return false;
  }
}

/** The screen this person must see first, or null when they may stay.
 *  `from` is the page they are on, so they come back to it afterwards. */
export function roleGate(
  profile: { role: string | null; terms_agreement?: boolean } | null,
  { skipped, from }: { skipped: boolean; from: string },
): string | null {
  const back = from !== '/' && isSafeRedirect(from) ? `?redirect=${encodeURIComponent(from)}` : '';
  if (!profile || !profile.role) return skipped ? null : `/select-role${back}`;
  // The terms are an agreement, not a preference, so skipping never covers them.
  if (profile.role === 'teacher' && profile.terms_agreement !== true) return `/teacher-terms-agreement${back}`;
  return null;
}
