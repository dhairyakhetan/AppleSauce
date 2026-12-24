import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseEmphasis } from './math-text';

/* The bold, italic and struck-out patterns as they were written until 24 Dec 2026. They look back at the character in
   front, which iPhones before iOS 16.4 cannot read: every paper failed to open there. Question text is never altered, so
   what replaced them must read every text exactly as these did. */
const BEFORE: Array<[string, RegExp]> = [
  ['s', /~~(?!\s)([^~\n]+?)(?<!\s)~~/],
  ['strong', /(?<!\*)\*\*(?!\s)([\s\S]+?)(?<!\s)\*\*(?!\*)/],
  ['em', /(?<!\*)\*(?!\*|\s)([^*\n]+?)(?<!\s)\*(?!\*)/],
  ['u', /<u>([\s\S]*?)<\/u>/i],
  ['sub', /<sub>([\s\S]*?)<\/sub>/i],
  ['sup', /<sup>([\s\S]*?)<\/sup>/i],
];
function before(text: string): unknown[] {
  if (!text) return [];
  let best: RegExpMatchArray | null = null;
  let tag = '';
  for (const [name, regex] of BEFORE) {
    const m = text.match(regex);
    if (m && (!best || m.index! < best.index!)) [best, tag] = [m, name];
  }
  if (!best) return [{ kind: 'text', value: text }];
  const front = text.slice(0, best.index);
  return [
    ...(front ? [{ kind: 'text', value: front }] : []),
    { kind: 'tag', tag, children: before(best[1] ?? '') },
    ...before(text.slice(best.index! + best[0].length)),
  ];
}
const differs = (texts: string[]) => texts.filter((t) => JSON.stringify(parseEmphasis(t)) !== JSON.stringify(before(t)));

describe('bold, italic and struck-out text reads exactly as it did', () => {
  it('in every question of the bank file', () => {
    const bank = JSON.parse(readFileSync('data/question-bank.json', 'utf8'));
    const texts: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === 'string') texts.push(v);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(bank);
    expect(texts.length).toBeGreaterThan(6000);
    expect(differs(texts)).toEqual([]);
  });

  it('in made-up texts full of stars, tildes, spaces and tags', () => {
    const bits = ['*', '*', '**', '***', '~', '~~', ' ', '\n', 'a', 'b2', '\u00a0', '😀', '<u>', '</u>', '<sub>', '</sub>', '.'];
    let seed = 20261224;
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const texts = Array.from({ length: Number(process.env.TEXTS ?? 5000) }, () =>
      Array.from({ length: 1 + next(16) }, () => bits[next(bits.length)]).join(''),
    );
    expect(differs(texts)).toEqual([]);
  });
});

describe('no pattern that older iPhones cannot read', () => {
  it('in the files a visitor loads for papers and search', () => {
    for (const file of ['src/components/papers/math-text.tsx', 'src/utils/searchKeywordExtractor.ts']) {
      expect(readFileSync(file, 'utf8')).not.toMatch(/\(\?<[=!]/);
    }
  });
});
