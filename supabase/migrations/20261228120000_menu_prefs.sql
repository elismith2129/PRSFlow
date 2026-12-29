-- ---------------------------------------------------------------------------
-- menu_prefs — which pages a person keeps in the menu (Eli, 2026-12-28).
--
-- The rail lost its drop-downs (v1.64.0, docs/design-refs/rail-flat-options.html,
-- option A): the main pages are always there and the rest sit behind one More
-- row. Eli, same day: "is there a way to build into the app settings a way to
-- change what stays and whats hidden?" Ruling: each person sets their own, and
-- it follows their login from the desk to the iPad.
--
-- ONE ROW PER PERSON, and it stores only what they CHANGED:
--   pinned   = pages they moved from More into the menu
--   unpinned = pages they moved from the menu into More
-- The app's own default list is not copied in here. That is on purpose: when a
-- new main page is added to the app later, everybody gets it without anyone's
-- saved row hiding it.
--
-- This table decides WHERE a page sits in the menu, never who may open it.
-- Access is still the role rules in the rail, the page bodies and RLS.
--
-- Own row only, in every direction. No delete: Reset writes two empty lists.
-- Idempotent; run by hand in the Supabase SQL editor BEFORE the push.
-- ---------------------------------------------------------------------------

-- WRAPPED IN A DO BLOCK ON PURPOSE (2026-12-29). A top-level CREATE TABLE makes
-- the Supabase SQL editor stop and show its "table has no RLS" pop-up, and on
-- Dec 29 running from that pop-up failed every time with
-- "42601: syntax error at end of input, LINE 0" and applied nothing. Inside a
-- DO block the editor sees no CREATE TABLE and just runs it. RLS is turned on
-- explicitly further down, as always.
do $do$
begin
  execute $q$
create table if not exists public.menu_prefs (
  profile_id uuid primary key references public.user_profiles(id) on delete cascade,
  pinned     text[] not null default '{}',
  unpinned   text[] not null default '{}',
  updated_at timestamptz not null default now()
)
  $q$;
end
$do$;

alter table public.menu_prefs enable row level security;

drop policy if exists menu_prefs_sel on public.menu_prefs;
create policy menu_prefs_sel on public.menu_prefs for select to authenticated
  using (profile_id = get_my_profile_id());

drop policy if exists menu_prefs_ins on public.menu_prefs;
create policy menu_prefs_ins on public.menu_prefs for insert to authenticated
  with check (profile_id = get_my_profile_id());

drop policy if exists menu_prefs_upd on public.menu_prefs;
create policy menu_prefs_upd on public.menu_prefs for update to authenticated
  using (profile_id = get_my_profile_id())
  with check (profile_id = get_my_profile_id());

-- Explicit grants (new-table rule).
grant select, insert, update on public.menu_prefs to authenticated;
grant all on public.menu_prefs to service_role;

-- Realtime, so a change on the desk reaches the iPad.
alter table public.menu_prefs replica identity full;
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'menu_prefs'
  ) then
    alter publication supabase_realtime add table public.menu_prefs;
  end if;
end $$;

-- Read-back: expect table_ready = 1 and policies = 3.
select
  (select count(*) from information_schema.tables
    where table_schema = 'public' and table_name = 'menu_prefs') as table_ready,
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'menu_prefs') as policies;
