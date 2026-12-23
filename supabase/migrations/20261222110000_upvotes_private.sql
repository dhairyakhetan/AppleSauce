-- 20261222110000: a like is private to the person who gave it; the totals stay public and unchanged.
-- Needs the teacher dashboard to read teacher_upvote_stats (same pull request), so run it after that is live.
-- teacher_upvote_totals() is SECURITY DEFINER on purpose: it returns a teacher and a number, never a person.
-- Rules only: no row is added, edited or removed.

set local lock_timeout = '5s';

-- Remember the counts a visitor sees now.
do $$
declare n bigint;
begin
  set local role anon;
  select coalesce(sum(upvote_count), 0) into n from public.teacher_upvote_stats;
  reset role;
  perform set_config('likes.before', n::text, true);
end $$;

-- 1. Totals only: a teacher and a number.
create or replace function public.teacher_upvote_totals()
returns table (teacher_id uuid, upvote_count bigint)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select u.teacher_id, count(*) from public.teacher_upvotes u group by u.teacher_id
$$;

revoke all on function public.teacher_upvote_totals() from public, anon, authenticated;
grant execute on function public.teacher_upvote_totals() to anon, authenticated;

-- 2. The view the website reads keeps its name and columns, and takes its numbers from there.
create or replace view public.teacher_upvote_stats with (security_invoker = on) as
select t.id as teacher_id,
       t.name as teacher_name,
       t.slug as teacher_slug,
       coalesce(c.upvote_count, 0::bigint) as upvote_count
  from public.teachers_list t
  left join public.teacher_upvote_totals() c on c.teacher_id = t.id
 order by coalesce(c.upvote_count, 0::bigint) desc;

create or replace function public.get_teacher_upvote_count(teacher_uuid uuid)
returns integer
language sql stable
set search_path = public
as $$
  select coalesce((select c.upvote_count::integer from public.teacher_upvote_totals() c where c.teacher_id = teacher_uuid), 0)
$$;

-- 3. Close the list: your own likes only, and only when signed in. Admins still see it, because the admin button that
--    clears a teacher's likes can only remove rows the admin is allowed to see.
drop policy if exists "Anyone can view upvotes" on public.teacher_upvotes;
drop policy if exists "People can view their own upvotes" on public.teacher_upvotes;
create policy "People can view their own upvotes" on public.teacher_upvotes
  for select to authenticated using ((select auth.uid()) = user_id or (select public.is_admin()));

revoke all on table public.teacher_upvotes from public, anon;
revoke update, truncate, references, trigger on table public.teacher_upvotes from authenticated;
grant select, insert, delete on table public.teacher_upvotes to authenticated;

-- 4. Same counts as before, or cancel everything.
do $$
declare n bigint;
begin
  set local role anon;
  select coalesce(sum(upvote_count), 0) into n from public.teacher_upvote_stats;
  reset role;
  if n::text is distinct from current_setting('likes.before') then
    raise exception 'STOPPED, nothing was changed: a visitor would see % likes instead of %. Tell Claude.', n, current_setting('likes.before');
  end if;
end $$;
