/* Where a checker's typed words are kept, and how they are all forgotten.

   Split from checker-drafts.ts because signing out has to clear them on every
   page (they outlive the tab), and the rest of that file is only needed on the
   checking screen. Keep this file free of imports. */

export const DRAFT_PREFIX = 'shikshaq.checker.draft.';

export function store(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Where the older version kept drafts (this tab only). */
export function legacyStore(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function removeWithPrefix(storage: Storage | null): void {
  if (!storage) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k.startsWith(DRAFT_PREFIX)) keys.push(k);
    }
    keys.forEach((k) => storage.removeItem(k));
  } catch {
    /* blocked storage: nothing was kept anyway */
  }
}

/** Forget every kept draft on this device (and the older tab-only ones). Done at sign-out: the next person must never
 *  be offered the last person's typed words. */
export function clearAllDrafts(storage: Storage | null = store(), legacy: Storage | null = legacyStore()): void {
  removeWithPrefix(storage);
  removeWithPrefix(legacy);
}
