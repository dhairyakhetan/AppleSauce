-- Shikshaq: a question left open by "Publish anyway" can still go live later (31 Dec 2026).
-- Paste this whole file into the Supabase SQL editor and press Run. Then look at the lines at the bottom (all "ok").
--
-- WHY: "Publish anyway" puts a paper on the site with some questions still open. Those questions got no place on the live
--   paper. When the HOD passed one later the screen said "It is on the site now", but nothing was added, and the question
--   left the HOD list for good. (On 31 Dec 2026 no question is in this state yet, so there is nothing to repair.)
--
-- WHAT THIS DOES:
--   - approval_publish_paper: with "Publish anyway", an open question keeps its place on the live paper, exactly like a
--     left-out one does today. Until it is passed, signed-in students see the same "This question is not shown right now".
--     A normal publish is unchanged (it never has open questions).
--   - approval_set_question_state: if a question of a live paper has no place kept, passing it is refused with a plain
--     sentence, and it stays in Needs you, instead of saying it went live.
-- No question text and no live paper is changed by running this. Run twice it changes nothing. The website works before
-- and after.
--
-- UNDO: run the block at the very bottom (inside the comment).

begin;

do $patch$
declare
  v_def text := replace(pg_get_functiondef('public.approval_publish_paper(uuid, text)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if (position('(20261231150600)' in v_def) > 0) then
    return; -- already done
  end if;
  for r in select * from (values
    (1, $n$      and (q.question_passed or q.set_aside_at is not null)
      and (not s.is_stem$n$, $n$      -- Publish anyway: an open question keeps its place too, so passing it later can put it on the site (20261231150600).
      and (q.question_passed or q.set_aside_at is not null or v_override)
      and (not s.is_stem$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'approval_publish_paper is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$patch$;

do $patch$
declare
  v_def text := replace(pg_get_functiondef('public.approval_set_question_state(uuid, text, text)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if (position('(20261231150600)' in v_def) > 0) then
    return; -- already done
  end if;
  for r in select * from (values
    (1, $n$  if p_state = 'set_aside' and nullif(btrim(p_note), '') is null then
$n$, $n$  -- No place kept on the live paper: say so, never "it is on the site" (20261231150600). A heading with no words of its
  -- own has nothing to show, so it is left alone.
  if v_late and v_bank is not null and v_q.live_bank_question_id is null and v_q.live_placeholder_ord is null
     and (nullif(btrim(coalesce(v_q.body, '')), '') is not null
          or nullif(btrim(coalesce(v_q.instructions, '')), '') is not null
          or not exists (select 1 from public.audit_questions c where c.parent_id = v_q.id)) then
    raise exception 'This paper is already live and has no place kept for this question, so it cannot go on the site from here. Nothing was changed.'
      using errcode = '55000';
  end if;
  if p_state = 'set_aside' and nullif(btrim(p_note), '') is null then
$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'approval_set_question_state is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$patch$;

-- Closed to visitors, exactly as before.
revoke all on function public.approval_publish_paper(uuid, text) from public, anon, authenticated;
revoke all on function public.approval_set_question_state(uuid, text, text) from public, anon, authenticated;

commit;

select 'approval_publish_paper has the change' as check_name, case when position('(20261231150600)' in pg_get_functiondef('public.approval_publish_paper(uuid, text)'::regprocedure)) > 0 then 'ok' else 'NOT OK' end as result
union all
select 'approval_set_question_state has the change', case when position('(20261231150600)' in pg_get_functiondef('public.approval_set_question_state(uuid, text, text)'::regprocedure)) > 0 then 'ok' else 'NOT OK' end
union all
select 'closed to visitors', case when not has_function_privilege('anon', 'public.approval_publish_paper(uuid, text)', 'execute') and not has_function_privilege('anon', 'public.approval_set_question_state(uuid, text, text)', 'execute') then 'ok' else 'NOT OK' end;

/* UNDO (run only this part):
do $undo$
declare
  v_def text := replace(pg_get_functiondef('public.approval_publish_paper(uuid, text)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if not (position('(20261231150600)' in v_def) > 0) then
    return; -- nothing to undo
  end if;
  for r in select * from (values
    (1, $n$      -- Publish anyway: an open question keeps its place too, so passing it later can put it on the site (20261231150600).
      and (q.question_passed or q.set_aside_at is not null or v_override)
      and (not s.is_stem$n$, $n$      and (q.question_passed or q.set_aside_at is not null)
      and (not s.is_stem$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'approval_publish_paper is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$undo$;
do $undo$
declare
  v_def text := replace(pg_get_functiondef('public.approval_set_question_state(uuid, text, text)'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if not (position('(20261231150600)' in v_def) > 0) then
    return; -- nothing to undo
  end if;
  for r in select * from (values
    (1, $n$  -- No place kept on the live paper: say so, never "it is on the site" (20261231150600). A heading with no words of its
  -- own has nothing to show, so it is left alone.
  if v_late and v_bank is not null and v_q.live_bank_question_id is null and v_q.live_placeholder_ord is null
     and (nullif(btrim(coalesce(v_q.body, '')), '') is not null
          or nullif(btrim(coalesce(v_q.instructions, '')), '') is not null
          or not exists (select 1 from public.audit_questions c where c.parent_id = v_q.id)) then
    raise exception 'This paper is already live and has no place kept for this question, so it cannot go on the site from here. Nothing was changed.'
      using errcode = '55000';
  end if;
  if p_state = 'set_aside' and nullif(btrim(p_note), '') is null then
$n$, $n$  if p_state = 'set_aside' and nullif(btrim(p_note), '') is null then
$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'approval_set_question_state is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$undo$;
*/
