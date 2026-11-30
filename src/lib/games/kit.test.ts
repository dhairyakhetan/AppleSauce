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
    expect(listing.sort()).toEqual(['CLAUDE.md', 'check.mjs', 'instructions.md', 'master_prompt.md', 'questions/']);
  }, 60_000);

  it('the checker inside lists a subject\'s chapters and the file name, with nothing else installed', () => {
    const r = run('--chapters', 'CBSE', '6', 'English');
    expect(r.code).toBe(0);
    expect(r.text).toContain('Save as questions/CBSE06ENG.txt');
    expect(r.text).toContain('Chapter 1: A Bottle of Dew   (code CBSE06ENG01)');
  });

  it('fails a file with a mistake, and passes a clean one, in the kit\'s own folder', () => {
    copyFileSync('tools/games-check/samples/CBSE10CAP.txt', join(out, 'questions', 'CBSE10CAP.txt'));
    expect(run('questions').code).toBe(0);
    copyFileSync('tools/games-check/samples/CBSE10MMD.txt', join(out, 'questions', 'CBSE10MMD.txt'));
    const bad = run('questions');
    expect(bad.code).toBe(1);
    expect(bad.text).toContain('CBSE10MMD.txt: 4 thing(s) to fix');
  });

  it('fails what the site would not send even when it is only amber, a wrong file name, or a missing chapter', () => {
    const cap = readFileSync('tools/games-check/samples/CBSE10CAP.txt', 'utf8');
    const write = (name: string, text: string) => { mkdirSync(join(out, 'one'), { recursive: true }); copyFileSync('/dev/null', join(out, 'one', name)); execFileSync('bash', ['-c', `cat > ${JSON.stringify(join(out, 'one', name))}`], { input: text }); return run(`one/${name}`); };
    expect(write('CBSE10CAP.txt', cap.replace(/Fill: .*\n/, '')).text).toContain('PROBLEM'); // no Fill line: amber
    expect(write('wrong.txt', cap).text).toContain('PROBLEM with the file');
    expect(write('CBSE10CAP.txt', cap.replace(/Chapter 3[^]*$/, '')).text).toContain('Chapter 3 of the list is not in this file');
  });

  it('the skill and prompt inside are the repository\'s own', () => {
    expect(readFileSync(join(out, 'instructions.md'), 'utf8')).toBe(readFileSync('public/games/instructions.md', 'utf8'));
    expect(readFileSync(join(out, 'master_prompt.md'), 'utf8')).toBe(readFileSync('tools/games-check/kit/master_prompt.md', 'utf8'));
  });
});
