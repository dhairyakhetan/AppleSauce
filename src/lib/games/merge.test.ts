import { describe, expect, it } from 'vitest';
import { ignoredRows, similar } from './merge';

const q = (chapter_id: string, question: string, answer: string, also: string[] = []) => ({ chapter_id, question, answer, also });

describe('merging a file with the site', () => {
  it('knows questions that ask the same thing', () => {
    expect(similar('What is the SI unit of current?', 'what is the si unit of current')).toBe(true);
    expect(similar('What is the SI unit of current?', 'What is the SI unit of resistance in a wire?')).toBe(false);
  });
  it('ignores a question with the same answer or a like question, and keeps the rest', () => {
    const site = [q('CBSE10PHY03', 'What is the SI unit of current?', 'Ampere', ['A'])];
    const rows = [
      q('CBSE10PHY03', 'Name the unit in which current is measured.', 'ampere'), // same answer
      q('CBSE10PHY03', 'What is the SI unit of current', 'amp'), // same question
      q('CBSE10PHY03', 'Which law links voltage and current?', "Ohm's law"), // new
      q('CBSE10PHY04', 'What is the SI unit of current?', 'Ampere'), // another chapter
    ];
    const out = ignoredRows(rows, site);
    expect([...out.keys()]).toEqual([rows[0], rows[1]]);
  });
  it('keeps a question whose words are nearly the same but whose answer is another (26 December 2026)', () => {
    const site = [q('C1', 'Which lens forms the lower portion of a bifocal lens?', 'Convex')];
    expect(ignoredRows([q('C1', 'Which lens forms the upper portion of a bifocal lens?', 'Concave')], site).size).toBe(0);
    expect(ignoredRows([q('C1', 'Which lens forms the lower portion of a bi-focal lens', 'Convex')], site).size).toBe(1);
  });
  it('does not treat True/False or Yes/No as a same answer', () => {
    const site = [q('C1', 'Is the sky blue?', 'Yes'), q('C1', 'The earth is flat.', 'False')];
    expect(ignoredRows([q('C1', 'Is water wet?', 'Yes'), q('C1', 'Fire is cold.', 'False')], site).size).toBe(0);
  });
});
