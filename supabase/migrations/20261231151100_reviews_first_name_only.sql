-- Reviews: send the writer's first name and class to the browser, not the surname or the school.
--
-- WHY. The review form says "Your first name and class show". The pages now print only that, but this view still hands the
-- whole name and the school of every signed reviewer to anyone who asks for it, and many reviewers are school students.
--
-- WHAT. The same view, the same six columns, the same rows and the same rights. Only two values change:
--   full_name       is now the first word of the name;
--   school_college  is now always empty.
-- The website works the same before and after this runs: it shows the first word of the name and no longer asks for the school.
-- Nothing stored is changed. Safe to run twice.
--
-- NOTE FOR THE OWNER. On 19 Sep 2026 the full name and the school were put back here on purpose, because they make a review
-- feel real. The form has promised less than that ever since. If the full name and school should show again, change the
-- sentence on the form first (src/components/reviews/write-review-sheet.tsx), then undo this.
--
-- UNDO: run the same statement with "p.full_name" and "p.school_college" in place of the two changed lines.

begin;

create or replace view public.public_profiles as
  select p.id,
         split_part(btrim(regexp_replace(p.full_name, '\s+', ' ', 'g')), ' ', 1) as full_name,
         p.role,
         null::text as school_college,
         p.grade,
         p.avatar_url
  from public.profiles p
  where exists (
    select 1
    from public.teacher_comments c
    where c.user_id = p.id
      and c.approved
      and not c.is_anonymous
  );

-- Reading only, for visitors and signed-in people (as today).
revoke insert, update, delete, truncate, references, trigger on public.public_profiles from anon, authenticated, public;
grant select on public.public_profiles to anon, authenticated;

commit;

-- CHECK (both numbers should be 0):
--   select count(*) filter (where full_name like '% %') as with_surname,
--          count(*) filter (where school_college is not null) as with_school
--   from public.public_profiles;
