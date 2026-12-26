-- Games: every rejected question for admins (the Rejected tab and Copy for the AI), and the waiting questions for merging dropped files. Backup first, paste all, Run. Both rows should say ok.
begin;
create or replace function games.all_rejected() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if games.team_role() is distinct from 'admin' then raise exception 'Only admins can see every rejected question.'; end if;
  return (
    select coalesce(jsonb_agg((to_jsonb(q) - 'seen_at') || jsonb_build_object('sent_at', b.sent_at) order by q.reviewed_at desc, q.question_id desc), '[]')
    from (
      select x.*, exists (select 1 from games.questions y
                          where y.chapter_id = x.chapter_id and y.status <> 'rejected' and games.norm(y.question) = games.norm(x.question)) as resent
      from games.questions x
      where x.status = 'rejected'
      order by x.reviewed_at desc, x.question_id desc
      limit 5000
    ) q join games.batches b on b.batch_id = q.batch_id
  );
end $$;
revoke execute on function games.all_rejected() from public, anon, authenticated;
grant execute on function games.all_rejected() to authenticated;
create or replace function games.waiting_questions(p_chapters text[]) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if games.team_role() is distinct from 'admin' then raise exception 'Only admins can see the waiting questions.'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('chapter_id', q.chapter_id, 'question', q.question, 'answer', q.answer, 'also', q.also)), '[]')
    from games.questions q
    where q.status = 'pending' and q.chapter_id = any(coalesce(p_chapters, '{}'))
  );
end $$;
revoke execute on function games.waiting_questions(text[]) from public, anon, authenticated;
grant execute on function games.waiting_questions(text[]) to authenticated;
commit;
select 'rejected for admins' as what, case when to_regprocedure('games.all_rejected()') is not null
  and has_function_privilege('authenticated', 'games.all_rejected()', 'EXECUTE') and not has_function_privilege('anon', 'games.all_rejected()', 'EXECUTE')
  then 'ok' else 'NOT OK' end as result
union all select 'waiting for merging', case when to_regprocedure('games.waiting_questions(text[])') is not null
  and has_function_privilege('authenticated', 'games.waiting_questions(text[])', 'EXECUTE') and not has_function_privilege('anon', 'games.waiting_questions(text[])', 'EXECUTE')
  then 'ok' else 'NOT OK' end;
