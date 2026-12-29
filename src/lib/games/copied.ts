/* The rejected questions an admin has already copied for the AI (owner, 26 December 2026: "once I copy the rejected
   questions, they get marked locally and move to a section below called Copied, so I always copy new ones"). Only in this
   browser: the ids, newest last, at most 5000. */

const KEY = 'games.copiedRejected';
const MAX = 5000;

export function readCopied(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

/** Keeps `ids` as copied (or, with `on` false, takes them off again) and gives the whole set back. */
export function markCopied(ids: readonly string[], on = true): Set<string> {
  const now = readCopied();
  for (const id of ids) { now.delete(id); if (on) now.add(id); }
  const kept = [...now].slice(-MAX);
  try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* full or blocked: kept for this page only */ }
  return new Set(kept);
}
