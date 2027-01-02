/* A teacher's half-filled application, kept on this phone for a week (2 Jan 2027). It used to last only while the tab
   was open, so a call in the middle of step 4 could lose five steps of typing.

   A phone may be shared, so after the tab is closed nothing is put back in the form by itself: the page asks "Carry on?"
   first and shows only the first name. In the SAME tab (a refresh, a back swipe) it is the same person, so it comes back
   at once. Consent and the photo are never kept. Every storage call is wrapped: a browser that blocks storage simply
   keeps nothing. */

export const JOIN_DRAFT_KEY = 'shikshaq_join_apply_draft';
/** Marks the tab the form is being filled in. */
export const JOIN_DRAFT_TAB_KEY = 'shikshaq_join_apply_tab';
export const JOIN_DRAFT_DAYS = 7;

export type JoinAnswers = Record<string, unknown>;
export interface JoinDraft {
  step: number;
  formData: JoinAnswers;
  /** When it was last saved, in ms. */
  savedAt: number;
}

/** True when the person really typed or picked something. */
export function hasAnswers(formData: JoinAnswers): boolean {
  return Object.entries(formData).some(([k, v]) => k !== 'mou_consent' && typeof v === 'string' && v.trim() !== '');
}

/** Pure: saved text back as a draft; null when it is not one, holds nothing, or is older than a week. */
export function parseJoinDraft(raw: string | null, now: number, steps: number): JoinDraft | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as { step?: unknown; formData?: unknown; savedAt?: unknown } | null;
    if (!p || typeof p.formData !== 'object' || p.formData === null || Array.isArray(p.formData)) return null;
    if (typeof p.savedAt !== 'number') return null;
    const age = now - p.savedAt;
    if (age > JOIN_DRAFT_DAYS * 86_400_000 || age < -86_400_000) return null;
    const formData = p.formData as JoinAnswers;
    if (!hasAnswers(formData)) return null;
    const step = typeof p.step === 'number' && Number.isInteger(p.step) && p.step >= 0 && p.step < steps ? p.step : 0;
    return { step, formData: { ...formData, mou_consent: false }, savedAt: p.savedAt };
  } catch {
    return null;
  }
}

export interface OpenedDraft {
  /** Put straight back: the same tab was filling it in. */
  restored: JoinDraft | null;
  /** Ask first: it was left here earlier. */
  offered: JoinDraft | null;
}

export function openJoinDraft(steps: number, now = Date.now()): OpenedDraft {
  try {
    // A form open while the site was updated kept its answers in the tab only.
    const old = sessionStorage.getItem(JOIN_DRAFT_KEY);
    if (old) {
      sessionStorage.removeItem(JOIN_DRAFT_KEY);
      const moved = parseJoinDraft(JSON.stringify({ ...(JSON.parse(old) as object), savedAt: now }), now, steps);
      if (moved) return { restored: moved, offered: null };
    }
    const draft = parseJoinDraft(localStorage.getItem(JOIN_DRAFT_KEY), now, steps);
    if (!draft) {
      localStorage.removeItem(JOIN_DRAFT_KEY);
      return { restored: null, offered: null };
    }
    return sessionStorage.getItem(JOIN_DRAFT_TAB_KEY) === '1' ? { restored: draft, offered: null } : { restored: null, offered: draft };
  } catch {
    return { restored: null, offered: null };
  }
}

export function saveJoinDraft(step: number, formData: object, now = Date.now()): void {
  try {
    if (!hasAnswers(formData as JoinAnswers)) return;
    localStorage.setItem(JOIN_DRAFT_KEY, JSON.stringify({ step, formData: { ...formData, mou_consent: false }, savedAt: now }));
    sessionStorage.setItem(JOIN_DRAFT_TAB_KEY, '1');
  } catch {
    /* storage unavailable: the form still works, it just cannot be put back */
  }
}

export function clearJoinDraft(): void {
  try {
    localStorage.removeItem(JOIN_DRAFT_KEY);
    sessionStorage.removeItem(JOIN_DRAFT_KEY);
    sessionStorage.removeItem(JOIN_DRAFT_TAB_KEY);
  } catch {
    /* nothing to clear */
  }
}

/** "Rina" from "Rina Sen"; empty when there is no name yet. */
export function firstNameOf(formData: JoinAnswers): string {
  return typeof formData.name === 'string' ? (formData.name.trim().split(/\s+/)[0] ?? '').slice(0, 30) : '';
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "today", "yesterday" or "on Tuesday": a draft is never older than a week, so the weekday is enough. */
export function whenLeft(savedAt: number, now = Date.now()): string {
  const day = (ms: number) => { const d = new Date(ms); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000; };
  const gap = day(now) - day(savedAt);
  if (gap <= 0) return 'today';
  return gap === 1 ? 'yesterday' : gap >= 7 ? 'a week ago' : `on ${DAYS[new Date(savedAt).getDay()]}`;
}
