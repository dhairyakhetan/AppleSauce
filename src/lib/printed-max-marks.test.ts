import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const answer = vi.hoisted(() => ({ current: async (): Promise<unknown> => ({ data: null, error: null }) }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => answer.current() }) }) }) },
}));
import { asMax, marksFact, readPrintedMax } from './printed-max-marks';

const FILE = readFileSync('supabase/migrations/20270102110000_printed_maximum_marks.sql', 'utf8');

describe('the maximum marks printed on a paper', () => {
  beforeEach(() => { answer.current = async () => ({ data: null, error: null }); });

  it('is shown as the maximum only when it was read from the paper; otherwise the sum keeps its own name', () => {
    expect(marksFact(80, 110)).toEqual({ label: 'Maximum marks', value: 80 });
    expect(marksFact(80, 0)).toEqual({ label: 'Maximum marks', value: 80 });
    expect(marksFact(null, 110)).toEqual({ label: 'Marks across all questions', value: 110 });
    expect(marksFact(null, 0)).toBeNull();
    expect(marksFact(undefined, 110)).toBeNull(); // still being read: say nothing yet
  });

  it('reads it, and falls back to the sum when the database has no such column, no row, or cannot be reached', async () => {
    answer.current = async () => ({ data: { printed_max_marks: 80 }, error: null });
    expect(await readPrintedMax('x')).toBe(80);
    answer.current = async () => ({ data: null, error: { code: '42703', message: 'column bank_papers.printed_max_marks does not exist' } });
    expect(await readPrintedMax('x')).toBeNull();
    answer.current = async () => { throw new TypeError('Failed to fetch'); };
    expect(await readPrintedMax('x')).toBeNull();
    expect([asMax('80'), asMax(0), asMax(null), asMax('abc'), asMax(-5)]).toEqual([80, null, null, null, null]);
  });

  it('the shared papers list never names the new column, so a missing column cannot empty the library', () => {
    expect(readFileSync('src/lib/question-bank.ts', 'utf8')).not.toContain('printed_max_marks');
  });

  it('the database file writes the new column only, never the sum or a question, and only where it is still empty', () => {
    const code = FILE.replace(/--[^\n]*/g, '');
    expect(code).not.toMatch(/bank_questions|audit_questions|audit_papers/);
    expect(code.match(/^\s*(update|insert|delete|truncate|drop)\b/gim)).toHaveLength(1);
    expect(code).toMatch(/update public\.bank_papers p set printed_max_marks = [^\n]*\n[^;]*p\.printed_max_marks is null;/);
    const read = JSON.parse(/'(\{"[^']+\})'/.exec(code)![1]) as Record<string, number>;
    expect(Object.keys(read)).toHaveLength(422);
    expect(Object.keys(read).every((id) => /^[0-9a-f]{6}$/.test(id))).toBe(true);
    expect(Object.values(read).every((n) => Number.isInteger(n) && n >= 10 && n <= 100)).toBe(true);
  });
});
