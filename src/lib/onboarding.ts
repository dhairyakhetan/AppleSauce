// What this browser remembers about the product tour and the first visit. Same
// localStorage-helper pattern as `recently-visited.ts`: no account linkage, and
// it fails silently if storage is unavailable (private browsing, quota).
//
// Two separate facts since 2 Jan 2027 (the tour no longer opens by itself):
//   - the tour was opened or its button was closed  -> never offer it again;
//   - this tab is the person's first visit          -> offer the tour button, and
//     keep the other one-time announcements for a later visit.
const STORAGE_KEY = 'shikshaq_onboarding_seen';
const VISITED_KEY = 'shikshaq_visited';
const FIRST_VISIT_KEY = 'shikshaq.firstVisit';

export function hasSeenOnboarding(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    // If storage is unavailable, don't nag on every load — treat as seen.
    return true;
  }
}

export function markOnboardingSeen() {
  try {
    localStorage.setItem(STORAGE_KEY, '1');
  } catch {
    // localStorage unavailable — nothing to persist, dismiss still works.
  }
}

/** Call once per page load. True while this browser tab is the person's first visit. */
export function noteVisit(): boolean {
  try {
    if (sessionStorage.getItem(FIRST_VISIT_KEY) === '1') return true;
    if (localStorage.getItem(VISITED_KEY) === '1' || localStorage.getItem(STORAGE_KEY) === '1') return false;
    localStorage.setItem(VISITED_KEY, '1');
    sessionStorage.setItem(FIRST_VISIT_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

/** Someone who has been here before this visit. Before `noteVisit` has run on a first visit it is also false. */
export function isReturningVisitor(): boolean {
  try {
    if (sessionStorage.getItem(FIRST_VISIT_KEY) === '1') return false;
    return localStorage.getItem(VISITED_KEY) === '1' || localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    // Storage blocked: an announcement that cannot remember being closed would come back on every load.
    return false;
  }
}
