/*
 * Checks question files with the site's own rules, with no network and no key: the same checker the Write questions page
 * runs when files are dropped on it. For an AI (or a person) that has written files: fix every error it lists, run it
 * again, until it says OK.
 *
 *   (in the kit: node check.mjs ...)
 *   npx tsx tools/games-check/check.ts questions            every .txt file in the folder "questions"
 *   npx tsx tools/games-check/check.ts questions/CBSE06ENG.txt
 *   npx tsx tools/games-check/check.ts --subjects CBSE 6                what the list has for a board and class
 *   npx tsx tools/games-check/check.ts --chapters CBSE 6 English        the chapters, their codes and the file name to save as
 *   npx tsx tools/games-check/check.ts --checklist                      every chapter on the list as a tick list, CBSE first (the kit's chapters_left.md)
 *
 * It lists, per file: the chapters it found against the site's list, each question with an error and what to change,
 * and the notes an HoD would be shown. Exit code 0 when no file has an error, 1 otherwise. The list of chapters it
 * checks against is src/dummy/games-sample-chapters.json (the list on 25 November 2026): a chapter the live site has
 * added since is reported as "not on the list" here even though the site would take it. Say so to the owner.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { doubts, problemsByRow } from '../../src/lib/games/format';
import { describe } from '../../src/lib/games/subject-files';
import { checkList } from '../../src/lib/games/catalog';
import { format } from '../../src/lib/games/format';
import { loadList } from './list';

const [first, board, cls, ...subject] = process.argv.slice(2);
if (first === '--checklist') {
  const list = loadList();
  const boardRank = (b: string) => { const i = ['CBSE', 'ICSE', 'ISC'].indexOf(b); return i < 0 ? 99 : i; };
  const groups = new Map<string, typeof list>();
  for (const c of list) { const k = `${c.board}|${c.class}|${c.subject}`; groups.set(k, [...(groups.get(k) ?? []), c]); }
  const keys = [...groups.keys()].sort((a, b) => {
    const [ba, ca] = a.split('|'); const [bb, cb] = b.split('|');
    return boardRank(ba) - boardRank(bb) || ba.localeCompare(bb) || Number(ca) - Number(cb);
  }); // stable: subjects keep the list's own order inside a class
  const out = ['# Chapters left', '',
    'Every chapter on the site\'s list, CBSE first. `[ ]` is still to write, `[x]` is done.',
    'Take a subject\'s chapters from here. When a subject\'s file is written and `node check.mjs questions` says OK, mark ALL its chapters `[x]` and save this file.',
    ''];
  let lastBoard = '', lastClass = '';
  for (const k of keys) {
    const chapters = groups.get(k)!.sort((a, b) => a.chapter_no - b.chapter_no);
    const { board: b, class: n, subject: s } = chapters[0];
    if (b !== lastBoard) { out.push(`## ${b}`, ''); lastBoard = b; lastClass = ''; }
    if (String(n) !== lastClass) { out.push(`### ${b} Class ${n}`, ''); lastClass = String(n); }
    out.push(`#### ${s}   (save as questions/${chapters[0].chapter_id.slice(0, -2)}.txt)`, '');
    for (const c of chapters) out.push(`- [ ] Chapter ${c.chapter_no}: ${c.name}   (code ${c.chapter_id})`);
    out.push('');
  }
  console.log(out.join('\n').trimEnd());
  process.exit(0);
}
if (first === '--subjects' || first === '--chapters') {
  const list = loadList();
  const inClass = list.filter((c) => c.board.toLowerCase() === (board ?? '').toLowerCase() && String(c.class) === cls);
  const subjects = [...new Set(inClass.map((c) => c.subject))];
  if (first === '--subjects' || !subject.length) {
    console.log(inClass.length ? `${board} Class ${cls}: ${subjects.map((x) => `${x} (${inClass.filter((c) => c.subject === x).length} chapters)`).join('; ')}` : `The list has nothing for "${board}" Class "${cls}".`);
    process.exit(inClass.length ? 0 : 1);
  }
  const want = subject.join(' ').toLowerCase();
  const name = subjects.find((x) => x.toLowerCase() === want);
  const chapters = inClass.filter((c) => c.subject === name).sort((a, b) => a.chapter_no - b.chapter_no);
  if (!chapters.length) { console.log(`The list has no "${subject.join(' ')}" for ${board} Class ${cls}. It has: ${subjects.join('; ') || 'nothing'}.`); process.exit(1); }
  const code = chapters[0].chapter_id.slice(0, -2);
  console.log(`Save as questions/${code}.txt\nBoard: ${chapters[0].board}\nClass: ${cls}\nSubject: ${name}\n`);
  for (const c of chapters) console.log(`Chapter ${c.chapter_no}: ${c.name}   (code ${c.chapter_id})`);
  process.exit(0);
}
const target = first;
if (!target) { console.error('Usage: node check.mjs <folder or .txt file>   (or --subjects <board> <class>, --chapters <board> <class> <subject>, --checklist)'); process.exit(2); }
const files = statSync(target).isDirectory()
  ? readdirSync(target).filter((f) => /\.txt$/i.test(f)).sort().map((f) => join(target, f))
  : [target];
if (!files.length) { console.error(`No .txt files in ${target}.`); process.exit(2); }

/*
 * A file passes only if the site would send everything in it: no red errors, no amber problems (an amber question isn't
 * sent either), a name that is its code, every chapter of the list present and one subject only. Only what fails is
 * printed, one line per question with its reasons, so a clean run costs one line. Notes for the HoD (never a failure) are
 * printed only with --notes.
 */
const list = loadList();
const showNotes = process.argv.includes('--notes');
const clip = (t: string, n = 70) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
let failedFiles = 0;
let failedQuestions = 0;
/** Subjects whose file, under its final name, has nothing to fix: ticked in chapters_left.md right away. */
const done: { id: string; chapters: number }[] = [];
for (const path of files) {
  const name = basename(path);
  const text = readFileSync(path, 'utf8').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const a = describe(name, text, list);
  const { rows, issues } = format(text);
  const fromList = checkList(text, rows, list).issues;
  // this checker's list of chapters is from 25 November 2026: the live site may have chapters it doesn't
  const OLD_LIST = ' (This checker\'s chapter list may be older than the site\'s: if the chapter really is on the site, don\'t change it, tell the owner.)';
  const all = [...issues, ...fromList.map((x) => ({ ...x, text: x.text + OLD_LIST, fix: x.fix ? x.fix + OLD_LIST : undefined }))];
  const { byRow, general } = problemsByRow(rows, all);
  const out: string[] = [];
  for (const w of a.warnings) out.push(`${name}: ${w}`);
  for (const [i, xs] of byRow) {
    const r = rows[i];
    out.push(`${name} line ${r.line} (${r.chapter_id ?? 'no chapter code'}) "${clip(r.question)}": ${[...new Set(xs.map((x) => x.fix ?? x.text))].join(' | ')}`);
    failedQuestions += 1;
  }
  for (const x of general) out.push(`${name} line ${x.line}: ${x.fix ?? x.text}`);
  if (showNotes) for (const r of rows) { const d = [...(r.forced ? [`Sent with --force. The checker said: ${r.forced.join(' ')}`] : []), ...doubts(r, rows)]; if (d.length) out.push(`${name} line ${r.line} note for the HoD: ${d.join(' | ')}`); }
  if (all.length || a.warnings.length) failedFiles += 1;
  else if (a.id && a.id === a.named) done.push({ id: a.id, chapters: a.chapterIds.length });
  if (out.length) console.log(out.join('\n'));
}
// Right after a clean check of a file under its final name: its subject's chapters are ticked in chapters_left.md (when it is
// here), so the list is up to date the moment the subject is done. A file still named (unverified), or with anything to fix, ticks nothing.
const LEFT = 'chapters_left.md';
if (done.length && existsSync(LEFT)) {
  let left = readFileSync(LEFT, 'utf8');
  for (const d of done) {
    let n = 0;
    left = left.replace(new RegExp(`^- \\[ \\] (.*\\(code ${d.id}\\d\\d\\))`, 'gm'), (_m, rest: string) => { n += 1; return `- [x] ${rest}`; });
    if (n) console.log(`Ticked ${d.id} in ${LEFT}: ${n} chapter(s) done.`);
  }
  writeFileSync(LEFT, left);
}
console.log(failedFiles ? `${failedQuestions} question(s) flagged in ${failedFiles} of ${files.length} file(s). The checker can be wrong: for each one, fix it if it is a real mistake; add --force to it if you are sure it is right and the checker is wrong (and tell the owner); ask the owner if unsure. Then run this again.` : `OK: ${files.length} file(s), nothing to fix.`);
process.exit(failedFiles ? 1 : 0);
