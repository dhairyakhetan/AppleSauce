import { beforeEach, describe, expect, it, vi } from 'vitest';

const kept = new Map<string, unknown>();
const pageAllTeachers = vi.fn();
vi.mock('@/lib/teachers', () => ({ pageAllTeachers: (...a: unknown[]) => pageAllTeachers(...a) }));
vi.mock('@/utils/cache', () => ({
  getTeachersListCacheKey: (n: number) => `list_${n}`,
  getCache: (k: string) => kept.get(k) ?? null,
  setCache: (k: string, v: unknown) => void kept.set(k, v),
  removeCache: (k: string) => void kept.delete(k),
}));
const { loadBrowseList, forgetBrowseList } = await import('@/lib/browse-list');

const answer = { rows: [{ slug: 'a' }], truncated: false, failed: false };

describe('loadBrowseList', () => {
  beforeEach(() => {
    kept.clear();
    pageAllTeachers.mockReset();
  });

  it('two askers at the same moment share one request, and the next one finds it kept', async () => {
    pageAllTeachers.mockResolvedValue(answer);
    const [a, b] = await Promise.all([loadBrowseList(), loadBrowseList()]);
    expect(a.rows).toEqual([{ slug: 'a' }]);
    expect(b).toBe(a);
    await loadBrowseList();
    expect(pageAllTeachers).toHaveBeenCalledTimes(1);
    forgetBrowseList();
    await loadBrowseList();
    expect(pageAllTeachers).toHaveBeenCalledTimes(2);
  });

  it('a failed read is an error, never an empty list, and is not kept', async () => {
    pageAllTeachers.mockResolvedValueOnce({ rows: [], truncated: false, failed: true }).mockResolvedValue(answer);
    await expect(loadBrowseList()).rejects.toThrow('could not be read');
    expect(kept.size).toBe(0);
    expect((await loadBrowseList()).rows).toHaveLength(1);
  });
});
