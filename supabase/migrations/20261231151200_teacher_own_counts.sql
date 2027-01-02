-- A teacher's own "Profile views" and "Enquiries" numbers.
--
-- WHY. The dashboard shows both cards with nothing where the number should be. The rules on the two tables let a teacher
-- read their own rows by looking up their email in the listings table, but signed-in people are not allowed to read that
-- email column any more, so the database refuses every time.
--
-- WHAT. One new read-only function that finds the listing from the person's own sign-in email and returns two totals.
-- It takes no input, so nobody can ask for another teacher's numbers, and it returns no rows for anyone without a listing.
-- No table, rule or stored row is changed. Safe to run twice.
-- Until this runs the dashboard says "This number could not be loaded" instead of showing an empty space.
--
-- UNDO: drop function if exists public.teacher_own_counts();

begin;

create or replace function public.teacher_own_counts()
returns table (profile_views bigint, whatsapp_clicks bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with mine as (
    select s."Slug" as slug
    from public."Shikshaqmine" s
    where (select auth.uid()) is not null
      and nullif(btrim(s."Email ID"), '') is not null
      and lower(btrim(s."Email ID")) = lower(btrim((select auth.jwt()) ->> 'email'))
    order by s.id
    limit 1
  )
  select (select count(*) from public.profile_views v where v.teacher_slug = mine.slug),
         (select count(*) from public.whatsapp_clicks w where w.teacher_slug = mine.slug)
  from mine;
$$;

-- Supabase gives every new function to visitors by name, so all three are closed before the one that needs it is opened.
revoke all on function public.teacher_own_counts() from public, anon, authenticated;
grant execute on function public.teacher_own_counts() to authenticated;

commit;

-- CHECK (expect false, true):
--   select has_function_privilege('anon', 'public.teacher_own_counts()', 'execute'),
--          has_function_privilege('authenticated', 'public.teacher_own_counts()', 'execute');
