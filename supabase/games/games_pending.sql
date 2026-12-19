-- Shikshaq games: everything the live database has not had yet. Paste it all into the Supabase SQL editor and press Run.
-- Take a backup first. Games schema only, no row changed, one transaction, safe to run twice. The site works before it is run.
-- The live database is as on 19 December 2026 (archive/install_as_live_20261219.sql).
--
-- What is in it:
--   1. 19 December 2026: Edit on Approve questions. Until it is run the Edit button stays hidden.
--   2. 19 December 2026: how many questions each chapter has (approved and waiting, not rejected), for the Chapter list on
--      Write questions. Until it is run that list counts only the approved ones.
--
-- At the end the check shows two rows: each should say ok.

begin;

-- 1. (19 December 2026) Edit on Approve questions: an `edited` mark on each question, the edit history, and the function.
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

-- 2. (19 December 2026) The list of chapters says how many questions each chapter has, approved and waiting (rejected
-- ones left out), shown as "N questions" in the Chapter list on Write questions.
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

commit;

-- The check: two rows, each should say ok.
select 'edit' as what, case when to_regprocedure('games.edit_question(text,text,text,text[],text,text[])') is not null
  and has_function_privilege('authenticated', 'games.edit_question(text,text,text,text[],text,text[])', 'EXECUTE')
  and not has_table_privilege('authenticated', 'games.question_edits', 'SELECT')
  and exists (select 1 from information_schema.columns where table_schema = 'games' and table_name = 'questions' and column_name = 'edited')
  and not exists (select 1 from pg_proc where pronamespace = 'games'::regnamespace and has_function_privilege('anon', oid, 'EXECUTE'))
  then 'ok' else 'NOT OK' end as result
union all select 'chapter counts', case when pg_get_functiondef('games.catalog()'::regprocedure) like '%q.status <> ''rejected''%' then 'ok' else 'NOT OK' end;
