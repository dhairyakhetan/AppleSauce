import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';

vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: vi.fn(), from: vi.fn(), storage: { from: vi.fn() } } }));

import { aiSureQueryKey, diagramsQueryKey, SEED_STALE_MS, seedNextQuestion } from '@/lib/checker-next-seed';
import { normaliseAiSure, normaliseQuestionDiagrams, normaliseVerdictAndNext } from '@/lib/checker-verdict-next';

const ROW = {
  figure_id: 'f1',
  question_id: 'q1',
  storage_path: 'paper/fig-1.png',
  page: 2,
  ord: 1,
  width: 300,
  height: 200,
  kind: 'diagram',
  caption: ' A circle ',
  from_stem: true,
};

describe('seeding the two extras that come with the next question', () => {
  it('puts both in the cache under the keys the screen reads, mapped like the separate reads', () => {
    const qc = new QueryClient();
    const res = seedNextQuestion(qc, 'live', { id: 'q1', ai_sure: 82.4, diagrams: [ROW] });
    expect(res).toEqual({ aiSure: true, diagrams: true });
    expect(qc.getQueryData(aiSureQueryKey('live', 'q1'))).toBe(82);
    expect(qc.getQueryData(diagramsQueryKey('live', 'q1'))).toEqual([
      { id: 'f1', path: 'paper/fig-1.png', page: 2, ord: 1, width: 300, height: 200, kind: 'diagram', caption: 'A circle', fromStem: true },
    ]);
  });

  it('a null ai_sure is a real answer ("no number") and is seeded', () => {
    const qc = new QueryClient();
    expect(seedNextQuestion(qc, 'live', { id: 'q1', ai_sure: null }).aiSure).toBe(true);
    expect(qc.getQueryData(aiSureQueryKey('live', 'q1'))).toBeNull();
    expect(qc.getQueryState(aiSureQueryKey('live', 'q1'))?.status).toBe('success');
  });

  it('an empty diagrams list is seeded as "no diagrams"', () => {
    const qc = new QueryClient();
    seedNextQuestion(qc, 'live', { id: 'q1', diagrams: [] });
    expect(qc.getQueryData(diagramsQueryKey('live', 'q1'))).toEqual([]);
  });

  it('a missing key seeds nothing, so the screen asks as before', () => {
    const qc = new QueryClient();
    expect(seedNextQuestion(qc, 'live', { id: 'q1' })).toEqual({ aiSure: false, diagrams: false });
    expect(qc.getQueryData(aiSureQueryKey('live', 'q1'))).toBeUndefined();
    expect(qc.getQueryData(diagramsQueryKey('live', 'q1'))).toBeUndefined();
    // A diagrams value that is not a list is not trusted.
    expect(seedNextQuestion(qc, 'live', { id: 'q1', diagrams: null as unknown as unknown[] }).diagrams).toBe(false);
  });

  it('is kept apart by scope and by question', () => {
    const qc = new QueryClient();
    seedNextQuestion(qc, 'live', { id: 'q1', ai_sure: 10 });
    expect(qc.getQueryData(aiSureQueryKey('dummy', 'q1'))).toBeUndefined();
    expect(qc.getQueryData(aiSureQueryKey('live', 'q2'))).toBeUndefined();
  });

  it('a seeded value is used by the screen\'s own read: no request is sent', async () => {
    const qc = new QueryClient();
    seedNextQuestion(qc, 'live', { id: 'q1', ai_sure: 55, diagrams: [] });
    const sure = vi.fn(async () => 99);
    const figures = vi.fn(async () => [] as unknown[]);
    expect(await qc.fetchQuery({ queryKey: aiSureQueryKey('live', 'q1'), queryFn: sure, staleTime: SEED_STALE_MS })).toBe(55);
    await qc.fetchQuery({ queryKey: diagramsQueryKey('live', 'q1'), queryFn: figures, staleTime: SEED_STALE_MS });
    expect(sure).not.toHaveBeenCalled();
    expect(figures).not.toHaveBeenCalled();
  });

  it('the screen reads both with the same keys, a long stale time, and no refetch on mount', () => {
    const src = readFileSync('src/components/checker/VerifyScreen.tsx', 'utf8');
    for (const [key, fn] of [
      ['aiSureQueryKey', 'questionAiSure'],
      ['diagramsQueryKey', 'questionDiagrams'],
    ] as const) {
      const at = src.indexOf(`queryKey: ${key}(`);
      expect(at, key).toBeGreaterThan(-1);
      const block = src.slice(at, at + 520);
      expect(block).toContain(fn);
      expect(block).toContain('staleTime: SEED_STALE_MS');
      expect(block).toContain('refetchOnMount: false');
    }
    expect(src).toContain('seedNextQuestion(qc, scope, next)');
  });
});

describe('the extras come through the answer unchanged', () => {
  const answer = (next: Record<string, unknown>) => ({ verdict_ok: true, verdict: 'pass', verdict_version: 2, next, next_paper_id: 'p1' });

  it('normaliseVerdictAndNext keeps ai_sure and diagrams on next when present', () => {
    const out = normaliseVerdictAndNext(answer({ id: 'q2', paper_id: 'p1', ai_sure: 70, diagrams: [ROW], context: [] }));
    expect(out.next?.ai_sure).toBe(70);
    expect(out.next?.diagrams).toEqual([ROW]);
  });

  it('and leaves them out when the server did not send them', () => {
    const out = normaliseVerdictAndNext(answer({ id: 'q2', paper_id: 'p1' }));
    expect(out.next && 'ai_sure' in out.next).toBe(false);
    expect(out.next && 'diagrams' in out.next).toBe(false);
  });
});

describe('the shared readings', () => {
  it('ai_sure is a whole percent from 0 to 100, or null', () => {
    expect(normaliseAiSure(72.6)).toBe(73);
    expect(normaliseAiSure(150)).toBe(100);
    expect(normaliseAiSure(-4)).toBe(0);
    expect(normaliseAiSure('80')).toBeNull();
    expect(normaliseAiSure(null)).toBeNull();
    expect(normaliseAiSure(Number.NaN)).toBeNull();
  });

  it('a diagram row with a climbing or absolute path is left out, and defaults are filled', () => {
    const rows = normaliseQuestionDiagrams([
      { storage_path: '../x.png' },
      { storage_path: '/abs.png' },
      { storage_path: '  ok.png ' },
      null,
    ]);
    expect(rows).toEqual([{ id: 'ok.png', path: 'ok.png', page: null, ord: 0, width: null, height: null, kind: 'diagram', caption: null, fromStem: false }]);
    expect(normaliseQuestionDiagrams('nope')).toEqual([]);
  });
});
