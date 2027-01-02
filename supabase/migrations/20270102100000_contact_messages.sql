-- Shikshaq: the contact form really sends, and an admin can read what came in (2 Jan 2027).
-- Paste this whole file into the Supabase SQL editor and press Run. Then look at the lines at the bottom (all "ok").
--
-- WHY: the form on /contact only opened the visitor's own email app. On a phone with no email set up the message went nowhere.
--
-- WHAT THIS DOES: one new table and four new functions. Nothing that exists today is changed.
--   contact_submit            anyone may send a message. At most 5 a day from one number, email or account, and 200 a day
--                             in all. The same message sent twice within 10 minutes is kept once.
--   admin_contact_messages    admins only: the messages, those waiting first.
--   admin_contact_done        admins only: mark one as dealt with, or put it back. Who did it and when is kept.
--   admin_contact_waiting     admins only: how many wait, for the number on the Admin page.
-- Nobody can read the table directly. Run twice it changes nothing. The website works before and after: until this has
-- run, the form says the message did not send and offers email and WhatsApp.
--
-- UNDO: drop function public.contact_submit(text, text, text, text), public.admin_contact_messages(boolean, integer, integer),
--       public.admin_contact_done(uuid, boolean), public.admin_contact_waiting(); drop table public.contact_messages;

begin;

create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  reason text not null check (reason in ('teacher', 'paper', 'list', 'wrong')),
  name text not null check (char_length(name) between 1 and 120),
  contact text not null check (char_length(contact) between 5 and 200),
  -- the number's last ten digits, or the email in small letters: what the daily limit counts
  sender_key text not null,
  message text not null check (char_length(message) between 1 and 4000),
  user_id uuid,
  done_at timestamptz,
  done_by uuid
);
create index if not exists contact_messages_recent on public.contact_messages (created_at desc);
alter table public.contact_messages enable row level security;
revoke all on public.contact_messages from public, anon, authenticated;

create or replace function public.contact_submit(p_reason text, p_name text, p_contact text, p_message text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_contact text := btrim(coalesce(p_contact, ''));
  v_message text := btrim(coalesce(p_message, ''));
  v_digits text := regexp_replace(coalesce(p_contact, ''), '[^0-9]', '', 'g');
  v_key text;
begin
  if p_reason is null or p_reason not in ('teacher', 'paper', 'list', 'wrong') then
    raise exception 'Choose what the message is about.' using errcode = '22023';
  end if;
  if v_name = '' or char_length(v_name) > 120 then
    raise exception 'Tell us your name, in under 120 letters.' using errcode = '22023';
  end if;
  if char_length(v_contact) > 200 then
    raise exception 'That number or email is too long.' using errcode = '22023';
  end if;
  if v_contact ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    v_key := lower(v_contact);
  elsif v_contact !~ '@' and char_length(v_digits) between 10 and 15 then
    v_key := right(v_digits, 10);
  else
    raise exception 'Give a WhatsApp number with 10 digits, or an email, so we can reply.' using errcode = '22023';
  end if;
  if v_message = '' or char_length(v_message) > 4000 then
    raise exception 'Write your message, in under 4000 letters.' using errcode = '22023';
  end if;

  -- One at a time, so two sent at the same instant cannot slip past the limits.
  perform pg_advisory_xact_lock(hashtext('contact_messages'));

  -- The very same message again (a lost reply, a double tap) is the first one, not a new one.
  if exists (select 1 from public.contact_messages c
              where c.sender_key = v_key and c.message = v_message and c.created_at > now() - interval '10 minutes') then
    return true;
  end if;
  if (select count(*) from public.contact_messages c
       where c.created_at > now() - interval '24 hours'
         and (c.sender_key = v_key or (v_uid is not null and c.user_id = v_uid))) >= 5 then
    raise exception 'You have already sent 5 messages today. Please use WhatsApp for anything more.' using errcode = '54000';
  end if;
  if (select count(*) from public.contact_messages c where c.created_at > now() - interval '24 hours') >= 200 then
    raise exception 'We have had too many messages today. Please use WhatsApp instead.' using errcode = '54000';
  end if;

  insert into public.contact_messages (reason, name, contact, sender_key, message, user_id)
  values (p_reason, v_name, v_contact, v_key, v_message, v_uid);
  return true;
end;
$function$;

create or replace function public.admin_contact_messages(p_waiting boolean default true, p_offset integer default 0, p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
begin
  if not public.is_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'total', (select count(*) from public.contact_messages c where (c.done_at is null) = p_waiting),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'created_at', x.created_at, 'reason', x.reason, 'name', x.name,
                                          'contact', x.contact, 'message', x.message, 'done_at', x.done_at,
                                          'done_by_name', (select p.full_name from public.profiles p where p.id = x.done_by))
                       order by x.created_at desc, x.id)
      from (select * from public.contact_messages c
             where (c.done_at is null) = p_waiting
             order by c.created_at desc, c.id
             offset greatest(coalesce(p_offset, 0), 0) limit least(greatest(coalesce(p_limit, 50), 1), 200)) x), '[]'::jsonb));
end;
$function$;

create or replace function public.admin_contact_done(p_id uuid, p_done boolean)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
  if not public.is_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  update public.contact_messages
     set done_at = case when p_done then coalesce(done_at, now()) end,
         done_by = case when p_done then coalesce(done_by, auth.uid()) end
   where id = p_id;
  if not found then
    raise exception 'Message not found' using errcode = 'P0002';
  end if;
  return true;
end;
$function$;

create or replace function public.admin_contact_waiting()
returns integer
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
begin
  if not public.is_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  return (select count(*)::integer from public.contact_messages where done_at is null);
end;
$function$;

-- Supabase opens every new function to visitors by name, so all are closed first. Only sending is open to visitors.
revoke all on function public.contact_submit(text, text, text, text) from public, anon, authenticated;
revoke all on function public.admin_contact_messages(boolean, integer, integer) from public, anon, authenticated;
revoke all on function public.admin_contact_done(uuid, boolean) from public, anon, authenticated;
revoke all on function public.admin_contact_waiting() from public, anon, authenticated;
grant execute on function public.contact_submit(text, text, text, text) to anon, authenticated;
grant execute on function public.admin_contact_messages(boolean, integer, integer) to authenticated;
grant execute on function public.admin_contact_done(uuid, boolean) to authenticated;
grant execute on function public.admin_contact_waiting() to authenticated;

commit;

notify pgrst, 'reload schema';

select 'visitors can send' as check_name,
       case when has_function_privilege('anon', 'public.contact_submit(text, text, text, text)', 'execute') then 'ok' else 'NOT OK' end as result
union all
select 'visitors cannot read the messages',
       case when not has_table_privilege('anon', 'public.contact_messages', 'select')
             and not has_table_privilege('authenticated', 'public.contact_messages', 'select')
             and not has_table_privilege('anon', 'public.contact_messages', 'insert') then 'ok' else 'NOT OK' end
union all
select 'the admin functions are closed to visitors',
       case when not has_function_privilege('anon', 'public.admin_contact_messages(boolean, integer, integer)', 'execute')
             and not has_function_privilege('anon', 'public.admin_contact_done(uuid, boolean)', 'execute')
             and not has_function_privilege('anon', 'public.admin_contact_waiting()', 'execute') then 'ok' else 'NOT OK' end;
