import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createOutbox, sendVerdict, type OutboxStorage } from '@/lib/checker-outbox';
import { verdictWasSaved } from '@/lib/checker-advance';
import { draftOwnerKey, draftsFromQuestion, planAnswer, type DraftQuestion } from '@/lib/checker-drafts';
import { isBlankBody } from '@/lib/checker-body';
import { updateOption } from '@/lib/option-editing';
import type { VerdictAndNext } from '@/lib/checker-verdict-next';

/* A checker who changes ONLY the answer options of a question (the words are left alone) must be saved and passed end
   to end: the plan, the waiting-answer box on this device, a retry after a dropped connection, and the replay check.
   A question with no words at all is still never passed (the database refuses an empty body); that guard stays. */

const Q: DraftQuestion = { id: 'q1', version: 4, body: 'Pick the right one.', display_number: '3', marks: 1, options: ['alpha', 'beta', 'gamma'] };
const KEY = 'options-only-flow';

function memoryStorage(): OutboxStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}
const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
const answer = { verdict_ok: true, verdict: 'fix', verdict_version: 6, next: null, next_paper_id: null } as unknown as VerdictAndNext;

function optionsOnlyPlan() {
  const base = draftsFromQuestion(Q);
  const drafts = { ...base, options: updateOption(base.options!, base.options![1].id, { text: 'BETA' }) };
  const owner = draftOwnerKey(Q, 1);
  return { drafts, plan: planAnswer({ question: Q, drafts, draftsFor: owner, mode: 'check' }, owner) };
}

describe('changing only the options of a question that has words', () => {
  it('the words are not blank, so Looks right, Fix it, Enter and P all reach the plan', () => {
    const { drafts } = optionsOnlyPlan();
    expect(isBlankBody(drafts.body)).toBe(false);
  });

  it('the plan is a fix that sends the new options and leaves words, number and marks as stored', () => {
    const { plan } = optionsOnlyPlan();
    expect(plan.kind).toBe('fix');
    if (plan.kind !== 'fix') return;
    expect(plan.patch.options).toEqual(['alpha', 'BETA', 'gamma']);
    expect(plan.patch.body).toBeNull();
    expect(plan.bodyChanged).toBe(false);
    expect(plan.patch.display_number).toBe('3');
    expect(plan.patch.marks).toBe(1);
  });

  it('it is kept on this device, survives a dropped connection, and is sent again unchanged', async () => {
    const { plan } = optionsOnlyPlan();
    if (plan.kind !== 'fix') throw new Error('expected a fix');
    const storage = memoryStorage();
    const verdictAndNext = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(answer);
    const api = { verdictAndNext, paperQuestions: vi.fn(), nextInPaper: vi.fn(), questionContext: vi.fn() };
    const acked = vi.fn();
    const box = createOutbox({
      storageKey: KEY,
      storage,
      send: (e) => sendVerdict(api as never, e),
      onAck: acked,
      setTimer: () => 0,
      clearTimer: () => undefined,
    });
    box.enqueue({ questionId: 'q1', paperId: 'p1', kind: 'fix', payload: { patch: plan.patch, version: Q.version, printedTypo: false, typoNote: null } });
    await flush();

    // Written down with the options before anything else, and still there after the failure.
    const kept = JSON.parse(storage.data.get(KEY)!);
    expect(kept).toHaveLength(1);
    expect(kept[0].payload.patch.options).toEqual(['alpha', 'BETA', 'gamma']);
    expect(acked).not.toHaveBeenCalled();

    box.retryNow();
    await flush();
    expect(verdictAndNext).toHaveBeenCalledTimes(2);
    for (const call of verdictAndNext.mock.calls) {
      expect(call[0]).toMatchObject({ action: 'fix', questionId: 'q1', version: 4, patch: { body: null, options: ['alpha', 'BETA', 'gamma'] } });
    }
    expect(acked).toHaveBeenCalledTimes(1);
    expect(storage.data.get(KEY)).toBe('[]');
  });

  it('a replay the server calls stale is "already saved" when the question is done at a newer version', () => {
    const { plan } = optionsOnlyPlan();
    if (plan.kind !== 'fix') throw new Error('expected a fix');
    const entry = { kind: 'fix' as const, payload: { patch: plan.patch, version: 4 } };
    const row = (over: object) => ({ state: 'done', version: 6, body: Q.body!, display_number: '3', marks: 1, ...over });
    expect(verdictWasSaved(entry, row({}) as never)).toBe(true);
    expect(verdictWasSaved(entry, row({ state: 'to_verify' }) as never)).toBe(false);
    expect(verdictWasSaved(entry, row({ version: 4 }) as never)).toBe(false);
  });
});

describe('a question with no words at all', () => {
  it('is still not passed from the screen: the guard stays, and says what to do', () => {
    const src = readFileSync('src/components/checker/VerifyScreen.tsx', 'utf8');
    expect(src).toContain('const canPass = question ? !isBlankBody(bodyDraft) && !isOrOnlyBody(bodyDraft) : false;');
    expect(src).toContain('This question has no words, so it cannot be marked as right. Press Ask the HOD.');
    expect(isBlankBody('')).toBe(true);
  });
});

describe('a retaken hold is only accepted for the question being answered', () => {
  const lease = () => Object.assign(new Error('This question is not currently assigned to you'), { code: '42501' });
  const apiFor = (served: { id: string } | null) => ({
    verdictAndNext: vi.fn().mockRejectedValue(lease()),
    paperQuestions: vi.fn().mockResolvedValue([{ id: 'q1', state: 'to_verify', version: 4, body: 'x', display_number: '3', marks: 1 }]),
    nextInPaper: vi.fn().mockResolvedValue(served),
    questionContext: vi.fn().mockResolvedValue([]),
  });
  const entry = { questionId: 'q1', paperId: 'p1', kind: 'pass' as const, payload: { version: 4 } };

  it('the same question came back: the verdict is sent once more', async () => {
    const a = apiFor({ id: 'q1' });
    a.verdictAndNext.mockRejectedValueOnce(lease()).mockResolvedValueOnce(answer);
    await expect(sendVerdict(a as never, entry)).resolves.toBe(answer);
    expect(a.verdictAndNext).toHaveBeenCalledTimes(2);
  });

  it('a different question came back: nothing is sent again and the refusal is shown', async () => {
    const a = apiFor({ id: 'q9' });
    await expect(sendVerdict(a as never, entry)).rejects.toThrow('not currently assigned');
    expect(a.verdictAndNext).toHaveBeenCalledTimes(1);
    expect(a.nextInPaper).toHaveBeenCalledTimes(1);
  });

  it('nothing came back: the same', async () => {
    const a = apiFor(null);
    await expect(sendVerdict(a as never, entry)).rejects.toThrow('not currently assigned');
    expect(a.verdictAndNext).toHaveBeenCalledTimes(1);
  });
});
