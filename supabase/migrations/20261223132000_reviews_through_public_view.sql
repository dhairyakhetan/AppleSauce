-- Reviews are read through the view teacher_comments_public, by everyone, signed in or not. The table itself then only
-- needs to answer a signed-in person for named reviews and for their own; admins keep reading all of them.
-- Run this AFTER the website version that counts reviews from the view is live (an older open tab would only show a
-- smaller review count until it is refreshed).

drop policy if exists "Anyone can view approved comments" on public.teacher_comments;
drop policy if exists "Visitors can view approved comments" on public.teacher_comments;
drop policy if exists "Members can view approved named comments" on public.teacher_comments;

create policy "Visitors can view approved comments" on public.teacher_comments
  for select to anon
  using (approved = true);

create policy "Members can view approved named comments" on public.teacher_comments
  for select to authenticated
  using (approved = true and is_anonymous = false);
