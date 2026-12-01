/*
 * Question files: one .txt per subject (of one board and class), named by its code ("CBSE06ENG.txt"), holding every
 * chapter of it in the Questions box's own format. They are read on the device and never sent anywhere. What a file
 * says about itself (its subject, how many chapters and questions it has, what is wrong with it) is worked out here;
 * the text itself goes into the Questions box as written, so its problems are marked there like any others and nothing
 * is fixed or dropped on the way in.
 */
import { ALL_BOARDS, chapterId, checkBoard, checkClass, checkSubject, readMeta, SUBJECTS } from './details';
import { checkList } from './catalog';
import { loose } from './engine/shared';
import { format, problemsByRow } from './format';
import type { ListChapter } from './rows';

/** Biggest file (about 5,000 questions), so a wrong file can't freeze the page. */
export const FILE_BYTES_MAX = 2_000_000;

/**
 * A file is named by the start of its chapters' codes: board, class (two digits) and subject code, as in CBSE06ENG for
 * CBSE06ENG01, CBSE06ENG02 and so on. It is the same for every chapter of the subject and different for any other board,
 * class or subject, so no two files can claim the same name.
 */
export const subjectId = (boardCode: string | null, cls: number | null, subjectCode: string | null): string | null => {
  const one = chapterId(boardCode, cls, subjectCode, 1);
  return one ? one.slice(0, -2) : null;
};
const BOARD_CODES = new Set(ALL_BOARDS.map((b) => b.code));
const SUBJECT_CODES = new Set(SUBJECTS.map((x) => x.code));
/** The code a file's name gives ("cbse06eng.txt" → CBSE06ENG), or null when it isn't a board, class and subject on the site. */
export const namedId = (name: string): string | null => {
  const m = /^([A-Z]{2,6})(\d{2})([A-Z]{3})\.txt$/i.exec(name);
  if (!m) return null;
  const [board, cls, subject] = [m[1].toUpperCase(), Number(m[2]), m[3].toUpperCase()];
  return BOARD_CODES.has(board) && cls >= 1 && cls <= 12 && SUBJECT_CODES.has(subject) ? `${board}${m[2]}${subject}` : null;
};

/** A question the checker turned away: where it is, its lines as written, and what to change. */
export interface Broken { code: string | null; chapterNo: number | null; chapter: string; line: number; block: string; fixes: string[] }

export interface Attached {
  name: string;
  text: string;
  /** The board, class and subject the file's chapters are under (the first, when it has more than one). */
  board: string; class: number | null; subject: string;
  /** The code the file should be named by (CBSE06ENG), and the code its name gives. */
  id: string | null; named: string | null;
  /** Chapter lines found, by number, and each chapter's own code (CBSE10CAP01): one per chapter, never shared. */
  chapters: number[]; chapterIds: string[];
  /** The board, class and subject, one text, for counting subjects across files. */
  key: string;
  /** Chapters the list has for this subject (null when the list isn't loaded), and those of them the file lacks. */
  onList: number | null; lacks: number[];
  questions: number;
  errors: number; notes: number;
  /** Each chapter's questions (by chapter code), lower-cased and stripped for comparing with the site's. */
  byChapter: Record<string, string[]>;
  /** The questions with an error, in file order, and the errors that are on no question (a stray line, a chapter line). */
  broken: Broken[]; other: { text: string; fixes: string[] }[];
  /** Things to look at before sending, in plain words (also marked in the Questions box once the file is in it). */
  warnings: string[];
}

/** Whether a dropped file may be read: only plain .txt files named by a board, class and subject code such as CBSE06ENG.txt. */
export function whyNot(f: { name: string; type?: string; size: number }): string | null {
  if (!/\.txt$/i.test(f.name)) return `${f.name}: only .txt files can be attached.`;
  // a file still being checked carries "(unverified)" in its name; it is named by its code only once it is checked
  if (/[([]\s*unverified\s*[)\]]/i.test(f.name)) {
    const final = f.name.replace(/\s*[([]\s*unverified\s*[)\]]\s*/i, '');
    return `${f.name}: still marked (unverified), so it was left out. Finish checking it, rename it ${namedId(final) ? `to ${final}` : 'to its code, such as CBSE06ENG.txt'} and drop it again.`;
  }
  if (namedId(f.name) === null) return `${f.name}: name each file by its code, such as CBSE06ENG.txt (board, class, subject).`;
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
  const boardCode = checkBoard(first.board).code;
  const id = subjectId(boardCode, first.class, code);
  if (triples.size > 1) warnings.push(`It has ${triples.size} different subjects, boards or classes (${[...triples.values()].map((t) => `${t.board} Class ${t.class} ${t.subject}`).join('; ')}). A file is one subject of one board and class.`);
  if (!chapters.length) warnings.push('No chapter was found. Each chapter starts with a line such as "Chapter 1: Name".');
  if (!rows.length) warnings.push('No questions were found in it.');

  const onListChapters = list ? list.filter((c) => c.board === first.board && c.class === first.class && c.subject === first.subject) : null;
  const lacks = onListChapters ? onListChapters.map((c) => c.chapter_no).filter((n) => !chapters.includes(n)) : [];
  if (onListChapters?.length && lacks.length) warnings.push(`Chapter${lacks.length === 1 ? '' : 's'} ${list3(lacks)} of the list ${lacks.length === 1 ? 'is' : 'are'} not in this file.`);
  const named = namedId(name);
  if (id && id !== named) warnings.push(`The file is named ${name}, but its chapters are ${id}01 and so on: name it ${id}.txt.`);

  // the questions with an error, and what is wrong outside any question
  const lines = text.split('\n');
  const { byRow, general } = problemsByRow(rows, all);
  const own = (r: (typeof rows)[number], x: { line: number }) => x.line >= r.line && x.line <= (r.end ?? r.line);
  const broken: Broken[] = [];
  const outside = new Map<string, { text: string; fixes: Set<string> }>();
  const note = (text: string, fix: string) => { const o = outside.get(text) ?? { text, fixes: new Set<string>() }; o.fixes.add(fix); outside.set(text, o); };
  rows.forEach((r, i) => {
    // red and amber alike: a question with either isn't sent
    const xs = byRow.get(i) ?? [];
    const mine = xs.filter((x) => own(r, x));
    if (mine.length) broken.push({ code: r.chapter_id, chapterNo: r.chapter_no, chapter: r.chapter, line: r.line, block: lines.slice(r.line - 1, r.end ?? r.line).join('\n'), fixes: [...new Set(mine.map((x) => x.fix ?? x.text))] });
    // a problem on a chapter or detail line above it (the list doesn't have the chapter, a topic that isn't there)
    for (const x of xs.filter((y) => !own(r, y))) note(`${r.chapter_id ?? 'A chapter'}: ${x.text}`, x.fix ?? x.text);
  });
  for (const x of general.filter((y) => y.level === 'error')) note(`Line ${x.line}, "${(lines[x.line - 1] ?? '').trim().slice(0, 80)}": ${x.text}`, x.fix ?? x.text);
  const byChapter: Record<string, string[]> = {};
  for (const r of rows) if (r.chapter_id) (byChapter[r.chapter_id] ??= []).push(loose(r.question));

  return {
    byChapter, broken, other: [...outside.values()].map((o) => ({ text: o.text, fixes: [...o.fixes] })),
    name, text, board: first.board, class: first.class, subject: first.subject, id, named, chapters,
    chapterIds: chapters.flatMap((n) => chapterId(boardCode, first.class, code, n) ?? []), key: `${first.board}|${first.class}|${first.subject}`,
    onList: onListChapters ? onListChapters.length : null, lacks, questions: rows.length,
    errors: all.filter((x) => x.level === 'error').length, notes: all.filter((x) => x.level === 'warn').length, warnings,
  };
}

/** Files together, one after the other with a blank line between; a subject named in two files is pointed out. */
export function describeAll(files: { name: string; text: string }[], list: ListChapter[] | null, one: (f: { name: string; text: string }) => Attached = (f) => describe(f.name, f.text, list)): Attached[] {
  // copies, so a result kept by `one` (a cache) is never changed by the warnings added here
  const out = files.map((f) => { const a = one(f); return { ...a, warnings: [...a.warnings] }; });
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

/** What a drop adds: the files that may be read, added to those already there (a file with a name already there replaces it), and a reason for each that may not. */
export async function readDropped(
  picked: { name: string; type?: string; size: number; text: () => Promise<string> }[],
  current: { name: string; text: string }[],
): Promise<{ next: { name: string; text: string }[]; refused: string[] }> {
  const next = [...current];
  const refused: string[] = [];
  for (const f of picked) {
    const why = whyNot(f);
    if (why) { refused.push(why); continue; }
    const at = next.findIndex((x) => x.name === f.name);
    const text = await f.text();
    if (text.includes('\u0000')) refused.push(`${f.name}: this doesn't look like a text file.`);
    else if (at >= 0 && next[at].text === text) refused.push(`${f.name}: already attached.`);
    else if (at >= 0) next[at] = { name: f.name, text }; // the same file again, changed (fixed): it takes the old one's place
    else next.push({ name: f.name, text });
  }
  return { next: next.every((x, i) => x === current[i]) && next.length === current.length ? current : next, refused };
}


// ---------------------------------------------------------------- is it the right file, and is it one we already have

/** A short code for a file's text, to tell at a glance whether it is the same text as one seen before (53 bits: a chance
 * of a false match too small to matter). Reads the text once, so it is quick however many files there are. */
export function fingerprint(rawText: string): string {
  const text = cleanText(rawText).trim();
  let h1 = 0xdeadbeef; let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${text.length.toString(36)}-${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
}

/** Why a file that read fine as text still can't be attached: no chapter or no question in it, or its name isn't the code of the chapters inside it. */
export function contentProblem(a: Pick<Attached, 'name' | 'chapters' | 'questions' | 'id' | 'named'>): string | null {
  if (!a.chapters.length) return `${a.name}: no chapter found. Each chapter starts with a line such as "Chapter 1: Name".`;
  if (!a.questions) return `${a.name}: no questions found in it.`;
  if (a.id && a.id !== a.named) return `${a.name}: its chapters are ${a.id}01 and so on, so name it ${a.id}.txt.`;
  return null;
}

/** The first chapter of a file that another attached file already holds, with that file's name (`holders` maps chapter codes to file names). */
export function chapterClash(a: Pick<Attached, 'name' | 'chapterIds'>, holders: Map<string, string>): { chapter: string; file: string } | null {
  for (const chapter of a.chapterIds) {
    const file = holders.get(chapter);
    if (file && file !== a.name) return { chapter, file };
  }
  return null;
}

const count = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

/**
 * What a drop does with the files `readDropped` let through (`next`, after those already attached in `files`): each new one
 * is turned away, quickest check first, or kept. Turned away: it was sent from this browser unchanged (`sentBefore`); it has no
 * chapter or question, or a name that isn't its chapters' code; the site already has all of it (`site`); or a chapter in it
 * is already in another attached file. `one` describes a file (a cache, so no file is read twice).
 */
export function vetFiles(
  files: { name: string; text: string }[],
  next: { name: string; text: string }[],
  ctx: { site: Site | null; sentBefore: Record<string, string>; one: (f: { name: string; text: string }) => Attached },
): { keep: { name: string; text: string }[]; refused: string[] } {
  const refused: string[] = [];
  const keep = files.slice();
  const holders = new Map<string, string>();
  for (const f of files) for (const id of ctx.one(f).chapterIds) holders.set(id, f.name);
  for (const f of next) {
    if (files.includes(f)) continue; // already here
    if (ctx.sentBefore[f.name] && ctx.sentBefore[f.name] === fingerprint(f.text)) { refused.push(`${f.name}: already sent. It is exactly the file you sent before, so it was left out.`); continue; }
    const a = ctx.one(f);
    const bad = contentProblem(a);
    if (bad) { refused.push(bad); continue; }
    if (ctx.site && alreadyOnSite(a, ctx.site)) { refused.push(`${f.name}: already on the site. Its ${count(a.questions, 'question')} in ${count(a.chapterIds.length, 'chapter')} are exactly what the site has, so it was left out.`); continue; }
    const clash = chapterClash(a, holders);
    if (clash) { refused.push(`${f.name}: chapter ${clash.chapter} is already in ${clash.file}, so it was left out.`); continue; }
    const at = keep.findIndex((x) => x.name === f.name);
    if (at >= 0) { for (const [id, name] of holders) if (name === f.name) holders.delete(id); keep[at] = f; } else keep.push(f);
    for (const id of a.chapterIds) holders.set(id, f.name);
  }
  return { keep, refused };
}

// ---------------------------------------------------------------- against what the site already has

/** What the site holds: how many approved questions each chapter has, and (only when needed) their texts. */
export interface Site { counts: Map<string, number>; texts: (chapterId: string) => Set<string> }
export function siteOf(bank: { chapter_id: string | null; question: string }[]): Site {
  const counts = new Map<string, number>();
  for (const q of bank) if (q.chapter_id) counts.set(q.chapter_id, (counts.get(q.chapter_id) ?? 0) + 1);
  let texts: Map<string, Set<string>> | null = null;
  return {
    counts,
    texts: (id) => {
      if (!texts) { texts = new Map(); for (const q of bank) if (q.chapter_id) (texts.get(q.chapter_id) ?? texts.set(q.chapter_id, new Set()).get(q.chapter_id)!).add(loose(q.question)); }
      return texts.get(id) ?? new Set();
    },
  };
}

/**
 * Whether everything in a file is already on the site. The quick check comes first: a chapter the site has a different
 * number of questions for, or none, is new at once, and the file is kept. Only a chapter with the same number is read
 * question by question, and the file is turned away only when every chapter in it matches exactly.
 */
export function alreadyOnSite(a: Pick<Attached, 'byChapter'>, site: Site): boolean {
  const ids = Object.keys(a.byChapter);
  if (!ids.length) return false;
  return ids.every((id) => {
    const mine = a.byChapter[id];
    if (site.counts.get(id) !== mine.length) return false; // a different number (or none): not the same
    const there = site.texts(id);
    return mine.every((q) => there.has(q));
  });
}

// ---------------------------------------------------------------- asking the AI to fix what was turned away

/** The prompt that asks the AI to fix the questions the checker turned away, in the files it saved. */
export function fixFilesPrompt(files: Pick<Attached, 'name' | 'broken' | 'other'>[]): string {
  const out: string[] = [
    "The Shikshaq games checker turned away some questions in the files you wrote. Fix only those questions, in the files you saved in the \"questions\" folder.",
    '',
    'For each chapter code below: open the file named, find that chapter and the question (by its Q: line), and replace only that question with a corrected one in the same format. Leave every other question exactly as it is. Save the same file again, under the same name, then check it again the way the Shikshaq question skill says and repeat until nothing is left to fix. Tell me what you changed.',
    '',
    'If, after fixing what you could, you are sure a question is right and the checker is wrong, add the line "--force" at the end of that question and tell me which ones. Never use it to get past a real mistake. If you are not sure, ask me.',
  ];
  for (const f of files) {
    if (!f.broken.length && !f.other.length) continue;
    out.push('', `File ${f.name}`);
    const codes = [...new Set(f.broken.map((b) => b.code ?? 'no chapter code'))];
    for (const code of codes) {
      const qs = f.broken.filter((b) => (b.code ?? 'no chapter code') === code);
      out.push('', `Chapter code ${code}${qs[0].chapterNo !== null ? ` (Chapter ${qs[0].chapterNo}: ${qs[0].chapter})` : ''}`);
      for (const b of qs) out.push(`Question at line ${b.line}:`, '```', b.block, '```', ...b.fixes.map((x) => `- ${x}`));
    }
    if (f.other.length) {
      out.push('', 'Also in this file, not on a question:');
      for (const o of f.other) out.push(`- ${o.text}`);
    }
  }
  return out.join('\n');
}
