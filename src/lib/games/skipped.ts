/*
 * Skip batch: a reviewer who doesn't know a batch's topic gives it back. Which batches they skipped is kept on their own device
 * (localStorage), never on the server, and forgotten two weeks after the first one was skipped: then the list starts again, and
 * the same batch can be given to them once more. The list is sent with Get questions (claim_batches' p_skip) so a skipped batch is
 * not given back to them in the meantime.
 */
const KEY = 'games.skippedBatches';
/** The list starts again this long after its first batch was skipped. */
export const SKIP_DAYS = 14;
const MAX = 500; // what the database reads

interface Stored { since: number; ids: string[] }

function read(now: number): Stored {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Stored> | null;
    if (raw && typeof raw.since === 'number' && Array.isArray(raw.ids) && now - raw.since < SKIP_DAYS * 86_400_000) {
      return { since: raw.since, ids: raw.ids.filter((x): x is string => typeof x === 'string') };
    }
  } catch { /* storage blocked or unreadable: nothing skipped */ }
  return { since: now, ids: [] };
}

/** The batches skipped on this device in the last two weeks (an older list is forgotten). */
export function skippedBatches(now = Date.now()): string[] {
  const s = read(now);
  if (!s.ids.length) { try { localStorage.removeItem(KEY); } catch { /* nothing to forget */ } }
  return s.ids;
}

/** Adds a batch to the list (the two weeks count from the first one on an empty list). */
export function skipBatchHere(id: string, now = Date.now()): string[] {
  const s = read(now);
  const ids = s.ids.includes(id) ? s.ids : [...s.ids, id].slice(-MAX);
  try { localStorage.setItem(KEY, JSON.stringify({ since: s.since, ids })); } catch { /* storage blocked: skipped for this visit only */ }
  return ids;
}

/** When the list starts again (a time), or null when nothing is skipped. */
export function skipsEndAt(now = Date.now()): number | null {
  const s = read(now);
  return s.ids.length ? s.since + SKIP_DAYS * 86_400_000 : null;
}
