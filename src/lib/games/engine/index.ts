/**
 * Revision games made from questions in the bank, on the student's device. No AI: the same questions and seed always
 * give the same puzzle.
 *
 * The guarantee: a puzzle is only ever returned after its checker has passed it. Each game has a maker and a separate
 * checker; if a made puzzle fails its check, it is made again with another seed, and if a game still can't be made,
 * the next game is tried. A student can't be shown a broken puzzle: at worst, a different game.
 *
 * Which questions a game uses is decided by what the writer wrote, never guessed: see `usableIn`.
 */
import { fillText, gridForm, oneEach, sharedAnswer, shows, rng, shuffle, usable, type Item } from './shared';
import { checkChoice, choiceOnly, makeChoice, wrongOptions, type Choice } from './choice';
import { checkCrossword, CROSSWORD, makeCrossword, type Crossword } from './crossword';
import { checkFill, makeFill, type FillIn } from './fill';
import { checkMatching, makeMatching, type Matching } from './matching';
import { checkWordSearch, makeWordSearch, WORDSEARCH, type WordSearch } from './wordsearch';

export type { Item } from './shared';
export { seedOf } from './shared';
export { mark, sameAnswer, type Mark } from './answers';

export type Game = Matching | FillIn | WordSearch | Crossword | Choice;
export type GameType = Game['type'];
export const GAME_TYPES: GameType[] = ['crossword', 'wordsearch', 'matching', 'fill', 'choice'];

const MAKE: { [T in GameType]: (items: Item[], r: () => number) => Extract<Game, { type: T }> | null } = {
  matching: makeMatching, fill: makeFill, wordsearch: makeWordSearch, crossword: makeCrossword, choice: makeChoice,
};

/** The questions a puzzle shows, by ID. */
export const idsOf = (g: Game): string[] =>
  g.type === 'matching' ? g.left.map((x) => x.id)
    : g.type === 'crossword' ? g.clues.map((x) => x.id)
    : g.type === 'wordsearch' ? g.words.map((x) => x.id)
    : g.rows.map((x) => x.id);

/** Everything wrong with a puzzle; empty when it is correct. Two of its questions with the same answer is wrong too. */
export function checkGame(g: Game, items: Item[]): string[] {
  const out = (() => {
    switch (g.type) {
      case 'matching': return checkMatching(g, items);
      case 'fill': return checkFill(g, items);
      case 'wordsearch': return checkWordSearch(g, items);
      case 'crossword': return checkCrossword(g, items);
      case 'choice': return checkChoice(g, items);
    }
  })();
  const ids = new Set(idsOf(g));
  if (sharedAnswer(items.filter((it) => ids.has(it.id)))) out.push('two of its questions have the same answer');
  return out;
}

/**
 * The games one question can go in, from what was written for it:
 *   crossword    the answer (or another accepted answer) is 3 to 25 letters, with no digits or symbols;
 *   word search  the same, 3 to 15 letters;
 *   matching     any question that isn't True/False;
 *   fill         it has a fill-in sentence (a Fill line, or ___ in the question);
 *   choice       it has wrong options, or it is True/False.
 * A question whose own text shows its answer goes in none: it would give the answer away.
 */
export function usableIn(it: Item): GameType[] {
  if (shows(it.question, it)) return [];
  if (choiceOnly(it)) return ['choice'];
  const out: GameType[] = [];
  if (gridForm(it, CROSSWORD.minLetters, CROSSWORD.maxLetters)) out.push('crossword');
  if (gridForm(it, WORDSEARCH.minLetters, WORDSEARCH.maxLetters)) out.push('wordsearch');
  out.push('matching');
  if (fillText(it)) out.push('fill');
  if (wrongOptions(it).length) out.push('choice');
  return out;
}

/** How many times a game is made again, with a new seed, before giving up on it. */
export const TRIES = 12;

/** The questions a game can use (every one: `makeGame` then keeps one per answer). */
export const poolFor = (type: GameType, items: Item[]) => usable(items).filter((it) => usableIn(it).includes(type));

/** How many questions with different answers a game could use: its biggest size from these questions. */
export const distinctFor = (type: GameType, items: Item[]) => oneEach(poolFor(type, items), rng(1)).length;

/**
 * Not too many hard questions at once: hard questions are kept to a third of what a puzzle can draw from (which of them,
 * by the seed, so "New puzzle" brings others). When every question is hard, they are all kept, or there'd be no game.
 */
export function balanced(items: Item[], r: () => number): Item[] {
  const hard = items.filter((it) => it.level === 'hard');
  const rest = items.filter((it) => it.level !== 'hard');
  if (!rest.length || hard.length * 2 <= rest.length) return items;
  const keep = new Set(shuffle(hard, r).slice(0, Math.max(1, Math.floor(rest.length / 2))).map((it) => it.id));
  return items.filter((it) => it.level !== 'hard' || keep.has(it.id));
}

/** What one puzzle draws from: the game's questions, one per answer (by the seed), hard ones kept to a third. */
export const gamePool = (type: GameType, items: Item[], seed: number) =>
  balanced(oneEach(poolFor(type, items), rng(seed ^ 0x2545f491)), rng(seed ^ 0x5bd1e995));

/**
 * One game from these questions, checked; null if this game can't be made from them. It uses one question per answer
 * (picked at random by the seed among those that share one), so with few different answers the game is smaller, down
 * to the game's least size.
 */
export function makeGame<T extends GameType>(type: T, items: Item[], seed: number): Extract<Game, { type: T }> | null {
  const pool = gamePool(type, items, seed);
  for (let t = 0; t < TRIES; t++) {
    const g = MAKE[type](pool, rng(seed + t * 0x9e3779b9));
    if (!g) continue;
    if (checkGame(g, pool).length === 0) return g;
  }
  return null;
}

/**
 * A puzzle for a revision session: the first game in `prefer` that can be made from these questions.
 * Null only when no game at all can be made.
 */
export function makePuzzle(items: Item[], seed: number, prefer: GameType[] = GAME_TYPES): Game | null {
  for (const type of prefer) {
    const g = makeGame(type, items, seed);
    if (g) return g;
  }
  return null;
}
