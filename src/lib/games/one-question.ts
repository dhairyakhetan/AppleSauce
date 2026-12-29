/**
 * "Games" on Approve questions: every game, one after another, as one question plays in it. Multiple choice and fill in the blank are
 * made from the question alone; a crossword, word search or matching needs three questions, so the question is joined by others of
 * its batch, and the puzzle is made again (with another seed) until it holds this question. Nothing is guessed: the same engine and
 * checkers as Try the games.
 */
import { GAME_TYPES, idsOf, makeGame, usableIn, type Game, type GameType, type Item } from './engine';
import { choiceOnly } from './engine/choice';
import { CROSSWORD } from './engine/crossword';
import { MATCHING } from './engine/matching';
import { WORDSEARCH } from './engine/wordsearch';
import { answerKeys, oneEach, rng, shows } from './engine/shared';

export interface OneGame { type: GameType; game: Game | null; /** why it is not in this game; null when it is */ why: string | null; /** questions of its batch that joined it */ joined: number }

const NEEDS: Partial<Record<GameType, number>> = { crossword: CROSSWORD.min, wordsearch: WORDSEARCH.min, matching: MATCHING.min };
/** How many other questions may join, at most: enough to make the puzzle, few enough to find this one in it. */
const JOIN = 5;
const SEEDS = 24;


function whyOut(type: GameType, it: Item): string {
  if (shows(it.question, it)) return 'Its question shows its answer, so it is in no game.';
  if (choiceOnly(it)) return 'A True or False question is only in multiple choice.';
  if (type === 'crossword') return `The answer, or another answer, needs ${CROSSWORD.minLetters} to ${CROSSWORD.maxLetters} letters with no numbers or symbols.`;
  if (type === 'wordsearch') return `The answer, or another answer, needs ${WORDSEARCH.minLetters} to ${WORDSEARCH.maxLetters} letters with no numbers or symbols.`;
  if (type === 'fill') return 'It has no Fill line.';
  return 'It has no Wrong options.';
}

export function gamesOf(it: Item, others: Item[]): OneGame[] {
  return GAME_TYPES.map((type) => {
    if (!usableIn(it).includes(type)) return { type, game: null, why: whyOut(type, it), joined: 0 };
    const need = NEEDS[type] ?? 1;
    // the others never share this question's answer (a game has one question per answer), nor one another's
    const mine = new Set(answerKeys(it));
    const fit = need > 1
      ? oneEach(others.filter((o) => o.id !== it.id && usableIn(o).includes(type) && !answerKeys(o).some((k) => mine.has(k))), rng(1)).slice(0, JOIN)
      : [];
    if (fit.length + 1 < need) {
      return { type, game: null, why: `This game needs ${need} questions, and its batch has ${fit.length ? `only ${fit.length + 1}` : 'no other'} that ${fit.length ? 'fit' : 'fits'}.`, joined: 0 };
    }
    for (let seed = 1; seed <= SEEDS; seed++) {
      const g = makeGame(type, [it, ...fit], seed);
      if (g && idsOf(g).includes(it.id)) return { type, game: g, why: null, joined: idsOf(g).length - 1 };
    }
    return { type, game: null, why: "A puzzle with this question in it couldn't be made from its batch.", joined: 0 };
  });
}
