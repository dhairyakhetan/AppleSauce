-- Games: Edit on Approve questions, each chapter's question count, the team's target, and every rejected question for admins. Backup first, paste all, Run. All four rows should say ok.
begin;
alter table games.questions add column if not exists edited boolean not null default false;
create table if not exists games.question_edits (
  question_id text not null,
  edited_by text not null,
  edited_at timestamptz not null default now(),
  before jsonb not null,
  after jsonb not null
);
alter table games.question_edits enable row level security;
revoke all on games.question_edits from public, anon, authenticated;
create or replace function games.edit_question(p_id text, p_question text, p_answer text, p_also text[] default '{}', p_fill text default null, p_wrong text[] default '{}') returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me text := games.proven_email();
  q games.questions%rowtype;
  ans text := btrim(coalesce(p_answer, ''));
  others text[] := array(select btrim(x) from unnest(p_also) with ordinality u(x, i) where btrim(x) <> '' order by i);
  wrong text[] := array(select btrim(x) from unnest(p_wrong) with ordinality u(x, i) where btrim(x) <> '' order by i);
  was jsonb;
begin
  if not games.can_approve() then raise exception 'Only people on the games team can approve questions.'; end if;
  select * into q from games.questions where question_id = p_id for update;
  if not found or q.status <> 'pending'
     or (games.team_role() <> 'admin' and not exists (select 1 from games.claims where batch_id = q.batch_id and reviewer = me)) then
    raise exception 'This question is not waiting in a batch you were given. Press Get questions.';
  end if;
  if exists (select 1 from unnest(others || wrong) x where char_length(x) > 100 or games.norm(x) = games.norm(ans))
     or (select count(distinct games.norm(x)) from unnest(others) x) <> cardinality(others)
     or (select count(distinct games.norm(x)) from unnest(wrong) x) <> cardinality(wrong) then
    raise exception 'Each other answer and wrong option needs at most 100 characters, once, and not the answer.';
  end if;
  was := jsonb_build_object('question', q.question, 'answer', q.answer, 'also', q.also, 'fill', q.fill, 'wrong_options', q.wrong_options);
  update games.questions set question = btrim(coalesce(p_question, '')), answer = ans, also = others,
    fill = nullif(btrim(coalesce(p_fill, '')), ''), wrong_options = wrong, edited = true
  where question_id = p_id
    and (question, answer, also, fill, wrong_options) is distinct from (btrim(coalesce(p_question, '')), ans, others, nullif(btrim(coalesce(p_fill, '')), ''), wrong)
  returning * into q;
  if found then
    insert into games.question_edits (question_id, edited_by, before, after) values (p_id, me, was,
      jsonb_build_object('question', q.question, 'answer', q.answer, 'also', q.also, 'fill', q.fill, 'wrong_options', q.wrong_options));
  end if;
exception
  when check_violation then
    raise exception 'The question needs 1 to 300 characters, the answer 1 to 100, at most 5 other answers and 5 wrong options, and a Fill line with exactly one ___.';
  when unique_violation then
  raise exception 'This chapter already has that question, waiting or approved.';
end $$;
revoke execute on function games.edit_question(text, text, text, text[], text, text[]) from public, anon, authenticated;
grant execute on function games.edit_question(text, text, text, text[], text, text[]) to authenticated;
create or replace function games.catalog() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if games.team_role() is null then raise exception 'Only people on the games team can see this.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('chapter_id', c.chapter_id, 'board', c.board, 'class', c.class, 'subject', c.subject,
                                        'chapter_no', c.chapter_no, 'name', c.name,
                                        'questions', (select count(*) from games.questions q where q.chapter_id = c.chapter_id and q.status <> 'rejected'),
                                        'open', not exists (select 1 from games.topics t where t.chapter_id = c.chapter_id and t.from_list),
                                        'topics', coalesce((select jsonb_agg(jsonb_build_object('topic_id', t.topic_id, 'topic_no', t.topic_no, 'name', t.name,
                                                                                         'questions', (select count(*) from games.questions q where q.chapter_id = c.chapter_id and q.topic_no = t.topic_no)) order by t.topic_no)
                                                            from games.topics t where t.chapter_id = c.chapter_id), '[]'))
                     order by c.board, c.class, c.subject, c.chapter_no)
    from games.chapters c
  ), '[]');
end $$;
create table if not exists games.target (
  only_row boolean primary key default true check (only_row),
  unit text not null check (unit in ('batches', 'questions')),
  amount int not null check (amount between 1 and 10000),
  period text not null check (period in ('week', 'month', 'date')),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null check (ends_at > starts_at),
  set_by text,
  set_at timestamptz not null default now()
);
alter table games.target enable row level security;
revoke all on games.target from public, anon, authenticated;
create or replace function games.target_done(p_email text, t games.target) returns int language sql stable set search_path = ''
as $$
  select case when t.unit = 'questions' then
    (select count(*)::int from games.questions q
     where q.reviewed_by = p_email and q.status in ('approved', 'rejected') and q.reviewed_at >= t.starts_at and q.reviewed_at < t.ends_at)
  else
    (select count(distinct q.batch_id)::int from games.questions q
     where q.reviewed_by = p_email and q.status in ('approved', 'rejected') and q.reviewed_at >= t.starts_at and q.reviewed_at < t.ends_at
       and (not exists (select 1 from games.questions w where w.batch_id = q.batch_id and w.status = 'pending')
            or not exists (select 1 from games.claims c where c.batch_id = q.batch_id and c.reviewer = p_email)))
  end
$$;
create or replace function games.target_round(t games.target) returns games.target language plpgsql stable set search_path = ''
as $$
declare k int;
begin
  if t.period = 'week' and now() >= t.ends_at then
    k := floor(extract(epoch from now() - t.starts_at) / 604800)::int;
    t.ends_at := t.starts_at + (k + 1) * interval '7 days';
    t.starts_at := t.starts_at + k * interval '7 days';
  elsif t.period = 'month' and now() >= t.ends_at then
    k := (extract(year from age(now(), t.starts_at)) * 12 + extract(month from age(now(), t.starts_at)))::int;
    t.ends_at := t.starts_at + (k + 1) * interval '1 month';
    t.starts_at := t.starts_at + k * interval '1 month';
  end if;
  return t;
end $$;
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
  return jsonb_build_object('unit', t.unit, 'amount', t.amount, 'period', t.period, 'starts_at', t.starts_at, 'ends_at', t.ends_at,
    'set_by', (select coalesce(m.name, 'An HoD') from games.team m where m.email = t.set_by),
    'mine', case when games.team_role() = 'member' then games.target_done(me, t) end,
    'people', case when boss then coalesce((
      select jsonb_agg(jsonb_build_object('email', m.email, 'name', m.name, 'role', m.role, 'done', games.target_done(m.email, t))
             order by coalesce(m.name, m.email))
      from games.team m where m.role = 'member' and not m.moderator), '[]') end);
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
  if p_starts_at is not null and p_starts_at not between now() - interval '1 minute' and now() + interval '8 days' then
    raise exception 'The target can start today or in the next few days.'; end if;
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
create or replace function games.my_checked() returns int language plpgsql stable security definer set search_path = ''
as $$
begin
  if games.team_role() is null then raise exception 'Only people on the games team can see this.'; end if;
  return games.target_done(games.proven_email(), row(true, 'batches', 1, 'date', now() - interval '7 days', 'infinity', null, now())::games.target);
end $$;
create or replace function games.clear_target() returns void language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce(games.team_role() in ('admin', 'hod'), false) is not true then raise exception 'Only HoDs and admins can set the team''s target.'; end if;
  delete from games.target where only_row;
end $$;
revoke execute on function games.target_done(text, games.target), games.target_round(games.target), games.target(), games.set_target(text, int, text, timestamptz, boolean, timestamptz), games.clear_target(), games.my_checked() from public, anon, authenticated;
grant execute on function games.target(), games.set_target(text, int, text, timestamptz, boolean, timestamptz), games.clear_target(), games.my_checked() to authenticated;
-- Every rejected question with its reason and who rejected it, for admins only: the Rejected tab's "Copy for the AI",
-- so a chatbot can fix them and they are sent again (owner, 25 December 2026). One already sent again with the same
-- words (waiting or approved) is left out. In chapter and question order, at most 5000.
create or replace function games.all_rejected() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if games.team_role() is distinct from 'admin' then raise exception 'Only admins can see every rejected question.'; end if;
  return (
    select coalesce(jsonb_agg((to_jsonb(q) - 'seen_at') || jsonb_build_object('sent_at', b.sent_at)
                              order by q.chapter_id, q.topic_no nulls first, q.question_no, q.question_id), '[]')
    from (
      select * from games.questions x
      where x.status = 'rejected'
        and not exists (select 1 from games.questions y
                        where y.chapter_id = x.chapter_id and y.status <> 'rejected' and games.norm(y.question) = games.norm(x.question))
      order by x.chapter_id, x.topic_no nulls first, x.question_no, x.question_id
      limit 5000
    ) q join games.batches b on b.batch_id = q.batch_id
  );
end $$;
revoke execute on function games.all_rejected() from public, anon, authenticated;
grant execute on function games.all_rejected() to authenticated;
commit;
select 'edit' as what, case when to_regprocedure('games.edit_question(text,text,text,text[],text,text[])') is not null
  and has_function_privilege('authenticated', 'games.edit_question(text,text,text,text[],text,text[])', 'EXECUTE')
  and not has_table_privilege('authenticated', 'games.question_edits', 'SELECT')
  and exists (select 1 from information_schema.columns where table_schema = 'games' and table_name = 'questions' and column_name = 'edited')
  and not exists (select 1 from pg_proc where pronamespace = 'games'::regnamespace and has_function_privilege('anon', oid, 'EXECUTE'))
  then 'ok' else 'NOT OK' end as result
union all select 'chapter counts', case when pg_get_functiondef('games.catalog()'::regprocedure) like '%q.status <> ''rejected''%' then 'ok' else 'NOT OK' end
union all select 'target', case when to_regclass('games.target') is not null
  and has_function_privilege('authenticated', 'games.set_target(text,int,text,timestamptz,boolean,timestamptz)', 'EXECUTE')
  and has_function_privilege('authenticated', 'games.my_checked()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'games.target_done(text,games.target)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'games.target_round(games.target)', 'EXECUTE')
  and not has_table_privilege('authenticated', 'games.target', 'SELECT')
  then 'ok' else 'NOT OK' end
union all select 'rejected for admins', case when to_regprocedure('games.all_rejected()') is not null
  and has_function_privilege('authenticated', 'games.all_rejected()', 'EXECUTE') and not has_function_privilege('anon', 'games.all_rejected()', 'EXECUTE')
  then 'ok' else 'NOT OK' end;
