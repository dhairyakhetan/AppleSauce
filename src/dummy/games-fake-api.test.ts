import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));

import { createFakeGamesApi, DUMMY_LIST, DUMMY_MADE_UP, DUMMY_TEXTS } from '@/dummy/games-fake-api';
import SAMPLE_JSON from '@/dummy/games-sample-chapters.json?raw';
import { sameName } from '@/lib/games/catalog';
import { checkList } from '@/lib/games/catalog';
import { GAME_TYPES, makeGame } from '@/lib/games/engine';
import { doubts, format } from '@/lib/games/format';
import { addChapter, addTopic, changeCount, chaptersOf, deleteChapter, draftOf, readBulk, renameChapter, renumberChapter, setOpen, toSave, type DraftChapter } from '@/lib/games/list-draft';
import type { AdminChapter } from '@/lib/games/rows';

/* Dummy mode's stand-in for the `games` schema keeps the database's rules, so what people try in dummy mode is what
   the real pages will do. Its made-up questions are written the way the prompt asks, so they pass the checker. */

const rows = (text: string) => format(text).rows;
const HEAT = `Board: CBSE
Class: 7
Subject: Science
Chapter 4: Heat
Topic 2: Transfer of Heat
`;
const q = (question: string, answer: string, more = '') => `\nQ: ${question}\nA: ${answer}\n${more}`;

describe('the made-up questions', () => {
  it.each(Object.entries(DUMMY_TEXTS))('%s passes the checker and the list, and makes every game', (_name, text) => {
    const { rows: rs, issues } = format(text);
    expect(issues).toEqual([]);
    expect(checkList(text, rs, DUMMY_MADE_UP).issues).toEqual([]);
    if (text.includes('Level: hard')) {
      const items = rs.map((r, i) => ({ id: String(i), question: r.question, answer: r.answer, also: r.also, fill: r.fill, wrong: r.wrong_options }));
      if (rs.length >= 8) for (const t of GAME_TYPES) expect(makeGame(t, items, 1), t).not.toBeNull();
    }
  });
});

describe('the dummy games database', () => {
  it('numbers new questions after the ones already in the topic, and skips repeats', async () => {
    const api = createFakeGamesApi(false, false);
    // already approved (case, spaces and a full stop at the end don't count), and the same question twice in one send
    const r = await api.sendBatch([
      ...rows(`${HEAT}${q('Material that lets heat pass through it easily.', 'Conductor')}${q('Liquid that rises in a thermometer', 'Mercury')}`),
      ...rows(`${HEAT}${q('liquid that rises in a  thermometer', 'Mercury')}`),
    ]);
    expect(r).toMatchObject({ sent: 1, already: 2 });
    expect(r.batchIds).toHaveLength(1);
    const waiting = api.all().questions.filter((x) => x.status === 'pending' && x.chapter_id === 'CBSE07SCI04');
    expect(waiting.map((x) => x.id)).toEqual(['CBSE07SCI04T02Q010']); // 8 approved and 1 sent back before it
  });

  it('one batch is one chapter: a send of two chapters makes two batches', async () => {
    const api = createFakeGamesApi(false, false);
    const r = await api.sendBatch([...rows(`${HEAT}${q('Why is a vacuum flask double walled?', 'To stop heat moving')}`), ...rows(`Board: CBSE\nClass: 7\nSubject: Science\nChapter 2: Nutrition in Animals\nTopic 1: Digestion in Humans${q('Organ where digestion ends', 'Small intestine')}`)]);
    expect(r.sent).toBe(2);
    expect(r.batchIds).toHaveLength(2);
  });

  it('a rejected question just stays rejected, and the same question sent again goes in as new', async () => {
    const api = createFakeGamesApi(false, false);
    const rejected = api.all().questions.find((x) => x.status === 'rejected' && x.chapter_id === 'CBSE07SCI04' && x.topic_no === 2)!;
    const again = `${HEAT}${q(rejected.question, rejected.answer, `Fill: ${rejected.fill}\nWrong: ${rejected.wrong_options.join('; ')}`)}`;
    const r = await api.sendBatch(rows(again));
    expect(r).toMatchObject({ sent: 1, already: 0 });
    expect(Object.keys(r).sort()).toEqual(['already', 'batchIds', 'sent']); // no sent-back reporting
    expect(api.all().questions.find((x) => x.id === rejected.id)?.status).toBe('rejected');
  });

  it('topics with no questions are quietly replaced by the ones a file brings; topics with questions are kept and still held to', async () => {
    const api = createFakeGamesApi(false, false);
    const list = await api.loadCatalog();
    // a chapter of the made-up list whose topics have no questions at all
    const empty = list.find((c) => c.topics.length >= 2 && c.topics.every((t) => t.questions === 0))!;
    expect(empty).toBeDefined();
    const row = (topic_no: number, topic: string, question: string) => rows(`Board: ${empty.board}\nClass: ${empty.class}\nSubject: ${empty.subject}\nChapter ${empty.chapter_no}: ${empty.name}\nTopic ${topic_no}: ${topic}\n${q(question, 'Fine')}`);
    const r = await api.sendBatch(row(9, 'Brand New Topic', 'A question under a topic the list does not have'));
    expect(r.sent).toBe(1);
    const after = (await api.loadCatalog()).find((c) => c.chapter_id === empty.chapter_id)!;
    expect(after.topics.map((t) => [t.topic_no, t.name, t.questions])).toEqual([[9, 'Brand New Topic', 1]]); // the old ones are gone
    // and a chapter whose topic has a question of someone's own keeps it, and refuses a different name for it
    const other = list.find((c) => c.chapter_id !== empty.chapter_id && c.topics.length >= 1)!;
    const first = other.topics[0];
    const head = `Board: ${other.board}\nClass: ${other.class}\nSubject: ${other.subject}\nChapter ${other.chapter_no}: ${other.name}\n`;
    expect((await api.sendBatch(rows(`${head}Topic ${first.topic_no}: ${first.name}\n${q('A question under the list topic', 'Fine')}`))).sent).toBe(1);
    const bad = rows(`${head}Topic ${first.topic_no}: Something else entirely\n${q('A question for a renamed topic', 'Fine')}`);
    await expect(api.sendBatch(bad)).rejects.toThrow(/is called/);
  });

  it('dummy mode: the made-up topics on real chapters never block a file\'s own topics (no "On the list, topic 2 ... is called")', async () => {
    const api = createFakeGamesApi(false, true);
    const list = await api.loadCatalog();
    // the chapters whose files were turned away: the demo's topics sit on them, but none holds a question of anyone's own
    for (const id of ['CBSE06MAT02', 'CBSE06SST03', 'CBSE07SCI05', 'CBSE07SCI07', 'CBSE08SST04']) {
      const ch = list.find((c) => c.chapter_id === id)!;
      expect(ch.topics.length, id).toBeGreaterThan(0);
      expect(ch.topics.every((t) => t.questions === 0), id).toBe(true);
      const text = `Board: ${ch.board}\nClass: ${ch.class}\nSubject: ${ch.subject}\nChapter ${ch.chapter_no}: ${ch.name}\nTopic 1: My First Topic\n${q('First question of my own', 'Fine')}\nTopic 2: My Second Topic\n${q('Second question of my own', 'Fine')}\nTopic 3: My Third Topic\n${q('Third question of my own', 'Fine')}\nTopic 4: My Fourth Topic\n${q('Fourth question of my own', 'Fine')}`;
      const parsed = format(text).rows;
      expect(checkList(text, parsed, list).issues, id).toEqual([]);
      expect((await api.sendBatch(parsed)).sent, id).toBe(4);
      const after = (await api.loadCatalog()).find((c) => c.chapter_id === id)!;
      expect(after.topics.map((t) => t.name), id).toEqual(['My First Topic', 'My Second Topic', 'My Third Topic', 'My Fourth Topic']); // the demo's topics are gone
    }
  });

  it('keeps the other answers and the fill-in sentence', async () => {
    const api = createFakeGamesApi(false, false);
    await api.sendBatch(rows(`${HEAT}${q('Process by which heat moves through a solid', 'Conduction', 'Also: Thermal conduction\nFill: Heat moves through a solid by ___.\n')}`));
    const sent = api.all().questions.find((x) => x.question === 'Process by which heat moves through a solid')!;
    expect(sent).toMatchObject({ also: ['Thermal conduction'], fill: 'Heat moves through a solid by ___.' });
  });

  it('refuses the whole send when a question is off the list of chapters and topics', async () => {
    const api = createFakeGamesApi(false, false);
    // every topic of Heat gets a question of someone's own (the made-up starting questions don't hold topics), so the list holds
    const three = `Board: CBSE\nClass: 7\nSubject: Science\nChapter 4: Heat\nTopic 1: Hot and Cold${q('Unit of temperature', 'Kelvin')}\nTopic 2: Transfer of Heat${q('Heat through a solid', 'Conduction')}\nTopic 3: Sea and Land Breezes${q('Wind by day', 'Sea breeze')}`;
    expect((await api.sendBatch(rows(three))).sent).toBe(3);
    const before = api.all().questions.length;
    const off = rows(`Board: CBSE\nClass: 7\nSubject: Science\nChapter 4: Heat\nTopic 9: Weather${q('Wind from the sea by day', 'Sea breeze')}`);
    await expect(api.sendBatch([...rows(`${HEAT}${q('Heat flowing through a solid again', 'Conduction')}`), ...off])).rejects.toThrow(/topic 9/i);
    expect(api.all().questions).toHaveLength(before);
    expect((await api.loadCatalog()).find((c) => c.chapter_id === 'CBSE07SCI04')?.topics.map((t) => t.topic_no)).toEqual([1, 2, 3]);
  });

  it('lets a chapter the list gives no topics take topics of its own, as the database does', async () => {
    const api = createFakeGamesApi(false, false);
    const NUTRITION = 'Board: CBSE\nClass: 7\nSubject: Science\nChapter 2: Nutrition in Animals\n';
    const r = await api.sendBatch(rows(`${NUTRITION}Topic 1: Digestion in Humans${q('Organ where digestion ends', 'Small intestine')}\nTopic 2: Feeding in Amoeba${q('Finger-like parts Amoeba feeds with', 'Pseudopodia')}`));
    expect(r.sent).toBe(2);
    const ch = (await api.loadCatalog()).find((c) => c.chapter_id === 'CBSE07SCI02')!;
    expect([ch.open, ch.topics.map((t) => `${t.topic_no} ${t.name}`)]).toEqual([true, ['1 Digestion in Humans', '2 Feeding in Amoeba']]);
    // one number and one name each, and a refused send adds no topic
    await expect(api.sendBatch(rows(`${NUTRITION}Topic 1: Teeth${q('Teeth that cut food', 'Incisors')}`))).rejects.toThrow('Topic 1 of chapter 2 is called "Digestion in Humans", not "Teeth".');
    await expect(api.sendBatch(rows(`${NUTRITION}Topic 3: Teeth${q('Teeth that cut food', 'Incisors')}\nTopic 4: Digestion in humans${q('Juice the liver makes', 'Bile')}`))).rejects.toThrow('already has "Digestion in Humans" as topic 1');
    expect((await api.loadCatalog()).find((c) => c.chapter_id === 'CBSE07SCI02')!.topics).toHaveLength(2);
  });

  it("saves a subject's chapters all at once by the database's rules: renames reach questions, numbers and deletes wait for none", async () => {
    const api = createFakeGamesApi(false, false);
    const SCI7 = { board: 'CBSE', class: 7, subject: 'Science' };
    const open = async () => {
      const loaded = chaptersOf((await api.loadList()).chapters, SCI7);
      return { loaded, d: draftOf(loaded) };
    };
    const save = (loaded: AdminChapter[], d: DraftChapter[]) => api.saveChapters(toSave(SCI7, loaded, d));
    let { loaded, d } = await open();
    const heat = d.find((c) => c.name === 'Heat')!;
    expect(heat.questions).toBeGreaterThan(0);
    // what the page refuses, the database refuses too
    const sneaky = toSave(SCI7, loaded, d);
    sneaky.after = sneaky.after.map((c) => (c.chapter_id === heat.key ? { ...c, chapter_no: 9 } : c));
    await expect(api.saveChapters(sneaky)).rejects.toThrow(/so its number stays: it is part of each question's ID/);
    sneaky.after = sneaky.after.filter((c) => c.chapter_id !== heat.key);
    await expect(api.saveChapters(sneaky)).rejects.toThrow(/can't be deleted\. Rename it instead/);
    // a rename, a new chapter, and fixed topics for a chapter that had none, in one save
    d = renameChapter(d, heat.key, 'Heat and Temperature');
    d = addChapter(d, 12, 'Motion and Time');
    d = addTopic(d, 'CBSE07SCI02', 1, 'Digestion in Humans');
    d = setOpen(d, 'CBSE07SCI02', false);
    expect(changeCount(d)).toBe(4);
    expect(await save(loaded, d)).toEqual({ changes: 4 });
    expect(api.all().questions.filter((q) => q.chapter_id === 'CBSE07SCI04').every((q) => q.chapter === 'Heat and Temperature')).toBe(true);
    const nutrition = (await api.loadCatalog()).find((c) => c.chapter_id === 'CBSE07SCI02')!;
    expect([nutrition.open, nutrition.topics.map((t) => t.topic_id)]).toEqual([false, ['CBSE07SCI02T01']]);
    // saving from the list as it was before refuses, and keeps nothing
    await expect(save(loaded, renameChapter(d, heat.key, 'Heat'))).rejects.toThrow(/changed after you opened them .*Nothing was saved/);
    // the new chapter has nothing sent: it moves, then goes
    ({ loaded, d } = await open());
    d = renumberChapter(d, 'CBSE07SCI12', 11);
    await save(loaded, d);
    expect((await api.loadCatalog()).some((c) => c.chapter_id === 'CBSE07SCI11' && c.name === 'Motion and Time')).toBe(true);
    ({ loaded, d } = await open());
    await save(loaded, deleteChapter(d, 'CBSE07SCI11'));
    expect((await api.loadCatalog()).some((c) => c.name === 'Motion and Time')).toBe(false);
    expect((await api.loadList()).log.slice(0, 2).map((l) => l.detail)).toEqual([
      'Chapter 11 (CBSE class 7 Science) "Motion and Time" deleted.', 'Chapter 12 (CBSE class 7 Science) "Motion and Time" is now chapter 11.',
    ]);
  });

  it('saves several subjects at once (Bulk add), or none of them, as the database does', async () => {
    const api = createFakeGamesApi(false, false);
    const list = (await api.loadList()).chapters;
    const bulk = readBulk('Board: CBSE\nClass: 7\nSubject: Science\n6. Motion and Time\n- Speed\n\nBoard: ICSE\nClass: 9\nSubject: Physics\nForce', list);
    expect(bulk.problems).toEqual([]);
    const saves = bulk.groups.map((g) => toSave(g.group, g.loaded, g.draft));
    await expect(api.saveChapters([saves[0], { ...saves[1], before: [{ chapter_id: 'ICSE09PHY01', chapter_no: 1, name: 'Old', open: true, topics: [] }] }])).rejects.toThrow(/changed after you opened them/);
    expect((await api.loadList()).chapters.length).toBe(list.length);
    expect(await api.saveChapters(saves)).toEqual({ changes: 3 });
    expect((await api.loadCatalog()).filter((c) => ['CBSE07SCI06', 'ICSE09PHY01'].includes(c.chapter_id)).map((c) => [c.name, c.topics.length])).toEqual([['Motion and Time', 1], ['Force', 0]]);
  });

  it("shows up to 20 of a topic's questions, in order, with how many it has", async () => {
    const api = createFakeGamesApi(false, false);
    const r = await api.topicQuestions('CBSE07SCI04', 2);
    expect(r.total).toBeGreaterThan(0);
    expect(r.questions.map((x) => x.question_id)).toEqual([...r.questions.map((x) => x.question_id)].sort());
    expect(r.questions[0]).toEqual({ question_id: 'CBSE07SCI04T02Q001', question: expect.any(String), answer: expect.any(String), status: 'approved' });
    expect((await api.topicQuestions('CBSE07SCI04', 77)).total).toBe(0);
  });

  it('keeps the list for admins only', async () => {
    const api = createFakeGamesApi(false, false);
    const loaded = chaptersOf((await api.loadList()).chapters, { board: 'CBSE', class: 7, subject: 'Science' });
    api.setRole('hod');
    await expect(api.loadList()).rejects.toThrow(/Only an admin/);
    await expect(api.saveChapters(toSave({ board: 'CBSE', class: 7, subject: 'Science' }, loaded, draftOf(loaded)))).rejects.toThrow(/Only an admin/);
    await expect(api.topicQuestions('CBSE07SCI04', 2)).rejects.toThrow(/Only an admin/);
  });

  it('Get questions gives a reviewer batches that fit, never one somebody holds, and only to HoDs and admins', async () => {
    const api = createFakeGamesApi(false, true);
    api.setRole(null);
    await expect(api.claimBatches({ board: 'CBSE', grade: 10, subjects: [] })).rejects.toThrow(/games team/);
    api.setRole('admin');
    const waiting = api.all().questions.filter((x) => x.status === 'pending');
    expect(waiting.length).toBeGreaterThan(0);
    await expect(api.claimBatches({ board: '', grade: 10, subjects: [] })).rejects.toThrow(/board/);
    await expect(api.claimBatches({ board: 'CBSE', grade: 0, subjects: [] })).rejects.toThrow(/grade/);
    const none = await api.claimBatches({ board: 'Nowhere Board', grade: 12, subjects: [] });
    expect(none.claimed).toEqual([]);
    const got = await api.claimBatches({ board: 'ISC', grade: 12, subjects: ['Physics'] }, 1);
    expect(got.claimed).toHaveLength(1);
    expect(got.holding).toEqual(got.claimed);
    // what they hold counts toward their few, and the same batch is not given twice
    const more = await api.claimBatches({ board: 'ISC', grade: 12, subjects: ['Physics'] }, 1);
    expect(more.claimed).toEqual([]);
    // the person sees only what they were given: those batches' waiting questions, nobody else's, and no names
    const mine = await api.loadMine();
    expect(mine.batches.map((b) => b.id)).toEqual(got.claimed);
    expect(mine.questions.every((q) => q.status === 'pending' && q.batch === got.claimed[0])).toBe(true);
    expect(JSON.stringify(mine)).not.toMatch(/@|teacher|reviewedBy/);
    // every batch given fits: its board, and nothing above the grade
    const qs = waiting.filter((x) => x.batch === got.claimed[0]);
    expect(qs.every((x) => x.board === 'ISC' && x.class <= 12)).toBe(true);
    api.reset();
    expect((await api.loadMine()).questions).toEqual([]);
  });

  it('Get questions gives a person their board up to their class, never above; another board is offered when theirs runs out, lowest class first', async () => {
    const api = createFakeGamesApi(false, true);
    api.setRole('admin');
    const classOf = (id: string) => api.all().questions.find((q) => q.batch === id)!.class;
    // CBSE class 9: every class 9 and below batch of the board, the highest class first
    const own = await api.claimBatches({ board: 'CBSE', grade: 9, subjects: [] });
    const classes = own.claimed.map(classOf);
    expect(classes.length).toBeGreaterThan(1);
    expect(classes).toEqual([...classes].sort((a, b) => b - a));
    expect(Math.max(...classes)).toBe(9);
    expect(own.nextBoard).toBeNull();
    await api.releaseClaims();
    // class 7: never one above it
    expect((await api.claimBatches({ board: 'CBSE', grade: 7, subjects: [] })).claimed.every((id) => classOf(id) <= 7)).toBe(true);
    await api.releaseClaims();
    // ISC class 12 has its one batch; when that is done another board is offered (CBSE), not ISC again
    const isc = await api.claimBatches({ board: 'ISC', grade: 12, subjects: [] });
    expect(isc.claimed).toHaveLength(1);
    await api.saveStatus(api.all().questions.filter((q) => q.batch === isc.claimed[0]).map((q) => q.id), 'approved');
    const next = await api.claimBatches({ board: 'ISC', grade: 12, subjects: [] });
    expect(next.claimed).toEqual([]);
    expect(next.nextBoard).toBe('CBSE');
    // yes to CBSE: its lowest class first, going up, never above class 12
    const other = await api.claimBatches({ board: 'CBSE', grade: 12, subjects: [] }, 3, true);
    const up = other.claimed.map(classOf);
    expect(up).toEqual([...up].sort((a, b) => a - b));
  });

  it('dummy page only: "Dummy questions" batches never run out for Class 9 and below, and run out after 4 from Class 10', async () => {
    const drain = async (grade: number) => {
      const api = createFakeGamesApi(false, true, true);
      api.setRole('admin');
      let got = 0;
      for (let press = 0; press < 8; press++) {
        const r = await api.claimBatches({ board: 'Dummyboard', grade, subjects: ['Physics'] }, 3);
        if (!r.claimed.length) return { got, r };
        got += r.claimed.length;
        const mine = await api.loadMine();
        expect(mine.questions.every((q) => q.chapter === 'Dummy questions' && q.class === grade && q.subject === 'Physics')).toBe(true);
        await api.saveStatus(mine.questions.map((q) => q.id), 'approved', '');
      }
      return { got, r: null };
    };
    expect((await drain(9)).got).toBe(24); // eight presses, three each, and still going
    const high = await drain(10);
    expect(high.got).toBe(4);
    expect(high.r?.nextBoard).toBe('CBSE'); // then the popup offers a board that has some
    // Go to: every board has its own four, and the popup keeps offering one until all are done
    const api0 = createFakeGamesApi(false, true, true);
    api0.setRole('admin');
    const d12 = { board: 'ISC', grade: 12, subjects: [] as string[] };
    const run = async (board: string, other: boolean) => {
      let got = 0;
      for (;;) {
        const r = await api0.claimBatches({ ...d12, board }, 3, other);
        if (!r.claimed.length) return { got, next: r.nextBoard };
        got += r.claimed.length;
        await api0.saveStatus((await api0.loadMine()).questions.filter((q) => q.status === 'pending').map((q) => q.id), 'approved', '');
      }
    };
    const offered: string[] = [];
    let at = await run('ISC', false);
    while (at.next) { offered.push(at.next); const next = at.next; at = await run(next, true); expect(at.got).toBeGreaterThanOrEqual(4); }
    expect(offered).toEqual(['CBSE']); // ISC is Class 11 and 12, so only CBSE; then "Try again later"
    // every dummy question trips exactly one "Please check" note (the two "same answer" ones trip theirs together)
    const api = createFakeGamesApi(false, true, true);
    api.setRole('admin');
    await api.claimBatches({ board: 'X', grade: 5, subjects: [] }, 1);
    const qs = (await api.loadMine()).questions;
    expect(qs.length).toBe(15);
    for (const q of qs) expect(doubts(q, qs), q.question).toHaveLength(1);
    // without `endless` (the tests and the real rules) nothing is made up
    const plain = createFakeGamesApi(false, true);
    plain.setRole('admin');
    expect((await plain.claimBatches({ board: 'X', grade: 5, subjects: [] }, 3)).claimed).toEqual([]);
  });

  it('a hold is a 2 minute lease: renewed while the page keeps asking, gone when it lapses, and given back at once on request', async () => {
    const api = createFakeGamesApi(false, true);
    api.setRole('admin');
    const got = await api.claimBatches({ board: 'ISC', grade: 12, subjects: ['Physics'] }, 1);
    expect(got.claimed).toHaveLength(1);
    // renewing keeps it: still held after 90 seconds, and the clock starts again
    api.ageClaims(90_000);
    expect(await api.keepClaims()).toEqual(got.claimed);
    api.ageClaims(90_000);
    expect(await api.keepClaims()).toEqual(got.claimed);
    // left alone for 3 minutes it lapses: no longer held, renewing does not bring it back, and it can be given again
    api.ageClaims(3 * 60_000);
    expect(await api.keepClaims()).toEqual([]);
    expect((await api.loadMine()).questions).toEqual([]);
    expect((await api.claimBatches({ board: 'ISC', grade: 12, subjects: ['Physics'] }, 1)).claimed).toEqual(got.claimed);
    // giving back at once frees it
    await api.releaseClaims();
    expect((await api.loadMine()).questions).toEqual([]);
    expect(await api.keepClaims()).toEqual([]);
  });

  it('a page left open is renewed for 3 hours in all, as in the database: after that renewing stops', async () => {
    const api = createFakeGamesApi(false, true);
    api.setRole('admin');
    const got = await api.claimBatches({ board: 'ISC', grade: 12, subjects: ['Physics'] }, 1);
    expect(got.claimed).toHaveLength(1);
    api.ageHoldsTaken(2 * 3_600_000);
    expect(await api.keepClaims()).toEqual(got.claimed);
    api.ageHoldsTaken(2 * 3_600_000);
    expect(await api.keepClaims()).toEqual([]);
  });

  it('the Skip and Edit buttons hide when the database has not had their SQL (the probes can be switched)', async () => {
    const api = createFakeGamesApi(false, true);
    expect([await api.hasSkip(), await api.hasEdit()]).toEqual([true, true]);
    api.setHas({ edit: false });
    expect([await api.hasSkip(), await api.hasEdit()]).toEqual([true, false]);
    api.setHas({ skip: false });
    expect([await api.hasSkip(), await api.hasEdit()]).toEqual([false, false]);
  });

  it('the team page numbers: HoDs and admins see what each person approved and rejected, last 7 days and all time; members do not', async () => {
    const api = createFakeGamesApi(false, true);
    api.setRole('member');
    await expect(api.loadTeamActivity()).rejects.toThrow(/Only HoDs and admins/);
    api.setRole('hod');
    const before = await api.loadTeamActivity();
    expect(before.some((p) => p.moderator)).toBe(false); // the moderator is left out
    expect(before[0].role).toBe('member'); // members first
    expect(before.map((p) => ({ member: 0, hod: 1, admin: 2 })[p.role])).toEqual(before.map((p) => ({ member: 0, hod: 1, admin: 2 })[p.role]).sort((a, b) => a - b));
    const hod = before.find((p) => p.email === 'vikram.singh@example.com')!;
    expect(hod.approvedAll).toBeGreaterThan(0);
    expect(hod.approvedWeek).toBeLessThanOrEqual(hod.approvedAll);
    // deciding a question counts for the person deciding, in the week and in all time
    const waiting = api.all().questions.find((x) => x.status === 'pending')!;
    api.setRole('admin');
    const had = (await api.loadTeamActivity()).find((p) => p.email === 'you@example.com')!;
    await api.saveStatus([waiting.id], 'rejected', 'Not right.');
    const me = (await api.loadTeamActivity()).find((p) => p.email === 'you@example.com')!;
    expect([me.rejectedWeek - had.rejectedWeek, me.rejectedAll - had.rejectedAll]).toEqual([1, 1]);
  });

  it('lets everyone on the team approve, but a member never their own questions, and only admins manage the team', async () => {
    const api = createFakeGamesApi(false, false);
    api.setRole('member');
    expect(api.all().questions.length).toBeGreaterThan(0);
    const own = api.all().questions.find((x) => x.status === 'rejected')!; // the dummy "you" wrote the sent-back ones
    await expect(api.saveStatus([own.id], 'pending')).rejects.toThrow(/your own questions/);
    // an HoD decides only what Get questions gave them or they decided themselves; an admin can step in anywhere
    api.setRole('hod');
    await expect(api.saveStatus([own.id], 'pending')).rejects.toThrow(/not in a batch you were given/);
    api.setRole('admin');
    await expect(api.saveStatus([own.id], 'pending')).resolves.toBeDefined();
    api.setRole('member');
    await expect(api.loadPeople()).rejects.toThrow(/admin/);
    api.setRole(null);
    expect(await api.myRole()).toBeNull();
    await expect(api.sendBatch([])).rejects.toThrow(/sign in with google/i);
    api.setRole('reauth');
    expect(await api.myRole()).toBe('reauth');
    await expect(api.loadQuestionBank()).rejects.toThrow(/games team/);
  });

  it('approves, sends back with a reason, and keeps a sent-back question back while its copy waits', async () => {
    const api = createFakeGamesApi(false, false);
    const pending = api.all().questions.filter((x) => x.status === 'pending');
    const r = await api.saveStatus([pending[0].id], 'approved');
    expect(r).toEqual({ changed: [pending[0].id], skipped: [] });
    expect(api.all().questions.find((x) => x.id === pending[0].id)?.status).toBe('approved');
    expect((await api.loadDecided('approved')).questions.map((x) => x.id)).toContain(pending[0].id); // it is in their own approved list
    await expect(api.saveStatus([pending[1].id], 'rejected', '  ')).rejects.toThrow(/why/);
    // the same thing twice changes nothing
    expect((await api.saveStatus([pending[0].id], 'approved')).changed).toEqual([]);

    const back = api.all().questions.find((x) => x.status === 'rejected' && x.chapter_id === 'CBSE07SCI04' && x.topic_no === 2)!;
    await api.sendBatch(rows(`${HEAT}${q(back.question, 'A different answer')}`));
    const kept = await api.saveStatus([back.id], 'pending');
    expect(kept).toMatchObject({ changed: [], skipped: [back.id] }); // it stays rejected while its copy waits
  });

  it('keeps the moderator an admin and stops admins removing themselves', async () => {
    const api = createFakeGamesApi(false, false);
    await expect(api.setPersonRole('asha.rao@example.com', 'member')).rejects.toThrow(/moderator/);
    await expect(api.removePerson('you@example.com')).rejects.toThrow(/yourself/);
    await api.setPersonRole('New.Person@Example.com ', 'hod');
    expect((await api.loadPeople()).find((p) => p.email === 'new.person@example.com')?.role).toBe('hod');
  });

  it('starts dummy mode with exactly the sample list, with no number or name twice in a subject', async () => {
    const list = await createFakeGamesApi(false).loadCatalog();
    const sample = (JSON.parse(SAMPLE_JSON) as { groups: { board: string; class: number; subject: string; chapters: [number, string][] }[] }).groups;
    // the same chapters as the sample, under the same numbers and names: nothing added, nothing left out
    const keys = (xs: string[]) => [...xs].sort();
    expect(keys(list.map((c) => `${c.board}|${c.class}|${c.subject}|${c.chapter_no}|${c.name}`)))
      .toEqual(keys(sample.flatMap((g) => g.chapters.map(([n, name]) => `${g.board}|${g.class}|${g.subject}|${n}|${name}`))));
    expect(list.length).toBeGreaterThan(1200);
    expect(new Set(list.map((c) => c.chapter_id)).size).toBe(list.length);
    const bySubject = new Map<string, string[]>();
    for (const c of list) bySubject.set(`${c.board}|${c.class}|${c.subject}`, [...(bySubject.get(`${c.board}|${c.class}|${c.subject}`) ?? []), c.name]);
    for (const names of bySubject.values()) expect(names.filter((n, i) => names.findIndex((m) => sameName(m, n)) !== i)).toEqual([]);
    // the made-up Heat sits on the sample's Heat Transfer in Nature, with its topics
    const heat = list.find((c) => c.chapter_id === 'CBSE07SCI07')!;
    expect(heat.name).toBe('Heat Transfer in Nature');
    expect(heat.topics.map((x) => x.name)).toEqual(['Hot and Cold', 'Transfer of Heat', 'Sea and Land Breezes']);
    expect(list.some((c) => c.board === 'CBSE' && c.class === 11 && c.subject === 'Web Applications')).toBe(true);
  });

  it('puts the made-up questions on the sample list in dummy mode, each under its chapter', async () => {
    const api = createFakeGamesApi(false);
    const list = await api.loadCatalog();
    const qs = api.all().questions;
    expect(qs.length).toBeGreaterThan(0);
    for (const q of qs) expect(list.find((c) => c.chapter_id === q.chapter_id)?.name).toBe(q.chapter);
    expect(qs.some((q) => q.chapter === 'Heat Transfer in Nature')).toBe(true);
  });
});

describe('the most batches a day, and one member\'s own settings, as the database keeps them', () => {
  const details = { board: 'ISC', grade: 12, subjects: [] };
  // just after midnight in India, so none of the made-up past decisions are "today"
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-28T00:30:00+05:30')); });
  afterEach(() => { vi.useRealTimers(); });
  it('gives a member no more than today\'s most; HoDs have no limit', async () => {
    const api = createFakeGamesApi(false, true, true);
    await api.setTarget('batches', 6, 'week', null, false);
    await api.setDayLimit(1);
    api.setRole('member');
    const got = await api.claimBatches(details);
    expect(got.claimed.length).toBe(1);
    await api.saveStatus((await api.loadMine()).questions.map((q) => q.id), 'approved');
    expect(await api.claimBatches(details)).toMatchObject({ claimed: [], dayLimit: 1, nextBoard: null });
    api.setRole('hod');
    expect((await api.claimBatches(details)).claimed.length).toBeGreaterThan(1);
  });

  it('keeps one member\'s own number, most and reset, and forgets them with the target', async () => {
    const api = createFakeGamesApi(false, true);
    await api.setTarget('batches', 6, 'week', null, false);
    await expect(api.setMemberTarget('you@example.com', 3, null)).rejects.toThrow(/isn't a member/);
    api.setRole('member');
    await expect(api.resetMember('you@example.com')).rejects.toThrow(/Only HoDs/);
    await api.claimBatches(details);
    await api.saveStatus((await api.loadMine()).questions.map((q) => q.id), 'approved');
    api.setRole('hod');
    await api.setMemberTarget('meera.iyer@example.com', 9, 2);
    expect((await api.loadTarget())!.people!.find((p) => p.email === 'meera.iyer@example.com')).toMatchObject({ amount: 9, ownAmount: 9, ownMax: 2 });
    await api.clearTarget();
    await api.setTarget('batches', 6, 'week', null, false);
    expect((await api.loadTarget())!.people!.find((p) => p.email === 'meera.iyer@example.com')).toMatchObject({ amount: 6, ownAmount: null, ownMax: null });
  });
});
