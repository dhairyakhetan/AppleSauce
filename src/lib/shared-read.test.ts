import { describe, expect, it, vi } from 'vitest';

// The helpers import the Supabase client, which needs the site's keys; nothing here talks to it.
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));

import { sharedRead } from './shared-read';
import { withoutPaused } from './paused-teachers';
import { parseMyPaperReads } from './my-paper-reads';

describe('sharedRead', () => {
  it('sends one request for callers that arrive together', async () => {
    const read = vi.fn(async () => 'answer');
    const load = sharedRead(read, 1000);
    expect(await Promise.all([load(), load(), load()])).toEqual(['answer', 'answer', 'answer']);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('reads again once the answer is old, or after reset', async () => {
    let t = 0;
    const read = vi.fn(async () => t);
    const load = sharedRead(read, 1000, () => t);
    await load();
    t = 999;
    await load();
    expect(read).toHaveBeenCalledTimes(1);
    t = 1000;
    expect(await load()).toBe(1000);
    load.reset();
    await load();
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('never keeps a failure', async () => {
    const read = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('ok');
    const load = sharedRead(read, 1000);
    await expect(load()).rejects.toThrow('offline');
    expect(await load()).toBe('ok');
  });

  it('a late failure does not throw away a newer answer', async () => {
    let failFirst: (e: Error) => void = () => {};
    const read = vi
      .fn<() => Promise<string>>()
      .mockImplementationOnce(() => new Promise((_, reject) => { failFirst = reject; }))
      .mockResolvedValue('new');
    const load = sharedRead(read, 1000);
    const first = load();
    load.reset();
    expect(await load()).toBe('new');
    failFirst(new Error('late'));
    await expect(first).rejects.toThrow('late');
    await load();
    expect(read).toHaveBeenCalledTimes(2);
  });
});

describe('withoutPaused', () => {
  it('drops paused teachers and keeps rows that have no slug', () => {
    const rows = [{ slug: 'a' }, { slug: 'b' }, { slug: null }];
    expect(withoutPaused(rows, new Set(['b']))).toEqual([{ slug: 'a' }, { slug: null }]);
    expect(withoutPaused(rows, new Set())).toEqual(rows);
  });
});

describe('parseMyPaperReads', () => {
  it('reads the function answer', () => {
    expect(parseMyPaperReads({ total: 3, week: 1, recent: [{ paper_id: 'x1', read_at: '2026-12-23T10:00:00Z' }] })).toEqual({
      total: 3,
      week: 1,
      lastReadAt: '2026-12-23T10:00:00Z',
      recent: [{ paperId: 'x1', readAt: '2026-12-23T10:00:00Z' }],
    });
  });

  it('says "not known" rather than zero for anything else', () => {
    expect(parseMyPaperReads(null)).toBeNull();
    expect(parseMyPaperReads([])).toBeNull();
    expect(parseMyPaperReads({})).toBeNull();
    expect(parseMyPaperReads({ total: 0, week: 0 })).toEqual({ total: 0, week: 0, lastReadAt: null, recent: [] });
  });
});
