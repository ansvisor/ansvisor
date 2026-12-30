-- The tables the Shelf's catalog rules read, cut to what they use, for
-- shopping-rules.db.test.js. Not the schema: that is supabase/schema.sql.
create role anon; create role authenticated; create role service_role;
create schema auth; create function auth.role() returns text language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),'service_role')$$;
create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
create function public.can_access_brand(uuid) returns boolean language sql stable as $$select false$$;
create table brands(id uuid primary key, region text);
create table prompts(id uuid primary key, text text);
create table prompt_results(id uuid primary key, prompt_id uuid, brand_id uuid);
create table catalog_sources(id uuid primary key default gen_random_uuid(), brand_id uuid, last_synced_at timestamptz, last_status text);
create table prompt_result_shopping_cards(id uuid primary key default gen_random_uuid(), prompt_result_id uuid not null, brand_id uuid not null, position int not null default 0, product_title text, price_amount numeric, price_currency text, merchant_url text, matched_brand_role text default 'own', platform text not null, region text, created_at timestamptz default now(), merchant_kind text, marketplace text, catalog_product_id uuid, catalog_match text);
create table if not exists public.catalog_products (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  source text not null check (source ~ '^[a-z][a-z0-9_]{1,39}$'),
  external_id text not null check (char_length(external_id) between 1 and 300),
  title text not null check (char_length(title) between 1 and 1000),
  description text check (description is null or char_length(description) <= 20000),
  product_brand text check (product_brand is null or char_length(product_brand) <= 300),
  url text check (url is null or (char_length(url) <= 2048 and url ~ '^https?://')),
  product_type text check (product_type is null or char_length(product_type) <= 750),
  content_hash text not null check (content_hash ~ '^[0-9a-f]{40}$'),
  removed_at timestamptz,
  first_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (brand_id, source, external_id)
);

create index if not exists catalog_products_brand_live_idx
  on public.catalog_products (brand_id)
  where removed_at is null;

create table if not exists public.catalog_variants (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  product_id uuid not null references public.catalog_products(id) on delete cascade,
  source text not null check (source ~ '^[a-z][a-z0-9_]{1,39}$'),
  external_id text not null check (char_length(external_id) between 1 and 300),
  title text check (title is null or char_length(title) <= 1000),
  sku text check (sku is null or char_length(sku) <= 300),
  gtin text check (gtin is null or char_length(gtin) <= 50),
  mpn text check (mpn is null or char_length(mpn) <= 300),
  marketplace_item_id text check (marketplace_item_id is null or char_length(marketplace_item_id) <= 300),
  url text check (url is null or (char_length(url) <= 2048 and url ~ '^https?://')),
  price numeric(14, 2) check (price is null or price >= 0),
  sale_price numeric(14, 2) check (sale_price is null or sale_price >= 0),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  availability text check (availability is null or char_length(availability) <= 50),
  condition text check (condition is null or char_length(condition) <= 50),
  attributes jsonb not null default '{}'::jsonb
    check (jsonb_typeof(attributes) = 'object' and octet_length(attributes::text) <= 4096),
  content_hash text not null check (content_hash ~ '^[0-9a-f]{40}$'),
  removed_at timestamptz,
  first_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (brand_id, source, external_id)
);

create index if not exists catalog_variants_product_idx on public.catalog_variants (product_id);
create index if not exists catalog_variants_brand_gtin_idx
  on public.catalog_variants (brand_id, gtin)
  where gtin is not null;

create table if not exists public.catalog_categories (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 750),
  created_at timestamptz not null default now(),
  unique (brand_id, name)
);

create table if not exists public.catalog_product_categories (
  brand_id uuid not null references public.brands(id) on delete cascade,
  product_id uuid not null references public.catalog_products(id) on delete cascade,
  category_id uuid not null references public.catalog_categories(id) on delete cascade,
  primary key (product_id, category_id)
);

create index if not exists catalog_product_categories_category_idx
  on public.catalog_product_categories (category_id);

alter table catalog_variants add column target_countries text[];
