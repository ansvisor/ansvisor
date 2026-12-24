-- ============================================================================
-- 00697: Shopify app install over OAuth, catalog sync and its webhooks (#1266)
-- ============================================================================
-- A Shopify store connects to a brand as a catalog source of kind 'shopify'
-- (00282), its account the shop's myshopify.com domain. The store's grant is
-- kept like every store's sign-in, in catalog_source_credentials. This adds:
--
--   * shopify_installs: one row a shop that installed the app. `source_id` is
--     the catalog source it feeds; null while an App Store install waits to
--     be connected to a brand, when `secret` holds its grant, encrypted by the
--     API (AES-256-GCM under CONNECTOR_CREDENTIALS_KEY, bound to the install's
--     id). `claim_hash` / `claim_expires_at`: the one-time link that connects a
--     waiting install (sha-256 of it, 30 minutes). `uninstalled_at`: when the
--     app/uninstalled webhook came. A shop is connected to one brand only.
--   * shopify_oauth_states: the OAuth `state` of an install started in
--     Ansvisor (sha-256 of it), bound to the person, workspace, brand and shop,
--     used once within 10 minutes.
--   * catalog_sources.sync_requested_at: a product webhook asks for the
--     source to be read again; the sweep reads it within minutes.
--   * catalog_sources.last_status 'disconnected': the app was removed from the
--     store, so its grant is gone and syncs stop.
--
-- Both tables are the service role's alone. Schema only: no backfill.

create table if not exists public.shopify_installs (
  id uuid primary key default gen_random_uuid(),
  shop text not null unique
    check (char_length(shop) <= 255 and shop ~ '^[a-z0-9][a-z0-9-]*\.myshopify\.com$'),
  source_id uuid unique references public.catalog_sources(id) on delete set null,
  secret text check (secret is null or char_length(secret) between 1 and 16384),
  scopes text not null default '' check (char_length(scopes) <= 1000),
  claim_hash text check (claim_hash is null or claim_hash ~ '^[0-9a-f]{64}$'),
  claim_expires_at timestamptz,
  installed_at timestamptz not null default now(),
  uninstalled_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists shopify_installs_claim_idx
  on public.shopify_installs (claim_hash)
  where claim_hash is not null;

alter table public.shopify_installs enable row level security;
revoke all on table public.shopify_installs from public, anon, authenticated;
grant all on table public.shopify_installs to service_role;

comment on table public.shopify_installs is
  'Shopify app (#1266, 00697): a shop that installed the app, the catalog source it feeds, or its encrypted grant while it waits for a brand. Service role only.';

create table if not exists public.shopify_oauth_states (
  state_hash text primary key check (state_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references public.profiles(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  brand_id uuid not null references public.brands(id) on delete cascade,
  shop text not null
    check (char_length(shop) <= 255 and shop ~ '^[a-z0-9][a-z0-9-]*\.myshopify\.com$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists shopify_oauth_states_expires_idx
  on public.shopify_oauth_states (expires_at);

alter table public.shopify_oauth_states enable row level security;
revoke all on table public.shopify_oauth_states from public, anon, authenticated;
grant all on table public.shopify_oauth_states to service_role;

comment on table public.shopify_oauth_states is
  'Shopify app (#1266, 00697): an OAuth state started in Ansvisor (sha-256), bound to person, workspace, brand and shop; used once within 10 minutes. Service role only.';

alter table public.catalog_sources
  add column if not exists sync_requested_at timestamptz;

comment on column public.catalog_sources.sync_requested_at is
  'Shopify app (00697): a product webhook asked for the source to be read again; cleared when a read starts.';

alter table public.catalog_sources drop constraint if exists catalog_sources_last_status_check;
alter table public.catalog_sources
  add constraint catalog_sources_last_status_check check (
    last_status is null
    or last_status in ('ok', 'failed', 'format_error', 'auth_failed', 'disconnected')
  );

notify pgrst, 'reload schema';
