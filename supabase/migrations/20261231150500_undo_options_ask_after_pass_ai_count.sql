-- Shikshaq: three small repairs on the checker screen and the Send to AI tab (31 Dec 2026).
-- Paste this whole file into the Supabase SQL editor and press Run. Then look at the lines at the bottom (all "ok").
--
-- WHY:
--   1. A checker who changed the words AND an answer option, saved, and pressed Undo got the old words back, but the
--      changed option stayed. The options are saved as their own step, and Undo did not know about it.
--   2. "Ask the HOD" (or "Send back to the AI") on a question that was already answered in another tab said it was sent,
--      but the HOD list shows open questions only, so nobody ever read it.
--   3. The Send to AI tab and its number kept questions that were passed or left out before the AI read them, for good.
--
-- WHAT THIS DOES:
--   - verifier_undo_last: also puts the options back when they were changed as part of the fix being undone.
--   - checker_ask_for_help and checker_ask_for_ai_redo: refused (code 40001) when the question is already answered.
--   - hod_ai_redo_count and hod_ai_redo_list: leave out a waiting question that is already passed or left out. The list
--     "Already redone by the AI" is as before, and the mark itself is not removed.
-- No question text is changed by running this. Run twice it changes nothing. The website works before and after.
--
-- UNDO: run the block at the very bottom (inside the comment).

begin;

do $patch$
declare
  v_def text := replace(pg_get_functiondef('public.verifier_undo_last(uuid)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if (position('(20261231150500)' in v_def) > 0) then
    return; -- already done
  end if;
  for r in select * from (values
    (1, $n$  v_marks numeric;
  v_result jsonb;
$n$, $n$  v_marks numeric;
  v_options jsonb;
  v_undo_options boolean;
  v_result jsonb;
$n$),
    (2, $n$    if v_restore then
      perform set_config('shikshaq.actor', v_uid::text, true);
$n$, $n$    -- The options are saved as their own step just before the fix, so that step is taken back too (20261231150500).
    if v_kind = 'fix' and (v_before ->> 'version') ~ '^[0-9]{1,9}$' then
      select nullif(p.snapshot -> 'options', 'null'::jsonb), true into v_options, v_undo_options
      from public.content_versions o
      join public.content_versions p on p.table_name = o.table_name and p.row_id = o.row_id
                                    and p.version = o.version - 1 and p.op <> 'delete'
      where o.table_name = 'audit_questions' and o.row_id = v_q.id::text
        and o.version = (v_before ->> 'version')::integer
        and o.reason = 'checker changed the options' and o.actor_user_id = v_uid
        -- not one that belongs to an earlier answer
        and not exists (select 1 from public.audit_review_log e
                        where e.question_id = v_q.id and e.id < v_log.id and e.at >= o.created_at)
      order by o.id desc, p.id desc
      limit 1;
      v_undo_options := coalesce(v_undo_options, false);
      if v_undo_options and not v_restore then
        v_body := v_q.body;
        v_num := v_q.display_number;
        v_marks := v_q.marks;
        v_restore := true;
      end if;
    end if;

    if v_restore then
      perform set_config('shikshaq.actor', v_uid::text, true);
$n$),
    (3, $n$      set body = v_body, display_number = v_num, marks = v_marks
$n$, $n$      set body = v_body, display_number = v_num, marks = v_marks,
          options = case when v_undo_options then v_options else options end
$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'verifier_undo_last is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$patch$;

do $patch$
declare
  v_def text := replace(pg_get_functiondef('public.checker_ask_for_help(uuid, text)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if (position('(20261231150500)' in v_def) > 0) then
    return; -- already done
  end if;
  for r in select * from (values
    (1, $n$  v_before := public.checker_authorize_question(p_question_id);
$n$, $n$  v_before := public.checker_authorize_question(p_question_id);
  -- Already answered, for example in another tab. The HOD list shows open questions only, so say so (20261231150500).
  if v_before.question_passed or v_before.set_aside_at is not null then
    raise exception 'This question was already answered, so it was not sent to the HOD.' using errcode = '40001';
  end if;
$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'checker_ask_for_help is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$patch$;

do $patch$
declare
  v_def text := replace(pg_get_functiondef('public.checker_ask_for_ai_redo(uuid, text)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if (position('(20261231150500)' in v_def) > 0) then
    return; -- already done
  end if;
  for r in select * from (values
    (1, $n$  v_before := public.checker_authorize_question(p_question_id);
$n$, $n$  v_before := public.checker_authorize_question(p_question_id);
  -- Already answered, for example in another tab. The HOD list shows open questions only, so say so (20261231150500).
  if v_before.question_passed or v_before.set_aside_at is not null then
    raise exception 'This question was already answered, so it was not sent to the HOD.' using errcode = '40001';
  end if;
$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'checker_ask_for_ai_redo is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$patch$;

do $patch$
declare
  v_def text := replace(pg_get_functiondef('public.hod_ai_redo_count()'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if (position('(20261231150500)' in v_def) > 0) then
    return; -- already done
  end if;
  for r in select * from (values
    (1, $n$   where q.kind = 'question' and q.ai_redo_state in ('requested', 'approved');$n$, $n$   where q.kind = 'question' and q.ai_redo_state in ('requested', 'approved')
     -- a settled question is not waiting any more (20261231150500)
     and not q.question_passed and q.set_aside_at is null;$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'hod_ai_redo_count is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$patch$;

do $patch$
declare
  v_def text := replace(pg_get_functiondef('public.hod_ai_redo_list()'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if (position('(20261231150500)' in v_def) > 0) then
    return; -- already done
  end if;
  for r in select * from (values
    (1, $n$    and q.ai_redo_state in ('requested', 'approved', 'redone');$n$, $n$    -- a settled question is not waiting any more (20261231150500)
    and (q.ai_redo_state = 'redone'
         or (q.ai_redo_state in ('requested', 'approved') and not q.question_passed and q.set_aside_at is null));$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'hod_ai_redo_list is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$patch$;

-- Closed to visitors, exactly as before.
revoke all on function public.verifier_undo_last(uuid) from public, anon, authenticated;
grant execute on function public.verifier_undo_last(uuid) to authenticated, service_role;
revoke all on function public.checker_ask_for_help(uuid, text) from public, anon, authenticated;
grant execute on function public.checker_ask_for_help(uuid, text) to authenticated, service_role;
revoke all on function public.checker_ask_for_ai_redo(uuid, text) from public, anon, authenticated;
grant execute on function public.checker_ask_for_ai_redo(uuid, text) to authenticated, service_role;
revoke all on function public.hod_ai_redo_count() from public, anon, authenticated;
grant execute on function public.hod_ai_redo_count() to authenticated, service_role;
revoke all on function public.hod_ai_redo_list() from public, anon, authenticated;
grant execute on function public.hod_ai_redo_list() to authenticated, service_role;

commit;

select 'verifier_undo_last has the change' as check_name, case when position('(20261231150500)' in pg_get_functiondef('public.verifier_undo_last(uuid)'::regprocedure)) > 0 then 'ok' else 'NOT OK' end as result
union all
select 'checker_ask_for_help has the change', case when position('(20261231150500)' in pg_get_functiondef('public.checker_ask_for_help(uuid, text)'::regprocedure)) > 0 then 'ok' else 'NOT OK' end
union all
select 'checker_ask_for_ai_redo has the change', case when position('(20261231150500)' in pg_get_functiondef('public.checker_ask_for_ai_redo(uuid, text)'::regprocedure)) > 0 then 'ok' else 'NOT OK' end
union all
select 'hod_ai_redo_count has the change', case when position('(20261231150500)' in pg_get_functiondef('public.hod_ai_redo_count()'::regprocedure)) > 0 then 'ok' else 'NOT OK' end
union all
select 'hod_ai_redo_list has the change', case when position('(20261231150500)' in pg_get_functiondef('public.hod_ai_redo_list()'::regprocedure)) > 0 then 'ok' else 'NOT OK' end
union all
select 'closed to visitors', case when not has_function_privilege('anon', 'public.verifier_undo_last(uuid)', 'execute') and not has_function_privilege('anon', 'public.checker_ask_for_help(uuid, text)', 'execute') and not has_function_privilege('anon', 'public.checker_ask_for_ai_redo(uuid, text)', 'execute') and not has_function_privilege('anon', 'public.hod_ai_redo_count()', 'execute') and not has_function_privilege('anon', 'public.hod_ai_redo_list()', 'execute') then 'ok' else 'NOT OK' end;

/* UNDO (run only this part):
do $undo$
declare
  v_def text := replace(pg_get_functiondef('public.verifier_undo_last(uuid)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if not (position('(20261231150500)' in v_def) > 0) then
    return; -- nothing to undo
  end if;
  for r in select * from (values
    (1, $n$      set body = v_body, display_number = v_num, marks = v_marks,
          options = case when v_undo_options then v_options else options end
$n$, $n$      set body = v_body, display_number = v_num, marks = v_marks
$n$),
    (2, $n$    -- The options are saved as their own step just before the fix, so that step is taken back too (20261231150500).
    if v_kind = 'fix' and (v_before ->> 'version') ~ '^[0-9]{1,9}$' then
      select nullif(p.snapshot -> 'options', 'null'::jsonb), true into v_options, v_undo_options
      from public.content_versions o
      join public.content_versions p on p.table_name = o.table_name and p.row_id = o.row_id
                                    and p.version = o.version - 1 and p.op <> 'delete'
      where o.table_name = 'audit_questions' and o.row_id = v_q.id::text
        and o.version = (v_before ->> 'version')::integer
        and o.reason = 'checker changed the options' and o.actor_user_id = v_uid
        -- not one that belongs to an earlier answer
        and not exists (select 1 from public.audit_review_log e
                        where e.question_id = v_q.id and e.id < v_log.id and e.at >= o.created_at)
      order by o.id desc, p.id desc
      limit 1;
      v_undo_options := coalesce(v_undo_options, false);
      if v_undo_options and not v_restore then
        v_body := v_q.body;
        v_num := v_q.display_number;
        v_marks := v_q.marks;
        v_restore := true;
      end if;
    end if;

    if v_restore then
      perform set_config('shikshaq.actor', v_uid::text, true);
$n$, $n$    if v_restore then
      perform set_config('shikshaq.actor', v_uid::text, true);
$n$),
    (3, $n$  v_marks numeric;
  v_options jsonb;
  v_undo_options boolean;
  v_result jsonb;
$n$, $n$  v_marks numeric;
  v_result jsonb;
$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'verifier_undo_last is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$undo$;
do $undo$
declare
  v_def text := replace(pg_get_functiondef('public.checker_ask_for_help(uuid, text)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if not (position('(20261231150500)' in v_def) > 0) then
    return; -- nothing to undo
  end if;
  for r in select * from (values
    (1, $n$  v_before := public.checker_authorize_question(p_question_id);
  -- Already answered, for example in another tab. The HOD list shows open questions only, so say so (20261231150500).
  if v_before.question_passed or v_before.set_aside_at is not null then
    raise exception 'This question was already answered, so it was not sent to the HOD.' using errcode = '40001';
  end if;
$n$, $n$  v_before := public.checker_authorize_question(p_question_id);
$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'checker_ask_for_help is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$undo$;
do $undo$
declare
  v_def text := replace(pg_get_functiondef('public.checker_ask_for_ai_redo(uuid, text)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if not (position('(20261231150500)' in v_def) > 0) then
    return; -- nothing to undo
  end if;
  for r in select * from (values
    (1, $n$  v_before := public.checker_authorize_question(p_question_id);
  -- Already answered, for example in another tab. The HOD list shows open questions only, so say so (20261231150500).
  if v_before.question_passed or v_before.set_aside_at is not null then
    raise exception 'This question was already answered, so it was not sent to the HOD.' using errcode = '40001';
  end if;
$n$, $n$  v_before := public.checker_authorize_question(p_question_id);
$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'checker_ask_for_ai_redo is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$undo$;
do $undo$
declare
  v_def text := replace(pg_get_functiondef('public.hod_ai_redo_count()'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if not (position('(20261231150500)' in v_def) > 0) then
    return; -- nothing to undo
  end if;
  for r in select * from (values
    (1, $n$   where q.kind = 'question' and q.ai_redo_state in ('requested', 'approved')
     -- a settled question is not waiting any more (20261231150500)
     and not q.question_passed and q.set_aside_at is null;$n$, $n$   where q.kind = 'question' and q.ai_redo_state in ('requested', 'approved');$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'hod_ai_redo_count is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$undo$;
do $undo$
declare
  v_def text := replace(pg_get_functiondef('public.hod_ai_redo_list()'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if not (position('(20261231150500)' in v_def) > 0) then
    return; -- nothing to undo
  end if;
  for r in select * from (values
    (1, $n$    -- a settled question is not waiting any more (20261231150500)
    and (q.ai_redo_state = 'redone'
         or (q.ai_redo_state in ('requested', 'approved') and not q.question_passed and q.set_aside_at is null));$n$, $n$    and q.ai_redo_state in ('requested', 'approved', 'redone');$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'hod_ai_redo_list is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$undo$;
*/
