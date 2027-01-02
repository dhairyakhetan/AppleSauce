import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: vi.fn(), auth: { getSession: vi.fn() } } }));

import { checkerMyPaperStats } from '@/lib/checker-api';
import { createFakeCheckerApi } from '@/dummy/checker-fake-api';

/* Owner, 25 Nov 2026: show the number of papers a checker has finished next to the questions count. */

const migration = readFileSync(new URL('../../supabase/migrations/20261125100000_checker_papers_verified.sql', import.meta.url), 'utf8');

describe('checkerMyPaperStats', () => {
  beforeEach(() => rpc.mockReset());

  it('reads the two numbers from the database function', async () => {
    rpc.mockResolvedValue({ data: [{ papers_today: 2, papers_total: 11 }], error: null });
    expect(await checkerMyPaperStats()).toEqual({ papers_today: 2, papers_total: 11 });
    expect(rpc).toHaveBeenCalledWith('checker_my_paper_stats');
  });

  it('is null, never a made-up 0, when the function is not pasted yet or the call fails', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
    expect(await checkerMyPaperStats()).toBeNull();
  });

  it('is null for an empty answer', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    expect(await checkerMyPaperStats()).toBeNull();
  });
});

describe('the preview stand-in', () => {
  it('answers with whole numbers', async () => {
    const api = createFakeCheckerApi();
    const s = await api.myPaperStats();
    expect(Number.isInteger(s?.papers_today)).toBe(true);
    expect(Number.isInteger(s?.papers_total)).toBe(true);
  });
});

describe('checker_my_paper_stats migration', () => {
  it('only a checker may call it, and it is closed to signed-out visitors by name', () => {
    expect(migration).toContain("public.is_paper_checker()");
    expect(migration).toContain("errcode = '42501'");
    expect(migration).toMatch(/revoke all on function public\.checker_my_paper_stats\(\) from public, anon, authenticated;/);
    expect(migration).toMatch(/grant execute on function public\.checker_my_paper_stats\(\) to authenticated;/);
  });

  it('is read-only and runs as owner with a pinned search path', () => {
    expect(migration).toMatch(/security definer/);
    expect(migration).toMatch(/set search_path = public, pg_temp/);
    expect(migration).not.toMatch(/\b(insert into|update public|delete from)\b/i);
  });

  it('counts a paper only when nothing is left for students, and ignores undone verdicts', () => {
    expect(migration).toContain('not public.verifier_has_work(m.paper_id)');
    expect(migration).toContain('audit_review_log_counted');
  });
});

/* A checker, 26 Dec 2026: "I had completed up to 90 papers and today it is showing back to 68." The papers an HOD had sent
 * back to checking dropped out of the count, because it only looked at papers with nothing open on them now. */
describe('a finished paper stays counted when it is sent back to checking', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20270101100000_finished_papers_stay_counted.sql', import.meta.url), 'utf8');
  const body = sql.slice(sql.indexOf('create or replace function public.checker_my_paper_stats()'));

  it('the total counts a paper with nothing open, or one sent back after this checker worked on it', () => {
    expect(body).toMatch(/where not m\.open_now or m\.sent_back_at > m\.first_at/);
  });

  it('a sent back paper counts for today only when it was finished today, not when checking starts again', () => {
    expect(body).toMatch(/m\.last_at >= v_today and \(not m\.open_now or m\.sent_back_at > m\.last_at\)/);
  });

  it('looks only at a whole paper sent back, never at one question sent back', () => {
    expect(body).toContain("s.action = 'hod_send_paper_back_to_checking'");
    expect(body).not.toContain("'hod_send_back'");
  });

  it('keeps the same lock: checkers only, pinned search path, closed to signed-out visitors by name, reads only', () => {
    expect(body).toContain('public.is_paper_checker()');
    expect(body).toMatch(/set search_path = public, pg_temp/);
    expect(body).toMatch(/revoke all on function public\.checker_my_paper_stats\(\) from public, anon, authenticated;/);
    expect(body).toMatch(/grant execute on function public\.checker_my_paper_stats\(\) to authenticated;/);
    expect(body).not.toMatch(/\b(insert into|update public|delete from)\b/i);
  });
});
