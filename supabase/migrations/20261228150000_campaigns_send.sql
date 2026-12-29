-- ---------------------------------------------------------------------------
-- Campaigns: sending, unsubscribes and results (v1.65.0, Eli 2026-12-28).
-- Mock and rulings: docs/design-refs/campaigns-options.html.
--
-- What this adds:
--   1. email_campaigns grows the columns a built email needs (the HTML, which
--      list it went to, draft / sending / sent, when the test was sent).
--      Existing rows are the old plain-text sends and stay as 'sent'.
--   2. email_campaign_recipients: one row per person per campaign. Its id is
--      the token in that person's unsubscribe link, and Resend's reports
--      (delivered / opened / clicked / bounced) land on it.
--   3. email_suppressions: addresses that must never be emailed again, and
--      why (unsubscribed, bounced, complained). Keyed by the address itself,
--      so it holds whether the person is a lead, a client or both.
--   4. email_campaign_stats: the counts per campaign, for the archive.
--   5. A public storage bucket for the pictures in an email. Public because a
--      mailbox has to load them with no login. Uploads go through the app's
--      server only.
--
-- WHO CAN TOUCH WHAT. Owners can READ all of it from the browser. Nothing here
-- is WRITTEN from the browser except a "skipped" nudge row (the existing owner
-- insert policy on email_campaigns). Sending, unsubscribing and Resend's
-- reports all go through server routes holding the service-role key.
--
-- Idempotent; run by hand in the Supabase SQL editor BEFORE the push.
-- ---------------------------------------------------------------------------

alter table public.email_campaigns
  add column if not exists status       text not null default 'sent',
  add column if not exists kind         text,
  add column if not exists list_key     text,
  add column if not exists list_label   text,
  add column if not exists html         text,
  add column if not exists test_sent_at timestamptz,
  add column if not exists created_at   timestamptz not null default now();

-- WRAPPED IN A DO BLOCK ON PURPOSE (2026-12-29). A top-level CREATE TABLE makes
-- the Supabase SQL editor stop and show its "table has no RLS" pop-up, and on
-- Dec 29 running from that pop-up failed every time with
-- "42601: syntax error at end of input, LINE 0" and applied nothing. Inside a
-- DO block the editor sees no CREATE TABLE and just runs it. RLS is turned on
-- explicitly further down, as always.
do $do$
begin
  execute $q$
create table if not exists public.email_campaign_recipients (
  id              uuid primary key default gen_random_uuid(),
  campaign_id     uuid not null references public.email_campaigns(id) on delete cascade,
  email           text not null,
  name            text not null default '',
  status          text not null default 'queued',   -- queued | sent | failed
  error           text,
  resend_id       text,
  sent_at         timestamptz,
  delivered_at    timestamptz,
  opened_at       timestamptz,
  open_count      integer not null default 0,
  clicked_at      timestamptz,
  click_count     integer not null default 0,
  last_link       text,
  bounced_at      timestamptz,
  complained_at   timestamptz,
  unsubscribed_at timestamptz,
  created_at      timestamptz not null default now(),
  unique (campaign_id, email)
)
  $q$;
end
$do$;
create index if not exists email_campaign_recipients_campaign_idx on public.email_campaign_recipients (campaign_id, status);
create index if not exists email_campaign_recipients_resend_idx   on public.email_campaign_recipients (resend_id);

-- WRAPPED IN A DO BLOCK ON PURPOSE (2026-12-29). A top-level CREATE TABLE makes
-- the Supabase SQL editor stop and show its "table has no RLS" pop-up, and on
-- Dec 29 running from that pop-up failed every time with
-- "42601: syntax error at end of input, LINE 0" and applied nothing. Inside a
-- DO block the editor sees no CREATE TABLE and just runs it. RLS is turned on
-- explicitly further down, as always.
do $do$
begin
  execute $q$
create table if not exists public.email_suppressions (
  email       text primary key,
  reason      text not null,                        -- unsubscribed | bounced | complained
  campaign_id uuid references public.email_campaigns(id) on delete set null,
  created_at  timestamptz not null default now()
)
  $q$;
end
$do$;

alter table public.email_campaign_recipients enable row level security;
alter table public.email_suppressions        enable row level security;

drop policy if exists email_campaign_recipients_owner_sel on public.email_campaign_recipients;
create policy email_campaign_recipients_owner_sel on public.email_campaign_recipients
  for select to authenticated using (get_my_role() = 'owner');

drop policy if exists email_suppressions_owner_sel on public.email_suppressions;
create policy email_suppressions_owner_sel on public.email_suppressions
  for select to authenticated using (get_my_role() = 'owner');

grant select on public.email_campaign_recipients, public.email_suppressions to authenticated;
grant all    on public.email_campaign_recipients, public.email_suppressions to service_role;

-- Counts per campaign. security_invoker: the view obeys the reader's own RLS,
-- so it shows an owner everything and anyone else nothing.
create or replace view public.email_campaign_stats
with (security_invoker = true) as
select
  campaign_id,
  count(*)                                              as total,
  count(*) filter (where status = 'queued')             as queued,
  count(*) filter (where status = 'sent')               as sent,
  count(*) filter (where status = 'failed')             as failed,
  count(*) filter (where delivered_at is not null)      as delivered,
  count(*) filter (where opened_at is not null)         as opened,
  count(*) filter (where clicked_at is not null)        as clicked,
  count(*) filter (where bounced_at is not null)        as bounced,
  count(*) filter (where complained_at is not null)     as complained,
  count(*) filter (where unsubscribed_at is not null)   as unsubscribed
from public.email_campaign_recipients
group by campaign_id;

grant select on public.email_campaign_stats to authenticated;
grant select on public.email_campaign_stats to service_role;

-- The pictures in an email.
insert into storage.buckets (id, name, public)
values ('campaign-assets', 'campaign-assets', true)
on conflict (id) do nothing;

-- Realtime, so the archive counts move as reports come in.
do $$
declare t text;
begin
  foreach t in array array['email_campaigns', 'email_campaign_recipients', 'email_suppressions'] loop
    execute format('alter table public.%I replica identity full', t);
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Read-back: expect new_columns = 7, tables_ready = 2, view_ready = 1, bucket_ready = 1.
select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'email_campaigns'
      and column_name in ('status','kind','list_key','list_label','html','test_sent_at','created_at')) as new_columns,
  (select count(*) from information_schema.tables
    where table_schema = 'public' and table_name in ('email_campaign_recipients','email_suppressions')) as tables_ready,
  (select count(*) from information_schema.views
    where table_schema = 'public' and table_name = 'email_campaign_stats') as view_ready,
  (select count(*) from storage.buckets where id = 'campaign-assets') as bucket_ready;
