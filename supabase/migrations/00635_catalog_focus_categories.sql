-- Focus categories and a rotation for catalog prompt suggestions (scale PR 24).
--
-- catalog_suggestion_categories (00371, 00628) offers the model a brand's 8
-- largest categories on every refresh, so in a catalog of 1,000+ categories
-- the same 8 come back and the rest never get a turn. Now:
--
--   * brand_catalog_focus: the categories a person put first (focus), the
--     order the rest take turns in (best-selling or largest), and where the
--     turn is (rotation_cursor, rotation_round; focus_cursor when there are
--     more focus categories than one refresh offers). No row: no focus,
--     best-selling, from the start. Members read; the API writes, for an
--     admin or a manager, and the suggestion refresh moves the cursors.
--   * catalog_focus_categories: a brand's categories, a page at a time, with
--     their live products, units sold and shopping cards since p_from, and
--     their price band (as 00628's): searched, limited to some ids or
--     without them, leaves only (a category no other one's name continues),
--     those under some categories first. The page's price band only, so a
--     large catalog's page reads fast.
--
-- Schema and functions only: no data is written. 00628's function stays for
-- a server still on it.

create table if not exists public.brand_catalog_focus (
  brand_id uuid primary key references public.brands(id) on delete cascade,
  category_ids uuid[] not null default '{}'
    check (cardinality(category_ids) <= 200),
  rotation_order text not null default 'best_selling'
    check (rotation_order in ('best_selling', 'largest')),
  rotation_cursor integer not null default 0 check (rotation_cursor >= 0),
  rotation_round integer not null default 0 check (rotation_round >= 0),
  focus_cursor integer not null default 0 check (focus_cursor >= 0),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.brand_catalog_focus enable row level security;
revoke all on table public.brand_catalog_focus from anon, authenticated;
grant select on table public.brand_catalog_focus to authenticated;
grant all on table public.brand_catalog_focus to service_role;

drop policy if exists "brand_catalog_focus: member select" on public.brand_catalog_focus;
create policy "brand_catalog_focus: member select"
  on public.brand_catalog_focus
  for select
  to authenticated
  using (
    brand_id in (
      select b.id from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
    )
  );

comment on table public.brand_catalog_focus is
  'Scale PR 24 (00635): a brand''s focus categories for catalog prompt suggestions, the order the other categories take turns in (best_selling or largest) and where the turn is. No row: no focus, best_selling, from the start. Members read; the API and the suggestion refresh write.';

create or replace function public.catalog_focus_categories(
  p_brand_id uuid,
  p_from timestamptz,
  p_order text default 'best_selling',
  p_limit integer default 50,
  p_offset integer default 0,
  p_search text default null,
  p_only_ids uuid[] default null,
  p_exclude_ids uuid[] default null,
  p_leaf_only boolean default false,
  p_first_under uuid[] default null,
  p_min_products integer default 1
)
returns table (
  category_id uuid,
  category text,
  products integer,
  sales bigint,
  cards bigint,
  price_low numeric,
  price_high numeric,
  price_p25 numeric,
  price_p50 numeric,
  price_p75 numeric,
  price_p90 numeric,
  currency text,
  total integer
)
language sql
stable
set search_path = public
as $$
  with cats as (
    select c.id, c.name
    from public.catalog_categories c
    where c.brand_id = p_brand_id
      and (p_only_ids is null or c.id = any(p_only_ids))
      and (p_exclude_ids is null or not (c.id = any(p_exclude_ids)))
      and (
        p_search is null
        or c.name ilike '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
      )
      and (
        not p_leaf_only
        or not exists (
          select 1
          from public.catalog_categories d
          where d.brand_id = p_brand_id
            and d.id <> c.id
            and char_length(d.name) > char_length(c.name)
            and left(d.name, char_length(c.name)) = c.name
            and substr(d.name, char_length(c.name) + 1) ~ '^\s*[>›/|]'
        )
      )
  ),
  live as (
    select pc.category_id, pc.product_id
    from public.catalog_product_categories pc
    join public.catalog_products p
      on p.id = pc.product_id and p.brand_id = p_brand_id and p.removed_at is null
    where pc.brand_id = p_brand_id
      and pc.category_id in (select cats.id from cats)
  ),
  signals as (
    select s.product_id,
           (s.orders + s.items_purchased)::bigint as sold,
           s.cards::bigint as cards
    from public.product_page_candidates(p_brand_id, p_from) s
  ),
  parents as (
    select c.name
    from public.catalog_categories c
    where c.brand_id = p_brand_id
      and p_first_under is not null
      and c.id = any(p_first_under)
  ),
  counted as (
    select c.id,
           c.name,
           count(*)::integer as product_count,
           coalesce(sum(s.sold), 0)::bigint as sold,
           coalesce(sum(s.cards), 0)::bigint as card_count,
           exists (
             select 1 from parents pa
             where char_length(c.name) > char_length(pa.name)
               and left(c.name, char_length(pa.name)) = pa.name
               and substr(c.name, char_length(pa.name) + 1) ~ '^\s*[>›/|]'
           ) as under_first
    from cats c
    join live l on l.category_id = c.id
    left join signals s on s.product_id = l.product_id
    group by c.id, c.name
    having count(*) >= p_min_products
  ),
  page as (
    select k.*, (count(*) over ())::integer as total_count
    from counted k
    order by
      k.under_first desc,
      case when p_order = 'best_selling' then k.sold end desc nulls last,
      case when p_order = 'best_selling' then k.card_count end desc nulls last,
      k.product_count desc,
      k.name,
      k.id
    limit greatest(p_limit, 0)
    offset greatest(p_offset, 0)
  ),
  priced as (
    select distinct on (v.product_id)
           v.product_id,
           coalesce(v.sale_price, v.price) as amount,
           v.currency
    from public.catalog_variants v
    where v.brand_id = p_brand_id
      and v.removed_at is null
      and v.product_id in (
        select l.product_id from live l where l.category_id in (select page.id from page)
      )
      and coalesce(v.sale_price, v.price) > 0
    order by v.product_id, coalesce(v.sale_price, v.price), v.id
  ),
  banded as (
    select l.category_id,
           count(distinct coalesce(pr.currency, '')) filter (where pr.product_id is not null)
             as currencies,
           max(pr.currency) as one_currency,
           min(pr.amount) as low,
           max(pr.amount) as high,
           percentile_disc(0.25) within group (order by pr.amount) as p25,
           percentile_disc(0.5) within group (order by pr.amount) as p50,
           percentile_disc(0.75) within group (order by pr.amount) as p75,
           percentile_disc(0.9) within group (order by pr.amount) as p90
    from live l
    join priced pr on pr.product_id = l.product_id
    where l.category_id in (select page.id from page)
    group by l.category_id
  )
  select pg.id,
         pg.name,
         pg.product_count,
         pg.sold,
         pg.card_count,
         case when b.currencies = 1 and b.one_currency is not null then b.low end,
         case when b.currencies = 1 and b.one_currency is not null then b.high end,
         case when b.currencies = 1 and b.one_currency is not null then b.p25 end,
         case when b.currencies = 1 and b.one_currency is not null then b.p50 end,
         case when b.currencies = 1 and b.one_currency is not null then b.p75 end,
         case when b.currencies = 1 and b.one_currency is not null then b.p90 end,
         case when b.currencies = 1 then b.one_currency end,
         pg.total_count
  from page pg
  left join banded b on b.category_id = pg.id
  order by
    pg.under_first desc,
    case when p_order = 'best_selling' then pg.sold end desc nulls last,
    case when p_order = 'best_selling' then pg.card_count end desc nulls last,
    pg.product_count desc,
    pg.name,
    pg.id
$$;

revoke all on function public.catalog_focus_categories(
  uuid, timestamptz, text, integer, integer, text, uuid[], uuid[], boolean, uuid[], integer
) from public, anon, authenticated;
grant execute on function public.catalog_focus_categories(
  uuid, timestamptz, text, integer, integer, text, uuid[], uuid[], boolean, uuid[], integer
) to service_role;

comment on function public.catalog_focus_categories(
  uuid, timestamptz, text, integer, integer, text, uuid[], uuid[], boolean, uuid[], integer
) is
  'Scale PR 24 (00635): a brand''s catalog categories, a page at a time (p_limit from p_offset, `total` in all), each with its live products, units sold (AI-attributed orders and GA items purchased) and own shopping cards since p_from, and the page''s price band as 00628''s. Ordered best_selling (units, then cards) or largest (products), those under p_first_under first; searched by name, limited to p_only_ids or without p_exclude_ids, leaves only (p_leaf_only: no other category''s name continues the name with a separator). Service role only.';

notify pgrst, 'reload schema';
