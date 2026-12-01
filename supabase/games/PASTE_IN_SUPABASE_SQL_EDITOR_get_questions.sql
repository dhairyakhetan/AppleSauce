-- Get questions: gives each HoD or admin a few batches to check, so two people never get the same one.
-- Paste this WHOLE file into the Supabase SQL editor of the project that has the games schema, and press Run. Once.
-- It adds two tables (claims, claim_log), three functions (claim_batches, claims_now, claim_stats) and makes
-- hod_set_status refuse a batch that was given to someone else (admins can still step in). Nothing existing is
-- changed except that one function, and nothing outside the games schema is touched. All or nothing: if anything
-- fails, nothing is kept. Read the stats afterwards with:  select jsonb_pretty(games.claim_stats());
-- To undo: drop table games.claim_log, games.claims; drop function games.claim_batches(text, int, text[], int),
--   games.claims_now(), games.claim_stats();  and run the hod_set_status from supabase/games/install.sql of before.

begin;

-- ---------------------------------------------------------------- checking batches: who has which

-- "Get questions": the batches a reviewer was given. One row per batch while somebody holds it, and the primary key is
-- what keeps two people from ever holding the same one. A hold ends when nothing in the batch is waiting, or after 12
-- hours (it can then be given to someone else).
create table games.claims (
  batch_id text primary key references games.batches on delete cascade,
  reviewer text not null,
  claimed_at timestamptz not null default now()
);
-- Every claim ever made, for the stats: who, which batch, how many questions, and the details they gave.
create table games.claim_log (
  id bigint generated always as identity primary key,
  reviewer text not null,
  batch_id text not null,
  questions int not null,
  board text,
  grade smallint,
  subjects text[] not null default '{}',
  claimed_at timestamptz not null default now()
);
create index claim_log_reviewer on games.claim_log (reviewer, claimed_at desc);

-- Gives the signed-in HoD or admin a few batches (up to p_want, 3 by default, counting any they still hold) whose every
-- waiting question is of their board and at or below their grade, never their own batch. Batches with one of their
-- subjects come first, then the highest grade, then the oldest. Two people pressing the button together are served one
-- after the other (the lock), so a batch can never go to both. Returns the batches just given and all they hold.
create function games.claim_batches(p_board text, p_grade int, p_subjects text[] default '{}', p_want int default 3) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me text := games.proven_email();
  want int := least(greatest(coalesce(p_want, 3), 1), 10);
  subs text[] := coalesce(p_subjects, '{}');
  have int;
  got text[] := '{}';
begin
  if not games.is_hod() then raise exception 'Only HoDs and admins can approve questions.'; end if;
  if p_grade is null or p_grade not between 1 and 12 then raise exception 'Pick your grade first.'; end if;
  if btrim(coalesce(p_board, '')) = '' then raise exception 'Pick your board first.'; end if;
  perform pg_advisory_xact_lock(hashtext('games.claim_batches'));
  select count(*) into have from games.claims c
  where c.reviewer = me and c.claimed_at > now() - interval '12 hours'
    and exists (select 1 from games.questions q where q.batch_id = c.batch_id and q.status = 'pending');
  if have < want then
    with free as (
      select b.batch_id, count(*)::int n
      from games.batches b
      join games.questions q on q.batch_id = b.batch_id and q.status = 'pending'
      left join games.claims c on c.batch_id = b.batch_id
      where b.teacher_email <> me and (c.batch_id is null or c.claimed_at <= now() - interval '12 hours')
      group by b.batch_id, b.sent_at
      having bool_and(lower(q.board) = lower(btrim(p_board))) and bool_and(q.class <= p_grade)
      order by bool_or(q.subject = any(subs)) desc, max(q.class) desc, b.sent_at, b.batch_id
      limit want - have
    ), took as (
      insert into games.claims (batch_id, reviewer) select f.batch_id, me from free f
      on conflict (batch_id) do update set reviewer = excluded.reviewer, claimed_at = now()
        where games.claims.claimed_at <= now() - interval '12 hours'
      returning batch_id
    ), logged as (
      insert into games.claim_log (reviewer, batch_id, questions, board, grade, subjects)
      select me, f.batch_id, f.n, btrim(p_board), p_grade, subs from free f join took t on t.batch_id = f.batch_id
      returning 1
    )
    select coalesce(array_agg(t.batch_id), '{}') into got from took t;
  end if;
  return jsonb_build_object('claimed', to_jsonb(got), 'holding', coalesce((
    select jsonb_agg(c.batch_id order by c.claimed_at, c.batch_id) from games.claims c
    where c.reviewer = me and c.claimed_at > now() - interval '12 hours'
      and exists (select 1 from games.questions q where q.batch_id = c.batch_id and q.status = 'pending')), '[]'));
end $$;

-- Who holds which waiting batch right now (their name, never their email), and which are the caller's. HoDs and admins.
create function games.claims_now() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not games.is_hod() then raise exception 'Only HoDs and admins can approve questions.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('batch_id', c.batch_id, 'reviewer', coalesce(t.name, 'Someone'), 'mine', c.reviewer = games.proven_email()) order by c.claimed_at)
    from games.claims c left join games.team t on t.email = c.reviewer
    where c.claimed_at > now() - interval '12 hours'
      and exists (select 1 from games.questions q where q.batch_id = c.batch_id and q.status = 'pending')), '[]');
end $$;

-- The stats, per reviewer: batches and questions given, and what they did with questions since. Admins. Read with:
--   select jsonb_pretty(games.claim_stats());
create function games.claim_stats() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if games.team_role() is distinct from 'admin' then raise exception 'Only a games admin can see the stats.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('reviewer', s.reviewer, 'name', t.name, 'batches', s.batches, 'questions', s.questions, 'last_claim', s.last_claim,
             'approved', (select count(*) from games.questions q where q.reviewed_by = s.reviewer and q.status = 'approved'),
             'sent_back', (select count(*) from games.questions q where q.reviewed_by = s.reviewer and q.status = 'rejected')) order by s.last_claim desc)
    from (select l.reviewer, count(*) batches, sum(l.questions) questions, max(l.claimed_at) last_claim from games.claim_log l group by l.reviewer) s
    left join games.team t on t.email = s.reviewer), '[]');
end $$;

-- Approve (approved), send back with a reason (rejected) or move back to waiting (pending). Returns what changed, what
-- was skipped, and how many are now waiting and approved. HoDs and admins.
create or replace function games.hod_set_status(ids text[], new_status text, reason text default '') returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  why text := btrim(coalesce(reason, ''));
  skipped text[] := '{}';
  done jsonb;
  holder text;
begin
  if not games.is_hod() then raise exception 'Only HoDs and admins can approve questions.'; end if;
  -- a batch that Get questions gave to someone else is theirs to check (an admin can still step in)
  if games.team_role() <> 'admin' then
    select coalesce(t.name, 'someone else') into holder
    from games.claims c join games.questions q on q.batch_id = c.batch_id left join games.team t on t.email = c.reviewer
    where q.question_id = any(ids) and c.reviewer <> games.proven_email() and c.claimed_at > now() - interval '12 hours' limit 1;
    if holder is not null then raise exception 'Some of these questions are in a batch that was given to % to check.', holder; end if;
  end if;
  if new_status is null or new_status not in ('pending', 'approved', 'rejected') then raise exception 'Unknown status.'; end if;
  if new_status = 'rejected' and why = '' then raise exception 'Say why the question is going back.'; end if;
  -- a sent-back question stays sent back while the same question (sent again) is waiting or approved
  if new_status <> 'rejected' then
    select coalesce(array_agg(t.question_id), '{}') into skipped
    from games.questions t
    where t.question_id = any(ids) and t.status = 'rejected' and (
      exists (select 1 from games.questions x
              where x.chapter_id = t.chapter_id and games.norm(x.question) = games.norm(t.question) and x.status <> 'rejected')
      or exists (select 1 from games.questions u
                 where u.question_id = any(ids) and u.status = 'rejected' and u.question_id < t.question_id
                   and u.chapter_id = t.chapter_id and games.norm(u.question) = games.norm(t.question)));
  end if;
  with changed as (
    update games.questions q
    set status = new_status,
        note = case when new_status = 'rejected' then why else '' end,
        reviewed_at = case when new_status = 'pending' then null else now() end,
        reviewed_by = case when new_status = 'pending' then null else games.proven_email() end,
        seen_at = null
    where q.question_id = any(ids) and q.question_id <> all(skipped)
      -- nothing to do when it already has this status (and this reason): its time and "seen" stay as they are
      and (q.status is distinct from new_status or (new_status = 'rejected' and q.note is distinct from why))
    returning q.question_id
  )
  select coalesce(jsonb_agg(changed.question_id), '[]') into done from changed;
  return jsonb_build_object('changed', done, 'skipped', to_jsonb(skipped),
    'waiting', (select count(*) from games.questions where status = 'pending'),
    'approved', (select count(*) from games.question_bank));
end $$;

-- Nobody reads or writes the new tables directly; the functions do it for them.
alter table games.claims enable row level security;
alter table games.claim_log enable row level security;
revoke all on games.claims, games.claim_log from public, anon, authenticated;

-- The new functions are for signed-in people only (each checks the team list itself).
revoke execute on function games.claim_batches(text, int, text[], int), games.claims_now(), games.claim_stats() from public, anon, authenticated;
grant execute on function games.claim_batches(text, int, text[], int), games.claims_now(), games.claim_stats() to authenticated;
revoke execute on function games.hod_set_status(text[], text, text) from public, anon;
grant execute on function games.hod_set_status(text[], text, text) to authenticated;

commit;

-- The check: it should say ok in all four rows.
select 'tables' as what, case when to_regclass('games.claims') is not null and to_regclass('games.claim_log') is not null then 'ok' else 'MISSING' end as result
union all select 'functions', case when (select count(*) from pg_proc where pronamespace = 'games'::regnamespace and proname in ('claim_batches', 'claims_now', 'claim_stats')) = 3 then 'ok' else 'MISSING' end
union all select 'closed to signed-out', case when not has_function_privilege('anon', 'games.claim_batches(text, int, text[], int)', 'execute') and not has_table_privilege('anon', 'games.claims', 'select') then 'ok' else 'OPEN' end
union all select 'guard on approving', case when pg_get_functiondef('games.hod_set_status(text[], text, text)'::regprocedure) like '%given to%' then 'ok' else 'MISSING' end;
