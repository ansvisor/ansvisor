-- ============================================================================
-- 00706: the countries a feed says a product is sold in
-- ============================================================================
-- OpenAI's product feed schema requires `target_countries` on every product:
-- the countries it is sold in. The catalog now keeps what a feed says, as it
-- is written there ("UK" and "us" included), so Product Visibility can show
-- which products miss a country and which codes are wrong (#3856).
--
-- null: the feed names none, it hasn't been read since this change, or the
-- product comes from a store or Merchant Center, which give no such list.
-- The source's last_counts.countriesRead says which: true once a read looked
-- for them. A country is never filled in from a currency or a language.
--
-- Schema only: a nullable column with no default, so no row is rewritten.
-- The next read of a feed fills it.

alter table public.catalog_variants
  add column if not exists target_countries text[];

comment on column public.catalog_variants.target_countries is
  'Countries the feed says the item is sold in (target_countries), as written there; null when it names none or was not read for them.';
