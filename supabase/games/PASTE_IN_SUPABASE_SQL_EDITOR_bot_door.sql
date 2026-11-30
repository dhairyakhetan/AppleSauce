-- =====================================================================================================================
-- Shikshaq's games team: the bot door (a way for a script to send questions without a person signing in).
--
-- What it is: one new table, games.bots, and one new function, games.bot_submit_batch(key, questions). A script that
-- knows a bot's secret key can send questions to Waiting, where HoDs approve them as usual. Nothing else changes: the
-- normal sending function (games.submit_batch) is not touched, and no existing table or function is changed.
--
-- Safe by construction:
--   * The key is never stored: only its SHA-256 hash is (a 64-letter code). Whoever runs this file never sees the key.
--   * A bot can only do one thing: send questions, through the same checks as a person (the list of chapters, topics,
--     duplicates, options), into Waiting. It can't approve, read, or change anything.
--   * A daily limit per bot (India time). Over it, the whole send is refused and nothing is kept.
--   * Turn a bot off at any time:  update games.bots set active = false where bot_id = 'ai-writer';
--     New key: make one (tools/games-generate/make-bot-key.ts) and  update games.bots set key_hash = '<new hash>' where bot_id = ...;
--     Remove all of it:  drop function games.bot_submit_batch(text, jsonb), games._submit_core(text, text, jsonb); drop table games.bots;
--   * One transaction, and it ends with a check that nothing outside this change moved.
--   * ONE permission is added to something that already exists: schema `games` is opened (usage) to the `anon` role, so a
--     script holding only the site's public key can reach the door. Every other function is still closed to `anon`
--     (the check below proves it), and no table can be read or written by `anon`.
--
-- How to run it (Supabase dashboard, SQL editor). Take a backup first: the games schema can't be restored.
--   1. On your own computer make a key:  npx tsx tools/games-generate/make-bot-key.ts   It prints the key (keep it safe,
--      it goes only in your own environment variable) and a 64-letter hash. Send only the HASH to whoever runs this.
--   2. Put the hash on the KEY HASH line below. Change the bot's name or daily limit on the lines above it if you like.
--   3. Run the whole file as it is. It is a dry run: it does everything, checks it, then undoes it, and ends with
--      "Dry run passed". Nothing is kept.
--   4. Change 'yes' to 'no' on the DRY RUN line, and run the whole file again. This time it is kept.
--   5. The last four lines of the file print the check: it should say ok, bots 1, door_open true, normal_door_still_closed true.
-- =====================================================================================================================

begin;

-- 1. DRY RUN: 'yes' does everything and then undoes it. Change it to 'no' to keep it.
select set_config('games_bot.dry_run', 'yes', true);
-- 2. THE BOT: a short id (letters, digits, dashes), the name HoDs see as the author, the most questions it may send a day
-- (India time), and the hash of its key (64 letters and digits from make-bot-key.ts).
select set_config('games_bot.id', 'ai-writer', true);
select set_config('games_bot.name', 'AI writer', true);
select set_config('games_bot.daily_cap', '300', true);
select set_config('games_bot.key_hash', 'PASTE_THE_64_LETTER_HASH_HERE', true);

-- What exists now, so that the end can show nothing else moved: everything outside `games`, and every function and table
-- already in `games`.
select set_config('games_bot.before_outside', (
  select md5(coalesce(string_agg(x, '|' order by x), '')) from (
    select 'f:' || n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' || md5(p.prosrc) || coalesce(p.proacl::text, '') as x
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('games', 'pg_catalog', 'information_schema', 'pg_toast')
    union all
    select 't:' || n.nspname || '.' || c.relname || c.relkind::text || coalesce(c.relacl::text, '')
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname not in ('games', 'pg_catalog', 'information_schema', 'pg_toast')
  ) s), true);
select set_config('games_bot.before_inside', (
  select md5(coalesce(string_agg(x, '|' order by x), '')) from (
    select 'f:' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' || md5(p.prosrc) || coalesce(p.proacl::text, '') as x
    from pg_proc p where p.pronamespace = 'games'::regnamespace
    union all
    select 't:' || c.relname || c.relkind::text || coalesce(c.relacl::text, '') from pg_class c where c.relnamespace = 'games'::regnamespace
  ) s), true);

-- ---------------------------------------------------------------- the bots

create table games.bots (
  bot_id text primary key check (bot_id ~ '^[a-z0-9][a-z0-9-]{1,29}$'),
  name text not null check (char_length(btrim(name)) between 1 and 70),
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  daily_cap int not null check (daily_cap between 1 and 5000),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table games.bots enable row level security;
revoke all on games.bots from public, anon, authenticated;

-- ---------------------------------------------------------------- the checks and the saving, as for a person

-- The same checks and saving as games.submit_batch, for a sender that is already known: `mail` is the batch's sender (a
-- bot is "bot:" and its id, which no email can be, as an email has an "@") and `who` the name HoDs see. Nobody can call
-- it directly; games.bot_submit_batch does, after checking the key. Its lines below the declarations are
-- games.submit_batch's own, from the question count on; the test suite fails if the two ever differ.
create function games._submit_core(mail text, who text, questions jsonb) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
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
  back text[];
  ch games.chapters%rowtype;
  tp games.topics%rowtype;
  tname text;
  fixed boolean;
  seen text[] := '{}';
  sent int := 0;
  already int := 0;
  sent_back int := 0;
  back_ids text[] := '{}';
  added text[] := '{}';
begin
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
    select array_agg(x.question_id) into back from games.questions x join games.batches b on b.batch_id = x.batch_id
    where x.chapter_id = cid and x.status = 'rejected' and games.norm(x.question) = nq
      and games.norm(x.answer) = games.norm(q ->> 'answer') and x.also = others and coalesce(x.fill, '') = coalesce(sentence, '')
      and x.wrong_options = wrong and b.teacher_email = mail;
    if back is not null then
      sent_back := sent_back + 1;
      back_ids := back_ids || back;
      continue;
    end if;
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
  return jsonb_build_object('batch_id', bid, 'sent', sent, 'already', already, 'sent_back', sent_back, 'sent_back_ids', to_jsonb(back_ids), 'question_ids', to_jsonb(added));
end $$;
revoke all on function games._submit_core(text, text, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- the door

create function games.bot_submit_batch(secret text, questions jsonb) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  b games.bots%rowtype;
  result jsonb;
  today int;
begin
  select * into b from games.bots x where x.key_hash = encode(sha256(convert_to(coalesce(secret, ''), 'UTF8')), 'hex') and x.active;
  if not found then
    perform pg_sleep(1); -- a wrong key costs a second, so guessing is no use
    raise exception 'That key isn''t valid, or the bot is turned off.';
  end if;
  result := games._submit_core('bot:' || b.bot_id, left(btrim(b.name), 80), questions);
  -- the day's limit (India time), counted after sending: over it, everything of this send is undone
  select count(*) into today from games.questions q join games.batches bt on bt.batch_id = q.batch_id
  where bt.teacher_email = 'bot:' || b.bot_id
    and bt.sent_at >= (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata');
  if today > b.daily_cap then
    raise exception 'The bot''s limit is % questions a day, and this would make %. Nothing was sent.', b.daily_cap, today;
  end if;
  return result;
end $$;
revoke all on function games.bot_submit_batch(text, jsonb) from public, anon, authenticated;
grant execute on function games.bot_submit_batch(text, jsonb) to anon, authenticated;
-- a script with only the site's public key reaches the door through the schema; every other function stays closed to anon
grant usage on schema games to anon;

-- ---------------------------------------------------------------- the bot

do $$
declare
  hash text := current_setting('games_bot.key_hash');
begin
  if hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Put the key''s 64-letter hash on the KEY HASH line near the top (from make-bot-key.ts), then run the script again. Nothing was kept.';
  end if;
  insert into games.bots (bot_id, name, key_hash, daily_cap)
  values (current_setting('games_bot.id'), btrim(current_setting('games_bot.name')), hash, current_setting('games_bot.daily_cap')::int);
end $$;

-- ---------------------------------------------------------------- the checks

do $$
declare
  bad text;
begin
  -- nothing outside `games` changed
  if (select md5(coalesce(string_agg(x, '|' order by x), '')) from (
        select 'f:' || n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' || md5(p.prosrc) || coalesce(p.proacl::text, '') as x
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname not in ('games', 'pg_catalog', 'information_schema', 'pg_toast')
        union all
        select 't:' || n.nspname || '.' || c.relname || c.relkind::text || coalesce(c.relacl::text, '')
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname not in ('games', 'pg_catalog', 'information_schema', 'pg_toast')
      ) s) is distinct from current_setting('games_bot.before_outside') then
    raise exception 'Stopped: something outside the games schema would have changed. Nothing was kept.';
  end if;
  -- no function or table that was already in `games` changed (the three new ones are left out)
  if (select md5(coalesce(string_agg(x, '|' order by x), '')) from (
        select 'f:' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' || md5(p.prosrc) || coalesce(p.proacl::text, '') as x
        from pg_proc p where p.pronamespace = 'games'::regnamespace and p.proname not in ('bot_submit_batch', '_submit_core')
        union all
        select 't:' || c.relname || c.relkind::text || coalesce(c.relacl::text, '')
        from pg_class c where c.relnamespace = 'games'::regnamespace and c.relname not in ('bots') and c.relname not like 'bots\_%'
      ) s) is distinct from current_setting('games_bot.before_inside') then
    raise exception 'Stopped: something that already existed in the games schema would have changed. Nothing was kept.';
  end if;
  -- anon can call the door and nothing else; nobody but the door can call the core
  select string_agg(p.proname, ', ') into bad from pg_proc p
  where p.pronamespace = 'games'::regnamespace and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'EXECUTE')
    and p.proname <> 'bot_submit_batch';
  if bad is not null then raise exception 'Stopped: signed-out visitors could call %. Nothing was kept.', bad; end if;
  if has_function_privilege('anon', 'games._submit_core(text, text, jsonb)', 'EXECUTE')
     or has_function_privilege('authenticated', 'games._submit_core(text, text, jsonb)', 'EXECUTE') then
    raise exception 'Stopped: the inner function could be called directly. Nothing was kept.';
  end if;
  if has_table_privilege('anon', 'games.bots', 'SELECT') or has_table_privilege('authenticated', 'games.bots', 'SELECT')
     or has_table_privilege('anon', 'games.bots', 'INSERT') or has_table_privilege('authenticated', 'games.bots', 'UPDATE') then
    raise exception 'Stopped: the bots table could be read or written directly. Nothing was kept.';
  end if;
end $$;

-- The dry run ends here, with everything undone.
do $$
begin
  if current_setting('games_bot.dry_run') is distinct from 'no' then
    raise exception 'Dry run passed: everything worked and nothing outside the bot door would change. Nothing was kept. To install it, change ''yes'' to ''no'' on the DRY RUN line near the top and run the whole file again.';
  end if;
end $$;

commit;

-- The check (should say: ok | 1 | true | true)
select 'ok' as check, (select count(*) from games.bots) as bots,
       has_function_privilege('anon', 'games.bot_submit_batch(text, jsonb)', 'EXECUTE') as door_open,
       not has_function_privilege('anon', 'games.submit_batch(jsonb)', 'EXECUTE') as normal_door_still_closed;
