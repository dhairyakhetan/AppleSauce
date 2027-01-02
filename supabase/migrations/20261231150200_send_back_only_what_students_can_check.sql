-- Shikshaq: "Send back" never leaves a question with nobody, and never overrules another HOD (31 Dec 2026).
-- Paste this whole file into the Supabase SQL editor and press Run. Then look at the lines at the bottom (all "ok").
--
-- WHY:
--   1. "Send back to checking" on a whole paper put every passed question in the student pile, also the ones students can
--      never be shown because the picture of their page is missing. No checker is given those, and an HOD cannot settle
--      them because they are "still with the student checkers". They were stuck.
--   2. When two HODs had the same question open, the second one could send back or leave out a question the first had
--      already passed, with no warning.
--
-- WHAT THIS DOES:
--   - hod_send_paper_back_to_checking: a reopened question that no checker can be shown goes to Needs you instead. The
--     answer also says how many (to_hod), so the website can say it.
--   - hod_send_back_cleared (one question the computer cleared): the same.
--   - hod_send_back (one question): refused with a plain sentence when the question is already settled, or when the
--     students cannot be shown it.
--   - hod_set_question_state: refused with a plain sentence when another HOD already passed the question (Leave out) or
--     already left it out (Pass). Papers on the Ready list and papers already on the site work exactly as before.
-- No question text is touched. Run twice it changes nothing. Questions stuck from before are moved by a separate file:
-- 20261231151500_REPAIR_questions_nobody_can_check.sql.
--
-- UNDO: run the block at the very bottom (inside the comment).

begin;

do $patch$
declare
  v_def text := replace(pg_get_functiondef('public.hod_send_paper_back_to_checking(uuid, text)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if (position('(20261231150200)' in v_def) > 0) then
    return; -- already done
  end if;
  for r in select * from (values
    (1, $n$  v_ids uuid[] := '{}'::uuid[];
$n$, $n$  v_ids uuid[] := '{}'::uuid[];
  v_bucket text;
  v_to_hod integer := 0;
$n$),
    (2, $n$           review_bucket = 'kid', locked_by = null, locked_until = null
     where id = r.id;
$n$, $n$           review_bucket = 'kid', locked_by = null, locked_until = null
     where id = r.id;
    -- No checker can be shown this one (its picture is missing), so it goes to the HOD (20261231150200).
    v_bucket := 'kid';
    if (select public.checker_question_servable(q) from public.audit_questions q where q.id = r.id) is not true then
      update public.audit_questions set review_bucket = 'admin' where id = r.id;
      v_bucket := 'admin';
      v_to_hod := v_to_hod + 1;
    end if;
$n$),
    (3, $n$jsonb_build_object('state', 'open', 'review_bucket', 'kid'), v_reason);$n$, $n$jsonb_build_object('state', 'open', 'review_bucket', v_bucket), v_reason);$n$),
    (4, $n$  return jsonb_build_object('paper_id', p_audit_paper_id, 'reopened', array_length(v_ids, 1));$n$, $n$  return jsonb_build_object('paper_id', p_audit_paper_id, 'reopened', array_length(v_ids, 1), 'to_hod', v_to_hod);$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'hod_send_paper_back_to_checking is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$patch$;

do $patch$
declare
  v_def text := replace(pg_get_functiondef('public.hod_send_back_cleared(uuid, text)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if (position('(20261231150200)' in v_def) > 0) then
    return; -- already done
  end if;
  for r in select * from (values
    (1, $n$  v_off_ready boolean := false;
$n$, $n$  v_off_ready boolean := false;
  v_bucket text := 'kid';
$n$),
    (2, $n$         review_bucket = 'kid', locked_by = null, locked_until = null
   where id = p_question_id;
$n$, $n$         review_bucket = 'kid', locked_by = null, locked_until = null
   where id = p_question_id;
  -- No checker can be shown this one (its picture is missing), so it goes to the HOD (20261231150200).
  if (select public.checker_question_servable(q) from public.audit_questions q where q.id = p_question_id) is not true then
    update public.audit_questions set review_bucket = 'admin' where id = p_question_id;
    v_bucket := 'admin';
  end if;
$n$),
    (3, $n$jsonb_build_object('state', 'open', 'review_bucket', 'kid'),
          v_note);$n$, $n$jsonb_build_object('state', 'open', 'review_bucket', v_bucket),
          v_note);$n$),
    (4, $n$'off_ready', v_off_ready);$n$, $n$'off_ready', v_off_ready, 'to_hod', v_bucket = 'admin');$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'hod_send_back_cleared is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$patch$;

do $patch$
declare
  v_def text := replace(pg_get_functiondef('public.hod_send_back(uuid, text)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if (position('(20261231150200)' in v_def) > 0) then
    return; -- already done
  end if;
  for r in select * from (values
    (1, $n$    raise exception 'This question is not waiting for the HOD' using errcode = '22023';
  end if;
$n$, $n$    raise exception 'This question is not waiting for the HOD' using errcode = '22023';
  end if;
  -- Another HOD was quicker, or no checker could be shown it (20261231150200).
  if v_q.question_passed or v_q.set_aside_at is not null then
    raise exception 'Another HOD already % this question, so it was not sent back.',
      case when v_q.question_passed then 'passed' else 'left out' end using errcode = '55000';
  end if;
  v_q.review_bucket := 'kid';
  if public.checker_question_servable(v_q) is not true then
    raise exception 'The students cannot be shown this question, because the picture of its page is missing. Settle it here, or leave it out.' using errcode = '55000';
  end if;
$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'hod_send_back is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$patch$;

do $patch$
declare
  v_def text := replace(pg_get_functiondef('public.hod_set_question_state(uuid, text, text)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if (position('(20261231150200)' in v_def) > 0) then
    return; -- already done
  end if;
  for r in select * from (values
    (1, $n$  if p_state in ('pass', 'set_aside')
     and v_q.review_bucket not in ('escalated', 'admin')
$n$, $n$  -- Another HOD was quicker (20261231150200). On the Ready list and on a live paper this is done on purpose.
  if v_approval is null and p_state = 'set_aside' and v_q.question_passed then
    raise exception 'Another HOD already passed this question, so it was not left out.' using errcode = '55000';
  end if;
  if v_approval is null and p_state = 'pass' and v_q.set_aside_at is not null then
    raise exception 'Another HOD already left this question out, so it was not passed. Put it back first.' using errcode = '55000';
  end if;

  if p_state in ('pass', 'set_aside')
     and v_q.review_bucket not in ('escalated', 'admin')
$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'hod_set_question_state is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$patch$;

-- Closed to visitors, exactly as before.
revoke all on function public.hod_send_back_cleared(uuid, text) from public, anon, authenticated;
grant execute on function public.hod_send_back_cleared(uuid, text) to authenticated, service_role;
revoke all on function public.hod_send_paper_back_to_checking(uuid, text) from public, anon, authenticated;
grant execute on function public.hod_send_paper_back_to_checking(uuid, text) to authenticated, service_role;
revoke all on function public.hod_send_back(uuid, text) from public, anon, authenticated;
grant execute on function public.hod_send_back(uuid, text) to authenticated, service_role;
revoke all on function public.hod_set_question_state(uuid, text, text) from public, anon, authenticated;
grant execute on function public.hod_set_question_state(uuid, text, text) to authenticated, service_role;

commit;

select 'hod_send_paper_back_to_checking has the change' as check_name, case when position('(20261231150200)' in pg_get_functiondef('public.hod_send_paper_back_to_checking(uuid, text)'::regprocedure)) > 0 then 'ok' else 'NOT OK' end as result
union all
select 'hod_send_back_cleared has the change', case when position('(20261231150200)' in pg_get_functiondef('public.hod_send_back_cleared(uuid, text)'::regprocedure)) > 0 then 'ok' else 'NOT OK' end
union all
select 'hod_send_back has the change', case when position('(20261231150200)' in pg_get_functiondef('public.hod_send_back(uuid, text)'::regprocedure)) > 0 then 'ok' else 'NOT OK' end
union all
select 'hod_set_question_state has the change', case when position('(20261231150200)' in pg_get_functiondef('public.hod_set_question_state(uuid, text, text)'::regprocedure)) > 0 then 'ok' else 'NOT OK' end
union all
select 'closed to visitors', case when not has_function_privilege('anon', 'public.hod_send_back_cleared(uuid, text)', 'execute') and not has_function_privilege('anon', 'public.hod_send_paper_back_to_checking(uuid, text)', 'execute') and not has_function_privilege('anon', 'public.hod_send_back(uuid, text)', 'execute') and not has_function_privilege('anon', 'public.hod_set_question_state(uuid, text, text)', 'execute') then 'ok' else 'NOT OK' end;

/* UNDO (run only this part):
do $undo$
declare
  v_def text := replace(pg_get_functiondef('public.hod_send_paper_back_to_checking(uuid, text)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if not (position('(20261231150200)' in v_def) > 0) then
    return; -- nothing to undo
  end if;
  for r in select * from (values
    (1, $n$  return jsonb_build_object('paper_id', p_audit_paper_id, 'reopened', array_length(v_ids, 1), 'to_hod', v_to_hod);$n$, $n$  return jsonb_build_object('paper_id', p_audit_paper_id, 'reopened', array_length(v_ids, 1));$n$),
    (2, $n$jsonb_build_object('state', 'open', 'review_bucket', v_bucket), v_reason);$n$, $n$jsonb_build_object('state', 'open', 'review_bucket', 'kid'), v_reason);$n$),
    (3, $n$           review_bucket = 'kid', locked_by = null, locked_until = null
     where id = r.id;
    -- No checker can be shown this one (its picture is missing), so it goes to the HOD (20261231150200).
    v_bucket := 'kid';
    if (select public.checker_question_servable(q) from public.audit_questions q where q.id = r.id) is not true then
      update public.audit_questions set review_bucket = 'admin' where id = r.id;
      v_bucket := 'admin';
      v_to_hod := v_to_hod + 1;
    end if;
$n$, $n$           review_bucket = 'kid', locked_by = null, locked_until = null
     where id = r.id;
$n$),
    (4, $n$  v_ids uuid[] := '{}'::uuid[];
  v_bucket text;
  v_to_hod integer := 0;
$n$, $n$  v_ids uuid[] := '{}'::uuid[];
$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'hod_send_paper_back_to_checking is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$undo$;
do $undo$
declare
  v_def text := replace(pg_get_functiondef('public.hod_send_back_cleared(uuid, text)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if not (position('(20261231150200)' in v_def) > 0) then
    return; -- nothing to undo
  end if;
  for r in select * from (values
    (1, $n$'off_ready', v_off_ready, 'to_hod', v_bucket = 'admin');$n$, $n$'off_ready', v_off_ready);$n$),
    (2, $n$jsonb_build_object('state', 'open', 'review_bucket', v_bucket),
          v_note);$n$, $n$jsonb_build_object('state', 'open', 'review_bucket', 'kid'),
          v_note);$n$),
    (3, $n$         review_bucket = 'kid', locked_by = null, locked_until = null
   where id = p_question_id;
  -- No checker can be shown this one (its picture is missing), so it goes to the HOD (20261231150200).
  if (select public.checker_question_servable(q) from public.audit_questions q where q.id = p_question_id) is not true then
    update public.audit_questions set review_bucket = 'admin' where id = p_question_id;
    v_bucket := 'admin';
  end if;
$n$, $n$         review_bucket = 'kid', locked_by = null, locked_until = null
   where id = p_question_id;
$n$),
    (4, $n$  v_off_ready boolean := false;
  v_bucket text := 'kid';
$n$, $n$  v_off_ready boolean := false;
$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'hod_send_back_cleared is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$undo$;
do $undo$
declare
  v_def text := replace(pg_get_functiondef('public.hod_send_back(uuid, text)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if not (position('(20261231150200)' in v_def) > 0) then
    return; -- nothing to undo
  end if;
  for r in select * from (values
    (1, $n$    raise exception 'This question is not waiting for the HOD' using errcode = '22023';
  end if;
  -- Another HOD was quicker, or no checker could be shown it (20261231150200).
  if v_q.question_passed or v_q.set_aside_at is not null then
    raise exception 'Another HOD already % this question, so it was not sent back.',
      case when v_q.question_passed then 'passed' else 'left out' end using errcode = '55000';
  end if;
  v_q.review_bucket := 'kid';
  if public.checker_question_servable(v_q) is not true then
    raise exception 'The students cannot be shown this question, because the picture of its page is missing. Settle it here, or leave it out.' using errcode = '55000';
  end if;
$n$, $n$    raise exception 'This question is not waiting for the HOD' using errcode = '22023';
  end if;
$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'hod_send_back is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$undo$;
do $undo$
declare
  v_def text := replace(pg_get_functiondef('public.hod_set_question_state(uuid, text, text)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if not (position('(20261231150200)' in v_def) > 0) then
    return; -- nothing to undo
  end if;
  for r in select * from (values
    (1, $n$  -- Another HOD was quicker (20261231150200). On the Ready list and on a live paper this is done on purpose.
  if v_approval is null and p_state = 'set_aside' and v_q.question_passed then
    raise exception 'Another HOD already passed this question, so it was not left out.' using errcode = '55000';
  end if;
  if v_approval is null and p_state = 'pass' and v_q.set_aside_at is not null then
    raise exception 'Another HOD already left this question out, so it was not passed. Put it back first.' using errcode = '55000';
  end if;

  if p_state in ('pass', 'set_aside')
     and v_q.review_bucket not in ('escalated', 'admin')
$n$, $n$  if p_state in ('pass', 'set_aside')
     and v_q.review_bucket not in ('escalated', 'admin')
$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'hod_set_question_state is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$undo$;
*/
