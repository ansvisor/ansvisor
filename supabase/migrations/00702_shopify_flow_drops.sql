-- ============================================================================
-- 00702: Shopify Flow trigger "Product dropped from AI shopping cards" (#3812)
-- ============================================================================
-- The Shopify app sends a Flow trigger when a product of a connected store
-- that was on an AI shopping card in the last 7 days left every shelf it was
-- on (lib/shopify/flow.js, hourly, from prompt_result_shopping_cards). Each
-- drop is sent once:
--
--   * shopify_flow_drops: one row per drop, keyed by the catalog product and
--     the time it was last seen on a card, written before the trigger is
--     sent (a failed send deletes it, so the next hour tries again).
--     `sent_at`: when Shopify took it. Rows go after 30 days. A product that
--     comes back and drops again has a new last-seen time: a new drop.
--
-- The service role's alone. Schema only: one new, empty table, no backfill.

set lock_timeout = '5s';

create table if not exists public.shopify_flow_drops (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.catalog_sources(id) on delete cascade,
  catalog_product_id uuid not null references public.catalog_products(id) on delete cascade,
  last_seen_at timestamptz not null,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (catalog_product_id, last_seen_at)
);

create index if not exists shopify_flow_drops_source_idx
  on public.shopify_flow_drops (source_id);

create index if not exists shopify_flow_drops_created_idx
  on public.shopify_flow_drops (created_at);

alter table public.shopify_flow_drops enable row level security;
revoke all on table public.shopify_flow_drops from public, anon, authenticated;
grant all on table public.shopify_flow_drops to service_role;

comment on table public.shopify_flow_drops is
  'Shopify app (#3812, 00702): a product that dropped from AI shopping cards, sent once as the Flow trigger; kept 30 days. Service role only.';

notify pgrst, 'reload schema';
