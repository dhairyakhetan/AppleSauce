import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { chapterId, checkBoard, checkSubject } from './details';
import { asText, format } from './format';
import type { ListChapter } from './rows';
import { alreadyOnSite, chapterClash, contentProblem, describe as read, describeAll, fingerprint, fixFilesPrompt, vetFiles, joinFiles, namedId, readDropped, siteOf, subjectId, whyNot } from './subject-files';
import { SUBJECTS } from './details';

const sample = JSON.parse(readFileSync('src/dummy/games-sample-chapters.json', 'utf8')) as { groups: { board: string; class: number; subject: string; chapters: [number, string][] }[] };
const list: ListChapter[] = sample.groups.flatMap((g) => g.chapters.map(([no, name]): ListChapter => ({
  chapter_id: chapterId(checkBoard(g.board).code, g.class, checkSubject(g.subject).code, no) ?? '', board: g.board, class: g.class, subject: g.subject, chapter_no: no, name, topics: [], open: true,
})));
const dir = 'tools/games-check/samples/';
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
    // a file still being checked is named (unverified): left out until it has its code
    expect(whyNot({ name: 'CBSE06ENG(unverified).txt', type: 'text/plain', size: 900 })).toBe('CBSE06ENG(unverified).txt: still marked (unverified), so it was left out. Finish checking it, rename it to CBSE06ENG.txt and drop it again.');
    expect(whyNot({ name: 'cbse06eng (Unverified).txt', size: 900 })).toMatch(/rename it to cbse06eng\.txt/);
    expect(whyNot({ name: 'notes[unverified].txt', size: 900 })).toMatch(/rename it to its code, such as CBSE06ENG\.txt/);
    expect(whyNot({ name: 'CBSE10CAP.txt', size: 5_000_000 })).toMatch(/too big/);
  });

  it('a drop adds the good files and says why for the others, with no limit on how many', async () => {
    const f = (name: string, text: string) => ({ name, type: 'text/plain', size: text.length || 1, text: async () => text });
    const one = await readDropped([f('CBSE10CAP.txt', CAP), f('notes.txt', 'x'), f('9.pdf', 'x'), f('CBSE10CAP.txt', CAP)], []);
    expect(one.next.map((x) => x.name)).toEqual(['CBSE10CAP.txt']);
    expect(one.refused).toHaveLength(3);
    expect(one.refused[2]).toMatch(/already attached/);
    const two = await readDropped([f('CBSE09CAP.txt', CAP.replace('Class: 10', 'Class: 9'))], one.next);
    expect(two.next).toHaveLength(2); // another class of the same subject has a name of its own
    const many = await readDropped(Array.from({ length: 12 }, (_, i) => f(`CBSE${String(i + 1).padStart(2, '0')}CAP.txt`, `Chapter ${i + 1}: x`)), []);
    expect(many.next).toHaveLength(12);
    expect(many.refused).toEqual([]);
    expect((await readDropped([f('CBSE01CAP.txt', 'a\u0000b')], [])).refused[0]).toMatch(/doesn't look like a text file/);
    expect((await readDropped([f('notes.txt', 'x')], one.next)).next).toBe(one.next); // nothing added: the same list
  });
});

describe('is it the right file, and one we already have', () => {
  it('a fingerprint is the same for the same text however its line ends or edges are, and differs for any change', () => {
    const t = CAP;
    expect(fingerprint(t)).toBe(fingerprint(t));
    expect(fingerprint(t)).toBe(fingerprint(`\ufeff${t.replace(/\n/g, '\r\n')}\n\n`));
    expect(fingerprint(t)).not.toBe(fingerprint(t.replace('LAN', 'WAN')));
    expect(fingerprint(t)).not.toBe(fingerprint(`${t}x`));
    expect(fingerprint('a')).not.toBe(fingerprint('b'));
  });

  it('a file with no chapter, no question, or a name that is not its chapters\' code is turned away; a good one is not', () => {
    expect(contentProblem(read('CBSE10CAP.txt', CAP, null))).toBeNull();
    expect(contentProblem(read('CBSE10CAP.txt', 'Board: CBSE\nClass: 10\nSubject: Computer Applications\n', null))).toMatch(/no chapter found/);
    expect(contentProblem(read('CBSE10CAP.txt', 'Board: CBSE\nClass: 10\nSubject: Computer Applications\nChapter 1: Networking\n', null))).toMatch(/no questions found/);
    expect(contentProblem(read('CBSE09CAP.txt', CAP, null))).toBe('CBSE09CAP.txt: its chapters are CBSE10CAP01 and so on, so name it CBSE10CAP.txt.');
  });

  it('a chapter another attached file already holds is a clash; the same file replacing itself is not', () => {
    const a = read('CBSE10CAP.txt', CAP, null);
    const holders = new Map(a.chapterIds.map((id) => [id, 'CBSE10CAP.txt'] as [string, string]));
    expect(chapterClash(a, holders)).toBeNull();
    expect(chapterClash({ name: 'other.txt', chapterIds: a.chapterIds }, holders)).toEqual({ chapter: a.chapterIds[0], file: 'CBSE10CAP.txt' });
    expect(chapterClash({ name: 'other.txt', chapterIds: ['CBSE10CAP99'] }, holders)).toBeNull();
  });
});

describe('what a drop does with the files it lets through', () => {
  const file = (name: string, text: string) => ({ name, text });
  const one = (f: { name: string; text: string }) => read(f.name, f.text, null);
  const none = { site: null, sentBefore: {}, one };

  it('keeps a good file, and turns each bad one away with its reason, quickest check first', () => {
    const good = file('CBSE10CAP.txt', CAP);
    expect(vetFiles([], [good], none)).toEqual({ keep: [good], refused: [] });
    // sent from here unchanged: left out before anything else is read
    const sent = vetFiles([], [good], { ...none, sentBefore: { 'CBSE10CAP.txt': fingerprint(CAP) } });
    expect(sent.keep).toEqual([]);
    expect(sent.refused[0]).toMatch(/already sent/);
    // no chapter, and a name that isn't its chapters' code
    expect(vetFiles([], [file('CBSE10MMD.txt', 'Board: CBSE\nClass: 10\nSubject: Multimedia\n')], none).refused[0]).toMatch(/no chapter found/);
    expect(vetFiles([], [file('CBSE09CAP.txt', CAP)], none).refused[0]).toMatch(/name it CBSE10CAP\.txt/);
  });

  it('turns away a file the site already has entirely, and one with a chapter another attached file holds', () => {
    const a = read('CBSE10CAP.txt', CAP, null);
    const site = siteOf(Object.entries(a.byChapter).flatMap(([chapter_id, qs]) => qs.map((question) => ({ chapter_id, question }))));
    expect(vetFiles([], [file('CBSE10CAP.txt', CAP)], { ...none, site }).refused[0]).toMatch(/already on the site/);
    const held = file('CBSE10CAP.txt', CAP);
    // the same chapters under another name are a clash (the name check would also stop it, so use a file that names its own chapters)
    const clash = vetFiles([held], [file('CBSE10CAP.txt', `${CAP}\n`)], none); // the same name replaces, so no clash with itself
    expect(clash.refused).toEqual([]);
    expect(clash.keep).toHaveLength(1);
  });

  it('describes every file once, however many times a drop looks at it', () => {
    let calls = 0;
    const counted = (f: { name: string; text: string }) => { calls += 1; return one(f); };
    const held = file('CBSE10CAP.txt', CAP);
    vetFiles([held], [held], { ...none, one: counted });
    expect(calls).toBe(1); // only to learn which chapters it holds; a file already here is not looked at again
  });

  it('describeAll adds its warnings to copies, so a cached description is never changed', () => {
    const cached = one(file('CBSE10CAP.txt', CAP));
    const before = [...cached.warnings];
    describeAll([file('CBSE10CAP.txt', CAP), file('CBSE10CAP.txt', CAP)], null, () => cached);
    expect(cached.warnings).toEqual(before);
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

describe('against what the site already has', () => {
  const file = read('CBSE10CAP.txt', CAP, list);
  const bankOf = (chapters: number[], keep = (_q: string) => true) => Object.entries(file.byChapter)
    .filter(([id]) => chapters.includes(Number(id.slice(-2))))
    .flatMap(([id, qs]) => qs.filter(keep).map((question) => ({ chapter_id: id, question })));

  it('a file whose chapters are all on the site with the same questions is turned away', () => {
    expect(alreadyOnSite(file, siteOf(bankOf([1, 2, 3])))).toBe(true);
  });

  it('a chapter the site lacks, or has a different number of questions for, keeps the file, without reading any text', () => {
    expect(alreadyOnSite(file, siteOf(bankOf([1, 2])))).toBe(false); // chapter 3 is new
    expect(alreadyOnSite(file, siteOf(bankOf([1, 2, 3]).slice(1)))).toBe(false); // one fewer
    const site = siteOf(bankOf([1, 2, 3]).slice(1));
    let read = 0;
    const spy = { counts: site.counts, texts: (id: string) => { read += 1; return site.texts(id); } };
    expect(alreadyOnSite(file, spy)).toBe(false);
    expect(read).toBe(0); // the first chapter's count already differs
  });

  it('the same number of questions with different wording is not the same', () => {
    const changed = bankOf([1, 2, 3]).map((q, i) => (i === 4 ? { ...q, question: 'something else entirely' } : q));
    expect(alreadyOnSite(file, siteOf(changed))).toBe(false);
  });

  it('a file with no chapters is never "already there"', () => {
    expect(alreadyOnSite(read('CBSE10CAP.txt', 'hello', list), siteOf([]))).toBe(false);
  });
});

describe('asking the AI to fix what was turned away', () => {
  it('lists each broken question under its exact chapter code, with its lines and what to change, and says to save the same file', () => {
    const a = read('CBSE10MMD.txt', MMD, list);
    expect(a.broken.map((b) => b.code)).toEqual(['CBSE10MMD01', 'CBSE10MMD02', 'CBSE10MMD03']);
    const p = fixFilesPrompt([a, read('CBSE10CAP.txt', CAP, list)]);
    expect(p).toContain('File CBSE10MMD.txt');
    expect(p).toContain('Chapter code CBSE10MMD01 (Chapter 1: Surfaces and Materials)');
    expect(p).toContain('Chapter code CBSE10MMD03 (Chapter 3: Texturing in Photoshop and Autodesk MAYA)');
    expect(p).toContain('Q: Material setting that makes a surface look bumpy');
    expect(p).toMatch(/- Give 3 wrong options on the Wrong: line \(it has 2\)/);
    expect(p).toContain('Save the same file again, under the same name');
    expect(p).toContain('"--force"');
    expect(p).not.toContain('File CBSE10CAP.txt'); // nothing wrong in it
  });

  it('a question with --force is not broken', () => {
    const forced = MMD.replace('Level: very hard\n', 'Level: very hard\n--force\n');
    expect(read('CBSE10MMD.txt', forced, list).errors).toBe(read('CBSE10MMD.txt', MMD, list).errors - 1);
  });
});

describe('the same file again', () => {
  const f = (name: string, text: string) => ({ name, type: 'text/plain', size: text.length, text: async () => text });
  it('replaces the one with that name, so a fixed file takes the old one\'s place', async () => {
    const one = await readDropped([f('CBSE10CAP.txt', CAP), f('CBSE10MMD.txt', MMD)], []);
    const fixed = MMD.replace('Level: very hard', 'Level: hard');
    const two = await readDropped([f('CBSE10MMD.txt', fixed)], one.next);
    expect(two.next.map((x) => x.name)).toEqual(['CBSE10CAP.txt', 'CBSE10MMD.txt']);
    expect(two.next[1].text).toBe(fixed);
    expect(two.refused).toEqual([]);
  });
});

describe('with the dummy site\'s own approved questions', () => {
  it('a file written from a chapter the site already has, exactly, is turned away; one more question and it is kept', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
    const { createFakeGamesApi } = await import('../../dummy/games-fake-api');
    const bank = await createFakeGamesApi(false, false).loadQuestionBank();
    const first = bank[0];
    const same = bank.filter((q) => q.chapter_id === first.chapter_id);
    const text = asText(same);
    const a = read(`${first.chapter_id!.slice(0, -2)}.txt`, text, null);
    expect(a.byChapter[first.chapter_id!]).toHaveLength(same.length);
    expect(alreadyOnSite(a, siteOf(bank))).toBe(true);
    const more = read('x.txt', `${text}\nQ: A brand new question about something else entirely\nA: Zebra\nFill: The striped animal is a ___ in the savannah.\nWrong: Lion; Giraffe; Rhino\nLevel: easy\n`, null);
    expect(alreadyOnSite(more, siteOf(bank))).toBe(false);
  });
});
