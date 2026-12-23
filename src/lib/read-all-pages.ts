/* The database sends at most 1,000 rows per request and says nothing when it
   cuts a longer list short. This reads a list a page at a time until a page
   comes back short, so the whole list arrives however long it grows. The query
   behind `page` must have a total order (a unique last sort key), or a row can
   be skipped or repeated between pages. */
export const PAGE_SIZE = 1000;

export interface PageResult<T> {
  data: T[] | null;
  error: unknown;
}

export async function readAllPages<T>(
  page: (from: number, to: number) => PromiseLike<PageResult<T>>,
  size: number = PAGE_SIZE,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw error;
    const got = data ?? [];
    rows.push(...got);
    if (got.length < size) return rows;
  }
}
