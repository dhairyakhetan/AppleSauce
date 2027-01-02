-- Shikshaq: after a Split the second question keeps its page, and a question can be split again (31 Dec 2026).
-- Paste this whole file into the Supabase SQL editor and press Run. Then look at the lines at the bottom (all "ok").
--
-- WHY:
--   1. Split said "Split into two. Both will be checked again.", but the second question was saved without its page. A
--      question with no page picture is never given to a checker, and an HOD cannot settle it while it is with the
--      students, so the paper stayed one question short until the page-finding job was run by hand (2 of the 4 splits so far).
--   2. A question holding three joined questions could not be split a second time.
--
-- WHAT THIS DOES: checker_split_question copies where the picture is (the page number, whether that page was checked, and
-- the stored cut-outs) from the question to its new second half. No AI answer is copied. The "one split at a time" rule
-- stays only for papers that are already on the site, where the publishing step needs it.
-- The words of the question are cut exactly where the checker chose, as before. Run twice it changes nothing.
--
-- UNDO: run the block at the very bottom (inside the comment).

begin;

do $patch$
declare
  v_def text := replace(pg_get_functiondef('public.checker_split_question(uuid, text, integer)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if (position('(20261231150100)' in v_def) > 0) then
    return; -- already done
  end if;
  for r in select * from (values
    (1, $n$  v_changes jsonb;
begin$n$, $n$  v_changes jsonb;
  v_source jsonb;
begin$n$),
    (2, $n$    where split_from_id = p_question_id and live_bank_question_id is null
  ) then$n$, $n$    where split_from_id = p_question_id and live_bank_question_id is null
      and exists (select 1 from public.audit_papers ap where ap.id = v_q.paper_id and ap.live_bank_paper_id is not null)
  ) then$n$),
    (3, $n$  where id = p_question_id;

  if v_or then
    insert into$n$, $n$  where id = p_question_id;

  -- The second half is on the same page: without this no checker is ever given it (20261231150100).
  select jsonb_object_agg(s.key, s.value) into v_source
    from jsonb_each(case when jsonb_typeof(v_q.source) = 'object' then v_q.source end) s
   where s.key in ('page', 'page_verified', 'page_method', 'page_match_score', 'snippet_object', 'align_score',
                   'whole_snippet_object', 'whole_snippet_members');

  if v_or then
    insert into$n$),
    (4, $n$alternative_group, alternative_label
    )
    values ($n$, $n$alternative_group, alternative_label, source
    )
    values ($n$),
    (5, $n$v_group, 'or'
    )$n$, $n$v_group, 'or', v_source
    )$n$),
    (6, $n$flag_reasons, split_from_id
    )
$n$, $n$flag_reasons, split_from_id, source
    )
$n$),
    (7, $n$array['split_from_' || v_q.id::text], p_question_id
    )$n$, $n$array['split_from_' || v_q.id::text], p_question_id, v_source
    )$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'checker_split_question is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$patch$;

-- Closed to visitors, exactly as before.
revoke all on function public.checker_split_question(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.checker_split_question(uuid, text, integer) to authenticated, service_role;

commit;

select 'checker_split_question has the change' as check_name, case when position('(20261231150100)' in pg_get_functiondef('public.checker_split_question(uuid, text, integer)'::regprocedure)) > 0 then 'ok' else 'NOT OK' end as result
union all
select 'closed to visitors', case when not has_function_privilege('anon', 'public.checker_split_question(uuid, text, integer)', 'execute') then 'ok' else 'NOT OK' end;

/* UNDO (run only this part):
do $undo$
declare
  v_def text := replace(pg_get_functiondef('public.checker_split_question(uuid, text, integer)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if not (position('(20261231150100)' in v_def) > 0) then
    return; -- nothing to undo
  end if;
  for r in select * from (values
    (1, $n$array['split_from_' || v_q.id::text], p_question_id, v_source
    )$n$, $n$array['split_from_' || v_q.id::text], p_question_id
    )$n$),
    (2, $n$flag_reasons, split_from_id, source
    )
$n$, $n$flag_reasons, split_from_id
    )
$n$),
    (3, $n$v_group, 'or', v_source
    )$n$, $n$v_group, 'or'
    )$n$),
    (4, $n$alternative_group, alternative_label, source
    )
    values ($n$, $n$alternative_group, alternative_label
    )
    values ($n$),
    (5, $n$  where id = p_question_id;

  -- The second half is on the same page: without this no checker is ever given it (20261231150100).
  select jsonb_object_agg(s.key, s.value) into v_source
    from jsonb_each(case when jsonb_typeof(v_q.source) = 'object' then v_q.source end) s
   where s.key in ('page', 'page_verified', 'page_method', 'page_match_score', 'snippet_object', 'align_score',
                   'whole_snippet_object', 'whole_snippet_members');

  if v_or then
    insert into$n$, $n$  where id = p_question_id;

  if v_or then
    insert into$n$),
    (6, $n$    where split_from_id = p_question_id and live_bank_question_id is null
      and exists (select 1 from public.audit_papers ap where ap.id = v_q.paper_id and ap.live_bank_paper_id is not null)
  ) then$n$, $n$    where split_from_id = p_question_id and live_bank_question_id is null
  ) then$n$),
    (7, $n$  v_changes jsonb;
  v_source jsonb;
begin$n$, $n$  v_changes jsonb;
begin$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'checker_split_question is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$undo$;
*/
