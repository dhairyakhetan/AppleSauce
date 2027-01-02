-- Shikshaq: the Checkers tab and the checker's own page show the same number (31 Dec 2026).
-- Paste this whole file into the Supabase SQL editor and press Run. Then look at the lines at the bottom (all "ok").
--
-- WHY: the Checkers tab counted every answer, so a question a checker answered twice counted as two. The checker's own page
--   counts each question once, and also counts a question sent back to the AI. So the two screens never matched.
--
-- WHAT THIS DOES: hod_team counts each question once in Today, Last 7 days, All time, Passed as is, Fixed and Sent to HOD,
--   and a question sent back to the AI counts as dealt with, exactly like checker_my_stats. Some totals go down a little.
--   Nothing else changes: same columns, same order, same people allowed to see it. No data is changed.
-- Run twice it changes nothing. The website works before and after.
--
-- UNDO: run the block at the very bottom (inside the comment).

begin;

do $patch$
declare
  v_def text := replace(pg_get_functiondef('public.hod_team()'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if (position('(20261231150700)' in v_def) > 0) then
    return; -- already done
  end if;
  for r in select * from (values
    (1, $n$                         'checker_ask_help', 'checker_skip')
    ),$n$, $n$                         'checker_ask_help', 'checker_ask_ai_redo', 'checker_skip')
      -- one question counts once below, like the checker's own page (20261231150700)
    ),$n$),
    (2, $n$(select count(*)::int from acts a where a.uid = p.user_id and a.action <> 'checker_skip' and a.at >= v_today)$n$, $n$(select count(distinct a.question_id)::int from acts a where a.uid = p.user_id and a.action <> 'checker_skip' and a.at >= v_today)$n$),
    (3, $n$(select count(*)::int from acts a where a.uid = p.user_id and a.action <> 'checker_skip' and a.at >= now() - interval '7 days')$n$, $n$(select count(distinct a.question_id)::int from acts a where a.uid = p.user_id and a.action <> 'checker_skip' and a.at >= now() - interval '7 days')$n$),
    (4, $n$(select count(*)::int from acts a where a.uid = p.user_id and a.action <> 'checker_skip')$n$, $n$(select count(distinct a.question_id)::int from acts a where a.uid = p.user_id and a.action <> 'checker_skip')$n$),
    (5, $n$(select count(*)::int from acts a where a.uid = p.user_id and a.action = 'checker_pass')$n$, $n$(select count(distinct a.question_id)::int from acts a where a.uid = p.user_id and a.action = 'checker_pass')$n$),
    (6, $n$(select count(*)::int from acts a where a.uid = p.user_id and a.action in ('checker_fix', 'checker_printed_typo', 'checker_split'))$n$, $n$(select count(distinct a.question_id)::int from acts a where a.uid = p.user_id and a.action in ('checker_fix', 'checker_printed_typo', 'checker_split'))$n$),
    (7, $n$(select count(*)::int from acts a where a.uid = p.user_id and a.action = 'checker_ask_help')$n$, $n$(select count(distinct a.question_id)::int from acts a where a.uid = p.user_id and a.action = 'checker_ask_help')$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'hod_team is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$patch$;

-- Closed to visitors, exactly as before.
revoke all on function public.hod_team() from public, anon, authenticated;
grant execute on function public.hod_team() to authenticated, service_role;

commit;

select 'hod_team has the change' as check_name, case when position('(20261231150700)' in pg_get_functiondef('public.hod_team()'::regprocedure)) > 0 then 'ok' else 'NOT OK' end as result
union all
select 'closed to visitors', case when not has_function_privilege('anon', 'public.hod_team()', 'execute') then 'ok' else 'NOT OK' end;

/* UNDO (run only this part):
do $undo$
declare
  v_def text := replace(pg_get_functiondef('public.hod_team()'::regprocedure), chr(13), '');
  r record;
  v_hits integer;
begin
  if not (position('(20261231150700)' in v_def) > 0) then
    return; -- nothing to undo
  end if;
  for r in select * from (values
    (1, $n$(select count(distinct a.question_id)::int from acts a where a.uid = p.user_id and a.action = 'checker_ask_help')$n$, $n$(select count(*)::int from acts a where a.uid = p.user_id and a.action = 'checker_ask_help')$n$),
    (2, $n$(select count(distinct a.question_id)::int from acts a where a.uid = p.user_id and a.action in ('checker_fix', 'checker_printed_typo', 'checker_split'))$n$, $n$(select count(*)::int from acts a where a.uid = p.user_id and a.action in ('checker_fix', 'checker_printed_typo', 'checker_split'))$n$),
    (3, $n$(select count(distinct a.question_id)::int from acts a where a.uid = p.user_id and a.action = 'checker_pass')$n$, $n$(select count(*)::int from acts a where a.uid = p.user_id and a.action = 'checker_pass')$n$),
    (4, $n$(select count(distinct a.question_id)::int from acts a where a.uid = p.user_id and a.action <> 'checker_skip')$n$, $n$(select count(*)::int from acts a where a.uid = p.user_id and a.action <> 'checker_skip')$n$),
    (5, $n$(select count(distinct a.question_id)::int from acts a where a.uid = p.user_id and a.action <> 'checker_skip' and a.at >= now() - interval '7 days')$n$, $n$(select count(*)::int from acts a where a.uid = p.user_id and a.action <> 'checker_skip' and a.at >= now() - interval '7 days')$n$),
    (6, $n$(select count(distinct a.question_id)::int from acts a where a.uid = p.user_id and a.action <> 'checker_skip' and a.at >= v_today)$n$, $n$(select count(*)::int from acts a where a.uid = p.user_id and a.action <> 'checker_skip' and a.at >= v_today)$n$),
    (7, $n$                         'checker_ask_help', 'checker_ask_ai_redo', 'checker_skip')
      -- one question counts once below, like the checker's own page (20261231150700)
    ),$n$, $n$                         'checker_ask_help', 'checker_skip')
    ),$n$)
  ) as t(step, needle, repl) order by step
  loop
    v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
    if v_hits <> 1 then
      raise exception 'hod_team is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
    end if;
    v_def := replace(v_def, r.needle, r.repl);
  end loop;
  execute v_def;
end
$undo$;
*/
