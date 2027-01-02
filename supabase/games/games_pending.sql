-- Games: the question bank a part at a time (it had grown too big to load), rejected questions for admins, merging with waiting questions, an earlier target start, the leaderboard, a daily batch limit, one member's own target and reset, counts since reset, the chapter lists and the target counted in one go (they took 4 to 15 seconds). Back up, paste all, Run: "games_pending: ok" means done; any error means nothing changed.
begin;
set local lock_timeout = '5s';
do $$ begin
  if to_regprocedure('games.my_checked()') is null or to_regclass('games.question_edits') is null then
    raise exception 'Stopped: this is not the games database this file was written for. Nothing was changed.';
  end if;
end $$;
create table if not exists games.day_limit (
  only_row boolean primary key default true check (only_row),
  max_batches int not null check (max_batches between 1 and 1000)
);
alter table games.day_limit enable row level security;
create table if not exists games.member_target (
  email text primary key,
  amount int check (amount between 1 and 10000),
  max_batches int check (max_batches between 1 and 1000),
  reset_at timestamptz
);
alter table games.member_target enable row level security;
revoke all on games.day_limit, games.member_target from public, anon, authenticated;
create or replace function games.today_batches(p_email text) returns text[] language sql stable set search_path = ''
as $$
  select coalesce(array_agg(distinct q.batch_id), '{}') from games.questions q
  where q.reviewed_by = p_email and q.status in ('approved', 'rejected')
    and q.reviewed_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'
$$;
create or replace function games.day_cap(p_email text) returns int language sql stable set search_path = ''
as $$
  select coalesce((select m.max_batches from games.member_target m where m.email = p_email), (select d.max_batches from games.day_limit d))
$$;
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
create or replace function games.claim_batches(p_board text, p_grade int, p_subjects text[] default '{}', p_want int default 3, p_other boolean default false, p_skip text[] default '{}') returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me text := games.proven_email();
  want int := least(greatest(coalesce(p_want, 3), 1), 3);
  subs text[] := coalesce(p_subjects, '{}');
  other boolean := coalesce(p_other, false);
  skips text[] := (coalesce(p_skip, '{}'))[1:500];
  have int;
  got text[] := '{}';
  nxt text;
  cap int;
  today text[] := '{}';
  room int;
  full_cap int;
begin
  if not games.can_approve() then raise exception 'Only people on the games team can approve questions.'; end if;
  if p_grade is null or p_grade not between 1 and 12 then raise exception 'Pick your grade first.'; end if;
  if btrim(coalesce(p_board, '')) = '' then raise exception 'Pick your board first.'; end if;
  perform pg_advisory_xact_lock(hashtext('games.claim_batches'));
  select count(*) into have from games.claims c
  where c.reviewer = me and c.seen_at > now() - interval '2 minutes'
    and exists (select 1 from games.questions q where q.batch_id = c.batch_id and q.status = 'pending');
  if have = 0 then
    if games.team_role() = 'member' then cap := games.day_cap(me); end if;
    if cap is not null then today := games.today_batches(me); end if;
    room := case when cap is null then want else greatest(cap - cardinality(today), 0) end;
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
create or replace function games.target_counts(t games.target) returns table (email text, batches int, questions int) language sql stable set search_path = ''
as $$
  with m as materialized (
    select x.email, greatest(t.starts_at, o.reset_at) as since from games.team x left join games.member_target o on o.email = x.email
  ), d as materialized (
    select q.reviewed_by, q.batch_id, count(*) as n from games.questions q join m on m.email = q.reviewed_by
    where q.status in ('approved', 'rejected') and q.reviewed_at >= m.since and q.reviewed_at < t.ends_at
    group by 1, 2
  )
  select m.email,
    (count(d.batch_id) filter (where not exists (select 1 from games.questions w where w.batch_id = d.batch_id and w.status = 'pending')
                                  or not exists (select 1 from games.claims c where c.batch_id = d.batch_id and c.reviewer = m.email)))::int,
    coalesce(sum(d.n), 0)::int
  from m left join d on d.reviewed_by = m.email
  group by m.email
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
  return jsonb_build_object('unit', t.unit, 'period', t.period, 'starts_at', t.starts_at, 'ends_at', t.ends_at,
    'amount', coalesce((select o.amount from games.member_target o where o.email = me and games.team_role() = 'member'), t.amount),
    'max_batches', case when games.team_role() = 'member' then games.day_cap(me) else (select d.max_batches from games.day_limit d) end,
    'set_by', (select coalesce(m.name, 'An HoD') from games.team m where m.email = t.set_by),
    'mine', case when games.team_role() = 'member' then games.target_done(me, t) end,
    'people', case when boss then coalesce((
      select jsonb_agg(jsonb_build_object('email', m.email, 'name', m.name, 'role', m.role, 'done', case t.unit when 'questions' then k.questions else k.batches end,
             'amount', coalesce(o.amount, t.amount), 'own_amount', o.amount, 'own_max', o.max_batches)
             order by coalesce(m.name, m.email))
      from games.team m join games.target_counts(t) k on k.email = m.email left join games.member_target o on o.email = m.email where m.role = 'member' and not m.moderator), '[]') end);
end $$;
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
      from (select m.email, m.name, k.batches, k.questions
            from games.team m join games.target_counts(t) k on k.email = m.email
            where not m.moderator and (not has or m.role = 'member')) x
      where x.questions > 0), '[]'));
end $$;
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
create or replace function games.team_activity() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  g games.target%rowtype;
  has boolean;
begin
  if coalesce(games.team_role() in ('admin', 'hod'), false) is not true then raise exception 'Only HoDs and admins can see this.'; end if;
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
create or replace function games.bank_page(p_after text, p_take int) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if games.team_role() is null then raise exception 'Only people on the games team can see this.'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(b) order by b.question_id), '[]')
          from (select * from games.question_bank q where q.question_id > coalesce(p_after, '')
                order by q.question_id limit least(greatest(coalesce(p_take, 1), 1), 5000)) b);
end $$;
create index if not exists questions_topics on games.questions (chapter_id, topic_no, status);
create index if not exists questions_decided on games.questions (reviewed_by, batch_id, reviewed_at) where status in ('approved', 'rejected');
alter table games.questions set (autovacuum_vacuum_scale_factor = 0.02, autovacuum_vacuum_insert_scale_factor = 0.02);
create or replace function games.catalog() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if games.team_role() is null then raise exception 'Only people on the games team can see this.'; end if;
  return coalesce((
    with n as materialized (
      select q.chapter_id, q.topic_no, count(*) as every, count(*) filter (where q.status <> 'rejected') as kept from games.questions q group by 1, 2
    ), ch as (select n.chapter_id, sum(n.kept)::bigint as kept from n group by 1
    ), tp as (
      select t.chapter_id, bool_or(t.from_list) as listed,
             jsonb_agg(jsonb_build_object('topic_id', t.topic_id, 'topic_no', t.topic_no, 'name', t.name, 'questions', coalesce(n.every, 0)) order by t.topic_no) as topics
      from games.topics t left join n on n.chapter_id = t.chapter_id and n.topic_no = t.topic_no group by 1
    )
    select jsonb_agg(jsonb_build_object('chapter_id', c.chapter_id, 'board', c.board, 'class', c.class, 'subject', c.subject,
                                        'chapter_no', c.chapter_no, 'name', c.name, 'questions', coalesce(ch.kept, 0),
                                        'open', not coalesce(tp.listed, false), 'topics', coalesce(tp.topics, '[]'))
                     order by c.board, c.class, c.subject, c.chapter_no)
    from games.chapters c left join ch on ch.chapter_id = c.chapter_id left join tp on tp.chapter_id = c.chapter_id
  ), '[]');
end $$;
create or replace function games.admin_list() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform games.list_check_admin();
  return jsonb_build_object(
    'chapters', coalesce((
      with n as materialized (select q.chapter_id, q.topic_no, count(*) as every from games.questions q group by 1, 2
      ), ch as (select n.chapter_id, sum(n.every)::bigint as every from n group by 1
      ), tp as (
        select t.chapter_id, bool_or(t.from_list) as listed,
               jsonb_agg(jsonb_build_object('topic_id', t.topic_id, 'topic_no', t.topic_no, 'name', t.name, 'questions', coalesce(n.every, 0)) order by t.topic_no) as topics
        from games.topics t left join n on n.chapter_id = t.chapter_id and n.topic_no = t.topic_no group by 1
      )
      select jsonb_agg(jsonb_build_object('chapter_id', c.chapter_id, 'board', c.board, 'class', c.class, 'subject', c.subject,
                                          'chapter_no', c.chapter_no, 'name', c.name, 'open', not coalesce(tp.listed, false),
                                          'questions', coalesce(ch.every, 0), 'topics', coalesce(tp.topics, '[]'))
                       order by c.board, c.class, c.subject, c.chapter_no)
      from games.chapters c left join ch on ch.chapter_id = c.chapter_id left join tp on tp.chapter_id = c.chapter_id), '[]'),
    'log', coalesce((
      select jsonb_agg(jsonb_build_object('at', l.at, 'by', coalesce(nullif(btrim(m.name), ''), l.by_email, 'the install script'), 'action', l.action, 'detail', l.detail) order by l.id desc)
      from (select * from games.list_log order by id desc limit 30) l left join games.team m on m.email = l.by_email), '[]'));
end $$;
revoke execute on function games.target_counts(games.target), games.bank_page(text, int), games.today_batches(text), games.day_cap(text), games.all_rejected(), games.waiting_questions(text[]), games.leaderboard(), games.set_day_limit(int), games.set_member_target(text, int, int), games.reset_member(text) from public, anon, authenticated;
grant execute on function games.bank_page(text, int), games.all_rejected(), games.waiting_questions(text[]), games.leaderboard(), games.set_day_limit(int), games.set_member_target(text, int, int), games.reset_member(text) to authenticated;
do $$
declare bad text;
begin
  select string_agg(p.oid::regprocedure::text, ', ') into bad from pg_proc p where p.pronamespace = 'games'::regnamespace
    and (has_function_privilege('anon', p.oid, 'EXECUTE')
      or has_function_privilege('authenticated', p.oid, 'EXECUTE') and p.proname not in ('my_role', 'catalog', 'submit_batch', 'bank', 'my_waiting', 'my_decided', 'hod_set_status', 'admin_people', 'admin_set_role', 'admin_remove', 'admin_list', 'admin_save_chapters', 'admin_topic_questions', 'claim_batches', 'claim_stats', 'claims_keepalive', 'release_claims', 'release_batch', 'edit_question', 'team_activity', 'target', 'set_target', 'clear_target', 'my_checked', 'all_rejected', 'waiting_questions', 'leaderboard', 'set_day_limit', 'set_member_target', 'reset_member', 'bank_page')
      or not has_function_privilege('authenticated', p.oid, 'EXECUTE') and p.proname in ('all_rejected', 'waiting_questions', 'leaderboard', 'set_day_limit', 'set_member_target', 'reset_member', 'bank_page'));
  if bad is not null then raise exception 'Stopped: the wrong people could (or could not) call %. Nothing was changed.', bad; end if;
  select string_agg(c.oid::regclass::text, ', ') into bad from pg_class c where c.relnamespace = 'games'::regnamespace and c.relkind = 'r'
    and (not c.relrowsecurity or has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE') or has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE'));
  if bad is not null then raise exception 'Stopped: % could be read or written directly. Nothing was changed.', bad; end if;
  select string_agg(column_name, ',' order by table_name, ordinal_position) into bad from information_schema.columns
  where table_schema = 'games' and table_name in ('day_limit', 'member_target');
  if bad is distinct from 'only_row,max_batches,email,amount,max_batches,reset_at' then raise exception 'Stopped: a table with a new name was already there (%). Nothing was changed.', bad; end if;
end $$;
commit;
select 'games_pending: ok' as result;
