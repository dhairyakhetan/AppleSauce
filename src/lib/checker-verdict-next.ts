/**
 * The pure half of "give the verdict and get the next question in ONE call"
 * (verifier_verdict_and_next / verifier_pass_and_next, 20261012970000).
 *
 * No network and no Supabase import here, so it is unit-tested on its own;
 * checker-api.ts wraps it around the RPC.
 *
 * Question text is never touched: `next.body`, `options`, `raw_ocr` and every
 * context row come through exactly as the server sent them.
 */

import type { ContextRow } from '@/lib/checker-context';
import type { CheckerQuestion, QuestionDiagram } from '@/lib/checker-api';
import { checkerSaveRoute, TYPO_NEEDS_VERSION } from '@/lib/checker-save';

/** A box the checker may empty on purpose: the server then stores "none" instead of keeping the old value. */
export type ClearableField = 'marks' | 'display_number';

export type VerdictAction = 'pass' | 'fix' | 'skip' | 'ask_help' | 'ask_ai_redo';

export interface VerdictAndNextInput {
  action: VerdictAction;
  /** The question just answered. */
  questionId: string;
  /** The paper being checked; the next question is claimed from it. */
  paperId: string;
  /** The version the checker saw (CheckerQuestion.version). Required for pass and fix. */
  version?: number | null;
  /** fix: what to change. */
  patch?: { body?: string | null; display_number?: string | null; marks?: number | null; options?: unknown[]; clear?: ClearableField[] };
  /** fix: the printed paper itself has a typo and the checker corrected it. */
  printedTypo?: boolean;
  typoNote?: string | null;
  /** ask_help and ask_ai_redo: why. ask_ai_redo needs one (the server refuses under 5 characters). */
  reason?: string | null;
  /** Also serve the questions the checker skipped (the "go through skipped" mode). */
  includeSkipped?: boolean;
}

/** The next question exactly as verifier_next_in_paper returns it, plus its context rows. */
export type NextQuestionWithContext = CheckerQuestion & {
  /** checker_question_context rows for this question; [] when it is not part of a larger one. */
  context: ContextRow[];
  /** How sure the computer was (whole percent, or null for none). Present only when the server sent it with the question;
   *  absent from an older function and for a question read the plain way. Seeded into the cache by checker-next-seed.ts. */
  ai_sure?: number | null;
  /** The stored diagram rows of the question, as verifier_question_diagrams returns them. Same rule as `ai_sure`. */
  diagrams?: unknown[];
};

export interface VerdictAndNext {
  verdict_ok: true;
  verdict: VerdictAction;
  /** The version a pass or fix ended on; null for skip and ask_help. */
  verdict_version: number | null;
  /** The next question of the same paper, already leased to the caller; null when none is left. */
  next: NextQuestionWithContext | null;
  /** The paper `next` belongs to; null when `next` is null. */
  next_paper_id: string | null;
}

const ACTIONS: readonly VerdictAction[] = ['pass', 'fix', 'skip', 'ask_help', 'ask_ai_redo'];

/**
 * The RPC parameters for verifier_verdict_and_next. Throws (before any network
 * call) for the one combination the server cannot take: a printed-typo fix with
 * no version, the same refusal checkerFixQuestion gives.
 */
export function verdictAndNextArgs(input: VerdictAndNextInput): Record<string, unknown> {
  if (!ACTIONS.includes(input.action)) throw new Error(`Unknown verdict: ${String(input.action)}`);
  if (input.action === 'fix' && checkerSaveRoute(input.version, Boolean(input.printedTypo)) === 'refuse') {
    throw new Error(TYPO_NEEDS_VERSION);
  }
  return {
    p_action: input.action,
    p_question_id: input.questionId,
    p_paper_id: input.paperId,
    p_expected_version: input.version ?? null,
    p_body: input.patch?.body ?? null,
    p_display_number: input.patch?.display_number ?? null,
    p_marks: input.patch?.marks ?? null,
    p_printed_typo: Boolean(input.printedTypo),
    p_typo_note: input.typoNote?.trim() || null,
    p_reason: input.reason ?? null,
    p_include_skipped: Boolean(input.includeSkipped),
    // Sent only when a box was emptied, so every other answer works with the older function too.
    ...(input.action === 'fix' && input.patch?.clear?.length ? { p_clear: input.patch.clear } : {}),
  };
}

/** Reads what the RPC returned. Throws when the server did not say the verdict was saved. */
export function normaliseVerdictAndNext(data: unknown): VerdictAndNext {
  const raw = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null | undefined;
  if (!raw || typeof raw !== 'object' || raw.verdict_ok !== true) {
    throw new Error('The answer could not be confirmed. Try again.');
  }
  const nextRaw = raw.next;
  let next: NextQuestionWithContext | null = null;
  if (nextRaw && typeof nextRaw === 'object' && typeof (nextRaw as { id?: unknown }).id === 'string') {
    const n = nextRaw as CheckerQuestion & { context?: unknown };
    next = { ...n, context: Array.isArray(n.context) ? (n.context as ContextRow[]) : [] };
  }
  const version = raw.verdict_version;
  return {
    verdict_ok: true,
    verdict: raw.verdict as VerdictAction,
    verdict_version: typeof version === 'number' ? version : null,
    next,
    next_paper_id: next && typeof raw.next_paper_id === 'string' ? raw.next_paper_id : null,
  };
}

/** How sure the computer was, as a whole percent from 0 to 100, or null when there is no number.
 *  The one reading of checker_question_ai_sure's answer, shared with the answer that carries it along with the next question. */
export function normaliseAiSure(data: unknown): number | null {
  if (typeof data !== 'number' || !Number.isFinite(data)) return null;
  return Math.min(100, Math.max(0, Math.round(data)));
}

/** The stored diagrams of a question, from the rows verifier_question_diagrams returns. A row with no plain object
 *  path inside the bucket is left out (never an absolute or climbing path). Not an array: no diagrams. */
export function normaliseQuestionDiagrams(rows: unknown): QuestionDiagram[] {
  if (!Array.isArray(rows)) return [];
  const out: QuestionDiagram[] = [];
  for (const r of rows as Array<Record<string, unknown>>) {
    if (!r || typeof r !== 'object') continue;
    const path = typeof r.storage_path === 'string' ? r.storage_path.trim() : '';
    if (!path || path.startsWith('/') || path.includes('..')) continue;
    const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    out.push({
      id: typeof r.figure_id === 'string' && r.figure_id ? r.figure_id : path,
      path,
      page: num(r.page),
      ord: num(r.ord) ?? 0,
      width: num(r.width),
      height: num(r.height),
      kind: typeof r.kind === 'string' && r.kind ? r.kind : 'diagram',
      caption: typeof r.caption === 'string' && r.caption.trim() ? r.caption.trim() : null,
      fromStem: r.from_stem === true,
    });
  }
  return out;
}
