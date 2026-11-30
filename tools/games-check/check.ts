/*
 * Checks question files with the site's own rules, with no network and no key: the same checker the Write questions page
 * runs when files are dropped on it. For an AI (or a person) that has written files: fix every error it lists, run it
 * again, until it says OK.
 *
 *   npx tsx tools/games-check/check.ts questions            every .txt file in the folder "questions"
 *   npx tsx tools/games-check/check.ts questions/CBSE06ENG.txt
 *   npx tsx tools/games-check/check.ts --subjects CBSE 6                what the list has for a board and class
 *   npx tsx tools/games-check/check.ts --chapters CBSE 6 English        the chapters, their codes and the file name to save as
 *
 * It lists, per file: the chapters it found against the site's list, each question with an error and what to change,
 * and the notes an HoD would be shown. Exit code 0 when no file has an error, 1 otherwise. The list of chapters it
 * checks against is src/dummy/games-sample-chapters.json (the list on 25 November 2026): a chapter the live site has
 * added since is reported as "not on the list" here even though the site would take it. Say so to the owner.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { doubts, problemsByRow } from '../../src/lib/games/format';
import { describe } from '../../src/lib/games/subject-files';
import { checkList } from '../../src/lib/games/catalog';
import { format } from '../../src/lib/games/format';
import { loadList } from './list';

const [first, board, cls, ...subject] = process.argv.slice(2);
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
if (!target) { console.error('Usage: npx tsx tools/games-check/check.ts <folder or .txt file>'); process.exit(2); }
const files = statSync(target).isDirectory()
  ? readdirSync(target).filter((f) => /\.txt$/i.test(f)).sort().map((f) => join(target, f))
  : [target];
if (!files.length) { console.error(`No .txt files in ${target}.`); process.exit(2); }

const list = loadList();
let failed = 0;
for (const path of files) {
  const text = readFileSync(path, 'utf8');
  const a = describe(basename(path), text, list);
  const { rows, issues } = format(text.replace(/\r\n?/g, '\n'));
  const all = [...issues, ...checkList(text.replace(/\r\n?/g, '\n'), rows, list).issues];
  const errors = all.filter((x) => x.level === 'error');
  const { byRow, general } = problemsByRow(rows, errors);
  console.log(`\n=== ${basename(path)}: ${a.subject ? `${a.board} Class ${a.class} ${a.subject}` : 'no subject found'}, ${a.chapters.length} chapter(s)${a.onList !== null ? ` of ${a.onList} on the list` : ''}, ${a.questions} question(s)`);
  for (const w of a.warnings) console.log(`  WARNING: ${w}`);
  for (const [i, xs] of byRow) {
    const r = rows[i];
    console.log(`\nLine ${r.line} (${r.chapter_id ?? 'no chapter code'}): "${r.question}"`);
    for (const x of xs) console.log(`  ERROR (line ${x.line}): ${x.fix ?? x.text}`);
  }
  for (const x of general) console.log(`\nERROR (line ${x.line}): ${x.fix ?? x.text}`);
  const noted = rows.map((r) => ({ r, d: [...(r.forced ? [`Sent with --force. The checker said: ${r.forced.join(' ')}`] : []), ...doubts(r, rows)] })).filter((x) => x.d.length);
  for (const { r, d } of noted) { console.log(`\nNote for the HoD, line ${r.line}: "${r.question}"`); d.forEach((x) => console.log(`  - ${x}`)); }
  const bad = new Set([...byRow.keys()]).size + general.length;
  if (errors.length) failed += 1;
  console.log(errors.length
    ? `\n${basename(path)}: ${errors.length} error(s) in ${bad} place(s). Fix them in this same file and run this again.`
    : `\n${basename(path)}: OK, no errors${noted.length ? `, ${noted.length} with a note for the HoD (fix those too if you can)` : ''}.`);
}
console.log(failed ? `\n${failed} of ${files.length} file(s) have errors.` : `\nAll ${files.length} file(s) are OK.`);
process.exit(failed ? 1 : 0);
