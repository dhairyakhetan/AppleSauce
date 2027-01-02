/**
 * "Class 10" for a class number or Roman numeral, and the words as they are for anything else.
 *
 * Bylines used to put "Class" in front of whatever the grade field held, so a reviewer read "Class Other" and
 * "Class UG, First Year" (site-wide audit B9, 27 Nov 2026). Returns null for an empty grade.
 */
export function classLabel(grade: string | null | undefined): string | null {
  const g = String(grade ?? '').trim();
  if (!g) return null;
  return /^(\d{1,2}|[ivx]{1,5})$/i.test(g) ? `Class ${g}` : g;
}

/** The classes as the site writes them, Class I first. */
export const ROMAN_CLASSES = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

/**
 * A paper's class as a grade, the same reading as public.class_grade
 * (20261007160000): upper-case, drop GRADE/CLASS/STD/TH/ST/ND/RD and
 * anything not a letter or digit, then 1-12 or I-XII. Unknown -> null.
 */
export function classGrade(cls: string | null | undefined): number | null {
  const s = (cls ?? '').toUpperCase().replace(/(GRADE|CLASS|STD|TH|ST|ND|RD|[^A-Z0-9])/g, '');
  if (/^[0-9]{1,2}$/.test(s)) {
    const n = Number(s);
    return n >= 1 && n <= 12 ? n : null;
  }
  const i = ROMAN_CLASSES.indexOf(s);
  return i >= 0 ? i + 1 : null;
}
