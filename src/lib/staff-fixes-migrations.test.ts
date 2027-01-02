import type { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { as, CHECKER, HOD, makeStaffDb, migration } from './staff-db-harness';

/* The 31 Dec 2026 database files for the checker and HOD screens, run on an in-memory copy of the live functions: what was
   wrong before, what is right after, that a second run changes nothing, and that the undo in each file really undoes it. */
let db: PGlite;
beforeEach(async () => { db = await makeStaffDb(); }, 60_000);
afterEach(async () => { await db.close(); });

const PAPER = '00000000-0000-4000-8000-00000000a001';
const Q = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const PICTURE = { page: 2, page_verified: true, snippet_object: 'snips/a.png', align_score: 0.98 };

async function one<T>(sql: string, args: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, args)).rows[0];
}
async function paper(extra = ''): Promise<void> {
  await db.exec(`insert into public.audit_papers (id, source, subject, class, school, page_count) values ('${PAPER}', 'new_ocr', 'Physics', 'X', 'Hill Road School', 4);
    insert into public.checker_assignments (audit_paper_id, user_id) values ('${PAPER}', '${CHECKER}');${extra}`);
}
interface Row { bucket?: string; passed?: boolean; source?: object | null; marks?: number | null; number?: string | null; body?: string; options?: unknown }
async function question(n: number, r: Row = {}): Promise<string> {
  await db.query(
    `insert into public.audit_questions (id, paper_id, ord, kind, body, display_number, marks, review_bucket, question_passed, status, source, options)
     values ($1, $2, $3, 'question', $4, $5, $6, $7, $8, 'flagged', $9, $10)`,
    [Q(n), PAPER, n, r.body ?? 'State the law of refraction.', r.number === undefined ? String(n) : r.number, r.marks === undefined ? 2 : r.marks,
     r.bucket ?? 'kid', r.passed ?? false, JSON.stringify(r.source === undefined ? PICTURE : r.source), r.options ? JSON.stringify(r.options) : null],
  );
  return Q(n);
}
const get = (id: string) => one<{ marks: string | null; display_number: string | null; body: string; version: number; question_passed: boolean; review_bucket: string; source: Record<string, unknown> | null; ord: number; options: unknown }>(
  'select * from public.audit_questions where id = $1', [id]);

/** Every function of ours by name and signature, with its text (line ends and trailing blanks aside). */
async function functions(): Promise<Record<string, string>> {
  const { rows } = await db.query<{ sig: string; src: string }>(`
    select p.oid::regprocedure::text as sig, pg_get_functiondef(p.oid) as src
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`);
  return Object.fromEntries(rows.map((r) => [r.sig, r.src.replace(/\r/g, '')]));
}
function undoOf(file: string): string {
  const m = /\/\* UNDO[^\n]*\n([\s\S]*?)\*\/\s*$/.exec(migration(file));
  if (!m) throw new Error(`no undo in ${file}`);
  return m[1];
}

const FILES = [
  '20261231150000_checker_clear_marks_and_number.sql',
  '20261231150100_split_keeps_the_page_and_can_repeat.sql',
  '20261231150200_send_back_only_what_students_can_check.sql',
  '20261231150500_undo_options_ask_after_pass_ai_count.sql',
  '20261231150600_publish_anyway_keeps_the_open_questions_place.sql',
  '20261231150700_checkers_tab_counts_each_question_once.sql',
];

describe.each(FILES)('%s', (file) => {
  it('can run twice, stays closed to visitors, and its undo puts every function back', async () => {
    const before = await functions();
    await db.exec(migration(file));
    const after = await functions();
    expect(after).not.toEqual(before);
    await db.exec(migration(file));
    expect(await functions()).toEqual(after);
    for (const sig of Object.keys(after).filter((s) => after[s] !== before[s])) {
      const r = await one<{ anon: boolean; config: string[]; secdef: boolean }>(
        `select has_function_privilege('anon', $1::regprocedure, 'execute') as anon, proconfig as config, prosecdef as secdef from pg_proc where oid = $1::regprocedure`, [sig]);
      expect({ sig, ...r, config: r.config?.join() }).toMatchObject({ sig, anon: false, secdef: true, config: expect.stringContaining('search_path=public, pg_temp') });
    }
    await db.exec(undoOf(file));
    expect(await functions()).toEqual(before);
  });
});

it('all the files run one after the other, twice, and all undo', async () => {
  const before = await functions();
  for (const file of [...FILES, ...FILES]) await db.exec(migration(file));
  for (const file of [...FILES].reverse()) await db.exec(undoOf(file));
  expect(await functions()).toEqual(before);
});

describe('an emptied Marks or Number box (20261231150000)', () => {
  const save = (id: string, version: number, marks: number | null, clear?: string[]) =>
    db.query(
      `select public.verifier_verdict_and_next(p_action => 'fix', p_question_id => $1, p_paper_id => $2, p_expected_version => $3, p_marks => $4${clear ? ', p_clear => $5' : ''}) as r`,
      clear ? [id, PAPER, version, marks, clear] : [id, PAPER, version, marks],
    );

  it('was kept before, is stored as none after, and Undo puts it back', async () => {
    await paper();
    const id = await question(1);
    await as(db, CHECKER, 'checker');
    await save(id, 1, null);
    expect((await get(id)).marks).toBe('2'); // "Saved.", and the wrong marks are still there

    await db.exec(migration(FILES[0]));
    const second = await question(2);
    await save(second, 1, null, ['marks', 'display_number']);
    expect(await get(second)).toMatchObject({ marks: null, display_number: null, body: 'State the law of refraction.', question_passed: true, version: 2 });
    expect((await one<{ before: object }>(`select before from public.audit_review_log where question_id = $1 and action = 'checker_fix'`, [second])).before)
      .toMatchObject({ marks: 2, display_number: '2' });

    await db.query('select public.verifier_undo_last($1)', [PAPER]);
    expect(await get(second)).toMatchObject({ marks: '2', display_number: '2', question_passed: false });
  });

  it('a call that names no box still keeps what was not changed, and only those two boxes can be named', async () => {
    await db.exec(migration(FILES[0]));
    await paper();
    const id = await question(1);
    await as(db, CHECKER, 'checker');
    await expect(save(id, 1, null, ['body'])).rejects.toThrow(/Only the marks/);
    await save(id, 1, 3);
    expect(await get(id)).toMatchObject({ marks: '3', display_number: '1' });
  });
});

describe('splitting a question (20261231150100)', () => {
  const split = (id: string, body: string, at: number) =>
    one<{ second_id: string }>('select second_id from public.checker_split_question($1, $2, $3)', [id, body, at]).then((r) => r.second_id);
  const servable = async (id: string) =>
    (await one<{ ok: boolean }>('select public.checker_question_servable(q) as ok from public.audit_questions q where id = $1', [id])).ok;
  const THREE = 'Name one lens. Name one mirror. Name one prism.';

  it('lost the page of the second half before; keeps it now, and the first half can be split again', async () => {
    await paper(`insert into public.audit_paper_pages (audit_paper_id, page, object_path) values ('${PAPER}', 2, 'p2.png');`);
    const lost = await question(1, { body: THREE, source: { page: 2, page_verified: true } });
    await as(db, CHECKER, 'checker');
    const lostHalf = await split(lost, THREE, 31);
    expect(await servable(lost)).toBe(true);
    expect(await servable(lostHalf)).toBe(false); // nobody is ever given this one

    await db.exec(migration(FILES[1]));
    const id = await question(5, { body: THREE, source: { page: 2, page_verified: true, swarm: { verdict: 'ok' } } });
    const third = await split(id, THREE, 31);
    const second = await split(id, 'Name one lens. Name one mirror.', 14);
    for (const x of [id, second, third]) expect(await servable(x)).toBe(true);
    expect((await get(third)).source).toEqual({ page: 2, page_verified: true });
    const rows = (await db.query<{ body: string }>(`select body from public.audit_questions where ord >= 5 order by ord`)).rows;
    expect(rows.map((r) => r.body)).toEqual(['Name one lens.', ' Name one mirror.', ' Name one prism.']);
  });

  it('a paper that is already on the site still takes one split at a time', async () => {
    await db.exec(migration(FILES[1]));
    await paper(`update public.audit_papers set live_bank_paper_id = 'x';`);
    const id = await question(1, { body: THREE });
    await as(db, CHECKER, 'checker');
    await split(id, THREE, 31);
    await expect(split(id, 'Name one lens. Name one mirror.', 14)).rejects.toThrow(/unapplied split/);
  });
});

describe('sending work back to the students (20261231150200)', () => {
  const NO_PICTURE = { page: 3 };
  const piles = async () => (await db.query<{ ord: number; review_bucket: string }>('select ord, review_bucket from public.audit_questions order by ord')).rows
    .map((r) => `${r.ord} ${r.review_bucket}`);

  it('a whole paper: a question no checker can be shown comes to the HOD instead of being stuck', async () => {
    await paper(`update public.audit_papers set approval_state = 'awaiting', approval_kind = 'new';`);
    await question(1, { passed: true });
    await question(2, { passed: true, bucket: 'admin', source: NO_PICTURE });
    await as(db, HOD, 'hod');
    await db.exec('begin');
    await db.query(`select public.hod_send_paper_back_to_checking($1, 'The pictures look wrong')`, [PAPER]);
    expect(await piles()).toEqual(['1 kid', '2 kid']); // 2 is given to nobody
    await expect(db.query(`select public.hod_set_question_state($1, 'pass')`, [Q(2)])).rejects.toThrow(/still with the student checkers/);
    await db.exec('rollback');

    await db.exec(migration(FILES[2]));
    const { r } = await one<{ r: object }>(`select public.hod_send_paper_back_to_checking($1, 'The pictures look wrong') as r`, [PAPER]);
    expect(r).toMatchObject({ reopened: 2, to_hod: 1 });
    expect(await piles()).toEqual(['1 kid', '2 admin']);
    await db.query(`select public.hod_set_question_state($1, 'pass')`, [Q(2)]);
    expect((await get(Q(2))).question_passed).toBe(true);
  });

  it('one question: refused when another HOD settled it, or when the students cannot be shown it', async () => {
    await db.exec(migration(FILES[2]));
    await paper();
    await question(1, { bucket: 'escalated' });
    await question(2, { bucket: 'escalated', source: NO_PICTURE });
    await question(3, { bucket: 'escalated' });
    await as(db, HOD, 'hod');
    const back = (n: number) => db.query('select public.hod_send_back($1, null)', [Q(n)]);
    await back(1);
    await expect(back(2)).rejects.toThrow(/picture of its page is missing/);
    await db.query(`select public.hod_set_question_state($1, 'pass')`, [Q(3)]);
    await expect(back(3)).rejects.toThrow(/Another HOD already passed/);
    await expect(db.query(`select public.hod_set_question_state($1, 'set_aside', 'Torn')`, [Q(3)])).rejects.toThrow(/Another HOD already passed/);
    expect(await piles()).toEqual(['1 kid', '2 escalated', '3 escalated']);
  });

  it('a question on the Ready list can still be left out and put back', async () => {
    await db.exec(migration(FILES[2]));
    await paper(`update public.audit_papers set approval_state = 'awaiting', approval_kind = 'new';`);
    const id = await question(1, { passed: true });
    await as(db, HOD, 'hod');
    await db.query(`select public.hod_set_question_state($1, 'set_aside', 'Torn')`, [id]);
    await db.query(`select public.hod_set_question_state($1, 'reopen')`, [id]);
    expect((await get(id)).question_passed).toBe(true);
  });

  it('one question the computer cleared: comes to the HOD when no checker can be shown it', async () => {
    await db.exec(migration(FILES[2]));
    await paper();
    await question(1, { passed: true, bucket: 'none', source: NO_PICTURE });
    await db.exec(`update public.audit_questions set computer_cleared_at = now(), computer_cleared_run = 'run'`);
    await as(db, HOD, 'hod');
    const { r } = await one<{ r: object }>('select public.hod_send_back_cleared($1, null) as r', [Q(1)]);
    expect(r).toMatchObject({ to_hod: true, off_ready: false });
    expect(await piles()).toEqual(['1 admin']);
  });
});

describe('undo, asking twice and the Send to AI number (20261231150500)', () => {
  const OLD = ['(a) lens', '(b) prsm'];
  const NEW = ['(a) lens', '(b) prism'];
  const setOptions = (id: string, version: number, options: string[]) =>
    one<{ v: number }>('select public.verifier_set_options($1, $2, $3) as v', [id, version, JSON.stringify(options)]).then((r) => r.v);
  const verdict = (action: string, id: string, version: number | null, body: string | null = null, reason: string | null = null) =>
    db.query('select public.verifier_verdict_and_next(p_action => $1, p_question_id => $2, p_paper_id => $3, p_expected_version => $4, p_body => $5, p_reason => $6)', [
      action, id, PAPER, version, body, reason,
    ]);
  const undo = () => db.query('select public.verifier_undo_last($1)', [PAPER]);

  it('Undo left the changed option in place before; now the words and the option both go back', async () => {
    await paper();
    const id = await question(1, { body: 'Pick one.', options: OLD });
    await as(db, CHECKER, 'checker');
    await verdict('fix', id, await setOptions(id, 1, NEW), 'Pick one of these.');
    await undo();
    expect(await get(id)).toMatchObject({ body: 'Pick one.', options: NEW });

    await db.exec(migration(FILES[3]));
    const both = await question(2, { body: 'Pick one.', options: OLD });
    await verdict('fix', both, await setOptions(both, 1, NEW), 'Pick one of these.');
    await undo();
    expect(await get(both)).toMatchObject({ body: 'Pick one.', options: OLD, question_passed: false });
    // Only the option was changed.
    const only = await question(3, { body: 'Pick one.', options: OLD });
    await verdict('fix', only, await setOptions(only, 1, NEW), 'Pick one.');
    await undo();
    expect(await get(only)).toMatchObject({ body: 'Pick one.', marks: '2', display_number: '3', options: OLD, question_passed: false });
  });

  it('an option changed for an earlier answer stays when only the later fix is undone', async () => {
    await db.exec(migration(FILES[3]));
    await paper();
    const id = await question(1, { body: 'Pick one.', options: OLD });
    await as(db, CHECKER, 'checker');
    await verdict('fix', id, await setOptions(id, 1, NEW), 'Pick one.');
    await db.exec(`update public.audit_questions set question_passed = false`); // sent back to be checked again
    await verdict('fix', id, (await get(id)).version, 'Pick one of these.');
    await undo();
    expect(await get(id)).toMatchObject({ body: 'Pick one.', options: NEW });
  });

  it('asking the HOD about an answered question went nowhere before; now it is refused and nothing changes', async () => {
    await paper();
    await as(db, CHECKER, 'checker');
    const lost = await question(1);
    await verdict('pass', lost, 1);
    await verdict('ask_help', lost, null, null, 'please look');
    expect(await get(lost)).toMatchObject({ review_bucket: 'escalated', question_passed: true }); // in no list

    await db.exec(migration(FILES[3]));
    const id = await question(2);
    await verdict('pass', id, 1);
    for (const action of ['ask_help', 'ask_ai_redo']) await expect(verdict(action, id, null, null, 'please look')).rejects.toMatchObject({ code: '40001' });
    expect(await get(id)).toMatchObject({ review_bucket: 'kid', question_passed: true });
    const open = await question(3);
    await verdict('ask_help', open, null, null, 'please look');
    expect(await get(open)).toMatchObject({ review_bucket: 'escalated', question_passed: false });
  });

  it('a settled question leaves the Send to AI number and list', async () => {
    await paper();
    for (const n of [1, 2, 3, 4]) await question(n, { bucket: 'escalated', passed: n === 2 });
    await db.exec(`update public.audit_questions set ai_redo_state = case when ord = 4 then 'redone' else 'approved' end;
      update public.audit_questions set set_aside_at = now() where ord = 3;`);
    await as(db, HOD, 'hod');
    const seen = async () => ({
      n: (await one<{ n: number }>('select public.hod_ai_redo_count() as n')).n,
      ids: (await one<{ l: { id: string }[] }>('select public.hod_ai_redo_list() as l')).l.map((x) => x.id),
    });
    expect(await seen()).toMatchObject({ n: 3 });
    await db.exec(migration(FILES[3]));
    expect(await seen()).toEqual({ n: 1, ids: [Q(1), Q(4)] });
  });
});

describe('the repair the owner runs (20261231151500)', () => {
  const REPAIR = '20261231151500_REPAIR_questions_nobody_can_check.sql';
  it('moves only questions that were sent back and that no checker can be shown, once, and can be undone', async () => {
    await paper();
    await question(1);
    for (const n of [2, 3]) await question(n, { source: { page: 3 } });
    // 1 and 2 were sent back by an HOD; 3 is a new question still waiting for its page.
    for (const n of [1, 2]) {
      await db.query(`insert into public.audit_review_log (paper_id, question_id, action) values ($1, $2, 'hod_reopen_for_checking')`, [PAPER, Q(n)]);
    }
    const state = async () => (await db.query('select id, review_bucket, version, body, question_passed from public.audit_questions order by ord')).rows;
    const before = await state();
    await db.exec(migration(REPAIR));
    const after = await state();
    expect(after).toEqual(before.map((r, i) => (i === 1 ? { ...(r as object), review_bucket: 'admin' } : r)));
    await db.exec(migration(REPAIR));
    expect(await state()).toEqual(after);
    expect(await one(`select count(*)::int as n from public.audit_review_log where action = 'repair_to_hod'`)).toEqual({ n: 1 });
    await db.exec(undoOf(REPAIR));
    expect(await state()).toEqual(before);
  });
});

describe('one number for a checker on both screens (20261231150700)', () => {
  it('counted answers before, counts questions after, the same as the checker page', async () => {
    await paper();
    await db.exec(`insert into auth.users values ('${CHECKER}', 'ananya@example.org'); insert into public.paper_checkers (user_id) values ('${CHECKER}');`);
    const ids = [await question(1), await question(2), await question(3)];
    const log = (id: string, action: string) =>
      db.query('insert into public.audit_review_log (paper_id, question_id, action, actor_user_id) values ($1, $2, $3, $4)', [PAPER, id, action, CHECKER]);
    await log(ids[0], 'checker_pass');
    await log(ids[0], 'checker_fix');
    await log(ids[0], 'checker_fix');
    await log(ids[1], 'checker_ask_ai_redo');
    await log(ids[2], 'checker_skip');
    const screens = async () => {
      await as(db, HOD, 'hod');
      const hod = await one<Record<string, number>>('select reviewed_today, reviewed_7d, reviewed_all, passed_as_is, edited, skipped from public.hod_team()');
      await as(db, CHECKER, 'checker');
      return { hod, mine: Number((await one<{ total_count: string }>('select total_count from public.checker_my_stats()')).total_count) };
    };
    expect(await screens()).toEqual({ hod: { reviewed_today: 3, reviewed_7d: 3, reviewed_all: 3, passed_as_is: 1, edited: 2, skipped: 1 }, mine: 2 });
    await db.exec(migration(FILES[5]));
    expect(await screens()).toEqual({ hod: { reviewed_today: 2, reviewed_7d: 2, reviewed_all: 2, passed_as_is: 1, edited: 1, skipped: 1 }, mine: 2 });
  });
});

describe('a question left open by Publish anyway (20261231150600)', () => {
  const publishAnyway = async () => {
    await db.exec(`update public.audit_papers set approval_state = 'awaiting', approval_kind = 'new',
      publish_meta = '{"school": "Hill Road School", "cls": "X", "subject": "Physics", "board": "ICSE"}'`);
    await db.exec(`select set_config('shikshaq.publish_override', 'on', false)`);
    await db.query('select public.approval_publish_paper($1)', [PAPER]);
    await db.exec(`select set_config('shikshaq.publish_override', '', false)`);
  };
  const site = async () => (await db.query<{ row: string }>("select ord || ' ' || body as row from public.bank_questions order by ord")).rows.map((r) => r.row);
  const pass = (id: string) => db.query("select public.hod_set_question_state($1, 'pass')", [id]);

  beforeEach(async () => {
    await paper();
    await question(1, { passed: true, body: 'One.' });
    await question(2, { bucket: 'escalated', body: 'Two.' });
    await question(3, { passed: true, body: 'Three.' });
    await as(db, HOD, 'hod');
  });

  it('was marked passed and never reached the site before; now it takes its own place', async () => {
    await publishAnyway();
    await pass(Q(2));
    expect(await get(Q(2))).toMatchObject({ question_passed: true, live_bank_question_id: null });
    expect(await site()).toEqual(['0 One.', '1 Three.']);
  });

  it('keeps the place after, so passing it puts it between its neighbours', async () => {
    await db.exec(migration(FILES[4]));
    await publishAnyway();
    expect(await site()).toEqual(['0 One.', '2 Three.']);
    await pass(Q(2));
    expect(await site()).toEqual(['0 One.', '1 Two.', '2 Three.']);
    expect(await one('select question_count, marks::int as marks from public.bank_papers')).toEqual({ question_count: 3, marks: 6 });
  });

  it('a paper published before this file: refused, and the question stays with the HOD', async () => {
    await publishAnyway();
    await db.exec(migration(FILES[4]));
    await expect(pass(Q(2))).rejects.toMatchObject({ code: '55000' });
    expect(await get(Q(2))).toMatchObject({ question_passed: false, review_bucket: 'escalated' });
  });
});
