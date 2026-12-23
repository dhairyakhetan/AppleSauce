-- 20261223110000: bank_paper_visible_counts() stays quick when the database has been quiet.
--
-- WHY. After a minute or two without use, the small database server drops table pages from fast memory and fetching each
-- one back takes a third of a millisecond or more. 20261223100000 cut repeat visits, but the all-papers count still opened
-- about 5,000 different pages to find about 60 held questions: 0.1 seconds warm, over the 3 second limit cold. A build
-- always arrives cold.
--
-- WHAT. A small index of only the live questions whose checking record is flagged or set aside and not passed (about 600
-- rows), and the same count worded so that the index is used. Same answers, arguments and permissions.
-- No row is added, edited or removed. Checked by src/lib/paper-counts-migration.test.ts.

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
      and a.status <> 'passed'
      and (a.set_aside_at is not null or a.flag_reasons <> '{}'::text[])  -- word for word the index's rule, so it is used
      and (a.set_aside_at is not null or a.flag_reasons && public.question_hold_flags())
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

-- Last, because checkers' saves wait while an index is made.
create index if not exists audit_questions_live_flagged_idx
  on public.audit_questions (live_bank_question_id, updated_at)
  where live_bank_question_id is not null
    and kind = 'question'
    and status <> 'passed'
    and (set_aside_at is not null or flag_reasons <> '{}'::text[]);
