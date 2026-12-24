import { pageAllTeachers } from '@/lib/teachers';
import { getCache, getTeachersListCacheKey, removeCache, setCache } from '@/utils/cache';

/* Every listed teacher, as the teacher list shows them before any filter: one list, kept five minutes.

   Browse asks for it, a link the pointer rests on asks for it ahead of time (lib/route-prefetch.ts), and so does the first
   page of a visit (lib/first-page.ts). Whoever comes second joins the request already on its way. */

export interface BrowseList {
  rows: any[];
  truncated: boolean;
}

/* No `bio`: it was most of every response and nothing on the list or on the cards shows it. */
export const BROWSE_COLUMNS = 'id, name, slug, image_url, location, is_featured, subjects(name, slug)';
const PAGE_SIZE = 500;
const MAX_PAGES = 6; // safety cap: up to 3000 teachers
const KEPT_MS = 5 * 60 * 1000;
const KEY = getTeachersListCacheKey(PAGE_SIZE * MAX_PAGES);

let onItsWay: Promise<BrowseList> | null = null;

/** Rejects when the list cannot be read; a failure is never kept. */
export function loadBrowseList(): Promise<BrowseList> {
  const kept = getCache<BrowseList>(KEY);
  if (kept) return Promise.resolve(kept);
  onItsWay ??= pageAllTeachers({ selectCols: BROWSE_COLUMNS, pageSize: PAGE_SIZE, maxPages: MAX_PAGES })
    .then((paged) => {
      if (paged.failed) throw new Error('teacher list could not be read');
      const list = { rows: paged.rows, truncated: paged.truncated };
      setCache(KEY, list, KEPT_MS);
      return list;
    })
    .finally(() => {
      onItsWay = null;
    });
  return onItsWay;
}

/** The next loadBrowseList reads again (Retry, pull to refresh). */
export function forgetBrowseList(): void {
  removeCache(KEY);
}
