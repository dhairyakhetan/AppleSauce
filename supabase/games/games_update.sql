-- Games update: Get questions, your own approving, one batch per chapter. Safe to run more than once.
-- Paste this WHOLE file into the Supabase SQL editor of the project that has the games schema, and press Run.
-- It does these things:
--   1. Get questions: two tables (claims, claim_log) and four functions (claim_batches, claim_stats, claims_keepalive, release_claims), so each
--      reviewer is given a few batches and no batch is ever given to two people. A batch is held on a 15 minute lease that the page renews
--      while the person is there and working; close the tab or walk away and it lapses and the batch goes back to the pool.
--   2. Approve questions shows each person only their own: the batches they were given (my_waiting), and what they approved and what they
--      rejected themselves (my_decided). Nobody sees the whole waiting pile, how many questions are waiting, who wrote a batch, or what
--      others decided. The functions that showed all that (waiting_count, hod_questions, hod_approved, bank_count, claims_now) are removed.
--   3. Members can approve and reject (before: only HoDs and admins), but only questions in a batch they were given (or that they decided
--      themselves, to change their mind), never their own, and never a batch given to someone else. An admin can step in anywhere.
--   4. One batch is one chapter: a send with questions of two chapters is refused (the site sends each chapter on its own).
--   5. Rejected questions just stay rejected: the "questions sent back to the writer" feature is gone (my_sent_back and mark_sent_back_seen are
--      dropped), and a rejected question that is sent again goes in as new. Existing rejected questions and their reasons are kept.
--   6. Topics nobody has used are quietly replaced when a file brings its own; the list the pages read (catalog) says how many questions each topic has.
--   7. The Team page shows HoDs and admins what each person has approved and rejected, in the last 7 days and all time (team_activity).
--   8. Removing someone from the team gives their held batches back at once.
-- All or nothing: if anything fails, nothing is kept. Nothing outside the games schema is touched.
-- Read the stats afterwards with:  select jsonb_pretty(games.claim_stats());

begin;

-- Who may approve and send back questions (Approve questions and Get questions): everyone on the team (1 December 2026;
-- before that only HoDs and admins).
create or replace function games.can_approve() returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(games.team_role() in ('member', 'hod', 'admin'), false) $$;

-- An admin takes someone off the team.
create or replace function games.admin_remove(person text) returns void language plpgsql security definer set search_path = ''
as $$
declare
  mail text := lower(btrim(coalesce(person, '')));
begin
  if games.team_role() is distinct from 'admin' then raise exception 'Only a games admin can change the team.'; end if;
  if mail = games.proven_email() then raise exception 'You can''t remove yourself.'; end if;
  if exists (select 1 from games.team t where t.email = mail and t.moderator) then raise exception 'The moderator can''t be removed.'; end if;
  delete from games.team where email = mail;
  delete from games.claims where reviewer = mail; -- the batches they held go back to the pool at once
end $$;

-- The list, for the team's pages: every chapter with its topics, in order, and how many questions each topic has. `open` is true for a
-- chapter whose topics the list doesn't fix: its questions may go under topics of their own. (A topic with no questions is
-- replaced by the topics a file brings, quietly: see submit_batch.)
create or replace function games.catalog() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if games.team_role() is null then raise exception 'Only people on the games team can see this.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('chapter_id', c.chapter_id, 'board', c.board, 'class', c.class, 'subject', c.subject,
                                        'chapter_no', c.chapter_no, 'name', c.name,
                                        'open', not exists (select 1 from games.topics t where t.chapter_id = c.chapter_id and t.from_list),
                                        'topics', coalesce((select jsonb_agg(jsonb_build_object('topic_id', t.topic_id, 'topic_no', t.topic_no, 'name', t.name,
                                                                                         'questions', (select count(*) from games.questions q where q.chapter_id = c.chapter_id and q.topic_no = t.topic_no)) order by t.topic_no)
                                                            from games.topics t where t.chapter_id = c.chapter_id), '[]'))
                     order by c.board, c.class, c.subject, c.chapter_no)
    from games.chapters c
  ), '[]');
end $$;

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
    -- the list fixes a chapter's topics when it gives it any; otherwise its questions may go under topics of their own
    fixed := exists (select 1 from games.topics t where t.chapter_id = cid and t.from_list);
    tp := null;
    tname := btrim(coalesce(q ->> 'topic', ''));
    -- but topics nobody has used are not worth holding to: when a question's topic is not one the chapter has, the chapter's topics
    -- that have no questions are quietly deleted and the topics sent take their place (topics with questions stay)
    if fixed and (tno is null or not exists (select 1 from games.topics t where t.chapter_id = cid and t.topic_no = tno and games.norm(t.name) = games.norm(tname)))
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

    if cid || '|' || nq = any(seen)
       or exists (select 1 from games.questions x where x.chapter_id = cid and games.norm(x.question) = nq and x.status <> 'rejected') then
      already := already + 1;
      continue;
    end if;
    seen := seen || (cid || '|' || nq);
    select coalesce(max(x.question_no), 0) + 1 into n from games.questions x where x.chapter_id = cid and coalesce(x.topic_no, 0) = coalesce(tno, 0);
    -- a question ID has three digits for its number (Q001 to Q999)
    if n > 999 then
      raise exception '% already has 999 questions, the most it can hold. Nothing was sent.',
        case when tno is null then format('Chapter %s ("%s")', ch.chapter_no, ch.name) else format('Topic %s ("%s") of chapter %s', tno, tp.name, ch.chapter_no) end;
    end if;
    insert into games.questions (question_id, batch_id, chapter_id, topic_id, board, class, subject, chapter_no, chapter,
                                 topic_no, topic, question_no, question, answer, also, fill, wrong_options, difficulty)
    values (cid || 'T' || lpad(coalesce(tno, 0)::text, 2, '0') || 'Q' || lpad(n::text, 3, '0'), bid, cid,
            case when tno is null then null else cid || 'T' || lpad(tno::text, 2, '0') end,
            ch.board, ch.class, ch.subject, ch.chapter_no, ch.name, tno, coalesce(tp.name, ''),
            n, qtext, btrim(q ->> 'answer'), others, sentence, wrong, q ->> 'difficulty')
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

-- The questions the caller is checking now: the waiting ones in the batches Get questions gave them (a hold that has not
-- lapsed), oldest batch first. Never anybody else's batches, never who wrote one, and no counts of what else is waiting.
-- Everyone on the team.
create or replace function games.my_waiting() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not games.can_approve() then raise exception 'Only people on the games team can approve questions.'; end if;
  return (
    select coalesce(jsonb_agg((to_jsonb(q) - 'reviewed_by' - 'seen_at') || jsonb_build_object('sent_at', b.sent_at) order by b.sent_at, b.batch_id, q.question_id), '[]')
    from games.claims c
    join games.batches b on b.batch_id = c.batch_id
    join games.questions q on q.batch_id = c.batch_id and q.status = 'pending'
    where c.reviewer = games.proven_email() and c.seen_at > now() - interval '15 minutes'
  );
end $$;

-- The questions the caller approved (p_status 'approved') or rejected ('rejected'), newest first, a page at a time: the page
-- after (before_at, before_id). Only their own decisions, never anybody else's. Everyone on the team.
create or replace function games.my_decided(p_status text, before_at timestamptz default null, before_id text default null, take int default 200) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not games.can_approve() then raise exception 'Only people on the games team can approve questions.'; end if;
  if p_status is null or p_status not in ('approved', 'rejected') then raise exception 'Unknown status.'; end if;
  return (
    select coalesce(jsonb_agg((to_jsonb(q) - 'reviewed_by' - 'seen_at') || jsonb_build_object('sent_at', b.sent_at) order by q.reviewed_at desc, q.question_id desc), '[]')
    from (
      select * from games.questions x
      where x.reviewed_by = games.proven_email() and x.status = p_status
        and (x.reviewed_at, x.question_id) < (coalesce(before_at, 'infinity'), coalesce(before_id, ''))
      order by x.reviewed_at desc, x.question_id desc
      limit least(greatest(coalesce(take, 200), 1), 1000)
    ) q join games.batches b on b.batch_id = q.batch_id
  );
end $$;

-- Approve (approved), reject with a reason (rejected) or move back to waiting (pending). Returns what changed and what was
-- skipped. Everyone on the team, but only for questions in a batch Get questions gave them or that they decided themselves
-- (to change their mind), never their own questions (an admin can step in anywhere).
create or replace function games.hod_set_status(ids text[], new_status text, reason text default '') returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me text := games.proven_email();
  why text := btrim(coalesce(reason, ''));
  skipped text[] := '{}';
  done jsonb;
  holder text;
begin
  if not games.can_approve() then raise exception 'Only people on the games team can approve questions.'; end if;
  if new_status is null or new_status not in ('pending', 'approved', 'rejected') then raise exception 'Unknown status.'; end if;
  if new_status = 'rejected' and why = '' then raise exception 'Say why the question is being rejected.'; end if;
  -- a member never approves or rejects their own questions: someone else checks them
  if games.team_role() = 'member' and exists (select 1 from games.questions q join games.batches b on b.batch_id = q.batch_id
                                              where q.question_id = any(ids) and b.teacher_email = me) then
    raise exception 'You can''t approve or reject your own questions. Someone else checks them.';
  end if;
  if games.team_role() <> 'admin' then
    -- a batch Get questions gave to someone else is theirs to check
    select coalesce(t.name, 'someone else') into holder
    from games.claims c join games.questions q on q.batch_id = c.batch_id left join games.team t on t.email = c.reviewer
    where q.question_id = any(ids) and c.reviewer <> me and c.seen_at > now() - interval '15 minutes' limit 1;
    if holder is not null then raise exception 'Some of these questions are in a batch that was given to % to check.', holder; end if;
    -- and only what they were given (or decided themselves) can be decided: nobody checks questions they were not given
    if exists (select 1 from games.questions q
               where q.question_id = any(ids) and q.reviewed_by is distinct from me
                 and not exists (select 1 from games.claims c where c.batch_id = q.batch_id and c.reviewer = me)) then
      raise exception 'Some of these questions are not in a batch you were given. Press Get questions.';
    end if;
  end if;
  -- a rejected question stays rejected while the same question (sent again) is waiting or approved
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
        reviewed_by = case when new_status = 'pending' then null else me end
    where q.question_id = any(ids) and q.question_id <> all(skipped)
      -- nothing to do when it already has this status (and this reason): its time stays as it is
      and (q.status is distinct from new_status or (new_status = 'rejected' and q.note is distinct from why))
    returning q.question_id
  )
  select coalesce(jsonb_agg(changed.question_id), '[]') into done from changed;
  return jsonb_build_object('changed', done, 'skipped', to_jsonb(skipped));
end $$;

-- ---------------------------------------------------------------- checking batches: who has which

-- "Get questions": the batches a reviewer was given. One row per batch while somebody holds it, and the primary key is
-- what keeps two people from ever holding the same one. A hold is a lease: it lasts 15 minutes from `seen_at`, and the
-- page renews it every couple of minutes while the person is there and working (claims_keepalive). Close the tab or
-- walk away and it lapses, and the batch can be given to someone else; the questions in it are still waiting, untouched.
-- A hold also ends when nothing in the batch is waiting.
create table if not exists games.claims (
  batch_id text primary key references games.batches on delete cascade,
  reviewer text not null,
  claimed_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
-- Every claim ever made, for the stats: who, which batch, how many questions, and the details they gave.
create table if not exists games.claim_log (
  id bigint generated always as identity primary key,
  reviewer text not null,
  batch_id text not null,
  questions int not null,
  board text,
  grade smallint,
  subjects text[] not null default '{}',
  claimed_at timestamptz not null default now()
);
create index if not exists questions_reviewer on games.questions (reviewed_by, status, reviewed_at desc, question_id desc);
create index if not exists claim_log_reviewer on games.claim_log (reviewer, claimed_at desc);
-- a database that ran the first version of this file has the table without the lease column
alter table games.claims add column if not exists seen_at timestamptz not null default now();

-- Gives the signed-in HoD or admin a few batches (up to p_want, 3 by default), and only when none of the batches they hold has a
-- question still waiting (they get more when what they were given is all decided), whose every
-- waiting question is of their board and at or below their grade, never their own batch. The more of a batch's waiting questions are in
-- one of their subjects, the earlier it comes (all of a subject before a few), then the highest grade, then the oldest. Two people pressing the button together are served one
-- after the other (the lock), so a batch can never go to both. Returns the batches just given and all they hold.
create or replace function games.claim_batches(p_board text, p_grade int, p_subjects text[] default '{}', p_want int default 3) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me text := games.proven_email();
  want int := least(greatest(coalesce(p_want, 3), 1), 10);
  subs text[] := coalesce(p_subjects, '{}');
  have int;
  got text[] := '{}';
begin
  if not games.can_approve() then raise exception 'Only people on the games team can approve questions.'; end if;
  if p_grade is null or p_grade not between 1 and 12 then raise exception 'Pick your grade first.'; end if;
  if btrim(coalesce(p_board, '')) = '' then raise exception 'Pick your board first.'; end if;
  perform pg_advisory_xact_lock(hashtext('games.claim_batches'));
  select count(*) into have from games.claims c
  where c.reviewer = me and c.seen_at > now() - interval '15 minutes'
    and exists (select 1 from games.questions q where q.batch_id = c.batch_id and q.status = 'pending');
  -- only when everything they were given is decided: while a batch of theirs still has questions waiting, nothing more is given
  if have = 0 then
    with free as (
      select b.batch_id, count(*)::int n
      from games.batches b
      join games.questions q on q.batch_id = b.batch_id and q.status = 'pending'
      left join games.claims c on c.batch_id = b.batch_id
      where b.teacher_email <> me and (c.batch_id is null or c.seen_at <= now() - interval '15 minutes')
      group by b.batch_id, b.sent_at
      having bool_and(lower(q.board) = lower(btrim(p_board))) and bool_and(q.class <= p_grade)
      order by (count(*) filter (where q.subject = any(subs)))::numeric / count(*) desc, max(q.class) desc, b.sent_at, b.batch_id
      limit want - have
    ), took as (
      insert into games.claims (batch_id, reviewer) select f.batch_id, me from free f
      on conflict (batch_id) do update set reviewer = excluded.reviewer, claimed_at = now(), seen_at = now()
        where games.claims.seen_at <= now() - interval '15 minutes'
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
    where c.reviewer = me and c.seen_at > now() - interval '15 minutes'
      and exists (select 1 from games.questions q where q.batch_id = c.batch_id and q.status = 'pending')), '[]'));
end $$;

-- Keeps the caller's holds while the page is open and they are working: renews each one that has not lapsed and returns
-- the batches still held (a hold that lapsed is gone, and the page tells them to press Get questions again). Everyone on the team.
create or replace function games.claims_keepalive() returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  me text := games.proven_email();
begin
  if not games.can_approve() then raise exception 'Only people on the games team can approve questions.'; end if;
  update games.claims c set seen_at = now()
  where c.reviewer = me and c.seen_at > now() - interval '15 minutes'
    and exists (select 1 from games.questions q where q.batch_id = c.batch_id and q.status = 'pending');
  return coalesce((
    select jsonb_agg(c.batch_id order by c.claimed_at, c.batch_id) from games.claims c
    where c.reviewer = me and c.seen_at > now() - interval '15 minutes'
      and exists (select 1 from games.questions q where q.batch_id = c.batch_id and q.status = 'pending')), '[]');
end $$;

-- Gives the caller's holds back at once (the page does this as the tab closes, when it can). Returns how many batches with
-- questions still waiting went back.
create or replace function games.release_claims() returns int language plpgsql security definer set search_path = ''
as $$
declare
  n int;
begin
  if not games.can_approve() then raise exception 'Only people on the games team can approve questions.'; end if;
  with gone as (delete from games.claims where reviewer = games.proven_email() returning batch_id)
  select count(*)::int into n from gone g where exists (select 1 from games.questions q where q.batch_id = g.batch_id and q.status = 'pending');
  return n;
end $$;

-- What each person on the team has decided: questions approved and rejected in the last 7 days and all time (what they hold now:
-- a question moved back to waiting is no longer counted for anyone). Members first, then HoDs, then admins; the moderator is left
-- out. HoDs and admins, for the Team page.
create or replace function games.team_activity() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if coalesce(games.team_role() in ('admin', 'hod'), false) is not true then raise exception 'Only HoDs and admins can see this.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('email', t.email, 'name', t.name, 'role', t.role, 'moderator', t.moderator,
             'approved_week', coalesce(s.aw, 0), 'rejected_week', coalesce(s.rw, 0), 'approved_all', coalesce(s.aa, 0), 'rejected_all', coalesce(s.ra, 0))
           order by case t.role when 'member' then 0 when 'hod' then 1 else 2 end, coalesce(t.name, t.email))
    from games.team t
    left join lateral (
      select count(*) filter (where q.status = 'approved' and q.reviewed_at > now() - interval '7 days') aw,
             count(*) filter (where q.status = 'rejected' and q.reviewed_at > now() - interval '7 days') rw,
             count(*) filter (where q.status = 'approved') aa,
             count(*) filter (where q.status = 'rejected') ra
      from games.questions q where q.reviewed_by = t.email
    ) s on true
    where not t.moderator
  ), '[]');
end $$;

-- The stats, per reviewer: batches and questions given, and what they did with questions since. Admins. Read with:
--   select jsonb_pretty(games.claim_stats());
create or replace function games.claim_stats() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if games.team_role() is distinct from 'admin' then raise exception 'Only a games admin can see the stats.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('reviewer', s.reviewer, 'name', t.name, 'batches', s.batches, 'questions', s.questions, 'last_claim', s.last_claim,
             'approved', (select count(*) from games.questions q where q.reviewed_by = s.reviewer and q.status = 'approved'),
             'rejected', (select count(*) from games.questions q where q.reviewed_by = s.reviewer and q.status = 'rejected')) order by s.last_claim desc)
    from (select l.reviewer, count(*) batches, sum(l.questions) questions, max(l.claimed_at) last_claim from games.claim_log l group by l.reviewer) s
    left join games.team t on t.email = s.reviewer), '[]');
end $$;

-- Nobody reads or writes the new tables directly; the functions do it for them.
alter table games.claims enable row level security;
alter table games.claim_log enable row level security;
revoke all on games.claims, games.claim_log from public, anon, authenticated;

-- What a person sees and does on Approve questions is only their own (my_waiting, my_decided) and the functions it was built on: the ones that
-- showed everybody's waiting questions, who wrote them and how many there are, are gone.
drop function if exists games.waiting_count(), games.hod_questions(), games.hod_approved(timestamptz, text, int), games.bank_count(), games.claims_now();

-- The new functions are for signed-in people only (each checks the team list itself); can_approve is only used inside.
revoke execute on function games.claim_batches(text, int, text[], int), games.claim_stats(), games.claims_keepalive(), games.release_claims(), games.team_activity(), games.can_approve(),
  games.my_waiting(), games.my_decided(text, timestamptz, text, int), games.hod_set_status(text[], text, text), games.admin_remove(text) from public, anon, authenticated;
grant execute on function games.claim_batches(text, int, text[], int), games.claim_stats(), games.claims_keepalive(), games.release_claims(), games.team_activity(),
  games.my_waiting(), games.my_decided(text, timestamptz, text, int), games.hod_set_status(text[], text, text), games.admin_remove(text) to authenticated;

-- The sent-back feature is gone: its functions and its index.
drop function if exists games.my_sent_back();
drop function if exists games.mark_sent_back_seen(text[]);
drop index if exists games.questions_sent_back;

commit;

-- The check: it should say ok in all nine rows.
select 'tables' as what, case when to_regclass('games.claims') is not null and to_regclass('games.claim_log') is not null
    and exists (select 1 from information_schema.columns where table_schema = 'games' and table_name = 'claims' and column_name = 'seen_at') then 'ok' else 'MISSING' end as result
union all select 'functions', case when (select count(*) from pg_proc where pronamespace = 'games'::regnamespace and proname in ('claim_batches', 'claim_stats', 'claims_keepalive', 'release_claims', 'can_approve', 'team_activity', 'my_waiting', 'my_decided')) = 8 then 'ok' else 'MISSING' end
union all select 'closed to signed-out', case when not has_function_privilege('anon', 'games.claim_batches(text, int, text[], int)', 'execute') and not has_function_privilege('anon', 'games.my_waiting()', 'execute')
    and not has_function_privilege('anon', 'games.my_decided(text, timestamptz, text, int)', 'execute') and not has_function_privilege('anon', 'games.hod_set_status(text[], text, text)', 'execute')
    and not has_table_privilege('anon', 'games.claims', 'select') then 'ok' else 'OPEN' end
union all select 'members can approve', case when pg_get_functiondef('games.my_waiting()'::regprocedure) like '%can_approve%' and pg_get_functiondef('games.hod_set_status(text[], text, text)'::regprocedure) like '%can_approve%' then 'ok' else 'MISSING' end
union all select 'sent-back feature gone', case when not exists (select 1 from pg_proc where pronamespace = 'games'::regnamespace and proname in ('my_sent_back', 'mark_sent_back_seen')) and pg_get_functiondef('games.submit_batch(jsonb)'::regprocedure) not like '%sent_back%' then 'ok' else 'STILL THERE' end
union all select 'unused topics replaced', case when pg_get_functiondef('games.submit_batch(jsonb)'::regprocedure) like '%quietly deleted%' and pg_get_functiondef('games.catalog()'::regprocedure) like '%questions%' then 'ok' else 'MISSING' end
union all select 'guards on approving', case when pg_get_functiondef('games.hod_set_status(text[], text, text)'::regprocedure) like '%your own questions%' and pg_get_functiondef('games.hod_set_status(text[], text, text)'::regprocedure) like '%given to%'
    and pg_get_functiondef('games.hod_set_status(text[], text, text)'::regprocedure) like '%not in a batch you were given%' then 'ok' else 'MISSING' end
union all select 'one batch is one chapter', case when pg_get_functiondef('games.submit_batch(jsonb)'::regprocedure) like '%A batch is one chapter%' then 'ok' else 'MISSING' end
union all select 'whole pile no longer shown', case when not exists (select 1 from pg_proc where pronamespace = 'games'::regnamespace and proname in ('waiting_count', 'hod_questions', 'hod_approved', 'bank_count', 'claims_now')) then 'ok' else 'STILL THERE' end;
