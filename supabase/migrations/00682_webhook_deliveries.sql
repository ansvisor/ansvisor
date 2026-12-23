-- ============================================================================
-- 00682: Webhook delivery history (#3468)
-- ============================================================================
-- Content › Webhook Settings › Delivery history lists a brand's last webhook
-- sends (daily_pulse.created, tracking_run.completed, action_task.sent,
-- opportunity.sent): the event, the HTTP status or the error, how long it
-- took, the body sent and the start of the answer. An admin or a manager can
-- resend one: the API posts the stored body again to the saved webhook.
-- content_draft.sent keeps its own records (content_draft_deliveries), and
-- webhook.test is never recorded.
--
--   - webhook_deliveries: one row per send. The body is kept as sent (text,
--     so a resend posts the same bytes); a body over 512 KB is not kept and
--     can't be resent. The secret is never stored: a resend sends the saved
--     webhook's current one. Only the address's host is kept.
--     redelivery_of names the first send a resend repeats, so every resend
--     of one event carries the same X-Ansvisor-Delivery id.
--   - record_webhook_delivery(): the API's one write. It inserts the row,
--     with the brand's organization, and trims the brand's history to the
--     last 200 sends and 30 days, so it never grows without bound and no
--     sweep is needed.
--
-- A new table and a function: schema only, applies in seconds. Members read
-- through RLS, as webhook_configs (00198); only the API (service role) writes.

create table if not exists public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  brand_id uuid not null references public.brands(id) on delete cascade,
  webhook_config_id uuid references public.webhook_configs(id) on delete set null,
  event text not null check (char_length(event) <= 64),
  url_host text check (url_host is null or char_length(url_host) <= 255),
  status_code smallint check (status_code is null or status_code between 100 and 599),
  error text check (error is null or char_length(error) <= 500),
  duration_ms integer check (duration_ms is null or duration_ms >= 0),
  payload text check (payload is null or octet_length(payload) <= 524288),
  response_excerpt text check (response_excerpt is null or char_length(response_excerpt) <= 2000),
  redelivery_of uuid references public.webhook_deliveries(id) on delete set null,
  requested_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists webhook_deliveries_brand_created_idx
  on public.webhook_deliveries (brand_id, created_at desc);

-- The foreign keys' own lookups when a send, a person or a webhook goes.
create index if not exists webhook_deliveries_redelivery_of_idx
  on public.webhook_deliveries (redelivery_of)
  where redelivery_of is not null;

comment on table public.webhook_deliveries is
  'Webhook sends per brand (#3468): last 200 and 30 days, trimmed by record_webhook_delivery().';

alter table public.webhook_deliveries enable row level security;
revoke all on table public.webhook_deliveries from anon, authenticated;
grant select on table public.webhook_deliveries to authenticated;
grant all on table public.webhook_deliveries to service_role;

drop policy if exists "webhook_deliveries: member select" on public.webhook_deliveries;
create policy "webhook_deliveries: member select"
  on public.webhook_deliveries
  for select
  to authenticated
  using (
    brand_id in (
      select b.id from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
    )
  );

create or replace function public.record_webhook_delivery(
  p_id uuid,
  p_brand_id uuid,
  p_webhook_config_id uuid,
  p_event text,
  p_url_host text,
  p_status_code integer,
  p_error text,
  p_duration_ms integer,
  p_payload text,
  p_response_excerpt text,
  p_redelivery_of uuid default null,
  p_requested_by uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.webhook_deliveries (
    id, organization_id, brand_id, webhook_config_id, event, url_host,
    status_code, error, duration_ms, payload, response_excerpt,
    redelivery_of, requested_by
  )
  select
    p_id, b.organization_id, b.id, p_webhook_config_id, left(p_event, 64), left(p_url_host, 255),
    p_status_code, left(p_error, 500), p_duration_ms,
    case when octet_length(p_payload) <= 524288 then p_payload end,
    left(p_response_excerpt, 2000), p_redelivery_of, p_requested_by
  from public.brands b
  where b.id = p_brand_id;

  -- Keep the brand's last 200 sends of the last 30 days. Uses the
  -- (brand_id, created_at desc) index; at most a few rows go each time.
  delete from public.webhook_deliveries d
  where d.brand_id = p_brand_id
    and (
      d.created_at < now() - interval '30 days'
      or d.id in (
        select k.id from public.webhook_deliveries k
        where k.brand_id = p_brand_id
        order by k.created_at desc, k.id desc
        offset 200
      )
    );

  return p_id;
end;
$$;

revoke all on function public.record_webhook_delivery(
  uuid, uuid, uuid, text, text, integer, text, integer, text, text, uuid, uuid
) from public, anon, authenticated;
grant execute on function public.record_webhook_delivery(
  uuid, uuid, uuid, text, text, integer, text, integer, text, text, uuid, uuid
) to service_role;
