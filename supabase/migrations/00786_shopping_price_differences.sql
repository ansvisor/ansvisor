-- ============================================================================
-- 00786: prices in AI answers that differ from the catalog (#4232)
-- ============================================================================
-- Product Visibility links an AI shopping card to its catalog product
-- (00360), but never compared the brand's own card with its own price.
--
--   * catalog_variants.price_changed_at: when a variant's price, sale price
--     or currency last changed, kept by a trigger. A card shown before then
--     is not compared: the price it showed may have been right. Null until
--     the row is next written; readers take updated_at then, since nothing
--     on the row, its price included, changed after it. So no backfill.
--   * shopping_price_differences: the one place the rule lives. Product
--     Visibility and the nightly signals pass both read it.
--
-- Schema and functions only: the column is nullable with no default.

alter table public.catalog_variants
  add column if not exists price_changed_at timestamptz;

comment on column public.catalog_variants.price_changed_at is
  'When price, sale_price or currency last changed (00786). Null: not since updated_at.';

create or replace function public.catalog_variant_price_changed()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if new.price is distinct from old.price
    or new.sale_price is distinct from old.sale_price
    or new.currency is distinct from old.currency then
    new.price_changed_at := now();
  else
    -- Another column changed: the price has stood since the row's last write.
    new.price_changed_at := coalesce(old.price_changed_at, old.updated_at);
  end if;
  return new;
end;
$$;

revoke all on function public.catalog_variant_price_changed() from public, anon, authenticated;

drop trigger if exists catalog_variants_price_changed on public.catalog_variants;
create trigger catalog_variants_price_changed
  before update on public.catalog_variants
  for each row execute function public.catalog_variant_price_changed();

-- The brand's products whose latest price in AI answers isn't the catalog's.
--
-- A card counts when it is the brand's own product, matched to a live
-- catalog product, and sends shoppers to the brand's own site. It is compared
-- with the product's live variants in the same currency, sold in the card's
-- country (a variant that names no country is sold in all). A variant's price
-- is its sale price when one is under the price. A card doesn't say which
-- variant it shows, so one at any of their prices, within 1%, is right. One
-- answered before any of those prices last changed is skipped.
--
-- Platforms answer at different moments of a run, so the latest card is taken
-- per platform and country; a product is listed when one of those differs,
-- by the newest that does. `days`: the days a card differed since p_from.
--
-- Returns { compared, total, products }: products compared, products that
-- differ, and up to 100 of those, the most days first.
create or replace function public.shopping_price_differences(
  p_brand_id uuid,
  p_from timestamptz,
  p_platforms text[] default null,
  p_regions text[] default null,
  p_chatgpt_regions text[] default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set plan_cache_mode to 'force_custom_plan'
as $$
begin
  if auth.role() is distinct from 'service_role'
    and not public.can_access_brand(p_brand_id) then
    return jsonb_build_object('compared', 0, 'total', 0, 'products', '[]'::jsonb);
  end if;

  return (
    with cards as (
      select
        c.id,
        c.prompt_result_id,
        c.catalog_product_id as product_id,
        c.price_amount as amount,
        upper(btrim(c.price_currency)) as currency,
        c.platform,
        c.region,
        upper(split_part(coalesce(c.region, ''), '-', 1)) as country,
        c.merchant_url,
        c.created_at
      from public.prompt_result_shopping_cards c
      join public.catalog_products p
        on p.id = c.catalog_product_id and p.brand_id = p_brand_id and p.removed_at is null
      where c.brand_id = p_brand_id
        and c.matched_brand_role = 'own'
        and c.merchant_kind = 'own'
        and c.price_amount > 0
        and nullif(btrim(c.price_currency), '') is not null
        and c.created_at >= p_from
        and (p_platforms is null or c.platform = any (p_platforms))
        and (p_regions is null or c.region = any (p_regions))
        and (p_chatgpt_regions is null or c.platform <> 'chatgpt-shopping'
             or c.region = any (p_chatgpt_regions))
    ),
    -- Read per card by its product's index, not for the whole catalog.
    prices as not materialized (
      select
        v.product_id,
        v.currency,
        v.target_countries,
        v.url,
        coalesce(v.price_changed_at, v.updated_at) as changed_at,
        case
          when v.sale_price > 0 and (coalesce(v.price, 0) <= 0 or v.sale_price < v.price)
            then v.sale_price
          else v.price
        end as amount,
        coalesce(v.sale_price > 0 and v.sale_price < v.price, false) as on_sale
      from public.catalog_variants v
      where v.brand_id = p_brand_id
        and v.removed_at is null
        and v.currency is not null
        and (v.price > 0 or v.sale_price > 0)
    ),
    judged as (
      select k.*, near.amount as catalog_amount, near.on_sale, near.url as variant_url,
        abs(k.amount - near.amount) > near.amount * 0.01 as differs
      from cards k
      cross join lateral (
        select x.amount, x.on_sale, x.url, max(x.changed_at) over () as changed_at
        from prices x
        where x.product_id = k.product_id
          and x.currency = k.currency
          and (x.target_countries is null or cardinality(x.target_countries) = 0
               or k.country = '' or k.country = any (x.target_countries))
        order by abs(x.amount - k.amount), x.amount
        limit 1
      ) near
      where near.changed_at <= k.created_at
    ),
    latest as (
      select distinct on (j.product_id, j.platform, j.country) j.*
      from judged j
      -- One answer with two cards of a product: the right one speaks for it.
      order by j.product_id, j.platform, j.country, j.created_at desc, j.differs, j.id
    ),
    differing_days as (
      select j.product_id, count(distinct (j.created_at at time zone 'utc')::date) as days
      from judged j
      where j.differs
      group by j.product_id
    ),
    listed as (
      select distinct on (l.product_id) l.*, n.days
      from latest l
      join differing_days n on n.product_id = l.product_id
      where l.differs
      order by l.product_id, l.created_at desc, l.id
    ),
    shown as (
      select l.*, p.title, coalesce(p.url, l.variant_url, l.merchant_url) as url
      from listed l
      join public.catalog_products p on p.id = l.product_id
      order by l.days desc, abs(l.amount - l.catalog_amount) / l.catalog_amount desc, p.title, p.id
      limit 100
    )
    select jsonb_build_object(
      'compared', (select count(distinct product_id) from judged),
      'total', (select count(*) from listed),
      'products', coalesce(
        (
          select jsonb_agg(jsonb_build_object(
            'product_id',     s.product_id,
            'title',          s.title,
            'url',            s.url,
            'answer_price',   s.amount,
            'catalog_price',  s.catalog_amount,
            'on_sale',        s.on_sale,
            'currency',       s.currency,
            'platform',       s.platform,
            'region',         s.region,
            'result_id',      s.prompt_result_id,
            'seen_at',        s.created_at,
            'days',           s.days)
            order by s.days desc,
              abs(s.amount - s.catalog_amount) / s.catalog_amount desc, s.title, s.product_id)
          from shown s
        ),
        '[]'::jsonb))
  );
end;
$$;

comment on function public.shopping_price_differences(uuid, timestamptz, text[], text[], text[]) is
  'Products whose latest price on a card to the brand''s own site differs from the catalog''s by over 1%, same currency and country (#4232). Members with brand access and the service role.';

revoke all on function public.shopping_price_differences(uuid, timestamptz, text[], text[], text[])
  from public, anon;
grant execute on function public.shopping_price_differences(uuid, timestamptz, text[], text[], text[])
  to authenticated, service_role;
