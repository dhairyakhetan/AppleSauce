import type { FilterState } from '@/components/FilterPanel';

/* The text PostgREST's `.or()` is given for the teacher prefilter on Shikshaqmine.

   Pure, so the strings can be tested without a database. The one rule that
   matters: a column name that holds anything but letters, digits and an
   underscore ("Class Size (Group/ Solo)", "Min Fees") must be in double quotes.
   An unquoted name with brackets in it makes the whole request a 400, which is
   how the One-on-one / Group filter failed every time. */

/** `%`, `_` and `,()` have meaning inside an `.or()` string: strip them from values. */
export function escOrValue(v: string): string {
  return v.replace(/[%_,()]/g, '');
}

/** The column as `.or()` wants it: bare when it is a plain word, else in double quotes. */
export function orColumn(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `"${name.replace(/(["\\])/g, '\\$1')}"`;
}

export function orIlike(column: string, values: string[]): string {
  return values.map((v) => `${orColumn(column)}.ilike.%${escOrValue(v)}%`).join(',');
}

/**
 * One string per `.or()` call; the calls are ANDed together by the database.
 *
 * Broad and deliberately over-inclusive: every condition is a plain substring
 * ILIKE, so it cannot reproduce filterShikshaqRecords' whole-token matching
 * (a "5" would also match "15"). Every row this lets through is re-checked
 * there. What it must NEVER do is leave out a row that check would accept, so
 * the two subject aliases that share no substring are widened by hand
 * (Accountancy/Accounts, Social Studies/History & Civics/Geography).
 */
export function prefilterOrStrings(f: FilterState): string[] {
  const out: string[] = [];
  if (f.subjects.length > 0) {
    const expanded = f.subjects.flatMap((s) => {
      const lower = s.toLowerCase();
      if (lower === 'accountancy') return [s, 'Accounts'];
      if (lower === 'social studies') return [s, 'History & Civics', 'Geography'];
      return [s];
    });
    out.push(orIlike('Subjects', expanded));
  }
  if (f.classes.length > 0) {
    // Both the backend (token) and display (free-text) class columns can carry a match.
    out.push([orIlike('Classes Taught for Backend', f.classes), orIlike('Classes Taught', f.classes)].join(','));
  }
  if (f.boards.length > 0) out.push(orIlike('School Boards Catered', f.boards));
  if (f.classSize.length > 0) out.push(orIlike('Class Size (Group/ Solo)', f.classSize));
  if (f.areas.length > 0) out.push(orIlike('Area', f.areas));
  if (f.modeOfTeaching.length > 0) out.push(orIlike('Mode of Teaching', f.modeOfTeaching));
  if (f.placeOfTeaching.length > 0) out.push(orIlike('Place of Teaching', f.placeOfTeaching));
  /* Fee overlap, widened with "or unset" on each side so a teacher with only one of
     Min/Max Fees filled in (handled specially by filterShikshaqRecords) is not lost.
     A fee that is not a real number (a hand-edited address) is left to the
     in-browser check rather than sent as "lte.NaN". */
  if (f.maxFees != null && Number.isFinite(f.maxFees)) {
    out.push(`${orColumn('Min Fees')}.lte.${f.maxFees},${orColumn('Min Fees')}.is.null`);
  }
  if (f.minFees != null && Number.isFinite(f.minFees)) {
    out.push(`${orColumn('Max Fees')}.gte.${f.minFees},${orColumn('Max Fees')}.is.null`);
  }
  // minExperience is NOT prefiltered: "Years they started teaching" is free text, and the
  // arithmetic runs cheaply in the browser over the candidates that remain.
  return out;
}

export function applyServerPrefilters<Q extends { or: (s: string) => Q }>(query: Q, f: FilterState): Q {
  let q = query;
  for (const s of prefilterOrStrings(f)) q = q.or(s);
  return q;
}
