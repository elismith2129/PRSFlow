-- ---------------------------------------------------------------------------
-- Campaigns: more than one list, hand-picked people, and sending later
-- (v1.65.0, Eli 2026-12-29: "should be able to build custom list or select
-- multiple from the ones we have. and yes a scheduler would be dope.")
--
-- Run AFTER 20261228150000_campaigns_send.sql (it changes that file's view).
--
--   audience       who the campaign went to, exactly as picked:
--                  {"lists":[...], "add":[emails], "remove":[emails]}
--   scheduled_for  when a scheduled campaign goes out. Null = sent at once.
--
-- A scheduled email is handed to Resend straight away with a send time on it;
-- Resend holds it. So a recipient row has two more states: 'scheduled' (held
-- at Resend) and 'cancelled' (pulled back before it went). The view counts both.
-- The two new columns go at the END of the view: Postgres lets a view grow at
-- the end with create-or-replace, and refuses anything else.
--
-- Idempotent; run by hand in the Supabase SQL editor BEFORE the push.
-- ---------------------------------------------------------------------------

alter table public.email_campaigns
  add column if not exists audience      jsonb,
  add column if not exists scheduled_for timestamptz;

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
  count(*) filter (where unsubscribed_at is not null)   as unsubscribed,
  count(*) filter (where status = 'scheduled')          as scheduled,
  count(*) filter (where status = 'cancelled')          as cancelled
from public.email_campaign_recipients
group by campaign_id;

-- Read-back: expect new_columns = 2 and view_columns = 13.
select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'email_campaigns'
      and column_name in ('audience','scheduled_for')) as new_columns,
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'email_campaign_stats') as view_columns;
