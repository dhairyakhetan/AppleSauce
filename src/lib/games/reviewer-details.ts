import type { ListChapter, ReviewerDetails } from './rows';

type Place = Pick<ListChapter, 'board' | 'class' | 'subject'>;

/*
 * The details Get questions works from: the board and grade a reviewer checks, and the subjects they'd like first.
 * Asked once, then kept in this browser (nothing about it is stored on the server, except with each batch they are
 * given, for the stats). The school isn't asked, unlike the checker's "My details".
 */
const KEY = 'games.reviewerDetails';

/** What was saved, or null when nothing was or it isn't usable (a private window, or an old or changed value). */
export function readDetails(): ReviewerDetails | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<ReviewerDetails> | null;
    if (!v || typeof v.board !== 'string' || !v.board.trim() || !Number.isInteger(v.grade) || (v.grade as number) < 1 || (v.grade as number) > 12) return null;
    return { board: v.board, grade: v.grade as number, subjects: Array.isArray(v.subjects) ? v.subjects.filter((x): x is string => typeof x === 'string') : [] };
  } catch { return null; }
}

export function saveDetails(d: ReviewerDetails) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* private window: kept until the page closes */ }
}

/** What is missing, in plain words, or null. */
export const detailsProblem = (board: string, grade: number | null): string | null =>
  !board.trim() ? 'Pick your board.' : grade === null || !(grade >= 1 && grade <= 12) ? 'Pick your grade.' : null;

/** The boards on the list, the grades a board has chapters for, and the subjects a board has at or below a grade. */
export const boardsOf = (list: Place[]) => [...new Set(list.map((c) => c.board))].sort();
export const gradesOf = (list: Place[], board: string) => [...new Set(list.filter((c) => c.board === board).map((c) => c.class))].sort((a, b) => a - b);
export const subjectsOf = (list: Place[], board: string, grade: number) =>
  [...new Set(list.filter((c) => c.board === board && c.class <= grade).map((c) => c.subject))].sort();
