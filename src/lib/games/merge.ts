/**
 * Merging a dropped file with what the site already has: a question is ignored when the same chapter already has one with the
 * same answer, or one that asks (nearly) the same thing. Every other question is kept. Nothing is ever rewritten: a question
 * is either sent as written or left out.
 */
import { sameAnswer } from './engine/answers';
import { answersOf, isTrueFalse, loose } from './engine/shared';
import type { Row } from './rows';

export type Known = Pick<Row, 'chapter_id' | 'question' | 'answer' | 'also'>;

const words = (q: string) => new Set(loose(q).split(' ').filter(Boolean));
// shortcut: yes/no and true/false answers are shared by countless questions, so they never count as "the same answer"; a different rule if the team wants them to
const plain = (a: string) => !!a.trim() && !isTrueFalse(a) && !/^(yes|no)$/i.test(a.trim());

/** Questions that ask the same thing: equal once spelling marks are ignored, or sharing at least 80% of their words. */
export const similar = (a: string, b: string) => alike(words(a), words(b));
/** The same question: its words (nearly) the same AND an answer the same. Words alone are not enough: "the lower portion
 * of a bifocal lens" (Convex) and "the upper portion" (Concave) share 90% of their words (26 December 2026). */
const sameQuestion = (w: Set<string>, mine: string[], k: { w: Set<string>; all: string[] }) =>
  alike(w, k.w) && mine.some((a) => k.all.some((b) => sameAnswer(a, b)));
const alike = (x: Set<string>, y: Set<string>): boolean => {
  if (!x.size || !y.size) return false;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both) >= 0.8;
};

/** The rows of `rows` to leave out because the site (`known`) already has the question or its answer, and why, by row. */
export function ignoredRows<R extends Known>(rows: R[], known: Known[]): Map<R, string> {
  const byChapter = new Map<string, { q: string; w: Set<string>; all: string[]; answers: string[] }[]>();
  for (const k of known) if (k.chapter_id) (byChapter.get(k.chapter_id) ?? byChapter.set(k.chapter_id, []).get(k.chapter_id)!).push({ q: loose(k.question), w: words(k.question), all: answersOf(k), answers: answersOf(k).filter(plain) });
  const out = new Map<R, string>();
  for (const r of rows) {
    const have = r.chapter_id ? byChapter.get(r.chapter_id) : undefined;
    if (!have) continue;
    const all = answersOf(r);
    const mine = all.filter(plain);
    const w = words(r.question);
    const lq = loose(r.question);
    for (const k of have) {
      if (k.q === lq || sameQuestion(w, all, k)) { out.set(r, 'the site has a question like it'); break; }
      if (mine.some((a) => k.answers.some((b) => sameAnswer(a, b)))) { out.set(r, 'the site has a question with the same answer'); break; }
    }
  }
  return out;
}

/** The format's error for the same question written twice in a chapter: with files dropped, the copy is left out instead. */
export const REPEAT_ERROR = 'Same question as line';

/**
 * Questions written twice in one chapter (80% of the same words and the same answer, as with the site's): every copy but the LAST is
 * left out, so a file with old and new questions together merges with itself and keeps the newer one (owner, 26 December
 * 2026: "merge old and new question files"). Nothing is rewritten.
 */
export function repeatRows<R extends Known>(rows: R[]): Map<R, string> {
  const later = new Map<string, { q: string; w: Set<string>; all: string[] }[]>();
  const out = new Map<R, string>();
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (!r.chapter_id) continue;
    const k = { q: loose(r.question), w: words(r.question), all: answersOf(r) };
    const have = later.get(r.chapter_id) ?? later.set(r.chapter_id, []).get(r.chapter_id)!;
    // the very same words count whatever the answer (a newer copy may have a corrected one)
    if (have.some((x) => x.q === k.q || sameQuestion(k.w, k.all, x))) out.set(r, 'the file has it again further down');
    else have.push(k);
  }
  return out;
}
