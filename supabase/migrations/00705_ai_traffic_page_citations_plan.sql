-- ============================================================================
-- 00705: AI Traffic's page citations no longer time out on a short range
-- ============================================================================
-- ai_traffic_page_citations (00178, access check 00435) counts how often AI
-- answers cite each of the brand's own pages. On the last day or two it could
-- run into the statement timeout, so AI Traffic's summary and Pages tab
-- failed to load for 24h.
--
-- The newest days of citation_url_daily are often past the table's
-- statistics, so the planner expects about one row in them. It then looked
-- the range up again for every page of the brand's domains, and each look-up
-- read the brand's whole range: pages x rows. 48h and longer reach days the
-- statistics know, and got a sound plan.
--
-- Same rows, same access check. Three changes keep it sound whatever the
-- statistics say:
--   * the brand's domains are read first, so its pages come straight from
--     citation_urls_domain_idx;
--   * nested loops are off inside this function, so the range is read once
--     and joined to those pages;
--   * it runs without parallel workers: normalize_page_path decodes through
--     url_decode_safe, whose exception block fails inside one ("cannot start
--     subtransactions during a parallel operation").
--
-- Function only: no table is touched and nothing is backfilled.

create or replace function public.ai_traffic_page_citations(
  p_brand_id uuid,
  p_since date,
  p_until date
)
returns table (page_key text, page text, citations bigint)
language plpgsql
stable
security definer
set search_path to 'public'
set enable_nestloop to off
set max_parallel_workers_per_gather to 0
as $$
declare
  v_domains text[];
begin
  if not public.can_access_brand(p_brand_id)
    and auth.role() is distinct from 'service_role' then
    return;
  end if;

  select array_agg(distinct lower(regexp_replace(bd.domain, '^www\.', '')))
  into v_domains
  from public.brand_domains bd
  where bd.brand_id = p_brand_id;

  return query
  select
    lower(public.normalize_page_path(cu.url)),
    min(public.normalize_page_path(cu.url)),
    sum(d.citations)::bigint
  from public.citation_url_daily d
  join public.citation_urls cu on cu.id = d.url_id
  where d.brand_id = p_brand_id
    and d.day >= coalesce(p_since, '-infinity'::date)
    and d.day <= coalesce(p_until, 'infinity'::date)
    and cu.domain = any (v_domains)
  group by 1;
end;
$$;
