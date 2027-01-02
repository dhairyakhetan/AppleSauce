/* The question bank loads a part at a time: 37,570 questions in one answer took longer than the database allows (30 December 2026). */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: { name: string; args?: { p_after?: string; p_take?: number } }[] = [];
let bank: Record<string, unknown>[] = [];
let paged = true;
let fail = '';
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { schema: () => ({ rpc: async (name: string, args?: { p_after: string; p_take: number }) => {
    calls.push({ name, args });
    if (fail) return { data: null, error: { message: fail } };
    if (name === 'bank') return { data: bank, error: null };
    if (!paged) return { data: null, error: { message: 'Could not find the function games.bank_page(p_after, p_take) in the schema cache' } };
    return { data: bank.filter((b) => (b.question_id as string) > args!.p_after).sort((a, b) => (a.question_id as string) < (b.question_id as string) ? -1 : 1).slice(0, args!.p_take), error: null };
  } }) },
}));
const { BANK_PAGE, realGamesApi } = await import('./api');

const q = (n: number, more = {}) => ({ question_id: `Q${String(n).padStart(6, '0')}`, class: 10, subject: 'Science', chapter_no: 1, topic_no: null, question_no: n, question: `q${n}`, answer: 'a', ...more });
beforeEach(() => { calls.length = 0; paged = true; fail = ''; bank = []; });

describe('loading the question bank', () => {
  it('asks for part after part until all of it is here, each question once', async () => {
    bank = Array.from({ length: BANK_PAGE * 2 + 5 }, (_, i) => q(i + 1));
    const got = await realGamesApi.loadQuestionBank();
    expect(new Set(got.map((x) => x.id)).size).toBe(bank.length);
    expect(calls.map((c) => c.args?.p_after)).toEqual(['', q(BANK_PAGE).question_id, q(BANK_PAGE * 2).question_id]);
  });

  it('puts them in class, subject, chapter and topic order, no topic last', async () => {
    bank = [q(1, { class: 12 }), q(2), q(3, { topic_no: 2 }), q(4, { subject: 'Biology' }), q(5, { topic_no: 1 })];
    expect((await realGamesApi.loadQuestionBank()).map((x) => x.id.slice(-1)).join('')).toBe('45321');
  });

  it('asks an older database for all of it at once, as before', async () => {
    paged = false;
    bank = [q(1)];
    expect(await realGamesApi.loadQuestionBank()).toHaveLength(1);
    expect(calls.map((c) => c.name)).toEqual(['bank_page', 'bank']);
  });

  it('says so when a part fails, rather than showing half a bank', async () => {
    fail = 'canceling statement due to statement timeout';
    await expect(realGamesApi.loadQuestionBank()).rejects.toThrow(/timeout/);
  });
});
