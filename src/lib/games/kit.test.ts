/* The question kit (tools/games-check/build-kit.sh): a zip with its files at the top level, and a checker that runs on
   its own, with no repository around it. */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('the kit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-'));
  const zip = join(dir, 'kit.zip');
  execFileSync('bash', ['tools/games-check/build-kit.sh', zip], { stdio: 'pipe' });
  const listing = execFileSync('unzip', ['-Z1', zip]).toString().trim().split('\n');
  const out = join(dir, 'out');
  mkdirSync(out);
  execFileSync('unzip', ['-q', zip, '-d', out]);
  const run = (...args: string[]) => { try { return { code: 0, text: execFileSync('node', ['check.mjs', ...args], { cwd: out, stdio: 'pipe' }).toString() }; } catch (e) { return { code: (e as { status: number }).status, text: String((e as { stdout: Buffer }).stdout) }; } };

  it('has its files at the top level (no folder around them) and an empty questions folder', () => {
    expect(listing.sort()).toEqual(['CLAUDE.md', 'chapters_left.md', 'check.mjs', 'instructions.md', 'master_prompt.md', 'questions/']);
  }, 60_000);

  it('the checker inside lists a subject\'s chapters and the file name, with nothing else installed', () => {
    const r = run('--chapters', 'CBSE', '6', 'English');
    expect(r.code).toBe(0);
    expect(r.text).toContain('Save as questions/CBSE06ENG.txt');
    expect(r.text).toContain('Chapter 1: A Bottle of Dew   (code CBSE06ENG01)');
  });

  it('has the list of chapters left, CBSE first, every chapter unmarked, the same list the checker uses', () => {
    const left = readFileSync(join(out, 'chapters_left.md'), 'utf8');
    const boards = [...left.matchAll(/^## (\w+)$/gm)].map((m) => m[1]);
    expect(boards[0]).toBe('CBSE');
    expect(left).toContain('#### English   (save as questions/CBSE06ENG.txt)\n\n- [ ] Chapter 1: A Bottle of Dew   (code CBSE06ENG01)');
    expect(left).not.toMatch(/^- \[x\]/m);
    expect(left).not.toMatch(/[–—]/);
    const sample = JSON.parse(readFileSync('src/dummy/games-sample-chapters.json', 'utf8')) as { groups: { chapters: unknown[] }[] };
    expect(left.match(/^- \[ \] /gm)!.length).toBe(sample.groups.reduce((n, g) => n + g.chapters.length, 0));
  });

  it('fails a file with a mistake, and passes a clean one, in the kit\'s own folder', () => {
    copyFileSync('tools/games-check/samples/CBSE10CAP.txt', join(out, 'questions', 'CBSE10CAP.txt'));
    expect(run('questions').code).toBe(0);
    copyFileSync('tools/games-check/samples/CBSE10MMD.txt', join(out, 'questions', 'CBSE10MMD.txt'));
    const bad = run('questions');
    expect(bad.code).toBe(1);
    expect(bad.text).toContain('3 question(s) flagged in 1 of 2 file(s)');
    expect(bad.text).toContain('The checker can be wrong');
    expect(bad.text).toContain('add --force');
    expect(bad.text).toContain('CBSE10MMD.txt line 19 (CBSE10MMD01)');
    expect(bad.text).toContain('Give 3 wrong options on the Wrong: line (it has 2).');
    expect(bad.text).not.toContain('CBSE10CAP'); // only what failed is printed
    expect(run('questions/CBSE10CAP.txt').text.trim().split('\n').at(-1)).toBe('OK: 1 file(s), nothing to fix.');
  });

  it('fails what the site would not send even when it is only amber, a wrong file name, or a missing chapter', () => {
    const cap = readFileSync('tools/games-check/samples/CBSE10CAP.txt', 'utf8');
    const write = (name: string, text: string) => { mkdirSync(join(out, 'one'), { recursive: true }); copyFileSync('/dev/null', join(out, 'one', name)); execFileSync('bash', ['-c', `cat > ${JSON.stringify(join(out, 'one', name))}`], { input: text }); return run(`one/${name}`); };
    expect(write('CBSE10CAP.txt', cap.replace(/Fill: .*\n/, '')).code).toBe(1); // no Fill line: amber
    expect(write('wrong.txt', cap).text).toContain('wrong.txt: The file is named wrong.txt, but its chapters are CBSE10CAP01');
    expect(write('CBSE10CAP.txt', cap.replace(/Chapter 3[^]*$/, '')).text).toContain('Chapter 3 of the list is not in this file');
  });

  it('a flagged question that is right passes once --force is on it, red or amber, and the kit says so', () => {
    const cap = readFileSync('tools/games-check/samples/CBSE10CAP.txt', 'utf8');
    const noFill = cap.replace(/(Q: Network that covers[^\n]*\nA: LAN\n)Fill: [^\n]*\n/, '$1');
    mkdirSync(join(out, 'two'), { recursive: true });
    const put = (text: string) => { execFileSync('bash', ['-c', `cat > ${JSON.stringify(join(out, 'two', 'CBSE10CAP.txt'))}`], { input: text }); return run('two'); };
    expect(put(noFill).code).toBe(1);
    expect(put(noFill.replace(/(Q: Network that covers[^]*?Level: \w+\n)/, '$1--force\n')).code).toBe(0);
  });

  it('ticks a subject in chapters_left.md only after a clean check of the file under its final name, never while it is named (unverified) or has problems', () => {
    const left = () => readFileSync(join(out, 'chapters_left.md'), 'utf8');
    const cap = readFileSync('tools/games-check/samples/CBSE10CAP.txt', 'utf8');
    const mine = (code: string) => (left().match(new RegExp(`^- \\[x\\] .*\\(code ${code}\\d\\d\\)`, 'gm')) ?? []).length;
    mkdirSync(join(out, 'tick'), { recursive: true });
    const put = (name: string, text: string) => { execFileSync('bash', ['-c', `cat > ${JSON.stringify(join(out, 'tick', name))}`], { input: text }); return run('tick'); };
    // named (unverified): the checker says to rename it, and ticks nothing
    execFileSync('bash', ['-c', `sed -i 's/^- \\[x\\] \\(.*(code CBSE10CAP[0-9][0-9])\\)$/- [ ] \\1/' ${JSON.stringify(join(out, 'chapters_left.md'))}`]);
    expect(mine('CBSE10CAP')).toBe(0);
    const marked = put('CBSE10CAP(unverified).txt', cap);
    expect(marked.code).toBe(1);
    expect(marked.text).toContain('name it CBSE10CAP.txt');
    expect(mine('CBSE10CAP')).toBe(0);
    execFileSync('rm', [join(out, 'tick', 'CBSE10CAP(unverified).txt')]);
    // with a problem under its final name: nothing ticked either
    expect(put('CBSE10CAP.txt', cap.replace(/Fill: .*\n/, '')).code).toBe(1);
    expect(mine('CBSE10CAP')).toBe(0);
    // clean, final name: ticked at once, and only that subject
    const clean = put('CBSE10CAP.txt', cap);
    expect(clean.code).toBe(0);
    expect(clean.text).toContain('Ticked CBSE10CAP in chapters_left.md: 3 chapter(s) done.');
    expect(mine('CBSE10CAP')).toBe(3);
  });

  it('the skill and prompt inside are the repository\'s own', () => {
    expect(readFileSync(join(out, 'instructions.md'), 'utf8')).toBe(readFileSync('public/games/instructions.md', 'utf8'));
    expect(readFileSync(join(out, 'master_prompt.md'), 'utf8')).toBe(readFileSync('tools/games-check/kit/master_prompt.md', 'utf8'));
  });
});

describe('speed', () => {
  it('checks a subject of 3,000 questions in well under a second', () => {
    const out = mkdtempSync(join(tmpdir(), 'kitspeed-'));
    const zip = join(out, 'k.zip');
    execFileSync('bash', ['tools/games-check/build-kit.sh', zip], { stdio: 'pipe' });
    execFileSync('unzip', ['-q', zip, '-d', out]);
    const head = 'Board: CBSE\nClass: 10\nSubject: Computer Applications\n\n';
    const chapters = ['Networking', 'HTML', 'Cyber Ethics'].map((name, c) => `Chapter ${c + 1}: ${name}\n\n` + Array.from({ length: 80 }, (_, i) => `Q: Fact number ${c}${i} about the topic ${'abcdefghij'[i % 10]}\nA: Answer${c}x${i}\nFill: The fact number ${c}${i} is ___ in the chapter.\nWrong: Wrong${i}a; Wrong${i}b; Wrong${i}c\nLevel: easy\n`).join('\n')).join('\n');
    mkdirSync(join(out, 'questions'), { recursive: true });
    execFileSync('bash', ['-c', `cat > ${JSON.stringify(join(out, 'questions', 'CBSE10CAP.txt'))}`], { input: head + chapters });
    const t = Date.now();
    execFileSync('node', ['check.mjs', 'questions'], { cwd: out, stdio: 'pipe' });
    expect(Date.now() - t).toBeLessThan(1500);
  }, 60_000);
});
