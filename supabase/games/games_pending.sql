-- Games: every rejected question for admins (Copy all for the AI on the Rejected tab). Backup first, paste all, Run. The one row should say ok.
begin;
create or replace function games.all_rejected() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if games.team_role() is distinct from 'admin' then raise exception 'Only admins can see every rejected question.'; end if;
  return (
    select coalesce(jsonb_agg((to_jsonb(q) - 'seen_at') || jsonb_build_object('sent_at', b.sent_at)
                              order by q.chapter_id, q.topic_no nulls first, q.question_no, q.question_id), '[]')
    from (
      select * from games.questions x
      where x.status = 'rejected'
        and not exists (select 1 from games.questions y
                        where y.chapter_id = x.chapter_id and y.status <> 'rejected' and games.norm(y.question) = games.norm(x.question))
      order by x.chapter_id, x.topic_no nulls first, x.question_no, x.question_id
      limit 5000
    ) q join games.batches b on b.batch_id = q.batch_id
  );
end $$;
revoke execute on function games.all_rejected() from public, anon, authenticated;
grant execute on function games.all_rejected() to authenticated;
commit;
select 'rejected for admins' as what, case when to_regprocedure('games.all_rejected()') is not null
  and has_function_privilege('authenticated', 'games.all_rejected()', 'EXECUTE') and not has_function_privilege('anon', 'games.all_rejected()', 'EXECUTE')
  then 'ok' else 'NOT OK' end as result;
