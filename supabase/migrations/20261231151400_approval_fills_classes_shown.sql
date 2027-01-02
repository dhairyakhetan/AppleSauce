-- A newly approved teacher shows their classes on the card.
--
-- WHY. Classes are stored twice: as numbers ("9, 10") and as the words shown on the card ("Class IX - X"). Approving an
-- application fills only the numbers, so the card shows no classes until somebody edits the listing. The edit screens fill both.
--
-- WHAT. 1. One small helper that turns the numbers into the words, the same way the edit screens do.
--       2. The approval step fills both. Everything else in it is copied from the live version unchanged.
--       3. The listings that have numbers but no words get the words. A listing that already has words is not touched.
-- Safe to run twice. The website already falls back to the numbers on the teacher list, so it works before and after.
--
-- UNDO: run the older version of approve_teacher_application again; drop function if exists public.classes_shown(text);
-- the filled-in words can stay.

begin;

create or replace function public.classes_shown(p_numbers text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  with parts as (
    select btrim(t.part) as part, t.ord
    from unnest(string_to_array(coalesce(p_numbers, ''), ',')) with ordinality as t(part, ord)
    where btrim(t.part) <> ''
  ),
  nums as (
    select distinct part::int as n from parts where part ~ '^([1-9]|1[0-2])$'
  ),
  runs as (
    select min(n) as a, max(n) as b
    from (select n, n - row_number() over (order by n) as grp from nums) g
    group by grp
  ),
  roman as (
    select array['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'] as r
  ),
  pieces as (
    select 1 as kind, a::bigint as pos, case when a = b then r[a] else r[a] || ' - ' || r[b] end as txt from runs, roman
    union all
    select 2, ord, part from parts where part !~ '^([1-9]|1[0-2])$'
  )
  select case when count(*) = 0 then null else 'Class ' || string_agg(txt, ', ' order by kind, pos) end
  from pieces;
$$;

revoke all on function public.classes_shown(text) from public, anon, authenticated;

create or replace function public.approve_teacher_application(application_id uuid, admin_id uuid)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare app_record record; generated_slug text; shikshaqmine_id integer; whatsapp_link text; phone_digits text;
begin
  if auth.uid() is distinct from admin_id then raise exception 'Not authorized'; end if;
  if not exists (select 1 from public.admins where id = admin_id) and not exists (select 1 from public.profiles where id = admin_id and role = 'admin') and not public.is_teacher_reviewer() then
    raise exception 'User is not an admin or a teacher reviewer'; end if;
  select * into app_record from public.teacher_applications where id = application_id and status = 'pending';
  if not found then raise exception 'Application not found or already processed'; end if;
  if app_record.mou_consent is not true then raise exception 'Application cannot be approved without MOU consent'; end if;
  generated_slug := public.generate_unique_slug(app_record.name);
  if app_record.whatsapp_link is null or app_record.whatsapp_link = '' then
    phone_digits := regexp_replace(app_record.phone_number, '[^0-9]', '', 'g');
    whatsapp_link := 'https://wa.me/91' || phone_digits;
  else whatsapp_link := app_record.whatsapp_link; end if;
  insert into public."Shikshaqmine" ("Title","Slug","Email ID","Phone Number","Sir/Ma'am?","Subjects","Classes Taught","Classes Taught for Backend","School Boards Catered","LOCATION V2",
    "STUDENT'S HOME IN THESE AREAS","TUTOR'S HOME IN THESE AREAS","Mode of Teaching","Class Size (Group/ Solo)","Description","Qualifications etc","Years they started teaching",
    "Featured Subject","Link","Hero Image","MOU","Min Fees","Max Fees")
  values (app_record.name, generated_slug, app_record.email, app_record.phone_number, app_record.sir_maam, app_record.subjects, public.classes_shown(app_record.classes_taught_for_backend), app_record.classes_taught_for_backend,
    app_record.school_boards_catered, app_record.location_v2, app_record.students_home_areas, app_record.tutors_home_areas, app_record.mode_of_teaching, app_record.class_size,
    app_record.description, app_record.qualifications_etc, app_record.years_started_teaching, app_record.featured_subject, whatsapp_link, app_record.hero_image_url, true,
    app_record.min_fees, app_record.max_fees)
  returning id into shikshaqmine_id;
  update public.teacher_applications set status = 'approved', reviewed_by = admin_id, reviewed_at = now(), updated_at = now() where id = application_id;
  update public.profiles set role = 'teacher', email = coalesce(profiles.email, app_record.email), updated_at = now()
  where exists (select 1 from auth.users u where u.id = profiles.id and lower(trim(u.email)) = lower(trim(app_record.email)));
  if not public.is_admin() then perform public.reviewer_log('approve', 'teacher_application', application_id::text, app_record.name, null); end if;
  return shikshaqmine_id;
end;
$function$;

revoke all on function public.approve_teacher_application(uuid, uuid) from public, anon;
grant execute on function public.approve_teacher_application(uuid, uuid) to authenticated;

update public."Shikshaqmine"
set "Classes Taught" = public.classes_shown("Classes Taught for Backend")
where coalesce(btrim("Classes Taught"), '') = ''
  and public.classes_shown("Classes Taught for Backend") is not null;

commit;
