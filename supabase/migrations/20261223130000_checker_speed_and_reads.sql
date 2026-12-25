-- Quicker checker screens, and two numbers that were wrong. Measured on 23 Dec 2026.
--
--   1. checker_question_servable ("can this question be handed out?") and verifier_question_waiting were written in SQL.
--      Called from inside another function, Postgres planned each helper inside them again for every single question:
--      6.7 s to look at 6,867 questions. The same rules written in plpgsql keep their plans: 0.6 s, same answers.
--   2. verifier_my_papers asked that question twice for every open question; now once.
--   3. The answer to a verdict already carries the next question. It now also carries how sure the computer was and the
--      question's diagrams, so the screen does not have to ask for them separately.
--   4. A question is lent for ten minutes. If the person was still typing when they ran out, and nobody else has taken
--      the question and the paper is still theirs, the answer is accepted.
--   5. my_paper_reads(): the reader's own list of papers opened. The menu said 0 to everyone.
--   6. site_counts and home_facet_counts leave out teachers who paused their listing, as every list on the site does.
--   7. Old rows of the sign-in counter table are cleared once a day, and a profile view must be of a real teacher.

-- Both keep the old habit for a rule that has no answer (a question with no page noted): null, "cannot say", which counts
-- as not ready to hand out and not waiting either.
create or replace function public.checker_question_servable(p_q public.audit_questions)
returns boolean
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_picture boolean;
  v_reference boolean;
begin
  if p_q.kind is distinct from 'question' or p_q.review_bucket is distinct from 'kid'
     or p_q.question_passed is distinct from false or p_q.set_aside_at is not null then
    return false;
  end if;
  if coalesce(p_q.source ->> 'pipeline', '') = 'english_w14' then
    return false;
  end if;
  if not coalesce(public.checker_body_ok(p_q), false) then
    -- Words missing is fine when the page they are on was checked and its picture is stored.
    if not ('incomplete_text' = any (coalesce(p_q.flag_reasons, '{}'::text[])))
       or coalesce(p_q.source ->> 'page_verified', '') <> 'true'
       or coalesce(p_q.source ->> 'page', '') !~ '^[0-9]{1,3}$' then
      return false;
    end if;
    perform 1 from public.audit_paper_pages pg
     where pg.audit_paper_id = p_q.paper_id and pg.page = (p_q.source ->> 'page')::int;
    if not found then
      return false;
    end if;
  end if;
  v_picture := public.checker_has_picture(p_q);
  if v_picture = false then
    return false;
  end if;
  v_reference := public.checker_reference_ok(p_q);
  if v_reference = false then
    return false;
  end if;
  perform 1 from public.audit_papers ap
   where ap.id = p_q.paper_id
     and ap.source in ('live_copy', 'new_ocr')
     and not ('pdf_mismatch' = any (coalesce(ap.flag_reasons, '{}'::text[])));
  if not found then
    return false;
  end if;
  return v_picture and v_reference;
end;
$$;
revoke all on function public.checker_question_servable(public.audit_questions) from public, anon, authenticated;

create or replace function public.verifier_question_waiting(p_q public.audit_questions)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_ready boolean;
begin
  if p_q.kind is distinct from 'question' or p_q.review_bucket is distinct from 'kid'
     or p_q.question_passed is distinct from false or p_q.set_aside_at is not null then
    return false;
  end if;
  v_ready := public.checker_question_servable(p_q);
  if v_ready is null then
    return null;
  elsif v_ready then
    return false;
  end if;
  perform 1 from public.audit_papers ap
   where ap.id = p_q.paper_id and 'pdf_mismatch' = any (coalesce(ap.flag_reasons, '{}'::text[]));
  return found or not public.checker_has_picture(p_q) or not public.checker_reference_ok(p_q);
end;
$$;
revoke all on function public.verifier_question_waiting(public.audit_questions) from public, anon, authenticated;

create or replace function public.verifier_my_papers()
returns table(assignment_id bigint, paper_id uuid, subject text, school text, cls text, exam text, year text,
              given_by_hod boolean, assigned_at timestamptz, total integer, done integer, remaining integer,
              with_hod integer, skipped integer, paper_total integer, paper_passed integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
begin
  if not public.is_paper_checker() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  perform public.distribute_unassigned_papers_throttled();
  perform public.verifier_close_finished(v_uid);
  return query
    with mine as (
      select a.* from public.checker_assignments a
      where a.user_id = v_uid and a.status in ('queued', 'assigned')
    ),
    c as (
      select m.id, n.remaining, n.skipped, n.with_hod, n.paper_total, n.paper_passed,
             -- only questions that are passed right now: a question the person later reopened is not done any more
             (select count(distinct l.question_id)::int from public.audit_review_log_counted l
                join public.audit_questions pq on pq.id = l.question_id and pq.question_passed = true
               where l.paper_id = m.audit_paper_id and l.actor_user_id = v_uid
                 and l.at >= m.assigned_at
                 and l.action in ('checker_pass', 'checker_fix', 'checker_printed_typo', 'checker_split')) as done
      from mine m
      cross join lateral (
        select (count(*) filter (where s.can_check))::int as remaining,
               (count(*) filter (where s.can_check and exists (
                  select 1 from public.audit_question_skips k
                   where k.question_id = q.id and k.user_id = v_uid and k.skipped_at >= m.assigned_at)))::int as skipped,
               (count(*) filter (where q.review_bucket = 'escalated' and q.question_passed = false
                                   and q.set_aside_at is null))::int as with_hod,
               (count(*) filter (where q.kind = 'question' and q.set_aside_at is null))::int as paper_total,
               (count(*) filter (where q.kind = 'question' and q.set_aside_at is null
                                   and q.question_passed = true))::int as paper_passed
          from public.audit_questions q
          -- "offset 0" makes the check run once per question; without it each count runs it again.
          cross join lateral (
            select case when q.review_bucket = 'kid' and q.question_passed = false and q.kind = 'question'
                        then public.checker_question_servable(q) else false end as can_check
            offset 0) s
         where q.paper_id = m.audit_paper_id
      ) n
    )
    select m.id, m.audit_paper_id, ap.subject, ap.school, ap.class, ap.exam_type, ap.year,
           m.assigned_by is not null, m.assigned_at,
           c.done + c.remaining + c.with_hod, c.done, c.remaining, c.with_hod, c.skipped,
           c.paper_total, c.paper_passed
    from mine m
    join c on c.id = m.id
    join public.audit_papers ap on ap.id = m.audit_paper_id
    order by m.assigned_at, m.id;
end;
$$;
revoke all on function public.verifier_my_papers() from public, anon, authenticated;
grant execute on function public.verifier_my_papers() to authenticated;

create or replace function public.checker_authorize_question(p_question_id uuid)
returns public.audit_questions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_q public.audit_questions;
  v_source text;
begin
  if not (public.is_paper_checker() or public.is_hod()) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_q from public.audit_questions where id = p_question_id;
  if v_q.id is null then
    raise exception 'Question not found' using errcode = '42501';
  end if;

  if v_q.review_bucket = 'escalated' then
    if not public.is_hod() then
      raise exception 'This question was sent to the HOD' using errcode = '42501';
    end if;
  else
    if not public.is_paper_checker() then
      raise exception 'Not authorized' using errcode = '42501';
    end if;
    if v_q.review_bucket <> 'kid' then
      raise exception 'This question is not routed to the paper checker' using errcode = '42501';
    end if;
    if not (
      (v_q.locked_by = auth.uid() and (
        (v_q.locked_until is not null and v_q.locked_until > now())
        -- The ten minutes ran out while they were still typing. locked_by changes the moment anybody else takes the
        -- question, so it is still theirs as long as the paper is.
        or exists (select 1 from public.checker_assignments a
                    where a.audit_paper_id = v_q.paper_id and a.user_id = auth.uid()
                      and a.status in ('queued', 'assigned'))
      ))
      or public.is_admin()
    ) then
      raise exception 'This question is not currently assigned to you' using errcode = '42501';
    end if;
    -- Hold means no more answers (owner, 6 November 2026).
    if exists (select 1 from public.audit_papers ap
               where ap.id = v_q.paper_id
                 and 'pdf_mismatch' = any (coalesce(ap.flag_reasons, '{}'::text[]))) then
      raise exception 'This paper was put on hold' using errcode = '42501';
    end if;
  end if;

  select ap.source into v_source from public.audit_papers ap where ap.id = v_q.paper_id;
  if v_source is null or v_source not in ('live_copy', 'new_ocr') then
    raise exception 'This paper is not eligible for checking' using errcode = '42501';
  end if;

  return v_q;
end;
$$;
revoke all on function public.checker_authorize_question(uuid) from public, anon, authenticated;

create or replace function public.verifier_verdict_and_next(
  p_action text, p_question_id uuid, p_paper_id uuid default null, p_expected_version integer default null,
  p_body text default null, p_display_number text default null, p_marks numeric default null,
  p_printed_typo boolean default false, p_typo_note text default null, p_reason text default null,
  p_include_skipped boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_version integer;
  v_qpaper uuid;
  v_paper uuid;
  v_next record;
  v_ctx jsonb := '[]'::jsonb;
  v_extra jsonb := '{}'::jsonb;
  v_nextj jsonb := null;
begin
  if not public.is_paper_checker() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('pass', 'fix', 'skip', 'ask_help', 'ask_ai_redo') then
    raise exception 'Unknown verdict: %', coalesce(p_action, 'none') using errcode = '22023';
  end if;

  if p_action = 'pass' then
    v_version := public.checker_pass_locked(p_question_id, p_expected_version);
  elsif p_action = 'fix' then
    v_version := public.checker_fix_locked(p_question_id, p_expected_version, p_body, p_display_number, p_marks,
                                           p_printed_typo, p_typo_note);
  elsif p_action = 'skip' then
    perform public.checker_skip_question(p_question_id);
  elsif p_action = 'ask_ai_redo' then
    perform public.checker_ask_for_ai_redo(p_question_id, p_reason);
  else
    perform public.checker_ask_for_help(p_question_id, p_reason);
  end if;

  select aq.paper_id into v_qpaper from public.audit_questions aq where aq.id = p_question_id;
  if p_paper_id is not null and p_paper_id is distinct from v_qpaper then
    raise exception 'That question is not on this paper' using errcode = '22023';
  end if;
  v_paper := coalesce(p_paper_id, v_qpaper);

  select * into v_next from public.verifier_next_in_paper(v_paper, coalesce(p_include_skipped, false)) limit 1;

  if found and v_next.id is not null then
    begin
      select coalesce(jsonb_agg(to_jsonb(c) order by c.ord), '[]'::jsonb) into v_ctx
      from public.checker_question_context(v_next.id) c;
    exception when insufficient_privilege then
      v_ctx := '[]'::jsonb;
    end;
    -- Two extras the screen would otherwise ask for by itself. A problem here must never undo the verdict: the keys are
    -- then simply missing and the screen asks the old way.
    begin
      v_extra := jsonb_build_object(
        'ai_sure', public.checker_question_ai_sure(v_next.id),
        'diagrams', (select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb)
                       from public.verifier_question_diagrams(v_next.id) d));
    exception when others then
      v_extra := '{}'::jsonb;
    end;
    v_nextj := to_jsonb(v_next) || jsonb_build_object('context', v_ctx) || v_extra;
  end if;

  return jsonb_build_object(
    'verdict_ok', true,
    'verdict', p_action,
    'verdict_version', v_version,
    'next', v_nextj,
    'next_paper_id', case when v_nextj is null then null else v_paper end
  );
end;
$$;
revoke all on function public.verifier_verdict_and_next(text, uuid, uuid, integer, text, text, numeric, boolean, text, text, boolean)
  from public, anon, authenticated;
grant execute on function public.verifier_verdict_and_next(text, uuid, uuid, integer, text, text, numeric, boolean, text, text, boolean)
  to authenticated;

-- Library papers the caller opened in the 90 days the site keeps, one row per paper, newest first. Own rows only.
create or replace function public.my_paper_reads()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with mine as (
    select e.target_id as paper_id, max(e.created_at) as read_at
      from public.read_events e
     where e.user_id = (select auth.uid()) and e.kind = 'paper' and e.target_id is not null
     group by e.target_id
  )
  select jsonb_build_object(
    'total', (select count(*) from mine),
    'week', (select count(*) from mine where read_at > now() - interval '7 days'),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('paper_id', r.paper_id, 'read_at', r.read_at) order by r.read_at desc)
                          from (select * from mine order by read_at desc limit 40) r), '[]'::jsonb));
$$;
revoke all on function public.my_paper_reads() from public, anon, authenticated;
grant execute on function public.my_paper_reads() to authenticated;

create or replace function public.site_counts()
returns table(teachers bigint, papers bigint, schools bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    (select count(*) from public.teachers_list t
      where not exists (select 1 from public."Shikshaqmine" s where s."Slug" = t.slug and s.is_paused)),
    (select count(*) from public.bank_papers
      where is_published and question_count > 0 and not needs_review),
    (select count(distinct school) from public.bank_papers
      where is_published and question_count > 0 and not needs_review
        and has_school and school is not null and btrim(school) <> '');
$$;
revoke all on function public.site_counts() from public, anon, authenticated;
grant execute on function public.site_counts() to anon, authenticated, service_role;

create or replace function public.home_facet_counts()
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'paper_boards', coalesce((
      select jsonb_object_agg(board, n)
      from (
        select board, count(*)::int as n
        from public.papers
        where is_published and board is not null
        group by board
      ) b
    ), '{}'::jsonb),
    'paper_classes', coalesce((
      select jsonb_object_agg(class, n)
      from (
        select class, count(*)::int as n
        from public.papers
        where is_published and class is not null
        group by class
      ) c
    ), '{}'::jsonb),
    'teacher_boards', coalesce((
      select jsonb_object_agg(board, n)
      from (
        select btrim(tok) as board, count(*)::int as n
        from public."Shikshaqmine",
             lateral unnest(string_to_array(replace("School Boards Catered", '/', ','), ',')) as tok
        where "School Boards Catered" is not null
          and not is_paused
          and upper(btrim(tok)) in ('ICSE', 'ISC', 'CBSE', 'IGCSE', 'IB', 'STATE')
        group by btrim(tok)
      ) t
    ), '{}'::jsonb)
  );
$$;

drop policy if exists "anyone can record a profile view" on public.profile_views;
create policy "anyone can record a profile view" on public.profile_views
  for insert to anon, authenticated
  with check (exists (select 1 from public.teachers_list t where t.slug = profile_views.teacher_slug));

select cron.schedule('clean-rate-limit-log', '30 3 * * *', 'select public.cleanup_rate_limit_log()');
