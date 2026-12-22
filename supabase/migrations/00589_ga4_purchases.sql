-- ============================================================================
-- 00589: GA4's purchase event, once per workspace
-- ============================================================================
-- The cloud app sends Google Analytics 4 a `purchase` for a workspace's first
-- paid Stripe invoice (web/src/lib/ga4/purchase.ts), so Google Ads learns
-- which ad click became a customer. A row here is the claim, written before
-- the event is sent: one per workspace (its first paid invoice), and one per
-- invoice, so a webhook Stripe delivers again never sends it twice.
--
-- Schema only: a new, empty table. Read and written by the server's service
-- role only (row-level security on, no policies).

create table if not exists public.ga4_purchases (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  invoice_id text not null unique,
  created_at timestamptz not null default now()
);

alter table public.ga4_purchases enable row level security;

comment on table public.ga4_purchases is
  'GA4 purchase events sent: one per workspace (its first paid Stripe invoice). Service role only.';
