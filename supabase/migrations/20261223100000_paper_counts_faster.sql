-- 20261223100000: bank_paper_visible_counts() is quick enough for the build, and stops counting shared passages.
--
-- WHY
--   1. scripts/prerender.ts asks for all papers at once with the public key, which stops at 3 seconds. The function looked
--      up the checking record of every live question one by one (about 100,000 blocks a call), so on a busy database it ran
--      out of time, and the build quietly used bank_papers.question_count instead.
--   2. It counted rows. A row that only introduces its parts (a passage, a shared stem) is not a question: every publish
--      function leaves it out of question_count, so the paper page said 55 where the library card said 47 (45 papers).
--
-- WHAT. Same name, arguments, columns and permissions. visible = question_count minus the questions held back.
--   A question is held when its newest checking record is not passed and is set aside or carries a hold flag. A paper that
--   is not Mathematics and still needs review keeps its full count, as before. Two paths, because the best route differs:
--   one paper starts from its questions, all papers starts from the few flagged records.
-- Definition only: no row is added, edited or removed. Checked by src/lib/paper-counts-migration.test.ts.

create or replace function public.bank_paper_visible_counts(p_paper_id text default null)
returns table(paper_id text, visible integer)
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if p_paper_id is not null then
    return query
    select p.id,
           greatest(p.question_count - case when p.subject <> 'Mathematics' and p.needs_review then 0 else h.n end, 0)::integer
    from public.bank_papers p
    cross join lateral (
      select count(*) as n
      from public.bank_questions q
      cross join lateral (
        select a.status, a.flag_reasons, a.set_aside_at
        from public.audit_questions a
        where a.live_bank_question_id = q.id
          and a.kind = 'question'
        order by a.updated_at desc
        limit 1
      ) d
      where q.paper_id = p.id
        and coalesce(d.status, '') <> 'passed'
        and (d.set_aside_at is not null
             or coalesce(d.flag_reasons, '{}'::text[]) && public.question_hold_flags())
        and not exists (select 1 from public.bank_questions part
                         where part.paper_id = q.paper_id and part.parent_question_id = q.id)
    ) h
    where p.is_published
      and p.id = p_paper_id;
    return;
  end if;

  return query
  with flagged as materialized (
    select a.live_bank_question_id as question_id, a.updated_at
    from public.audit_questions a
    where a.live_bank_question_id is not null
      and a.kind = 'question'
      and coalesce(a.status, '') <> 'passed'
      and (a.set_aside_at is not null
           or coalesce(a.flag_reasons, '{}'::text[]) && public.question_hold_flags())
  ), held as materialized (
    select q.paper_id as id, count(distinct q.id) as n
    from flagged f
    join public.bank_questions q on q.id = f.question_id
    where not exists (select 1 from public.audit_questions newer
                       where newer.live_bank_question_id = f.question_id
                         and newer.kind = 'question'
                         and newer.updated_at > f.updated_at)
      and not exists (select 1 from public.bank_questions part
                       where part.paper_id = q.paper_id and part.parent_question_id = q.id)
    group by q.paper_id
  )
  select p.id,
         greatest(p.question_count - case when p.subject <> 'Mathematics' and p.needs_review then 0 else coalesce(h.n, 0) end, 0)::integer
  from public.bank_papers p
  left join held h on h.id = p.id
  where p.is_published;
end
$function$;

revoke all on function public.bank_paper_visible_counts(text) from public, anon, authenticated;
grant execute on function public.bank_paper_visible_counts(text) to anon, authenticated;
