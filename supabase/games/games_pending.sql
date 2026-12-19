-- Shikshaq games: EVERYTHING the live database has not had yet. One file, run once.
-- The live database is as it was on 19 December 2026 (install.sql at AppleSauce 84f83514, kept as archive/install_as_live_20261219.sql):
-- the file run then is archive/games_pending_run_20261219.sql. Every games change to the database made since is added here (see the
-- list). Paste the whole file into the Supabase SQL editor and press Run.
-- Take a backup first: the games schema cannot be restored once changed.
-- Only the games schema is touched; no row is changed or removed. It runs as one transaction (all or nothing) and is safe to run twice.
-- The site works before it is run; once it is run, a reload switches everything on.
--
-- What is in it:
--   1. 19 December 2026: Edit on Approve questions (games.edit_question, the games.question_edits history and an `edited` flag on
--      each question). Until it is run the Edit button stays hidden.
--
-- At the end it shows the check: every row should say ok.

begin;

-- 1. (19 December 2026) Edit on Approve questions
-- A question changed on Approve questions before it was decided is marked; how it was is kept in games.question_edits.
alter table games.questions add column if not exists edited boolean not null default false;

-- Every edit made on Approve questions (games.edit_question): the question as it was and as it became, by whom and when. No
-- foreign key (it would add hidden triggers to games.questions); nothing reads it but an admin in the SQL editor.
create table if not exists games.question_edits (
  id bigint generated always as identity primary key,
  question_id text not null,
  edited_by text not null,
  edited_at timestamptz not null default now(),
  before jsonb not null,
  after jsonb not null
);
create index if not exists question_edits_question on games.question_edits (question_id, edited_at);
alter table games.question_edits enable row level security;
revoke all on games.question_edits from public, anon, authenticated;

-- Edits a waiting question before it is decided (Edit on Approve questions): its question, answer, other answers, fill-in sentence and
-- wrong options, with the same checks as submit_batch. Only in a batch Get questions gave the caller (an admin: any waiting question).
-- The question as it was is kept in games.question_edits and the question is marked edited; nothing changes when nothing differs.
-- Returns the question as it is now. Everyone on the team.
create or replace function games.edit_question(p_id text, p_question text, p_answer text, p_also text[] default '{}', p_fill text default null, p_wrong text[] default '{}') returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me text := games.proven_email();
  q games.questions%rowtype;
  qtext text := btrim(coalesce(p_question, ''));
  ans text := btrim(coalesce(p_answer, ''));
  others text[] := coalesce((select array_agg(btrim(u.x) order by u.i) from unnest(coalesce(p_also, '{}')) with ordinality u(x, i) where btrim(u.x) <> ''), '{}');
  wrong text[] := coalesce((select array_agg(btrim(u.x) order by u.i) from unnest(coalesce(p_wrong, '{}')) with ordinality u(x, i) where btrim(u.x) <> ''), '{}');
  sentence text := nullif(btrim(coalesce(p_fill, '')), '');
begin
  if not games.can_approve() then raise exception 'Only people on the games team can approve questions.'; end if;
  select * into q from games.questions x where x.question_id = p_id for update;
  -- one message for all of these, so it says nothing about who holds what
  if not found or q.status <> 'pending'
     or (games.team_role() <> 'admin' and not exists (select 1 from games.claims c where c.batch_id = q.batch_id and c.reviewer = me)) then
    raise exception 'This question is not waiting in a batch you were given. Press Get questions.';
  end if;
  if char_length(qtext) not between 1 and 300 then raise exception 'The question needs 1 to 300 characters.'; end if;
  if char_length(ans) not between 1 and 100 then raise exception 'The answer needs 1 to 100 characters.'; end if;
  if cardinality(wrong) > 5 then raise exception 'A question has at most 5 wrong options.'; end if;
  if exists (select 1 from unnest(wrong) x where char_length(x) > 100) then raise exception 'A wrong option is longer than 100 characters.'; end if;
  if exists (select 1 from unnest(wrong) x where games.norm(x) = games.norm(ans)) then raise exception 'A wrong option is the same as the answer.'; end if;
  if (select count(distinct games.norm(x)) from unnest(wrong) x) <> cardinality(wrong) then raise exception 'The same wrong option is there twice.'; end if;
  if cardinality(others) > 5 then raise exception 'A question has at most 5 other answers.'; end if;
  if exists (select 1 from unnest(others) x where char_length(x) > 100) then raise exception 'Another answer is longer than 100 characters.'; end if;
  if exists (select 1 from unnest(others) x where games.norm(x) = games.norm(ans))
     or (select count(distinct games.norm(x)) from unnest(others) x) <> cardinality(others) then
    raise exception 'Another answer repeats the answer or another one.';
  end if;
  if sentence is not null and (char_length(sentence) > 300 or sentence !~ '_{3,}' or sentence ~ '_{3,}[^_].*_{3,}') then
    raise exception 'The fill-in sentence needs exactly one ___ and at most 300 characters.';
  end if;
  if exists (select 1 from games.questions x where x.chapter_id = q.chapter_id and x.question_id <> q.question_id and x.status <> 'rejected'
               and games.norm(x.question) = games.norm(qtext)) then
    raise exception 'This chapter already has that question, waiting or approved.';
  end if;
  if (qtext, ans, others, sentence, wrong) is not distinct from (q.question, q.answer, q.also, q.fill, q.wrong_options) then
    return to_jsonb(q) - 'reviewed_by';
  end if;
  insert into games.question_edits (question_id, edited_by, before, after) values (q.question_id, me,
    jsonb_build_object('question', q.question, 'answer', q.answer, 'also', q.also, 'fill', q.fill, 'wrong_options', q.wrong_options),
    jsonb_build_object('question', qtext, 'answer', ans, 'also', others, 'fill', sentence, 'wrong_options', wrong));
  update games.questions x set question = qtext, answer = ans, also = others, fill = sentence, wrong_options = wrong, edited = true
  where x.question_id = q.question_id returning * into q;
  return to_jsonb(q) - 'reviewed_by';
end $$;
revoke execute on function games.edit_question(text, text, text, text[], text, text[]) from public, anon, authenticated;
grant execute on function games.edit_question(text, text, text, text[], text, text[]) to authenticated;

commit;

-- The check: every row should say ok.
select 'edited flag' as what, case when exists (select 1 from information_schema.columns where table_schema = 'games' and table_name = 'questions' and column_name = 'edited') then 'ok' else 'MISSING' end as result
union all select 'edit history', case when to_regclass('games.question_edits') is not null and not has_table_privilege('authenticated', 'games.question_edits', 'SELECT') then 'ok' else 'MISSING' end
union all select 'edit function', case when to_regprocedure('games.edit_question(text,text,text,text[],text,text[])') is not null and has_function_privilege('authenticated', 'games.edit_question(text,text,text,text[],text,text[])', 'EXECUTE') then 'ok' else 'MISSING' end
union all select 'closed to signed-out', case when not exists (select 1 from pg_proc p where p.pronamespace = 'games'::regnamespace and has_function_privilege('anon', p.oid, 'EXECUTE')) then 'ok' else 'OPEN' end;
