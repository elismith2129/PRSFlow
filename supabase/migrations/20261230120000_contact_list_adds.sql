-- ---------------------------------------------------------------------------
-- contact_list_adds — people put on a contact list by hand (Eli, 2026-12-30).
--
-- On New campaign: "id like to have a window pop up to scroll through and check
-- emails as well as add them, with option to add to segment or just this one
-- time." Mock and rulings: docs/design-refs/campaign-people-options.html (A).
--
-- The nine contact lists are WORKED OUT by lib/contacts.ts from what people
-- did; nothing stores who is on them. "Add to the list for good" therefore
-- needs somewhere to keep the hand-added people. This is it.
--
-- ONE ROW = one address on one list.
--   list_key = one of the nine list keys  -> on that list from now on
--              ("itll just stay on any segment, dec is no diff")
--   list_key = 'contact'                  -> not on any list by hand; the row
--              only makes a brand-new address a contact ("for the window we
--              can add new ones"). It then shows under Everyone and Never
--              booked like any other address the app knows.
-- "This send only" writes nothing here; it lives on the campaign itself.
--
-- A row here never overrides an unsubscribe, a bounce or a spam complaint:
-- lib/contacts.ts still leaves a suppressed address off every send.
--
-- Owners only, in every direction (the Contacts page is owner-only). No update:
-- a row is added or deleted.
-- Idempotent; run by hand in the Supabase SQL editor BEFORE the push.
-- ---------------------------------------------------------------------------

-- CREATE TABLE inside a DO block: a top-level one trips the SQL editor's RLS
-- pop-up, which failed with 42601 on Dec 29 (see CLAUDE.md).
do $do$
begin
  execute $q$
create table if not exists public.contact_list_adds (
  id         uuid primary key default gen_random_uuid(),
  email      text not null check (email = lower(btrim(email)) and position('@' in email) > 1),
  name       text,
  list_key   text not null check (list_key in ('contact','everyone','clients','active','lapsed','labels','cod','film','never','nudge')),
  added_by   text,
  created_at timestamptz not null default now(),
  unique (email, list_key)
)
  $q$;
end
$do$;

alter table public.contact_list_adds enable row level security;

drop policy if exists contact_list_adds_owner_sel on public.contact_list_adds;
create policy contact_list_adds_owner_sel on public.contact_list_adds
  for select to authenticated using (get_my_role() = 'owner');

drop policy if exists contact_list_adds_owner_ins on public.contact_list_adds;
create policy contact_list_adds_owner_ins on public.contact_list_adds
  for insert to authenticated with check (get_my_role() = 'owner');

drop policy if exists contact_list_adds_owner_del on public.contact_list_adds;
create policy contact_list_adds_owner_del on public.contact_list_adds
  for delete to authenticated using (get_my_role() = 'owner');

-- Explicit grants (new-table rule).
grant select, insert, delete on public.contact_list_adds to authenticated;
grant all on public.contact_list_adds to service_role;

-- Realtime, so the lists and the number on New campaign move when one is added.
do $$
begin
  alter table public.contact_list_adds replica identity full;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'contact_list_adds'
  ) then
    alter publication supabase_realtime add table public.contact_list_adds;
  end if;
end $$;

-- Read-back: expect table_ready = 1, policies = 3, realtime = 1.
select
  (select count(*) from information_schema.tables
    where table_schema = 'public' and table_name = 'contact_list_adds') as table_ready,
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'contact_list_adds') as policies,
  (select count(*) from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'contact_list_adds') as realtime;
