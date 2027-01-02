/* Schools in an address: one `filter_schools` entry per school.

   They used to be joined with commas, and several school names have a comma of their own ("Delhi Public School, Joka"): the
   name came apart into two halves, neither was a school, both were dropped, and the results showed every paper on the site. */

const KEY = 'filter_schools';

export function setSchoolParams(params: URLSearchParams, schools: readonly string[]): void {
  params.delete(KEY);
  for (const school of schools) params.append(KEY, school);
}

/**
 * The schools an address asks for. `known` is every school the page has loaded: an older link still has its schools joined
 * with commas, so an entry that is not a school as it stands is taken apart, keeping together the pieces that are one.
 * Without `known` (still loading) every entry stands as it is.
 */
export function readSchoolParams(params: URLSearchParams, known: Iterable<string> | null): string[] {
  const entries = params.getAll(KEY).filter(Boolean);
  if (!known) return entries;
  const names = new Set([...known].map((name) => name.trim().toLowerCase()));
  const isSchool = (value: string) => names.has(value.trim().toLowerCase());

  return entries.flatMap((entry) => {
    if (isSchool(entry) || !entry.includes(',')) return [entry];
    const pieces = entry.split(',');
    const out: string[] = [];
    for (let i = 0; i < pieces.length; ) {
      let end = pieces.length;
      while (end > i + 1 && !isSchool(pieces.slice(i, end).join(','))) end--;
      out.push(pieces.slice(i, end).join(','));
      i = end;
    }
    return out.filter(Boolean);
  });
}
