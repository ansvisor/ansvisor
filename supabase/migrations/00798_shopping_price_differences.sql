-- ============================================================================
-- 00798: prices in AI answers that differ from the catalog (#4232)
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

set lock_timeout = '5s';

alter table public.catalog_variants
  add column if not exists price_changed_at timestamptz;

comment on column public.catalog_variants.price_changed_at is
  'When price, sale_price or currency last changed (00798). Null: not since updated_at.';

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

-- ─── Countries and currencies ───────────────────────────────────────────────

-- A location or country as a two-letter code: "US-CA" → "US", " de " → "DE",
-- "UK" → "GB". Null for none.
create or replace function public.shopping_country(p_text text)
returns text
language sql
immutable
parallel safe
as $$
  select case c when '' then null when 'UK' then 'GB' else c end
  from (select upper(split_part(btrim(coalesce(p_text, '')), '-', 1)) as c) x
$$;

-- Whether a price in this currency is the country's own money. A bare "$" is
-- stored as USD and a "¥" as JPY wherever the answer was given, so a USD
-- price on a Canadian answer may be Canadian dollars: it can't be trusted.
-- A currency's code starts with its country's; the euro and the countries
-- that use the US dollar as their own are listed. One the list misses is not
-- compared, never compared wrongly.
create or replace function public.shopping_currency_fits(p_currency text, p_country text)
returns boolean
language sql
immutable
parallel safe
as $$
  select coalesce(
    left(p_currency, 2) = p_country
    or (p_currency = 'EUR' and p_country in (
      'AT', 'BE', 'BG', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU',
      'LV', 'MT', 'NL', 'PT', 'SI', 'SK', 'AD', 'MC', 'ME', 'SM', 'VA', 'XK'))
    or (p_currency = 'USD' and p_country in ('EC', 'PR', 'SV')), false)
$$;

revoke all on function public.shopping_country(text) from public, anon;
revoke all on function public.shopping_currency_fits(text, text) from public, anon;
grant execute on function public.shopping_country(text) to authenticated, service_role;
grant execute on function public.shopping_currency_fits(text, text) to authenticated, service_role;

-- ─── The rule ───────────────────────────────────────────────────────────────

-- The brand's products whose latest price in AI answers isn't the catalog's.
--
-- A card counts when it is the brand's own product, matched to a live
-- catalog product by its link, GTIN or listing (one matched by its title may
-- be a lookalike the catalog doesn't have), sends shoppers to the brand's own site and has a price in
-- its country's own currency (an answer with no location is asked from the
-- US). It is compared with the product's live variants in that currency
-- which are sold in that country:
--
--   * a variant with target countries: when they name the card's;
--   * one with none (stores and Merchant Center never say): only in the
--     brand's own country, or, for a currency the brand's own country doesn't
--     use, in the country the currency is named after. A store may ask
--     different prices in two countries that share a currency, and the
--     catalog's one price doesn't say whose it is.
--
-- A card doesn't say which variant it shows, and a feed can carry a sale
-- that hasn't begun or has ended, so a card within 1% of any variant's price
-- or sale price is right. A card answered before one of those prices last
-- changed, or before a variant left the catalog, is skipped.
--
-- Platforms answer at different moments of a run, so the latest card is taken
-- per platform and country; a product is listed when one of those differs,
-- by the newest that does.
--
-- `days`: the days a card differed on a platform and country that still
-- does; one that has since shown the right price adds none. Read over the
-- last p_days days by date (UTC), today's included, so never more than p_days.
--
-- Returns { compared, total, products }: products compared, products that
-- differ, and up to 100 of those, the most days first.
create or replace function public.shopping_price_differences(
  p_brand_id uuid,
  p_days integer default 7,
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
declare
  v_from timestamptz := ((now() at time zone 'utc')::date
    - (least(greatest(coalesce(p_days, 7), 1), 90) - 1))::timestamp at time zone 'utc';
  v_home text;
begin
  if auth.role() is distinct from 'service_role'
    and not public.can_access_brand(p_brand_id) then
    return jsonb_build_object('compared', 0, 'total', 0, 'products', '[]'::jsonb);
  end if;

  select public.shopping_country(b.region) into v_home
  from public.brands b where b.id = p_brand_id;

  return (
    with own_cards as (
      select
        c.id,
        c.prompt_result_id,
        c.catalog_product_id as product_id,
        c.price_amount as amount,
        upper(btrim(c.price_currency)) as currency,
        c.platform,
        c.region,
        coalesce(public.shopping_country(c.region), 'US') as country,
        c.merchant_url,
        c.created_at
      from public.prompt_result_shopping_cards c
      join public.catalog_products p
        on p.id = c.catalog_product_id and p.brand_id = p_brand_id and p.removed_at is null
      where c.brand_id = p_brand_id
        and c.matched_brand_role = 'own'
        and c.catalog_match in ('listing', 'gtin', 'url')
        and c.merchant_kind = 'own'
        and c.price_amount > 0
        and c.created_at >= v_from
        and (p_platforms is null or c.platform = any (p_platforms))
        and (p_regions is null or c.region = any (p_regions))
        and (p_chatgpt_regions is null or c.platform <> 'chatgpt-shopping'
             or c.region = any (p_chatgpt_regions))
    ),
    cards as (
      select k.*,
        -- Where a variant that names no country can be compared.
        case
          when public.shopping_currency_fits(k.currency, v_home) then k.country = v_home
          else left(k.currency, 2) = k.country
        end as home_market
      from own_cards k
      where public.shopping_currency_fits(k.currency, k.country)
    ),
    -- Read per card by its product's index, not for the whole catalog.
    prices as not materialized (
      select
        v.product_id,
        v.currency,
        v.url,
        case when cardinality(v.target_countries) > 0 then (
          select array_agg(public.shopping_country(x)) from unnest(v.target_countries) x
        ) end as countries,
        coalesce(v.price_changed_at, v.updated_at) as changed_at,
        nullif(v.price, 0) as price,
        nullif(v.sale_price, 0) as sale_price,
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
        not near.fits as differs
      from cards k
      cross join lateral (
        select y.amount, y.on_sale, y.url, y.fits, max(y.changed_at) over () as changed_at
        from (
          select x.*, coalesce(
              abs(k.amount - x.price) <= x.price * 0.01
              or abs(k.amount - x.sale_price) <= x.sale_price * 0.01, false) as fits
          from prices x
          where x.product_id = k.product_id
            and x.currency = k.currency
            and case when x.countries is null then k.home_market
                else k.country = any (x.countries) end
        ) y
        order by y.fits desc, abs(y.amount - k.amount), y.amount
        limit 1
      ) near
      where near.changed_at <= k.created_at
        -- A variant that has since left may be the one the card showed.
        and not exists (
          select 1 from public.catalog_variants gone
          where gone.product_id = k.product_id and gone.removed_at > k.created_at)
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
      join latest l
        on l.product_id = j.product_id and l.platform = j.platform and l.country = j.country
      where j.differs and l.differs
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

comment on function public.shopping_price_differences(uuid, integer, text[], text[], text[]) is
  'Products whose latest price on a card to the brand''s own site is over 1% from every price the catalog has for its country, in that country''s currency (#4232). Members with brand access and the service role.';

revoke all on function public.shopping_price_differences(uuid, integer, text[], text[], text[])
  from public, anon;
grant execute on function public.shopping_price_differences(uuid, integer, text[], text[], text[])
  to authenticated, service_role;

notify pgrst, 'reload schema';
