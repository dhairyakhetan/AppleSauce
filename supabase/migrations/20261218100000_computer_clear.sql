-- Computer-cleared questions (AI auto-clear, phase 2). Owner decision, 18 Dec 2026:
--   * The computer clears QUESTIONS, never whole papers. It never puts a paper on the Ready list and never publishes.
--   * A cleared question still reaches the HOD as part of its paper. The HOD still edits the paper details and
--     presses Publish; that press is the person check, so the "every question is checked" test counts a cleared
--     question as checked (it used to block it as "checked by the AI only").
--   * Each cleared question carries a "Cleared by computer" tag. The HOD can send any one back to the checkers.
--   * Everything is logged (audit_review_log: computer_clear, computer_clear_undo, hod_send_back_cleared).
--
-- What this adds:
--   1. audit_questions.computer_cleared_at / computer_cleared_run: set only by pipeline_computer_clear().
--      A trigger wipes them whenever the question stops being passed (any reopen path), so a stale tag can
--      never make a later, unchecked pass count as checked.
--   2. approval_paper_checks(): cleared questions no longer count as "AI only"; it reports how many and which.
--   3. hod_send_back_cleared(): HOD sends one cleared question back to the checkers; takes the paper off the
--      Ready list if it was there. HOD or admin only, closed to anon.
--   4. pipeline_computer_clear() / pipeline_computer_clear_undo(): the pipeline's apply and undo steps.
--      Service role only. Every safety rule is checked again here, row by row, at the moment of the write.
-- Question text is never touched: no function here writes body, options, marks or any content column.

-- 1. The tag ------------------------------------------------------------------------------------------------
alter table public.audit_questions
  add column if not exists computer_cleared_at timestamptz,
  add column if not exists computer_cleared_run text;

comment on column public.audit_questions.computer_cleared_at is
  'Set when the computer cleared (passed) this question with no person check. Wiped when it stops being passed.';
comment on column public.audit_questions.computer_cleared_run is
  'Which auto-clear run cleared it (for undo and learning). Wiped with computer_cleared_at.';

create or replace function public.trg_computer_clear_wipe()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
  if coalesce(old.question_passed, false) and not coalesce(new.question_passed, false)
     and old.computer_cleared_at is not null then
    new.computer_cleared_at := null;
    new.computer_cleared_run := null;
    update public.audit_review_log
       -- undone_by must be a real account (foreign key); the pipeline has none, so it stays empty.
       set undone_at = now(), undone_by = (select u.id from auth.users u where u.id = auth.uid())
     where question_id = new.id and action = 'computer_clear' and undone_at is null;
  end if;
  return new;
end;
$function$;

revoke execute on function public.trg_computer_clear_wipe() from public, anon, authenticated;

drop trigger if exists audit_questions_computer_clear_wipe on public.audit_questions;
create trigger audit_questions_computer_clear_wipe
  before update of question_passed on public.audit_questions
  for each row
  when (old.computer_cleared_at is not null)
  execute function public.trg_computer_clear_wipe();

-- 2. The questions check counts cleared questions as checked ---------------------------------------------------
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
    from (select public.approval_question_state(q.kind, q.question_passed, q.set_aside_at) as st
            from public.audit_questions q where q.paper_id = p_audit_paper_id) s;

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
       and public.approval_question_state(q.kind, q.question_passed, q.set_aside_at) = 'passed'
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
    from public.audit_questions q
   where q.paper_id = p_audit_paper_id and q.kind = 'question' and q.question_passed
     and (q.figure ->> 'path') is null
     and exists (select 1 from public.audit_figures f where f.question_id = q.id and f.status = 'active');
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

-- 3. HOD sends one cleared question back to the checkers -------------------------------------------------------
create or replace function public.hod_send_back_cleared(p_question_id uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_q public.audit_questions;
  v_p public.audit_papers;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 500), '');
  v_off_ready boolean := false;
begin
  if not public.is_hod() then
    raise exception 'Only HODs and admins can use this.' using errcode = '42501';
  end if;

  select * into v_q from public.audit_questions where id = p_question_id for update;
  if v_q.id is null then
    raise exception 'That question could not be found.' using errcode = 'P0002';
  end if;
  select * into v_p from public.audit_papers where id = v_q.paper_id for update;
  if v_p.source is distinct from 'new_ocr' then
    raise exception 'Only papers from the pipeline can be sent back to checking.' using errcode = '55000';
  end if;
  if v_p.live_bank_paper_id is not null or v_p.approval_state = 'approved' or v_q.live_bank_question_id is not null then
    raise exception 'This paper is already live, so the question cannot be sent back.' using errcode = '55000';
  end if;
  if v_q.computer_cleared_at is null or not coalesce(v_q.question_passed, false) then
    raise exception 'This question was not cleared by the computer, so there is nothing to send back.' using errcode = '22023';
  end if;

  -- The wipe trigger clears the tag and marks the computer_clear log row undone.
  update public.audit_questions
     set question_passed = false,
         status = case when status = 'passed' then 'flagged' else status end,
         review_bucket = 'kid', locked_by = null, locked_until = null
   where id = p_question_id;

  insert into public.audit_review_log (reviewer_id, actor_user_id, paper_id, question_id, action, field, before, after, note)
  values (null, auth.uid(), v_q.paper_id, p_question_id, 'hod_send_back_cleared', 'question_passed',
          jsonb_build_object('state', 'passed', 'cleared_by_computer', true, 'run', v_q.computer_cleared_run,
                             'review_bucket', v_q.review_bucket, 'version', v_q.version),
          jsonb_build_object('state', 'open', 'review_bucket', 'kid'),
          v_note);

  -- A paper with an open question cannot sit on the Ready list (audit B7).
  if v_p.approval_state = 'awaiting' then
    update public.audit_papers
       set approval_state = null, approval_kind = null, queued_at = null
     where id = v_p.id;
    insert into public.audit_review_log (reviewer_id, actor_user_id, paper_id, question_id, action, field, before, after, note)
    values (null, auth.uid(), v_p.id, null, 'hod_send_back_cleared', 'approval_state',
            jsonb_build_object('approval_state', v_p.approval_state, 'kind', v_p.approval_kind, 'queued_at', v_p.queued_at),
            jsonb_build_object('approval_state', null::text),
            v_note);
    v_off_ready := true;
  end if;

  return jsonb_build_object('question_id', p_question_id, 'paper_id', v_p.id, 'off_ready', v_off_ready);
end;
$function$;

revoke execute on function public.hod_send_back_cleared(uuid, text) from public, anon, authenticated;
grant execute on function public.hod_send_back_cleared(uuid, text) to authenticated;

-- 4. The pipeline's apply and undo steps (service role only) ---------------------------------------------------
create or replace function public.pipeline_computer_clear(p_question_ids uuid[], p_run text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_run text := btrim(coalesce(p_run, ''));
  v_id uuid;
  v_q public.audit_questions;
  v_p public.audit_papers;
  v_reason text;
  v_cleared uuid[] := '{}'::uuid[];
  v_skipped jsonb := '[]'::jsonb;
begin
  if char_length(v_run) < 3 or char_length(v_run) > 80 then
    raise exception 'Give the run a name (3 to 80 characters).' using errcode = '22023';
  end if;
  if coalesce(array_length(p_question_ids, 1), 0) = 0 then
    raise exception 'No questions given.' using errcode = '22023';
  end if;
  if array_length(p_question_ids, 1) > 2000 then
    raise exception 'At most 2000 questions in one call.' using errcode = '22023';
  end if;

  for v_id in select distinct u from unnest(p_question_ids) u where u is not null order by u loop
    v_reason := null;
    select * into v_q from public.audit_questions where id = v_id for update;
    if v_q.id is null then
      v_reason := 'not_found';
    else
      select * into v_p from public.audit_papers where id = v_q.paper_id for share;
      v_reason := case
        when v_q.kind <> 'question' then 'not_a_question'
        when v_p.source is distinct from 'new_ocr' then 'not_new_ocr'
        when coalesce(v_p.subject, '') ~* 'math' then 'maths'
        when v_p.approval_state is not null then 'paper_on_ready_or_done'
        when v_p.live_bank_paper_id is not null or v_q.live_bank_question_id is not null then 'live'
        when coalesce(v_p.is_red, false) or v_q.status = 'red' then 'red'
        when exists (select 1 from public.checker_assignments a
                      where a.audit_paper_id = v_p.id and a.closed_at is null) then 'held_by_checker'
        when coalesce(v_q.question_passed, false) then 'already_passed'
        when v_q.set_aside_at is not null then 'set_aside'
        when v_q.ai_redo_state is not null then 'ai_redo'
        when v_q.review_bucket not in ('kid', 'none') then 'bucket_' || v_q.review_bucket
        when v_q.checked_by_user is not null
             or public.approval_person_verdict(v_q.id, v_q.checked_by_user) then 'person_checked'
        when v_q.locked_until is not null and v_q.locked_until > now() then 'locked'
        when btrim(coalesce(v_q.body, '')) = '' then 'blank'
        when v_q.split_from_id is not null
             or (coalesce(v_q.source ->> 'pipeline', '') = 'english_w14'
                 and coalesce(v_q.source ->> 'role', '') = 'rescue') then 'would_auto_publish'
        else null end;
    end if;

    if v_reason is not null then
      v_skipped := v_skipped || jsonb_build_object('id', v_id, 'reason', v_reason);
      continue;
    end if;

    update public.audit_questions
       set question_passed = true, status = 'passed',
           computer_cleared_at = now(), computer_cleared_run = v_run
     where id = v_id;

    insert into public.audit_review_log (reviewer_id, actor_user_id, paper_id, question_id, action, field, before, after, note)
    values (null, null, v_q.paper_id, v_id, 'computer_clear', 'question_passed',
            jsonb_build_object('status', v_q.status, 'question_passed', coalesce(v_q.question_passed, false),
                               'version', v_q.version, 'review_bucket', v_q.review_bucket),
            jsonb_build_object('status', 'passed', 'question_passed', true, 'version', v_q.version),
            v_run);
    v_cleared := v_cleared || v_id;
  end loop;

  return jsonb_build_object('run', v_run, 'cleared', coalesce(array_length(v_cleared, 1), 0),
                            'cleared_ids', to_jsonb(v_cleared), 'skipped', v_skipped);
end;
$function$;

create or replace function public.pipeline_computer_clear_undo(p_run text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_run text := btrim(coalesce(p_run, ''));
  r record;
  v_undone integer := 0;
  v_kept jsonb := '[]'::jsonb;
  v_before_status text;
begin
  if v_run = '' then
    raise exception 'Say which run to undo.' using errcode = '22023';
  end if;

  for r in
    select q.id, q.paper_id, q.status, q.version, q.live_bank_question_id, ap.approval_state, ap.live_bank_paper_id
      from public.audit_questions q join public.audit_papers ap on ap.id = q.paper_id
     where q.computer_cleared_run = v_run and q.computer_cleared_at is not null and q.question_passed
     order by q.id
     for update of q
  loop
    if r.live_bank_question_id is not null or r.live_bank_paper_id is not null or r.approval_state = 'approved' then
      v_kept := v_kept || jsonb_build_object('id', r.id, 'reason', 'live');
      continue;
    end if;
    if r.approval_state = 'awaiting' then
      v_kept := v_kept || jsonb_build_object('id', r.id, 'reason', 'paper_on_ready');
      continue;
    end if;

    select l.before ->> 'status' into v_before_status
      from public.audit_review_log l
     where l.question_id = r.id and l.action = 'computer_clear' and l.undone_at is null
     order by l.id desc limit 1;

    -- The wipe trigger clears the tag and marks the computer_clear log row undone.
    update public.audit_questions
       set question_passed = false,
           status = case when coalesce(v_before_status, 'pending') in ('pending', 'flagged')
                         then coalesce(v_before_status, 'pending') else 'pending' end
     where id = r.id;

    insert into public.audit_review_log (reviewer_id, actor_user_id, paper_id, question_id, action, field, before, after, note)
    values (null, null, r.paper_id, r.id, 'computer_clear_undo', 'question_passed',
            jsonb_build_object('status', r.status, 'question_passed', true, 'version', r.version),
            jsonb_build_object('status', coalesce(v_before_status, 'pending'), 'question_passed', false),
            v_run);
    v_undone := v_undone + 1;
  end loop;

  return jsonb_build_object('run', v_run, 'undone', v_undone, 'kept', v_kept);
end;
$function$;

revoke execute on function public.pipeline_computer_clear(uuid[], text) from public, anon, authenticated;
revoke execute on function public.pipeline_computer_clear_undo(text) from public, anon, authenticated;
grant execute on function public.pipeline_computer_clear(uuid[], text) to service_role;
grant execute on function public.pipeline_computer_clear_undo(text) to service_role;
