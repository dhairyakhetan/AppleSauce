import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { read } from './handout-speed-harness';

/* 20261223110000_paper_counts_cold.sql (first written in 20261223100000_paper_counts_faster.sql). The function has two paths (one paper, all papers) that must never disagree, so
   both run here on an in-memory database full of awkward papers and are compared with a plain count written below. */
const MIGRATION = 'supabase/migrations/20261223110000_paper_counts_cold.sql';
const FLAGS = ['figure_missing', 'ocr_junk'];

type Rec = { status: string; flags: string[]; aside: boolean; age: number; kind: string };
type Q = { id: string; parent: string | null; recs: Rec[] };
type Paper = { id: string; subject: string; review: boolean; live: boolean; qs: Q[] };

/** Small repeatable random numbers, so a failure can be run again. */
function rng(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
}

function makePapers(): Paper[] {
  const r = rng(20261223);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  return Array.from({ length: 60 }, (_, i) => {
    const qs: Q[] = [];
    for (let k = 0; k < Math.floor(r() * 12); k++) {
      const recs: Rec[] = Array.from({ length: pick([0, 1, 1, 1, 2, 3]) }, (_x, age) => ({
        status: pick(['passed', 'needs_check', 'flagged']),
        flags: pick([[], [], ['some_other_note'], [FLAGS[0]], [FLAGS[1], 'some_other_note']]),
        aside: r() < 0.15,
        age,
        kind: r() < 0.9 ? 'question' : 'figure',
      }));
      qs.push({ id: `p${i}q${k}`, parent: k > 0 && r() < 0.3 ? `p${i}q${Math.floor(r() * k)}` : null, recs });
    }
    return { id: `p${i}`, subject: pick(['Mathematics', 'Mathematics', 'English', 'Physics']), review: r() < 0.3, live: r() < 0.9, qs };
  });
}

const isStem = (p: Paper, q: Q) => p.qs.some((c) => c.parent === q.id);
const questions = (p: Paper) => p.qs.filter((q) => !isStem(p, q));
function isHeld(q: Q): boolean {
  const newest = q.recs.filter((x) => x.kind === 'question').sort((a, b) => a.age - b.age)[0];
  return !!newest && newest.status !== 'passed' && (newest.aside || newest.flags.some((f) => FLAGS.includes(f)));
}
const expected = (p: Paper) =>
  p.subject !== 'Mathematics' && p.review ? questions(p).length : questions(p).filter((q) => !isHeld(q)).length;

describe('how many questions a paper says it has', () => {
  const papers = makePapers();
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon nologin; create role authenticated nologin;
      create table public.bank_papers (id text primary key, subject text not null, needs_review boolean not null, is_published boolean not null, question_count integer not null);
      create table public.bank_questions (id text primary key, paper_id text not null, parent_question_id text);
      create table public.audit_questions (id serial primary key, live_bank_question_id text, kind text not null, status text not null, flag_reasons text[] not null, set_aside_at timestamptz, updated_at timestamptz not null);
      create function public.question_hold_flags() returns text[] language sql immutable as $$ select array['${FLAGS.join("','")}']::text[] $$;`);
    for (const p of papers) {
      await db.query('insert into public.bank_papers values ($1, $2, $3, $4, $5)', [p.id, p.subject, p.review, p.live, questions(p).length]);
      for (const q of p.qs) {
        await db.query('insert into public.bank_questions values ($1, $2, $3)', [q.id, p.id, q.parent]);
        for (const a of q.recs) {
          await db.query(
            `insert into public.audit_questions (live_bank_question_id, kind, status, flag_reasons, set_aside_at, updated_at)
             values ($1, $2, $3, $4, case when $5 then now() end, timestamptz '2026-12-01' - make_interval(days => $6))`,
            [q.id, a.kind, a.status, a.flags, a.aside, a.age],
          );
        }
      }
    }
    await db.exec(read(MIGRATION));
  }, 60_000);
  afterAll(() => db?.close());

  const ask = async (arg: string | null) =>
    (await db.query<{ paper_id: string; visible: number }>('select * from public.bank_paper_visible_counts($1) order by paper_id', [arg])).rows;

  it('the made-up papers include every awkward case', () => {
    const live = papers.filter((p) => p.live);
    expect(live.some((p) => p.qs.some((q) => isStem(p, q) && isHeld(q)))).toBe(true);
    expect(live.some((p) => p.subject === 'Mathematics' && questions(p).some(isHeld))).toBe(true);
    expect(live.some((p) => p.subject !== 'Mathematics' && p.review && questions(p).some(isHeld))).toBe(true);
    expect(live.some((p) => p.subject !== 'Mathematics' && !p.review && questions(p).some(isHeld))).toBe(true);
    expect(papers.some((p) => !p.live)).toBe(true);
  });

  it('all papers at once: questions a reader can see, without shared passages', async () => {
    const want = papers.filter((p) => p.live).map((p) => ({ paper_id: p.id, visible: expected(p) }));
    expect(await ask(null)).toEqual(want.sort((a, b) => (a.paper_id < b.paper_id ? -1 : 1)));
  });

  it('one paper gives the same number as all papers, and nothing for a paper that is not live', async () => {
    const all = new Map((await ask(null)).map((x) => [x.paper_id, x.visible]));
    for (const p of papers) {
      expect(await ask(p.id), p.id).toEqual(p.live ? [{ paper_id: p.id, visible: all.get(p.id) }] : []);
    }
    expect(await ask('no-such-paper')).toEqual([]);
  });

  /* The count runs cold in every build. Without the small index it opens thousands of pages and passes the 3 second
     limit, and nothing else fails, so the plan itself is checked here. */
  it('finds the held questions through the small index, not by reading the whole table', async () => {
    const sql = read(MIGRATION);
    const flagged = sql.slice(sql.indexOf('with flagged as materialized (') + 30, sql.indexOf('), held as'));
    await db.exec(`
      insert into public.audit_questions (live_bank_question_id, kind, status, flag_reasons, updated_at)
      select 'x' || i, 'question', 'passed', '{}', now() from generate_series(1, 20000) i;
      analyze public.audit_questions;`);
    const plan = (await db.query<{ 'QUERY PLAN': string }>(`explain ${flagged}`)).rows.map((row) => row['QUERY PLAN']).join('\n');
    expect(plan).toContain('audit_questions_live_flagged_idx');
    expect(plan).not.toContain('Seq Scan');
  });

  it('keeps the door as it was: definer, pinned search path, closed by name, then opened to readers', () => {
    const sql = read(MIGRATION);
    expect(sql).toMatch(/security definer\s+set search_path to 'public', 'pg_temp'/);
    expect(sql).toContain('revoke all on function public.bank_paper_visible_counts(text) from public, anon, authenticated;');
    expect(sql).toContain('grant execute on function public.bank_paper_visible_counts(text) to anon, authenticated;');
  });
});
