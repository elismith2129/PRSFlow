-- Staff access from the app (v1.68.0, 2026-12-30).
--
-- Eli: "need to remove Elise from the app shes left the company. id like to be
-- able to do this in the app. a list of active employees and the ability to
-- remove access, terminate access etc." then "build everything we need to add
-- and remove, change pins, freeze etc."
--
-- Three things, all idempotent:
--   1. user_profiles.frozen_at  — a freeze is a pause: the PIN stops working
--      but is kept, so unfreezing gives the same PIN back. Removing is
--      deleted_at (already there) plus the PIN row deleted.
--   2. verify_staff_pin now refuses a removed or frozen person. Until now it
--      never looked at deleted_at, so a soft-deleted profile whose staff_pins
--      row was left behind could still sign in. Same return columns as the
--      July 8 version, so CREATE OR REPLACE is enough.
--   3. set_staff_pin — the app's way to set one person's PIN. Hashes in the
--      database with pgcrypto (bf, cost 8 — the July 8 ruling; gen_salt gives
--      the $2a$ form crypt() matches) and refuses a PIN somebody else already
--      has, because verify_staff_pin returns the first match. Service role
--      only: it is called from /api/staff after the owner check.

begin;

alter table public.user_profiles add column if not exists frozen_at timestamptz;

create or replace function verify_staff_pin(p_pin text)
returns table (user_profile_id uuid, email text, auth_user_id uuid, supabase_password text)
language sql
security definer
set search_path = public, extensions
as $$
  select up.id, up.email, up.auth_user_id, sp.supabase_password
  from staff_pins sp
  join user_profiles up on up.id = sp.user_profile_id
  where sp.pin_hash = crypt(p_pin, sp.pin_hash)
    and up.deleted_at is null
    and up.frozen_at is null
  limit 1
$$;

revoke all on function verify_staff_pin(text) from public;
revoke all on function verify_staff_pin(text) from anon, authenticated;

create or replace function public.set_staff_pin(p_profile_id uuid, p_pin text, p_password text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if p_pin !~ '^[0-9]{6}$' then
    raise exception 'A PIN is six digits.';
  end if;
  -- Somebody else already has this PIN: say no, the caller deals another.
  if exists (
    select 1 from staff_pins sp
    where sp.user_profile_id <> p_profile_id
      and sp.pin_hash = crypt(p_pin, sp.pin_hash)
  ) then
    return false;
  end if;
  insert into staff_pins (user_profile_id, pin_hash, supabase_password, updated_at)
  values (p_profile_id, crypt(p_pin, gen_salt('bf', 8)), p_password, now())
  on conflict (user_profile_id) do update
    set pin_hash = excluded.pin_hash,
        supabase_password = excluded.supabase_password,
        updated_at = now();
  return true;
end
$$;

revoke all on function public.set_staff_pin(uuid, text, text) from public;
revoke all on function public.set_staff_pin(uuid, text, text) from anon, authenticated;
grant execute on function public.set_staff_pin(uuid, text, text) to service_role;

commit;

-- Worked if this reads 1, 2, 0. The third number is people marked removed who
-- still held a PIN: from now on that PIN is refused.
select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'user_profiles' and column_name = 'frozen_at') as frozen_column,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('verify_staff_pin', 'set_staff_pin')) as functions,
  (select count(*) from public.staff_pins sp join public.user_profiles up on up.id = sp.user_profile_id
    where up.deleted_at is not null) as removed_with_pin;
