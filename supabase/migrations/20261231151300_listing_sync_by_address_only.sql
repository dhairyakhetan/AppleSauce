-- Two teachers with the same name stay two separate listings.
--
-- WHY. Every listing has a private row and a public card. The step that copies one to the other looks for the card by web
-- address OR by name. When a second teacher with the same name is approved, it finds the first teacher's card by name and
-- overwrites it: the first teacher disappears from the list, and their reviews, votes and saves sit under the new person.
--
-- WHAT. The same step, looking only by web address. When a listing's own address changes, its old address is used to find
-- its card. Nothing else in the step changes, and no stored row is touched. Safe to run twice.
-- Checked first (read only): every listing already has a card with the same address and no two share a name today, so
-- nothing depends on the match by name.
--
-- UNDO: run the older version of this function again (supabase/migrations, search for sync_shikshaqmine_to_teachers_list).

begin;

create or replace function public.sync_shikshaqmine_to_teachers_list()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_phone_number text;
  -- The address this listing's card has now, before any change made in this save.
  v_card_slug text := new."Slug";
begin
  if tg_op = 'UPDATE' then
    v_card_slug := coalesce(nullif(old."Slug", ''), new."Slug");
  end if;

  if new."Link" is not null and new."Link" != '' then
    v_phone_number := extract_phone_from_link(new."Link");
  else
    v_phone_number := null;
  end if;

  if exists (select 1 from public.teachers_list where slug = v_card_slug) then
    update public.teachers_list
    set
      name = coalesce(new."Title", teachers_list.name),
      slug = coalesce(new."Slug", teachers_list.slug),
      image_url = coalesce(nullif(new."Hero Image", ''), teachers_list.image_url),
      location = nullif(trim(new."Area"), ''),
      whatsapp_number = coalesce(v_phone_number, nullif(new."Link", ''), teachers_list.whatsapp_number),
      subjects = coalesce(nullif(new."Subjects", ''), teachers_list.subjects),
      classes = coalesce(nullif(new."Classes Taught", ''), teachers_list.classes),
      "Sir/Ma'am?" = coalesce(nullif(new."Sir/Ma'am?", ''), teachers_list."Sir/Ma'am?")
    where slug = v_card_slug;
  else
    if new."Title" is not null and new."Title" != '' and new."Slug" is not null and new."Slug" != '' then
      insert into public.teachers_list (
        name, slug, image_url, bio, location, whatsapp_number, subjects, classes, "Sir/Ma'am?"
      )
      values (
        new."Title",
        new."Slug",
        nullif(new."Hero Image", ''),
        null,
        nullif(trim(new."Area"), ''),
        v_phone_number,
        nullif(new."Subjects", ''),
        nullif(new."Classes Taught", ''),
        nullif(new."Sir/Ma'am?", '')
      )
      on conflict (slug) do update set
        name = excluded.name,
        image_url = excluded.image_url,
        location = excluded.location,
        whatsapp_number = excluded.whatsapp_number,
        subjects = excluded.subjects,
        classes = excluded.classes,
        "Sir/Ma'am?" = excluded."Sir/Ma'am?";
    end if;
  end if;

  return new;
end;
$function$;

revoke all on function public.sync_shikshaqmine_to_teachers_list() from public, anon, authenticated;

commit;
