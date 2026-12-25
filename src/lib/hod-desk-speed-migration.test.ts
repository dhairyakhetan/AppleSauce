import { readdirSync } from 'node:fs';

import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { fnText, read } from './handout-speed-harness';

/* 20261223120000_hod_desk_speed.sql and 20261223120500_hod_noise_index.sql only make the HOD desk quicker. One of the
   functions they rewrite (approval_paper_checks) also decides whether a paper may go live, so the old and the new
   functions run here on the same awkward papers and every word of every answer is compared. */
const DIR = 'supabase/migrations/';
const MAIN = '20261223120000_hod_desk_speed.sql';
const NOISE_INDEX = '20261223120500_hod_noise_index.sql';

const OLD: [string, string][] = [
  ['20261003100000_admin_paper_approval.sql', 'approval_question_state'],
  ['20261012900000_checks_need_a_person_verdict.sql', 'approval_person_verdict'],
  ['20261012330000_noise_citation_guard.sql', 'noise_text_hit'],
  ['20261012300000_precise_scanner_junk.sql', 'paper_noise_hits'],
  ['20261105000000_hod_not_printed_flags.sql', 'approval_header_values'],
  ['20261218100000_computer_clear.sql', 'approval_paper_checks'],
  ['20261113320000_hod_trail_and_handout_speed.sql', 'hod_paper_trail'],
  ['20261119400000_hod_live_copy_requests.sql', 'hod_desk_counts'],
];

/** hod_ready_papers was made with "create function" (its columns changed), which fnText does not look for. */
function oldReady(): string {
  const text = read(`${DIR}20261012310000_left_out_checks.sql`);
  const start = text.indexOf('create function public.hod_ready_papers()');
  return text.slice(start, text.indexOf('$$;', start) + 3);
}

const SCHEMA = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create function public.is_hod() returns boolean language sql stable as $$ select true $$;
  create table public.audit_papers (
    id uuid primary key, source text not null, live_bank_paper_id text, board text, class text, subject text, school text,
    exam_type text, year text, title text, max_marks numeric, allowed_time_minutes integer, instructions text,
    approval_state text, approval_kind text, queued_at timestamptz, publish_meta jsonb);
  create table public.audit_questions (
    id uuid primary key default gen_random_uuid(), paper_id uuid not null, ord integer not null, kind text not null,
    display_number text, instructions text, body text not null, figure jsonb, question_passed boolean not null,
    flag_reasons text[] not null default '{}', review_bucket text not null, checked_by_user uuid,
    set_aside_at timestamptz, computer_cleared_at timestamptz);
  create index audit_questions_paper_id_idx on public.audit_questions (paper_id);
  create table public.audit_figures (id uuid primary key default gen_random_uuid(), paper_id uuid, question_id uuid, status text not null);
  create index audit_figures_question_id_idx on public.audit_figures (question_id);
  create table public.audit_review_log (
    id bigint generated always as identity primary key, question_id uuid, action text, actor_user_id uuid, undone_at timestamptz);
  create index audit_review_log_question_id_idx on public.audit_review_log (question_id);
  create table public.bank_papers (id text primary key, is_published boolean not null);
  create table public.paper_submissions (id integer, status text);`;

/* 90 papers of up to 40 questions, from seeded random numbers, so a failure can be run again. */
const DATA = `
  select setseed(0.42);
  insert into public.bank_papers select 'b' || i, i % 3 > 0 from generate_series(1, 90) i;
  insert into public.audit_papers
  select md5('p' || i)::uuid,
         case when i % 11 = 0 then 'live_copy' else 'new_ocr' end,
         case when i % 4 = 0 then 'b' || i end,
         case when i % 13 > 0 then 'ICSE' end, 'Class X', (array['Maths','English',null])[1 + i % 3], case when i % 7 > 0 then 'School ' || i end,
         'Annual', case when i % 9 = 0 then 'year-unknown' else '2024' end, case when i % 5 = 0 then 'Paper ' || i end,
         case when i % 6 > 0 then 80 end, case when i % 8 > 0 then 120 end, case when i % 10 > 0 then 'Answer all.' end,
         (array['awaiting','awaiting','awaiting','approved',null,'rejected'])[1 + i % 6],
         case when i % 2 = 0 then 'new' end, timestamptz '2026-12-01' + make_interval(hours => i % 20),
         case when i % 3 = 0 then jsonb_build_object('school', 'From the HOD ' || i, 'marks', '40', 'time_not_printed', 'true') end
    from generate_series(1, 90) i;
  insert into public.audit_questions (id, paper_id, ord, kind, display_number, instructions, body, figure, question_passed, flag_reasons, review_bucket, checked_by_user, set_aside_at, computer_cleared_at)
  select md5('q' || i || '-' || k)::uuid, md5('p' || i)::uuid, k,
         case when r[1] < 0.1 then 'section' else 'question' end,
         case when r[2] < 0.9 then k::text end,
         case when r[3] < 0.02 then 'Scanned by CamScanner' when r[3] < 0.5 then 'Choose the right answer.' end,
         (array['Find the value of x.', 'Page 3 of 7 is torn. Explain.', 'Write an email to your friend.', 'State the law. www.papers.com',
                'Solve. P.T.O.', 'Source: www.history.org', 'Scanned with CamScanner', ''])[case when r[4] < 0.9 then 1 else 2 + floor(r[5] * 7)::int end],
         case when r[6] < 0.05 then '{"path": "a.png"}'::jsonb when r[6] < 0.1 then '{"note": "no path"}'::jsonb end,
         r[7] < case when i % 6 < 3 then 0.97 else 0.4 end,
         case when r[8] < 0.01 then array['noise_footer'] when r[8] < 0.1 then array['noisy', 'short_body'] else '{}' end,
         case when i % 10 = 0 then 'kid' when i % 5 = 0 then 'auto' else (array['kid','kid','escalated','admin','auto'])[1 + floor(r[9] * 5)::int] end,
         case when r[10] < case when i % 6 < 3 then 0.995 else 0.6 end then md5('u')::uuid end,
         case when r[11] < 0.06 then now() end,
         case when r[12] < 0.2 then now() end
    from generate_series(1, 90) i
   cross join lateral generate_series(1, (i * 7) % 41) k
   cross join lateral (select array_agg(random()) as r from generate_series(1, 12) where i > 0 and k > 0) x;
  insert into public.audit_figures (question_id, status)
  select id, case when random() < 0.7 then 'active' else 'replaced' end from public.audit_questions where random() < 0.08;
  insert into public.audit_review_log (question_id, action, actor_user_id, undone_at)
  select id, (array['checker_pass','admin_pass','checker_fix','ai_pass'])[1 + floor(random() * 4)::int],
         case when random() < 0.8 then md5('u')::uuid end, case when random() < 0.2 then now() end
    from public.audit_questions where random() < 0.4;
  insert into public.paper_submissions values (1, 'pending'), (2, 'approved');`;

describe('the quicker HOD desk', () => {
  let db: PGlite;
  type Answers = Record<'checks' | 'trail' | 'ready' | 'noise' | 'counts', unknown[]>;
  let before: Answers;
  let afterMain: Answers;
  let afterBoth: Answers;

  const ask = async (): Promise<Answers> => {
    const rows = async (sql: string) => (await db.query(sql)).rows;
    return {
      checks: await rows('select p.id, public.approval_paper_checks(p.id) as c from public.audit_papers p order by p.id'),
      trail: await rows('select * from public.hod_paper_trail()'),
      ready: await rows('select * from public.hod_ready_papers()'),
      noise: await rows('select p.id, n.* from public.audit_papers p cross join lateral public.paper_noise_hits(p.id) n order by p.id'),
      counts: await rows('select public.hod_desk_counts() as c'),
    };
  };

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(SCHEMA);
    for (const [file, name] of OLD) {
      await db.exec(fnText(file, name));
      if (name === 'approval_header_values') await db.exec('set check_function_bodies = off');
    }
    await db.exec(oldReady());
    await db.exec(DATA);
    before = await ask();
    await db.exec(read(DIR + MAIN));
    await db.exec(read(DIR + MAIN)); // safe to run twice
    afterMain = await ask();
    // PGlite cannot build any index concurrently ("tuple concurrently updated"), so the same index is made the plain way.
    await db.exec(read(DIR + NOISE_INDEX).replace('create index concurrently', 'create index'));
    afterBoth = await ask();
  }, 120_000);
  afterAll(() => db?.close());

  it('the made-up papers include every kind of answer', () => {
    const checks = (before.checks as { c: { key: string; ok: boolean; ai_only?: number; computer_cleared?: number; left_out?: number; open?: number }[] }[]).map((r) => r.c);
    for (const key of ['questions_checked', 'pictures_present', 'header_complete', 'scanner_junk_gone']) {
      for (const ok of [true, false]) {
        expect(checks.some((c) => c.some((x) => x.key === key && x.ok === ok)), `${key} ${ok}`).toBe(true);
      }
    }
    for (const n of ['ai_only', 'computer_cleared', 'left_out', 'open'] as const) expect(checks.some((c) => (c[0][n] ?? 0) > 0), n).toBe(true);
    const stages = new Set((before.trail as { stage: string }[]).map((r) => r.stage));
    expect([...stages].sort()).toEqual(['checking', 'live', 'needs_you', 'read', 'ready']);
    expect(new Set((before.ready as { all_ok: boolean }[]).map((r) => r.all_ok)).size).toBe(2);
    const reasons = new Set((before.noise as { reason: string }[]).map((r) => r.reason));
    expect(reasons.size).toBe(2);
  });

  it('gives the same answers, word for word, before and after both files', () => {
    for (const key of ['checks', 'trail', 'ready', 'noise', 'counts'] as const) {
      expect(before[key].length, key).toBeGreaterThan(0);
      expect(afterMain[key], `${key} after the first file`).toEqual(before[key]);
      expect(afterBoth[key], `${key} after both files`).toEqual(before[key]);
    }
  });

  const inside = (name: string, from: string, to: string) => {
    const f = fnText(MAIN, name);
    const i = f.indexOf(from);
    expect(i, `${name}: ${from}`).toBeGreaterThan(-1);
    return f.slice(i, f.indexOf(to, i) + to.length);
  };

  /* Nothing fails if these indexes stop being used: the desk only goes back to 11 seconds. So the plans are checked. */
  it('counts from the compact index and finds junk through its own index', async () => {
    await db.exec(`
      insert into public.audit_questions (paper_id, ord, kind, body, question_passed, review_bucket)
      select md5('p' || (i % 90))::uuid, i, 'question', repeat('Find the value of x. ', 20), true, 'auto' from generate_series(1, 8000) i;`);
    await db.exec('vacuum public.audit_questions'); // by itself: several statements together are one transaction
    await db.exec('analyze public.audit_questions');
    // PGlite keeps planning from its old notes after a tidy-up, so ask a fresh copy, as a new connection would.
    const fresh = new PGlite({ loadDataDir: await db.dumpDataDir('none') });
    await fresh.exec('set random_page_cost = 1.1'); // as on the live database
    const plan = async (sql: string) =>
      (await fresh.query<{ 'QUERY PLAN': string }>(`explain ${sql}`)).rows.map((r) => r['QUERY PLAN']).join('\n');
    const one = `'${(await db.query<{ id: string }>(`select md5('p8')::uuid as id`)).rows[0].id}'::uuid`;
    const trail = inside('hod_paper_trail', 'select case when q.question_passed', "q.kind = 'question'")
      .replace("ap.approval_state = 'awaiting'", 'true').replace('ap.id', one).replace(/--.*$/gm, '');
    const trailPlan = await plan(trail);
    expect(trailPlan).toContain('Index Only Scan using audit_questions_desk_idx');
    const counts = inside('approval_paper_checks', 'select case when q.question_passed', "q.kind = 'question'").replace('p_audit_paper_id', one);
    expect(await plan(counts)).toContain('Index Only Scan using audit_questions_desk_idx');
    const noise = inside('paper_noise_hits', 'select q.id,', 'order by q.ord, q.id').replace('p_audit_paper_id', one).replace(/--.*$/gm, '');
    expect(await plan(noise)).toContain('audit_questions_noise_idx');
    await fresh.close();
  }, 60_000);

  it('runs the checks once per paper in the Ready list', () => {
    expect(fnText(MAIN, 'hod_ready_papers')).toContain('approval_paper_checks(ap.id) as chk offset 0) k');
  });

  /* Postgres checks the right to run an index's function on every save, as the person saving. */
  it('lets the paper loader keep saving, and nobody else run the new function', async () => {
    await db.exec(`grant select, insert, update on public.audit_questions to service_role;
      set role service_role;
      insert into public.audit_questions (paper_id, ord, kind, body, question_passed, review_bucket)
      values (md5('p8')::uuid, 9999, 'question', 'Scanned with CamScanner', false, 'auto');
      update public.audit_questions set body = 'Clean now.' where ord = 9999;
      reset role;`);
    const can = async (role: string) =>
      (await db.query<{ ok: boolean }>(`select has_function_privilege('${role}', 'public.question_has_noise(text[], text, text)', 'EXECUTE') as ok`)).rows[0].ok;
    expect([await can('service_role'), await can('anon'), await can('authenticated')]).toEqual([true, false, false]);
  });

  it('keeps the doors as they were', () => {
    const sql = read(DIR + MAIN);
    for (const f of ['paper_noise_hits(uuid)', 'approval_paper_checks(uuid)', 'hod_paper_trail()', 'hod_ready_papers()']) {
      expect(sql).toContain(`revoke all on function public.${f} from public, anon, authenticated;`);
    }
    expect(sql.match(/^grant execute .*$/gm)).toEqual([
      'grant execute on function public.question_has_noise(text[], text, text) to service_role;',
      'grant execute on function public.noise_text_hit(text) to service_role;',
      'grant execute on function public.hod_paper_trail() to authenticated;',
      'grant execute on function public.hod_ready_papers() to authenticated;',
    ]);
  });
});

/* audit_questions_noise_idx stores the junk rule's answers. If the rule changes and the index is not rebuilt, the go-live
   check keeps using the old answers, silently. */
it('any later change to the scanner junk rule also rebuilds its index', () => {
  const later = readdirSync(DIR).filter((f) => f.endsWith('.sql') && f > NOISE_INDEX);
  for (const f of later) {
    const sql = read(DIR + f).toLowerCase();
    if (/function\s+public\.(noise_text_hit|question_has_noise)\s*\(/.test(sql.replace(/^\s*--.*$/gm, '').replace(/(revoke|grant|comment)[^;]*;/g, ''))) {
      expect(sql, `${f} changes the junk rule: add "reindex index concurrently public.audit_questions_noise_idx;"`).toMatch(
        /reindex index (concurrently )?public\.audit_questions_noise_idx/,
      );
    }
  }
});
