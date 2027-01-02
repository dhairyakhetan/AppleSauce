/* What a signed-out visitor tapped on a teacher's page, kept until they are signed in: open WhatsApp, or save the teacher.
   Kept for this tab only, for ten minutes (as long as the sign-in page's own note), and dropped when the sign-in sheet is
   closed, so nothing opens or is saved later without a tap. */

export type TeacherAction = 'message' | 'save';

const KEY = 'shikshaq_pending_teacher_action';
const TTL = 10 * 60 * 1000;

export function setPendingAction(action: TeacherAction, slug: string): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ action, slug, at: Date.now() }));
  } catch {
    /* storage unavailable: sign-in still works, just without carrying on */
  }
}

/** The action waiting for this teacher, or null. */
export function readPendingAction(slug: string, now = Date.now()): TeacherAction | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { action?: unknown; slug?: unknown; at?: unknown } | null;
    if (!kept || kept.slug !== slug || typeof kept.at !== 'number' || now - kept.at > TTL) return null;
    return kept.action === 'message' || kept.action === 'save' ? kept.action : null;
  } catch {
    return null;
  }
}

export function clearPendingAction(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ok */
  }
}
