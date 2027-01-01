-- 20270101100000: a finished paper stays in the checker's "Papers: Total" when an HOD sends it back to checking.
--
-- Request of 26 Dec 2026 (approved by an HOD): "Last time I had completed up to 90 papers and today it is showing back to 68."
-- Cause, measured on 1 Jan 2027: checker_my_paper_stats counted a paper only while nothing was open on it. When whole papers
-- went back to checking (24 Dec 2026), their questions opened again, so papers the checker had already finished left the count.
--
-- Now a paper counts when nothing is open on it, OR when the whole paper was sent back after this checker worked on it. Only a
-- paper that was finished and waiting for an HOD can be sent back (hod_send_paper_back_to_checking refuses any other), so this
-- never counts a paper that was still being checked. It is one paper either way: checking it again does not count it twice.
-- "Today": a paper sent back counts for today only if the checker's last answer came before it was sent back. Starting it
-- again does not count until it is finished again. One question sent back to a checker changes nothing here.
--
-- Same inputs, same two numbers, same lock: checkers only (42501), SECURITY DEFINER, search_path pinned, closed to public, anon
-- and authenticated by name, then granted to authenticated. Read only. The website needs no change for it.
--
-- Rollback: paste 20261125100000_checker_papers_verified.sql again, with 'checker_ask_ai_redo' added to its list of actions.

create or replace function public.checker_my_paper_stats()
returns table (papers_today bigint, papers_total bigint)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  v_today timestamptz := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
begin
  if not public.is_paper_checker() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  return query
    select
      (count(*) filter (where m.last_at >= v_today and (not m.open_now or m.sent_back_at > m.last_at)))::bigint as papers_today,
      (count(*) filter (where not m.open_now or m.sent_back_at > m.first_at))::bigint as papers_total
    from (
      select f.first_at, f.last_at,
             public.verifier_has_work(f.paper_id) as open_now,
             (select max(s.at) from public.audit_review_log s
               where s.paper_id = f.paper_id
                 and s.action = 'hod_send_paper_back_to_checking') as sent_back_at
      from (
        select l.paper_id, min(l.at) as first_at, max(l.at) as last_at
        from public.audit_review_log_counted l
        where l.actor_user_id = auth.uid()
          and l.paper_id is not null
          and l.question_id is not null
          and l.action in ('checker_pass', 'checker_fix', 'checker_printed_typo', 'checker_split', 'checker_ask_help', 'checker_ask_ai_redo')
        group by l.paper_id
      ) f
    ) m;
end;
$function$;

revoke all on function public.checker_my_paper_stats() from public, anon, authenticated;
grant execute on function public.checker_my_paper_stats() to authenticated;
