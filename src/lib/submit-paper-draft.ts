/* What was typed on the submit-a-paper form, kept in this tab only
   (sessionStorage, gone when the tab closes) so a reload or an accidental back
   swipe does not throw it away. Files cannot be kept this way. */

export interface SubmitPaperForm {
  school: string;
  board: string;
  cls: string;
  subject: string;
  year: string;
  examType: string;
  name: string;
  contact: string;
}

export const EMPTY_SUBMIT_FORM: SubmitPaperForm = {
  school: '', board: '', cls: '', subject: '', year: '', examType: '', name: '', contact: '',
};

export const SUBMIT_DRAFT_KEY = 'shikshaq_submit_paper_draft';

/** Pure: true when nothing has been typed. */
export function isBlankForm(form: SubmitPaperForm): boolean {
  return (Object.keys(EMPTY_SUBMIT_FORM) as (keyof SubmitPaperForm)[]).every((k) => form[k].trim() === '');
}

/** Pure: the saved text back as a form, or null when it is not one or holds nothing. */
export function parseSubmitDraft(raw: string | null): SubmitPaperForm | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const form = { ...EMPTY_SUBMIT_FORM };
    for (const k of Object.keys(form) as (keyof SubmitPaperForm)[]) {
      const v = parsed[k];
      if (typeof v === 'string') form[k] = v.slice(0, 300);
    }
    return isBlankForm(form) ? null : form;
  } catch {
    return null;
  }
}

export function readSubmitDraft(): SubmitPaperForm | null {
  try {
    return parseSubmitDraft(sessionStorage.getItem(SUBMIT_DRAFT_KEY));
  } catch {
    return null;
  }
}

/** Saves the form, or removes the saved copy when it is blank. */
export function saveSubmitDraft(form: SubmitPaperForm): void {
  try {
    if (isBlankForm(form)) sessionStorage.removeItem(SUBMIT_DRAFT_KEY);
    else sessionStorage.setItem(SUBMIT_DRAFT_KEY, JSON.stringify(form));
  } catch {
    /* storage unavailable: the form still works, it just cannot be restored */
  }
}

export function clearSubmitDraft(): void {
  try {
    sessionStorage.removeItem(SUBMIT_DRAFT_KEY);
  } catch {
    /* nothing to clear */
  }
}
