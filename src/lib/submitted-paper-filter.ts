import type { SubmittedPaper } from '@/lib/submitted-papers';

/* The results page's filters, applied in the browser to the shared list of
   submitted papers (lib/submitted-papers.ts). That list used to be asked of the
   database again for every filter change, a page at a time; it is small and
   already in memory, so the same match is a loop. The rules are the ones the
   request had: exact match on subject, class, board, school and year (case
   ignored), and the free text against title, school and subject. */
export interface SubmittedFilters {
  subjects: string[];
  classes: string[];
  boards: string[];
  schools: string[];
  years: number[];
  freeText: string;
}

const eq = (want: string[], value: string) =>
  want.length === 0 || want.some((w) => w.toLowerCase() === value.toLowerCase());

export function filterSubmittedPapers(rows: ReadonlyArray<SubmittedPaper>, f: SubmittedFilters): SubmittedPaper[] {
  const needle = f.freeText.trim().toLowerCase();
  return rows.filter(
    (p) =>
      eq(f.subjects, p.subject) &&
      eq(f.classes, p.class) &&
      eq(f.boards, p.board) &&
      eq(f.schools, p.school) &&
      (f.years.length === 0 || f.years.includes(p.year)) &&
      (!needle ||
        p.title.toLowerCase().includes(needle) ||
        p.school.toLowerCase().includes(needle) ||
        p.subject.toLowerCase().includes(needle)),
  );
}
