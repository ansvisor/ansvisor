-- Price tiers for shopping prompt suggestions.
--
-- catalog_suggestion_categories (00371) gave each category one price, the
-- 75th percentile, so a wide category (phones from 8,000 to 120,000) got one
-- budget question. It now also returns the 25th, 50th and 90th percentile,
-- from which the server picks two to four round budgets a shopper names
-- ("best phones under 50,000 TL", "under 100,000 TL").
--
-- The new columns come after the old ones, so a server still on the old
-- read keeps working. The return type changes, so the function is dropped
-- and created again in one transaction. Function only: no table changes.

drop function if exists public.catalog_suggestion_categories(uuid, integer, integer);

create or replace function public.catalog_suggestion_categories(
  p_brand_id uuid,
  p_limit integer default 8,
  p_min_products integer default 2
)
returns table (
  category text,
  products integer,
  price_low numeric,
  price_high numeric,
  price_p75 numeric,
  currency text,
  price_p25 numeric,
  price_p50 numeric,
  price_p90 numeric
)
language sql
stable
set search_path = public
as $$
  with live as (
    select pc.category_id, pc.product_id
    from public.catalog_product_categories pc
    join public.catalog_products p
      on p.id = pc.product_id and p.brand_id = p_brand_id and p.removed_at is null
    where pc.brand_id = p_brand_id
  ),
  priced as (
    select distinct on (v.product_id)
           v.product_id,
           coalesce(v.sale_price, v.price) as amount,
           v.currency
    from public.catalog_variants v
    where v.brand_id = p_brand_id
      and v.removed_at is null
      and v.product_id in (select l.product_id from live l)
      and coalesce(v.sale_price, v.price) > 0
    order by v.product_id, coalesce(v.sale_price, v.price), v.id
  ),
  counted as (
    select c.name as name,
           count(*)::integer as product_count,
           count(distinct coalesce(pr.currency, '')) filter (where pr.product_id is not null)
             as currencies,
           max(pr.currency) as one_currency,
           min(pr.amount) as low,
           max(pr.amount) as high,
           percentile_disc(0.75) within group (order by pr.amount) as p75,
           percentile_disc(0.25) within group (order by pr.amount) as p25,
           percentile_disc(0.5) within group (order by pr.amount) as p50,
           percentile_disc(0.9) within group (order by pr.amount) as p90
    from public.catalog_categories c
    join live l on l.category_id = c.id
    left join priced pr on pr.product_id = l.product_id
    where c.brand_id = p_brand_id
    group by c.id, c.name
    having count(*) >= p_min_products
  )
  select k.name,
         k.product_count,
         case when k.currencies = 1 and k.one_currency is not null then k.low end,
         case when k.currencies = 1 and k.one_currency is not null then k.high end,
         case when k.currencies = 1 and k.one_currency is not null then k.p75 end,
         case when k.currencies = 1 then k.one_currency end,
         case when k.currencies = 1 and k.one_currency is not null then k.p25 end,
         case when k.currencies = 1 and k.one_currency is not null then k.p50 end,
         case when k.currencies = 1 and k.one_currency is not null then k.p90 end
  from counted k
  order by k.product_count desc, k.name
  limit greatest(p_limit, 0)
$$;

revoke all on function public.catalog_suggestion_categories(uuid, integer, integer)
  from public, anon, authenticated;
grant execute on function public.catalog_suggestion_categories(uuid, integer, integer)
  to service_role;

comment on function public.catalog_suggestion_categories(uuid, integer, integer) is
  'Shopping prompt suggestions (ECOM-003, 00371; percentiles for price tiers, 00628): a brand''s catalog categories with the most live products (p_min_products at least, p_limit of them), each with the lowest, highest and 25th, 50th, 75th and 90th-percentile price of its products (a product''s lowest live variant price, sale price first) when they share one currency. Service role only.';

notify pgrst, 'reload schema';
