import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chapterId, checkBoard, checkSubject } from './details';
import { format } from './format';
import type { ListChapter } from './rows';
import { describe as read, describeAll, FILES_MAX, joinFiles, namedId, readDropped, subjectId, whyNot } from './subject-files';
import { SUBJECTS } from './details';

const sample = JSON.parse(readFileSync('src/dummy/games-sample-chapters.json', 'utf8')) as { groups: { board: string; class: number; subject: string; chapters: [number, string][] }[] };
const list: ListChapter[] = sample.groups.flatMap((g) => g.chapters.map(([no, name]): ListChapter => ({
  chapter_id: chapterId(checkBoard(g.board).code, g.class, checkSubject(g.subject).code, no) ?? '', board: g.board, class: g.class, subject: g.subject, chapter_no: no, name, topics: [], open: true,
})));
const dir = 'tools/games-generate/samples/';
const CAP = readFileSync(`${dir}CBSE10CAP.txt`, 'utf8');
const MMD = readFileSync(`${dir}CBSE10MMD.txt`, 'utf8');

describe('file codes', () => {
  it('are the start of the chapters\' codes: board, class, subject', () => {
    expect(subjectId('CBSE', 6, 'ENG')).toBe('CBSE06ENG');
    expect(`${subjectId('CBSE', 6, 'ENG')}01`).toBe(chapterId('CBSE', 6, 'ENG', 1));
    expect(namedId('CBSE06ENG.txt')).toBe('CBSE06ENG');
    expect(namedId('cbse06eng.TXT')).toBe('CBSE06ENG');
    expect(namedId('CBSE06ENG01.txt')).toBeNull(); // a chapter's code, not a subject's
    expect(namedId('CBSE13ENG.txt')).toBeNull(); // no Class 13
    expect(namedId('CBSE00ENG.txt')).toBeNull();
    expect(namedId('CBSE06ZZZ.txt')).toBeNull(); // no such subject
    expect(namedId('XXXX06ENG.txt')).toBeNull(); // no such board
    expect(namedId('15.txt')).toBeNull();
  });
  it('every chapter of the list has its own code: no two chapters share one', () => {
    const ids = list.map((c) => c.chapter_id);
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(SUBJECTS.map((s) => s.code)).size).toBe(SUBJECTS.length);
  });
});

describe('which files may be attached', () => {
  it('takes only plain .txt files named by a code, not empty or huge', () => {
    expect(whyNot({ name: 'CBSE10CAP.txt', type: 'text/plain', size: 900 })).toBeNull();
    expect(whyNot({ name: 'cbse10cap.TXT', type: '', size: 900 })).toBeNull();
    expect(whyNot({ name: '15.docx', size: 900 })).toMatch(/only \.txt/);
    expect(whyNot({ name: 'CBSE10CAP.txt.exe', size: 900 })).toMatch(/only \.txt/);
    expect(whyNot({ name: 'CAP.txt', size: 900 })).toMatch(/name each file by its code, such as CBSE06ENG\.txt/);
    expect(whyNot({ name: 'questions.txt', size: 900 })).toMatch(/its code/);
    expect(whyNot({ name: '15.txt', size: 900 })).toMatch(/its code/);
    expect(whyNot({ name: 'CBSE06ENG01.txt', size: 900 })).toMatch(/its code/);
    expect(whyNot({ name: 'CBSE10CAP.txt', type: 'application/pdf', size: 900 })).toMatch(/plain text/);
    expect(whyNot({ name: 'CBSE10CAP.txt', size: 0 })).toMatch(/empty/);
    expect(whyNot({ name: 'CBSE10CAP.txt', size: 5_000_000 })).toMatch(/too big/);
    expect(FILES_MAX).toBe(10);
  });

  it('a drop adds the good files, says why for the others, and stops at 10', async () => {
    const f = (name: string, text: string) => ({ name, type: 'text/plain', size: text.length || 1, text: async () => text });
    const one = await readDropped([f('CBSE10CAP.txt', CAP), f('notes.txt', 'x'), f('9.pdf', 'x'), f('CBSE10CAP.txt', CAP)], []);
    expect(one.next.map((x) => x.name)).toEqual(['CBSE10CAP.txt']);
    expect(one.refused).toHaveLength(3);
    expect(one.refused[2]).toMatch(/already attached/);
    const two = await readDropped([f('CBSE09CAP.txt', CAP.replace('Class: 10', 'Class: 9'))], one.next);
    expect(two.next).toHaveLength(2); // another class of the same subject has a name of its own
    const many = await readDropped(Array.from({ length: 11 }, (_, i) => f(`CBSE${String(i + 1).padStart(2, '0')}CAP.txt`, `Chapter ${i + 1}: x`)), []);
    expect(many.next).toHaveLength(10);
    expect(many.refused).toEqual(['CBSE11CAP.txt: at most 10 files at once.']);
    expect((await readDropped([f('CBSE01CAP.txt', 'a\u0000b')], [])).refused[0]).toMatch(/doesn't look like a text file/);
    expect((await readDropped([f('notes.txt', 'x')], one.next)).next).toBe(one.next); // nothing added: the same list
  });
});

describe('what a file says about itself', () => {
  it('finds the subject, the chapters and the questions of a clean file', () => {
    const a = read('CBSE10CAP.txt', CAP, list);
    expect(a).toMatchObject({ board: 'CBSE', class: 10, subject: 'Computer Applications', id: 'CBSE10CAP', named: 'CBSE10CAP', chapters: [1, 2, 3], chapterIds: ['CBSE10CAP01', 'CBSE10CAP02', 'CBSE10CAP03'], onList: 3, lacks: [], questions: 15, errors: 0 });
    expect(a.warnings).toEqual([]);
  });

  it('leaves the text as written and counts every error without dropping anything', () => {
    const a = read('CBSE10MMD.txt', MMD, list);
    expect(a).toMatchObject({ subject: 'Multimedia', id: 'CBSE10MMD', chapterIds: ['CBSE10MMD01', 'CBSE10MMD02', 'CBSE10MMD03'], errors: 4 });
    expect(a.text).toBe(MMD);
    expect(a.questions).toBe(9);
  });

  it('says so when the name is not the code, a chapter of the list is missing, or the file has two subjects', () => {
    expect(read('CBSE09SCI.txt', CAP, list).warnings.join(' ')).toMatch(/named CBSE09SCI\.txt, but its chapters are CBSE10CAP01 and so on: name it CBSE10CAP\.txt/);
    expect(read('CBSE10CAP.txt', CAP.replace(/Chapter 3[^]*$/, ''), list).warnings.join(' ')).toMatch(/Chapter 3 of the list is not in this file/);
    const mixed = read('X.txt', `${CAP}\n${MMD}`, list);
    expect(mixed.warnings.join(' ')).toMatch(/2 different subjects/);
    expect(read('X.txt', 'hello', list).warnings.join(' ')).toMatch(/No chapter was found/);
  });

  it('reads Windows line ends and a byte-order mark', () => {
    const a = read('CAP.txt', `\ufeff${CAP.replace(/\n/g, '\r\n')}`, list);
    expect(a).toMatchObject({ questions: 15, errors: 0, chapters: [1, 2, 3] });
  });

  it('works without the list (not loaded): no counts against it, nothing else changes', () => {
    expect(read('CBSE10CAP.txt', CAP, null)).toMatchObject({ onList: null, questions: 15, chapters: [1, 2, 3] });
  });

  it('points out two files for the same subject', () => {
    const all = describeAll([{ name: 'CBSE10CAP.txt', text: CAP }, { name: 'second.txt', text: CAP }], list);
    expect(all[0].warnings).toEqual([]);
    expect(all[1].warnings.join(' ')).toMatch(/CBSE10CAP\.txt is already the same subject/);
  });
});

describe('putting the files in the box', () => {
  it('joins the files and the checker reads every chapter of every file, errors where they are', () => {
    const text = joinFiles([{ text: CAP }, { text: MMD }]);
    const { rows, issues } = format(text);
    expect(rows).toHaveLength(24);
    expect(new Set(rows.map((r) => r.subject))).toEqual(new Set(['Computer Applications', 'Multimedia']));
    expect(new Set(rows.map((r) => `${r.subject}${r.chapter_no}`)).size).toBe(6);
    expect(issues.filter((x) => x.level === 'error')).toHaveLength(4);
    // the errors are on the lines of the second file
    expect(Math.min(...issues.filter((x) => x.level === 'error').map((x) => x.line))).toBeGreaterThan(CAP.split('\n').length);
  });
});
