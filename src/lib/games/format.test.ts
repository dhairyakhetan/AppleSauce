import { describe, expect, it } from 'vitest';
import {
  ALL_BOARDS, chapterId, checkBoard, checkClass, checkDetail, checkSubject, detailsId, parseNumbered, readDetails, readMeta, standardDetail,
  SUBJECTS, titleCase, writeDetail,
} from './details';
import {
  asText, baseName, blockOf, dbRefuses, doubts, EXAMPLE, format, lineLevels, MAX_ANSWER_WORDS, MAX_QUESTION, missing, NO_ANSWER, NO_FILL,
  problemsByRow, visibleIssues,
} from './format';
import { counts, setStatus, toCSV, toJSON, toRecord, toTSV, type Bank } from './rows';

const HEAD = 'Board: CBSE\nClass: 10\nSubject: Science\nChapter 1: Matter\n';
/** A question block with every part, which passes every check. */
const GOOD = `Q: Gas that green plants take in from the air to make their food
A: Carbon dioxide
Also: CO2
Fill: Green plants take in ___ from the air to make their food.
Wrong: Oxygen; Nitrogen; Hydrogen
Level: easy`;
const one = (block: string) => format(`${HEAD}\n${block}`);
/** The problems with one block, as [line within the block (Q: is 1), level, text]. */
const problems = (block: string) => one(block).issues.map((x) => [x.line - 5, x.level, x.text]);

describe('reading question blocks', () => {
  it('reads each part from its labelled line', () => {
    const { rows, issues } = one(GOOD);
    expect(issues).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      question: 'Gas that green plants take in from the air to make their food', answer: 'Carbon dioxide', also: ['CO2'],
      fill: 'Green plants take in ___ from the air to make their food.', wrong_options: ['Oxygen', 'Nitrogen', 'Hydrogen'], difficulty: 'easy',
      chapter_id: 'CBSE10SCI01', question_no: 1, line: 6, end: 11,
    });
  });

  it('lets a question, answer or sentence contain any symbol: only the label at the start of a line counts', () => {
    const { rows, issues } = one([
      'Q: Value of |-7| + 3 [in the set {1, 2}]; note: A: is not a label here',
      'A: 10',
      'Fill: |-7| + 3 = ___ (so the answer is a number)',
      'Wrong: -4; 4; -10',
      '',
      'Q: Name of the Python method __init__ is called a',
      'A: Constructor',
      'Fill: In Python, __init__ is the ___ of a class.',
      'Wrong: Destructor; Decorator; Iterator',
    ].join('\n'));
    expect(issues).toEqual([]);
    expect(rows.map((r) => [r.question, r.fill])).toEqual([
      ['Value of |-7| + 3 [in the set {1, 2}]; note: A: is not a label here', '|-7| + 3 = ___ (so the answer is a number)'],
      ['Name of the Python method __init__ is called a', 'In Python, __init__ is the ___ of a class.'],
    ]);
  });

  it('accepts labels in any case, and the bullets, numbers and bold a chatbot may add before them', () => {
    const shapes = [
      'q: Gas that green plants take in\na: Carbon dioxide',
      '1. Q: Gas that green plants take in\n   A: Carbon dioxide',
      '- Q: Gas that green plants take in\n- A: Carbon dioxide',
      '**Q:** Gas that green plants take in\n**A:** Carbon dioxide',
      '**Q**: Gas that green plants take in\n**A**: Carbon dioxide',
      'Q:Gas that green plants take in\nA:   Carbon dioxide  ',
      '```\nQ: Gas that green plants take in\n\nA: Carbon dioxide\n```',
      'Q: Gas that green plants take in\r\nA: "Carbon dioxide"',
    ];
    for (const s of shapes) expect(one(s).rows.map((r) => [r.question, r.answer]), s).toEqual([['Gas that green plants take in', 'Carbon dioxide']]);
  });

  it('never changes the wording: only extra spaces, and quotes or bold around a whole part, go', () => {
    const { rows } = one('Q:   Who said "Swaraj is my birthright"?\nA: **Bal Gangadhar Tilak**\nWrong: "Mahatma Gandhi"; Lala Lajpat Rai; Bipin Chandra Pal');
    expect(rows[0]).toMatchObject({ question: 'Who said "Swaraj is my birthright"?', answer: 'Bal Gangadhar Tilak', wrong_options: ['Mahatma Gandhi', 'Lala Lajpat Rai', 'Bipin Chandra Pal'] });
  });

  it('reads True/False questions with nothing else', () => {
    expect(problems('Q: The Sun is a star\nA: True\nLevel: easy')).toEqual([]);
  });
});

describe('the checks, each on the line to fix', () => {
  const cases: [string, string, number, 'error' | 'warn', RegExp][] = [
    ['no answer', 'Q: Gas that green plants take in', 1, 'error', /^No A: line/],
    ['empty question', 'Q:\nA: Oxygen', 1, 'error', /question is empty/],
    ['question too long', `Q: ${'a '.repeat(160)}\nA: Oxygen`, 1, 'error', new RegExp(`longer than ${MAX_QUESTION}`)],
    ['answer in the question', 'Q: Mitochondria is called the powerhouse of the cell\nA: Mitochondria', 1, 'error', /shows the answer \("Mitochondria"\)/],
    ['other answer in the question', 'Q: Brain of the computer, the CPU\nA: Central Processing Unit\nAlso: CPU', 1, 'error', /shows the answer \("CPU"\)/],
    ['of the following', 'Q: Which of the following is a noble gas?\nA: Neon', 1, 'error', /make sense on its own/],
    ['the above', 'Q: Name the process shown above\nA: Osmosis', 1, 'error', /make sense on its own/],
    ['a figure', 'Q: Name the part labelled X in the diagram given\nA: Nucleus', 1, 'error', /figure, diagram/],
    ['true or false in the question', 'Q: True or false: the Sun is a star\nA: True', 1, 'error', /Write only the statement/],
    ['two blanks in the question', 'Q: The ___ and the ___ of a cell\nA: Nucleus', 1, 'error', /Only one ___/],
    ['empty answer', 'Q: Gas plants take in\nA:', 2, 'error', /answer is empty/],
    ['answer of punctuation', 'Q: Gas plants take in\nA: ...', 2, 'error', /no letters or digits/],
    ['answer too long', 'Q: What does a plant need\nA: Sunlight water air and carbon dioxide gas', 2, 'error', new RegExp(`at most ${MAX_ANSWER_WORDS} words`)],
    ['yes/no', 'Q: Is the Sun a star\nA: Yes', 2, 'error', /Yes or No/],
    ['two answers in one', 'Q: Capital of West Bengal\nA: Kolkata / Calcutta', 2, 'error', /each other answer that counts on its own Also/],
    ['a short form in brackets', 'Q: Brain of the computer\nA: Central Processing Unit (CPU)', 2, 'error', /type the brackets/],
    ['a note in brackets', 'Q: Time sunlight takes to reach the Earth\nA: 8 minutes (approx.)', 2, 'error', /type the brackets/],
    ['the old [optional] notation', 'Q: Splitting of a compound\nA: Decomposition [reaction]', 2, 'error', /type the brackets/],
    ['a symbol nobody can type', 'Q: Square root of 2, written with the root sign\nA: √2', 2, 'error', /can't type "√"/],
    ['a blank in the answer', 'Q: Powerhouse of the cell\nA: Mito___', 2, 'error', /No ___ in the answer/],
    ['two answers on one Also line', 'Q: Capital of West Bengal\nA: Kolkata\nAlso: Calcutta; Calcutta city', 3, 'error', /One answer per Also/],
    ['Fill with no blank', 'Q: Gas plants take in\nA: Carbon dioxide\nFill: Plants take in carbon gas.', 3, 'error', /needs ___/],
    ['Fill with two blanks', 'Q: Gas plants take in\nA: Carbon dioxide\nFill: Plants take in ___ and give out ___.', 3, 'error', /Only one ___/],
    ['Fill showing the answer', 'Q: Gas plants take in\nA: Carbon dioxide\nFill: Plants take in ___, which is carbon dioxide.', 3, 'error', /shows the answer/],
    ['Fill too short', 'Q: Gas plants take in\nA: Carbon dioxide\nFill: ___ gas', 3, 'error', /whole sentence/],
    ['no Fill line', 'Q: Gas plants take in\nA: Carbon dioxide', 1, 'warn', /^No Fill: line/],
    ['too few wrong options', 'Q: Gas plants take in\nA: Carbon dioxide\nWrong: Oxygen; Nitrogen', 3, 'error', /at least 3 wrong options/],
    ['too many wrong options', 'Q: Gas plants take in\nA: Carbon dioxide\nWrong: a; b; c; d; e; f', 3, 'error', /At most 5 wrong options/],
    ['a wrong option twice', 'Q: Gas plants take in\nA: Carbon dioxide\nWrong: Oxygen; oxygen.; Nitrogen', 3, 'error', /written twice/],
    ['the answer as a wrong option', 'Q: Gas plants take in\nA: Carbon dioxide\nAlso: CO2\nWrong: Oxygen; co2; Nitrogen', 4, 'error', /"co2" counts as the answer/],
    ['All of the above', 'Q: Gas plants take in\nA: Carbon dioxide\nWrong: Oxygen; Nitrogen; All of the above', 3, 'error', /options are shuffled/],
    ['options of another kind', 'Q: Year of the Battle of Plassey\nA: 1757\nWrong: 1764; 1857; Buxar', 3, 'error', /same kind as the answer: numbers/],
    ['a second A line', 'Q: Gas plants take in\nA: Carbon dioxide\nA: Oxygen', 3, 'error', /already has a A: line/],
    ['a second Wrong line', 'Q: Gas plants take in\nA: Carbon dioxide\nWrong: Oxygen; Nitrogen; Helium\nWrong: Argon', 4, 'error', /all the wrong options on one line/],
    ['a level that is not one', 'Q: Gas plants take in\nA: Carbon dioxide\nLevel: tricky', 3, 'error', /easy, medium or hard/],
    ['Fill on True/False', 'Q: The Sun is a star\nA: True\nFill: The Sun is a ___.', 3, 'error', /True\/False question has no Fill/],
    ['Wrong on True/False', 'Q: The Sun is a star\nA: True\nWrong: False', 3, 'error', /needs no Wrong/],
    ['a line that is not part of anything', 'Q: Gas plants take in\nA: Carbon dioxide\nit is also called CO2', 3, 'error', /isn't part of the question/],
    ['options listed as a) b)', 'Q: Gas plants take in\nA: Carbon dioxide\na) Oxygen', 3, 'error', /Don't list options as a\), b\)/],
    ['a label written another way', 'Question: Gas plants take in\nAnswer: Carbon dioxide', 1, 'error', /Write this label as Q:/],
    ['a one-line question', 'Gas plants take in | Carbon dioxide', 1, 'error', /Write each question as a block/],
    ['an answer with no question', 'A: Carbon dioxide', 1, 'error', /has no Q: line above it/],
  ];
  it.each(cases)('%s', (_name, block, line, level, text) => {
    const found = problems(block);
    expect(found.some(([l, lv, t]) => l === line && lv === level && text.test(String(t))), JSON.stringify(found)).toBe(true);
  });

  it("doesn't ask a Yes/No question for a Fill line: it is to become True/False, which has none", () => {
    const found = problems('Q: Is the Sun a star\nA: Yes');
    expect(found.map(([, , t]) => t)).toEqual([expect.stringMatching(/^Yes or No/)]);
  });

  it('tells a number with a unit symbol to put the unit in the question', () => {
    expect(problems('Q: Normal temperature of the human body\nA: 37 °C\nFill: The body is at ___.')).toContainEqual([2, 'error', expect.stringMatching(/Put the unit in the question/)]);
    expect(problems('Q: Area of a square of side 2 m\nA: 4 m²\nFill: Its area is ___.')).toContainEqual([2, 'error', expect.stringMatching(/Put the unit in the question/)]);
  });

  it('a number or a single letter in the question is not a giveaway (x + 4 = 8, Vitamin A)', () => {
    expect(problems('Q: If x + 4 = 8, what is x?\nA: 4\nFill: When x + 4 = 8, x is ___.\nWrong: 2; 8; 12')).toEqual([]);
    expect(problems('Q: Deficiency of which vitamin causes night blindness, a common eye problem\nA: Vitamin A\nFill: Lack of ___ causes night blindness.\nWrong: Vitamin C; Vitamin D; Vitamin K')).toEqual([]);
  });

  it('wrong options may be the kind of an Also answer: "Zero", also "0", with numbers', () => {
    expect(problems('Q: Temperature at which pure water freezes, in degrees Celsius\nA: Zero\nAlso: 0\nFill: Pure water freezes at ___ degrees Celsius.\nWrong: 10; 32; 100')).toEqual([]);
  });

  it('a symbol is fine when an Also line gives a way to type it', () => {
    expect(problems('Q: Square root of 2, written with the root sign\nA: √2\nAlso: sqrt 2\nFill: The square root of 2 is written ___.\nWrong: 2²; 1/2; 2')).toEqual([]);
  });

  it('has no limit on how many questions a topic or chapter has (owner, 25 December 2026)', () => {
    const blocks = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `Q: Question number ${from + i}\nA: Answer ${from + i}\nFill: Sentence ${from + i} with ___ in it.`).join('\n\n');
    const topic = format(`${HEAD}Topic 1: T\n${blocks(45)}`);
    expect(topic.rows).toHaveLength(45);
    expect(topic.issues.filter((x) => /at most|more than/i.test(x.text))).toEqual([]);
    const chapter = format(`${HEAD}${[1, 2, 3, 4].map((t) => `Topic ${t}: T${t}\n${blocks(40, t * 100)}`).join('\n')}`);
    expect(chapter.rows).toHaveLength(160);
    expect(chapter.issues.filter((x) => /at most|more than/i.test(x.text))).toEqual([]);
  });

  it('flags the same question twice in a chapter', () => {
    expect(format(`${HEAD}\n${GOOD}\n\n${GOOD}`).issues.map((x) => [x.line, x.text])).toEqual([[13, 'Same question as line 6. Leave one of them out.']]);
  });

  it('marks each line with its worst problem, for the underline', () => {
    const levels = lineLevels([{ line: 1, level: 'warn', text: 'a' }, { line: 1, level: 'error', text: 'b' }, { line: 2, level: 'warn', text: 'c' }]);
    expect([...levels]).toEqual([[1, 'error'], [2, 'warn']]);
  });
});

describe('which questions have problems', () => {
  it('ties each problem to its question, or to the questions under the detail line it is on', () => {
    const text = `Board: CBSE\nClass: 13\nSubject: Science\nChapter 1: Matter\n\n${GOOD}\n\nQ: Gas plants take in\nA: Carbon dioxide\n\nstray words`;
    const { rows, issues } = format(text);
    const { byRow, general } = problemsByRow(rows, issues);
    expect(byRow.get(0)!.map((x) => x.text)).toEqual(['Class must be from 1 to 12.']); // the Class line is above it
    expect(byRow.get(1)!.map((x) => x.text)).toEqual(['Class must be from 1 to 12.', NO_FILL]);
    expect(general.map((x) => [x.line, x.text])).toEqual([[16, 'Start each question with Q:, and its answer on the next line with A:.']]); // after a blank line
    const under = format(`${HEAD}\nQ: Gas plants take in\nA: Carbon dioxide\nstray words`);
    expect(problemsByRow(under.rows, under.issues).byRow.get(0)!.map((x) => x.text)).toContainEqual(expect.stringMatching(/isn't part of the question/)); // right under it
    const loose = format(`stray words\n${HEAD}\n${GOOD}`);
    expect(problemsByRow(loose.rows, loose.issues).general.map((x) => x.line)).toEqual([1]);
    // a one-line question after a blank line is not part of the good question above it
    const after = format(`${HEAD}\n${GOOD}\n\nWhich gas do plants give out? | Oxygen`);
    expect(problemsByRow(after.rows, after.issues)).toMatchObject({ byRow: new Map(), general: [{ line: 13 }] });
  });
});

describe('"Try an example"', () => {
  it('uses every part, in the one format, with one amber and one red question to show the marks', () => {
    const { rows, issues } = format(EXAMPLE);
    expect(missing(rows)).toEqual({ board: 0, class: 0, subject: 0, chapter: 0, topic: 0, id: 0 });
    expect(issues.map((x) => [x.level, x.text.slice(0, 20)])).toEqual([['warn', NO_FILL.slice(0, 20)], ['error', 'The question must ma'], ['warn', NO_FILL.slice(0, 20)]]);
    expect(rows.length).toBeGreaterThanOrEqual(15);
    for (const line of EXAMPLE.split('\n').filter(Boolean)) {
      expect(line).toMatch(/^(Board|Class|Subject): \S|^(Chapter|Topic) \d+: \S|^(Q|A|Also|Fill|Wrong|Level): \S/);
    }
    expect(rows.some((r) => r.also.length) && rows.some((r) => r.fill) && rows.some((r) => r.wrong_options.length) && rows.some((r) => r.answer === 'True')).toBe(true);
  });
});

describe('details: board, class, subject, chapter, topic', () => {
  const q = (n: number) => `Q: Question ${n}\nA: Answer ${n}\nFill: Sentence ${n} has ___ in it.`;

  it('takes them from lines in any common style and writes names the standard way', () => {
    const { rows, issues } = format(`Board: cbse\nClass: X\nSubject: science\n## Chapter 1 - chemical reactions and equations\n**Topic 1:** chemical equations\n${q(1)}\nTopic 2: types of reactions\n${q(2)}\n${q(3)}`);
    expect(issues).toEqual([]);
    expect(rows.map((r) => [r.chapter_id, r.board, r.class, r.subject, r.chapter, r.topic_id, r.topic, r.question_no])).toEqual([
      ['CBSE10SCI01', 'CBSE', 10, 'Science', 'Chemical Reactions and Equations', 'CBSE10SCI01T01', 'Chemical Equations', 1],
      ['CBSE10SCI01', 'CBSE', 10, 'Science', 'Chemical Reactions and Equations', 'CBSE10SCI01T02', 'Types of Reactions', 1],
      ['CBSE10SCI01', 'CBSE', 10, 'Science', 'Chemical Reactions and Equations', 'CBSE10SCI01T02', 'Types of Reactions', 2],
    ]);
  });

  it('numbers topics by order of appearance unless numbered, and a new chapter clears the topic', () => {
    const rows = format(`${HEAD}Topic: a\n${q(1)}\nTopic: b\n${q(2)}\nTopic 7: c\n${q(3)}\nTopic: a\n${q(4)}\nChapter 2: x\n${q(5)}`).rows;
    expect(rows.map((r) => [r.topic, r.topic_no, r.question_no, r.topic_id])).toEqual([
      ['A', 1, 1, 'CBSE10SCI01T01'], ['B', 2, 1, 'CBSE10SCI01T02'], ['C', 7, 1, 'CBSE10SCI01T07'], ['A', 1, 2, 'CBSE10SCI01T01'], ['', null, 1, null],
    ]);
    expect(rows[4].chapter_id).toBe('CBSE10SCI02');
  });

  it('reads "10.2" in a topic line as topic 2', () => {
    expect(format(`${HEAD}Topic 1.2: Atoms\n${q(1)}`).rows[0].topic_id).toBe('CBSE10SCI01T02');
  });

  it('gives no ID until board, class, subject and chapter number are all known', () => {
    expect(format(`Chapter 1: Matter\nTopic 1: Atoms\n${q(1)}`).rows[0]).toMatchObject({ chapter_id: null, topic_id: null, chapter_no: 1, topic_no: 1 });
    const noNumber = format(`Board: CBSE\nClass: 10\nSubject: Science\nChapter: Matter\n${q(1)}`);
    expect(noNumber.rows[0].chapter_id).toBeNull();
    expect(noNumber.issues).toEqual([{ line: 4, level: 'warn', text: 'Add the chapter number, for example "3: Acids". It is part of the chapter ID.' }]);
  });

  it('takes the level from each question, not from a Difficulty line', () => {
    const { rows, issues } = format(`${q(1)}\nLevel: Hard\nDifficulty: medium\n${q(2)}`);
    expect(rows.map((r) => r.difficulty)).toEqual(['hard', null]);
    expect(issues.map((x) => [x.line, x.text])).toEqual([[5, 'Write the level under each question, as Level: easy (or medium, or hard).']]);
  });

  it('flags a wrong class, board or subject as an error, and its questions get no chapter ID', () => {
    const { rows, issues } = format(`Board: cbsc\nClass: 13\nSubject: chemsitry\nChapter 1: x\n${q(1)}`);
    expect(issues.map((x) => [x.line, x.level, x.text])).toEqual([
      [1, 'error', 'Did you mean CBSE?'],
      [2, 'error', 'Class must be from 1 to 12.'],
      [3, 'error', 'Did you mean Chemistry?'],
    ]);
    expect(rows[0]).toMatchObject({ class: null, chapter_id: null });
  });

  it('warns about ICSE in class 11, two names for one chapter number, unused details and empty topics', () => {
    const { issues } = format([
      'Board: ICSE', 'Class: 11', 'Subject: Physics', 'Chapter 1: Units', q(1),
      'Chapter 1: Motion', q(2),
      'Topic 1: Empty', 'Topic 2: Full', q(3),
      'Class: 9', 'Class: 11', q(4),
    ].join('\n'));
    expect(issues.map((x) => [x.line, x.text])).toEqual([
      [1, 'ICSE ends at class 10. Classes 11 and 12 are ISC.'],
      [8, 'Chapter ID ICSE11PHY01 is already "Units" (line 4). Check the chapter number.'],
      [12, 'No questions under this topic.'],
      [17, 'Not used: Class is set again on line 18 before any question.'],
    ]);
  });

  it('does not mistake questions for detail lines', () => {
    const { rows } = format('Q: Class of compounds that turn litmus red\nA: Acids\nQ: Topic sentence of a paragraph is usually the\nA: First sentence');
    expect(rows.map((r) => [r.question, r.answer])).toEqual([['Class of compounds that turn litmus red', 'Acids'], ['Topic sentence of a paragraph is usually the', 'First sentence']]);
  });

  it('counts questions missing a detail', () => {
    const { rows } = format(`Class: 10\n${q(1)}\nTopic: T\n${q(2)}`);
    expect(missing(rows)).toEqual({ board: 2, class: 0, subject: 2, chapter: 2, topic: 1, id: 2 });
  });
});

describe('output for the database', () => {
  const { rows } = format(EXAMPLE);

  it('has one flat record per question, with null for missing values', () => {
    expect(toRecord(rows.find((r) => r.answer === 'Decomposition reaction')!)).toEqual({
      chapter_id: 'CBSE10SCI01', topic_id: 'CBSE10SCI01T02', board: 'CBSE', class: 10, subject: 'Science', chapter_no: 1,
      chapter: 'Chemical Reactions and Equations', topic_no: 2, topic: 'Types of Chemical Reactions', question_no: 1,
      question: 'Reaction in which a single reactant breaks down into simpler products', answer: 'Decomposition reaction', also: ['Decomposition'],
      fill: 'A reaction in which a single reactant breaks down into simpler products is called a ___.',
      wrong_options: ['Combination reaction', 'Displacement reaction', 'Neutralisation reaction'], difficulty: 'easy',
    });
    expect(JSON.parse(toJSON(rows))).toHaveLength(rows.length);
  });

  it('writes CSV with proper quoting and no byte-order mark', () => {
    const csv = toCSV(format('Q: He said "hi", then left\nA: Hi, there').rows);
    expect(csv.charCodeAt(0)).not.toBe(0xfeff);
    expect(csv.split('\n')[0]).toBe('chapter_id,topic_id,board,class,subject,chapter_no,chapter,topic_no,topic,question_no,question,answer,also,fill,wrong_options,difficulty');
    expect(csv.split('\n')[1]).toBe(',,,,,,,,,1,"He said ""hi"", then left","Hi, there",,,,');
  });

  it('writes rows back in the one format, which reads back into the same rows ("Fix it")', () => {
    const strip = (rs: typeof rows) => rs.map(({ line: _l, end: _e, under: _u, ...r }) => r);
    const text = asText(rows);
    expect(strip(format(text).rows)).toEqual(strip(rows));
    expect(text.split('\n').slice(0, 7)).toEqual(['Board: CBSE', 'Class: 10', 'Subject: Science', 'Chapter 1: Chemical Reactions and Equations', 'Topic 1: Chemical Equations', '', 'Q: Law which says that mass can neither be created nor destroyed in a chemical reaction']);
    // one question on its own, and a question with no topic after one with a topic
    expect(strip(format(asText([rows[3]])).rows)).toEqual(strip([{ ...rows[3], question_no: 1 }]));
    const mixed = format(`${HEAD}Topic 1: Atoms\n${GOOD}\nChapter 2: Molecules\nQ: Smallest particle of a compound\nA: Molecule`).rows;
    expect(strip(format(asText(mixed)).rows)).toEqual(strip(mixed));
    expect(blockOf(rows[2]).split('\n').map((l) => l.split(':')[0])).toEqual(['Q', 'A', 'Also', 'Fill', 'Wrong', 'Level']);
  });

  it('writes a spreadsheet copy with the same columns', () => {
    const lines = toTSV(rows).split('\n');
    expect(lines).toHaveLength(rows.length + 1);
    expect(lines[1].split('\t')).toHaveLength(16);
  });

  it('names files after the chapter ID', () => {
    expect(baseName(rows)).toBe('CBSE10SCI01-chemical-reactions-and-equations');
    expect(baseName(format('Subject: Physics\nQ: q1\nA: a1').rows)).toBe('physics-questions');
    expect(baseName([])).toBe('questions');
  });
});

describe('letting people finish writing before flagging', () => {
  // 1 bad class; the question at 3 has no answer yet; 7 isn't part of anything
  const text = 'Class: 13\n\nQ: What is H2O\n\nTopic 1: Water\n\nmore words';
  const { rows, issues } = format(text);
  const lines = (xs: typeof issues) => xs.map((x) => x.line);

  it('shows everything when nobody is typing', () => {
    expect(lines(visibleIssues(issues, {}, rows))).toEqual([1, 3, 7]);
    expect(issues.find((x) => x.line === 3)!.text).toBe(NO_ANSWER);
  });

  it('holds back the line being typed, and what a question is missing while the cursor is in it or just below', () => {
    expect(lines(visibleIssues(issues, { caret: 7 }, rows))).toEqual([1, 3]);
    expect(lines(visibleIssues(issues, { caret: 4 }, rows))).toEqual([1, 7]);
    expect(lines(visibleIssues(issues, { caret: 6 }, rows))).toEqual([1, 3, 7]);
  });

  it('holds back the line a detail box is writing while it is typed in', () => {
    expect(lines(visibleIssues(issues, { line: 1 }, rows))).toEqual([3, 7]);
  });
});

describe('capitalising names', () => {
  it('capitalises each word, keeps joining words small, and leaves acronyms, formulas and other scripts alone', () => {
    expect(titleCase('chemical reactions and equations')).toBe('Chemical Reactions and Equations');
    expect(titleCase('the french revolution')).toBe('The French Revolution');
    expect(titleCase('light: reflection and refraction')).toBe('Light: Reflection and Refraction');
    expect(titleCase('light – the nature of light')).toBe('Light – The Nature of Light');
    expect(titleCase('acid-base indicators')).toBe('Acid-Base Indicators');
    expect(titleCase('newton’s laws of motion')).toBe('Newton’s Laws of Motion');
    expect(titleCase('the pH scale and DNA')).toBe('The pH Scale and DNA');
    expect(titleCase('co2 in the air')).toBe('co2 in the Air');
    expect(titleCase('part ii: x-rays')).toBe('Part II: X-Rays');
    expect(titleCase('रासायनिक अभिक्रियाएँ')).toBe('रासायनिक अभिक्रियाएँ');
  });
});

describe('boards', () => {
  it('knows the national boards and their other names', () => {
    expect(['cbse', 'CBSE board', 'NCERT', 'Central Board of Secondary Education'].map((b) => checkBoard(b))).toEqual(Array(4).fill({ name: 'CBSE', code: 'CBSE' }));
    expect(checkBoard('cisce')).toEqual({ name: 'ICSE', code: 'ICSE' });
    expect(checkBoard('a levels')).toEqual({ name: 'Cambridge', code: 'CAIE' });
  });

  it('knows state boards by state or by the board’s own name', () => {
    for (const b of ['Maharashtra', 'maharashtra state board', 'MSBSHSE', 'State Board (Maharashtra)']) expect(checkBoard(b)).toEqual({ name: 'Maharashtra State Board', code: 'MH' });
    expect(checkBoard('UP Board')).toEqual({ name: 'Uttar Pradesh State Board', code: 'UP' });
    expect(checkBoard('Jammu & Kashmir')).toEqual({ name: 'Jammu and Kashmir State Board', code: 'JK' });
    expect(checkBoard('samacheer kalvi').code).toBe('TN');
  });

  it('knows a state\'s board written its own way, and its open school, madrasa and Sanskrit boards', () => {
    for (const b of ['Bihar School Examination Board', 'UP Board of High School & Intermediate Education', 'Kerala Board of Public Examination', 'Karnataka Pre-University Board', 'Kerala syllabus']) {
      expect(checkBoard(b).problem, b).toBeUndefined();
    }
    expect(checkBoard('Bihar madrasa board')).toEqual({ name: 'Bihar State Madrasa Education Board', code: 'BSMEB' });
    expect(checkBoard('UP Sanskrit board').code).toBe('UPSSP');
    expect(checkBoard('MP open school').code).toBe('MPSOS');
    expect(checkBoard('Edexcel IGCSE')).toEqual({ name: 'Edexcel', code: 'EDEX' });
  });

  it('refuses anything not on the list, with a message: typos, schools, made-up boards, a bare "state board"', () => {
    expect(checkBoard('cbsc').problem).toEqual({ level: 'error', text: 'Did you mean CBSE?' });
    expect(checkBoard('maharastra').problem?.text).toBe('Did you mean Maharashtra State Board?');
    expect(checkBoard('State board').problem).toEqual({ level: 'error', text: 'Which state? For example: Maharashtra State Board.' });
    expect(checkBoard('Sikkim').problem?.text).toBe('Sikkim has no school board of its own. Write the board the school follows, such as CBSE.');
    for (const b of ['Delhi Public School', 'Assam Rifles Public School', 'Indian Baccalaureate', 'Kendriya Vidyalaya', 'Xavier Board of Studies']) {
      expect(checkBoard(b), b).toMatchObject({ code: null, problem: { level: 'error', text: `"${b}" isn't a board on this site's list. Write the board the textbook is for, such as CBSE, ICSE or Maharashtra State Board. The guide lists them all.` } });
    }
    expect(checkBoard('').problem).toBeUndefined();
  });

  it('has unique codes and names', () => {
    const codes = ALL_BOARDS.map((b) => b.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes.every((c) => /^[A-Z]{2,5}$/.test(c))).toBe(true);
    const names = ALL_BOARDS.flatMap((b) => [b.name.toLowerCase(), ...b.also]);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    for (const b of ALL_BOARDS) expect(checkBoard(b.name), b.name).toEqual({ name: b.name, code: b.code });
  });
});

describe('classes', () => {
  it('reads numbers, ordinals, labels and Roman numerals', () => {
    expect(['10', '10th', '10 th', 'Class 10', 'X', 'x', 'Std. 8', 'Grade: 7', 'XII', 'i'].map((c) => checkClass(c).value)).toEqual([10, 10, 10, 10, 10, 10, 8, 7, 12, 1]);
  });

  it('rejects anything outside 1 to 12', () => {
    for (const c of ['0', '13', 'nursery', '11-12', '10.5']) expect(checkClass(c).problem?.level, c).toBe('error');
    expect(checkClass('')).toEqual({ value: null });
  });
});

describe('subjects', () => {
  it('knows subjects and short names, and gives each a unique three-letter code', () => {
    expect(checkSubject('maths')).toEqual({ name: 'Mathematics', code: 'MAT' });
    expect(checkSubject('Chem')).toEqual({ name: 'Chemistry', code: 'CHE' });
    expect(checkSubject('history & civics')).toEqual({ name: 'History & Civics', code: 'HCV' });
    const codes = SUBJECTS.map((s) => s.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes.every((c) => /^[A-Z]{3}$/.test(c))).toBe(true);
  });

  it('refuses a subject not on the list, suggesting the one meant', () => {
    expect(checkSubject('Phisics').problem).toEqual({ level: 'error', text: 'Did you mean Physics?' });
    expect(checkSubject('Artificial Inteligence').problem?.text).toBe('Did you mean Artificial Intelligence?');
    for (const x of ['Astronomy', 'Biochemistry', 'Science (Physics)']) {
      expect(checkSubject(x), x).toMatchObject({ code: null, problem: { level: 'error', text: `"${x}" isn't a subject on this site's list. Write the textbook's subject, such as Science or Mathematics. The guide lists them all.` } });
    }
    expect(checkSubject('हिंदी')).toEqual({ name: 'Hindi', code: 'HIN' });
    expect(checkSubject('Hindi Course B').code).toBe('HIN');
    expect(checkSubject('Kathak').code).toBe('DAN');
    const names = SUBJECTS.flatMap((x) => [x.name.toLowerCase(), ...x.also]);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });
});

describe('chapters, topics and IDs', () => {
  it('reads a number and a name in any common style', () => {
    expect(['10: Light', 'Chapter 10 - Light', '10. Light', 'Ch. 10 Light', 'Light', '10'].map((c) => parseNumbered(c, 'chapter'))).toEqual([
      { no: 10, name: 'Light' }, { no: 10, name: 'Light' }, { no: 10, name: 'Light' }, { no: 10, name: 'Light' }, { no: null, name: 'Light' }, { no: 10, name: '' },
    ]);
    expect(parseNumbered('10.3 Lenses', 'topic')).toEqual({ no: 3, name: 'Lenses' });
    expect(parseNumbered('10.3 Lenses', 'chapter').no).toBe(10);
  });

  it('builds short IDs that sort by board, class, subject and chapter', () => {
    expect(chapterId('CBSE', 11, 'CHE', 1)).toBe('CBSE11CHE01');
    expect(chapterId('MH', 9, 'SCI', 12)).toBe('MH09SCI12');
    expect(chapterId('CBSE', null, 'CHE', 1)).toBeNull();
    const ids = [chapterId('CBSE', 9, 'SCI', 2), chapterId('CBSE', 10, 'SCI', 1), chapterId('CBSE', 9, 'SCI', 10)];
    expect([...ids].sort()).toEqual([chapterId('CBSE', 9, 'SCI', 2), chapterId('CBSE', 9, 'SCI', 10), chapterId('CBSE', 10, 'SCI', 1)]);
  });

  it('recognises detail lines but not sentences', () => {
    expect(readMeta('**Class:** 10')).toEqual({ key: 'class', value: '10' });
    expect(readMeta('## Topic 2 - Indicators')).toEqual({ key: 'topic', value: '2 - Indicators' });
    expect(readMeta('Ch. 3: Acids')).toEqual({ key: 'chapter', value: '3: Acids' });
    expect(readMeta('Class XI')).toEqual({ key: 'class', value: 'XI' });
    expect(readMeta('Board: Computer ')).toEqual({ key: 'board', value: 'Computer ' }); // spaces kept while typing
    for (const s of ['Class of compounds', 'Chapters are long', 'Topic', 'Board games | fun', 'Section of a cell']) expect(readMeta(s), s).toBeNull();
  });
});

describe('the four boxes and the text', () => {
  it('writes each box as a line at the top, in a fixed order, and reads it back exactly as typed', () => {
    let t = '';
    t = writeDetail(t, 'chapter', '1: Matter');
    t = writeDetail(t, 'board', 'CBSE');
    t = writeDetail(t, 'subject', 'Computer ');
    t = writeDetail(t, 'class', '10');
    expect(t).toBe('Board: CBSE\nClass: 10\nSubject: Computer \nChapter 1: Matter\n');
    expect(readDetails(t)).toEqual({ board: 'CBSE', class: '10', subject: 'Computer ', chapter: '1: Matter' });
  });

  it('round-trips every keystroke of every box', () => {
    const typed = { board: 'Maharashtra State Board', class: 'XI', subject: 'Political Science', chapter: '12: Rights, Duties - and More?' };
    for (const [k, word] of Object.entries(typed) as [keyof typeof typed, string][]) {
      let t = 'Topic 1: Start\nq1 | a1';
      for (let i = 1; i <= word.length; i++) {
        t = writeDetail(t, k, word.slice(0, i));
        expect(readDetails(t)[k], `${k} "${word.slice(0, i)}"`).toBe(word.slice(0, i).trim() ? word.slice(0, i) : '');
      }
      expect(t.endsWith('Topic 1: Start\nq1 | a1')).toBe(true);
    }
  });

  it('edits the existing line, removes it when emptied, and leaves later chapters alone', () => {
    const t = 'Class 9\nChapter 1: A\nq1 | a1\nChapter 2: B\nq2 | b';
    expect(writeDetail(t, 'class', '10')).toBe('Class: 10\nChapter 1: A\nq1 | a1\nChapter 2: B\nq2 | b');
    expect(writeDetail(t, 'chapter', '')).toBe('Class 9\nq1 | a1\nChapter 2: B\nq2 | b');
    expect(writeDetail(t, 'board', 'ICSE')).toBe(`Board: ICSE\n${t}`);
    expect(readDetails('q1 | a1\nChapter 2: B').chapter).toBe('');
  });

  it('keeps bars, tabs and line breaks out of a box', () => {
    expect(writeDetail('', 'subject', 'Maths | Physics\tand\nmore')).toBe('Subject: Maths Physics and more\n');
  });

  it('warns under a box as soon as something is wrong, and tidies the value when leaving it', () => {
    expect(checkDetail('class', '15')?.level).toBe('error');
    expect(checkDetail('chapter', 'Light')?.text).toContain('chapter number');
    expect(checkDetail('board', 'cbse')).toBeUndefined();
    expect(standardDetail('board', 'cbse')).toBe('CBSE');
    expect(standardDetail('class', 'xi')).toBe('11');
    expect(standardDetail('class', 'fifteen')).toBe('fifteen');
    expect(standardDetail('subject', 'maths')).toBe('Mathematics');
    expect(standardDetail('chapter', 'chapter 3 - acids, bases and salts')).toBe('3: Acids, Bases and Salts');
    expect(detailsId({ board: 'cbse', class: '11th', subject: 'chem', chapter: '1: Some basic concepts' })).toBe('CBSE11CHE01');
    expect(detailsId({ board: 'cbse', class: '11th', subject: 'chem', chapter: 'Some basic concepts' })).toBeNull();
  });
});

describe('the question bank (behind the HoD desk)', () => {
  const at = '2026-10-09T10:00:00.000Z';

  it('approves, sends back with a reason, and moves back to waiting, on the page\'s copy', () => {
    const bank: Bank = {
      batches: [{ id: 'B20261009-01', at }],
      questions: format(EXAMPLE).rows.map((r, i) => ({ ...r, id: `q${i}`, batch: 'B20261009-01', status: 'pending', note: '', reviewedAt: null })),
    };
    const [a, b, c] = bank.questions.map((q) => q.id);
    let next = setStatus(bank, [a, b], 'approved', 'ignored', at);
    next = setStatus(next, [c], 'rejected', '  Answer should be Rusting  ', at);
    expect(counts(next)).toEqual({ pending: bank.questions.length - 3, approved: 2, rejected: 1 });
    expect(next.questions.find((q) => q.id === a)).toMatchObject({ status: 'approved', note: '', reviewedAt: at });
    expect(next.questions.find((q) => q.id === c)).toMatchObject({ status: 'rejected', note: 'Answer should be Rusting' });
    const back = setStatus(next, [c], 'pending', '', at);
    expect(back.questions.find((q) => q.id === c)).toMatchObject({ status: 'pending', note: '', reviewedAt: null });
    expect(bank.questions.every((q) => q.status === 'pending')).toBe(true); // the original is untouched (so undo works)
  });
});

describe('what a pasted chatbot reply needs', () => {
  const head = 'Board: CBSE\nClass: 7\nSubject: Science\nChapter 4: Heat\nTopic 1: Hot and Cold\n\n';
  const good = 'Q: Instrument that measures temperature\nA: Thermometer\nFill: A ___ measures how hot something is.\nWrong: Barometer; Ammeter; Hygrometer\nLevel: easy';
  const texts = (t: string) => format(t).issues.map((x) => x.text);

  it("leaves out the chatbot's own sentences around its code block, and still reads what is in it", () => {
    const reply = `Here are your questions for the chapter:\n\n\`\`\`\n${head}${good}\n\`\`\`\n\nI wrote these from general knowledge, so please check them before using them.`;
    const { rows, issues } = format(reply);
    expect(issues).toEqual([]);
    expect(rows.map((r) => r.answer)).toEqual(['Thermometer']);
  });

  it('without a code block, a stray sentence is still a problem', () => {
    expect(texts(`${head}${good}\n\nI wrote these from general knowledge.`)).toEqual(['Start each question with Q:, and its answer on the next line with A:.']);
  });

  it('catches Yes, No, True and False with a full stop after them', () => {
    expect(texts(`${head}Q: Does heat flow from hot to cold\nA: Yes.\nLevel: easy`)).toContain('Yes or No can\'t be an answer. Write a statement after Q: and "A: True" or "A: False".');
    expect(texts(`${head}Q: Heat flows from hot to cold\nA: True.\nLevel: easy`)).toContain('Write the answer as True, with nothing after it.');
  });

  it('catches "(True/False)" anywhere in a question', () => {
    expect(texts(`${head}Q: Heat flows from hot to cold (True/False)\nA: True\nLevel: easy`)).toEqual(['Write only the statement after Q:. "A: True" or "A: False" says the rest.']);
  });

  it('finds a repeated question the way the database does: a ? or a full stop at the end, or extra spaces, make no difference', () => {
    const again = good.replace('temperature', 'temperature?').replace('Instrument that', 'Instrument  that');
    expect(texts(`${head}${good}\n\n${again}`)).toEqual(['Same question as line 7. Leave one of them out.']);
  });

  it('says to use ";" when the wrong options are separated by commas', () => {
    expect(texts(`${head}${good.replace('Barometer; Ammeter; Hygrometer', 'Barometer, Ammeter, Hygrometer')}`)).toEqual(['Separate the wrong options with ";", not commas.']);
  });

  it('says the labels must be in English when they are written in Hindi', () => {
    expect(texts(`${head}प्रश्न: तापमान मापने का यंत्र\nउत्तर: थर्मामीटर`)[0]).toMatch(/^Write the labels in English/);
  });
});

describe('a question that needs a picture', () => {
  it('is caught when it says "look at the figure" or names a labelled part', () => {
    const head = 'Board: CBSE\nClass: 7\nSubject: Science\nChapter 4: Heat\nTopic 1: Hot and Cold\n\n';
    const rest = '\nA: Bulb\nFill: The ___ of a thermometer holds the mercury.\nWrong: Stem; Cap; Scale\nLevel: easy';
    for (const q of ['Look at the figure and name the bulb', 'Name the part labelled A in a thermometer', 'According to the table, name the hottest place']) {
      expect(format(`${head}Q: ${q}${rest}`).issues.map((x) => x.text), q).toContain("The question can't use a figure, diagram, map, table or passage: the games show only text.");
    }
  });
});

describe('an Also line that only repeats the answer', () => {
  it('is left out quietly instead of stopping a good question: "s" for "(s)", "The Himalayas" for "Himalayas", a second "cpu"', () => {
    const head = 'Board: CBSE\nClass: 10\nSubject: Science\nChapter 1: Chemical Reactions and Equations\nTopic 1: Chemical Equations\n\n';
    const { rows, issues } = format(`${head}Q: Symbol indicating that a substance is in solid state\nA: (s)\nAlso: s\nFill: The symbol ___ indicates that a substance is in solid state.\nWrong: (l); (g); (aq)\nLevel: easy\n\n`
      + 'Q: Highest mountain range in the world\nA: Himalayas\nAlso: The Himalayas\nFill: Mount Everest is in the ___ range.\nWrong: Andes; Alps; Rockies\nLevel: easy\n\n'
      + 'Q: Brain of the computer\nA: Central Processing Unit\nAlso: CPU\nAlso: cpu\nFill: The part that does a computer\'s thinking is the ___.\nWrong: Hard disk; Monitor; Keyboard\nLevel: easy');
    expect(issues).toEqual([]);
    expect(rows.map((r) => r.also)).toEqual([[], [], ['CPU']]);
  });
});

describe('fixes from the review', () => {
  const head = 'Board: CBSE\nClass: 10\nSubject: Science\nChapter 1: Chemical Reactions and Equations\n';
  const q = 'Q: Gas given off when zinc reacts with dilute sulphuric acid\nA: Hydrogen\nFill: Zinc reacts with dilute acid to give off ___ gas.\nWrong: Oxygen; Chlorine; Nitrogen\nLevel: easy';

  it('refuses a long dash in a topic name', () => {
    const { issues } = format(`${head}Topic 2: Euclid — Division Lemma\n\n${q}`);
    expect(issues.map((x) => x.text)).toContain('No long dashes in a topic name: use a colon or a comma.');
  });

  it('finds a repeated question that differs only by an invisible character', () => {
    const { issues } = format(`${head}Topic 1: Chemical Equations\n\n${q}\n\n${q.replace('Gas given', 'Gas​ given')}`);
    expect(issues.map((x) => x.text)).toEqual(['Same question as line 7. Leave one of them out.']);
  });

  it('downloads a CSV whose cells a spreadsheet reads as text, never as a formula', () => {
    const { rows } = format(`${head}Topic 1: Chemical Equations\n\nQ: =HYPERLINK("http://x","y")\nA: -5\nFill: The value here is ___ for sure.\nWrong: 5; 4; 3\nLevel: easy`);
    const csv = toCSV(rows);
    expect(csv).toContain(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(csv).toContain(",'-5,");
    expect(csv).not.toMatch(/,=|,\+|,@/);
  });
});

describe('fixes from the second review', () => {
  const head = 'Board: CBSE\nClass: 10\nSubject: Science\nChapter 1: Chemical Reactions and Equations\nTopic 1: Chemical Equations\n\n';
  const rest = '\nFill: Zinc reacts with dilute acid to give off ___ gas.\nWrong: Oxygen; Chlorine; Nitrogen\nLevel: easy';
  const texts = (t: string) => format(t).issues.map((x) => x.text);

  it('reads "Q1:", "Q 2." and "Q3)" as Q: labels', () => {
    for (const label of ['Q1:', 'Q 2.', 'Q3)']) {
      const { rows, issues } = format(`${head}${label} Gas given off when zinc reacts with dilute acid\nA: Hydrogen${rest}`);
      expect(issues, label).toEqual([]);
      expect(rows[0].question).toBe('Gas given off when zinc reacts with dilute acid');
    }
  });

  it('reads Markdown-escaped underscores as the blank', () => {
    const { rows, issues } = format(`${head}Q: Gas given off when zinc reacts with dilute acid\nA: Hydrogen${rest.replace('___', '\\_\\_\\_')}`);
    expect(issues).toEqual([]);
    expect(rows[0].fill).toBe('Zinc reacts with dilute acid to give off ___ gas.');
  });

  it('reads "Level: Medium." and "Level: medium (understanding)" as medium', () => {
    for (const lv of ['Medium.', 'medium (understanding)']) {
      const { rows, issues } = format(`${head}Q: Gas given off when zinc reacts with dilute acid\nA: Hydrogen${rest.replace('Level: easy', `Level: ${lv}`)}`);
      expect(issues, lv).toEqual([]);
      expect(rows[0].difficulty).toBe('medium');
    }
  });

  it('says to move the answer when it is written on the Q: line', () => {
    expect(texts(`${head}Q: Gas given off when zinc reacts with dilute acid? A: Hydrogen${rest}`)).toEqual(['The answer is on the Q: line. Put "A:" and the answer on a line of its own, under the question.']);
  });

  it('gives a number with a unit one error (move the unit), not a second one about the options', () => {
    expect(texts(`${head}Q: Normal body temperature\nA: 37 °C\nFill: Normal body temperature is about ___ for a healthy person.\nWrong: 35; 39; 40\nLevel: easy`).filter((t) => /same kind/.test(t))).toEqual([]);
  });

  it('does not read a line starting "Subject-verb" as a Subject line', () => {
    const { rows } = format(`${head}Q: Gas given off when zinc reacts with dilute acid\nA: Hydrogen${rest}\n\nSubject-verb agreement is a stray note\n\nQ: Lightest gas of all\nA: Hydrogen${rest.replace('Zinc reacts with dilute acid to give off ___ gas.', 'The lightest gas of all is ___ here.')}`);
    expect(rows.map((r) => r.subject)).toEqual(['Science', 'Science']);
  });

  it('counts only the Also lines that count towards the limit of 5', () => {
    const also = ['Hydrogen gas', 'H2', 'H₂', 'Dihydrogen', 'Protium', 'hydrogen'].map((x) => `Also: ${x}`).join('\n');
    expect(texts(`${head}Q: Gas given off when zinc reacts with dilute acid\nA: Hydrogen\n${also}${rest}`).filter((t) => /At most 5/.test(t))).toEqual([]);
  });

  it('allows "the passage of time"', () => {
    expect(texts(`${head}Q: Change that happens with the passage of time in iron left in moist air\nA: Rusting${rest.replace('Zinc reacts with dilute acid to give off ___ gas.', 'Iron left in moist air slowly undergoes ___ over months.')}`)).toEqual([]);
  });
});

describe('what the page is unsure of goes to the HoD, without stopping the question', () => {
  const head = 'Board: CBSE\nClass: 7\nSubject: Science\nChapter 4: Heat\nTopic 1: Hot and Cold\n\n';
  const block = (q: string, a: string, wrong = 'Mumbai; Chennai; Delhi', fill = 'The answer to this one is ___ here.') => `${head}Q: ${q}\nA: ${a}\nFill: ${fill}\nWrong: ${wrong}\nLevel: easy`;
  const read = (t: string) => { const { rows, issues } = format(t); return { issues: issues.map((x) => x.text), doubts: doubts(rows[0]) }; };

  it('two answers joined by "or" or a slash', () => {
    for (const a of ['Kolkata or Calcutta', 'Kolkata/Calcutta']) {
      const r = read(block('Capital of West Bengal', a));
      expect(r.issues, a).toEqual([]);
      expect(r.doubts[0], a).toMatch(/looks like two answers in one\. If both are right, keep one on the A: line and put the other on an Also: line/);
    }
    expect(read(block('Speed is measured in', 'km/h', '1/2; m/s; kg/m')).doubts).toEqual([]);
    // a unit written out is one answer
    expect(read(block('Speed of sound in air, in metre per second', '343 metre/second', '300 metre/second; 400 metre/second; 500 metre/second')).doubts).toEqual([]);
    expect(read(block('Unit of power, in base units', 'Joule/second', 'Joule; Newton; Pascal')).doubts).toEqual([]);
  });

  it('"in the map" is flagged, while "look at the figure" is still refused', () => {
    const map = read(block('Ratio of a distance in the map to the real distance', 'Scale', 'Legend; Grid; Key'));
    expect(map.issues).toEqual([]);
    expect(map.doubts[0]).toMatch(/"in the map"/);
    // a book on the table is physics, not a table of data
    expect(read(block('A book lies on the table. Which force balances its weight?', 'Normal force', 'Friction; Tension; Gravity')).doubts).toEqual([]);
    expect(read(block('The value in the table for copper', 'Conductor', 'Insulator; Semiconductor; Resistor')).doubts[0]).toMatch(/"in the table"/);
    expect(read(block('Look at the figure and name the bulb', 'Bulb', 'Stem; Cap; Scale')).issues[0]).toMatch(/can't use a figure/);
  });

  it('operator answers: = and != are different, so != can be a wrong option for =', () => {
    const r = read(block('Symbol used to assign a value to a variable', '=', '==; !=; <=', 'Python uses the symbol ___ for assignment.'));
    expect(r.issues).toEqual([]);
  });

  it('a full stop on only some of the answer and options', () => {
    expect(read(block('Lightest gas', 'Hydrogen.', 'Oxygen; Nitrogen; Helium')).doubts[0]).toMatch(/Some choices end with a full stop \("Hydrogen\."\) and others don't/);
    expect(read(block('Lightest gas', 'Hydrogen', 'Oxygen; Nitrogen; Helium')).doubts).toEqual([]);
  });

  it('a wrong option that contains the answer', () => {
    const r = read(block('Lightest gas', 'Hydrogen', 'Hydrogen gas; Nitrogen; Helium'));
    expect(r.issues).toEqual([]);
    expect(r.doubts).toEqual(['The wrong option "Hydrogen gas" has the answer "Hydrogen" inside it, so it may count as right too. Check that it is really wrong, or change it.']);
  });

  it('an answer that repeats a word next to the ___ (it doesn\'t fit the gap)', () => {
    const doubled = read(block('Force when the distance is doubled', 'Becomes one-fourth', 'Twice; Half; Four times', 'The electrostatic force becomes ___ of its original value.'));
    expect(doubled.issues).toEqual([]);
    expect(doubled.doubts).toEqual(['With the answer in the gap, the Fill sentence reads "The electrostatic force becomes Becomes one-fourth of its original value.", so "becomes" comes twice. Take "becomes" out of the answer or out of the sentence.']);
    expect(read(block('Equivalent resistance in series', 'Sum of resistances', 'Product; Difference; Reciprocal sum', 'Equivalent resistance in series is the ___ of individual resistances.')).doubts[0])
      .toMatch(/so "resistances" comes twice/);
    // a phrase after the gap that the answer ends with is named whole; small words alone ("of") never are
    expect(read(block('Slow damage of iron in moist air', 'Rusting of iron', 'Melting; Burning; Plating', 'The slow damage of iron in moist air is called ___ of iron.')).doubts)
      .toContain('With the answer in the gap, the Fill sentence reads "The slow damage of iron in moist air is called Rusting of iron of iron.", so "of iron" comes twice. Take "of iron" out of the answer or out of the sentence.');
    expect(read(block('Process by which green plants make food', 'Photo synthesis of food', 'Respiration; Transpiration; Digestion', 'Green plants make their food by ___ of sunlight.')).doubts.filter((d) => d.includes('comes twice'))).toEqual([]);
    expect(read(block('The river Delhi stands on', 'The Yamuna', 'The Ganga; The Godavari; The Kaveri', 'Delhi stands on the ___.')).doubts[0]).toMatch(/so "the" comes twice/);
    // the fixed ones, and answers that only share a word with the sentence further away, read cleanly
    expect(read(block('Force when the distance is doubled', 'One-fourth', 'Twice; Half; Four times', 'The electrostatic force becomes ___ of its original value.')).doubts).toEqual([]);
    expect(read(block('Rate of flow of charge', 'Electric current', 'Electric potential; Resistance; Conductance', 'The rate of flow of electric charge is called ___.')).doubts).toEqual([]);
  });

  it('a one-word answer that repeats the word after the ___', () => {
    expect(read(block('Force on a charge', 'Electrostatic force', 'Gravity; Friction; Tension', 'A charge feels an ___ force.')).doubts[0]).toMatch(/so "force" comes twice/);
    expect(read(block('Force on a charge', 'Force', 'Mass; Speed; Heat', 'Every push or pull is a ___ acting on a body.')).doubts).toEqual([]);
  });

  it('an answer that stands out among the options: much longer, or written another way', () => {
    expect(read(block('Force when the distance is doubled', 'It becomes one quarter', 'Twice; Half; Four times', 'When the distance is doubled the force is ___ as large.')).doubts)
      .toContain('The answer "It becomes one quarter" is much longer than every wrong option. In multiple choice the longest choice is easy to guess, so make them about the same length.');
    // a wrong option is the odd one out: it is only easy to rule out, and the note names the letter x in words
    expect(read(block('Charge on an electron in coulombs', '-1.6 × 10^-19', '+1.6 × 10^-19; -1.6 × 10^-18; +1.6 x 10^-18', 'The charge on an electron is ___ C.')).doubts)
      .toEqual(['The wrong option "+1.6 x 10^-18" uses the letter "x", while the answer and the other options use the times sign "×". In multiple choice it is easy to rule out, so write them all the same way.']);
    // the answer is the odd one out: that gives it away
    expect(read(block('Charge on an electron in coulombs', '-1.6 × 10^-19', '+1.6 x 10^-19; -1.6 x 10^-18; +1.6 * 10^-18', 'The charge on an electron is ___ C.')).doubts)
      .toEqual(['The answer "-1.6 × 10^-19" uses the times sign "×", but the wrong options use the letter "x" and a star "*". In multiple choice the one that looks different is easy to pick, so write them all the same way.']);
    expect(read(block('Area of a square of side 3 m', '9 m²', '6 m^2; 12 m^2; 3 m^2', 'A square of side 3 m has an area of ___.')).doubts[0])
      .toMatch(/^The answer "9 m²" uses a raised power \("²"\), but the wrong options use a "\^" for the power/);
    expect(read(block('Area of a square of side 3 m', '9 m²', '6 m^2; 12 m²; 3 m^2', 'A square of side 3 m has an area of ___.')).doubts[0])
      .toMatch(/^The wrong options "6 m\^2", "3 m\^2" use a "\^" for the power, while the answer and the other options use a raised power/);
    // all written the same way, or no sign in the answer: nothing to say
    expect(read(block('Charge on an electron in coulombs', '-1.6 x 10^-19', '+1.6 x 10^-19; -1.6 x 10^-18; +1.6 x 10^-18', 'The charge on an electron is ___ C.')).doubts).toEqual([]);
  });

  it('a True/False statement with "always" or "never" in it', () => {
    const { rows } = format(`${head}Q: Like charges always repel each other\nA: True\nLevel: easy`);
    expect(doubts(rows[0])).toEqual(['This statement says "always" and its answer is True. Statements with that word are often true only sometimes, so check that it holds every time.']);
    // "all", "every" and "only" are in plainly true statements far too often to flag
    expect(doubts(format(`${head}Q: All living things are made of cells\nA: True\nLevel: easy`).rows[0])).toEqual([]);
    expect(doubts(format(`${head}Q: Every diameter of a circle is twice its radius\nA: True\nLevel: easy`).rows[0])).toEqual([]);
    // a False answer is false because of the word, as a rule: nothing to check
    expect(doubts(format(`${head}Q: Metals never react with water\nA: False\nLevel: easy`).rows[0])).toEqual([]);
    expect(doubts(format(`${head}Q: Like charges never attract each other\nA: True\nLevel: easy`).rows[0])[0]).toMatch(/says "never" and its answer is True/);
  });

  it('two questions in one topic with the same answer', () => {
    const two = `${head}Q: SI unit of electric charge\nA: Coulomb\nFill: The SI unit of charge is the ___ here.\nWrong: Ampere; Volt; Ohm\nLevel: easy\n\nQ: Unit named after a French physicist\nA: coulomb\nFill: Charge is measured in the ___ unit.\nWrong: Ampere; Volt; Ohm\nLevel: easy`;
    const { rows } = format(two);
    expect(doubts(rows[0], rows)).toEqual(['Another question in this topic, "Unit named after a French physicist", has the same answer ("coulomb"). Check that the two don\'t ask the same thing.']);
    expect(doubts(rows[0])).toEqual([]); // with no other questions given, nothing to compare
    // answers made only of symbols are different answers, not "the same answer" with nothing left to compare
    const ops = format(`${head}Q: Operator used for remainder\nA: %\nFill: The ___ operator gives the rest after division.\nWrong: //; **; /\nLevel: easy\n\nQ: Operator used for powers\nA: **\nFill: The ___ operator raises to a power.\nWrong: %; //; *\nLevel: easy`).rows;
    expect(doubts(ops[0], ops)).toEqual([]);
    const other = format(two.replace('Level: easy\n\nQ: Unit named', 'Level: easy\n\nTopic 2: Transfer of Heat\n\nQ: Unit named')).rows;
    expect(doubts(other[0], other)).toEqual([]); // another topic
  });

  it('the page\'s own example raises no notes', () => {
    const { rows } = format(EXAMPLE);
    for (const r of rows) expect(doubts(r, rows), r.question).toEqual([]);
  });

  it('an answer with a unit the wrong options don\'t share (the odd one out), and no note when units are mixed or the same', () => {
    const note = 'The answer "6 V" has the unit "V", but every wrong option has the unit "A". In multiple choice the one that looks different is easy to pick: give the wrong options the answer\'s unit too, or mix the units among them.';
    expect(read(block('Potential difference across 2 ohms carrying 3 amperes', '6 V', '6 A; 2 A; 1.5 A', 'With 3 A through 2 ohms the potential difference is ___ here.')).doubts).toEqual([note]);
    // no unit on the answer, one on every option (and the other way round)
    expect(read(block('Number of sides of a hexagon', '6', '5 cm; 7 cm; 8 cm', 'A hexagon has ___ sides in all.')).doubts[0]).toMatch(/^The answer "6" has no unit, but every wrong option has the unit "cm"/);
    const boil = format(`${head}Q: Boiling point of water at sea level\nA: 100 °C\nAlso: 100 C\nFill: Water boils at ___ at sea level.\nWrong: 90; 80; 120\nLevel: easy`);
    expect(boil.issues).toEqual([]);
    expect(doubts(boil.rows[0])[0]).toMatch(/^The answer "100 °C" has the unit "°C", but every wrong option has no unit/);
    // near misses: the same unit everywhere, units mixed among the options, words, a year, fractions, × or ^ in the number
    for (const [a, w] of [['6 V', '5 V; 2 V; 9 V'], ['6 V', '6 A; 2 V; 1.5 Ω'], ['1857', '1856; 1858; 1757'], ['3/4', '1/4; 2/3; 5/6'], ['Volt', 'Ampere; Ohm; Watt'], ['-1.6 × 10^-19 C', '+1.6 × 10^-19 C; -1.6 × 10^-18 C; 1.6 x 10^-20 C']] as const) {
      expect(read(block('Pick the right value for this one', a, w)).doubts.filter((d) => /every wrong option has/.test(d)), `${a} | ${w}`).toEqual([]);
    }
    // ² against ^2 is one unit written two ways: only the times-and-powers note speaks
    const area = read(block('Area of a square of side 3 m', '9 m²', '6 m^2; 12 m^2; 3 m^2', 'A square of side 3 m has an area of ___.')).doubts;
    expect(area).toHaveLength(1);
    expect(area[0]).toMatch(/raised power/);
  });

  it('an answer that alone starts with a capital (or alone with a small letter)', () => {
    expect(read(block('Instrument that measures potential difference', 'Voltmeter', 'ammeter; galvanometer; ohmmeter', 'Potential difference is measured with a ___ in circuits.')).doubts)
      .toEqual(['The answer "Voltmeter" starts with a capital letter, but every wrong option starts with a small one. In multiple choice the one that looks different is easy to pick, so start them all the same way.']);
    expect(read(block('Instrument that measures potential difference', 'voltmeter', 'Ammeter; Galvanometer; Ohmmeter', 'Potential difference is measured with a ___ in circuits.')).doubts[0])
      .toMatch(/^The answer "voltmeter" starts with a small letter, but every wrong option starts with a capital/);
    // near misses: all the same, mixed options, a short form (DNA), a word always written so (pH), numbers, one option, another script
    for (const [a, w] of [['Voltmeter', 'Ammeter; Galvanometer; Ohmmeter'], ['Voltmeter', 'ammeter; Galvanometer; ohmmeter'], ['DNA', 'protein; lipid; starch'], ['pH', 'Acidity; Density; Mass'], ['Newton', '9.8; 10; 1'], ['কলকাতা', 'mumbai; delhi; chennai'], ['कोलकाता', 'मुंबई; दिल्ली; चेन्नई']] as const) {
      expect(read(block('Pick the right one for this question', a, w)).doubts.filter((d) => /starts with a/.test(d)), `${a} | ${w}`).toEqual([]);
    }
  });

  it('an answer that is the letter of an option, never a bare B or C (boron, carbon)', () => {
    for (const a of ['(b)', 'b)', 'Option C', 'option (d)', 'Option b.']) {
      expect(doubts({ question: 'Pick the right one', answer: a, also: [], fill: null, wrong_options: [] }), a)
        .toEqual([`The answer "${a}" looks like the letter of an option. The options are shuffled and given new letters, and the other games show no options at all, so write the answer itself.`]);
    }
    for (const a of ['B', 'C', 'Vitamin C', 'Optics', 'Carbon (C)']) {
      expect(doubts({ question: 'Pick the right one', answer: a, also: [], fill: null, wrong_options: [] }).filter((d) => /letter of an option/.test(d)), a).toEqual([]);
    }
    // through the checker: "Option B" passes it and only gets the note
    const r = read(block('Which option is right here', 'Option B', 'Option A; Option C; Option D', 'The right one is ___ in the list.'));
    expect(r.issues).toEqual([]);
    expect(r.doubts.some((d) => /letter of an option/.test(d))).toBe(true);
  });

  it('a question that asks for what something is NOT: many answers fit outside multiple choice', () => {
    const note = (w: string, a: string) => `The question asks with "${w}". Without the options in front of them (the crossword, matching and fill in the blank show none) many answers can fit, so check that only "${a}" is right, or ask it the other way round.`;
    expect(read(block('Which gas does not support burning', 'Nitrogen', 'Oxygen; Air; Ozone', 'A burning candle goes out in a jar of ___ gas.')).doubts).toEqual([note('not', 'Nitrogen')]);
    expect(read(block('Name the metal that cannot be cut with a knife', 'Iron', 'Sodium; Potassium; Lithium', 'Unlike sodium, ___ cannot be cut with a knife.')).doubts).toEqual([note('cannot', 'Iron')]);
    expect(read(block('Which of the planets is NOT a gas giant', 'Mars', 'Jupiter; Saturn; Neptune', 'The rocky planet among them is ___ in the list.')).doubts).toEqual([note('NOT', 'Mars')]);
    // near misses: a why or how question, "knot" and "non-metal", no "not" at all, and a True/False statement
    for (const q of ['What do we call a substance that does not dissolve in water', 'What are organisms that cannot be seen with the naked eye called', 'Name the type of reaction in which heat is not given out', 'Why does ice not sink in water', 'Which knot holds best under load', 'Name a non-metal that conducts electricity', 'Which metal is most reactive']) {
      expect(read(block(q, 'Graphite', 'Sulphur; Iodine; Phosphorus', 'The odd one out here is ___ in fact.')).doubts.filter((d) => /asks with/.test(d)), q).toEqual([]);
    }
    expect(doubts(format(`${head}Q: Iron does not rust in dry air\nA: True\nLevel: easy`).rows[0])).toEqual([]);
  });

  it('formulas are not "two answers", and a formula option holding the answer\'s formula is plainly wrong', () => {
    expect(read(block('Field and potential gradient', 'E = -dV/dr', 'E = +dV/dr; E = Vr; E = V/r', 'The field is the negative potential gradient, written ___.')).doubts).toEqual([]);
    expect(read(block('Potential of a point charge', 'kq/r', 'kq/r^2; kqr; kr/q', 'Potential due to a point charge is ___.')).doubts).toEqual([]);
  });
});

describe('--force', () => {
  const head = 'Board: CBSE\nClass: 8\nSubject: Social Science\nChapter 4: Colonialism\n\n';
  const good = 'Q: Battle of 1757 in which Clive won\nA: Plassey\nFill: In 1757 Clive won at ___ against the Nawab.\nWrong: Buxar; Panipat; Haldighati\nLevel: easy\n';

  it('sets aside the checker\'s errors on that question, which then counts as clean, with what the checker said kept on the row', () => {
    const bad = good.replace('Wrong: Buxar; Panipat; Haldighati', 'Wrong: Buxar; Panipat; Haldighati\nA: Plassey again'); // two A lines: an error
    expect(format(head + bad).issues.some((x) => x.level === 'error')).toBe(true);
    const forced = format(`${head}${bad}--force\n`);
    expect(forced.issues.filter((x) => x.level === 'error')).toEqual([]);
    expect(forced.rows).toHaveLength(1);
    expect(forced.rows[0].forced?.[0]).toMatch(/already has a A: line/);
  });

  it('leaves a clean question alone (nothing to force), and only that question is forced', () => {
    const two = `${head}${good}--force\n\n${good.replace('Plassey', 'Buxar').replace('Buxar; Panipat', 'Plassey; Panipat').replace('1757', '1764')}`;
    const r = format(two);
    expect(r.rows[0].forced).toBeUndefined();
    expect(r.rows[1].forced).toBeUndefined();
  });

  it('cannot send what the database itself refuses: too many wrong options, a wrong option equal to the answer, a bad Fill', () => {
    const six = `${head}Q: Largest planet of the solar system\nA: Jupiter\nFill: The largest planet is ___ by far.\nWrong: Mars; Venus; Saturn; Earth; Mercury; Neptune\nLevel: easy\n--force\n`;
    const r = format(six);
    expect(r.issues.some((x) => x.level === 'error' && /--force can't send this question: the database would refuse it \(more than 5 wrong options\)/.test(x.text))).toBe(true);
    expect(dbRefuses({ chapter_id: 'CBSE08SOC04', question: 'q', answer: 'Plassey', also: [], fill: null, wrong_options: ['plassey.', 'a', 'b'] })).toMatch(/same as the answer/);
    expect(dbRefuses({ chapter_id: 'CBSE08SOC04', question: 'q', answer: 'x', also: [], fill: 'two ___ and ___ blanks', wrong_options: [] })).toMatch(/exactly one ___/);
    expect(dbRefuses({ chapter_id: null, question: 'q', answer: 'x', also: [], fill: null, wrong_options: [] })).toMatch(/no chapter code/);
    expect(dbRefuses({ chapter_id: 'CBSE08SOC04', question: 'q', answer: 'x', also: [], fill: 'The answer is ___ here.', wrong_options: ['a', 'b', 'c'] })).toBeNull();
  });

  it('also sets aside an amber problem, which would stop the question just the same', () => {
    const noFill = `${head}Q: Network that covers one building\nA: LAN\nWrong: WAN; MAN; PAN\nLevel: easy\n`;
    expect(format(noFill).issues.map((x) => x.level)).toEqual(['warn']);
    const r = format(`${noFill}--force\n`);
    expect(r.issues).toEqual([]);
    expect(r.rows[0].forced?.[0]).toMatch(/No Fill: line/);
  });

  it('a --force with no question above it is an error', () => {
    expect(format(`${head}--force\n`).issues.some((x) => x.level === 'error' && /no Q: line above/.test(x.text))).toBe(true);
  });
});

describe('Source: memory', () => {
  it('a question with Source: memory gets a "Needs human review" note; one without does not', () => {
    const base = { question: 'Battle of 1757', answer: 'Plassey', also: [], fill: null, wrong_options: ['Buxar', 'Panipat', 'Haldighati'] };
    expect(doubts({ ...base, fromMemory: true })).toEqual(['The AI that wrote this question asks for a person to check it. Check the question and the answer against the book.']);
    expect(doubts(base)).toEqual([]);
  });

  const head = 'Board: CBSE\nClass: 8\nSubject: Social Science\nChapter 4: Colonialism\n\n';
  const good = 'Q: Battle of 1757 in which Clive won\nA: Plassey\nFill: In 1757 Clive won at ___ against the Nawab.\nWrong: Buxar; Panipat; Haldighati\nLevel: easy\n';

  it('marks a question as written from the AI\'s own knowledge, with no problem, and only that one', () => {
    const r = format(`${head}${good}Source: memory\n\n${good.replace('Plassey', 'Buxar').replace('Buxar; Panipat', 'Plassey; Panipat').replace('1757', '1764')}`);
    expect(r.issues).toEqual([]);
    expect(r.rows.map((x) => x.fromMemory)).toEqual([true, undefined]);
  });

  it('takes the word in any case, with a full stop, and in the export reads back the same', () => {
    expect(format(`${head}${good}source: Memory.\n`).rows[0].fromMemory).toBe(true);
    const r = format(`${head}${good}Source: memory\n`);
    expect(blockOf(r.rows[0])).toContain('\nSource: memory');
    expect(format(asText(r.rows)).rows[0].fromMemory).toBe(true);
  });

  it('is an error for any other word or a second line, and goes into the record the database takes only when set', () => {
    expect(format(`${head}${good}Source: the textbook\n`).issues.some((x) => x.level === 'error' && /can only say memory/.test(x.text))).toBe(true);
    expect(format(`${head}${good}Source: memory\nSource: memory\n`).issues.some((x) => /already has a Source: line/.test(x.text))).toBe(true);
    expect(toRecord(format(`${head}${good}Source: memory\n`).rows[0]).from_memory).toBe(true);
    expect('from_memory' in toRecord(format(`${head}${good}`).rows[0])).toBe(false);
  });
});
