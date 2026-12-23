/* A small in-memory keyed cache whose entries expire.

   Browse uses it to remember what a filter combination returned for a few
   minutes, so tapping a filter, then another, then the first again does not
   read the teacher table three times. Held in memory only: a reload starts
   clean. The oldest entry goes when `max` is reached. */
export interface TtlCache<T> {
  get: (key: string) => T | undefined;
  set: (key: string, value: T) => void;
  clear: () => void;
}

export function createTtlCache<T>(ttlMs: number, max = 20, now: () => number = Date.now): TtlCache<T> {
  const entries = new Map<string, { at: number; value: T }>();
  return {
    get(key) {
      const hit = entries.get(key);
      if (!hit) return undefined;
      if (now() - hit.at >= ttlMs) {
        entries.delete(key);
        return undefined;
      }
      return hit.value;
    },
    set(key, value) {
      entries.delete(key);
      entries.set(key, { at: now(), value });
      while (entries.size > max) {
        const oldest = entries.keys().next().value as string | undefined;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
    },
    clear() {
      entries.clear();
    },
  };
}
