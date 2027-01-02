-- Shikshaq: an emptied Marks or Number box is saved as "none" (31 Dec 2026).
-- Paste this whole file into the Supabase SQL editor and press Run. Then look at the lines at the bottom (all "ok").
--
-- WHY: a checker who empties a wrong mark or a wrong question number and presses "Save, now it matches" reads "Saved.",
-- but the old value stays. The save function reads an empty value as "not changed", so it could never tell the two apart.
--
-- WHAT THIS DOES:
--   1. checker_fix_locked learns one new, optional input, p_clear: the names of the boxes the checker emptied ('marks',
--      'display_number'). Those are stored as none, through the same versioned save, so the old value stays in the
--      history and Undo puts it back.
--   2. verifier_verdict_and_next (the one call behind "Looks right" and "Save") passes p_clear along.
--   Every call without p_clear does exactly what it did before, so the website works before and after this file runs.
--   Question text is not touched. Each function is patched from its own live text, once; run twice it changes nothing.
--
-- UNDO: run the block at the very bottom (inside the comment). The website then tells checkers that an emptied box cannot
-- be saved yet, instead of saying "Saved.".

begin;

do $patch$
declare
  v_def text;
  r record;
  v_hits integer;
begin
  -- 1. the save
  if to_regprocedure('public.checker_fix_locked(uuid, integer, text, text, numeric, boolean, text, text[])') is null then
    v_def := replace(pg_get_functiondef('public.checker_fix_locked(uuid, integer, text, text, numeric, boolean, text)'::regprocedure), chr(13), '');
    for r in select * from (values
      (1, 'p_typo_note text DEFAULT NULL::text)',
          'p_typo_note text DEFAULT NULL::text, p_clear text[] DEFAULT NULL::text[])'),
      (2, '''display_number'', p_display_number, ''marks'', p_marks));
',
          '''display_number'', p_display_number, ''marks'', p_marks));
  -- A box the checker emptied on purpose is stored as none (20261231150000).
  if exists (select 1 from unnest(p_clear) c where c is null or c not in (''marks'', ''display_number'')) then
    raise exception ''Only the marks and the question number can be emptied here'' using errcode = ''22023'';
  end if;
  if ''marks'' = any (p_clear) and p_marks is null then
    v_changes := v_changes || ''{"marks": null}''::jsonb;
  end if;
  if ''display_number'' = any (p_clear) and p_display_number is null then
    v_changes := v_changes || ''{"display_number": null}''::jsonb;
  end if;
')) as t(step, needle, repl) order by step
    loop
      v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
      if v_hits <> 1 then
        raise exception 'checker_fix_locked is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
      end if;
      v_def := replace(v_def, r.needle, r.repl);
    end loop;
    -- One function of this name only, or the website's call would not know which one to use.
    drop function public.checker_fix_locked(uuid, integer, text, text, numeric, boolean, text);
    execute v_def;
  end if;

  -- 2. the one call
  if to_regprocedure('public.verifier_verdict_and_next(text, uuid, uuid, integer, text, text, numeric, boolean, text, text, boolean, text[])') is null then
    v_def := replace(pg_get_functiondef('public.verifier_verdict_and_next(text, uuid, uuid, integer, text, text, numeric, boolean, text, text, boolean)'::regprocedure), chr(13), '');
    for r in select * from (values
      (1, 'p_include_skipped boolean DEFAULT false)',
          'p_include_skipped boolean DEFAULT false, p_clear text[] DEFAULT NULL::text[])'),
      (2, 'p_printed_typo, p_typo_note);', 'p_printed_typo, p_typo_note, p_clear);')) as t(step, needle, repl) order by step
    loop
      v_hits := (length(v_def) - length(replace(v_def, r.needle, ''))) / length(r.needle);
      if v_hits <> 1 then
        raise exception 'verifier_verdict_and_next is not in the shape expected (step %, found %); nothing was changed', r.step, v_hits;
      end if;
      v_def := replace(v_def, r.needle, r.repl);
    end loop;
    drop function public.verifier_verdict_and_next(text, uuid, uuid, integer, text, text, numeric, boolean, text, text, boolean);
    execute v_def;
  end if;
end
$patch$;

-- Closed to visitors, open to signed-in people (each function checks who they are), exactly as before.
revoke all on function public.checker_fix_locked(uuid, integer, text, text, numeric, boolean, text, text[]) from public, anon, authenticated;
grant execute on function public.checker_fix_locked(uuid, integer, text, text, numeric, boolean, text, text[]) to authenticated, service_role;
revoke all on function public.verifier_verdict_and_next(text, uuid, uuid, integer, text, text, numeric, boolean, text, text, boolean, text[]) from public, anon, authenticated;
grant execute on function public.verifier_verdict_and_next(text, uuid, uuid, integer, text, text, numeric, boolean, text, text, boolean, text[]) to authenticated, service_role;

commit;

-- The website finds functions through a cached list; refresh it now.
notify pgrst, 'reload schema';

select 'the save knows emptied boxes' as check_name,
       case when to_regprocedure('public.checker_fix_locked(uuid, integer, text, text, numeric, boolean, text, text[])') is not null then 'ok' else 'NOT OK' end as result
union all
select 'the one call passes them on',
       case when to_regprocedure('public.verifier_verdict_and_next(text, uuid, uuid, integer, text, text, numeric, boolean, text, text, boolean, text[])') is not null then 'ok' else 'NOT OK' end
union all
select 'there is only one of each',
       case when (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'public' and p.proname in ('checker_fix_locked', 'verifier_verdict_and_next')) = 2 then 'ok' else 'NOT OK' end
union all
select 'closed to visitors',
       case when not has_function_privilege('anon', 'public.checker_fix_locked(uuid, integer, text, text, numeric, boolean, text, text[])', 'execute')
             and not has_function_privilege('anon', 'public.verifier_verdict_and_next(text, uuid, uuid, integer, text, text, numeric, boolean, text, text, boolean, text[])', 'execute')
            then 'ok' else 'NOT OK' end;

/* UNDO (run only this part):
do $undo$
declare
  v_def text;
begin
  v_def := pg_get_functiondef('public.verifier_verdict_and_next(text, uuid, uuid, integer, text, text, numeric, boolean, text, text, boolean, text[])'::regprocedure);
  v_def := replace(replace(v_def, ', p_clear text[] DEFAULT NULL::text[])', ')'), 'p_typo_note, p_clear);', 'p_typo_note);');
  drop function public.verifier_verdict_and_next(text, uuid, uuid, integer, text, text, numeric, boolean, text, text, boolean, text[]);
  execute v_def;
  v_def := pg_get_functiondef('public.checker_fix_locked(uuid, integer, text, text, numeric, boolean, text, text[])'::regprocedure);
  v_def := replace(v_def, ', p_clear text[] DEFAULT NULL::text[])', ')');
  v_def := regexp_replace(v_def, '\n  -- A box the checker emptied on purpose.*?\{"display_number": null\}''::jsonb;\n  end if;', '');
  drop function public.checker_fix_locked(uuid, integer, text, text, numeric, boolean, text, text[]);
  execute v_def;
end
$undo$;
revoke all on function public.checker_fix_locked(uuid, integer, text, text, numeric, boolean, text) from public, anon, authenticated;
grant execute on function public.checker_fix_locked(uuid, integer, text, text, numeric, boolean, text) to authenticated, service_role;
revoke all on function public.verifier_verdict_and_next(text, uuid, uuid, integer, text, text, numeric, boolean, text, text, boolean) from public, anon, authenticated;
grant execute on function public.verifier_verdict_and_next(text, uuid, uuid, integer, text, text, numeric, boolean, text, text, boolean) to authenticated, service_role;
notify pgrst, 'reload schema';
*/
