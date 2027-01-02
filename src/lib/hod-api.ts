import { supabase } from '@/integrations/supabase/client';
import { withTimeout } from '@/lib/checker-timeout';
import {
  checkerPictureUrl,
  isMissingFunctionError,
  paperPagePictures,
  verifierQuestionDiagrams,
  type QuestionDiagram,
} from '@/lib/checker-api';
import type { StagePictureItem } from '@/lib/stage-pictures';
import { normaliseHandoutReasons, REASONS_MAX, type HandoutReasons } from '@/lib/hod-bulk-assign';
import type { RawOption } from '@/lib/checker-options';
import { paperLabel } from '@/lib/checker-progress';
import { normalisePaperAiCounts, type PaperAiCounts } from '@/lib/hod-send-to-ai';
import { isVerifierGrade } from '@/lib/verifier-papers';
import { normaliseActivity, normaliseMoments, type PaperActivity, type PaperMoments } from '@/lib/paper-status';
import type { PaperPage } from '@/lib/paper-pages';
import { normaliseTrustRows, type TrustDecision, type TrustLevel, type TrustRow } from '@/lib/ai-trust';
import {
  normaliseDeskCounts,
  normaliseExplanation,
  normaliseLivePapers,
  normaliseNeedsQuestions,
  normaliseAiRedoList,
  normaliseNeedsYouPapers,
  normaliseOverrideMarks,
  normalisePreview,
  normaliseReadyPapers,
  normaliseTrail,
  normaliseTrustOverall,
  normaliseUploads,
  type AiTrustOverall,
  type AssignmentExplanation,
  type HodDeskCounts,
  type HodLivePaper,
  type LivePaperTexts,
  type HodNeedsQuestion,
  type HodAiRedoItem,
  type HodNeedsYouPaper,
  type HodPreview,
  type HodReadyPaper,
  type HodStudentUpload,
  type HodTrailRow,
  type OverrideMark,
  type UploadStatus,
} from '@/lib/hod-publish';
import { classGrade } from '@/lib/class-label';

/**
 * Client wrapper for the Head of Department (HOD) screens. Every call is one
 * of the functions in 20261007100000_checker_assignments_and_hod.sql, each of
 * which checks is_hod() (admins count) inside. They are not in the generated
 * types yet, hence the `as never` casts, the same as checker-api.ts.
 *
 * Shaping lives here as pure functions so the page and the tests share it.
 */

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
};
const strList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [];
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const rows = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

// ---------------------------------------------------------------- escalations

export interface HodEscalation {
  id: string;
  paper_id: string;
  display_number: string | null;
  number_path: string | null;
  instructions: string | null;
  body: string;
  options: RawOption[] | null;
  marks: number | null;
  version: number;
  flag_reasons: string[];
  subject: string | null;
  school: string | null;
  cls: string | null;
  exam: string | null;
  year: string | null;
  /** 1-based page of the printed paper, when known. */
  page: number | null;
  page_path: string | null;
  snippet_path: string | null;
  escalated_by: string | null;
  escalated_by_name: string | null;
  escalated_at: string | null;
  /** What the checker typed in the Ask the HOD box. */
  reason: string | null;
}

/** One row of hod_escalations(); null when it has no id or paper. */
export function normaliseEscalation(raw: unknown): HodEscalation | null {
  const r = obj(raw);
  const id = str(r.id);
  const paper = str(r.paper_id);
  if (!id || !paper) return null;
  const marks = r.marks === null || r.marks === undefined || r.marks === '' ? null : num(r.marks);
  return {
    id,
    paper_id: paper,
    display_number: str(r.display_number),
    number_path: str(r.number_path),
    instructions: str(r.instructions),
    // The words are passed through untouched: never trimmed, cleaned or re-cased.
    body: typeof r.body === 'string' ? r.body : '',
    options: Array.isArray(r.options) ? (r.options as RawOption[]) : null,
    marks,
    version: num(r.version),
    flag_reasons: strList(r.flag_reasons),
    subject: str(r.subject),
    school: str(r.school),
    cls: str(r.cls),
    exam: str(r.exam),
    year: str(r.year),
    page: r.page === null || r.page === undefined ? null : num(r.page) || null,
    page_path: str(r.page_path),
    snippet_path: str(r.snippet_path),
    escalated_by: str(r.escalated_by),
    escalated_by_name: str(r.escalated_by_name),
    escalated_at: str(r.escalated_at),
    reason: str(r.reason),
  };
}

export function normaliseEscalations(raw: unknown): HodEscalation[] {
  return rows(raw)
    .map(normaliseEscalation)
    .filter((e): e is HodEscalation => e !== null);
}

// ------------------------------------------------------------------- the team

/** One verifier's workload and results (hod_team, 20261007130000). */
export interface HodTeamMember {
  user_id: string;
  name: string | null;
  email: string | null;
  active: boolean;
  subjects: string[];
  classes: string[];
  papers_held: number;
  questions_waiting: number;
  reviewed_today: number;
  reviewed_7d: number;
  reviewed_all: number;
  papers_reviewed: number;
  passed_as_is: number;
  edited: number;
  escalated: number;
  skipped: number;
  /** Questions this verifier skipped and then dealt with themselves (hod_team, 20261102100000). */
  skipped_done: number;
  overturned: number;
  last_active: string | null;
}

export function normaliseTeamMember(raw: unknown): HodTeamMember | null {
  const r = obj(raw);
  const id = str(r.user_id);
  if (!id) return null;
  return {
    user_id: id,
    name: str(r.name),
    email: str(r.email),
    active: r.active !== false,
    subjects: strList(r.subjects),
    classes: strList(r.classes),
    papers_held: num(r.papers_held),
    questions_waiting: num(r.questions_waiting),
    reviewed_today: num(r.reviewed_today),
    reviewed_7d: num(r.reviewed_7d),
    reviewed_all: num(r.reviewed_all),
    papers_reviewed: num(r.papers_reviewed),
    passed_as_is: num(r.passed_as_is),
    edited: num(r.edited),
    escalated: num(r.escalated),
    skipped: num(r.skipped),
    skipped_done: num(r.skipped_done),
    overturned: num(r.overturned),
    last_active: str(r.last_active),
  };
}

export function normaliseTeam(raw: unknown): HodTeamMember[] {
  return rows(raw)
    .map(normaliseTeamMember)
    .filter((m): m is HodTeamMember => m !== null);
}

export function memberName(m: Pick<HodTeamMember, 'name' | 'email'>): string {
  return m.name ?? m.email ?? 'Unnamed checker';
}

export interface TeamColumn {
  key: keyof HodTeamMember;
  /** The heading, in plain words. */
  label: string;
  /** One line explaining the number, shown on hover and to screen readers. */
  hint: string;
}

/** The verifier analytics table, left to right. Plain words, no database names. */
export const TEAM_COLUMNS: TeamColumn[] = [
  { key: 'papers_held', label: 'Papers held', hint: 'Papers given to them that are not finished.' },
  { key: 'questions_waiting', label: 'Waiting', hint: 'Questions in those papers still to verify.' },
  { key: 'reviewed_today', label: 'Today', hint: 'Questions they dealt with today.' },
  { key: 'reviewed_7d', label: 'Last 7 days', hint: 'Questions they dealt with in the last seven days.' },
  { key: 'reviewed_all', label: 'All time', hint: 'Every question they have dealt with.' },
  { key: 'papers_reviewed', label: 'Papers done', hint: 'Papers they have been through.' },
  { key: 'passed_as_is', label: 'Passed as is', hint: 'Questions they said looked right without changing anything.' },
  { key: 'edited', label: 'Fixed', hint: 'Questions where they changed the words, number or marks.' },
  { key: 'escalated', label: 'Sent to HOD', hint: 'Questions they asked the HOD about.' },
  { key: 'skipped', label: 'Skipped', hint: 'Questions they skipped. They wait on the paper until the checker goes back to them.' },
  { key: 'skipped_done', label: 'Later corrected', hint: 'Questions they skipped that were later dealt with, by them or by someone else.' },
  { key: 'overturned', label: 'Fixed by others', hint: 'Questions they passed that someone else later fixed.' },
  { key: 'last_active', label: 'Last active', hint: 'When they last checked a question.' },
];

/** The share of a verifier's settled questions they passed with no change, 0 to 100, or null when there are none. */
export function passRate(m: Pick<HodTeamMember, 'passed_as_is' | 'edited'>): number | null {
  const n = m.passed_as_is + m.edited;
  return n > 0 ? Math.round((m.passed_as_is / n) * 100) : null;
}

// ----------------------------------------------------------------- the profiles

/** A verifier's details and subject wishes (hod_verifier_profiles). */
export interface HodVerifierProfile {
  user_id: string;
  email: string | null;
  name: string | null;
  active: boolean;
  full_name: string | null;
  grade: number | null;
  school: string | null;
  board: string | null;
  valid_until: string | null;
  expired: boolean;
  missing: boolean;
  preferred_subjects: string[];
  requested_subjects: string[];
  requested_at: string | null;
}

export { classGrade };

/**
 * Why the server would refuse to give this paper to this verifier, before
 * the HOD presses the button (verifier_can_take). null = allowed. A paper
 * whose class is unknown is the HOD's call. Since 20261008100000 a verifier
 * with no details or no grade can take any paper; only expiry and a recorded
 * grade below the paper's class refuse.
 */
export function pickBlock(profile: HodVerifierProfile | undefined, paperClass: string | null | undefined): string | null {
  if (profile?.expired) return 'details expired';
  if (!profile || profile.missing || profile.grade == null) return null;
  const need = classGrade(paperClass);
  if (need != null && need > profile.grade) return 'paper above their grade';
  return null;
}

export function normaliseVerifierProfile(raw: unknown): HodVerifierProfile | null {
  const r = obj(raw);
  const id = str(r.user_id);
  if (!id) return null;
  const grade = num(r.grade);
  return {
    user_id: id,
    email: str(r.email),
    name: str(r.name),
    active: r.active !== false,
    full_name: str(r.full_name),
    grade: isVerifierGrade(grade) ? grade : null,
    school: str(r.school),
    board: str(r.board),
    valid_until: str(r.valid_until),
    expired: r.expired === true,
    missing: r.missing === true || !isVerifierGrade(grade),
    preferred_subjects: strList(r.preferred_subjects),
    requested_subjects: strList(r.requested_subjects),
    requested_at: str(r.requested_at),
  };
}

export function normaliseVerifierProfiles(raw: unknown): HodVerifierProfile[] {
  return rows(raw)
    .map(normaliseVerifierProfile)
    .filter((m): m is HodVerifierProfile => m !== null);
}

export type ProfileFlag = 'missing' | 'expired' | 'request' | null;

/** What needs the HOD first: missing details, then expired ones, then a pending subject request. */
export function profileFlag(p: Pick<HodVerifierProfile, 'missing' | 'expired' | 'requested_subjects'>): ProfileFlag {
  if (p.missing) return 'missing';
  if (p.expired) return 'expired';
  if (p.requested_subjects.length > 0) return 'request';
  return null;
}

export const PROFILE_FLAG_LABEL: Record<Exclude<ProfileFlag, null>, string> = {
  missing: 'No details yet (papers still given)',
  expired: 'Details expired, no new papers',
  request: 'Asked for subjects',
};

/** Profiles that need attention first, then by name. */
export function sortProfiles(list: HodVerifierProfile[]): HodVerifierProfile[] {
  const rank = (p: HodVerifierProfile) => ({ missing: 0, expired: 1, request: 2 } as Record<string, number>)[profileFlag(p) ?? ''] ?? 3;
  return [...list].sort((a, b) => rank(a) - rank(b) || (a.full_name ?? a.name ?? a.email ?? '').localeCompare(b.full_name ?? b.name ?? b.email ?? ''));
}

export const BOARDS = ['ICSE', 'ISC', 'CBSE', 'WBBSE', 'WBCHSE', 'IB', 'IGCSE', 'Other'];

export interface ProfileInput {
  full_name: string;
  grade: number;
  school: string;
  board: string;
  valid_until: string;
}

/** The first problem with a profile form, in plain words, or null. */
export function profileInputProblem(i: { full_name: string; grade: string | number; school: string; board: string; valid_until: string }): string | null {
  if (!i.full_name.trim()) return 'Enter their name.';
  const g = Number(i.grade);
  if (!isVerifierGrade(g)) return 'Pick their grade.';
  if (!i.school.trim()) return 'Enter their school.';
  if (!i.board.trim()) return 'Pick their board.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.valid_until)) return 'Pick the date these details are valid until.';
  return null;
}

// ---------------------------------------------------------------------- history

export interface HistoryRow {
  at: string;
  actor_id: string | null;
  actor_name: string | null;
  actor_role: string | null;
  action: string;
  meaning: string | null;
  paper_id: string | null;
  paper_label: string | null;
  question_id: string | null;
  question_number: string | null;
  note: string | null;
  /** The verifier took this action back (Undo last). Only present when true. */
  undone?: boolean;
}

export function normaliseHistory(raw: unknown): HistoryRow[] {
  const out: HistoryRow[] = [];
  for (const x of rows(raw)) {
    const r = obj(x);
    const at = str(r.at);
    const action = str(r.action);
    if (!at || !action) continue;
    out.push({
      at,
      actor_id: str(r.actor_id),
      actor_name: str(r.actor_name),
      actor_role: str(r.actor_role),
      action,
      meaning: str(r.meaning),
      paper_id: str(r.paper_id),
      paper_label: str(r.paper_label),
      question_id: str(r.question_id),
      question_number: str(r.question_number),
      note: str(r.note),
      ...(r.undone === true ? { undone: true } : {}),
    });
  }
  return out;
}

export const HISTORY_ROLES: { value: string; label: string }[] = [
  { value: '', label: 'Everyone' },
  { value: 'admin', label: 'Admins' },
  { value: 'hod', label: 'HODs' },
  { value: 'verifier', label: 'Checkers' },
];

/** "Admin", "HOD", "Verifier" for a role value; the raw value for any other. */
export function roleWord(role: string | null): string {
  // hod_action_history labels a verifier 'verifier'; 'checker' is the older word.
  if (role === 'verifier' || role === 'checker') return 'Checker';
  if (role === 'hod') return 'HOD';
  if (role === 'admin') return 'Admin';
  return role ?? '';
}

// ---------------------------------------------------------------- assignments

export interface HodAssignment {
  assignment_id: number;
  status: 'assigned';
  user_id: string;
  checker_name: string | null;
  paper_id: string;
  subject: string | null;
  school: string | null;
  cls: string | null;
  exam: string | null;
  year: string | null;
  remaining: number;
  given_by_name: string | null;
  assigned_at: string | null;
  started_at: string | null;
}

export function normaliseAssignmentRow(raw: unknown): HodAssignment | null {
  const r = obj(raw);
  const user = str(r.user_id);
  const paper = str(r.paper_id);
  if (!user || !paper) return null;
  return {
    assignment_id: num(r.assignment_id),
    status: 'assigned',
    user_id: user,
    checker_name: str(r.checker_name),
    paper_id: paper,
    subject: str(r.subject),
    school: str(r.school),
    cls: str(r.cls),
    exam: str(r.exam),
    year: str(r.year),
    remaining: num(r.remaining),
    given_by_name: str(r.given_by_name),
    assigned_at: str(r.assigned_at),
    started_at: str(r.started_at),
  };
}

export function normaliseAssignments(raw: unknown): HodAssignment[] {
  return rows(raw)
    .map(normaliseAssignmentRow)
    .filter((a): a is HodAssignment => a !== null);
}

export interface UnassignedPaper {
  paper_id: string;
  subject: string | null;
  school: string | null;
  cls: string | null;
  exam: string | null;
  year: string | null;
  open_count: number;
}

export function normaliseUnassigned(raw: unknown): UnassignedPaper[] {
  const out: UnassignedPaper[] = [];
  for (const x of rows(raw)) {
    const r = obj(x);
    const id = str(r.paper_id);
    if (!id) continue;
    out.push({
      paper_id: id,
      subject: str(r.subject),
      school: str(r.school),
      cls: str(r.cls),
      exam: str(r.exam),
      year: str(r.year),
      open_count: num(r.open_count),
    });
  }
  return out;
}

/** A paper that is fully checked but not on the Ready to go live list yet (hod_unqueued_papers, 20261127110000). */
export interface UnqueuedPaper {
  audit_paper_id: string;
  title: string;
  school: string | null;
  cls: string | null;
  subject: string | null;
  passed_count: number;
  left_out: number;
}

export function normaliseUnqueued(raw: unknown): UnqueuedPaper[] {
  const out: UnqueuedPaper[] = [];
  for (const x of rows(raw)) {
    const r = obj(x);
    const id = str(r.audit_paper_id);
    if (!id) continue;
    out.push({
      audit_paper_id: id,
      title: str(r.title) ?? 'A paper',
      school: str(r.school),
      cls: str(r.cls),
      subject: str(r.subject),
      passed_count: num(r.passed_count),
      left_out: num(r.left_out),
    });
  }
  return out;
}

/** A paper with questions waiting for verifiers that cannot be given out yet: some pictures or printed pages are not stored
 *  (hod_held_back_papers, 20261106400000). Shown in its own list, never offered for assigning. */
export interface HeldBackPaper {
  paper_id: string;
  subject: string | null;
  school: string | null;
  cls: string | null;
  exam: string | null;
  year: string | null;
  open_count: number;
  missing_snips: number;
  pages_total: number;
  pages_missing: number;
}

export function normaliseHeldBack(raw: unknown): HeldBackPaper[] {
  const out: HeldBackPaper[] = [];
  for (const x of rows(raw)) {
    const r = obj(x);
    const id = str(r.paper_id);
    if (!id) continue;
    out.push({
      paper_id: id,
      subject: str(r.subject),
      school: str(r.school),
      cls: str(r.cls),
      exam: str(r.exam),
      year: str(r.year),
      open_count: num(r.open_count),
      missing_snips: num(r.missing_snips),
      pages_total: num(r.pages_total),
      pages_missing: num(r.pages_missing),
    });
  }
  return out;
}

/** Why a paper with work for a checker is on no other list (hod_held_other_papers, 20261127110000). */
export type HeldOtherReason = 'set_aside' | 'wrong_pdf' | 'english_reread' | 'reference_pages' | 'text' | 'other';

/** A paper with questions waiting for a checker that is held for a reason other than missing pictures. */
export interface HeldOtherPaper {
  paper_id: string;
  subject: string | null;
  school: string | null;
  cls: string | null;
  exam: string | null;
  year: string | null;
  open_count: number;
  reason: HeldOtherReason;
}

const HELD_OTHER_REASONS: HeldOtherReason[] = ['set_aside', 'wrong_pdf', 'english_reread', 'reference_pages', 'text', 'other'];

export function normaliseHeldOther(raw: unknown): HeldOtherPaper[] {
  const out: HeldOtherPaper[] = [];
  for (const x of rows(raw)) {
    const r = obj(x);
    const id = str(r.paper_id);
    if (!id) continue;
    const reason = HELD_OTHER_REASONS.find((k) => k === r.reason) ?? 'other';
    out.push({
      paper_id: id,
      subject: str(r.subject),
      school: str(r.school),
      cls: str(r.cls),
      exam: str(r.exam),
      year: str(r.year),
      open_count: num(r.open_count),
      reason,
    });
  }
  return out;
}

/** What is missing from a held-back paper, in plain words, for example "3 questions have no picture. 2 of 7 printed pages are missing." */
export function heldBackWhy(p: Pick<HeldBackPaper, 'missing_snips' | 'pages_total' | 'pages_missing'>): string {
  const parts: string[] = [];
  if (p.missing_snips > 0) parts.push(`${p.missing_snips} ${p.missing_snips === 1 ? 'question has' : 'questions have'} no picture.`);
  if (p.pages_missing > 0) {
    parts.push(p.pages_total > 0 ? `${p.pages_missing} of ${p.pages_total} printed ${p.pages_total === 1 ? 'page is' : 'pages are'} missing.` : 'Its printed pages are missing.');
  }
  return parts.join(' ') || 'Some pictures are missing.';
}

/** Why a paper is held for a reason other than missing pictures, in plain words, with what the HOD can do about it. */
export function heldOtherWhy(reason: HeldOtherReason): string {
  switch (reason) {
    case 'set_aside':
      return 'This paper has been set aside (marked red) because of a problem, so it is not given to checkers until the problem is fixed.';
    case 'wrong_pdf':
      return 'The scanned file does not match this paper (wrong PDF). The owner has to load the right file before checkers can have it.';
    case 'english_reread':
      return 'This English paper is held for the AI re-read step, so it is not given to checkers yet.';
    case 'reference_pages':
      return 'The printed pages that its questions point to are not stored yet.';
    case 'text':
      return 'The words of its questions are not usable yet, so a checker could not read them.';
    default:
      return 'Held back by a rule of the hand-out. Ask the owner if it is still here tomorrow.';
  }
}

/** What one verifier holds, grouped from the flat assignment list. A paper goes whole to one verifier, so there is no queue. */
export interface VerifierLoad {
  user_id: string;
  name: string;
  papers: HodAssignment[];
}

export function groupByVerifier(list: HodAssignment[]): VerifierLoad[] {
  const map = new Map<string, VerifierLoad>();
  for (const a of list) {
    let g = map.get(a.user_id);
    if (!g) {
      g = { user_id: a.user_id, name: a.checker_name ?? 'Unnamed checker', papers: [] };
      map.set(a.user_id, g);
    }
    g.papers.push(a);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export { paperLabel };

// ----------------------------------------------------------------- the HODs

export interface HodRow {
  user_id: string;
  email: string | null;
  name: string | null;
  active: boolean;
  granted_at: string | null;
}

export function normaliseHods(raw: unknown): HodRow[] {
  const out: HodRow[] = [];
  for (const x of rows(raw)) {
    const r = obj(x);
    const id = str(r.user_id);
    if (!id) continue;
    out.push({
      user_id: id,
      email: str(r.email),
      name: str(r.name),
      active: r.active !== false,
      granted_at: str(r.granted_at),
    });
  }
  return out;
}

// ------------------------------------------------------------------ the API

export interface HodFixPatch {
  body?: string | null;
  display_number?: string | null;
  marks?: number | null;
}

/** One row of hod_list_subjects(). */
export interface HodSubject {
  id: string;
  name: string;
  slug: string | null;
}

export function normaliseSubjects(raw: unknown): HodSubject[] {
  const out: HodSubject[] = [];
  for (const x of rows(raw)) {
    const r = obj(x);
    const id = str(r.id);
    const name = str(r.name);
    if (id && name) out.push({ id, name: name.trim(), slug: str(r.slug) });
  }
  return out;
}

/** What hod_send_paper_to_ai() answers. */
export interface PaperSendResult {
  request_id: string;
  sent: number;
  moved_from_students: number;
}

export interface HodApi {
  isHod(): Promise<boolean>;
  team(): Promise<HodTeamMember[]>;
  assignments(): Promise<HodAssignment[]>;
  unassignedPapers(limit?: number): Promise<UnassignedPaper[]>;
  /** hod_held_back_papers(): papers waiting for verifiers that lack pictures or printed pages, so cannot be given out yet. */
  heldBackPapers(limit?: number): Promise<HeldBackPaper[]>;
  /**
   * hod_held_other_papers() (20261127110000): papers with work for a checker that are held for another reason (wrong PDF,
   * reference pages, unusable text...). null when the server does not have the function yet.
   */
  heldOtherPapers(limit?: number): Promise<HeldOtherPaper[] | null>;
  assignPaper(paperId: string, userId: string): Promise<void>;
  unassign(assignmentId: number): Promise<void>;
  /** distribute_unassigned_papers(): hands out what it can by the rules; returns how many papers were given. */
  distribute(): Promise<number>;
  /**
   * hod_handout_reasons() (20261126330000): read-only; for these papers (at most 200) and every active checker, the
   * hand-out rule that kept them apart. null when the server does not have the function yet; other failures throw.
   */
  handoutReasons(paperIds: string[]): Promise<HandoutReasons | null>;
  profiles(): Promise<HodVerifierProfile[]>;
  setProfile(userId: string, input: ProfileInput): Promise<void>;
  setPreferred(userId: string, subjects: string[]): Promise<void>;
  /** hod_list_subjects(): every subject on the site (20261012960000), for the preferred-subjects boxes. */
  subjects(): Promise<HodSubject[]>;
  /** hod_action_history(): newest first; pass the oldest `at` seen as `before` for the next page. */
  history(filter: { actor?: string | null; role?: string | null; before?: string | null; limit?: number }): Promise<HistoryRow[]>;
  /** hod_send_back(): a question a student sent up goes back to the students. */
  sendBack(questionId: string, note: string): Promise<void>;
  /**
   * hod_send_back_cleared() (20261218100000): a question the computer cleared goes back to the student checkers. The
   * note may be empty. offReady: the paper was on the Ready list and left it (a paper with an open question cannot stay).
   */
  sendBackCleared(questionId: string, note: string): Promise<{ offReady: boolean; toHod?: true }>;
  /** hod_ai_redo_decide() (20261118100000): yes marks the question "needs AI review" (the reason stays); no keeps it with the HOD as an ordinary help request. */
  aiRedoDecide(questionId: string, approve: boolean, note: string): Promise<void>;
  /** hod_ai_redo_list() (20261119100000): every question approved for the AI to redo (and those already redone), across papers. */
  aiRedoList(): Promise<HodAiRedoItem[]>;
  /**
   * hod_send_to_ai() (20261127140000): the HOD sends ONE question that is waiting for them to the AI re-read queue, with a
   * reason (5 to 500 characters). Same mark as a student's request after a yes. Throws the server's own sentence; a server
   * without the function throws a "not switched on" error (sendFailureWords words it).
   */
  sendToAi(questionId: string, reason: string): Promise<void>;
  /** hod_undo_send_to_ai(): takes it back, only while the AI has not picked it up. */
  undoSendToAi(questionId: string): Promise<void>;
  /** hod_paper_ai_counts(): read only, how many questions a whole-paper send would take. null when the server does not have it yet. */
  paperAiCounts(auditPaperId: string): Promise<PaperAiCounts | null>;
  /** hod_send_paper_to_ai(): ONE request for the whole paper; every open question waiting on the HOD (and, if asked, the ones with the students) goes with the one reason. */
  sendPaperToAi(auditPaperId: string, reason: string, includeOther: boolean): Promise<PaperSendResult>;
  /** hod_undo_send_paper_to_ai(): takes the whole request back (all or nothing), only while the AI has not picked anything up. */
  undoSendPaperToAi(requestId: string): Promise<void>;
  /** hod_ai_redo_count(): the number on the Send to AI tab. null when the server does not have it yet. */
  aiRedoCount(): Promise<number | null>;
  /**
   * hod_send_paper_back_to_checking() (20261127140000): a paper on the Ready list leaves it and its passed questions go back to
   * the student checkers, with a reason that is logged. Returns how many questions were reopened, and how many of them
   * came to Needs you because no checker can be shown them (0 until 20261231150200 is on).
   */
  sendPaperBackToChecking(auditPaperId: string, reason: string): Promise<{ reopened: number; toHod: number }>;
  pictureUrl(path: string): Promise<string | null>;
  /** The stored diagram(s) of one question and of the shared stem above it (verifier_question_diagrams lets an HOD in). Never throws: empty when there is none. */
  questionDiagrams(questionId: string): Promise<QuestionDiagram[]>;
  /** The public address of a figure already on the site (paper-figures bucket); no network call. */
  figureUrl(path: string): string | null;
  paperPages(paperId: string): Promise<PaperPage[]>;
  /** ai_trust_meter(): how far each AI confidence level has got toward the trust bar. */
  aiTrust(): Promise<TrustRow[]>;
  /** admin_set_ai_trust(): admin only; the server refuses to trust a level that has not earned it. */
  setAiTrust(level: TrustLevel, decision: TrustDecision, trusted: boolean): Promise<void>;

  // ---- the go-live side (20261012*): every call checks is_hod() inside; the server's own
  // sentence is the error message and is shown as written.
  /** hod_desk_counts(): the numbers on the tab badges. */
  deskCounts(): Promise<HodDeskCounts>;
  /** hod_paper_trail(): where each pipeline paper is on the route. */
  paperTrail(): Promise<HodTrailRow[]>;
  /** hod_needs_you_papers(): papers with questions only an HOD can settle. */
  needsYouPapers(): Promise<HodNeedsYouPaper[]>;
  /** hod_needs_you_questions(): the open questions on one paper, in order. */
  needsYouQuestions(auditPaperId: string): Promise<HodNeedsQuestion[]>;
  /** hod_set_question_state(): 'pass' | 'set_aside' (needs a note) | 'reopen'. Returns the new state. */
  setQuestionState(questionId: string, state: 'pass' | 'set_aside' | 'reopen', note?: string): Promise<string>;
  /** hod_edit_question(): a versioned edit; returns the new version. Only the changed keys are sent. */
  editQuestion(questionId: string, version: number, changes: Record<string, unknown>, note?: string): Promise<number>;
  /**
   * hod_queue_paper() (20261127110000): puts a finished paper on the Ready to go live list. Throws the server's own sentence
   * when the paper is not ready for it; throws a "not switched on yet" error when the server does not have the function.
   */
  queuePaper(auditPaperId: string): Promise<void>;
  /** hod_ready_papers(): papers waiting for a yes, with the four checks. */
  readyPapers(): Promise<HodReadyPaper[]>;
  /** hod_unqueued_papers_count(): papers fully checked but not yet queued for the desk. A server without it answers 0. */
  unqueuedCount(): Promise<number>;
  /** hod_unqueued_papers() (20261127110000): which papers the banner counts. null when the server does not have it yet. */
  unqueuedPapers(): Promise<UnqueuedPaper[] | null>;
  /** hod_paper_preview(): the paper, its questions, counts, pages and the four checks. */
  paperPreview(auditPaperId: string): Promise<HodPreview>;
  /** hod_update_publish_meta(): one header field before the paper goes live. */
  updatePublishMeta(auditPaperId: string, field: string, value: string): Promise<void>;
  /**
   * hod_approve_paper(): refuses unless all four checks pass; publishes. Questions left out
   * (set aside) no longer block, but the HOD must confirm them: pass `confirmLeftOut` true
   * (p_confirm_left_out). The parameter is sent only when true, so a server that does not
   * know it yet still answers.
   */
  approvePaper(auditPaperId: string, note?: string, confirmLeftOut?: boolean): Promise<{ live_bank_paper_id: string | null; question_count: number }>;
  /**
   * hod_publish_anyway(): publish although a check failed, with a reason of at least 10 characters that is saved in the
   * paper's history together with the checks skipped. Throws the server's error as is, so a server that does not have
   * the function yet (the owner has not pasted the file) throws "function not found", which the screen words as
   * "not switched on yet" (overrideErrorWords). Left-out questions keep their own confirmation.
   */
  publishAnyway(auditPaperId: string, reason: string, note?: string, confirmLeftOut?: boolean): Promise<{ live_bank_paper_id: string | null; question_count: number; overridden: string[] }>;
  /** hod_override_marks(): the papers published anyway, for the small marker in Live papers. Null when the server does not have it yet. */
  overrideMarks(): Promise<OverrideMark[] | null>;
  /** hod_live_papers(): every library paper, live and hidden. */
  livePapers(): Promise<HodLivePaper[]>;
  /** The two long texts of one library paper, which the list leaves out to stay light. Null when they cannot be read (a hidden paper is readable by admins only). */
  livePaperTexts(paperId: string): Promise<LivePaperTexts | null>;
  hidePaper(paperId: string, reason: string): Promise<void>;
  restorePaper(paperId: string): Promise<void>;
  /** hod_edit_live_paper(): one detail of a live paper; null clears it. */
  editLivePaper(paperId: string, field: string, value: string | null): Promise<void>;
  /** hod_student_uploads() */
  studentUploads(status: UploadStatus): Promise<HodStudentUpload[]>;
  /** hod_review_upload() */
  reviewUpload(id: string, decision: 'approved' | 'rejected', note?: string): Promise<void>;
  /** A 10-minute signed link to one uploaded file, or null. */
  uploadFileUrl(path: string): Promise<string | null>;
  /** ai_trust_overall(): the one counter. */
  aiTrustOverall(): Promise<AiTrustOverall>;
  /** explain_assignment(): why this paper suits (or does not suit) this verifier. */
  explainAssignment(checkerId: string, auditPaperId: string): Promise<AssignmentExplanation>;
  /** hod_paper_timeline(): the dates of one paper's key moments. null when the server cannot say (the function is not installed yet). */
  paperTimeline(auditPaperId: string): Promise<PaperMoments | null>;
  /** hod_paper_activity(): when each held paper's holder last did anything on it. null when the server cannot say; then only never-started papers can be called stuck. */
  paperActivity(): Promise<PaperActivity[] | null>;
  /** hod_unstaged_pictures(): the ready pictures that have no public copy yet. null when the server cannot say (the function is not installed yet). */
  unstagedPictures(auditPaperId: string): Promise<StagePictureItem[] | null>;
  /** Copy one private picture to the public figures store with the HOD's own session. "Already there" counts as done. */
  copyPictureToSite(item: StagePictureItem): Promise<void>;
  /** hod_confirm_staged_picture(): the server checks the copies exist and records the public path; the version lock applies. */
  confirmStagedPicture(questionId: string, version: number): Promise<void>;
}

/** The rows of hod_unstaged_pictures(), kept only when every field the copy needs is there. */
export function normaliseStageItems(raw: unknown): StagePictureItem[] {
  const out: StagePictureItem[] = [];
  for (const r of rows(raw)) {
    const o = obj(r);
    const questionId = str(o.question_id);
    const from = str(o.from_path);
    const to = str(o.to_path);
    if (!questionId || !from || !to) continue;
    out.push({ question_id: questionId, question_version: num(o.question_version), from_path: from, to_path: to, is_first: o.is_first === true });
  }
  return out;
}

/** True when a storage upload failed only because the public copy is already there (a second tab, or a retry). */
export function isAlreadyThere(error: { message?: string; statusCode?: string | number } | null | undefined): boolean {
  if (!error) return false;
  return String(error.statusCode ?? '') === '409' || /already exists|duplicate/i.test(error.message ?? '');
}

/** A desk call that has not answered in 60 seconds is cut off and fails like a lost connection. Without a limit,
 *  one hung call left the shared "busy" flag on for good and every Assign / Move button stayed dead until a reload. */
const HOD_CALL_TIMEOUT_MS = 60_000;

async function call(fn: string, args?: Record<string, unknown>): Promise<unknown> {
  // The request is not aborted (a desk action may still land on the server); the screen just stops waiting,
  // and the HOD screen's own read-back shows what really happened.
  const { data, error } = await withTimeout(supabase.rpc(fn as never, (args ?? {}) as never), HOD_CALL_TIMEOUT_MS);
  if (error) throw error;
  return data;
}

/** True or false when the server answered; throws when the call failed, so a broken
 *  connection is not read as "this account is not an HOD". */
export async function isHod(): Promise<boolean> {
  const { data, error } = await supabase.rpc('is_hod' as never);
  if (error) throw error;
  return Boolean(data);
}

export const realHodApi: HodApi = {
  isHod,
  async team() {
    return normaliseTeam(await call('hod_team'));
  },
  async assignments() {
    return normaliseAssignments(await call('hod_assignments'));
  },
  async unassignedPapers(limit = 200) {
    return normaliseUnassigned(await call('hod_unassigned_papers', { p_limit: limit }));
  },
  async heldBackPapers(limit = 200) {
    return normaliseHeldBack(await call('hod_held_back_papers', { p_limit: limit }));
  },
  async heldOtherPapers(limit = 200) {
    try {
      return normaliseHeldOther(await call('hod_held_other_papers', { p_limit: limit }));
    } catch (err) {
      // Until the owner pastes the file there is no such function: show nothing, never an error.
      if (isMissingFunctionError(err)) return null;
      throw err;
    }
  },
  async assignPaper(paperId, userId) {
    await call('hod_assign_paper', { p_paper_id: paperId, p_user_id: userId });
  },
  async distribute() {
    return num(await call('distribute_unassigned_papers'));
  },
  async handoutReasons(paperIds) {
    const { data, error } = await withTimeout(
      supabase.rpc('hod_handout_reasons' as never, { p_paper_ids: paperIds.slice(0, REASONS_MAX) } as never),
      HOD_CALL_TIMEOUT_MS,
    );
    if (error) {
      if (isMissingFunctionError(error)) return null;
      throw error;
    }
    return normaliseHandoutReasons(data);
  },
  async profiles() {
    return normaliseVerifierProfiles(await call('hod_verifier_profiles'));
  },
  async setProfile(userId, i) {
    await call('hod_set_verifier_profile', {
      p_user_id: userId,
      p_full_name: i.full_name.trim(),
      p_grade: i.grade,
      p_school: i.school.trim(),
      p_board: i.board.trim(),
      p_valid_until: i.valid_until,
    });
  },
  async setPreferred(userId, subjects) {
    await call('hod_set_preferred_subjects', { p_user_id: userId, p_subjects: subjects });
  },
  async subjects() {
    return normaliseSubjects(await call('hod_list_subjects'));
  },
  async history({ actor = null, role = null, before = null, limit = 100 }) {
    return normaliseHistory(
      await call('hod_action_history', { p_actor: actor, p_role: role || null, p_limit: limit, p_before: before }),
    );
  },
  async unassign(assignmentId) {
    await call('hod_unassign', { p_assignment_id: assignmentId });
  },
  async sendBack(questionId, note) {
    await call('hod_send_back', { p_question_id: questionId, p_note: note });
  },
  async sendBackCleared(questionId, note) {
    const out = await call('hod_send_back_cleared', { p_question_id: questionId, p_note: note.trim() });
    const o = out && typeof out === 'object' && !Array.isArray(out) ? (out as Record<string, unknown>) : {};
    return { offReady: o.off_ready === true, ...(o.to_hod === true ? { toHod: true as const } : {}) };
  },
  async aiRedoDecide(questionId, approve, note) {
    await call('hod_ai_redo_decide', { p_question_id: questionId, p_approve: approve, p_note: note || null });
  },
  async aiRedoList() {
    return normaliseAiRedoList(await call('hod_ai_redo_list'));
  },
  async sendToAi(questionId, reason) {
    await call('hod_send_to_ai', { p_question_id: questionId, p_reason: reason.trim() });
  },
  async undoSendToAi(questionId) {
    await call('hod_undo_send_to_ai', { p_question_id: questionId });
  },
  async paperAiCounts(auditPaperId) {
    try {
      return normalisePaperAiCounts(await call('hod_paper_ai_counts', { p_audit_paper_id: auditPaperId }));
    } catch (err) {
      if (isMissingFunctionError(err as { code?: string })) return null;
      throw err;
    }
  },
  async sendPaperToAi(auditPaperId, reason, includeOther) {
    const out = obj(await call('hod_send_paper_to_ai', { p_audit_paper_id: auditPaperId, p_reason: reason.trim(), p_include_other: includeOther }));
    return { request_id: str(out.request_id) ?? '', sent: num(out.sent), moved_from_students: num(out.moved_from_students) };
  },
  async undoSendPaperToAi(requestId) {
    await call('hod_undo_send_paper_to_ai', { p_request_id: requestId });
  },
  async aiRedoCount() {
    try {
      return Math.max(0, num(await call('hod_ai_redo_count')));
    } catch {
      // A courtesy number: until the file is pasted, or if the call fails, the tab simply shows none.
      return null;
    }
  },
  async sendPaperBackToChecking(auditPaperId, reason) {
    const out = obj(await call('hod_send_paper_back_to_checking', { p_audit_paper_id: auditPaperId, p_reason: reason.trim() }));
    return { reopened: num(out.reopened), toHod: num(out.to_hod) };
  },
  pictureUrl: checkerPictureUrl,
  questionDiagrams: verifierQuestionDiagrams,
  figureUrl(path) {
    const base = String(import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
    return `${base}/storage/v1/object/public/paper-figures/${path.replace(/^\/+/, '')}`;
  },
  paperPages: paperPagePictures,
  async aiTrust() {
    return normaliseTrustRows(await call('ai_trust_meter'));
  },
  async setAiTrust(level, decision, trusted) {
    await call('admin_set_ai_trust', { p_level: level, p_decision: decision, p_trusted: trusted });
  },
  async deskCounts() {
    return normaliseDeskCounts(await call('hod_desk_counts'));
  },
  async paperTrail() {
    return normaliseTrail(await call('hod_paper_trail'));
  },
  async needsYouPapers() {
    return normaliseNeedsYouPapers(await call('hod_needs_you_papers'));
  },
  async needsYouQuestions(auditPaperId) {
    return normaliseNeedsQuestions(await call('hod_needs_you_questions', { p_audit_paper_id: auditPaperId }));
  },
  async setQuestionState(questionId, state, note) {
    const out = await call('hod_set_question_state', { p_question_id: questionId, p_state: state, p_note: note ?? null });
    return typeof out === 'string' ? out : state === 'pass' ? 'passed' : state === 'reopen' ? 'open' : 'set_aside';
  },
  async editQuestion(questionId, version, changes, note) {
    return num(
      await call('hod_edit_question', { p_question_id: questionId, p_version: version, p_changes: changes, p_note: note ?? null }),
    );
  },
  async queuePaper(auditPaperId) {
    await call('hod_queue_paper', { p_audit_paper_id: auditPaperId });
  },
  async readyPapers() {
    return normaliseReadyPapers(await call('hod_ready_papers'));
  },
  async unqueuedCount() {
    // The banner is a courtesy: until the migration is applied (or if the call fails) show nothing, never an error.
    try {
      return Math.max(0, num(await call('hod_unqueued_papers_count')));
    } catch {
      return 0;
    }
  },
  async unqueuedPapers() {
    try {
      return normaliseUnqueued(await call('hod_unqueued_papers'));
    } catch {
      return null;
    }
  },
  async paperPreview(auditPaperId) {
    return normalisePreview(await call('hod_paper_preview', { p_audit_paper_id: auditPaperId }));
  },
  async updatePublishMeta(auditPaperId, field, value) {
    await call('hod_update_publish_meta', { p_audit_paper_id: auditPaperId, p_field: field, p_value: value });
  },
  async approvePaper(auditPaperId, note, confirmLeftOut) {
    const args: Record<string, unknown> = { p_audit_paper_id: auditPaperId, p_note: note?.trim() ? note.trim() : null };
    if (confirmLeftOut === true) args.p_confirm_left_out = true;
    const out = obj(await call('hod_approve_paper', args));
    return { live_bank_paper_id: str(out.live_bank_paper_id), question_count: num(out.question_count) };
  },
  async publishAnyway(auditPaperId, reason, note, confirmLeftOut) {
    const args: Record<string, unknown> = {
      p_audit_paper_id: auditPaperId,
      p_reason: reason.trim(),
      p_note: note?.trim() ? note.trim() : null,
    };
    if (confirmLeftOut === true) args.p_confirm_left_out = true;
    const out = obj(await call('hod_publish_anyway', args));
    return {
      live_bank_paper_id: str(out.live_bank_paper_id),
      question_count: num(out.question_count),
      overridden: Array.isArray(out.overridden) ? out.overridden.filter((x): x is string => typeof x === 'string') : [],
    };
  },
  // Optional read (20261114200000_publish_override.sql): until it is pasted, or if the call fails, Live papers simply shows no marker.
  async overrideMarks() {
    try {
      return normaliseOverrideMarks(await call('hod_override_marks'));
    } catch {
      return null;
    }
  },
  async livePapers() {
    return normaliseLivePapers(await call('hod_live_papers'));
  },
  async livePaperTexts(paperId) {
    const { data, error } = await withTimeout(
      supabase.from('bank_papers').select('general_instructions, incomplete_note').eq('id', paperId).maybeSingle(),
      HOD_CALL_TIMEOUT_MS,
    );
    if (error) throw error;
    return data as unknown as LivePaperTexts | null; // the generated types predate these two columns
  },
  async hidePaper(paperId, reason) {
    await call('hod_hide_paper', { p_paper_id: paperId, p_reason: reason });
  },
  async restorePaper(paperId) {
    await call('hod_restore_paper', { p_paper_id: paperId });
  },
  async editLivePaper(paperId, field, value) {
    await call('hod_edit_live_paper', { p_paper_id: paperId, p_field: field, p_value: value });
  },
  async studentUploads(status) {
    return normaliseUploads(await call('hod_student_uploads', { p_status: status }));
  },
  async reviewUpload(id, decision, note) {
    await call('hod_review_upload', { p_id: id, p_decision: decision, p_note: note?.trim() ? note.trim() : null });
  },
  async uploadFileUrl(path) {
    const { data, error } = await supabase.storage.from('paper-submissions').createSignedUrl(path, 600);
    return error ? null : data?.signedUrl ?? null;
  },
  async aiTrustOverall() {
    return normaliseTrustOverall(await call('ai_trust_overall'));
  },
  async explainAssignment(checkerId, auditPaperId) {
    return normaliseExplanation(await call('explain_assignment', { p_checker: checkerId, p_audit_paper: auditPaperId }));
  },
  // The two reads below are optional: the server function may not be installed yet (PASTE_IN_SUPABASE_SQL_EDITOR_PAPER_STATUS_*.sql).
  // A missing function or a dropped connection is not an error on screen; the lists fall back to what they already know.
  async paperTimeline(auditPaperId) {
    try {
      return normaliseMoments(await call('hod_paper_timeline', { p_audit_paper: auditPaperId }));
    } catch {
      return null;
    }
  },
  async paperActivity() {
    try {
      return normaliseActivity(await call('hod_paper_activity'));
    } catch {
      return null;
    }
  },
  // Getting a ready picture onto the site by itself (20261113300000_auto_stage_pictures.sql). The first call answers null
  // only when the server does not have the function yet; a dropped connection or a refusal throws and is shown as such.
  async unstagedPictures(auditPaperId) {
    const { data, error } = await withTimeout(
      supabase.rpc('hod_unstaged_pictures' as never, { p_audit_paper_id: auditPaperId } as never),
      HOD_CALL_TIMEOUT_MS,
    );
    if (error) {
      if (isMissingFunctionError(error)) return null;
      throw error;
    }
    return normaliseStageItems(data);
  },
  async copyPictureToSite(item) {
    const down = await supabase.storage.from('audit-figures').download(item.from_path);
    if (down.error || !down.data) throw down.error ?? new Error('The picture could not be read.');
    const up = await supabase.storage
      .from('paper-figures')
      .upload(item.to_path, down.data, { contentType: down.data.type || 'image/png', upsert: false });
    if (up.error && !isAlreadyThere(up.error as { message?: string; statusCode?: string | number })) throw up.error;
  },
  async confirmStagedPicture(questionId, version) {
    await call('hod_confirm_staged_picture', { p_question_id: questionId, p_expected_version: version });
  },
};

// ---------------------------------------------------------- admin: the HODs

export interface HodAdminApi {
  listHods(): Promise<HodRow[]>;
  addHod(email: string): Promise<string>;
  removeHod(userId: string): Promise<void>;
}

export const realHodAdminApi: HodAdminApi = {
  async listHods() {
    return normaliseHods(await call('admin_list_hods'));
  },
  async addHod(email) {
    const out = await call('admin_add_hod', { p_email: email.trim() });
    return out as string;
  },
  async removeHod(userId) {
    await call('admin_remove_hod', { p_user_id: userId });
  },
};
