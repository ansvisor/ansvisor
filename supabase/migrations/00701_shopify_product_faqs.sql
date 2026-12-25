-- ============================================================================
-- 00701: Shopify theme embed, product FAQ (#3811)
-- ============================================================================
-- The Shopify app's theme extension (integrations/shopify-app) adds Product
-- structured data and a FAQ to a store's product pages. The questions and
-- answers are drafted by Ansvisor and approved by a person; only approved
-- ones reach the store, as an app-owned metafield the extension reads. The
-- app never writes the products themselves (no write_products scope).
--
--   * shopify_product_faqs: one question and its answer for a catalog
--     product of a Shopify source. `status` 'draft' (written by Ansvisor or
--     a person, not on the store) or 'approved' (on the store). `position`
--     orders a product's questions. A product removed from the catalog takes
--     its questions with it (on delete cascade), as does its brand.
--
-- Members read their brands' rows; only the server writes (service role).
-- Schema only: a new, empty table.

create table if not exists public.shopify_product_faqs (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  product_id uuid not null references public.catalog_products(id) on delete cascade,
  question text not null check (char_length(question) between 1 and 300),
  answer text not null check (char_length(answer) between 1 and 1000),
  status text not null default 'draft' check (status in ('draft', 'approved')),
  position smallint not null default 0 check (position between 0 and 99),
  created_by uuid references public.profiles(id) on delete set null,
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists shopify_product_faqs_product_idx
  on public.shopify_product_faqs (product_id, position);
create index if not exists shopify_product_faqs_brand_idx
  on public.shopify_product_faqs (brand_id);

alter table public.shopify_product_faqs enable row level security;
revoke all on table public.shopify_product_faqs from anon, authenticated;
grant select on table public.shopify_product_faqs to authenticated;
grant all on table public.shopify_product_faqs to service_role;

drop policy if exists "shopify_product_faqs: member select" on public.shopify_product_faqs;
create policy "shopify_product_faqs: member select"
  on public.shopify_product_faqs
  for select
  using (
    brand_id in (
      select b.id from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
    )
  );

comment on table public.shopify_product_faqs is
  'Shopify theme embed (#3811, 00701): a product FAQ question and answer, drafted by Ansvisor, approved by a person; approved ones are written to the store as an app-owned metafield. Server writes, members read.';

notify pgrst, 'reload schema';
