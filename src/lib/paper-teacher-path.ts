import { SUBJECT_PATH_TO_FILTER } from '@/utils/subjectMapping';
import { bankSubjectToSite } from '@/lib/subject-vocabulary';
import { romanToNumber } from '@/utils/romanNumerals';
import { BOARDS, CLASSES } from '@/utils/searchFacets';

/* The teachers list a paper's reader is sent to: the paper's subject, and its
   class and board when they are ones the teachers filters know.

   bank_papers.cls is a Roman numeral ("X") while the teachers filter is
   Arabic ("10"), so it is converted; a class or board outside the filter lists
   is left off rather than sent as a filter that matches nobody. Never an
   invented route: a subject with no page of its own goes to the filtered
   browse. */
export function paperTeacherPath(subject: string, cls?: string | null, board?: string | null): string {
  const siteName = bankSubjectToSite(subject);
  const hit = Object.entries(SUBJECT_PATH_TO_FILTER).find(
    ([, name]) => name.toLowerCase() === siteName.toLowerCase(),
  );

  const params = new URLSearchParams();
  if (!hit) params.set('filter_subjects', siteName);

  const roman = cls ? romanToNumber(cls) : NaN;
  const classValue = Number.isFinite(roman)
    ? String(roman)
    : CLASSES.find((c) => c.toLowerCase() === (cls ?? '').trim().toLowerCase());
  if (classValue) params.set('filter_classes', classValue);

  const boardValue = BOARDS.find((b) => b.toLowerCase() === (board ?? '').trim().toLowerCase());
  if (boardValue) params.set('filter_boards', boardValue);

  const base = hit ? hit[0] : '/all-tuition-teachers-in-kolkata';
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}
