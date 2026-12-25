-- HOD desk: quick to open, also after a quiet spell. Same answers as before, to the letter.
--
-- Measured on 23 Dec 2026 (228 papers waiting): the numbers on the tabs took 11 s after a quiet spell and 3 s warm; the
-- Ready list 7 to 10 s. Three causes:
--   1. The Ready list ran every paper's checks twice (once for the list, once for its all_ok column).
--   2. The scanner junk check ran about 24 text searches on every question of every waiting paper, each time.
--   3. The trail opened nearly every page of audit_questions just to count. Pages not used for a minute or two are slow
--      to fetch back on this server.
--
-- What changes: the checks run once; junk answers come from audit_questions_noise_idx (next file); counts come from
-- audit_questions_desk_idx, which holds the few columns they need. That index can only answer alone for pages tidied
-- since their last change, so the table is also tidied (autovacuum) after about 700 changed rows instead of 12,000.

-- Does this question carry scanner junk? The same rule paper_noise_hits had inside it, given a name so an index can use it.
create or replace function public.question_has_noise(p_flag_reasons text[], p_body text, p_instructions text)
returns boolean
language plpgsql
immutable
set search_path = public, pg_temp
as $$
begin
  if cardinality(p_flag_reasons) > 0
     and exists (select 1 from unnest(p_flag_reasons) r where r like 'noise\_%') then
    return true;
  end if;
  return public.noise_text_hit(p_body) is not null or public.noise_text_hit(p_instructions) is not null;
end;
$$;
revoke all on function public.question_has_noise(text[], text, text) from public, anon, authenticated;
grant execute on function public.question_has_noise(text[], text, text) to service_role;
-- The paper loader saves as service_role, and Postgres checks this right on every save because an index uses the function.
grant execute on function public.noise_text_hit(text) to service_role;
comment on function public.question_has_noise(text[], text, text) is
  'audit_questions_noise_idx remembers these answers. After ANY change here or in noise_text_hit run: reindex index concurrently public.audit_questions_noise_idx;';
comment on function public.noise_text_hit(text) is
  'audit_questions_noise_idx remembers these answers. After ANY change here or in question_has_noise run: reindex index concurrently public.audit_questions_noise_idx;';

create or replace function public.paper_noise_hits(p_audit_paper_id uuid)
returns table(question_id uuid, display_number text, reason text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select q.id,
         q.display_number,
         case when exists (select 1 from unnest(coalesce(q.flag_reasons, '{}'::text[])) r
                            where r::text like 'noise\_%')
              then 'Marked as scanner noise'
              else 'Looks like a scanner watermark' end
    from public.audit_questions q
   where q.paper_id = p_audit_paper_id
     and q.set_aside_at is null
     and public.question_has_noise(q.flag_reasons, q.body, q.instructions)  -- word for word the rule of audit_questions_noise_idx
   order by q.ord, q.id;
$$;
revoke all on function public.paper_noise_hits(uuid) from public, anon, authenticated;

create or replace function public.approval_paper_checks(p_audit_paper_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_total integer;
  v_passed integer;
  v_open integer;
  v_aside integer;
  v_ai_only integer := 0;
  v_ai_only_ids uuid[] := '{}'::uuid[];
  v_cleared integer := 0;
  v_cleared_ids uuid[] := '{}'::uuid[];
  v_open_eff integer;
  v_source text;
  v_unstaged integer;
  v_hdr jsonb;
  v_missing text[] := '{}';
  v_noise integer;
  v_noise_nums text;
  v_d1 text;
  v_d2 text;
  v_d3 text;
  v_d4 text;
begin
  select ap.source into v_source from public.audit_papers ap where ap.id = p_audit_paper_id;

  select count(*) filter (where s.st <> 'section'),
         count(*) filter (where s.st = 'passed'),
         count(*) filter (where s.st = 'open'),
         count(*) filter (where s.st = 'set_aside')
    into v_total, v_passed, v_open, v_aside
    -- The rules of approval_question_state, in place, so audit_questions_desk_idx can answer this by itself.
    from (select case when q.question_passed then 'passed'
                      when q.set_aside_at is not null then 'set_aside'
                      else 'open' end as st
            from public.audit_questions q where q.paper_id = p_audit_paper_id and q.kind = 'question') s;

  if v_source is distinct from 'live_copy' then
    -- CHANGED (20261218100000): a question the computer cleared is not "AI only"; the HOD's Publish is its
    -- person check. It is listed separately so the preview can tag it "Cleared by computer".
    select count(*) filter (where q.computer_cleared_at is null),
           coalesce(array_agg(q.id order by q.ord, q.id) filter (where q.computer_cleared_at is null), '{}'::uuid[]),
           count(*) filter (where q.computer_cleared_at is not null),
           coalesce(array_agg(q.id order by q.ord, q.id) filter (where q.computer_cleared_at is not null), '{}'::uuid[])
      into v_ai_only, v_ai_only_ids, v_cleared, v_cleared_ids
      from public.audit_questions q
     where q.paper_id = p_audit_paper_id
       and q.kind = 'question' and q.question_passed
       and q.checked_by_user is null  -- approval_person_verdict says yes at once when a checker is named
       and not public.approval_person_verdict(q.id, q.checked_by_user);
  end if;
  v_open_eff := v_open + v_ai_only;

  if v_total = 0 then
    v_d1 := 'This paper has no questions yet.';
  elsif v_open_eff > 0 then
    v_d1 := concat_ws(' and ',
              case when v_open > 0 then v_open || case when v_open = 1 then ' question is' else ' questions are' end || ' still open' end,
              case when v_ai_only > 0 then v_ai_only || case when v_ai_only = 1 then ' question' else ' questions' end || ' checked by the AI only' end)
            || '. Every question must be checked by a person or set aside.';
    if v_aside > 0 then
      v_d1 := v_d1 || ' ' || v_aside || case when v_aside = 1 then ' question is' else ' questions are' end
              || ' left out.';
    end if;
  elsif v_passed = 0 then
    v_d1 := 'No question is passed yet. At least one must be passed to go live.';
  else
    v_d1 := 'All ' || v_total || ' questions are checked'
            || case when v_cleared > 0 then ' (' || v_cleared || ' cleared by the computer)' else '' end
            || '.';
    if v_aside > 0 then
      v_d1 := v_d1 || ' '
              || v_aside || case when v_aside = 1 then ' question is left out. It will not go live.'
                                 else ' questions are left out. They will not go live.' end;
    end if;
  end if;

  select count(*) into v_unstaged
    -- First the few passed questions that have a picture (from the index), then open only those.
    from (select q.id
            from public.audit_questions q
           where q.paper_id = p_audit_paper_id and q.kind = 'question' and q.question_passed
             and exists (select 1 from public.audit_figures f where f.question_id = q.id and f.status = 'active')
          offset 0) w
    join public.audit_questions fq on fq.id = w.id
   where (fq.figure ->> 'path') is null;
  if v_unstaged = 0 then
    v_d2 := 'Every picture is in place.';
  else
    v_d2 := v_unstaged || case when v_unstaged = 1 then ' picture is' else ' pictures are' end
            || ' not on the site yet.';
  end if;

  v_hdr := public.approval_header_values(p_audit_paper_id);
  if nullif(v_hdr ->> 'school', '') is null then v_missing := array_append(v_missing, 'school'::text); end if;
  if nullif(v_hdr ->> 'cls', '') is null then v_missing := array_append(v_missing, 'class'::text); end if;
  if nullif(v_hdr ->> 'subject', '') is null then v_missing := array_append(v_missing, 'subject'::text); end if;
  if nullif(v_hdr ->> 'board', '') is null then v_missing := array_append(v_missing, 'board'::text); end if;
  if nullif(v_hdr ->> 'year', '') is null then v_missing := array_append(v_missing, 'year'::text); end if;
  if nullif(v_hdr ->> 'exam', '') is null then v_missing := array_append(v_missing, 'exam'::text); end if;
  if v_hdr -> 'marks' is null or jsonb_typeof(v_hdr -> 'marks') <> 'number' then v_missing := array_append(v_missing, 'total marks'::text); end if;
  if (v_hdr -> 'allowed_time_minutes' is null or jsonb_typeof(v_hdr -> 'allowed_time_minutes') <> 'number')
     and not coalesce((v_hdr ->> 'time_not_printed')::boolean, false) then
    v_missing := array_append(v_missing, 'time allowed'::text);
  end if;
  if nullif(v_hdr ->> 'general_instructions', '') is null
     and not coalesce((v_hdr ->> 'instructions_not_printed')::boolean, false) then
    v_missing := array_append(v_missing, 'general instructions'::text);
  end if;
  if coalesce(array_length(v_missing, 1), 0) = 0 then
    v_d3 := 'All the paper details are filled in.';
  else
    v_d3 := 'Missing: ' || array_to_string(v_missing, ', ') || '.';
  end if;

  select count(*), string_agg(coalesce(nullif(n.display_number, ''), '?'), ', ')
    into v_noise, v_noise_nums
    from public.paper_noise_hits(p_audit_paper_id) n;
  if v_noise = 0 then
    v_d4 := 'No scanner marks found.';
  else
    v_d4 := v_noise || case when v_noise = 1 then ' question has' else ' questions have' end
            || ' scanner marks (question ' || left(v_noise_nums, 120) || ').';
  end if;

  return jsonb_build_array(
    jsonb_build_object('key', 'questions_checked', 'label', 'Every question is checked',
                       'ok', v_total > 0 and v_open_eff = 0 and v_passed > 0, 'detail', v_d1,
                       'left_out', v_aside, 'open', v_open_eff, 'ai_only', v_ai_only,
                       'ai_only_ids', to_jsonb(v_ai_only_ids),
                       'computer_cleared', v_cleared,
                       'computer_cleared_ids', to_jsonb(v_cleared_ids)),
    jsonb_build_object('key', 'pictures_present', 'label', 'Pictures are in place',
                       'ok', v_unstaged = 0, 'detail', v_d2),
    jsonb_build_object('key', 'header_complete', 'label', 'Paper details are complete',
                       'ok', coalesce(array_length(v_missing, 1), 0) = 0, 'detail', v_d3),
    jsonb_build_object('key', 'scanner_junk_gone', 'label', 'No scanner junk left',
                       'ok', v_noise = 0, 'detail', v_d4));
end;
$function$;
revoke all on function public.approval_paper_checks(uuid) from public, anon, authenticated;

create or replace function public.hod_paper_trail()
returns table(audit_paper_id uuid, stage text, total integer, passed integer, checking integer, needs_you integer, set_aside integer, title text, subject text, cls text, school text, is_live boolean)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
#variable_conflict use_column
begin
  if not public.is_hod() then
    raise exception 'Only HODs and admins can use this.' using errcode = '42501';
  end if;

  return query
    select ap.id,
           case when ap.approval_state = 'approved' then 'live'
                when ap.approval_state = 'awaiting' and c.no_person = 0 then 'ready'
                when c.need > 0 then 'needs_you'
                when c.chk > 0 or (c.tot > 0 and c.n_open = 0) then 'checking'
                else 'read' end,
           c.tot::integer, c.n_passed::integer, c.chk::integer, c.need::integer, c.n_aside::integer,
           coalesce(nullif(btrim(ap.title), ''),
                    concat_ws(' ', coalesce(ap.publish_meta ->> 'school', ap.school),
                              coalesce(ap.publish_meta ->> 'subject', ap.subject),
                              coalesce(ap.publish_meta ->> 'cls', ap.class),
                              coalesce(ap.publish_meta ->> 'exam', ap.exam_type),
                              nullif(coalesce(ap.publish_meta ->> 'year', ap.year), 'year-unknown'))),
           coalesce(ap.publish_meta ->> 'subject', ap.subject),
           coalesce(ap.publish_meta ->> 'cls', ap.class),
           coalesce(ap.publish_meta ->> 'school', ap.school),
           coalesce(bp.is_published, false)
      from public.audit_papers ap
      cross join lateral (
        select count(*) filter (where s.st <> 'section') as tot,
               count(*) filter (where s.st = 'passed') as n_passed,
               count(*) filter (where s.st = 'open') as n_open,
               count(*) filter (where s.st = 'set_aside') as n_aside,
               count(*) filter (where s.st = 'open' and s.bucket = 'kid') as chk,
               count(*) filter (where s.st = 'open' and s.bucket in ('escalated', 'admin')) as need,
               count(*) filter (where s.st in ('open', 'passed') and not s.pv) as no_person
          -- The state of a question is worked out once, in place, with the exact rules of approval_question_state
          -- (headings are left out below; passed wins over set aside; otherwise open). Calling that helper here ran it
          -- about 8 times per question.
          from (select case when q.question_passed then 'passed'
                            when q.set_aside_at is not null then 'set_aside'
                            else 'open' end as st,
                       q.review_bucket as bucket,
                       -- "a person verified it" only decides the Ready stage of a paper waiting for approval
                       case when ap.approval_state = 'awaiting'
                            then public.approval_person_verdict(q.id, q.checked_by_user)
                            else true end as pv
                  from public.audit_questions q where q.paper_id = ap.id and q.kind = 'question') s
      ) c
      left join public.bank_papers bp on bp.id = ap.live_bank_paper_id
     where ap.source <> 'live_copy'
     order by ap.id;
end;
$function$;
revoke all on function public.hod_paper_trail() from public, anon, authenticated;
grant execute on function public.hod_paper_trail() to authenticated;

create or replace function public.hod_ready_papers()
returns table(audit_paper_id uuid, title text, subject text, cls text, school text, question_count integer,
              passed_count integer, checks jsonb, board text, year text, exam text, kind text,
              queued_at timestamptz, all_ok boolean, is_live boolean, left_out integer)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
begin
  if not public.is_hod() then
    raise exception 'Only HODs and admins can use this.' using errcode = '42501';
  end if;

  return query
    select ap.id,
           coalesce(nullif(btrim(ap.title), ''),
                    concat_ws(' ', coalesce(ap.publish_meta ->> 'school', ap.school),
                              coalesce(ap.publish_meta ->> 'subject', ap.subject),
                              coalesce(ap.publish_meta ->> 'cls', ap.class),
                              coalesce(ap.publish_meta ->> 'exam', ap.exam_type),
                              nullif(coalesce(ap.publish_meta ->> 'year', ap.year), 'year-unknown'))),
           coalesce(ap.publish_meta ->> 'subject', ap.subject),
           coalesce(ap.publish_meta ->> 'cls', ap.class),
           coalesce(ap.publish_meta ->> 'school', ap.school),
           c.total::integer,
           c.n_passed::integer,
           k.chk,
           coalesce(ap.publish_meta ->> 'board', ap.board),
           coalesce(ap.publish_meta ->> 'year', ap.year),
           coalesce(ap.publish_meta ->> 'exam', ap.exam_type),
           ap.approval_kind,
           ap.queued_at,
           not exists (select 1 from jsonb_array_elements(k.chk) e where not (e ->> 'ok')::boolean),
           coalesce(bp.is_published, false),
           c.n_aside::integer
      from public.audit_papers ap
      -- "offset 0" makes the checks run once per paper. Without it they ran again for the all_ok column.
      cross join lateral (select public.approval_paper_checks(ap.id) as chk offset 0) k
      cross join lateral (
        select count(*) as total,
               count(*) filter (where q.question_passed) as n_passed,
               count(*) filter (where not q.question_passed and q.set_aside_at is not null) as n_aside
          from public.audit_questions q where q.paper_id = ap.id and q.kind = 'question'
      ) c
      left join public.bank_papers bp on bp.id = ap.live_bank_paper_id
     where ap.approval_state = 'awaiting'
       and ap.source <> 'live_copy'
     order by ap.queued_at, ap.id;
end;
$$;
revoke all on function public.hod_ready_papers() from public, anon, authenticated;
grant execute on function public.hod_ready_papers() to authenticated;

alter table public.audit_questions set (autovacuum_vacuum_scale_factor = 0.01, autovacuum_vacuum_threshold = 100);

-- Last, because saves to the table wait while this one is made (well under a second).
create index if not exists audit_questions_desk_idx
  on public.audit_questions (paper_id, question_passed, checked_by_user)
  include (id, set_aside_at, review_bucket)
  where kind = 'question';
