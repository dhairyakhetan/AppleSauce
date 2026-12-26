-- Games: every rejected question for admins (the Rejected tab and Copy rejected), the waiting questions for merging dropped files, a team target that can start up to 2 days ago, and the leaderboard. Backup first, paste all, Run. All four rows should say ok.
begin;
create or replace function games.all_rejected() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if games.team_role() is distinct from 'admin' then raise exception 'Only admins can see every rejected question.'; end if;
  return (
    select coalesce(jsonb_agg((to_jsonb(q) - 'seen_at') || jsonb_build_object('sent_at', b.sent_at) order by q.reviewed_at desc, q.question_id desc), '[]')
    from (
      select x.*, exists (select 1 from games.questions y
                          where y.chapter_id = x.chapter_id and y.status <> 'rejected' and games.norm(y.question) = games.norm(x.question)) as resent
      from games.questions x
      where x.status = 'rejected'
      order by x.reviewed_at desc, x.question_id desc
      limit 5000
    ) q join games.batches b on b.batch_id = q.batch_id
  );
end $$;
revoke execute on function games.all_rejected() from public, anon, authenticated;
grant execute on function games.all_rejected() to authenticated;
create or replace function games.waiting_questions(p_chapters text[]) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if games.team_role() is distinct from 'admin' then raise exception 'Only admins can see the waiting questions.'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('chapter_id', q.chapter_id, 'question', q.question, 'answer', q.answer, 'also', q.also)), '[]')
    from games.questions q
    where q.status = 'pending' and q.chapter_id = any(coalesce(p_chapters, '{}'))
  );
end $$;
revoke execute on function games.waiting_questions(text[]) from public, anon, authenticated;
grant execute on function games.waiting_questions(text[]) to authenticated;
create or replace function games.set_target(p_unit text, p_amount int, p_period text, p_ends_at timestamptz default null, p_reset boolean default false, p_starts_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  t games.target%rowtype;
  start timestamptz;
  fin timestamptz;
begin
  if coalesce(games.team_role() in ('admin', 'hod'), false) is not true then raise exception 'Only HoDs and admins can set the team''s target.'; end if;
  if p_unit is null or p_unit not in ('batches', 'questions') then raise exception 'Choose batches or questions.'; end if;
  if p_amount is null or p_amount not between 1 and 10000 then raise exception 'The target needs a number from 1 to 10000.'; end if;
  if p_period is null or p_period not in ('week', 'month', 'date') then raise exception 'Choose when the target ends.'; end if;
  if p_period = 'date' and p_ends_at is null then raise exception 'Type the date the target ends.'; end if;
  if p_starts_at is not null and p_starts_at not between now() - interval '3 days' and now() + interval '8 days' then
    raise exception 'The target can start up to 2 days ago or in the next few days.'; end if;
  select * into t from games.target;
  -- a start day picked (Starts on) moves the start; else Reset starts now, and Save keeps it
  start := case when p_starts_at is not null then p_starts_at when p_reset or not found then now() else t.starts_at end;
  fin := case p_period when 'week' then start + interval '7 days' when 'month' then start + interval '1 month' else p_ends_at end;
  if p_period = 'date' and fin <= greatest(now(), start) then raise exception 'That end date has already passed. Choose a later one.'; end if;
  if p_period = 'date' and fin > now() + interval '1 year' then raise exception 'The end date can be at most a year away.'; end if;
  insert into games.target (unit, amount, period, starts_at, ends_at, set_by, set_at)
  values (p_unit, p_amount, p_period, start, fin, games.proven_email(), now())
  on conflict (only_row) do update set unit = excluded.unit, amount = excluded.amount, period = excluded.period, starts_at = excluded.starts_at,
    ends_at = excluded.ends_at, set_by = excluded.set_by, set_at = excluded.set_at;
  return games.target();
end $$;
create or replace function games.leaderboard() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  t games.target%rowtype;
  has boolean;
  me text := games.proven_email();
begin
  if games.team_role() is null then raise exception 'Only people on the games team can see this.'; end if;
  select * into t from games.target;
  has := found;
  if has then t := games.target_round(t);
  else t := row(true, 'batches', 1, 'date', now() - interval '7 days', 'infinity', null, now())::games.target; end if;
  return jsonb_build_object('unit', t.unit, 'amount', case when has then t.amount end, 'starts_at', t.starts_at,
    'ends_at', case when has then t.ends_at end,
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('name', coalesce(x.name, 'A team member'), 'batches', x.batches, 'questions', x.questions, 'me', x.email = me)
             order by case when t.unit = 'questions' then x.questions else x.batches end desc,
                      case when t.unit = 'questions' then x.batches else x.questions end desc, coalesce(x.name, x.email))
      from (select m.email, m.name,
                   games.target_done(m.email, row(t.only_row, 'batches', t.amount, t.period, t.starts_at, t.ends_at, t.set_by, t.set_at)::games.target) as batches,
                   games.target_done(m.email, row(t.only_row, 'questions', t.amount, t.period, t.starts_at, t.ends_at, t.set_by, t.set_at)::games.target) as questions
            from games.team m
            where not m.moderator and (not has or m.role = 'member')) x
      where x.batches > 0 or x.questions > 0), '[]'));
end $$;
revoke execute on function games.leaderboard() from public, anon, authenticated;
grant execute on function games.leaderboard() to authenticated;
commit;
select 'rejected for admins' as what, case when to_regprocedure('games.all_rejected()') is not null
  and has_function_privilege('authenticated', 'games.all_rejected()', 'EXECUTE') and not has_function_privilege('anon', 'games.all_rejected()', 'EXECUTE')
  then 'ok' else 'NOT OK' end as result
union all select 'waiting for merging', case when to_regprocedure('games.waiting_questions(text[])') is not null
  and has_function_privilege('authenticated', 'games.waiting_questions(text[])', 'EXECUTE') and not has_function_privilege('anon', 'games.waiting_questions(text[])', 'EXECUTE')
  then 'ok' else 'NOT OK' end
union all select 'target from 2 days ago', case when pg_get_functiondef('games.set_target(text,int,text,timestamptz,boolean,timestamptz)'::regprocedure) like '%now() - interval ''3 days''%'
  then 'ok' else 'NOT OK' end
union all select 'leaderboard', case when to_regprocedure('games.leaderboard()') is not null
  and has_function_privilege('authenticated', 'games.leaderboard()', 'EXECUTE') and not has_function_privilege('anon', 'games.leaderboard()', 'EXECUTE')
  then 'ok' else 'NOT OK' end;
