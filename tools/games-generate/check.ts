/*
 * Checks a file of questions with the site's own rules, no network and no key. For a Claude session (or a person)
 * that has written questions: fix every error it lists, run it again, until it says OK.
 *
 *   npx tsx tools/games-generate/check.ts games-questions/CBSE08SST04.txt
 *
 * Exit code 0 when there are no errors (notes for the HoD don't count), 1 otherwise.
 */
import { readFileSync } from 'node:fs';
import { doubts, problemsByRow } from '../../src/lib/games/format';
import { loadList } from './list';
import { check } from './loop';

const file = process.argv[2];
if (!file) { console.error('Usage: npx tsx tools/games-generate/check.ts <file>'); process.exit(2); }
const text = readFileSync(file, 'utf8');
const { rows, issues } = check(text, loadList());
const errors = issues.filter((x) => x.level === 'error');
const { byRow, general } = problemsByRow(rows, errors);

for (const [i, xs] of byRow) {
  const r = rows[i];
  console.log(`\nLine ${r.line}: "${r.question}"`);
  for (const x of xs) console.log(`  ERROR (line ${x.line}): ${x.fix ?? x.text}`);
}
for (const x of general) console.log(`\nERROR (line ${x.line}): ${x.fix ?? x.text}`);
const noted = rows.map((r) => ({ r, d: doubts(r, rows) })).filter((x) => x.d.length);
for (const { r, d } of noted) { console.log(`\nNote for the HoD, line ${r.line}: "${r.question}"`); d.forEach((x) => console.log(`  - ${x}`)); }

const bad = new Set([...byRow.keys()]).size + general.length;
console.log(errors.length
  ? `\n${errors.length} error(s) in ${bad} place(s). Fix them and run this again.`
  : `\nOK: ${rows.length} questions, no errors${noted.length ? `, ${noted.length} with a note for the HoD (fix those too if you can)` : ''}.`);
process.exit(errors.length ? 1 : 0);
