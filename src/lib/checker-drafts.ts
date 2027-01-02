/**
 * What a checker has typed on one question, and what pressing a button does
 * with it. Pure (no React, no network) so the rules are tested without a
 * login and without a browser.
 *
 * Two jobs, both born from the 2026-10-11 release QA:
 *
 *  1. planAnswer(): the ONE place that decides "Looks right" versus "save a
 *     fix", and what a fix sends. A fix whose words were not touched sends
 *     body null (the stored words stay byte for byte), so changing only the
 *     marks or the number can never rewrite the question. The repeated
 *     leading number is stripped only from words the checker really edited.
 *     Drafts carry the question they belong to; a plan for drafts that belong
 *     to another question is refused, so the previous question's words can
 *     never be sent with this question's id.
 *
 *  2. A draft autosave in localStorage, per person and question, so typed
 *     work survives a refresh, closing the tab, the two Back buttons and a
 *     lease that ran out. The person is part of the key (draftScope), a draft
 *     older than DRAFT_MAX_AGE_MS is dropped, and sign-out clears them all.
 *     Drafts kept by the older version (sessionStorage, no person in the key)
 *     are moved across the first time their question opens.
 *     Every storage call is wrapped: private mode and blocked storage just
 *     mean no autosave.
 */

import { DRAFT_PREFIX, clearAllDrafts, legacyStore, store } from '@/lib/checker-draft-store';
import { stripLeadingNumberPrefix } from '@/lib/checker-body';
import type { ClearableField } from '@/lib/checker-verdict-next';
import { fromEditable, optionsChange, toEditable, type EditableOption } from '@/lib/option-editing';

export interface DraftQuestion {
  id: string;
  version?: number | null;
  body: string | null;
  display_number: string | null;
  marks: number | null;
  /** The answer options as stored (checkers can change them since 25 Nov 2026). */
  options?: unknown;
}

export interface Drafts {
  body: string;
  number: string;
  marks: string;
  printedTypo: boolean;
  typoNote: string;
  /** The answer options as edited. Left out (or empty) means none; drafts kept before options could be edited have none. */
  options?: EditableOption[];
}

/** The marks box shows a number as text, empty when there are none. */
export function marksText(marks: number | null | undefined): string {
  return marks != null ? String(marks) : '';
}

/** What the boxes hold when a question first opens. `lost` is the computer's
 *  reading of a question whose words were lost (shown for the checker to confirm). */
export function draftsFromQuestion(q: DraftQuestion, lost: string | null = null): Drafts {
  return {
    body: lost ?? q.body ?? '',
    number: q.display_number ?? '',
    marks: marksText(q.marks),
    printedTypo: false,
    typoNote: '',
    options: toEditable(q.options),
  };
}

/** The options as they would be stored, for comparing two edits of them (ids and blank rows do not count). */
function optionsKey(list: EditableOption[] | undefined): string {
  return JSON.stringify(fromEditable(list ?? []));
}

/** True when two sets of boxes hold the same things. */
export function sameDrafts(a: Drafts, b: Drafts): boolean {
  return (
    a.body === b.body &&
    a.number === b.number &&
    a.marks === b.marks &&
    a.printedTypo === b.printedTypo &&
    a.typoNote === b.typoNote &&
    optionsKey(a.options) === optionsKey(b.options)
  );
}

/** True when the boxes differ from the stored question. */
export function isEdited(q: DraftQuestion, d: Pick<Drafts, 'body' | 'number' | 'marks' | 'options'>): boolean {
  return (
    d.body !== (q.body ?? '') ||
    d.number !== (q.display_number ?? '') ||
    d.marks !== marksText(q.marks) ||
    (d.options !== undefined && optionsChange(q.options, d.options) !== null)
  );
}

/** How long a first Esc on unsaved changes stays "armed" for a second one. */
export const ESC_CONFIRM_MS = 4000;
export const ESC_AGAIN_NOTICE = 'Press Esc again to throw away your changes.';

/**
 * What Esc does while editing. With nothing typed to lose it cancels at once;
 * with unsaved changes the first press only asks (`armedAt` = when it asked),
 * and a second press within ESC_CONFIRM_MS cancels.
 */
export function escapeStep(unsaved: boolean, armedAt: number | null, now: number): 'cancel' | 'confirm' {
  if (!unsaved) return 'cancel';
  return armedAt !== null && now - armedAt <= ESC_CONFIRM_MS ? 'cancel' : 'confirm';
}

export type AnswerPlan =
  | { kind: 'pass' }
  | {
      kind: 'fix';
      patch: { body: string | null; display_number: string | null; marks: number | null; options?: unknown[]; clear?: ClearableField[] };
      printedTypo: boolean;
      /** Whether the words themselves are part of this save. */
      bodyChanged: boolean;
      /** The number prefix removed from edited words, when there was one. */
      strippedPrefix: string | null;
    }
  | { kind: 'refuse'; why: 'wrong-question' };

export interface PlanInput {
  question: DraftQuestion;
  drafts: Drafts;
  /** Which question the drafts were made for (`draftOwnerKey`). */
  draftsFor: string;
  /** 'fix' = the Fix it screen is open, so Looks right means "save". */
  mode: 'check' | 'fix' | 'split';
  /** The computer's reading of a lost-text question, when there is one. */
  lost?: string | null;
}

/** Identifies the question (and fetch) a set of drafts belongs to. */
export function draftOwnerKey(q: DraftQuestion | null | undefined, fetchedAt: number): string {
  return q ? `${q.id}|${q.version ?? ''}|${fetchedAt}` : '';
}

/**
 * What to send for "Looks right" / "Save, now it matches". Either a plain
 * pass, or a fix. For a fix, `body` is null unless the words were edited
 * (compared with what is stored), so a marks-only or number-only save leaves
 * the question's text exactly as it was.
 */
export function planAnswer(input: PlanInput, ownerNow: string): AnswerPlan {
  const { question, drafts, draftsFor, mode } = input;
  if (draftsFor !== ownerNow) return { kind: 'refuse', why: 'wrong-question' };
  // Nothing changed is a plain pass, even when Fix it was open (audit CK-05, 27 Nov 2026): a checker who only opened Fix
  // it to look closer must not be counted as having corrected the computer. A ticked typo box still goes the fix way, so
  // the "change the words" rule can speak.
  if (!isEdited(question, drafts) && !(mode === 'fix' && drafts.printedTypo)) return { kind: 'pass' };

  const savedNumber = drafts.number.trim() || null;
  const stored = question.body ?? '';
  const touched = drafts.body !== stored;
  let body: string | null = null;
  let strippedPrefix: string | null = null;
  if (touched) {
    // Owner: "the number lives in the number box only". Only a leading
    // number prefix is ever removed, and only from words the checker edited.
    const { stripped, removed } = stripLeadingNumberPrefix(drafts.body, savedNumber);
    strippedPrefix = removed;
    body = stripped !== stored ? stripped : null;
  }
  const marks = drafts.marks.trim() === '' ? null : Number(drafts.marks);
  // The server reads a null number or marks as "not changed", so a box the checker emptied is named here (p_clear).
  const clear: ClearableField[] = [];
  if (marks === null && question.marks != null) clear.push('marks');
  if (savedNumber === null && (question.display_number ?? '').trim() !== '') clear.push('display_number');
  // The options go along only when the checker really changed them, so a fix of the words never touches them.
  const options = drafts.options ? optionsChange(question.options, drafts.options) : null;
  return {
    kind: 'fix',
    patch: {
      body,
      display_number: savedNumber,
      marks,
      ...(options ? { options } : {}),
      ...(clear.length ? { clear } : {}),
    },
    printedTypo: mode === 'fix' && drafts.printedTypo,
    bodyChanged: body !== null,
    strippedPrefix,
  };
}

/* ------------------------------------------------------------------------ */
/* Autosave                                                                  */
/* ------------------------------------------------------------------------ */


export { clearAllDrafts };

/** A kept draft older than this is forgotten (a week). */
export const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** The scope drafts are kept under: the site scope AND the person, so a shared computer never offers one person's
 *  typed words to another. */
export function draftScope(scope: string, userId: string | null | undefined): string {
  return `${scope}.${userId || 'anon'}`;
}

/** The scope the older version used (no person in it): the part before the first dot. */
function legacyScopeOf(scope: string): string {
  const dot = scope.indexOf('.');
  return dot === -1 ? scope : scope.slice(0, dot);
}

interface StoredDraft {
  v: number | null;
  body: string;
  number: string;
  marks: string;
  printedTypo: boolean;
  typoNote: string;
  /** Absent in drafts kept before options could be edited. */
  options?: EditableOption[];
  /** When it was kept (ms since epoch). Absent in drafts moved over from the older version. */
  t?: number;
}

function storageKey(scope: string, questionId: string): string {
  return `${DRAFT_PREFIX}${scope}.${questionId}`;
}

export function saveDraft(scope: string, q: DraftQuestion, d: Drafts, storage: Storage | null = store(), now: number = Date.now()): void {
  if (!storage) return;
  try {
    const value: StoredDraft = {
      v: q.version ?? null,
      body: d.body,
      number: d.number,
      marks: d.marks,
      printedTypo: d.printedTypo,
      typoNote: d.typoNote,
      options: d.options,
      t: now,
    };
    storage.setItem(storageKey(scope, q.id), JSON.stringify(value));
  } catch {
    /* full or blocked: the draft just is not kept */
  }
}

/** Forget drafts older than DRAFT_MAX_AGE_MS, and ones that cannot be read. A draft with no age (moved over from the
 *  older version) starts its week now. Never throws. */
export function pruneDrafts(storage: Storage | null = store(), now: number = Date.now()): void {
  if (!storage) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k.startsWith(DRAFT_PREFIX)) keys.push(k);
    }
    for (const k of keys) {
      const raw = storage.getItem(k);
      let parsed: Partial<StoredDraft> | null = null;
      try {
        parsed = raw ? (JSON.parse(raw) as Partial<StoredDraft>) : null;
      } catch {
        parsed = null;
      }
      if (!parsed || typeof parsed !== 'object') {
        storage.removeItem(k);
      } else if (typeof parsed.t !== 'number') {
        storage.setItem(k, JSON.stringify({ ...parsed, t: now }));
      } else if (now - parsed.t > DRAFT_MAX_AGE_MS) {
        storage.removeItem(k);
      }
    }
  } catch {
    /* blocked storage: nothing to tidy */
  }
}

export function clearDraft(scope: string, questionId: string, storage: Storage | null = store(), legacy: Storage | null = legacyStore()): void {
  try {
    storage?.removeItem(storageKey(scope, questionId));
  } catch {
    /* nothing to do */
  }
  try {
    legacy?.removeItem(storageKey(legacyScopeOf(scope), questionId));
  } catch {
    /* nothing to do */
  }
}

export interface RestoredDraft {
  drafts: Drafts;
  /** False when the question changed after the draft was typed: the words
   *  are shown for copying, never put back into the editor. */
  current: boolean;
}

/** The kept options when they are well formed, else the question's own (a draft from before options were editable). */
function storedOptions(raw: unknown, q: DraftQuestion): EditableOption[] {
  if (!Array.isArray(raw)) return toEditable(q.options);
  const ok = raw.every(
    (o) =>
      o &&
      typeof o === 'object' &&
      typeof (o as EditableOption).id === 'number' &&
      ((o as EditableOption).shape === 'string' || (o as EditableOption).shape === 'object') &&
      typeof (o as EditableOption).label === 'string' &&
      typeof (o as EditableOption).text === 'string',
  );
  return ok ? (raw as EditableOption[]) : toEditable(q.options);
}

/** A draft the older version kept in this tab: moved to the per-person key once, then removed from the tab. */
function adoptLegacyDraft(scope: string, questionId: string, storage: Storage, legacy: Storage | null, now: number): string | null {
  if (!legacy) return null;
  try {
    const legacyKey = storageKey(legacyScopeOf(scope), questionId);
    const raw = legacy.getItem(legacyKey);
    if (!raw) return null;
    legacy.removeItem(legacyKey);
    const parsed = JSON.parse(raw) as Partial<StoredDraft> | null;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.body !== 'string') return null;
    const moved = JSON.stringify({ ...parsed, t: now });
    storage.setItem(storageKey(scope, questionId), moved);
    return moved;
  } catch {
    return null;
  }
}

/** The draft kept for this question, or null. Never throws. */
export function loadDraft(
  scope: string,
  q: DraftQuestion,
  lost: string | null = null,
  storage: Storage | null = store(),
  legacy: Storage | null = legacyStore(),
  now: number = Date.now(),
): RestoredDraft | null {
  if (!storage) return null;
  try {
    const key = storageKey(scope, q.id);
    let raw = storage.getItem(key);
    if (!raw) raw = adoptLegacyDraft(scope, q.id, storage, legacy, now);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<StoredDraft> | null;
    if (!s || typeof s !== 'object' || typeof s.body !== 'string') return null;
    if (typeof s.t === 'number' && now - s.t > DRAFT_MAX_AGE_MS) {
      storage.removeItem(key);
      return null;
    }
    const drafts: Drafts = {
      body: s.body,
      number: typeof s.number === 'string' ? s.number : '',
      marks: typeof s.marks === 'string' ? s.marks : '',
      printedTypo: Boolean(s.printedTypo),
      typoNote: typeof s.typoNote === 'string' ? s.typoNote : '',
      options: storedOptions(s.options, q),
    };
    // Same version = the draft still sits on the question it was typed on.
    const current = (s.v ?? null) === (q.version ?? null);
    // Nothing the checker typed beyond what the question opens with.
    if (sameDrafts(drafts, draftsFromQuestion(q, lost))) return null;
    return { drafts, current };
  } catch {
    return null;
  }
}
