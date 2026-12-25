import { describe, expect, it } from 'vitest';
import { readAllPages } from './read-all-pages';

const source = (n: number) => Array.from({ length: n }, (_, i) => i);
const pager = (all: number[]) => async (from: number, to: number) => ({ data: all.slice(from, to + 1), error: null });

describe('readAllPages', () => {
  it('reads past one page', async () => {
    expect(await readAllPages(pager(source(2500)))).toHaveLength(2500);
  });

  it('reads a short list in one request', async () => {
    let calls = 0;
    const out = await readAllPages(async (f, t) => { calls++; return pager(source(3))(f, t); });
    expect(out).toEqual([0, 1, 2]);
    expect(calls).toBe(1);
  });

  it('asks again when the list ends exactly on a page', async () => {
    let calls = 0;
    const out = await readAllPages(async (f, t) => { calls++; return pager(source(10))(f, t); }, 5);
    expect(out).toHaveLength(10);
    expect(calls).toBe(3);
  });

  it('throws on a failed page instead of returning a short list', async () => {
    const boom = new Error('boom');
    await expect(
      readAllPages(async (from) => (from === 0 ? { data: source(5), error: null } : { data: null, error: boom }), 5),
    ).rejects.toBe(boom);
  });

  it('treats a null answer as an empty page', async () => {
    expect(await readAllPages(async () => ({ data: null, error: null }))).toEqual([]);
  });
});
