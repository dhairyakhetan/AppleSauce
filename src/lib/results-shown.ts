/* How many results the list had drawn, kept per search.

   "Show more" grows the list in steps. A reader who opened a paper and came
   Back used to land on the first step again, with the scroll position they had
   saved pointing at a list that was now too short. The count is kept in
   sessionStorage under the search (its URL query), so Back brings the list back
   at the length it had. Gone when the tab closes. */
const PREFIX = 'paper-results-shown:';

type StoreLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStore(): StoreLike | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function readShown(searchKey: string, step: number, store: StoreLike | null = defaultStore()): number {
  try {
    const n = Number(store?.getItem(PREFIX + searchKey));
    return Number.isFinite(n) && n >= step ? Math.floor(n) : step;
  } catch {
    return step;
  }
}

export function writeShown(searchKey: string, n: number, store: StoreLike | null = defaultStore()): void {
  try {
    store?.setItem(PREFIX + searchKey, String(n));
  } catch {
    /* storage full or blocked: the list just starts short next time */
  }
}
