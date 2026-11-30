/*
 * Question files: one .txt per subject (of one board and class), named by the subject's code ("COMP.txt"), holding every
 * chapter of it in the Questions box's own format. They are read on the device and never sent anywhere. What a file
 * says about itself (its subject, how many chapters and questions it has, what is wrong with it) is worked out here;
 * the text itself goes into the Questions box as written, so its problems are marked there like any others and nothing
 * is fixed or dropped on the way in.
 */
import { checkSubject, checkBoard, checkClass, readMeta } from './details';
import { checkList } from './catalog';
import { format } from './format';
import type { ListChapter } from './rows';

/** Most files at once. */
export const FILES_MAX = 10;
/** Biggest file (about 5,000 questions), so a wrong file can't freeze the page. */
export const FILE_BYTES_MAX = 2_000_000;

export interface Attached {
  name: string;
  text: string;
  /** The board, class and subject the file's chapters are under (the first, when it has more than one). */
  board: string; class: number | null; subject: string;
  /** The subject's code, which is what the file should be named. */
  code: string | null;
  /** Chapter lines found, by number. */
  chapters: number[];
  /** Chapters the list has for this subject (null when the list isn't loaded), and those of them the file lacks. */
  onList: number | null; lacks: number[];
  questions: number;
  errors: number; notes: number;
  /** Things to look at before sending, in plain words (also marked in the Questions box once the file is in it). */
  warnings: string[];
}

/** Whether a picked file may be read: only plain .txt files. */
export function whyNot(f: { name: string; type?: string; size: number }): string | null {
  if (!/\.txt$/i.test(f.name)) return `${f.name}: only .txt files can be attached.`;
  if (f.type && f.type !== 'text/plain') return `${f.name}: only plain text (.txt) files can be attached.`;
  if (f.size > FILE_BYTES_MAX) return `${f.name}: this file is over ${FILE_BYTES_MAX / 1_000_000} MB, too big for one subject. Split it.`;
  if (f.size === 0) return `${f.name}: this file is empty.`;
  return null;
}

/** Text as the box wants it: no byte-order mark, no Windows line ends, no stray zero characters. */
export const cleanText = (raw: string) => raw.replace(/^﻿/, '').replace(/\r\n?/g, '\n');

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
  if (triples.size > 1) warnings.push(`It has ${triples.size} different subjects, boards or classes (${[...triples.values()].map((t) => `${t.board} Class ${t.class} ${t.subject}`).join('; ')}). A file is one subject of one board and class.`);
  if (!chapters.length) warnings.push('No chapter was found. Each chapter starts with a line such as "Chapter 1: Name".');
  if (!rows.length) warnings.push('No questions were found in it.');

  const onListChapters = list ? list.filter((c) => c.board === first.board && c.class === first.class && c.subject === first.subject) : null;
  const lacks = onListChapters ? onListChapters.map((c) => c.chapter_no).filter((n) => !chapters.includes(n)) : [];
  if (onListChapters?.length && lacks.length) warnings.push(`Chapter${lacks.length === 1 ? '' : 's'} ${list3(lacks)} of the list ${lacks.length === 1 ? 'is' : 'are'} not in this file.`);
  const stem = name.replace(/\.txt$/i, '');
  if (code && stem.toLowerCase() !== code.toLowerCase()) warnings.push(`The file is named "${name}", but this subject's code is "${code}": name it ${code}.txt.`);
  if (!code && first.subject) warnings.push(`"${first.subject}" has no subject code, so the file can't be named by it.`);

  return {
    name, text, board: first.board, class: first.class, subject: first.subject, code, chapters,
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
    const k = `${a.board}|${a.class}|${a.subject}`;
    const before = seen.get(k);
    if (before) a.warnings.push(`${before} is already the same subject (${a.board} Class ${a.class} ${a.subject}). Its questions would repeat.`);
    else seen.set(k, a.name);
  }
  return out;
}

/** All the files as one text for the Questions box. Each file keeps its own Board, Class, Subject and Chapter lines. */
export const joinFiles = (files: { text: string }[]) => files.map((f) => cleanText(f.text).trim()).filter(Boolean).join('\n\n') + '\n';
