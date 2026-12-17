-- Shikshaq games: a held batch goes back 2 minutes after the page stops renewing it, not 15 (11 December 2026).
-- For a database that ALREADY ran games_update.sql and games_skip_and_memory.sql (run those first, then this; running either of
-- them again afterwards puts it back to 15 minutes). Paste the whole file into the Supabase SQL editor and press Run.
-- Only the games schema is touched: three functions are replaced, with "15 minutes" changed to "2 minutes" and nothing else.
-- No table and no row is changed. It runs as one transaction (all or nothing) and is safe to run twice.
-- Take a backup first: the games schema cannot be restored once changed.
-- The page renews every 45 seconds while it is open and gives the batches back itself after 5 minutes with nothing touched.
-- Until this is run the page still works: a closed page's batches just go back after 15 minutes instead of 2.

begin;

create or replace function games.my_waiting() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not games.can_approve() then raise exception 'Only people on the games team can approve questions.'; end if;
  return (
    select coalesce(jsonb_agg((to_jsonb(q) - 'reviewed_by' - 'seen_at') || jsonb_build_object('sent_at', b.sent_at) order by b.sent_at, b.batch_id, q.question_id), '[]')
    from games.claims c
    join games.batches b on b.batch_id = c.batch_id
    join games.questions q on q.batch_id = c.batch_id and q.status = 'pending'
    where c.reviewer = games.proven_email() and c.seen_at > now() - interval '2 minutes'
  );
end $$;

create or replace function games.claim_batches(p_board text, p_grade int, p_subjects text[] default '{}', p_want int default 3, p_other boolean default false, p_skip text[] default '{}') returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me text := games.proven_email();
  want int := least(greatest(coalesce(p_want, 3), 1), 3); -- a few at a time, never more
  subs text[] := coalesce(p_subjects, '{}');
  other boolean := coalesce(p_other, false);
  skips text[] := (coalesce(p_skip, '{}'))[1:500]; -- batches this person skipped (kept on their own device), never given to them; at most 500 are read
  have int;
  got text[] := '{}';
  nxt text;
begin
  if not games.can_approve() then raise exception 'Only people on the games team can approve questions.'; end if;
  if p_grade is null or p_grade not between 1 and 12 then raise exception 'Pick your grade first.'; end if;
  if btrim(coalesce(p_board, '')) = '' then raise exception 'Pick your board first.'; end if;
  perform pg_advisory_xact_lock(hashtext('games.claim_batches'));
  select count(*) into have from games.claims c
  where c.reviewer = me and c.seen_at > now() - interval '2 minutes'
    and exists (select 1 from games.questions q where q.batch_id = c.batch_id and q.status = 'pending');
  -- only when everything they were given is decided: while a batch of theirs still has questions waiting, nothing more is given
  if have = 0 then
    with free as (
      select b.batch_id, count(*)::int n
      from games.batches b
      join games.questions q on q.batch_id = b.batch_id and q.status = 'pending'
      left join games.claims c on c.batch_id = b.batch_id
      where b.teacher_email <> me and b.batch_id <> all(skips) and (c.batch_id is null or c.seen_at <= now() - interval '2 minutes')
      group by b.batch_id, b.sent_at
      having bool_and(lower(q.board) = lower(btrim(p_board))) and bool_and(q.class <= p_grade)
      order by case when other then 0 else (count(*) filter (where q.subject = any(subs)))::numeric / count(*) end desc,
               case when other then -max(q.class) else max(q.class) end desc, b.sent_at, b.batch_id
      limit want - have
    ), took as (
      insert into games.claims (batch_id, reviewer) select f.batch_id, me from free f
      on conflict (batch_id) do update set reviewer = excluded.reviewer, claimed_at = now(), seen_at = now()
        where games.claims.seen_at <= now() - interval '2 minutes'
      returning batch_id
    ), logged as (
      insert into games.claim_log (reviewer, batch_id, questions, board, grade, subjects)
      select me, f.batch_id, f.n, btrim(p_board), p_grade, subs from free f join took t on t.batch_id = f.batch_id
      returning 1
    )
    select coalesce(array_agg(t.batch_id), '{}') into got from took t;
    -- nothing for them on this board: which other board has batches (up to their class) for them, the one with the most
    if cardinality(got) = 0 then
      select f.board into nxt from (
        select min(q.board) board, b.batch_id
        from games.batches b
        join games.questions q on q.batch_id = b.batch_id and q.status = 'pending'
        left join games.claims c on c.batch_id = b.batch_id
        where b.teacher_email <> me and b.batch_id <> all(skips) and (c.batch_id is null or c.seen_at <= now() - interval '2 minutes')
        group by b.batch_id
        having count(distinct lower(q.board)) = 1 and bool_and(q.class <= p_grade) and bool_and(lower(q.board) <> lower(btrim(p_board)))
      ) f group by f.board order by count(*) desc, f.board limit 1;
    end if;
  end if;
  return jsonb_build_object('claimed', to_jsonb(got), 'holding', coalesce((
    select jsonb_agg(c.batch_id order by c.claimed_at, c.batch_id) from games.claims c
    where c.reviewer = me and c.seen_at > now() - interval '2 minutes'
      and exists (select 1 from games.questions q where q.batch_id = c.batch_id and q.status = 'pending')), '[]'), 'next_board', to_jsonb(nxt));
end $$;

create or replace function games.claims_keepalive() returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  me text := games.proven_email();
begin
  if not games.can_approve() then raise exception 'Only people on the games team can approve questions.'; end if;
  -- a hold is renewed for at most 3 hours in all: leaving the page open and doing nothing can't keep batches from everyone else for good
  update games.claims c set seen_at = now()
  where c.reviewer = me and c.seen_at > now() - interval '2 minutes' and c.claimed_at > now() - interval '3 hours'
    and exists (select 1 from games.questions q where q.batch_id = c.batch_id and q.status = 'pending');
  return coalesce((
    select jsonb_agg(c.batch_id order by c.claimed_at, c.batch_id) from games.claims c
    where c.reviewer = me and c.seen_at > now() - interval '2 minutes'
      and exists (select 1 from games.questions q where q.batch_id = c.batch_id and q.status = 'pending')), '[]');
end $$;

commit;

-- The check: it should say ok in all three rows.
select p.proname as what, case when pg_get_functiondef(p.oid) like '%2 minutes%' and pg_get_functiondef(p.oid) not like '%15 minutes%' then 'ok' else 'STILL 15' end as result
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'games' and p.proname in ('my_waiting', 'claim_batches', 'claims_keepalive')
order by p.proname;
