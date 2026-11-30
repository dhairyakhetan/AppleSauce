/*
 * The writing loop: ask for a chapter's questions, check them with the site's own checker, send the problems back for
 * a fix (a few rounds), drop what is still wrong. Nothing here talks to the network: `say` is the model call, so the
 * loop can be tested with a fake one (loop.test.ts).
 */
import { checkList } from '../../src/lib/games/catalog';
import { doubts, format, problemsByRow, type Issue } from '../../src/lib/games/format';
import { chapterLines, fixPrompt, topicLines } from '../../src/lib/games/prompt';
import type { ListChapter, Row } from '../../src/lib/games/rows';

export interface Msg { role: 'user' | 'assistant'; content: string }
/** One model call: the whole conversation so far in, the reply's text out. */
export type Say = (messages: Msg[]) => Promise<string>;

export interface Written {
  /** The questions that passed, as one block the Write questions page accepts. */
  text: string;
  kept: number;
  /** Questions dropped because they still had a problem after the last round. */
  dropped: { question: string; why: string }[];
  /** Notes the page would show the HoD ("Please check"). */
  doubts: number;
  rounds: number;
}

/** The first message: this chapter, its topics, and the material. (The rules are the system prompt.) */
export function askFor(ch: ListChapter, material: string): string {
  const topics = ch.topics.length
    ? `Topics (${ch.open ? 'already in use: keep these for the questions that belong there; you may add new ones after them' : 'fixed: use only these, written exactly like this'}):\n\n\`\`\`\n${topicLines(ch)}\n\`\`\``
    : 'Topics: none given. Divide the chapter into topics yourself.';
  return `Write revision questions for this chapter, following the instructions above exactly.\n\nThe chapter (copy these lines exactly):\n\n\`\`\`\n${chapterLines(ch)}\n\`\`\`\n\n${topics}\n\nMy material (notes or questions; if there is nothing here, write from the standard textbook):\n\n${material}`;
}

/** The code block of a reply (the page's checker ignores a chatbot's own sentences, but a saved file shouldn't have them). */
export const codeBlock = (reply: string): string => {
  const blocks = [...reply.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1].trim());
  return blocks.sort((a, b) => b.length - a.length)[0] ?? reply.trim();
};

/** What is wrong with a text, by the site's own checks: the format, then the list. */
export function check(text: string, list: ListChapter[]): { rows: Row[]; issues: Issue[] } {
  const { rows, issues } = format(text);
  return { rows, issues: [...issues, ...checkList(text, rows, list).issues] };
}

const errorsOf = (issues: Issue[]) => issues.filter((x) => x.level === 'error');

/** Removes the lines of the questions that have an error (and error lines outside any question), as the page's "Remove those and send" does. */
export function withoutBroken(text: string, rows: Row[], issues: Issue[]): { text: string; dropped: { question: string; why: string }[] } {
  const drop = new Set<number>();
  const dropped: { question: string; why: string }[] = [];
  const { byRow, general } = problemsByRow(rows, errorsOf(issues));
  for (const [i, xs] of byRow) {
    const r = rows[i];
    for (let n = r.line; n <= (r.end ?? r.line); n++) drop.add(n);
    dropped.push({ question: r.question, why: xs[0].text });
  }
  for (const x of general) drop.add(x.line);
  const next = text.split('\n').filter((_, k) => !drop.has(k + 1)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text: next, dropped };
}

export async function writeChapter(
  ch: ListChapter, list: ListChapter[], say: Say, opts: { material?: string; rounds?: number } = {},
): Promise<Written> {
  const maxRounds = opts.rounds ?? 3;
  const messages: Msg[] = [{ role: 'user', content: askFor(ch, opts.material?.trim() || '(nothing)') }];
  let text = '';
  let state = { rows: [] as Row[], issues: [] as Issue[] };
  let round = 0;
  for (; round <= maxRounds; round++) {
    const reply = await say(messages);
    text = codeBlock(reply);
    state = check(text, list);
    const bad = errorsOf(state.issues);
    if (!bad.length || round === maxRounds) break;
    messages.push({ role: 'assistant', content: reply }, { role: 'user', content: fixPrompt(text, state.rows, bad) });
  }
  const { text: clean, dropped } = withoutBroken(text, state.rows, state.issues);
  const final = check(clean, list);
  return { text: clean, kept: final.rows.length, dropped, doubts: final.rows.filter((r) => doubts(r, final.rows).length).length, rounds: round };
}
