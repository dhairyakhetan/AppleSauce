-- 20261222100000: a student's own teachers are private to that student.
-- Applied to the live database on 22 Dec 2026. The website only ever asked for the signed-in student's own rows
-- (src/lib/use-toggle-relation.ts); the "for display" rule was for a count the site does not show.
-- Rules only: no row is added, edited or removed.

set local lock_timeout = '5s';

-- Stop, changing nothing, if the "see your own" rule is missing: without it students would lose sight of their own teachers.
do $$
begin
  if not exists (
    select 1 from pg_policies
     where schemaname = 'public' and tablename = 'student_teachers' and cmd = 'SELECT'
       and policyname = 'Students can view their own teacher relationships'
  ) then
    raise exception 'STOPPED, nothing was changed: the "see your own" rule is missing. Tell Claude.';
  end if;
end $$;

-- 1. Remove the rule that let everyone read every row.
drop policy if exists "Anyone can view teacher relationships for display" on public.student_teachers;

-- 2. Visitors who are not signed in have no business with this table at all.
revoke all on table public.student_teachers from public, anon;

-- 3. Signed-in people keep only what the website uses: see, add and remove (their own rows, by the rules that stay).
revoke update, truncate, references, trigger on table public.student_teachers from authenticated;
grant select, insert, delete on table public.student_teachers to authenticated;
