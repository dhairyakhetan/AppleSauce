/** One question per answer in every game (owner, 25 December 2026). */
import { describe, expect, it } from 'vitest';
import { answerKey, oneEach, rng, sharedAnswer, type Item } from './shared';
import { GAME_TYPES, idsOf, makeGame } from './index';

const q = (id: string, answer: string, also: string[] = []): Item => ({
  id, question: `Which one is ${id}?`, answer, also, fill: `The answer here is ___ for ${id}.`, wrong: ['Wrongone', 'Wrongtwo'],
});

describe('one question per answer', () => {
  it('compares answers without capitals, spaces, hyphens, punctuation or a leading a, an or the', () => {
    for (const a of ['The Nile', 'nile', 'Ni-le', 'NILE.', ' the  nile ', 'an Nile']) expect(answerKey(a), a).toBe('nile');
    expect(answerKey('Carbon dioxide')).toBe(answerKey('carbon-dioxide'));
    expect(answerKey('Theatre')).toBe('theatre'); // "the" only as a word of its own
    expect(answerKey('A')).toBe('a'); // an answer that is only the article stays
    expect(answerKey('Ganga')).not.toBe(answerKey('Yamuna'));
  });

  it('an Also answer counts: two questions where one\'s answer is the other\'s Also never go together', () => {
    expect(sharedAnswer([q('a', 'Kolkata', ['Calcutta']), q('b', 'calcutta')])).toBe(true);
    expect(sharedAnswer([q('a', 'Kolkata'), q('b', 'Delhi')])).toBe(false);
  });

  it('every game keeps one of the questions that share an answer, a different one with different seeds', () => {
    const items = [
      q('n1', 'The Nile'), q('n2', 'nile'), q('n3', 'Ni-le'), q('k1', 'Kolkata', ['Calcutta']), q('k2', 'Calcutta'),
      q('g', 'Ganges'), q('y', 'Yamuna'), q('b', 'Brahmaputra'), q('d', 'Danube'), q('t', 'Thames'),
    ];
    for (const type of GAME_TYPES) {
      const picked = new Set<string>();
      for (let seed = 1; seed <= 40; seed++) {
        const g = makeGame(type, items, seed);
        expect(g, `${type} ${seed}`).not.toBeNull();
        const shown = items.filter((it) => idsOf(g!).includes(it.id));
        expect(sharedAnswer(shown), `${type} ${seed}`).toBe(false);
        for (const id of idsOf(g!)) if (id.startsWith('n')) picked.add(id);
      }
      expect(picked.size, `${type}: the Nile question is picked at random`).toBeGreaterThan(1);
    }
  });

  it('with few different answers the game is smaller, and made while there are enough for its least size', () => {
    const same = ['Ganges', 'ganges', 'GANGES', 'the Ganges', 'Yamuna', 'yamuna', 'Danube', 'danube'].map((a, i) => q(`s${i}`, a));
    const m = makeGame('matching', same, 3);
    expect(m && idsOf(m).length).toBe(3); // 8 questions, 3 different answers: 3 pairs
    expect(makeGame('matching', same.slice(0, 6), 3)).toBeNull(); // 2 different answers: too few for matching (3)
    expect(makeGame('fill', same.slice(0, 4), 3)?.rows.length).toBe(1); // 4 questions, 1 answer: one blank
    expect(oneEach(same, rng(9)).length).toBe(3);
  });
});
