-- ============================================================================
-- 00806: best-selling products and whether AI shows them (#4262)
-- ============================================================================
-- Product Visibility's Products table knows what AI shows (the cards matched
-- to the catalog, 00360) and what AI visits sell (00361), not which of the
-- store's own best sellers AI never shows. shopping_best_sellers answers, for
-- the last p_days UTC days, today's included:
--
--   * the catalog's p_limit products that sold the most units, whatever
--     brought the buyer;
--   * from one source only, never two added up, since a sale can be in both.
--     The first of these with a sale matched to the catalog:
--       1. store: orders of the brand's own store (00384). Every order, with
--          its product's own id and currency;
--       2. analytics: Google Analytics' item sales (ga_item_stats), matched
--          by catalog_item_matches (00493). The whole site, less the buyers
--          Analytics doesn't see;
--       3. marketplace: orders of a marketplace the brand sells on. Whole,
--          but that marketplace's only.
--     Orders count only when they were read to within the last 3 days: a
--     first sync reads the oldest first, and would show half a month;
--   * `unmatched`: the source's sold products the catalog doesn't have. They
--     are counted, never listed as unsold;
--   * of those best sellers, the ones no AI answer showed on a product card
--     in the same days, on any platform or in any region. A store and a feed
--     can hold one product twice, so a card of a product with the same title
--     or GTIN counts as its own;
--   * the ones sold out in every variant (catalog_sold_out, 00799) are
--     counted, not listed. Removed products are neither.
--
-- `prompts`, only when a product is listed: the brand's active prompts and
-- those answered in these days, for the page to tell which ask about a
-- product's category (web/src/lib/shopping/best-sellers.ts).
--
-- Function only: nothing is stored or filled, so it applies in seconds.

set lock_timeout = '5s';

create or replace function public.shopping_best_sellers(
  p_brand_id uuid,
  p_days integer default 30,
  p_limit integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set plan_cache_mode to 'force_custom_plan'
as $$
declare
  v_day date := (now() at time zone 'utc')::date
    - (least(greatest(coalesce(p_days, 30), 1), 90) - 1);
  v_from timestamptz := v_day::timestamp at time zone 'utc';
  v_result jsonb;
begin
  if auth.role() is distinct from 'service_role'
    and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  with order_sources as (
    select 'src_' || replace(s.id::text, '-', '') as source,
      case when s.kind in ('trendyol', 'hepsiburada', 'n11') then 'marketplace' else 'store' end
        as origin
    from public.catalog_sources s
    where s.brand_id = p_brand_id
      and s.last_orders_synced_at >= now() - interval '3 days'
  ),
  order_lines as materialized (
    select s.origin, o.source, i.external_product_id as item, i.external_variation_id as variation,
      o.currency, sum(i.quantity) as units, sum(i.revenue) as revenue
    from order_sources s
    join public.catalog_orders o on o.brand_id = p_brand_id and o.source = s.source
    join public.catalog_order_items i on i.order_id = o.id
    where o.placed_at >= v_from
      -- Not sold: cancelled, unpaid, returned, or a package split into others.
      and lower(regexp_replace(o.status, '[^[:alpha:]]+', '', 'g')) not in (
        'cancelled', 'canceled', 'failed', 'pending', 'refunded', 'returned', 'undelivered',
        'unsupplied', 'unpacked', 'trash', 'draft', 'autodraft', 'checkoutdraft')
    group by 1, 2, 3, 4, 5
  ),
  -- What an order line can name a product by: its id, a variant's, a SKU.
  keys as materialized (
    select p.source, p.external_id as key, p.id as product_id, 1 as rank
    from public.catalog_products p
    where p.brand_id = p_brand_id and exists (select 1 from order_lines)
    union all
    select v.source, v.external_id, v.product_id, 2
    from public.catalog_variants v
    where v.brand_id = p_brand_id and exists (select 1 from order_lines)
    union all
    select v.source, v.sku, v.product_id, 3
    from public.catalog_variants v
    where v.brand_id = p_brand_id and v.sku is not null and exists (select 1 from order_lines)
  ),
  order_items as (
    select distinct l.source, l.item, l.variation from order_lines l
  ),
  order_matches as materialized (
    select distinct on (f.source, f.item, f.variation) f.source, f.item, f.variation, f.product_id
    from (
      select i.source, i.item, i.variation, k.product_id, k.rank
      from order_items i
      join keys k on k.source = i.source and k.key = i.item and k.rank < 3
      union all
      select i.source, i.item, i.variation, k.product_id, k.rank
      from order_items i
      join keys k on k.source = i.source and k.key = i.variation and k.rank > 1
    ) f
    order by f.source, f.item, f.variation, f.rank, f.product_id
  ),
  sales as materialized (
    select l.origin, l.source || ':' || l.item as item, m.product_id, l.currency, l.units, l.revenue
    from order_lines l
    left join order_matches m
      on m.source = l.source and m.item = l.item and m.variation is not distinct from l.variation
    union all
    select 'analytics', coalesce(nullif(g.item_name, ''), g.item_id), m.product_id, b.ga_currency,
      sum(g.items_purchased), sum(g.item_revenue)::numeric
    from public.ga_item_stats g
    join public.brands b on b.id = g.brand_id
    left join public.catalog_item_matches m
      on m.brand_id = g.brand_id and m.item_id = g.item_id and m.item_name = g.item_name
    where g.brand_id = p_brand_id
      and g.date >= v_day
      and g.items_purchased > 0
    group by 2, 3, 4
  ),
  chosen as materialized (
    select s.origin
    from sales s
    left join public.catalog_products p on p.id = s.product_id and p.removed_at is null
    group by s.origin
    order by count(p.id) = 0,
      case s.origin when 'store' then 1 when 'analytics' then 2 else 3 end
    limit 1
  ),
  by_currency as (
    select s.product_id, s.currency, sum(s.units) as units, sum(s.revenue) as revenue
    from sales s
    join chosen c on c.origin = s.origin
    where s.product_id is not null
    group by 1, 2
  ),
  -- A product's revenue is in the currency most of its units sold in.
  sold as (
    select distinct on (b.product_id) b.product_id, b.currency, b.revenue,
      sum(b.units) over (partition by b.product_id) as units
    from by_currency b
    order by b.product_id, b.units desc, b.currency
  ),
  best as materialized (
    select p.id, p.title, p.url, s.units, nullif(s.revenue, 0) as revenue, s.currency
    from sold s
    join public.catalog_products p on p.id = s.product_id and p.removed_at is null
    order by s.units desc, s.revenue desc, p.id
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
  ),
  shown as materialized (
    select distinct c.catalog_product_id as id
    from public.prompt_result_shopping_cards c
    where c.brand_id = p_brand_id
      and c.catalog_product_id is not null
      and c.created_at >= v_from
  ),
  shown_names as materialized (
    select distinct btrim(regexp_replace(lower(p.title), '[^[:alnum:]]+', ' ', 'g')) as name
    from shown s
    join public.catalog_products p on p.id = s.id
  ),
  shown_gtins as materialized (
    select distinct ltrim(btrim(v.gtin), '0') as gtin
    from shown s
    join public.catalog_variants v on v.product_id = s.id
    where ltrim(btrim(v.gtin), '0') <> ''
  ),
  stock as materialized (
    select v.product_id, min(v.url) as url,
      bool_and(public.catalog_sold_out(v.availability)) as sold_out,
      bool_or(lower(regexp_replace(v.availability, '[\s-]+', '_', 'g'))
        in ('in_stock', 'instock', 'available')) as in_stock,
      bool_or(lower(regexp_replace(v.availability, '[\s-]+', '_', 'g'))
        = 'limited_availability') as low,
      bool_or(ltrim(btrim(v.gtin), '0') in (select g.gtin from shown_gtins g)) as shown
    from best b
    join public.catalog_variants v on v.product_id = b.id and v.removed_at is null
    group by v.product_id
  ),
  never as materialized (
    select b.*, coalesce(b.url, k.url) as page, coalesce(k.sold_out, false) as sold_out,
      case when k.in_stock then 'in_stock' when k.low then 'low' end as stock
    from best b
    left join stock k on k.product_id = b.id
    where not coalesce(k.shown, false)
      and not exists (select 1 from shown s where s.id = b.id)
      and not exists (
        select 1 from shown_names n
        where n.name <> ''
          and n.name = btrim(regexp_replace(lower(b.title), '[^[:alnum:]]+', ' ', 'g')))
  ),
  answered as (
    select distinct d.prompt_id
    from public.mentions_prompt_daily d
    where d.brand_id = p_brand_id
      and d.day >= v_day
      and d.answer_count > 0
      and exists (select 1 from never n where not n.sold_out)
  )
  select jsonb_build_object(
    'source', (select c.origin from chosen c),
    'best', (select count(*) from best),
    'sold_out', (select count(*) from never n where n.sold_out),
    'unmatched', (
      select count(distinct s.item)
      from sales s
      join chosen c on c.origin = s.origin
      where s.product_id is null),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object(
        'product_id', n.id,
        'title', n.title,
        'url', n.page,
        'image', (
          select i.url from public.catalog_images i
          where i.product_id = n.id
          order by i.position, i.id
          limit 1),
        'units', n.units,
        'revenue', n.revenue,
        'currency', n.currency,
        'stock', n.stock,
        'categories', coalesce((
          select jsonb_agg(c.name order by c.name)
          from public.catalog_product_categories pc
          join public.catalog_categories c on c.id = pc.category_id
          where pc.product_id = n.id), '[]'::jsonb))
        order by n.units desc, n.revenue desc nulls last, n.id)
      from never n
      where not n.sold_out), '[]'::jsonb),
    'prompts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'text', q.text,
        'answered', a.prompt_id is not null,
        'source_data', q.source_data))
      from public.prompts q
      join public.prompt_sets ps on ps.id = q.prompt_set_id and ps.brand_id = p_brand_id
      left join answered a on a.prompt_id = q.id
      where (q.is_active or a.prompt_id is not null)
        and exists (select 1 from never n where not n.sold_out)), '[]'::jsonb))
  into v_result;

  return v_result;
end;
$$;

comment on function public.shopping_best_sellers(uuid, integer, integer) is
  'The catalog''s best sellers no AI answer showed on a product card in the same days (#4262), from one sales source: store orders, Google Analytics items or marketplace orders. Members with brand access and the service role.';

revoke all on function public.shopping_best_sellers(uuid, integer, integer) from public, anon;
grant execute on function public.shopping_best_sellers(uuid, integer, integer)
  to authenticated, service_role;

notify pgrst, 'reload schema';
