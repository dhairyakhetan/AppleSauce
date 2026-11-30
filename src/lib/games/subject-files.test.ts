import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chapterId, checkBoard, checkSubject } from './details';
import { format } from './format';
import type { ListChapter } from './rows';
import { describe as read, describeAll, FILES_MAX, joinFiles, namedNumber, readDropped, subjectNumber, subjectOfNumber, whyNot } from './subject-files';
import { SUBJECTS } from './details';

const sample = JSON.parse(readFileSync('src/dummy/games-sample-chapters.json', 'utf8')) as { groups: { board: string; class: number; subject: string; chapters: [number, string][] }[] };
const list: ListChapter[] = sample.groups.flatMap((g) => g.chapters.map(([no, name]): ListChapter => ({
  chapter_id: chapterId(checkBoard(g.board).code, g.class, checkSubject(g.subject).code, no) ?? '', board: g.board, class: g.class, subject: g.subject, chapter_no: no, name, topics: [], open: true,
})));
const dir = 'tools/games-generate/samples/';
const CAP = readFileSync(`${dir}15.txt`, 'utf8');
const MMD = readFileSync(`${dir}85.txt`, 'utf8');

describe('subject numbers', () => {
  it('are the place in the subject list, and never change (new subjects only go at the end)', () => {
    expect(SUBJECTS).toHaveLength(168);
    expect([subjectNumber('Physics'), subjectNumber('Science'), subjectNumber('Computer Applications'), subjectNumber('Multimedia')]).toEqual([1, 9, 15, 85]);
    expect(subjectOfNumber(9)).toBe('Science');
    expect(subjectOfNumber(0)).toBeNull();
    expect(subjectOfNumber(169)).toBeNull();
  });
  it('and every chapter of the list has its own code: no two chapters share one', () => {
    const ids = list.map((c) => c.chapter_id);
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(SUBJECTS.map((s) => s.code)).size).toBe(SUBJECTS.length);
  });
});

describe('which files may be attached', () => {
  it('takes only plain .txt files named by a subject number, not empty or huge', () => {
    expect(whyNot({ name: '15.txt', type: 'text/plain', size: 900 })).toBeNull();
    expect(whyNot({ name: '9.TXT', type: '', size: 900 })).toBeNull();
    expect(whyNot({ name: '15.docx', size: 900 })).toMatch(/only \.txt/);
    expect(whyNot({ name: '15.txt.exe', size: 900 })).toMatch(/only \.txt/);
    expect(whyNot({ name: 'CAP.txt', size: 900 })).toMatch(/name each file by its subject's number, such as 9\.txt for Science/);
    expect(whyNot({ name: 'questions.txt', size: 900 })).toMatch(/subject's number/);
    expect(whyNot({ name: '999.txt', size: 900 })).toMatch(/subject's number/);
    expect(whyNot({ name: '0.txt', size: 900 })).toMatch(/subject's number/);
    expect(whyNot({ name: '15.txt', type: 'application/pdf', size: 900 })).toMatch(/plain text/);
    expect(whyNot({ name: '15.txt', size: 0 })).toMatch(/empty/);
    expect(whyNot({ name: '15.txt', size: 5_000_000 })).toMatch(/too big/);
    expect(namedNumber('15.txt')).toBe(15);
    expect(FILES_MAX).toBe(10);
  });

  it('a drop adds the good files, says why for the others, stops at 10, and allows the same name for another class', async () => {
    const f = (name: string, text: string) => ({ name, type: 'text/plain', size: text.length || 1, text: async () => text });
    const one = await readDropped([f('15.txt', CAP), f('notes.txt', 'x'), f('9.pdf', 'x'), f('15.txt', CAP)], []);
    expect(one.next.map((x) => x.name)).toEqual(['15.txt']);
    expect(one.refused).toHaveLength(3);
    expect(one.refused[2]).toMatch(/already attached/);
    const two = await readDropped([f('15.txt', CAP.replace('Class: 10', 'Class: 9'))], one.next);
    expect(two.next).toHaveLength(2); // another class of the same subject has the same number
    const many = await readDropped(Array.from({ length: 11 }, (_, i) => f(`${i + 1}.txt`, `Chapter ${i + 1}: x`)), []);
    expect(many.next).toHaveLength(10);
    expect(many.refused).toEqual(['11.txt: at most 10 files at once.']);
    expect((await readDropped([f('1.txt', 'a\u0000b')], [])).refused[0]).toMatch(/doesn't look like a text file/);
    expect((await readDropped([f('notes.txt', 'x')], one.next)).next).toBe(one.next); // nothing added: the same list
  });
});

describe('what a file says about itself', () => {
  it('finds the subject, the chapters and the questions of a clean file', () => {
    const a = read('15.txt', CAP, list);
    expect(a).toMatchObject({ board: 'CBSE', class: 10, subject: 'Computer Applications', no: 15, named: 15, chapters: [1, 2, 3], chapterIds: ['CBSE10CAP01', 'CBSE10CAP02', 'CBSE10CAP03'], onList: 3, lacks: [], questions: 15, errors: 0 });
    expect(a.warnings).toEqual([]);
  });

  it('leaves the text as written and counts every error without dropping anything', () => {
    const a = read('85.txt', MMD, list);
    expect(a).toMatchObject({ subject: 'Multimedia', no: 85, chapterIds: ['CBSE10MMD01', 'CBSE10MMD02', 'CBSE10MMD03'], errors: 4 });
    expect(a.text).toBe(MMD);
    expect(a.questions).toBe(9);
  });

  it('says so when the name is not the code, a chapter of the list is missing, or the file has two subjects', () => {
    expect(read('9.txt', CAP, list).warnings.join(' ')).toMatch(/named 9\.txt \(Science\), but this is Computer Applications, number 15: name it 15\.txt/);
    expect(read('15.txt', CAP.replace(/Chapter 3[^]*$/, ''), list).warnings.join(' ')).toMatch(/Chapter 3 of the list is not in this file/);
    const mixed = read('X.txt', `${CAP}\n${MMD}`, list);
    expect(mixed.warnings.join(' ')).toMatch(/2 different subjects/);
    expect(read('X.txt', 'hello', list).warnings.join(' ')).toMatch(/No chapter was found/);
  });

  it('reads Windows line ends and a byte-order mark', () => {
    const a = read('CAP.txt', `\ufeff${CAP.replace(/\n/g, '\r\n')}`, list);
    expect(a).toMatchObject({ questions: 15, errors: 0, chapters: [1, 2, 3] });
  });

  it('works without the list (not loaded): no counts against it, nothing else changes', () => {
    expect(read('15.txt', CAP, null)).toMatchObject({ onList: null, questions: 15, chapters: [1, 2, 3] });
  });

  it('points out two files for the same subject', () => {
    const all = describeAll([{ name: '15.txt', text: CAP }, { name: '15.txt', text: CAP }], list);
    expect(all[0].warnings).toEqual([]);
    expect(all[1].warnings.join(' ')).toMatch(/15\.txt is already the same subject/);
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
