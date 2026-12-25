import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { dataSql, fnText, makeDb } from './handout-speed-harness';

/* 20261223130000_checker_speed_and_reads.sql rewrites the two rules that decide whether a question can be handed to a
   checker. They must give the old answer for every question, so both versions run here on the same awkward papers. */
const NEW = '20261223130000_checker_speed_and_reads.sql';
const HELD_FN = ['20261127100000_checker_audit_fixes.sql', 'verifier_question_waiting'] as const;

type Row = { id: string; can_check: boolean; waiting: boolean };
const ANSWERS = `
  select q.id, coalesce(public.checker_question_servable(q), false) as can_check,
         coalesce(public.verifier_question_waiting(q), false) as waiting
    from public.audit_questions q order by q.id`;

describe('checker speed migration', () => {
  let db: PGlite;
  let before: Row[];
  let after: Row[];
  let unsure = 0;

  beforeAll(async () => {
    db = await makeDb('old');
    await db.exec(dataSql(60, 4));
    await db.exec(fnText(...HELD_FN));
    // The awkward cases the made-up data has few of: words missing but the checked page is stored, and an old pipeline.
    await db.exec(`
      update public.audit_questions set body = '', flag_reasons = array['incomplete_text'],
             source = coalesce(source, '{}'::jsonb) || '{"page_verified": "true", "page": "1"}'::jsonb
       where id in (select id from public.audit_questions order by id limit 80);
      update public.audit_questions set source = coalesce(source, '{}'::jsonb) || '{"pipeline": "english_w14"}'::jsonb
       where id in (select id from public.audit_questions order by id desc limit 40);
      update public.audit_questions set source = coalesce(source, '{}'::jsonb) || '{"page": "not a page"}'::jsonb
       where id in (select id from public.audit_questions order by id offset 200 limit 40);`);
    before = (await db.query<Row>(ANSWERS)).rows;
    unsure = (await db.query("select 1 from public.audit_questions q where public.checker_question_servable(q) is null and q.kind = 'question'")).rows.length;
    await db.exec(fnText(NEW, 'checker_question_servable'));
    await db.exec(fnText(NEW, 'verifier_question_waiting'));
    after = (await db.query<Row>(ANSWERS)).rows;
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  it('gives the old answer for every question', () => {
    expect(after).toEqual(before);
  });

  it('was tried on a mix of answers, not on one kind only', () => {
    expect(before.length).toBeGreaterThan(1500);
    expect(before.filter((r) => r.can_check).length).toBeGreaterThan(100);
    expect(before.filter((r) => r.waiting).length).toBeGreaterThan(50);
    expect(before.filter((r) => !r.can_check && !r.waiting).length).toBeGreaterThan(100);
    expect(unsure).toBeGreaterThan(0); // the picture rule has no answer when no page is noted
  });
});
