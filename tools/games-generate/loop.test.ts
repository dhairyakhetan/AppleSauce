import { describe, expect, it } from 'vitest';
import { chapterId } from '../../src/lib/games/details';
import type { ListChapter } from '../../src/lib/games/rows';
import { askFor, codeBlock, writeChapter, type Msg } from './loop';

const ch: ListChapter = {
  chapter_id: chapterId('CBSE', 8, 'SST', 4) ?? 'CBSE08SST04', board: 'CBSE', class: 8, subject: 'Social Science', chapter_no: 4,
  name: 'The Colonial Era in India', topics: [], open: true,
};
const HEAD = 'Board: CBSE\nClass: 8\nSubject: Social Science\nChapter 4: The Colonial Era in India\nTopic 1: The Company in Bengal\n\n';
const good = (q: string, a: string, fill: string, wrong: string) => `Q: ${q}\nA: ${a}\nFill: ${fill}\nWrong: ${wrong}\nLevel: easy`;
const q1 = good('Battle of 1757 in which Robert Clive defeated Sirajuddaula', 'Plassey', 'In 1757 Robert Clive won the battle of ___ against the Nawab.', 'Buxar; Panipat; Haldighati');
const q2 = good('River on whose banks the first English factory in Bengal was set up in 1651', 'Hooghly', 'The first English factory in Bengal was set up on the banks of the ___ in 1651.', 'Ganga; Yamuna; Godavari');
// a question the checker turns away: only two wrong options
const bad = good('Right to collect land revenue granted to the Company in 1765', 'Diwani', 'In 1765 the Mughal emperor gave the Company the ___ of Bengal.', 'Nizamat; Jagir');
const fixed = good('Right to collect land revenue granted to the Company in 1765', 'Diwani', 'In 1765 the Mughal emperor gave the Company the ___ of Bengal.', 'Nizamat; Jagir; Mansab');

const reply = (...qs: string[]) => `Written with Shikshaq's question guide.\n\n\`\`\`\n${HEAD}${qs.join('\n\n')}\n\`\`\`\n\nDone.`;

describe('the writing loop', () => {
  it('asks for the chapter in the page\'s own lines', () => {
    const m = askFor(ch, 'Notes here');
    expect(m).toContain('Board: CBSE\nClass: 8\nSubject: Social Science\nChapter 4: The Colonial Era in India');
    expect(m).toContain('Topics: none given');
    expect(m).toContain('Notes here');
  });

  it('takes the code block of a reply, the longest one', () => {
    expect(codeBlock('Here:\n```\nQ: a\n```\nand\n```text\nQ: longer one\nA: b\n```')).toBe('Q: longer one\nA: b');
    expect(codeBlock('no block, just text')).toBe('no block, just text');
  });

  it('sends the problems back, and keeps the fixed question', async () => {
    const seen: Msg[][] = [];
    const replies = [reply(q1, q2, bad), reply(q1, q2, fixed)];
    const w = await writeChapter(ch, [ch], async (m) => { seen.push(m.map((x) => ({ ...x }))); return replies[seen.length - 1]; });
    expect(w.rounds).toBe(1);
    expect(w.kept).toBe(3);
    expect(w.dropped).toEqual([]);
    // the second call carries the first reply and the fix instructions
    expect(seen[1].map((x) => x.role)).toEqual(['user', 'assistant', 'user']);
    expect(seen[1][2].content).toMatch(/wrong options/i);
  });

  it('drops a question that is still wrong after the last round, and keeps the rest', async () => {
    let calls = 0;
    const w = await writeChapter(ch, [ch], async () => { calls++; return reply(q1, bad, q2); }, { rounds: 2 });
    expect(calls).toBe(3);
    expect(w.kept).toBe(2);
    expect(w.dropped).toHaveLength(1);
    expect(w.dropped[0].question).toMatch(/land revenue/);
    expect(w.text).not.toMatch(/land revenue/);
    expect(w.text).toMatch(/Plassey/);
    expect(w.text).toMatch(/Hooghly/);
  });

  it('a chapter line that is not on the list is an error the loop sends back', async () => {
    const wrong = reply(q1, q2).replace('Chapter 4: The Colonial Era in India', 'Chapter 4: Something Else');
    const seen: Msg[][] = [];
    const w = await writeChapter(ch, [ch], async (m) => { seen.push(m); return seen.length === 1 ? wrong : reply(q1, q2); });
    expect(w.rounds).toBe(1);
    expect(w.kept).toBe(2);
  });
});
