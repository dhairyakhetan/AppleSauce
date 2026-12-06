/**
 * Merging a dropped file with what the site already has: a question is ignored when the same chapter already has one with the
 * same answer, or one that asks (nearly) the same thing. Every other question is kept. Nothing is ever rewritten: a question
 * is either sent as written or left out.
 */
import { sameAnswer } from './engine/answers';
import { answersOf, isTrueFalse, loose } from './engine/shared';
import type { Row } from './rows';

type Known = Pick<Row, 'chapter_id' | 'question' | 'answer' | 'also'>;

const words = (q: string) => new Set(loose(q).split(' ').filter(Boolean));
// shortcut: yes/no and true/false answers are shared by countless questions, so they never count as "the same answer"; a different rule if the team wants them to
const plain = (a: string) => !!a.trim() && !isTrueFalse(a) && !/^(yes|no)$/i.test(a.trim());

/** Questions that ask the same thing: equal once spelling marks are ignored, or sharing at least 80% of their words. */
export const similar = (a: string, b: string) => alike(words(a), words(b));
const alike = (x: Set<string>, y: Set<string>): boolean => {
  if (!x.size || !y.size) return false;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both) >= 0.8;
};

/** The rows of `rows` to leave out because the site (`known`) already has the question or its answer, and why, by row. */
export function ignoredRows<R extends Known>(rows: R[], known: Known[]): Map<R, string> {
  const byChapter = new Map<string, { w: Set<string>; answers: string[] }[]>();
  for (const k of known) if (k.chapter_id) (byChapter.get(k.chapter_id) ?? byChapter.set(k.chapter_id, []).get(k.chapter_id)!).push({ w: words(k.question), answers: answersOf(k).filter(plain) });
  const out = new Map<R, string>();
  for (const r of rows) {
    const have = r.chapter_id ? byChapter.get(r.chapter_id) : undefined;
    if (!have) continue;
    const mine = answersOf(r).filter(plain);
    const w = words(r.question);
    for (const k of have) {
      if (alike(w, k.w)) { out.set(r, 'the site has a question like it'); break; }
      if (mine.some((a) => k.answers.some((b) => sameAnswer(a, b)))) { out.set(r, 'the site has a question with the same answer'); break; }
    }
  }
  return out;
}
