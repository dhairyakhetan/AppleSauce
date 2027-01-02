/**
 * The HOD desk's go-live side (2026-10-12): Needs you, Ready to go live, the
 * preview flow, Student uploads, Live papers, the route trail and the desk
 * counts. Types and the normalisers that turn each RPC's rows into them, plus
 * the small pure rules (the four checks, the header fields, the filters).
 *
 * Pure, no Supabase client, so it is tested without a login. The RPC calls
 * themselves are in hod-api.ts. Question text is passed through untouched:
 * never trimmed, cleaned or re-cased.
 *
 * Every word on screen is plain: "checks", "left out", never "bucket" or "RPC".
 */

import { createContext, useContext, useEffect } from 'react';
import { normaliseOptions, type ReviewOption } from '@/lib/admin-approval-shape';
import { marksTextInvalid } from '@/lib/hod-desk';
import { optionsChange, type EditableOption } from '@/lib/option-editing';
import { isSlowError, SLOW_WORDS } from '@/lib/checker-timeout';
import { isNotSwitchedOn } from '@/lib/paper-asks';
import { classGrade, ROMAN_CLASSES } from '@/lib/class-label';

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
};
const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const bool = (v: unknown): boolean => v === true || v === 'true';
const strList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [];
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** A function returning `table(...)` may arrive as an array, or a jsonb array; one object is one row. */
function asRows(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') return [v];
  return [];
}

// ------------------------------------------------------------ the route trail

export type TrailStage = 'read' | 'checking' | 'needs_you' | 'ready' | 'live';

/** The five stops, in order, in the words the pipeline page uses. */
export const TRAIL_STAGES: { key: TrailStage; label: string; hint: string }[] = [
  { key: 'read', label: 'Read', hint: 'The computer has read the paper.' },
  { key: 'checking', label: 'Checking by students', hint: 'Students are checking the questions.' },
  { key: 'needs_you', label: 'Needs you', hint: 'Questions only an HOD can settle.' },
  { key: 'ready', label: 'Ready', hint: 'Every question is settled. It waits for your yes.' },
  { key: 'live', label: 'Live', hint: 'On the site for visitors.' },
];

export function stageIndex(stage: TrailStage): number {
  return Math.max(0, TRAIL_STAGES.findIndex((s) => s.key === stage));
}

export function isTrailStage(v: unknown): v is TrailStage {
  return TRAIL_STAGES.some((s) => s.key === v);
}

/** For screen readers: "Where it is: step 3 of 5, Needs you." */
export function trailSentence(stage: TrailStage): string {
  const i = stageIndex(stage);
  return `Where it is: step ${i + 1} of ${TRAIL_STAGES.length}, ${TRAIL_STAGES[i].label}.`;
}

export interface HodTrailRow {
  audit_paper_id: string;
  stage: TrailStage;
  total: number;
  passed: number;
  checking: number;
  needs_you: number;
  set_aside: number;
  title: string | null;
  subject: string | null;
  cls: string | null;
  school: string | null;
  is_live: boolean;
}

export function normaliseTrail(raw: unknown): HodTrailRow[] {
  const out: HodTrailRow[] = [];
  for (const x of asRows(raw)) {
    const r = obj(x);
    const id = str(r.audit_paper_id);
    if (!id || !isTrailStage(r.stage)) continue;
    out.push({
      audit_paper_id: id,
      stage: r.stage,
      total: num(r.total),
      passed: num(r.passed),
      checking: num(r.checking),
      needs_you: num(r.needs_you),
      set_aside: num(r.set_aside),
      title: str(r.title),
      subject: str(r.subject),
      cls: str(r.cls),
      school: str(r.school),
      is_live: bool(r.is_live),
    });
  }
  return out;
}

/** The trail rows by paper, so a list row finds its stop in one lookup. */
export function trailByPaper(rows: HodTrailRow[]): Map<string, HodTrailRow> {
  return new Map(rows.map((r) => [r.audit_paper_id, r]));
}

// ----------------------------------------------------------------- desk counts

export interface HodDeskCounts {
  read: number;
  checking: number;
  needs_you: number;
  ready: number;
  ready_ok: number;
  approved: number;
  needs_you_questions: number;
  live: number;
  hidden: number;
  student_uploads_pending: number;
}

export function normaliseDeskCounts(raw: unknown): HodDeskCounts {
  const r = obj(Array.isArray(raw) ? raw[0] : raw);
  return {
    read: num(r.read),
    checking: num(r.checking),
    needs_you: num(r.needs_you),
    ready: num(r.ready),
    ready_ok: num(r.ready_ok),
    approved: num(r.approved),
    needs_you_questions: num(r.needs_you_questions),
    live: num(r.live),
    hidden: num(r.hidden),
    student_uploads_pending: num(r.student_uploads_pending),
  };
}

// ------------------------------------------------------------------ the checks

export type CheckKey = 'questions_checked' | 'pictures_present' | 'header_complete' | 'scanner_junk_gone';

/** The four checks, in the order the server always sends them, with the short name used on chips. */
export const CHECKS: { key: CheckKey; label: string; short: string; fixHint: string }[] = [
  {
    key: 'questions_checked',
    label: 'Every question is checked',
    short: 'Every question checked',
    fixHint: 'Settle the questions that are still open: pass them, fix them or leave them out.',
  },
  {
    key: 'pictures_present',
    label: 'Pictures are in place',
    short: 'Pictures present',
    fixHint: 'Pictures are copied to the site by themselves when the paper is opened here. Press Show me to see which question, or Try again.',
  },
  {
    key: 'header_complete',
    label: 'Paper details are complete',
    short: 'Header complete',
    fixHint: 'Fill in the missing details in the Details step.',
  },
  {
    key: 'scanner_junk_gone',
    label: 'No scanner junk left',
    short: 'Scanner junk gone',
    fixHint: 'Fix the words of each marked question, or leave it out.',
  },
];

export interface HodCheck {
  key: CheckKey;
  label: string;
  ok: boolean;
  detail: string;
  /** Questions passed by the AI with no person checking them (the questions check only). */
  ai_only?: number;
  /**
   * Which questions those are, in paper order (20261126310000_hod_checks_ai_only_ids.sql). Missing, not empty, while
   * the database file is not pasted: the screen then only has the count and says so.
   */
  ai_only_ids?: string[];
  /**
   * Questions the computer cleared (AI auto-clear, 20261218100000). They count as checked: the HOD's Publish is their
   * person check. Missing before that database file is applied.
   */
  computer_cleared?: number;
  /** Which questions those are, in paper order. */
  computer_cleared_ids?: string[];
}

/**
 * Always exactly the four checks, in order. A check the server did not send (or a
 * payload that is not a list) comes back NOT ok with a plain "did not load" note, so
 * a broken read can never turn a red paper green.
 */
export function normaliseChecks(raw: unknown): HodCheck[] {
  const byKey = new Map<string, Record<string, unknown>>();
  for (const x of list(raw)) {
    const r = obj(x);
    const k = str(r.key);
    if (k) byKey.set(k, r);
  }
  return CHECKS.map((c) => {
    const r = byKey.get(c.key);
    if (!r) return { key: c.key, label: c.label, ok: false, detail: 'This check did not load. Refresh the page.' };
    const out: HodCheck = { key: c.key, label: str(r.label) ?? c.label, ok: r.ok === true, detail: plainCheckDetail(c.key, str(r.detail) ?? '') };
    if (c.key === 'questions_checked' && num(r.ai_only) > 0) out.ai_only = num(r.ai_only);
    if (c.key === 'questions_checked' && Array.isArray(r.ai_only_ids)) out.ai_only_ids = strList(r.ai_only_ids);
    if (c.key === 'questions_checked' && num(r.computer_cleared) > 0) out.computer_cleared = num(r.computer_cleared);
    if (c.key === 'questions_checked' && Array.isArray(r.computer_cleared_ids)) out.computer_cleared_ids = strList(r.computer_cleared_ids);
    return out;
  });
}

/** What the paper details still miss, in the check's own words ("year, time allowed"), or null when nothing is missing. */
export function missingDetails(checks: Pick<HodCheck, 'key' | 'ok' | 'detail'>[]): string | null {
  const c = checks.find((x) => x.key === 'header_complete');
  return (c && !c.ok && /^Missing: (.+?)\.?$/.exec(c.detail)?.[1]) || null;
}

/** The sentence under the questions check when some questions were passed by the AI only. When the database says which
 *  ones (`marked`), each is marked "AI only" on the paper and Show me walks through them. Before that database file is
 *  pasted only the count is known, so it says what the HOD can do instead. */
export function aiOnlyText(count: number, marked = false): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  const which = count === 1 ? '1 question was' : `${count} questions were`;
  if (marked) {
    return `${which} passed by the AI with no person checking. ${count === 1 ? 'It is' : 'Each one is'} marked "AI only" on the paper. Leave ${count === 1 ? 'it' : 'them'} out, or use Publish anyway if the paper cannot wait.`;
  }
  return `${which} passed by the AI with no person checking. This screen cannot point to ${count === 1 ? 'it' : 'them'} yet. Tell the owner, or use Publish anyway if the paper cannot wait.`;
}

/** The ids of the questions checked by the AI only, or null when the database does not say which (not pasted yet). */
export function aiOnlyIds(checks: HodCheck[]): string[] | null {
  const c = checks.find((x) => x.key === 'questions_checked');
  return c && Array.isArray(c.ai_only_ids) ? c.ai_only_ids : null;
}

/** The ids of the questions the computer cleared (empty when none, or before the database file is applied). */
export function clearedIds(checks: HodCheck[]): string[] {
  const c = checks.find((x) => x.key === 'questions_checked');
  return c && Array.isArray(c.computer_cleared_ids) ? c.computer_cleared_ids : [];
}

/**
 * The sentence under the questions check when the computer cleared some questions (owner, 18 Dec 2026). They count as
 * checked; the HOD's look is the person check, and any one can go back to the checkers.
 */
export function clearedText(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  const which = count === 1 ? '1 question was' : `${count} questions were`;
  return `${which} cleared by the computer with no student check. ${count === 1 ? 'It is' : 'Each one is'} tagged "Cleared by computer" on the paper. Read ${count === 1 ? 'it' : 'them'} before you publish, and send any that need a person back to the checkers.`;
}

/**
 * The question numbers of the questions with scanner marks, in words. The database names a question it could not
 * number "?", which read as "question ?, ?" on screen. Each unnumbered one is counted instead:
 * ["3", "?", "?"] is "question 3 and 2 questions with no number".
 */
export function junkNumbersText(numbers: Array<string | null | undefined>): string {
  const known = numbers.map((n) => (n ?? '').trim()).filter((n) => n !== '' && n !== '?');
  const unknown = numbers.length - known.length;
  const parts: string[] = [];
  if (known.length > 0) parts.push(`${known.length === 1 ? 'question' : 'questions'} ${known.join(', ')}`);
  if (unknown > 0) parts.push(unknown === 1 ? '1 question with no number' : `${unknown} questions with no number`);
  return parts.join(' and ');
}

/**
 * The scanner check's sentence comes from the database as "... scanner marks (question 3, ?, ?)". Say it plainly
 * when a number is missing. Any other check, or a sentence without that shape, is passed through as written.
 */
export function plainCheckDetail(key: string, detail: string): string {
  if (key !== 'scanner_junk_gone') return detail;
  return detail.replace(/\(questions? ([^)]*)\)/, (whole, list: string) => {
    if (!list.includes('?')) return whole;
    return `(${junkNumbersText(list.split(',').map((x) => x.trim()))})`;
  });
}

/** Why a paper cannot go live yet, one plain sentence per failed check, from the check's own words. */
export function blockedReasons(checks: HodCheck[]): string[] {
  return failedChecks(checks).map((c) => (c.detail.trim() !== '' ? `${c.label}: ${c.detail}` : c.label));
}

/** The line above the Ready list: how many can go live, and how many are blocked. */
export function readySummaryText(total: number, ok: number): string {
  const blocked = Math.max(0, total - ok);
  if (total === 0) return 'No paper is ready yet.';
  if (ok === 0) return blocked === 1 ? 'None can go live yet. 1 paper is blocked.' : `None can go live yet. ${blocked} papers are blocked.`;
  const live = ok === 1 ? '1 paper can go live now' : `${ok} papers can go live now`;
  if (blocked === 0) return `${live}.`;
  return `${live}. ${blocked === 1 ? '1 other is' : `${blocked} others are`} blocked, with the reason under each.`;
}

/** True only when all four checks are there and every one is ok. This is what enables Publish. */
export function allChecksPass(checks: HodCheck[] | null | undefined): boolean {
  return Array.isArray(checks) && checks.length === CHECKS.length && checks.every((c) => c.ok === true);
}

export function failedChecks(checks: HodCheck[]): HodCheck[] {
  return checks.filter((c) => !c.ok);
}

export function checkShort(key: string): string {
  return CHECKS.find((c) => c.key === key)?.short ?? key;
}

export function checkFixHint(key: string): string {
  return CHECKS.find((c) => c.key === key)?.fixHint ?? '';
}

/** "Not yet: 2 checks to fix" / "All four checks pass". */
export function checksSummary(checks: HodCheck[]): string {
  const bad = failedChecks(checks).length;
  if (bad === 0 && allChecksPass(checks)) return 'All four checks pass';
  return bad === 1 ? '1 check to fix' : `${bad} checks to fix`;
}

// --------------------------------------------------------------- Needs you

export interface HodNeedsYouPaper {
  audit_paper_id: string;
  title: string;
  subject: string | null;
  cls: string | null;
  school: string | null;
  is_live: boolean;
  escalated: number;
  admin_bucket: number;
  total: number;
}

export function paperTitleOf(r: { title?: string | null; subject?: string | null; cls?: string | null; school?: string | null }): string {
  if (r.title && r.title.trim()) return r.title;
  const bits = [r.subject, r.cls ? `Class ${r.cls}` : null, r.school].filter(Boolean);
  return bits.length ? bits.join(' · ') : 'Untitled paper';
}

export function normaliseNeedsYouPapers(raw: unknown): HodNeedsYouPaper[] {
  const out: HodNeedsYouPaper[] = [];
  for (const x of asRows(raw)) {
    const r = obj(x);
    const id = str(r.audit_paper_id);
    if (!id) continue;
    out.push({
      audit_paper_id: id,
      title: paperTitleOf({ title: str(r.title), subject: str(r.subject), cls: str(r.cls), school: str(r.school) }),
      subject: str(r.subject),
      cls: str(r.cls),
      school: str(r.school),
      is_live: bool(r.is_live),
      escalated: num(r.escalated),
      admin_bucket: num(r.admin_bucket),
      total: num(r.total),
    });
  }
  return out;
}

/** Questions waiting for the HOD on one paper. */
export function waitingOn(p: Pick<HodNeedsYouPaper, 'escalated' | 'admin_bucket'>): number {
  return p.escalated + p.admin_bucket;
}

export type NeedsBucket = 'escalated' | 'admin';

export interface HodNeedsQuestion {
  id: string;
  paper_id: string;
  ord: number;
  kind: string;
  parent_id: string | null;
  number_path: string | null;
  display_number: string | null;
  instructions: string | null;
  body: string;
  options: ReviewOption[];
  /** The options exactly as stored, so a Fix sends back what it was given. */
  options_raw: unknown;
  marks: number | null;
  figure_path: string | null;
  state: string;
  version: number;
  flag_reasons: string[];
  review_bucket: NeedsBucket | null;
  live_bank_question_id: string | null;
  ai_decision: string | null;
  ai_review_reason: string | null;
  /** A student asked for the AI to redo this question (20261118100000): 'requested' waits for the HOD, 'approved' means "needs AI review", 'redone' means the AI has redone it. null for an ordinary help request. */
  ai_redo_state: AiRedoState | null;
  ai_redo_reason: string | null;
  /** An HOD sent this question to the AI (hod_send_to_ai, 20261127140000), not a student's request an HOD agreed to. False before that file is pasted. */
  ai_redo_by_hod: boolean;
  page: number | null;
  page_path: string | null;
  snippet_path: string | null;
  escalated_by: string | null;
  escalated_by_name: string | null;
  escalated_at: string | null;
  reason: string | null;
}

export type AiRedoState = 'requested' | 'approved' | 'redone';

function aiRedoState(v: unknown): AiRedoState | null {
  return v === 'requested' || v === 'approved' || v === 'redone' ? v : null;
}

export function normaliseNeedsQuestion(raw: unknown): HodNeedsQuestion | null {
  const r = obj(raw);
  const id = str(r.id);
  const paper = str(r.paper_id);
  if (!id || !paper) return null;
  const bucket = r.review_bucket === 'escalated' || r.review_bucket === 'admin' ? r.review_bucket : null;
  return {
    id,
    paper_id: paper,
    ord: num(r.ord),
    kind: str(r.kind) ?? 'question',
    parent_id: str(r.parent_id),
    number_path: str(r.number_path),
    display_number: str(r.display_number),
    instructions: str(r.instructions),
    // The words are passed through untouched.
    body: typeof r.body === 'string' ? r.body : '',
    options: normaliseOptions(r.options),
    options_raw: r.options ?? null,
    marks: numOrNull(r.marks),
    figure_path: str(r.figure_path),
    state: str(r.state) ?? 'open',
    version: num(r.version),
    flag_reasons: strList(r.flag_reasons),
    review_bucket: bucket,
    live_bank_question_id: str(r.live_bank_question_id),
    ai_decision: str(r.ai_decision),
    ai_review_reason: str(r.ai_review_reason),
    ai_redo_state: aiRedoState(r.ai_redo_state),
    ai_redo_reason: str(r.ai_redo_reason),
    ai_redo_by_hod: r.ai_redo_by_hod === true,
    page: numOrNull(r.page) || null,
    page_path: str(r.page_path),
    snippet_path: str(r.snippet_path),
    escalated_by: str(r.escalated_by),
    escalated_by_name: str(r.escalated_by_name),
    escalated_at: str(r.escalated_at),
    reason: str(r.reason),
  };
}

export function normaliseNeedsQuestions(raw: unknown): HodNeedsQuestion[] {
  return list(raw)
    .map(normaliseNeedsQuestion)
    .filter((q): q is HodNeedsQuestion => q !== null)
    .sort((a, b) => a.ord - b.ord);
}

/** One step in a question's story on the "Send to AI" tab (hod_ai_redo_list, 20261119200000): a line of its history log since the student asked. */
export interface HodAiRedoStep {
  at: string;
  /** The raw action word, turned into plain words by `aiRedoStepWords`. */
  action: string;
  who: string | null;
  note: string | null;
  /** Only when the step changed the question's words: what it said before and after, as stored. */
  before: string | null;
  after: string | null;
  /** The step was taken back afterwards. */
  undone: boolean;
}

/** Plain words for a history action on the "Send to AI" tab. The AI's own steps are named so they read as part of the flow once they exist. */
export function aiRedoStepWords(action: string): string {
  switch (action) {
    case 'checker_ask_ai_redo':
      return 'A student asked for the AI to redo it';
    case 'hod_ai_redo_approve':
      return 'An HOD agreed: it needs AI review';
    case 'hod_send_to_ai':
      return 'An HOD sent it to the AI';
    case 'hod_send_to_ai_with_paper':
      return 'An HOD sent it to the AI with the whole paper';
    case 'hod_undo_send_to_ai':
      return 'The HOD took it back';
    case 'hod_ai_redo_decline':
      return 'An HOD said no: it stays with the HOD';
    case 'ai_redo_read':
      return 'The AI read it again';
    case 'ai_redo_edit':
    case 'ai_redo_done':
      return 'The AI redid it';
    case 'hod_send_back':
      return 'Sent back to the students to check';
    case 'checker_fix':
    case 'admin_edit_bank_question':
      return 'The words were edited';
    case 'checker_pass':
      return 'Marked as right';
    default:
      return action.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  }
}

/** One line of the "Send to AI" tab (hod_ai_redo_list, 20261119200000): a question a student asked to send back, one an HOD approved for the AI to redo, or one the AI has redone. */
export interface HodAiRedoItem {
  id: string;
  paper_id: string;
  paper_title: string;
  ord: number;
  display_number: string | null;
  number_path: string | null;
  /** The question exactly as stored; shown as written. */
  body: string;
  marks: number | null;
  /** 'requested' waits for the HOD's yes or no, 'approved' waits for the AI, 'redone' has been redone. */
  state: 'requested' | 'approved' | 'redone';
  /** The reason given: a student's, or the HOD's when `asked_by_hod`. */
  reason: string | null;
  /** What the HOD typed when approving, if anything. */
  note: string | null;
  asked_by_name: string | null;
  /** An HOD sent it straight to the AI (20261127140000); there was no student request. */
  asked_by_hod: boolean;
  asked_at: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  /** The question was set aside so the paper could go live. */
  set_aside: boolean;
  /** The paper is a frozen live Maths copy. The HOD desk leaves those out, so Yes and No are refused on them. */
  live_copy: boolean;
  /** Everything that happened to it since the student asked, oldest first. */
  trail: HodAiRedoStep[];
}

function normaliseAiRedoTrail(raw: unknown): HodAiRedoStep[] {
  const out: HodAiRedoStep[] = [];
  for (const x of asRows(raw)) {
    const r = obj(x);
    const at = str(r.at);
    const action = str(r.action);
    if (!at || !action) continue;
    out.push({
      at,
      action,
      who: str(r.who),
      note: str(r.note),
      before: typeof r.before === 'string' ? r.before : null,
      after: typeof r.after === 'string' ? r.after : null,
      undone: r.undone === true,
    });
  }
  return out.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
}

export function normaliseAiRedoList(raw: unknown): HodAiRedoItem[] {
  const out: HodAiRedoItem[] = [];
  for (const x of asRows(raw)) {
    const r = obj(x);
    const id = str(r.id);
    const paper = str(r.paper_id);
    const state = r.ai_redo_state === 'requested' || r.ai_redo_state === 'approved' || r.ai_redo_state === 'redone' ? r.ai_redo_state : null;
    if (!id || !paper || !state) continue;
    out.push({
      id,
      paper_id: paper,
      paper_title: paperTitleOf({ title: str(r.paper_title), subject: str(r.subject), cls: str(r.cls), school: str(r.school) }),
      ord: num(r.ord),
      display_number: str(r.display_number),
      number_path: str(r.number_path),
      body: typeof r.body === 'string' ? r.body : '',
      marks: numOrNull(r.marks),
      state,
      reason: str(r.ai_redo_reason),
      note: str(r.ai_redo_note),
      asked_by_name: str(r.asked_by_name),
      asked_by_hod: r.asked_by_hod === true,
      asked_at: str(r.asked_at),
      decided_by_name: str(r.decided_by_name),
      decided_at: str(r.decided_at),
      set_aside: r.question_state === 'set_aside',
      live_copy: r.paper_source === 'live_copy',
      trail: normaliseAiRedoTrail(r.trail),
    });
  }
  return out;
}

/** "Sent up by a student" for the escalated pile, "Flagged by the computer" for the other. */
export function whyItNeedsYou(
  q: Pick<HodNeedsQuestion, 'review_bucket' | 'escalated_by_name' | 'reason' | 'ai_review_reason'> &
    Partial<Pick<HodNeedsQuestion, 'ai_redo_state' | 'ai_redo_reason' | 'ai_redo_by_hod'>>,
): string {
  // An HOD sent it to the AI themselves: the reason is the HOD's, whatever pile the question sits in.
  if (q.ai_redo_by_hod && q.ai_redo_state === 'approved') {
    return q.ai_redo_reason ? `An HOD sent this to the AI to be read again: ${q.ai_redo_reason}` : 'An HOD sent this to the AI to be read again.';
  }
  if (q.review_bucket === 'escalated') {
    const who = q.escalated_by_name ?? 'A student';
    const why = q.ai_redo_reason ?? q.reason;
    if (q.ai_redo_state === 'requested') {
      return why
        ? `${who} wants the AI to read this question again: ${why}`
        : `${who} wants the AI to read this question again and gave no reason.`;
    }
    if (q.ai_redo_state === 'approved') {
      return why ? `Marked "needs AI review". ${who} said: ${why}` : 'Marked "needs AI review".';
    }
    if (q.ai_redo_state === 'redone') {
      return 'The AI has read this question again. Please check the new version.';
    }
    return q.reason ? `${who} asked you: ${q.reason}` : `${who} sent this up and gave no reason.`;
  }
  return q.ai_review_reason ?? 'The computer could not settle this one, so it came to you.';
}

/** Send back works on a question a student sent up. The other pile has no send-back. */
export function canSendBack(q: Pick<HodNeedsQuestion, 'review_bucket'>): boolean {
  return q.review_bucket === 'escalated';
}

// ------------------------------------------------------------- Ready to go live

export interface HodReadyPaper {
  audit_paper_id: string;
  title: string;
  subject: string | null;
  cls: string | null;
  school: string | null;
  question_count: number;
  passed_count: number;
  /** Questions set aside on purpose; they do not go live. */
  left_out: number;
  checks: HodCheck[];
  board: string | null;
  year: string | null;
  exam: string | null;
  kind: 'new' | 'retro';
  queued_at: string | null;
  all_ok: boolean;
  is_live: boolean;
}

export function normaliseReadyPapers(raw: unknown): HodReadyPaper[] {
  const out: HodReadyPaper[] = [];
  for (const x of asRows(raw)) {
    const r = obj(x);
    const id = str(r.audit_paper_id);
    if (!id) continue;
    const checks = normaliseChecks(r.checks);
    out.push({
      audit_paper_id: id,
      title: paperTitleOf({ title: str(r.title), subject: str(r.subject), cls: str(r.cls), school: str(r.school) }),
      subject: str(r.subject),
      cls: str(r.cls),
      school: str(r.school),
      question_count: num(r.question_count),
      passed_count: num(r.passed_count),
      left_out: num(r.left_out),
      checks,
      board: str(r.board),
      year: str(r.year),
      exam: str(r.exam),
      kind: r.kind === 'retro' ? 'retro' : 'new',
      queued_at: str(r.queued_at),
      // Our own reading of the four checks wins over the server's flag.
      all_ok: allChecksPass(checks),
      is_live: bool(r.is_live),
    });
  }
  return out;
}

// ------------------------------------------------------------------- the preview

export type PreviewState = 'passed' | 'open' | 'set_aside' | 'section';

export interface PreviewQuestion {
  id: string;
  ord: number;
  kind: string;
  parent_id: string | null;
  section_label: string | null;
  number_path: string | null;
  display_number: string | null;
  instructions: string | null;
  body: string;
  options: ReviewOption[];
  /** The options exactly as stored, so an edit sends back what it was given. */
  options_raw: unknown;
  marks: number | null;
  /** A picture already on the site (paper-figures bucket). */
  figure_path: string | null;
  /** The picture the checkers kept, in the private bucket. */
  figure_storage_path: string | null;
  has_picture: boolean;
  picture_staged: boolean;
  page: number | null;
  state: PreviewState;
  version: number;
  review_bucket: string | null;
  flag_reasons: string[];
  set_aside_reason: string | null;
  scanner_junk: boolean;
  /** The OR group the live page draws an "OR" between (20261126320000). Missing before that database file is pasted. */
  alternative_group?: string | null;
  /** The paper's own word for this OR choice ("Either", a repeated number), shown small as on the live page. */
  alternative_label?: string | null;
  /** Passed by the AI with no person checking (from the questions check's ai_only_ids). False when the server does not say. */
  ai_only?: boolean;
  /** Cleared by the computer (from the questions check's computer_cleared_ids). Tagged yellow; the HOD can send it back. */
  computer_cleared?: boolean;
}

export interface PreviewHeader {
  school: string | null;
  school_raw: string | null;
  is_board_paper: boolean | null;
  has_school: boolean | null;
  cls: string | null;
  subject: string | null;
  board: string | null;
  year: string | null;
  exam: string | null;
  marks: number | null;
  allowed_time_minutes: number | null;
  general_instructions: string | null;
  incomplete_note: string | null;
  /** The HOD says the printed paper has no general instructions, so a blank passes the details check. */
  instructions_not_printed: boolean;
  /** The HOD says the printed paper gives no time allowed, so a blank passes the details check. */
  time_not_printed: boolean;
}

export interface PreviewPaper {
  audit_paper_id: string;
  title: string;
  approval_state: string | null;
  kind: 'new' | 'retro';
  queued_at: string | null;
  live_bank_paper_id: string | null;
  is_live: boolean;
  page_count: number;
  header: PreviewHeader;
  marks_from_questions: number | null;
  approval_note: string | null;
  /**
   * The database accepts "Leave it out" on every question of this paper (20261126300000, flagged by the preview in
   * 20261126320000). False before those files are pasted: then only questions that came to the HOD can be left out.
   */
  leave_out_any: boolean;
}

export interface HodPreview {
  paper: PreviewPaper;
  questions: PreviewQuestion[];
  counts: { total: number; passed: number; open: number; set_aside: number };
  pages: { page: number; object_path: string }[];
  checks: HodCheck[];
}

function triState(v: unknown): boolean | null {
  if (v === true || v === 'true') return true;
  if (v === false || v === 'false') return false;
  return null;
}

export function normalisePreviewQuestion(raw: unknown): PreviewQuestion | null {
  const r = obj(raw);
  const id = str(r.id);
  if (!id) return null;
  const state: PreviewState = r.state === 'passed' || r.state === 'set_aside' || r.state === 'section' ? r.state : 'open';
  return {
    id,
    ord: num(r.ord),
    kind: str(r.kind) ?? 'question',
    parent_id: str(r.parent_id),
    section_label: str(r.section_label),
    number_path: str(r.number_path),
    display_number: str(r.display_number),
    instructions: str(r.instructions),
    body: typeof r.body === 'string' ? r.body : '',
    options: normaliseOptions(r.options),
    options_raw: r.options ?? null,
    marks: numOrNull(r.marks),
    figure_path: str(r.figure_path),
    figure_storage_path: str(r.figure_storage_path),
    has_picture: bool(r.has_picture),
    picture_staged: bool(r.picture_staged),
    page: numOrNull(r.page) || null,
    state,
    version: num(r.version),
    review_bucket: str(r.review_bucket),
    flag_reasons: strList(r.flag_reasons),
    set_aside_reason: str(r.set_aside_reason),
    scanner_junk: bool(r.scanner_junk),
    alternative_group: str(r.alternative_group),
    alternative_label: str(r.alternative_label),
    ai_only: false,
    computer_cleared: false,
  };
}

export function normalisePreviewHeader(raw: unknown): PreviewHeader {
  const h = obj(raw);
  const year = str(h.year);
  return {
    school: str(h.school),
    school_raw: str(h.school_raw),
    is_board_paper: triState(h.is_board_paper),
    has_school: triState(h.has_school),
    cls: str(h.cls),
    subject: str(h.subject),
    board: str(h.board),
    year: year && year !== 'year-unknown' ? year : null,
    exam: str(h.exam),
    marks: numOrNull(h.marks),
    allowed_time_minutes: numOrNull(h.allowed_time_minutes),
    general_instructions: str(h.general_instructions),
    incomplete_note: str(h.incomplete_note),
    instructions_not_printed: bool(h.instructions_not_printed),
    time_not_printed: bool(h.time_not_printed),
  };
}

/** Counts from the question rows themselves, used when the server sends none. */
export function countQuestions(qs: PreviewQuestion[]): HodPreview['counts'] {
  const real = qs.filter((q) => q.kind === 'question' && q.state !== 'section');
  return {
    total: real.length,
    passed: real.filter((q) => q.state === 'passed').length,
    open: real.filter((q) => q.state === 'open').length,
    set_aside: real.filter((q) => q.state === 'set_aside').length,
  };
}

export function normalisePreview(raw: unknown): HodPreview {
  const r = obj(Array.isArray(raw) ? raw[0] : raw);
  const p = obj(r.paper);
  const id = str(p.audit_paper_id);
  if (!id) throw new Error('The paper preview came back incomplete.');
  const checks = normaliseChecks(r.checks);
  const aiOnly = new Set(aiOnlyIds(checks) ?? []);
  const cleared = new Set(clearedIds(checks));
  const questions = list(r.questions)
    .map(normalisePreviewQuestion)
    .filter((q): q is PreviewQuestion => q !== null)
    .map((q) => (aiOnly.has(q.id) ? { ...q, ai_only: true } : q))
    .map((q) => (cleared.has(q.id) ? { ...q, computer_cleared: true } : q))
    .sort((a, b) => a.ord - b.ord);
  const c = obj(r.counts);
  const fromRows = countQuestions(questions);
  const counts = r.counts
    ? { total: num(c.total), passed: num(c.passed), open: num(c.open), set_aside: num(c.set_aside) }
    : fromRows;
  return {
    paper: {
      audit_paper_id: id,
      title: paperTitleOf({ title: str(p.title) }),
      approval_state: str(p.approval_state),
      kind: p.kind === 'retro' ? 'retro' : 'new',
      queued_at: str(p.queued_at),
      live_bank_paper_id: str(p.live_bank_paper_id),
      is_live: bool(p.is_live),
      page_count: num(p.page_count),
      header: normalisePreviewHeader(p.header),
      marks_from_questions: numOrNull(p.marks_from_questions),
      approval_note: str(p.approval_note),
      leave_out_any: p.leave_out_any === true,
    },
    questions,
    counts,
    pages: list(r.pages)
      .map((x) => obj(x))
      .map((x) => ({ page: num(x.page), object_path: str(x.object_path) ?? '' }))
      .filter((x) => x.object_path !== ''),
    checks,
  };
}

/**
 * Publish is allowed when all four checks pass AND, if any question is left out, the HOD
 * has ticked that they know. Left-out questions do not fail a check; they need this tick.
 */
export function canPublishNow(checks: HodCheck[], leftOut: number, confirmedLeftOut: boolean, waiting: boolean): boolean {
  return waiting && allChecksPass(checks) && (leftOut <= 0 || confirmedLeftOut);
}

// ------------------------------------------------------------ Publish anyway (owner, 14 Nov 2026)

/* "allow me to ignore and pass as an override". When a check fails, an HOD or admin may still publish by ticking a box
   and typing why. The reason and the checks skipped are saved in the paper's history by the database function
   hod_publish_anyway (supabase/migrations/20261114200000_publish_override.sql, pasted by the owner). Until it is pasted
   the call fails with "function not found" and the screen says it is not switched on yet; nothing is changed. */

/** The shortest reason that is accepted (the database enforces the same number). */
export const OVERRIDE_MIN_REASON = 10;
export const OVERRIDE_MAX_REASON = 500;

export const OVERRIDE_TICK_TEXT = 'I know this paper has a problem. I want to publish it anyway.';
export const OVERRIDE_REASON_LABEL = "Why are you publishing with this problem? This is saved in the paper's history.";

/** The line shown when the database file has not been pasted yet. Nothing was published or changed. */
export const OVERRIDE_NOT_ON_WORDS =
  'Publish anyway is not switched on yet. Nothing was published and nothing was changed. Tell the owner.';

/** Null when the reason is good enough; otherwise what is still needed, in plain words. */
export function overrideReasonProblem(reason: string): string | null {
  const n = reason.trim().length;
  if (n === 0) return `Write why, in at least ${OVERRIDE_MIN_REASON} characters.`;
  if (n < OVERRIDE_MIN_REASON) {
    const more = OVERRIDE_MIN_REASON - n;
    return `${more} more ${more === 1 ? 'character' : 'characters'} needed.`;
  }
  if (n > OVERRIDE_MAX_REASON) return `That is too long (${OVERRIDE_MAX_REASON} characters at most).`;
  return null;
}

/** Offered only when the paper is waiting and at least one check failed. A paper that passes uses the normal Publish. */
export function overrideOffered(checks: HodCheck[], waiting: boolean): boolean {
  return waiting && failedChecks(checks).length > 0;
}

/**
 * Publish anyway is enabled when the box is ticked, the reason is long enough, and any questions left out are
 * confirmed (that rule is the same as for a normal publish).
 */
export function canPublishAnywayNow(opts: {
  checks: HodCheck[];
  waiting: boolean;
  ticked: boolean;
  reason: string;
  leftOut: number;
  confirmedLeftOut: boolean;
}): boolean {
  return (
    overrideOffered(opts.checks, opts.waiting) &&
    opts.ticked &&
    overrideReasonProblem(opts.reason) === null &&
    (opts.leftOut <= 0 || opts.confirmedLeftOut)
  );
}

/** Why the Publish anyway button is still off, in plain words. Empty when it is on. */
export function overrideWhyOff(opts: { ticked: boolean; reason: string; leftOut: number; confirmedLeftOut: boolean }): string {
  if (!opts.ticked) return 'Tick the box to say you know about the problem.';
  const problem = overrideReasonProblem(opts.reason);
  if (problem) return problem;
  if (opts.leftOut > 0 && !opts.confirmedLeftOut) return 'Tick the box about the questions left out too.';
  return '';
}

/** The problems the check list found, as one sentence for the confirm box. */
export function overrideProblemsText(failed: Pick<HodCheck, 'label'>[]): string {
  const labels = failed.map((c) => c.label.replace(/\.$/, ''));
  if (labels.length === 0) return '';
  if (labels.length === 1) return `The check that failed: ${labels[0]}.`;
  return `The checks that failed: ${labels.join('; ')}.`;
}

/** What to show when Publish anyway did not go through. Not switched on is said plainly; everything else is the server's words. */
export function overrideErrorWords(err: unknown): string {
  if (isNotSwitchedOn(err)) return OVERRIDE_NOT_ON_WORDS;
  return notPublishedWords(err);
}

/**
 * "Not published" plus the server's sentence. The old line also said "The paper is still waiting for you", which
 * contradicted the server when the answer was "This paper is not waiting to go live" (HOD audit, 27 Nov 2026).
 */
export function notPublishedWords(err: unknown): string {
  return `Not published. Nothing was changed. ${errorWords(err)}`;
}

/** The line shown when "Put this paper on the Ready list" is not switched on in the database yet. */
export const QUEUE_NOT_ON_WORDS =
  'Putting a paper on the Ready list is not switched on yet. Nothing was changed. Tell the owner.';

/** What to show when "Put this paper on the Ready list" did not go through. */
export function queueErrorWords(err: unknown): string {
  if (isNotSwitchedOn(err)) return QUEUE_NOT_ON_WORDS;
  return errorWords(err);
}

/**
 * Is the paper on the Ready to go live list? A paper that was never put there (approval_state null) can still be opened and
 * edited in the preview, but it cannot be published until it is on the list: the server refuses with "not waiting to go live".
 */
export function paperIsQueued(approvalState: string | null | undefined): boolean {
  return approvalState === 'awaiting';
}

/** A paper that can be opened here but is not on the Ready list yet. */
export function paperNotOnList(paper: { approval_state: string | null; is_live: boolean; kind: string | null }): boolean {
  return paper.approval_state === null && !paper.is_live && paper.kind !== 'retro';
}

/** One paper that was published anyway: the small marker in Live papers and the line under it. */
export interface OverrideMark {
  audit_paper_id: string;
  live_bank_paper_id: string | null;
  at: string | null;
  by_name: string | null;
  reason: string;
  skipped: string[];
}

export function normaliseOverrideMarks(raw: unknown): OverrideMark[] {
  const out: OverrideMark[] = [];
  for (const x of asRows(raw)) {
    const r = obj(x);
    const id = str(r.audit_paper_id);
    if (!id) continue;
    out.push({
      audit_paper_id: id,
      live_bank_paper_id: str(r.live_bank_paper_id),
      at: str(r.at),
      by_name: str(r.by_name),
      reason: str(r.reason) ?? '',
      skipped: strList(r.skipped),
    });
  }
  return out;
}

export function overrideMarksByPaper(rows: OverrideMark[]): Map<string, OverrideMark> {
  return new Map(rows.map((m) => [m.audit_paper_id, m]));
}

/** "Published anyway. Skipped: Pictures are in place. Why: ..." (the who and when are added by the screen). */
export function overrideMarkDetail(m: Pick<OverrideMark, 'reason' | 'skipped'>): string {
  const parts: string[] = [];
  if (m.skipped.length > 0) parts.push(`Checks skipped: ${m.skipped.join('; ')}.`);
  if (m.reason.trim() !== '') parts.push(`Why: ${m.reason.trim()}`);
  return parts.join(' ');
}

/** The words next to the tick box. */
export function leftOutConfirmText(count: number): string {
  return count === 1
    ? 'I know 1 question is left out. It will not go live.'
    : `I know ${count} questions are left out. They will not go live.`;
}

/** The banner above Ready to go live: papers whose questions are all checked but that no queue run has
 *  put on the desk yet. Says nothing when the count is 0 or could not be read. */
export function unqueuedBannerListText(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  return count === 1
    ? '1 paper is fully checked but is not on this list yet. Open it below and put it on the list.'
    : `${count} papers are fully checked but are not on this list yet. Open each one below and put it on the list.`;
}

/** The banner when the server cannot name the papers (the database file is not pasted yet): only the count, and who to tell. */
export function unqueuedBannerText(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  return count === 1
    ? '1 more paper is fully checked but is not on this list yet. The owner adds it here. Tell the owner if it is still missing tomorrow.'
    : `${count} more papers are fully checked but are not on this list yet. The owner adds them here. Tell the owner if they are still missing tomorrow.`;
}

/**
 * Does a paper match what the HOD typed in the search box? Every word typed must appear in at least one of the fields
 * (title, school, class, subject, exam, year...), ignoring case. An empty search matches everything.
 */
export function matchesSearch(query: string, fields: (string | number | null | undefined)[]): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = fields
    .filter((f): f is string | number => f !== null && f !== undefined)
    .map((f) => String(f).toLowerCase())
    .join(' | ');
  return words.every((w) => hay.includes(w));
}

/** "3 questions left out", "1 question left out", or null when none are. */
export function leftOutText(count: number): string | null {
  if (count <= 0) return null;
  return count === 1 ? '1 question left out' : `${count} questions left out`;
}

type MarkedRow = Pick<PreviewQuestion, 'id' | 'kind' | 'parent_id' | 'state' | 'marks' | 'section_label' | 'instructions' | 'body' | 'alternative_group'>;

/**
 * The marks on the header against the marks of the passed questions, as a plain warning, or null when they agree or cannot
 * be compared. An OR counts once, by its biggest side. Quiet when the paper lets students choose ("attempt any four"), and
 * when some questions have no marks or are not passed, because then the sum is short (a sum that is too big still warns).
 */
export function marksMismatch(header: Pick<PreviewHeader, 'marks' | 'general_instructions'>, rows: MarkedRow[]): string | null {
  if (header.marks === null) return null;
  const real = rows.filter(isRealQuestion);
  if (!real.some((q) => q.state === 'passed' && q.marks !== null)) return null;
  const offersChoice = (words: string | null) => /\bany\b/i.test(words ?? '');
  if (
    offersChoice(header.general_instructions) ||
    rows.some((q) => offersChoice(q.section_label) || offersChoice(q.instructions) || (!isRealQuestion(q) && offersChoice(q.body)))
  )
    return null;
  const byId = new Map(real.map((q) => [q.id, q]));
  const partsHaveMarks = new Set(real.filter((q) => q.marks !== null).map((q) => q.parent_id));
  let sum = 0;
  let short = false;
  const orSides = new Map<string, Map<string, number>>();
  for (const q of real) {
    if (partsHaveMarks.has(q.id)) continue; // its parts carry the marks
    if (q.state !== 'passed' || q.marks === null) {
      short = true;
      continue;
    }
    // The question itself, or the one it is a part of, may be one side of an OR.
    let side: MarkedRow | undefined = q;
    for (let i = 0; i < 6 && side && !side.alternative_group; i++) side = side.parent_id ? byId.get(side.parent_id) : undefined;
    if (!side?.alternative_group) {
      sum += q.marks;
      continue;
    }
    const sides = orSides.get(side.alternative_group) ?? new Map<string, number>();
    sides.set(side.id, (sides.get(side.id) ?? 0) + q.marks);
    orSides.set(side.alternative_group, sides);
  }
  for (const sides of orSides.values()) sum += Math.max(...sides.values());
  if (Math.abs(header.marks - sum) < 0.0001 || (short && sum < header.marks)) return null;
  return `The header says ${header.marks} marks, but the questions add up to ${sum}${orSides.size > 0 ? ' (each OR counted once)' : ''}. Check which is right.`;
}

/** Depth of each row below its parent, for indenting sub-questions. */
export function questionDepths(qs: Pick<PreviewQuestion, 'id' | 'parent_id'>[]): Map<string, number> {
  const byId = new Map(qs.map((q) => [q.id, q]));
  const out = new Map<string, number>();
  for (const q of qs) {
    let d = 0;
    let p = q.parent_id;
    const seen = new Set<string>();
    while (p && byId.has(p) && !seen.has(p) && d < 4) {
      seen.add(p);
      d++;
      p = byId.get(p)?.parent_id ?? null;
    }
    out.set(q.id, d);
  }
  return out;
}

// ---------------------------------------------------------------- header fields

/** 'tick' is a plain tick box that saves the moment it changes ("This paper prints no time"). */
export type FieldKind = 'text' | 'number' | 'longtext' | 'yesno' | 'tick';

export type PublishField =
  | 'cls'
  | 'subject'
  | 'board'
  | 'year'
  | 'school'
  | 'exam'
  | 'marks'
  | 'allowed_time_minutes'
  | 'general_instructions'
  | 'incomplete_note'
  | 'is_board_paper'
  | 'time_not_printed'
  | 'instructions_not_printed';

export interface FieldDef {
  key: PublishField;
  label: string;
  kind: FieldKind;
  /** Can never be blank (the server refuses). */
  required?: boolean;
  /** A yes/no field the server always answers (it has no unset state): the "Not set" choice is not offered. */
  noUnset?: boolean;
  hint?: string;
  placeholder?: string;
}

/** The header editor, before a paper goes live (hod_update_publish_meta). */
export const PUBLISH_FIELDS: FieldDef[] = [
  { key: 'cls', label: 'Class', kind: 'text', required: true, placeholder: 'For example X or XII' },
  { key: 'subject', label: 'Subject', kind: 'text', required: true },
  { key: 'board', label: 'Board', kind: 'text', required: true, placeholder: 'For example ICSE, ISC or CBSE' },
  { key: 'year', label: 'Year', kind: 'text', placeholder: 'For example 2024' },
  { key: 'school', label: 'School', kind: 'text', required: true },
  { key: 'exam', label: 'Exam', kind: 'text', placeholder: 'For example Prelims' },
  { key: 'is_board_paper', label: 'Board exam paper', kind: 'yesno', hint: 'Yes if the board set this paper, not a school.' },
  { key: 'marks', label: 'Total marks', kind: 'number', hint: 'A number from 0 to 1000.' },
  { key: 'allowed_time_minutes', label: 'Time allowed (minutes)', kind: 'number', hint: 'A whole number of minutes, 1 to 600.' },
  {
    key: 'time_not_printed',
    label: 'This paper prints no time',
    kind: 'tick',
    noUnset: true,
    hint: 'Tick it only if you checked the printed paper. The details check then passes without a time. It saves as soon as you tick.',
  },
  { key: 'general_instructions', label: 'General instructions', kind: 'longtext', hint: 'As printed on the paper.' },
  {
    key: 'instructions_not_printed',
    label: 'This paper prints no general instructions',
    kind: 'tick',
    noUnset: true,
    hint: 'Tick it only if you checked the printed paper. The details check then passes without them. It saves as soon as you tick.',
  },
  { key: 'incomplete_note', label: 'Note', kind: 'longtext', hint: 'Shown with the paper, for example if a page is missing.' },
];

/** The details of a paper that is already live (hod_edit_live_paper). */
export const LIVE_FIELDS: FieldDef[] = PUBLISH_FIELDS.filter(
  (f) => f.key !== 'is_board_paper' && f.key !== 'time_not_printed' && f.key !== 'instructions_not_printed',
);

/** The header value as text for its input. */
export function headerText(h: PreviewHeader, key: PublishField): string {
  const v = h[key];
  if (v === null || v === undefined) return '';
  return typeof v === 'boolean' ? (v ? 'true' : 'false') : String(v);
}

/** The first problem with a typed value, in plain words, or null. */
export function fieldProblem(def: FieldDef, value: string): string | null {
  const v = value.trim();
  if (def.required && v === '') return 'This cannot be left blank.';
  if (v === '') return null;
  if (def.key === 'marks') {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 1000) return 'Total marks must be a number from 0 to 1000.';
  }
  if (def.key === 'allowed_time_minutes') {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 600) return 'Time allowed must be a whole number of minutes, from 1 to 600.';
  }
  if (def.key === 'cls' && classGrade(v) === null) return 'Class must be I to XII, for example X. You can also type 10.';
  return null;
}

const BOARDS = ['ICSE', 'ISC', 'CBSE'];

/**
 * What to send for a typed value. General instructions and notes go as typed; short fields are trimmed. A class goes in
 * the site's own form ("10" and "Class 10" are X) and a known board in capitals, so neither becomes a second filter choice.
 */
export function fieldPayload(def: FieldDef, value: string): string {
  if (def.kind === 'longtext') return value;
  const v = value.trim();
  if (def.key === 'cls') {
    const grade = classGrade(v);
    return grade === null ? v : ROMAN_CLASSES[grade - 1];
  }
  if (def.key === 'board' && BOARDS.includes(v.toUpperCase())) return v.toUpperCase();
  return v;
}

/** True when the typed value differs from what is saved. */
export function fieldDirty(def: FieldDef, typed: string, saved: string): boolean {
  if (def.kind === 'longtext') return typed !== saved;
  return typed.trim() !== saved.trim() && fieldPayload(def, typed) !== saved.trim();
}

// ----------------------------------------------------------------- Live papers

export interface HodLivePaper {
  paper_id: string;
  title: string;
  subject: string | null;
  cls: string | null;
  school: string | null;
  board: string | null;
  year: string | null;
  exam: string | null;
  marks: number | null;
  question_count: number;
  allowed_time_minutes: number | null;
  is_published: boolean;
  hidden_reason: string | null;
  hidden_at: string | null;
  hidden_by: string | null;
  audit_paper_id: string | null;
  from_pipeline: boolean;
  waiting_students: number;
  waiting_you: number;
  general_instructions: string | null;
  incomplete_note: string | null;
}

/** What Edit details needs and hod_live_papers does not send. */
export type LivePaperTexts = Pick<HodLivePaper, 'general_instructions' | 'incomplete_note'>;

export function normaliseLivePapers(raw: unknown): HodLivePaper[] {
  const out: HodLivePaper[] = [];
  for (const x of asRows(raw)) {
    const r = obj(x);
    const id = str(r.paper_id);
    if (!id) continue;
    out.push({
      paper_id: id,
      title: paperTitleOf({ title: str(r.title), subject: str(r.subject), cls: str(r.cls), school: str(r.school) }),
      subject: str(r.subject),
      cls: str(r.cls),
      school: str(r.school),
      board: str(r.board),
      year: str(r.year),
      exam: str(r.exam),
      marks: numOrNull(r.marks),
      question_count: num(r.question_count),
      allowed_time_minutes: numOrNull(r.allowed_time_minutes),
      is_published: r.is_published === true,
      hidden_reason: str(r.hidden_reason),
      hidden_at: str(r.hidden_at),
      hidden_by: str(r.hidden_by),
      audit_paper_id: str(r.audit_paper_id),
      from_pipeline: bool(r.from_pipeline),
      waiting_students: num(r.waiting_students),
      waiting_you: num(r.waiting_you),
      general_instructions: str(r.general_instructions),
      incomplete_note: str(r.incomplete_note),
    });
  }
  return out;
}

export type LiveStatus = 'all' | 'live' | 'hidden';

export interface LiveFilter {
  status: LiveStatus;
  subject: string;
  cls: string;
  q: string;
}

export const NO_LIVE_FILTER: LiveFilter = { status: 'all', subject: '', cls: '', q: '' };

/** Live and Hidden, nothing else. */
export function liveCounts(rows: HodLivePaper[]): { live: number; hidden: number } {
  let live = 0;
  for (const r of rows) if (r.is_published) live++;
  return { live, hidden: rows.length - live };
}

export function filterLivePapers(rows: HodLivePaper[], f: LiveFilter): HodLivePaper[] {
  const q = f.q.trim().toLowerCase();
  return rows.filter((r) => {
    if (f.status === 'live' && !r.is_published) return false;
    if (f.status === 'hidden' && r.is_published) return false;
    if (f.subject && r.subject !== f.subject) return false;
    if (f.cls && r.cls !== f.cls) return false;
    if (q) {
      const hay = [r.title, r.school, r.exam, r.year, r.board].filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/** The distinct values of one column, sorted, for a filter's choices. */
export function distinctValues(rows: HodLivePaper[], pick: (r: HodLivePaper) => string | null): string[] {
  return [...new Set(rows.map(pick).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/** How many rows a long list shows at first, and per "Show more". */
export const LIVE_PAGE = 40;

/** The words under a live row: what is still waiting on its questions. */
export function liveWaitingText(r: Pick<HodLivePaper, 'waiting_students' | 'waiting_you'>): string | null {
  const bits: string[] = [];
  if (r.waiting_students > 0) bits.push(`${r.waiting_students} with students`);
  if (r.waiting_you > 0) bits.push(`${r.waiting_you} waiting for you`);
  return bits.length ? `${bits.join(', ')}` : null;
}

// ------------------------------------------------------------- Student uploads

export type UploadStatus = 'all' | 'pending' | 'approved' | 'rejected';

export const UPLOAD_FILTERS: { key: UploadStatus; label: string }[] = [
  { key: 'pending', label: 'Waiting' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'all', label: 'All' },
];

export interface HodStudentUpload {
  id: string;
  created_at: string | null;
  school: string | null;
  board: string | null;
  cls: string | null;
  subject: string | null;
  year: string | null;
  exam_type: string | null;
  submitter_name: string | null;
  file_count: number;
  file_paths: string[];
  status: string;
  review_note: string | null;
  reviewed_at: string | null;
  reviewed_by_name: string | null;
}

export function normaliseUploads(raw: unknown): HodStudentUpload[] {
  const out: HodStudentUpload[] = [];
  for (const x of asRows(raw)) {
    const r = obj(x);
    const id = str(r.id);
    if (!id) continue;
    const paths = strList(r.file_paths);
    out.push({
      id,
      created_at: str(r.created_at),
      school: str(r.school),
      board: str(r.board),
      cls: str(r.cls),
      subject: str(r.subject),
      year: str(r.year),
      exam_type: str(r.exam_type),
      submitter_name: str(r.submitter_name),
      file_count: num(r.file_count) || paths.length,
      file_paths: paths,
      status: str(r.status) ?? 'pending',
      review_note: str(r.review_note),
      reviewed_at: str(r.reviewed_at),
      reviewed_by_name: str(r.reviewed_by_name),
    });
  }
  return out;
}

export function uploadTitle(u: Pick<HodStudentUpload, 'subject' | 'cls' | 'board' | 'school' | 'year' | 'exam_type'>): string {
  const head = [u.board, u.cls ? `Class ${u.cls}` : null, u.subject].filter(Boolean).join(' ');
  return [head || 'Paper', u.school, u.exam_type, u.year].filter(Boolean).join(' · ');
}

export function uploadStatusWord(status: string): string {
  if (status === 'approved') return 'Approved';
  if (status === 'rejected') return 'Rejected';
  return 'Waiting';
}

/** Rejecting needs a reason the submitter can be told; approving needs none. */
export function uploadDecisionProblem(decision: 'approved' | 'rejected', note: string): string | null {
  if (decision === 'rejected' && note.trim() === '') return 'Say why it is rejected.';
  return null;
}

/** A readable file name from a storage path. */
export function fileNameOf(path: string): string {
  const last = path.split('/').filter(Boolean).pop() ?? path;
  return last.length > 48 ? `${last.slice(0, 22)}...${last.slice(-20)}` : last;
}

// ------------------------------------------------------------ AI trust: overall

export interface AiTrustOverall {
  checks_done: number;
  agreed: number;
  changed: number;
  threshold: number;
  reached: boolean;
  /** 0 to 1, or null when nothing has been checked. */
  agreement_rate: number | null;
}

export function normaliseTrustOverall(raw: unknown): AiTrustOverall {
  const r = obj(Array.isArray(raw) ? raw[0] : raw);
  const threshold = num(r.threshold) || 100;
  const done = num(r.checks_done);
  let rate = numOrNull(r.agreement_rate);
  // 0 to 100 is read as a percentage.
  if (rate !== null && rate > 1) rate = rate / 100;
  return {
    checks_done: done,
    agreed: num(r.agreed),
    changed: num(r.changed),
    threshold,
    reached: r.reached === true || (r.reached === undefined && done >= threshold),
    agreement_rate: done > 0 ? rate : null,
  };
}

/** The one sentence a card shows: "34 of 100 checks". Once the bar is met it reads "100 of 100 checks, reached", never "250 of 100". */
export function overallProgress(o: Pick<AiTrustOverall, 'checks_done' | 'threshold'>): string {
  if (o.checks_done >= o.threshold) return `${o.threshold} of ${o.threshold} checks, reached`;
  return `${o.checks_done} of ${o.threshold} checks`;
}

export function overallStatus(o: AiTrustOverall): string {
  return o.reached ? 'Reached' : 'Not reached yet';
}

/** What reaching the number unlocks, in one sentence, and what is true until then. */
export function overallUnlocks(o: AiTrustOverall): string {
  if (o.reached) {
    return 'The AI may now approve clean questions by itself. People still see every question it flags, and what students change keeps teaching it.';
  }
  const left = Math.max(0, o.threshold - o.checks_done);
  return `At ${o.threshold} checks the AI may approve clean questions by itself. Until then every question goes to students first (${left} more ${left === 1 ? 'check' : 'checks'} to go).`;
}

export function overallRateText(o: Pick<AiTrustOverall, 'agreement_rate'>): string {
  if (o.agreement_rate === null) return 'No checks yet';
  const pct = Math.round(o.agreement_rate * 1000) / 10;
  return `${Number.isInteger(pct) ? pct.toFixed(0) : pct.toFixed(1)}%`;
}

// ------------------------------------------------------------ Why this paper?

export interface AssignmentReason {
  key: string;
  /** true = in their favour, false = a problem, null = neutral. */
  ok: boolean | null;
  text: string;
}

export interface AssignmentExplanation {
  eligible: boolean;
  score: number;
  summary: string;
  reasons: AssignmentReason[];
}

export function normaliseExplanation(raw: unknown): AssignmentExplanation {
  const r = obj(Array.isArray(raw) ? raw[0] : raw);
  return {
    eligible: r.eligible !== false,
    score: num(r.score),
    summary: str(r.summary) ?? '',
    reasons: list(r.reasons)
      .map((x) => obj(x))
      .map((x) => ({ key: str(x.key) ?? '', ok: x.ok === true ? true : x.ok === false ? false : null, text: str(x.text) ?? '' }))
      .filter((x) => x.text !== ''),
  };
}

/** A word to go with the tick, so colour is never the only signal. */
export function reasonMark(ok: boolean | null): string {
  return ok === true ? 'In their favour' : ok === false ? 'A problem' : 'Neutral';
}

// ----------------------------------------------------------------------- errors

/**
 * The server's own sentence, shown as written (the backend raises plain English). A stale
 * version (40001) gets a plain line of ours; anything with no message gets the fallback.
 * A slow or hung request (our timeout, the database's statement timeout, a dropped fetch) gets the
 * shared "taking longer" words from checker-timeout.ts, never the raw text.
 */
export function errorWords(err: unknown, fallback = 'That did not go through. Nothing was changed. Try again.'): string {
  if (isSlowError(err)) return SLOW_WORDS;
  if (!err || typeof err !== 'object') return fallback;
  const e = err as { code?: unknown; message?: unknown };
  if (e.code === '42501') return 'Your account is not set up for the HOD desk, so nothing was changed. Ask an admin to add you.';
  if (isConflict(err)) return CONFLICT_WORDS;
  const m = typeof e.message === 'string' ? e.message.trim() : '';
  if (/still with the student checkers/i.test(m)) return STILL_WITH_STUDENTS_WORDS;
  if (e.code === 'P0002') return plainServerWords(m) ?? 'That could not be found any more. Go back to the list and open the paper again.';
  return plainServerWords(m) ?? fallback;
}

/** Someone else saved the same question first (a stale version). */
export function isConflict(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  if (e.code === '40001') return true;
  return typeof e.message === 'string' && /\bstale\b|changed since/i.test(e.message);
}

export const CONFLICT_WORDS =
  'Someone else saved this first, so your change was not saved. The box now shows their words. Make your change again and save.';

export const STILL_WITH_STUDENTS_WORDS =
  'A student checker still has this question, so it cannot be changed from here yet. Nothing was changed.';

/**
 * The server's refusals are written for people ("This paper is not waiting to go live."), and are shown as they are.
 * A raw database message (a function or column name, an id, "violates ... constraint") is never shown: null then,
 * and the caller uses its own plain sentence. Same rule as the admin screens (admin-approval-shape writeErrorWords).
 */
export function plainServerWords(message: string | null | undefined): string | null {
  const m = (message ?? '').trim();
  if (!m || m.length > 400) return null;
  if (/[{}]|\b[a-z]+_[a-z_]+\b|[0-9a-f]{8}-[0-9a-f]{4}-/i.test(m)) return null;
  if (/\b(violates|constraint|relation|column|schema cache|syntax error|null value|permission denied|does not exist|PGRST)\b/i.test(m)) return null;
  return /[.!?]$/.test(m) ? m : `${m}.`;
}

// ------------------------------------------------------------------ what the live page shows

/**
 * The answer options exactly as the live page gets them: the same rule as the database's approval_flatten_options
 * (a stored label is put in brackets in front of the words unless the words already start with their own letter).
 * Only decides the label in front; the words themselves are never changed.
 */
export function liveOptionTexts(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((e) => {
    if (typeof e === 'string') return e;
    if (e && typeof e === 'object') {
      const o = e as { label?: unknown; text?: unknown };
      const text = typeof o.text === 'string' ? o.text : '';
      const label = typeof o.label === 'string' ? o.label.trim() : '';
      if (label !== '' && !/^\s*\(?[A-Za-z0-9]{1,4}[.)]/.test(text)) return `(${label}) ${text}`;
      return text;
    }
    return JSON.stringify(e);
  });
}

/** A real question of the paper (not a heading or instruction line). */
export function isRealQuestion(q: Pick<PreviewQuestion, 'kind' | 'state'>): boolean {
  return q.kind === 'question' && q.state !== 'section';
}

/**
 * Leave it out (set aside). Since 20261126300000 the server accepts it on ANY question of a paper waiting to go live
 * (with a note); the preview says so with paper.leave_out_any. Before that file is pasted the server accepts it only
 * for a question that came to the HOD (buckets escalated and admin), so only those get the button.
 */
export function canLeaveOut(q: Pick<PreviewQuestion, 'review_bucket' | 'state'>, leaveOutAny = false): boolean {
  if (q.state === 'set_aside') return false;
  return leaveOutAny || q.review_bucket === 'escalated' || q.review_bucket === 'admin';
}

/** Which questions a "Show me" walks through. */
export type MarkKind = 'junk' | 'pictures' | 'open' | 'ai_only' | 'cleared';

export function markedIds(kind: MarkKind, qs: PreviewQuestion[]): string[] {
  return qs
    .filter((q) => isRealQuestion(q) && q.state !== 'set_aside')
    .filter((q) =>
      kind === 'junk'
        ? q.scanner_junk
        : kind === 'pictures'
          ? q.has_picture && !q.picture_staged && !q.figure_path
          : kind === 'ai_only'
            ? q.ai_only === true
            : kind === 'cleared'
              ? q.computer_cleared === true && q.state === 'passed'
              : q.state === 'open',
    )
    .map((q) => q.id);
}

export const MARK_WORDS: Record<MarkKind, { one: string; chip: string }> = {
  junk: { one: 'question with scanner junk', chip: 'Scanner junk' },
  pictures: { one: 'question whose picture is not on the site yet', chip: 'Picture not copied yet' },
  open: { one: 'question still open', chip: 'Still open' },
  ai_only: { one: 'question checked by the AI only', chip: 'AI only' },
  cleared: { one: 'question cleared by the computer', chip: 'Cleared by computer' },
};

/** The yellow of the "Cleared by computer" tag (owner, 18 Dec 2026: "a yellow tag"). Dark text on a pale yellow. */
export const CLEARED_CHIP_CLASS = 'rounded-full bg-[#FFF1A8] px-2 py-0.5 text-[12px] font-bold text-[#4D3B00]';

/** Added to the Publish question when the computer cleared some questions: ", 3 of them cleared by the computer". */
export function publishClearedWords(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '';
  return count === 1 ? ', 1 of them cleared by the computer' : `, ${count} of them cleared by the computer`;
}

/** What the HOD sees after sending a cleared question back. */
export function sentBackClearedWords(label: string, offReady: boolean, toHod = false): string {
  const n = label && label !== '?' ? `Question ${label}` : 'The question';
  if (toHod) {
    return `${n} came to Needs you, because its picture is missing and students cannot be shown it.${offReady ? ' The paper left the Ready list until it is settled.' : ''}`;
  }
  return offReady
    ? `${n} went back to the checkers. The paper left the Ready list until it is checked. Give it to a checker with Auto assign all.`
    : `${n} went back to the checkers. Give the paper to a checker with Auto assign all.`;
}

/** "Question 7 saved." (or "Question saved." when the paper gave it no number). */
export function savedWords(q: Pick<PreviewQuestion, 'display_number' | 'number_path'>): string {
  const n = (q.display_number ?? q.number_path ?? '').trim();
  return n && n !== '?' ? `Question ${n} saved.` : 'Question saved.';
}

const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Where a heading or instruction line of the preview really shows on the live site. Such lines are never copied to
 * the live site as rows; the live page draws a heading from each question's own heading box (section_label), a
 * question's instructions from its own box, and the paper's General instructions from the Details step.
 *   heading:     the questions under the line (up to the next heading line) take its words as their heading.
 *   instruction: the first question under the line takes its words as its own instructions.
 *   general:     a whole-paper instruction line goes into the paper's General instructions.
 * `covered` is true when the live page already shows these words there, so the line is not drawn twice.
 */
export interface LinePlan {
  target: 'heading' | 'instruction' | 'general' | 'none';
  questionIds: string[];
  covered: boolean;
}

export function planLine(qs: PreviewQuestion[], lineId: string, generalInstructions: string | null): LinePlan {
  const i = qs.findIndex((q) => q.id === lineId);
  const line = qs[i];
  if (!line || isRealQuestion(line)) return { target: 'none', questionIds: [], covered: false };
  const words = squash(line.body);
  if (line.kind === 'section_break') {
    const ids: string[] = [];
    for (let j = i + 1; j < qs.length && qs[j].kind !== 'section_break'; j++) if (isRealQuestion(qs[j])) ids.push(qs[j].id);
    if (ids.length === 0) return { target: 'none', questionIds: [], covered: false };
    const first = qs.find((q) => q.id === ids[0]);
    return { target: 'heading', questionIds: ids, covered: words !== '' && squash(first?.section_label) === words };
  }
  if (line.kind === 'master_instruction') {
    return { target: 'general', questionIds: [], covered: words !== '' && squash(generalInstructions).includes(words) };
  }
  const next = qs.slice(i + 1).find(isRealQuestion);
  if (!next) return { target: 'none', questionIds: [], covered: false };
  return { target: 'instruction', questionIds: [next.id], covered: words !== '' && squash(next.instructions).includes(words) };
}

/** The question's instructions with a line's words put in front, on their own line (an empty box takes the words as they are). */
export function withLineInFront(lineWords: string, existing: string | null): string {
  const e = (existing ?? '').trim();
  return e === '' ? lineWords : `${lineWords}\n${existing}`;
}

/** The ids of the questions that share one heading on the live page: the run that starts at `firstId`. */
export function headingRun(qs: PreviewQuestion[], firstId: string): string[] {
  const real = qs.filter(isRealQuestion);
  const start = real.findIndex((q) => q.id === firstId);
  if (start < 0) return [];
  const label = (real[start].section_label ?? '').trim();
  const out: string[] = [];
  for (let j = start; j < real.length && (real[j].section_label ?? '').trim() === label; j++) out.push(real[j].id);
  return out;
}

/** The next paper to offer after publishing: another one on the Ready list whose checks all pass, or null when none does. */
export function nextReadyPaper(list: HodReadyPaper[], currentId: string): HodReadyPaper | null {
  return list.find((p) => p.audit_paper_id !== currentId && allChecksPass(p.checks)) ?? null;
}

// ------------------------------------------------------------------ unsaved work

/* Every editor on the go-live screen says whether it holds typed words that are not saved yet. The page asks
   "You have unsaved changes" before a step change or leaving, and the browser asks before a reload. Outside the
   go-live screen (no provider) this does nothing. */
export interface UnsavedRegistry {
  mark: (key: string, dirty: boolean) => void;
}

export const UnsavedContext = createContext<UnsavedRegistry | null>(null);

export function useUnsavedMark(key: string, dirty: boolean): void {
  const reg = useContext(UnsavedContext);
  useEffect(() => {
    if (!reg) return undefined;
    reg.mark(key, dirty);
    return () => reg.mark(key, false);
  }, [reg, key, dirty]);
}

export const UNSAVED_TITLE = 'You have unsaved changes';
export const UNSAVED_TEXT = 'What you typed is not saved yet. If you go on, it is lost.';

// ------------------------------------------------------------------ Fix a question

export interface QuestionDraft {
  body: string;
  number: string;
  marks: string;
  /** The answer options as edited; left out when the form does not edit them. */
  options?: EditableOption[];
}

export type QuestionChangesResult = { error: string } | { changes: Record<string, unknown> };

/**
 * What a Fix sends (hod_edit_question's p_changes): only the keys that really changed, and
 * the words exactly as typed. Nothing here trims, cleans or re-cases question text. A number
 * or marks box emptied over a stored value is sent as null, which the server stores as "none"
 * (a missing key means "keep").
 */
export function buildQuestionChanges(
  orig: { body: string; display_number: string | null; marks: number | null; options?: unknown },
  draft: QuestionDraft,
): QuestionChangesResult {
  if (marksTextInvalid(draft.marks)) return { error: 'Marks must be a number, like 2 or 0.5.' };
  const number = draft.number.trim();
  const marks = draft.marks.trim();
  if (draft.body !== orig.body && draft.body.trim() === '') return { error: 'The question needs its words. Type them, or press Cancel.' };
  const changes: Record<string, unknown> = {};
  if (draft.body !== orig.body) changes.body = draft.body;
  if (number !== (orig.display_number ?? '').trim()) changes.display_number = number || null;
  const newMarks = marks === '' ? null : Number(marks);
  if (newMarks !== orig.marks) changes.marks = newMarks;
  if (draft.options) {
    const opts = optionsChange(orig.options, draft.options);
    if (opts) changes.options = opts;
  }
  return { changes };
}

// ------------------------------------------------------------------ Edit any line of the paper

/** The kinds of line on a paper. Only a real question is copied to the live site as its own row. */
export function isQuestionRow(kind: string): boolean {
  return kind === 'question';
}

export interface RowDraft {
  body: string;
  number: string;
  marks: string;
  /** The question's own instructions ("Answer any three"), shown above its words on the site. */
  instructions: string;
  /** The heading shown once above the question on the site ("Part I", "Section A"). */
  sectionLabel: string;
  /** The answer options as edited (questions only). */
  options?: EditableOption[];
}

export interface RowOriginal {
  kind: string;
  body: string;
  display_number: string | null;
  marks: number | null;
  instructions: string | null;
  section_label: string | null;
  /** The options exactly as stored. */
  options?: unknown;
}

/**
 * What an edit of ANY line sends (hod_edit_question's p_changes): only the keys that really changed, the words
 * exactly as typed. A question keeps its words (never emptied); a heading or instruction line may be emptied,
 * which removes it from the preview (such lines are never copied to the live site as rows). A question's own
 * instructions and heading may be cleared, which sends null.
 */
export function buildRowChanges(orig: RowOriginal, draft: RowDraft): QuestionChangesResult {
  const isQuestion = isQuestionRow(orig.kind);
  const changes: Record<string, unknown> = {};

  if (draft.body !== orig.body) {
    if (isQuestion && draft.body.trim() === '') return { error: 'The question needs its words. Type them, or press Cancel.' };
    changes.body = draft.body;
  }
  if (isQuestion) {
    const built = buildQuestionChanges(orig, draft);
    if ('error' in built) return built;
    // body is already decided above; take only the number and the marks from the question rules.
    if ('display_number' in built.changes) changes.display_number = built.changes.display_number;
    if ('marks' in built.changes) changes.marks = built.changes.marks;
    if ('options' in built.changes) changes.options = built.changes.options;
  }
  const instructions = draft.instructions.trim();
  if (instructions !== (orig.instructions ?? '').trim()) changes.instructions = instructions === '' ? null : draft.instructions;
  const heading = draft.sectionLabel.trim();
  if (heading !== (orig.section_label ?? '').trim()) changes.section_label = heading === '' ? null : draft.sectionLabel;
  return { changes };
}
