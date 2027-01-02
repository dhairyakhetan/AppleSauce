/* What a signed-out visitor typed on the recommend-a-teacher form, kept in this tab while they sign in. */

export interface RecommendForm {
  teacherName: string;
  subject: string;
  area: string;
  contact: string;
  reason: string;
}

const EMPTY: RecommendForm = { teacherName: '', subject: '', area: '', contact: '', reason: '' };
const KEY = 'shikshaq_recommend_draft';

/** The kept form, or an empty one. */
export function readRecommendDraft(): RecommendForm {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Record<string, unknown> | null;
    const form = { ...EMPTY };
    for (const k of Object.keys(EMPTY) as (keyof RecommendForm)[]) {
      const v = kept?.[k];
      if (typeof v === 'string') form[k] = v.slice(0, 1000);
    }
    return form;
  } catch {
    return { ...EMPTY };
  }
}

export function saveRecommendDraft(form: RecommendForm): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(form));
  } catch {
    /* storage unavailable: signing in still works, the form just starts empty */
  }
}

export function clearRecommendDraft(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}
