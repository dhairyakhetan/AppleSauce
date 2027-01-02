import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

const rpc = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { rpc: (...a: unknown[]) => rpc(...a), from: vi.fn(), storage: { from: vi.fn() }, auth: { getSession: vi.fn(), onAuthStateChange: vi.fn() } },
}));

import { PaperSheet } from '@/components/hod/PaperSheet';
import { createFakeHodApi } from '@/dummy/hod-fake-api';
import { createGoLiveFake, GL } from '@/dummy/hod-golive-fake';
import { realHodApi } from '@/lib/hod-api';
import { ACTION_LABELS } from '@/lib/history-labels';
import { actionLabel } from '@/lib/question-timeline';
import {
  CLEARED_CHIP_CLASS,
  MARK_WORDS,
  clearedIds,
  clearedText,
  markedIds,
  normaliseChecks,
  normalisePreview,
  publishClearedWords,
  sentBackClearedWords,
} from '@/lib/hod-publish';

/* AI auto-clear, phase 2 (owner, 18 Dec 2026): the computer clears QUESTIONS, never papers. A cleared question still
   reaches the HOD with its paper, carries a yellow "Cleared by computer" tag, counts as checked (the HOD's Publish is
   its person check), and the HOD can send any one back to the checkers. Every screen must also work on the database
   shape from before the change (no computer_cleared keys). The SQL cannot run in CI, so its load-bearing lines are
   pinned from the migration file; it was rehearsed and applied live on 18 Dec 2026. */

const migration = readFileSync('supabase/migrations/20261218100000_computer_clear.sql', 'utf8')
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');

const q = (over: Record<string, unknown>) => ({ id: `q${String(over.ord)}`, kind: 'question', state: 'passed', body: 'Words', version: 1, review_bucket: 'kid', ...over });

const checks = (extra: Record<string, unknown>) => [
  { key: 'questions_checked', label: 'Every question is checked', ok: true, detail: 'All 3 questions are checked (2 cleared by the computer).', ...extra },
  { key: 'pictures_present', label: 'Pictures are in place', ok: true, detail: '' },
  { key: 'header_complete', label: 'Paper details are complete', ok: true, detail: '' },
  { key: 'scanner_junk_gone', label: 'No scanner junk left', ok: true, detail: '' },
];

function previewOf(fresh: boolean) {
  return normalisePreview({
    paper: { audit_paper_id: 'p1', title: 'History', approval_state: 'awaiting', kind: 'new', is_live: false, page_count: 2, header: {} },
    questions: [
      q({ ord: 1, display_number: '1', body: 'Who founded the Indian National Congress?' }),
      q({ ord: 2, display_number: '2', body: 'Name one cause of the Revolt of 1857.' }),
      q({ ord: 3, display_number: '3', body: 'State one aim of the Moderates.' }),
    ],
    counts: { total: 3, passed: 3, open: 0, set_aside: 0 },
    pages: [],
    checks: fresh ? checks({ computer_cleared: 2, computer_cleared_ids: ['q1', 'q3'] }) : checks({}),
  });
}

const sheet = (fresh: boolean, editable = true) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <PaperSheet preview={previewOf(fresh)} api={createFakeHodApi()} editable={editable} onChanged={() => undefined} />
    </MemoryRouter>,
  );

describe('reading the cleared questions from the questions check', () => {
  it('reads the count and which questions, in paper order', () => {
    const [c] = normaliseChecks(checks({ computer_cleared: 2, computer_cleared_ids: ['q1', 'q3'] }));
    expect(c.computer_cleared).toBe(2);
    expect(c.computer_cleared_ids).toEqual(['q1', 'q3']);
    expect(clearedIds([c])).toEqual(['q1', 'q3']);
  });

  it('marks exactly those questions on the preview', () => {
    const p = previewOf(true);
    expect(p.questions.filter((x) => x.computer_cleared).map((x) => x.id)).toEqual(['q1', 'q3']);
    expect(markedIds('cleared', p.questions)).toEqual(['q1', 'q3']);
  });

  it('works on the old database answer: nothing marked, nothing breaks', () => {
    const p = previewOf(false);
    expect(clearedIds(p.checks)).toEqual([]);
    expect(p.questions.some((x) => x.computer_cleared)).toBe(false);
    expect(markedIds('cleared', p.questions)).toEqual([]);
  });

  it('a cleared question that is no longer passed is not walked through by Show me', () => {
    const p = previewOf(true);
    const reopened = p.questions.map((x) => (x.id === 'q1' ? { ...x, state: 'open' as const } : x));
    expect(markedIds('cleared', reopened)).toEqual(['q3']);
  });
});

describe('the yellow tag and the Send back button on the paper', () => {
  it('tags each cleared question "Cleared by computer" in yellow', () => {
    const html = sheet(true);
    expect(MARK_WORDS.cleared.chip).toBe('Cleared by computer');
    expect(html.match(/data-testid="cleared-chip"/g)?.length).toBe(2);
    expect(CLEARED_CHIP_CLASS).toContain('bg-[#FFF1A8]');
  });

  it('offers Send back to the checkers only on cleared questions, and only while the paper can be edited', () => {
    expect(sheet(true).match(/data-testid="send-back-cleared-open"/g)?.length).toBe(2);
    expect(sheet(true, false)).not.toContain('send-back-cleared-open');
    expect(sheet(false)).not.toContain('send-back-cleared-open');
    expect(sheet(false)).not.toContain('cleared-chip');
  });

  it('the reason box may be left empty, and the button is not held back by it', () => {
    const src = readFileSync('src/components/hod/PaperSheet.tsx', 'utf8');
    expect(src).toContain('Why? (you can leave this empty)');
    expect(src).toContain("disabled={busy} onClick={() => void sendBackCleared()} data-testid=\"send-back-cleared-go\"");
    expect(src).toContain('on the Ready list, it leaves it until the question is checked.');
  });
});

describe('the Checks step and the Publish question', () => {
  it('says how many the computer cleared and offers Show me, even when the check passes', () => {
    const src = readFileSync('src/components/hod/PublishFlow.tsx', 'utf8');
    expect(src).toContain("{c.key === 'questions_checked' && clearedNote ? (");
    expect(src).toContain("onClick={() => showMarked('cleared')} data-testid=\"show-cleared\"");
    expect(src).toContain('Show me the questions the computer cleared');
    expect(src).toContain("publishClearedWords(markedIds('cleared', data!.questions).length)");
  });

  it('uses plain words with no dashes', () => {
    const words = [
      clearedText(1) ?? '',
      clearedText(3) ?? '',
      publishClearedWords(1),
      publishClearedWords(4),
      sentBackClearedWords('7', true),
      sentBackClearedWords('?', false),
      MARK_WORDS.cleared.one,
      ACTION_LABELS.computer_clear({ q: 'question 3' } as never),
      ACTION_LABELS.hod_send_back_cleared({ q: 'question 3' } as never),
      ACTION_LABELS.computer_clear_undo({ q: 'question 3' } as never),
      actionLabel('computer_clear'),
      actionLabel('hod_send_back_cleared'),
    ];
    for (const w of words) expect(w).not.toMatch(/[\u2013\u2014_]/);
    expect(clearedText(0)).toBeNull();
    expect(publishClearedWords(0)).toBe('');
    expect(clearedText(1)).toBe(
      '1 question was cleared by the computer with no student check. It is tagged "Cleared by computer" on the paper. Read it before you publish, and send any that need a person back to the checkers.',
    );
    expect(sentBackClearedWords('7', true)).toBe(
      'Question 7 went back to the checkers. The paper left the Ready list until it is checked. Give it to a checker with Auto assign all.',
    );
    expect(sentBackClearedWords('7', true, true)).toBe(
      'Question 7 came to Needs you, because its picture is missing and students cannot be shown it. The paper left the Ready list until it is settled.',
    );
    expect(sentBackClearedWords('?', false)).toBe('The question went back to the checkers. Give the paper to a checker with Auto assign all.');
  });
});

describe('sending a cleared question back', () => {
  it('calls hod_send_back_cleared with the trimmed note and reads off_ready', async () => {
    rpc.mockResolvedValueOnce({ data: { question_id: 'q1', paper_id: 'p1', off_ready: true }, error: null });
    await expect(realHodApi.sendBackCleared('q1', '  wrong year  ')).resolves.toEqual({ offReady: true });
    expect(rpc).toHaveBeenLastCalledWith('hod_send_back_cleared', { p_question_id: 'q1', p_note: 'wrong year' });
    rpc.mockResolvedValueOnce({ data: { off_ready: false }, error: null });
    await expect(realHodApi.sendBackCleared('q1', '')).resolves.toEqual({ offReady: false });
  });

  it('the test desk opens the question again and takes the paper off the Ready list', async () => {
    const fake = createGoLiveFake(() => undefined, (id) => id);
    const before = await fake.api.paperPreview(GL.chem);
    const ids = clearedIds(before.checks);
    expect(ids.length).toBe(2);
    expect(before.checks[0].ok).toBe(true);
    expect(before.checks[0].detail).toContain('(2 cleared by the computer)');
    // The preview's questions carry the tag too, so the yellow chips and Show me appear on the test desk.
    expect(markedIds('cleared', before.questions)).toEqual(ids);

    await expect(fake.api.sendBackCleared(ids[0], '')).resolves.toEqual({ offReady: true });
    expect((await fake.api.readyPapers()).some((p) => p.audit_paper_id === GL.chem)).toBe(false);
    // A second press has nothing to send back.
    await expect(fake.api.sendBackCleared(ids[0], '')).rejects.toThrow('not cleared by the computer');
  });
});

describe('the database change (20261218100000), pinned', () => {
  it('counts cleared questions as checked and lists them apart from "AI only"', () => {
    expect(migration).toContain('count(*) filter (where q.computer_cleared_at is null),');
    expect(migration).toContain('into v_ai_only, v_ai_only_ids, v_cleared, v_cleared_ids');
    expect(migration).toContain("'computer_cleared_ids', to_jsonb(v_cleared_ids)");
    expect(migration).toContain("' cleared by the computer)'");
  });

  it('wipes the tag whenever a question stops being passed', () => {
    expect(migration).toContain('before update of question_passed on public.audit_questions');
    expect(migration).toContain('new.computer_cleared_at := null;');
  });

  it('never clears Maths, held papers, papers on Ready, person-checked or auto-publishing questions', () => {
    for (const rule of ["then 'maths'", "then 'held_by_checker'", "then 'paper_on_ready_or_done'", "then 'person_checked'", "then 'would_auto_publish'"]) {
      expect(migration).toContain(rule);
    }
  });

  it('closes every new function to signed-out visitors; the pipeline steps are service role only', () => {
    expect(migration).toContain('revoke execute on function public.hod_send_back_cleared(uuid, text) from public, anon, authenticated;');
    expect(migration).toContain('grant execute on function public.hod_send_back_cleared(uuid, text) to authenticated;');
    expect(migration).toContain('revoke execute on function public.pipeline_computer_clear(uuid[], text) from public, anon, authenticated;');
    expect(migration).toContain('revoke execute on function public.pipeline_computer_clear_undo(text) from public, anon, authenticated;');
    expect(migration).not.toMatch(/grant execute on function public\.pipeline_computer_clear[^;]*to (anon|authenticated)/);
    expect(migration).toContain("if not public.is_hod() then");
  });

  it('never writes question words', () => {
    expect(migration).not.toMatch(/set[^;]*\bbody\s*=/i);
    expect(migration).not.toMatch(/set[^;]*\boptions\s*=/i);
  });
});
