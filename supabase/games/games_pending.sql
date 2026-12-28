-- Games: every rejected question for admins (the Rejected tab and Copy rejected), the waiting questions for merging dropped files, a team target that can start up to 2 days ago, the leaderboard, a most number of batches a day, and one member's own target, daily most and progress reset, and the decided counts from the target's last reset. Backup first, paste all, Run. All seven rows should say ok.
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
create table if not exists games.day_limit (
  only_row boolean primary key default true check (only_row),
  max_batches int not null check (max_batches between 1 and 1000)
);
alter table games.day_limit enable row level security;
revoke all on games.day_limit from public, anon, authenticated;
create table if not exists games.member_target (
  email text primary key,
  amount int check (amount between 1 and 10000),
  max_batches int check (max_batches between 1 and 1000),
  reset_at timestamptz
);
alter table games.member_target enable row level security;
revoke all on games.member_target from public, anon, authenticated;
create or replace function games.today_batches(p_email text) returns text[] language sql stable set search_path = ''
as $$
  select coalesce(array_agg(distinct q.batch_id), '{}') from games.questions q
  where q.reviewed_by = p_email and q.status in ('approved', 'rejected')
    and q.reviewed_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'
$$;
revoke execute on function games.today_batches(text) from public, anon, authenticated;
create or replace function games.day_cap(p_email text) returns int language sql stable set search_path = ''
as $$
  select coalesce((select m.max_batches from games.member_target m where m.email = p_email), (select d.max_batches from games.day_limit d))
$$;
revoke execute on function games.day_cap(text) from public, anon, authenticated;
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
  cap int; -- a member's most batches a day (null: no limit)
  today text[] := '{}'; -- the batches they have checked something of today
  room int; -- how many batches new to them today they may still be given
  full_cap int; -- set when the daily most is why they got nothing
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
    if games.team_role() = 'member' then cap := games.day_cap(me); end if;
    if cap is not null then today := games.today_batches(me); end if;
    room := case when cap is null then want else greatest(cap - cardinality(today), 0) end;
    -- a batch they started today and let go of is already counted: it comes first and takes no room
    with free as (
      select b.batch_id, count(*)::int n, b.batch_id = any(today) as again, b.sent_at,
             case when other then 0 else (count(*) filter (where q.subject = any(subs)))::numeric / count(*) end as liked,
             case when other then -max(q.class) else max(q.class) end as rank
      from games.batches b
      join games.questions q on q.batch_id = b.batch_id and q.status = 'pending'
      left join games.claims c on c.batch_id = b.batch_id
      where b.teacher_email <> me and b.batch_id <> all(skips) and (c.batch_id is null or c.seen_at <= now() - interval '2 minutes')
      group by b.batch_id, b.sent_at
      having bool_and(lower(q.board) = lower(btrim(p_board))) and bool_and(q.class <= p_grade)
    ), ranked as (
      select f.*, row_number() over (partition by f.again order by f.liked desc, f.rank desc, f.sent_at, f.batch_id) as nth from free f
    ), pick as (
      select r.batch_id, r.n from ranked r where r.again or r.nth <= room
      order by r.again desc, r.nth
      limit want - have
    ), took as (
      insert into games.claims (batch_id, reviewer) select f.batch_id, me from pick f
      on conflict (batch_id) do update set reviewer = excluded.reviewer, claimed_at = now(), seen_at = now()
        where games.claims.seen_at <= now() - interval '2 minutes'
      returning batch_id
    ), logged as (
      insert into games.claim_log (reviewer, batch_id, questions, board, grade, subjects)
      select me, f.batch_id, f.n, btrim(p_board), p_grade, subs from pick f join took t on t.batch_id = f.batch_id
      returning 1
    )
    select coalesce(array_agg(t.batch_id), '{}') into got from took t;
    -- nothing for them on this board: which other board has batches (up to their class) for them, the one with the most
    if cardinality(got) = 0 and room = 0 then
      full_cap := cap;
    elsif cardinality(got) = 0 then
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
      and exists (select 1 from games.questions q where q.batch_id = c.batch_id and q.status = 'pending')), '[]'), 'next_board', to_jsonb(nxt), 'day_limit', to_jsonb(full_cap));
end $$;
create or replace function games.target_done(p_email text, t games.target) returns int language sql stable set search_path = ''
as $$
  select case when t.unit = 'questions' then
    (select count(*)::int from games.questions q
     where q.reviewed_by = p_email and q.status in ('approved', 'rejected') and q.reviewed_at < t.ends_at
       and q.reviewed_at >= greatest(t.starts_at, (select m.reset_at from games.member_target m where m.email = p_email)))
  else
    (select count(distinct q.batch_id)::int from games.questions q
     where q.reviewed_by = p_email and q.status in ('approved', 'rejected') and q.reviewed_at < t.ends_at
       and q.reviewed_at >= greatest(t.starts_at, (select m.reset_at from games.member_target m where m.email = p_email))
       and (not exists (select 1 from games.questions w where w.batch_id = q.batch_id and w.status = 'pending')
            or not exists (select 1 from games.claims c where c.batch_id = q.batch_id and c.reviewer = p_email)))
  end
$$;
create or replace function games.target() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  t games.target%rowtype;
  me text := games.proven_email();
  boss boolean := coalesce(games.team_role() in ('admin', 'hod'), false);
begin
  if games.team_role() is null then raise exception 'Only people on the games team can see this.'; end if;
  select * into t from games.target;
  if not found then return null; end if;
  t := games.target_round(t);
  -- a member reads their own number and daily most; HoDs and admins read the team's, and each member's beside their name
  return jsonb_build_object('unit', t.unit, 'period', t.period, 'starts_at', t.starts_at, 'ends_at', t.ends_at,
    'amount', coalesce((select o.amount from games.member_target o where o.email = me and games.team_role() = 'member'), t.amount),
    'max_batches', case when games.team_role() = 'member' then games.day_cap(me) else (select d.max_batches from games.day_limit d) end,
    'set_by', (select coalesce(m.name, 'An HoD') from games.team m where m.email = t.set_by),
    'mine', case when games.team_role() = 'member' then games.target_done(me, t) end,
    'people', case when boss then coalesce((
      select jsonb_agg(jsonb_build_object('email', m.email, 'name', m.name, 'role', m.role, 'done', games.target_done(m.email, t),
             'amount', coalesce(o.amount, t.amount), 'own_amount', o.amount, 'own_max', o.max_batches)
             order by coalesce(m.name, m.email))
      from games.team m left join games.member_target o on o.email = m.email where m.role = 'member' and not m.moderator), '[]') end);
end $$;
create or replace function games.clear_target() returns void language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce(games.team_role() in ('admin', 'hod'), false) is not true then raise exception 'Only HoDs and admins can set the team''s target.'; end if;
  delete from games.target where only_row;
  delete from games.day_limit where only_row;
  delete from games.member_target where email is not null;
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
      select jsonb_agg(jsonb_build_object('name', coalesce(x.name, 'A team member'), 'batches', x.batches, 'questions', x.questions, 'me', x.email = me,
             'amount', case when has then coalesce((select o.amount from games.member_target o where o.email = x.email), t.amount) end)
             order by x.questions desc, x.batches desc, coalesce(x.name, x.email))
      from (select m.email, m.name,
                   games.target_done(m.email, row(t.only_row, 'batches', t.amount, t.period, t.starts_at, t.ends_at, t.set_by, t.set_at)::games.target) as batches,
                   games.target_done(m.email, row(t.only_row, 'questions', t.amount, t.period, t.starts_at, t.ends_at, t.set_by, t.set_at)::games.target) as questions
            from games.team m
            where not m.moderator and (not has or m.role = 'member')) x
      where x.questions > 0), '[]'));
end $$;
revoke execute on function games.leaderboard() from public, anon, authenticated;
grant execute on function games.leaderboard() to authenticated;
create or replace function games.set_day_limit(p_max int) returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce(games.team_role() in ('admin', 'hod'), false) is not true then raise exception 'Only HoDs and admins can set the team''s target.'; end if;
  if p_max is not null and p_max not between 1 and 1000 then raise exception 'The most batches a day is a number from 1 to 1000.'; end if;
  if p_max is null then delete from games.day_limit where only_row;
  else insert into games.day_limit (max_batches) values (p_max) on conflict (only_row) do update set max_batches = excluded.max_batches;
  end if;
  return games.target();
end $$;
revoke execute on function games.set_day_limit(int) from public, anon, authenticated;
grant execute on function games.set_day_limit(int) to authenticated;
create or replace function games.set_member_target(p_email text, p_amount int default null, p_max int default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  mail text := lower(btrim(coalesce(p_email, '')));
begin
  if coalesce(games.team_role() in ('admin', 'hod'), false) is not true then raise exception 'Only HoDs and admins can set the team''s target.'; end if;
  if not exists (select 1 from games.team m where m.email = mail and m.role = 'member' and not m.moderator) then raise exception 'That person isn''t a member of the team.'; end if;
  if p_amount is not null and p_amount not between 1 and 10000 then raise exception 'The target needs a number from 1 to 10000.'; end if;
  if p_max is not null and p_max not between 1 and 1000 then raise exception 'The most batches a day is a number from 1 to 1000.'; end if;
  insert into games.member_target (email, amount, max_batches) values (mail, p_amount, p_max)
  on conflict (email) do update set amount = excluded.amount, max_batches = excluded.max_batches;
  return games.target();
end $$;
revoke execute on function games.set_member_target(text, int, int) from public, anon, authenticated;
grant execute on function games.set_member_target(text, int, int) to authenticated;
create or replace function games.reset_member(p_email text) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  mail text := lower(btrim(coalesce(p_email, '')));
begin
  if coalesce(games.team_role() in ('admin', 'hod'), false) is not true then raise exception 'Only HoDs and admins can set the team''s target.'; end if;
  if not exists (select 1 from games.team m where m.email = mail and m.role = 'member' and not m.moderator) then raise exception 'That person isn''t a member of the team.'; end if;
  insert into games.member_target (email, reset_at) values (mail, now())
  on conflict (email) do update set reset_at = excluded.reset_at;
  return games.target();
end $$;
revoke execute on function games.reset_member(text) from public, anon, authenticated;
grant execute on function games.reset_member(text) to authenticated;
create or replace function games.team_activity() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  g games.target%rowtype;
  has boolean;
begin
  if coalesce(games.team_role() in ('admin', 'hod'), false) is not true then raise exception 'Only HoDs and admins can see this.'; end if;
  -- with a target, the first two counts are of its round, as the bars are (from the last reset, a member's own included,
  -- or the week or month it is in; 28 December 2026, owner); with none, of the last 7 days
  select * into g from games.target;
  has := found;
  if has then g := games.target_round(g); end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('email', t.email, 'name', t.name, 'role', t.role, 'moderator', t.moderator, 'since', case when has then w.since end,
             'approved_week', coalesce(s.aw, 0), 'rejected_week', coalesce(s.rw, 0), 'approved_all', coalesce(s.aa, 0), 'rejected_all', coalesce(s.ra, 0))
           order by case t.role when 'member' then 0 when 'hod' then 1 else 2 end, coalesce(t.name, t.email))
    from games.team t
    left join games.member_target o on o.email = t.email and t.role = 'member'
    cross join lateral (select case when has then greatest(g.starts_at, o.reset_at) else now() - interval '7 days' end as since,
                               case when has then g.ends_at else 'infinity'::timestamptz end as till) w
    left join lateral (
      select count(*) filter (where q.status = 'approved' and q.reviewed_at >= w.since and q.reviewed_at < w.till) aw,
             count(*) filter (where q.status = 'rejected' and q.reviewed_at >= w.since and q.reviewed_at < w.till) rw,
             count(*) filter (where q.status = 'approved') aa,
             count(*) filter (where q.status = 'rejected') ra
      from games.questions q where q.reviewed_by = t.email
    ) s on true
    where not t.moderator
  ), '[]');
end $$;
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
  then 'ok' else 'NOT OK' end
union all select 'batches a day', case when to_regclass('games.day_limit') is not null and pg_get_functiondef('games.claim_batches(text,int,text[],int,boolean,text[])'::regprocedure) like '%games.day_cap(%'
  and has_function_privilege('authenticated', 'games.set_day_limit(int)', 'EXECUTE') and not has_function_privilege('anon', 'games.set_day_limit(int)', 'EXECUTE')
  then 'ok' else 'NOT OK' end
union all select 'one member''s target', case when to_regclass('games.member_target') is not null
  and has_function_privilege('authenticated', 'games.set_member_target(text,int,int)', 'EXECUTE') and not has_function_privilege('anon', 'games.set_member_target(text,int,int)', 'EXECUTE')
  and has_function_privilege('authenticated', 'games.reset_member(text)', 'EXECUTE') and not has_function_privilege('anon', 'games.reset_member(text)', 'EXECUTE')
  and not has_table_privilege('authenticated', 'games.member_target', 'SELECT') and not has_table_privilege('anon', 'games.member_target', 'SELECT')
  then 'ok' else 'NOT OK' end
union all select 'counts since reset', case when pg_get_functiondef('games.team_activity()'::regprocedure) like '%games.target_round(%' then 'ok' else 'NOT OK' end;
