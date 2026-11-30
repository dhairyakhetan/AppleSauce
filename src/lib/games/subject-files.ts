/*
 * Question files: one .txt per subject (of one board and class), named by the subject's number ("9.txt"), holding every
 * chapter of it in the Questions box's own format. They are read on the device and never sent anywhere. What a file
 * says about itself (its subject, how many chapters and questions it has, what is wrong with it) is worked out here;
 * the text itself goes into the Questions box as written, so its problems are marked there like any others and nothing
 * is fixed or dropped on the way in.
 */
import { chapterId, checkBoard, checkClass, checkSubject, readMeta, SUBJECTS } from './details';
import { checkList } from './catalog';
import { format } from './format';
import type { ListChapter } from './rows';

/** Most files at once. */
export const FILES_MAX = 10;
/** Biggest file (about 5,000 questions), so a wrong file can't freeze the page. */
export const FILE_BYTES_MAX = 2_000_000;

/**
 * A subject's number is its place in `SUBJECTS` (1 for Physics), which is what a file is named by: "9.txt" is Science.
 * New subjects only ever go at the end of that list, so a number never changes (a test pins them).
 */
export const subjectNumber = (name: string): number | null => { const i = SUBJECTS.findIndex((x) => x.name === name); return i < 0 ? null : i + 1; };
export const subjectOfNumber = (n: number): string | null => SUBJECTS[n - 1]?.name ?? null;

export interface Attached {
  name: string;
  text: string;
  /** The board, class and subject the file's chapters are under (the first, when it has more than one). */
  board: string; class: number | null; subject: string;
  /** The subject's number, which is what the file should be named ("9.txt"), and the number the file is named by. */
  no: number | null; named: number | null;
  /** Chapter lines found, by number, and each chapter's own code (CBSE10CAP01): one per chapter, never shared. */
  chapters: number[]; chapterIds: string[];
  /** The board, class and subject, one text, for counting subjects across files. */
  key: string;
  /** Chapters the list has for this subject (null when the list isn't loaded), and those of them the file lacks. */
  onList: number | null; lacks: number[];
  questions: number;
  errors: number; notes: number;
  /** Things to look at before sending, in plain words (also marked in the Questions box once the file is in it). */
  warnings: string[];
}

/** The subject number a file's name gives ("9.txt" → 9), or null when it isn't named by a subject's number. */
export const namedNumber = (name: string): number | null => {
  const n = /^(\d{1,3})\.txt$/i.exec(name)?.[1];
  return n && subjectOfNumber(Number(n)) ? Number(n) : null;
};

/** Whether a dropped file may be read: only plain .txt files named by a subject's number. */
export function whyNot(f: { name: string; type?: string; size: number }): string | null {
  if (!/\.txt$/i.test(f.name)) return `${f.name}: only .txt files can be attached.`;
  if (namedNumber(f.name) === null) return `${f.name}: name each file by its subject's number, such as 9.txt for ${subjectOfNumber(9)}.`;
  if (f.type && f.type !== 'text/plain') return `${f.name}: only plain text (.txt) files can be attached.`;
  if (f.size > FILE_BYTES_MAX) return `${f.name}: this file is over ${FILE_BYTES_MAX / 1_000_000} MB, too big for one subject. Split it.`;
  if (f.size === 0) return `${f.name}: this file is empty.`;
  return null;
}

/** Text as the box wants it: no byte-order mark, no Windows line ends, no stray zero characters. */
export const cleanText = (raw: string) => raw.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');

const list3 = (n: number[]) => (n.length > 6 ? `${n.slice(0, 6).join(', ')} and ${n.length - 6} more` : n.join(', '));

/** What a file says about itself. The text is not changed. */
export function describe(name: string, rawText: string, list: ListChapter[] | null): Attached {
  const text = cleanText(rawText);
  const warnings: string[] = [];
  const { rows, issues } = format(text);
  const extra = list ? checkList(text, rows, list).issues : [];
  const all = [...issues, ...extra];

  // every chapter line, with the board, class and subject in force at it
  let board = ''; let cls: number | null = null; let subject = '';
  const triples = new Map<string, { board: string; class: number | null; subject: string }>();
  const chapters: number[] = [];
  for (const line of text.split('\n')) {
    const m = readMeta(line);
    if (!m) continue;
    if (m.key === 'board') board = checkBoard(m.value).name;
    else if (m.key === 'class') cls = checkClass(m.value).value;
    else if (m.key === 'subject') subject = checkSubject(m.value).name;
    else if (m.key === 'chapter') {
      const no = Number(/^\D*(\d+)/.exec(m.value)?.[1]);
      if (Number.isFinite(no) && no > 0 && !chapters.includes(no)) chapters.push(no);
      triples.set(`${board}|${cls}|${subject}`, { board, class: cls, subject });
    }
  }
  const first = [...triples.values()][0] ?? { board, class: cls, subject };
  const code = checkSubject(first.subject).code;
  const no = subjectNumber(first.subject);
  const boardCode = checkBoard(first.board).code;
  if (triples.size > 1) warnings.push(`It has ${triples.size} different subjects, boards or classes (${[...triples.values()].map((t) => `${t.board} Class ${t.class} ${t.subject}`).join('; ')}). A file is one subject of one board and class.`);
  if (!chapters.length) warnings.push('No chapter was found. Each chapter starts with a line such as "Chapter 1: Name".');
  if (!rows.length) warnings.push('No questions were found in it.');

  const onListChapters = list ? list.filter((c) => c.board === first.board && c.class === first.class && c.subject === first.subject) : null;
  const lacks = onListChapters ? onListChapters.map((c) => c.chapter_no).filter((n) => !chapters.includes(n)) : [];
  if (onListChapters?.length && lacks.length) warnings.push(`Chapter${lacks.length === 1 ? '' : 's'} ${list3(lacks)} of the list ${lacks.length === 1 ? 'is' : 'are'} not in this file.`);
  const named = namedNumber(name);
  if (first.subject && no !== named) warnings.push(`The file is named ${name}${named ? ` (${subjectOfNumber(named)})` : ''}, but this is ${first.subject}, number ${no}: name it ${no}.txt.`);

  return {
    name, text, board: first.board, class: first.class, subject: first.subject, no, named, chapters,
    chapterIds: chapters.flatMap((n) => chapterId(boardCode, first.class, code, n) ?? []), key: `${first.board}|${first.class}|${first.subject}`,
    onList: onListChapters ? onListChapters.length : null, lacks, questions: rows.length,
    errors: all.filter((x) => x.level === 'error').length, notes: all.filter((x) => x.level === 'warn').length, warnings,
  };
}

/** Files together, one after the other with a blank line between; a subject named in two files is pointed out. */
export function describeAll(files: { name: string; text: string }[], list: ListChapter[] | null): Attached[] {
  const out = files.map((f) => describe(f.name, f.text, list));
  const seen = new Map<string, string>();
  for (const a of out) {
    if (!a.subject) continue;
    const k = a.key;
    const before = seen.get(k);
    if (before) a.warnings.push(`${before} is already the same subject (${a.board} Class ${a.class} ${a.subject}). Its questions would repeat.`);
    else seen.set(k, a.name);
  }
  return out;
}

/** All the files as one text for the Questions box. Each file keeps its own Board, Class, Subject and Chapter lines. */
export const joinFiles = (files: { text: string }[]) => files.map((f) => cleanText(f.text).trim()).filter(Boolean).join('\n\n') + '\n';

/** What a drop adds: the files that may be read, added to those already there, and a reason for each that may not. */
export async function readDropped(
  picked: { name: string; type?: string; size: number; text: () => Promise<string> }[],
  current: { name: string; text: string }[],
): Promise<{ next: { name: string; text: string }[]; refused: string[] }> {
  const next = [...current];
  const refused: string[] = [];
  for (const f of picked) {
    const why = whyNot(f);
    if (why) { refused.push(why); continue; }
    if (next.length >= FILES_MAX) { refused.push(`${f.name}: at most ${FILES_MAX} files at once.`); continue; }
    const text = await f.text();
    if (text.includes('\u0000')) refused.push(`${f.name}: this doesn't look like a text file.`);
    else if (next.some((x) => x.name === f.name && x.text === text)) refused.push(`${f.name}: already attached.`);
    else next.push({ name: f.name, text });
  }
  return { next: next.length === current.length ? current : next, refused };
}
