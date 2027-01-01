import { describe, expect, it } from 'vitest';
import { displayOptions, displayQuestionText } from './question-display';

const pic = { hasPicture: true, number: null, marks: null };
const none = { hasPicture: false, number: null, marks: null };

describe('displayQuestionText: the picture note', () => {
  it('goes when the question shows its picture and the note stands alone', () => {
    expect(displayQuestionText('What is this clock showing?\n[figure]', pic)).toBe('What is this clock showing?');
    expect(displayQuestionText('How many dots? [figure]', pic)).toBe('How many dots?');
    expect(displayQuestionText('Look.\n![img-0.jpeg](img-0.jpeg)\nFind x.', pic)).toBe('Look.\n\nFind x.');
    expect(displayQuestionText('Name it. [figure] [figure][figure]', pic)).toBe('Name it.');
  });

  it('points at the picture when the note is in the middle of a sentence', () => {
    expect(displayQuestionText('If[figure]represents 1122, then would represent?\n[figure]', pic)).toBe(
      'If (see picture) represents 1122, then would represent?',
    );
    expect(displayQuestionText('the weights of [figure], [figure] and [figure]?', pic)).toBe(
      'the weights of (see picture), (see picture) and (see picture)?',
    );
  });

  it('stays when there is no picture, so a missing one is still noticed', () => {
    expect(displayQuestionText('What is this?\n[figure]', none)).toBe('What is this?\n[figure]');
  });

  it('never touches brackets a paper really prints', () => {
    for (const t of ['Study the picture. [Fig. 3]', 'Find x. [3]', 'See [figure 2] above.', 'a[5] = 2', '[Image of a point] is a term.']) {
      expect(displayQuestionText(t, pic)).toBe(t);
    }
  });
});

describe('displayQuestionText: the leftover table bars', () => {
  const at = (number: string | null, marks: number | null = null) => ({ hasPicture: false, number, marks });

  it('drops the bar cell that repeats the question number, and the marks cell after the words', () => {
    expect(displayQuestionText('| 17 | Evaluate $$x$$. | 1 |', at('17', 1))).toBe('Evaluate $$x$$.');
    expect(displayQuestionText('| 37. | An equation involving derivatives. |', at('37'))).toBe('An equation involving derivatives.');
    expect(displayQuestionText('| **5.** | Find k. | | | 2 |', at('5', 2))).toBe('Find k.');
    expect(displayQuestionText('| | (Question numbers 19 and 20) Given | 1 |', at('20', 1))).toBe('(Question numbers 19 and 20) Given');
  });

  it('keeps a last cell that is not the marks: it is a number from a printed table', () => {
    expect(displayQuestionText('| 5 | Mean of 20 | 30 | 50 |', at('5', 2))).toBe('Mean of 20 | 30 | 50 |');
    expect(displayQuestionText('| 33 | Prove it. | 5 |', at('33'))).toBe('Prove it. | 5 |');
  });

  it('never leaves a question with nothing to read', () => {
    expect(displayQuestionText('| 28 |', at('28', 2))).toBe('| 28 |');
  });

  it('leaves the bars alone when the number is not this question\'s', () => {
    expect(displayQuestionText('| 3 | + | x | = 7', at('12'))).toBe('| 3 | + | x | = 7');
  });

  it('knows a part by the label in the margin: 14a, or just b', () => {
    const part = (shown: string) => ({ hasPicture: false, number: '14', shown, marks: 6 });
    expect(displayQuestionText('| 14a | Three persons shoot. [6] |', part('14a'))).toBe('Three persons shoot. [6]');
    expect(displayQuestionText('| b | The probability is? |', part('14b'))).toBe('The probability is?');
    expect(displayQuestionText('| a | The probability is? |', part('14b'))).toBe('| a | The probability is? |');
  });

  it('drops a closing marks cell with no opening bar, as in the OR half of a question', () => {
    expect(displayQuestionText('OR Find the domain. | 2 |', at('21', 2))).toBe('OR Find the domain.');
    expect(displayQuestionText('OR Find the domain. | 2 |', at('21', 3))).toBe('OR Find the domain. | 2 |');
    expect(displayQuestionText('OR Evaluate $$\\int |x+1| dx$$. Why? | 3 |', at('28', 3))).toBe('OR Evaluate $$\\int |x+1| dx$$. Why?');
    expect(displayQuestionText('x | 1 | 2 |', at('21', 2))).toBe('x | 1 | 2 |');
    expect(displayQuestionText('Marks:\n| 5 | 2 |', at('21', 2))).toBe('Marks:\n| 5 | 2 |');
    expect(displayQuestionText('Find |A| | 2 |', at('21', 2))).toBe('Find |A| | 2 |');
  });

  it('leaves determinants and absolute values alone', () => {
    expect(displayQuestionText('|A| = 5, find |2A|', at('1'))).toBe('|A| = 5, find |2A|');
    expect(displayQuestionText('| 4 | Find the value of |A|', at('4'))).toBe('Find the value of |A|');
  });

  it('leaves a real table whole', () => {
    const table = '| 5 | Marks |\n| --- | --- |\n| 1 | 2 |';
    expect(displayQuestionText(table, at('5'))).toBe(table);
    expect(displayQuestionText('| 14. | The marks of 90 students:\n| Marks | 0-10 |\n| --- | --- |\n| No. | 6 |', at('14'))).toBe(
      'The marks of 90 students:\n| Marks | 0-10 |\n| --- | --- |\n| No. | 6 |',
    );
  });

  it('drops the table heading that ends the words: the choices follow it anyway', () => {
    expect(displayQuestionText('How many floors?\nAnswerOptions', none)).toBe('How many floors?');
    expect(displayQuestionText('How many floors?\n\nAnswer Options\n', none)).toBe('How many floors?');
    expect(displayQuestionText('AnswerOptions', none)).toBe('AnswerOptions');
    expect(displayQuestionText('Write the answer options in full.', none)).toBe('Write the answer options in full.');
  });

  it('gives ordinary words back unchanged', () => {
    const t = 'State Ohm\'s law.  Two  spaces stay.\n\n\nSo do these lines. ';
    expect(displayQuestionText(t, { hasPicture: true, number: '1', marks: 1 })).toBe(t);
  });
});

describe('displayOptions', () => {
  it('leaves the list out when every choice is only a picture note: the choices are in the picture', () => {
    expect(displayOptions(['[figure]', '[figure]', '[figure]', '[figure]'], '', pic)).toEqual([]);
    expect(displayOptions(['[figure]A.', '[figure]B.', '[figure]C.', '[figure]D.'], '', pic)).toEqual([]);
  });

  it('keeps the words of a choice and drops only the note', () => {
    expect(displayOptions(['[figure]A', '[figure]B', '[figure]C', 'It will be the same in all.D'], '', pic)).toEqual([
      'A', 'B', 'C', 'It will be the same in all.D',
    ]);
    expect(displayOptions(['[figure]', '[figure]', '[figure]', 'None of these'], '', pic)).toEqual([
      '(see picture)', '(see picture)', '(see picture)', 'None of these',
    ]);
  });

  it('drops the marks cell after the last choice, only for a question that came out of a table', () => {
    expect(displayOptions(['3', '4', '5 | | | | | 1 |'], '| 8. | Find x.', { hasPicture: false, number: '8', marks: 1 })).toEqual(['3', '4', '5']);
    expect(displayOptions(['|A|', '2|A|', '6|A|'], '| 1. | If', { hasPicture: false, number: '1', marks: 1 })).toEqual(['|A|', '2|A|', '6|A|']);
    expect(displayOptions(['3', '5 | 40 |'], '| 8. | Find x.', { hasPicture: false, number: '8', marks: 1 })).toEqual(['3', '5 | 40 |']);
    expect(displayOptions(['x | 1 |'], 'Find x.', none)).toEqual(['x | 1 |']);
  });

  it('keeps every choice when the question has no picture', () => {
    expect(displayOptions(['[figure]', '[figure]'], '', none)).toEqual(['[figure]', '[figure]']);
    expect(displayOptions(null, '', none)).toEqual([]);
  });
});
