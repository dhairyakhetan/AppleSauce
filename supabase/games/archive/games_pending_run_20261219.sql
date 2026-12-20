-- Shikshaq games: EVERYTHING the live database has not had yet. One file, run once.
-- The live database is as it was at Shikshaq commit 5be81d8 (7 December 2026). Every games change to the database made since then is
-- in this file, and each new one is added here (see the list). Paste the whole file into the Supabase SQL editor and press Run.
-- Take a backup first: the games schema cannot be restored once changed.
-- Only the games schema is touched; no row is changed or removed. It runs as one transaction (all or nothing) and is safe to run twice.
-- The site works before it is run (it checks which functions are there); once it is run, a reload switches everything on.
--
-- What is in it:
--   1. 9 December 2026: Skip batch (release_batch, and claim_batches never gives a person a batch they skipped) and the
--      "Source: memory" flag (a from_memory column, filled by submit_batch).
--   2. 11 December 2026: a held batch goes back 2 minutes after the page stops renewing it (closed or reloaded), not 15
--      (my_waiting, claim_batches, claims_keepalive). Return batch needs nothing new (it uses release_batch from 1).
--
-- At the end it shows the check: every row should say ok.

begin;

-- 1. (9 December 2026) Skip batch and the "Source: memory" flag
-- The AI can say a question was written from its own knowledge (a `Source: memory` line); approvers see it.
alter table games.questions add column if not exists from_memory boolean not null default false;

-- Get questions takes a list of batches the person skipped (kept on their own device): the older version goes.
drop function if exists games.claim_batches(text, int, text[], int, boolean);
drop function if exists games.claim_batches(text, int, text[], int, boolean, text[]);

-- Gives the signed-in team member a few batches (up to p_want, 3 at most), and only when none of the batches they hold has a
-- question still waiting (they get more when what they were given is all decided). A batch is one chapter, and is given only when
-- every question in it is of p_board and of p_grade or below (never above), and never to the person who sent it. The more of a batch's
-- waiting questions are in one of the person's subjects, the earlier it comes (all of a subject before a few), then the highest class,
-- then the oldest; with p_other (the page sends it once the person has said yes to another board) the lowest class comes first, going
-- up to theirs. Two people pressing the button together are served one after the other (the lock), so a batch can never go to both.
-- Returns the batches just given, all they hold and, when there is nothing for them and they hold nothing, the other board that has
-- batches for them (`next_board`, a name only) so the page can offer it.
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

-- Gives back ONE batch the caller holds (Skip batch: they don't know the topic), so someone else can be given it. The page keeps the
-- batches the person skipped on their own device for two weeks and sends them to claim_batches (p_skip) so they are not given again.
-- Returns 1 when a hold went back, 0 when they did not hold it. Everyone on the team.
create or replace function games.release_batch(p_batch text) returns int language plpgsql security definer set search_path = ''
as $$
declare
  n int;
begin
  if not games.can_approve() then raise exception 'Only people on the games team can approve questions.'; end if;
  delete from games.claims where reviewer = games.proven_email() and batch_id = btrim(coalesce(p_batch, ''));
  get diagnostics n = row_count;
  return n;
end $$;

-- Sending questions now stores the from-memory flag.
-- Send: the signed-in person's questions, as one batch (the site sends 500 at a time). Each must be for a chapter and
-- topic on the list (their names are taken from the list). A question may have up to 5 other answers and up to 5
-- wrong options, none the same as the answer or each other, and a fill-in sentence with exactly one ___ (the site
-- checks much more before sending; these are what the bank can't do without). Questions already waiting or approved
-- in the same chapter are skipped. A rejected question is just a rejected row: sending it again sends it as new. Returns
-- the batch ID, how many were sent and skipped, and the new question IDs.
create or replace function games.submit_batch(questions jsonb) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  mail text := games.proven_email();
  who text;
  day text := to_char(now() at time zone 'Asia/Kolkata', 'YYYYMMDD');
  seq int;
  bid text;
  q jsonb;
  qid text;
  cid text;
  tno int;
  qtext text;
  nq text;
  wrong text[];
  others text[];
  sentence text;
  why text;
  n int;
  ch games.chapters%rowtype;
  tp games.topics%rowtype;
  tname text;
  fixed boolean;
  seen text[] := '{}';
  first_cid text;
  sent int := 0;
  already int := 0;
  added text[] := '{}';
begin
  if games.team_role() is null then
    raise exception 'Only people on the games team can send questions. Sign in with Google, using the email on the team''s list.';
  end if;
  -- the name the team knows them by (else their Google name); never their email
  select coalesce(nullif(btrim(t.name), ''), nullif(btrim(auth.jwt() -> 'user_metadata' ->> 'full_name'), ''), nullif(btrim(auth.jwt() -> 'user_metadata' ->> 'name'), ''), 'A teacher')
  into who from games.team t where t.email = mail;
  who := left(who, 80);
  if jsonb_typeof(questions) is distinct from 'array' or jsonb_array_length(questions) not between 1 and 500 then
    raise exception 'Send between 1 and 500 questions at a time.';
  end if;
  perform pg_advisory_xact_lock(hashtext('games.submit_batch'));

  select coalesce(max(substring(b.batch_id from 11)::int), 0) + 1 into seq from games.batches b where b.batch_id like 'B' || day || '-%';
  bid := 'B' || day || '-' || lpad(seq::text, greatest(2, char_length(seq::text)), '0');
  insert into games.batches (batch_id, teacher, teacher_email) values (bid, who, mail);

  for q in select * from jsonb_array_elements(questions) loop
    cid := q ->> 'chapter_id';
    qtext := btrim(q ->> 'question');
    tno := (q ->> 'topic_no')::int;
    nq := games.norm(qtext);
    if cid is null then raise exception 'A question has no chapter ID.'; end if;
    -- a batch is one chapter
    if first_cid is null then first_cid := cid;
    elsif cid <> first_cid then raise exception 'A batch is one chapter: send each chapter on its own.';
    end if;
    why := games.codes_problem(q ->> 'board', q ->> 'subject', cid);
    if why is not null then raise exception '%', why; end if;
    -- the fixed list
    select * into ch from games.chapters c where c.chapter_id = cid;
    if not found then
      raise exception 'Chapter % (%, class %, %) isn''t on the list of chapters.', q ->> 'chapter_no', q ->> 'board', q ->> 'class', q ->> 'subject';
    end if;
    if games.norm(ch.name) is distinct from games.norm(q ->> 'chapter') then
      raise exception 'Chapter % is called "%" on the list, not "%".', ch.chapter_no, ch.name, q ->> 'chapter';
    end if;
    -- a question already waiting or approved (or twice in this send) is skipped before anything about its topic is touched
    if cid || '|' || nq = any(seen)
       or exists (select 1 from games.questions x where x.chapter_id = cid and games.norm(x.question) = nq and x.status <> 'rejected') then
      already := already + 1;
      continue;
    end if;
    seen := seen || (cid || '|' || nq);
    -- the list fixes a chapter's topics when it gives it any; otherwise its questions may go under topics of their own
    fixed := exists (select 1 from games.topics t where t.chapter_id = cid and t.from_list);
    tp := null;
    tname := btrim(coalesce(q ->> 'topic', ''));
    -- but topics nobody has used are not worth holding to: when a question's topic is not one the chapter has, the chapter's topics
    -- that have no questions are quietly deleted and the topics sent take their place (topics with questions stay)
    if fixed and tno is not null and not exists (select 1 from games.topics t where t.chapter_id = cid and t.topic_no = tno and games.norm(t.name) = games.norm(tname))
       and exists (select 1 from games.topics t where t.chapter_id = cid and not exists (select 1 from games.questions x where x.chapter_id = cid and x.topic_no = t.topic_no)) then
      delete from games.topics t where t.chapter_id = cid and not exists (select 1 from games.questions x where x.chapter_id = cid and x.topic_no = t.topic_no);
      perform games.list_note('topics', format('%s: topics with no questions replaced by the topics sent.', games.list_label(ch)));
      -- the chapter now takes topics of its own (the ones with questions stay, no longer held to the list)
      update games.topics t set from_list = false where t.chapter_id = cid;
      fixed := false;
    end if;
    if tno is not null then
      select * into tp from games.topics t where t.chapter_id = cid and t.topic_no = tno;
      if found then
        if games.norm(tp.name) is distinct from games.norm(tname) then
          raise exception 'Topic % of chapter % is called "%"%, not "%".', tno, ch.chapter_no, tp.name, case when tp.from_list then ' on the list' else '' end, tname;
        end if;
      elsif fixed then
        raise exception 'Chapter % ("%") has no topic % on the list.', ch.chapter_no, ch.name, tno;
      else
        -- a new topic: added to the chapter under the number and name it was sent with
        if tno not between 1 and 99 or char_length(tname) not between 1 and 120 then
          raise exception 'A topic needs a number from 1 to 99 and a name of at most 120 characters: "%".', qtext;
        end if;
        select * into tp from games.topics t where t.chapter_id = cid and games.norm(t.name) = games.norm(tname);
        if found then
          raise exception 'Chapter % ("%") already has "%" as topic %.', ch.chapter_no, ch.name, tp.name, tp.topic_no;
        end if;
        insert into games.topics (topic_id, chapter_id, topic_no, name, from_list)
        values (cid || 'T' || lpad(tno::text, 2, '0'), cid, tno, tname, false)
        returning * into tp;
      end if;
    elsif fixed then
      raise exception 'A question in chapter % ("%") has no topic. Put it under one of the chapter''s topics.', ch.chapter_no, ch.name;
    end if;
    -- multiple choice: up to 5 wrong options, each different from the answer and from each other
    wrong := coalesce((select array_agg(btrim(w.x) order by w.i)
                       from jsonb_array_elements_text(case when jsonb_typeof(q -> 'wrong_options') = 'array' then q -> 'wrong_options' else '[]' end)
                            with ordinality as w(x, i)), '{}');
    if cardinality(wrong) > 5 then raise exception 'A question has more than 5 wrong options: "%".', qtext; end if;
    if exists (select 1 from unnest(wrong) x where char_length(x) not between 1 and 100) then
      raise exception 'A wrong option is empty or longer than 100 characters: "%".', qtext;
    end if;
    if exists (select 1 from unnest(wrong) x where games.norm(x) = games.norm(q ->> 'answer')) then
      raise exception 'A wrong option is the same as the answer: "%".', qtext;
    end if;
    if (select count(distinct games.norm(x)) from unnest(wrong) x) <> cardinality(wrong) then
      raise exception 'A question has the same wrong option twice: "%".', qtext;
    end if;
    -- other answers that count: up to 5, each different from the answer and from each other
    others := coalesce((select array_agg(btrim(w.x) order by w.i)
                        from jsonb_array_elements_text(case when jsonb_typeof(q -> 'also') = 'array' then q -> 'also' else '[]' end)
                             with ordinality as w(x, i)), '{}');
    if cardinality(others) > 5 then raise exception 'A question has more than 5 other answers: "%".', qtext; end if;
    if exists (select 1 from unnest(others) x where char_length(x) not between 1 and 100) then
      raise exception 'Another answer is empty or longer than 100 characters: "%".', qtext;
    end if;
    if exists (select 1 from unnest(others) x where games.norm(x) = games.norm(q ->> 'answer'))
       or (select count(distinct games.norm(x)) from unnest(others) x) <> cardinality(others) then
      raise exception 'Another answer repeats the answer or another one: "%".', qtext;
    end if;
    -- the fill-in sentence: exactly one ___
    sentence := nullif(btrim(coalesce(q ->> 'fill', '')), '');
    if sentence is not null and (char_length(sentence) > 300 or sentence !~ '_{3,}' or sentence ~ '_{3,}[^_].*_{3,}') then
      raise exception 'The fill-in sentence needs exactly one ___ and at most 300 characters: "%".', qtext;
    end if;

    select coalesce(max(x.question_no), 0) + 1 into n from games.questions x where x.chapter_id = cid and coalesce(x.topic_no, 0) = coalesce(tno, 0);
    -- a question ID has three digits for its number (Q001 to Q999)
    if n > 999 then
      raise exception '% already has 999 questions, the most it can hold. Nothing was sent.',
        case when tno is null then format('Chapter %s ("%s")', ch.chapter_no, ch.name) else format('Topic %s ("%s") of chapter %s', tno, tp.name, ch.chapter_no) end;
    end if;
    insert into games.questions (question_id, batch_id, chapter_id, topic_id, board, class, subject, chapter_no, chapter,
                                 topic_no, topic, question_no, question, answer, also, fill, wrong_options, difficulty, from_memory)
    values (cid || 'T' || lpad(coalesce(tno, 0)::text, 2, '0') || 'Q' || lpad(n::text, 3, '0'), bid, cid,
            case when tno is null then null else cid || 'T' || lpad(tno::text, 2, '0') end,
            ch.board, ch.class, ch.subject, ch.chapter_no, ch.name, tno, coalesce(tp.name, ''),
            n, qtext, btrim(q ->> 'answer'), others, sentence, wrong, q ->> 'difficulty', coalesce((q ->> 'from_memory')::boolean, false))
    returning question_id into qid;
    added := added || qid;
    sent := sent + 1;
  end loop;

  if sent = 0 then
    delete from games.batches b where b.batch_id = bid;
    bid := null;
  end if;
  return jsonb_build_object('batch_id', bid, 'sent', sent, 'already', already, 'question_ids', to_jsonb(added));
end $$;

revoke execute on function games.claim_batches(text, int, text[], int, boolean, text[]), games.release_batch(text), games.submit_batch(jsonb) from public, anon, authenticated;
grant execute on function games.claim_batches(text, int, text[], int, boolean, text[]), games.release_batch(text), games.submit_batch(jsonb) to authenticated;

-- 2. (11 December 2026) a held batch goes back 2 minutes after the last renewal, not 15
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

-- The check: every row should say ok.
select 'column' as what, case when exists (select 1 from information_schema.columns where table_schema = 'games' and table_name = 'questions' and column_name = 'from_memory') then 'ok' else 'MISSING' end as result
union all select 'functions', case when to_regprocedure('games.release_batch(text)') is not null and to_regprocedure('games.claim_batches(text,integer,text[],integer,boolean,text[])') is not null and to_regprocedure('games.claim_batches(text,integer,text[],integer,boolean)') is null then 'ok' else 'MISSING' end
union all select 'closed to signed-out', case when not exists (select 1 from pg_proc p where p.pronamespace = 'games'::regnamespace and has_function_privilege('anon', p.oid, 'EXECUTE')) then 'ok' else 'OPEN' end
union all select 'holds last 2 minutes', case when (select bool_and(pg_get_functiondef(p.oid) like '%2 minutes%' and pg_get_functiondef(p.oid) not like '%15 minutes%')
    from pg_proc p where p.pronamespace = 'games'::regnamespace and p.proname in ('my_waiting', 'claim_batches', 'claims_keepalive')) then 'ok' else 'STILL 15' end;
