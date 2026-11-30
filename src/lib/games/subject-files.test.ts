import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chapterId, checkBoard, checkSubject } from './details';
import { format } from './format';
import type { ListChapter } from './rows';
import { describe as read, describeAll, FILES_MAX, joinFiles, whyNot } from './subject-files';

const sample = JSON.parse(readFileSync('src/dummy/games-sample-chapters.json', 'utf8')) as { groups: { board: string; class: number; subject: string; chapters: [number, string][] }[] };
const list: ListChapter[] = sample.groups.flatMap((g) => g.chapters.map(([no, name]): ListChapter => ({
  chapter_id: chapterId(checkBoard(g.board).code, g.class, checkSubject(g.subject).code, no) ?? '', board: g.board, class: g.class, subject: g.subject, chapter_no: no, name, topics: [], open: true,
})));
const dir = 'tools/games-generate/samples/';
const CAP = readFileSync(`${dir}CAP.txt`, 'utf8');
const MMD = readFileSync(`${dir}MMD-with-mistakes.txt`, 'utf8');

describe('which files may be attached', () => {
  it('takes only plain .txt files that are not empty or huge', () => {
    expect(whyNot({ name: 'CAP.txt', type: 'text/plain', size: 900 })).toBeNull();
    expect(whyNot({ name: 'CAP.TXT', type: '', size: 900 })).toBeNull();
    expect(whyNot({ name: 'CAP.docx', size: 900 })).toMatch(/only \.txt/);
    expect(whyNot({ name: 'CAP.txt.exe', size: 900 })).toMatch(/only \.txt/);
    expect(whyNot({ name: 'CAP.txt', type: 'application/pdf', size: 900 })).toMatch(/plain text/);
    expect(whyNot({ name: 'CAP.txt', size: 0 })).toMatch(/empty/);
    expect(whyNot({ name: 'CAP.txt', size: 5_000_000 })).toMatch(/too big/);
    expect(FILES_MAX).toBe(10);
  });
});

describe('what a file says about itself', () => {
  it('finds the subject, the chapters and the questions of a clean file', () => {
    const a = read('CAP.txt', CAP, list);
    expect(a).toMatchObject({ board: 'CBSE', class: 10, subject: 'Computer Applications', code: 'CAP', chapters: [1, 2, 3], onList: 3, lacks: [], questions: 15, errors: 0 });
    expect(a.warnings).toEqual([]);
  });

  it('leaves the text as written and counts every error without dropping anything', () => {
    const a = read('MMD.txt', MMD, list);
    expect(a).toMatchObject({ subject: 'Multimedia', code: 'MMD', chapters: [1, 2, 3], errors: 4 });
    expect(a.text).toBe(MMD);
    expect(a.questions).toBe(9);
  });

  it('says so when the name is not the code, a chapter of the list is missing, or the file has two subjects', () => {
    expect(read('science.txt', CAP, list).warnings.join(' ')).toMatch(/name it CAP\.txt/);
    expect(read('CAP.txt', CAP.replace(/Chapter 3[^]*$/, ''), list).warnings.join(' ')).toMatch(/Chapter 3 of the list is not in this file/);
    const mixed = read('X.txt', `${CAP}\n${MMD}`, list);
    expect(mixed.warnings.join(' ')).toMatch(/2 different subjects/);
    expect(read('X.txt', 'hello', list).warnings.join(' ')).toMatch(/No chapter was found/);
  });

  it('reads Windows line ends and a byte-order mark', () => {
    const a = read('CAP.txt', `﻿${CAP.replace(/\n/g, '\r\n')}`, list);
    expect(a).toMatchObject({ questions: 15, errors: 0, chapters: [1, 2, 3] });
  });

  it('works without the list (not loaded): no counts against it, nothing else changes', () => {
    expect(read('CAP.txt', CAP, null)).toMatchObject({ onList: null, questions: 15, chapters: [1, 2, 3] });
  });

  it('points out two files for the same subject', () => {
    const all = describeAll([{ name: 'CAP.txt', text: CAP }, { name: 'CAP2.txt', text: CAP }], list);
    expect(all[0].warnings).toEqual([]);
    expect(all[1].warnings.join(' ')).toMatch(/CAP\.txt is already the same subject/);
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
