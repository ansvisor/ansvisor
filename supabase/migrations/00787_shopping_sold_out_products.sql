-- ============================================================================
-- 00787: sold-out products AI answers still recommend (#4233)
-- ============================================================================
-- Product Visibility links an AI shopping card to its catalog product
-- (00360), and the catalog keeps each variant's stock, but nothing compared
-- the two.
--
--   * catalog_sources.last_ok_at: when a source was last read in full, kept
--     by a trigger. last_synced_at also moves when a read fails, so it can't
--     date the stock. Null until a read first fails after this: readers take
--     last_synced_at while last_status is 'ok'. So no backfill.
--   * shopping_sold_out_products: the one place the rule lives. Product
--     Visibility and the nightly signals pass both read it.
--
-- Schema and functions only: the column is nullable with no default.

alter table public.catalog_sources
  add column if not exists last_ok_at timestamptz;

comment on column public.catalog_sources.last_ok_at is
  'When the source was last read in full (00787); with last_status ok, last_synced_at says it too.';

create or replace function public.catalog_source_last_ok()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if new.last_status = 'ok' then
    new.last_ok_at := new.last_synced_at;
  elsif old.last_status = 'ok' then
    new.last_ok_at := old.last_synced_at;
  end if;
  return new;
end;
$$;

revoke all on function public.catalog_source_last_ok() from public, anon, authenticated;

drop trigger if exists catalog_sources_last_ok on public.catalog_sources;
create trigger catalog_sources_last_ok
  before update of last_synced_at, last_status on public.catalog_sources
  for each row execute function public.catalog_source_last_ok();

-- The brand's products AI answers showed since p_from that are sold out.
--
-- A product is sold out when every live variant is, as feed-match.ts
-- (variantStock) reads stock: one size in stock, on pre-order or backorder,
-- or with no stock given, keeps it off the list. A card doesn't say which
-- variant it shows, so all of them count.
--
-- `alternatives`: up to three products in stock, with a page, from its
-- narrowest category that has one, those most shown in answers first.
-- `stock_as_of`: when its source was last read in full, else when its
-- variants last changed.
--
-- Returns { shown, total, products }: catalog products on a card, sold-out
-- ones, and up to 100 of those, the most answers first.
create or replace function public.shopping_sold_out_products(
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
    return jsonb_build_object('shown', 0, 'total', 0, 'products', '[]'::jsonb);
  end if;

  return (
    with cards as materialized (
      select c.catalog_product_id as product_id, c.prompt_result_id, c.platform, c.created_at
      from public.prompt_result_shopping_cards c
      join public.catalog_products p
        on p.id = c.catalog_product_id and p.brand_id = p_brand_id and p.removed_at is null
      where c.brand_id = p_brand_id
        and c.matched_brand_role = 'own'
        and c.created_at >= p_from
        and (p_platforms is null or c.platform = any (p_platforms))
        and (p_regions is null or c.region = any (p_regions))
        and (p_chatgpt_regions is null or c.platform <> 'chatgpt-shopping'
             or c.region = any (p_chatgpt_regions))
    ),
    shelf as materialized (
      select k.product_id,
        count(distinct k.prompt_result_id) as answers,
        count(distinct (k.created_at at time zone 'utc')::date) as days,
        array_agg(distinct k.platform order by k.platform) as platforms,
        max(k.created_at) as seen_at
      from cards k
      group by k.product_id
    ),
    sold_out as materialized (
      select s.*, stock.changed_at, stock.url as variant_url
      from shelf s
      cross join lateral (
        select max(v.updated_at) as changed_at, min(v.url) as url,
          bool_and(coalesce(
            lower(regexp_replace(v.availability, '[\s-]+', '_', 'g'))
              in ('out_of_stock', 'outofstock', 'sold_out', 'discontinued'), false)) as gone
        from public.catalog_variants v
        where v.product_id = s.product_id and v.removed_at is null
      ) stock
      where stock.gone
    ),
    listed as materialized (
      select o.*, p.title, coalesce(p.url, o.variant_url) as url, p.source
      from sold_out o
      join public.catalog_products p on p.id = o.product_id
      order by o.answers desc, o.days desc, p.title, p.id
      limit 100
    ),
    categories as materialized (
      select distinct pc.category_id
      from listed l
      join public.catalog_product_categories pc on pc.product_id = l.product_id
    ),
    -- Every live product of those categories, with a page, in stock.
    stocked as materialized (
      select pc.category_id, p.id, p.title, coalesce(p.url, stock.url) as url,
        coalesce(s.answers, 0) as answers
      from categories c
      join public.catalog_product_categories pc on pc.category_id = c.category_id
      join public.catalog_products p on p.id = pc.product_id and p.removed_at is null
      join (
        select v.product_id, min(v.url) as url
        from public.catalog_variants v
        where v.brand_id = p_brand_id
          and v.removed_at is null
          and lower(regexp_replace(v.availability, '[\s-]+', '_', 'g'))
            in ('in_stock', 'instock', 'available', 'limited_availability')
        group by v.product_id
      ) stock on stock.product_id = p.id
      left join shelf s on s.product_id = p.id
      where coalesce(p.url, stock.url) is not null
    ),
    ranked as materialized (
      select k.*,
        count(*) over (partition by k.category_id) as size,
        row_number() over (partition by k.category_id order by k.answers desc, k.title, k.id) as place
      from stocked k
    ),
    asked as (
      select a.product_id, a.prompt_id, a.text, a.answers,
        count(*) over (partition by a.product_id) as prompts,
        row_number() over (partition by a.product_id order by a.answers desc, a.text, a.prompt_id)
          as place
      from (
        select k.product_id, q.id as prompt_id, q.text,
          count(distinct k.prompt_result_id) as answers
        from listed l
        join cards k on k.product_id = l.product_id
        join public.prompt_results r on r.id = k.prompt_result_id
        join public.prompts q on q.id = r.prompt_id
        group by k.product_id, q.id, q.text
      ) a
    )
    select jsonb_build_object(
      'shown', (select count(*) from shelf),
      'total', (select count(*) from sold_out),
      'products', coalesce(
        (
          select jsonb_agg(jsonb_build_object(
            'product_id',   l.product_id,
            'title',        l.title,
            'url',          l.url,
            'answers',      l.answers,
            'days',         l.days,
            'platforms',    l.platforms,
            'seen_at',      l.seen_at,
            'prompts',      coalesce((
              select jsonb_agg(a.text order by a.place)
              from asked a where a.product_id = l.product_id and a.place <= 2), '[]'::jsonb),
            'prompt_count', coalesce((
              select max(a.prompts) from asked a where a.product_id = l.product_id), 0),
            'alternatives', coalesce((
              select jsonb_agg(jsonb_build_object('title', r.title, 'url', r.url) order by r.place)
              from ranked r
              where r.place <= 3
                and r.category_id = (
                  select n.category_id
                  from public.catalog_product_categories pc
                  join ranked n on n.category_id = pc.category_id and n.place = 1
                  where pc.product_id = l.product_id
                  order by n.size, n.category_id
                  limit 1)), '[]'::jsonb),
            'stock_as_of',  coalesce((
              select case when cs.last_status = 'ok' then cs.last_synced_at else cs.last_ok_at end
              from public.catalog_sources cs
              where cs.brand_id = p_brand_id
                and 'src_' || replace(cs.id::text, '-', '') = l.source), l.changed_at))
            order by l.answers desc, l.days desc, l.title, l.product_id)
          from listed l
        ),
        '[]'::jsonb))
  );
end;
$$;

comment on function public.shopping_sold_out_products(uuid, timestamptz, text[], text[], text[]) is
  'Catalog products on an AI shopping card since p_from whose every variant is sold out, with in-stock products of the same category (#4233). Members with brand access and the service role.';

revoke all on function public.shopping_sold_out_products(uuid, timestamptz, text[], text[], text[])
  from public, anon;
grant execute on function public.shopping_sold_out_products(uuid, timestamptz, text[], text[], text[])
  to authenticated, service_role;
