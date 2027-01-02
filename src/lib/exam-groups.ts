/* Schools print the same sitting in many ways ("Half Yearly Examination", "HALF-YEARLY EXAM", "PRE BOARD- II"). The stored
   name is kept exactly as printed; only the filter treats the spellings as one. Every choice here finds at least one live
   paper (checked 31 Dec 2026). A sitting that fits none of them (a first term paper, a chapter collection) is found without
   the filter. */

export const EXAM_GROUPS = [
  'Board Examination',
  'Pre-board Examination',
  'Half-yearly Examination',
  'Annual Examination',
  'Unit Test',
  'Sample Paper',
] as const;

export type ExamGroup = (typeof EXAM_GROUPS)[number];

/** The choice an exam name belongs to, or null when it fits none. */
export function examGroup(exam: string | null | undefined): ExamGroup | null {
  const name = (exam ?? '').toLowerCase();
  // Pre-board before board: every pre-board name has "board" in it.
  if (/\bpre[\s-]*(board|isc|icse|lim)|rehearsal|selection/.test(name)) return 'Pre-board Examination';
  if (/half[\s-]*yearly/.test(name)) return 'Half-yearly Examination';
  if (/\bboard\b/.test(name)) return 'Board Examination';
  if (/annual|\bfinal\b/.test(name)) return 'Annual Examination';
  if (/sample|specimen/.test(name)) return 'Sample Paper';
  if (/\btest\b|assessment/.test(name)) return 'Unit Test';
  return null;
}

/** True when the paper's exam is one of the picked choices. Old links carry older names, which land in the same groups. */
export function examMatches(picked: readonly string[], exam: string): boolean {
  if (picked.length === 0) return true;
  const group = examGroup(exam);
  return picked.some((p) => p.toLowerCase() === exam.toLowerCase() || (group !== null && examGroup(p) === group));
}
