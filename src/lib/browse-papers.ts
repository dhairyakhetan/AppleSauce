import type { SubmittedPaper } from '@/lib/submitted-papers';
import { examMatches } from '@/lib/exam-groups';
import { bankSubjectMatches } from '@/lib/subject-vocabulary';

/* The submitted-paper half of Browse's papers view and its subject promo.

   These used to be database queries on the `papers` table, asked on every
   visit. That table is one shared list now (lib/submitted-papers.ts), so the
   same questions are answered here in the browser, with the same meaning:
   equals (not "contains") for the list filters, and "contains, any case" for
   the promo's subject. */

export interface SubmittedPaperFilters {
  subjects: string[];
  classes: string[];
  boards: string[];
  /** Raw `school` values, already expanded from a facet label. */
  schools: string[];
  examTypes: string[];
}

export interface SubmittedPaperCard {
  id: string;
  title: string;
  school: string;
  subject: string;
  class: string;
  board: string;
  exam_type: string;
  year: number;
  file_url: string | null;
}

const oneOf = (want: string[], value: string) => want.length === 0 || want.includes(value);

/** The published submitted papers that pass every filter, newest year first then by school (as the table was read). */
export function filterSubmittedPapers(rows: readonly SubmittedPaper[], f: SubmittedPaperFilters): SubmittedPaperCard[] {
  return rows
    .filter(
      (p) =>
        oneOf(f.subjects, p.subject) &&
        oneOf(f.classes, p.class) &&
        oneOf(f.boards, p.board) &&
        oneOf(f.schools, p.school) &&
        examMatches(f.examTypes, p.exam_type ?? ''),
    )
    .sort((a, b) => b.year - a.year || a.school.localeCompare(b.school))
    .map((p) => ({
      id: p.id,
      title: p.title,
      school: p.school,
      subject: p.subject,
      class: p.class,
      board: p.board,
      exam_type: p.exam_type,
      year: p.year,
      file_url: null,
    }));
}

interface BankRowForPromo {
  subject: string;
  school: string;
  hasSchool: boolean;
  needsReview?: boolean;
}

/**
 * The "{Subject} papers too" promo: how many papers a reader can open for this
 * subject, and from how many schools. Papers still marked "Coming soon" are not
 * counted, matching every other total. Null when there are none: never a zero.
 */
export function subjectPromoCounts(
  label: string,
  submitted: readonly Pick<SubmittedPaper, 'subject' | 'school'>[],
  bank: readonly BankRowForPromo[],
): { count: number; schools: number } | null {
  const needle = label.toLowerCase();
  const pdf = submitted.filter((p) => (p.subject ?? '').toLowerCase().includes(needle));
  const readable = bank.filter((b) => !b.needsReview && bankSubjectMatches(label, b.subject));
  const count = pdf.length + readable.length;
  if (count === 0) return null;
  const schools = new Set<string>([
    ...pdf.map((p) => p.school).filter(Boolean),
    ...readable.filter((b) => b.hasSchool).map((b) => b.school),
  ]);
  return { count, schools: schools.size };
}
