import { describe, expect, it } from 'vitest';
import type { Item } from './engine';
import { gamesOf } from './one-question';

const q = (id: string, question: string, answer: string, extra: Partial<Item> = {}): Item => ({ id, question, answer, also: [], fill: null, wrong: [], ...extra });
const full = q('a', 'What gas do plants take in?', 'Carbon dioxide', { fill: 'Plants take in ___ from the air.', wrong: ['Oxygen', 'Nitrogen'] });
const mates = [q('b', 'What do plants give out?', 'Oxygen'), q('c', 'What makes leaves green?', 'Chlorophyll'), q('d', 'Where is food made?', 'Leaves'), q('e', 'What do roots take in?', 'Water')];
const ids = (g: NonNullable<ReturnType<typeof gamesOf>[number]['game']>) =>
  g.type === 'matching' ? g.left.map((x) => x.id) : g.type === 'crossword' ? g.clues.map((x) => x.id) : g.type === 'wordsearch' ? g.words.map((x) => x.id) : g.rows.map((x) => x.id);

describe('gamesOf: one question in every game', () => {
  it('a full question with batch-mates is in all five, and every puzzle holds it', () => {
    const all = gamesOf(full, mates);
    expect(all.map((g) => g.type)).toEqual(['crossword', 'wordsearch', 'matching', 'fill', 'choice']);
    for (const g of all) {
      expect(g.why).toBeNull();
      expect(ids(g.game!)).toContain('a');
    }
    expect(ids(all[3].game!)).toEqual(['a']); // fill and choice: the question alone
    expect(ids(all[4].game!)).toEqual(['a']);
    expect(all[2].joined).toBeGreaterThanOrEqual(2);
  });
  it('alone, the games that need 3 questions say why, and fill and choice still play', () => {
    const all = gamesOf(full, []);
    expect(all.filter((g) => g.game).map((g) => g.type)).toEqual(['fill', 'choice']);
    expect(all[2].why).toBe('This game needs 3 questions, and its batch has no other that fits.');
    expect(gamesOf(full, mates.slice(0, 1))[2].why).toBe('This game needs 3 questions, and its batch has only 2 that fit.');
  });
  it('says what is missing: no Fill line, no Wrong options, an answer with numbers, True or False, an answer in its question', () => {
    const bare = gamesOf(q('x', 'What is 3 + 4?', '7'), mates);
    expect(bare.find((g) => g.type === 'fill')!.why).toBe('It has no Fill line.');
    expect(bare.find((g) => g.type === 'choice')!.why).toBe('It has no Wrong options.');
    expect(bare.find((g) => g.type === 'crossword')!.why).toMatch(/letters with no numbers/);
    const tf = gamesOf(q('t', 'Leaves are green.', 'True'), mates);
    expect(tf.filter((g) => g.game).map((g) => g.type)).toEqual(['choice']);
    expect(tf[0].why).toBe('A True or False question is only in multiple choice.');
    expect(gamesOf(q('s', 'Oxygen is the gas called what?', 'Oxygen'), mates).every((g) => g.why === 'Its question shows its answer, so it is in no game.')).toBe(true);
  });
});
