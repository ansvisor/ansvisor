-- ============================================================================
-- 00580: The pages and prompts behind a source signal
-- ============================================================================
-- A source signal named only a site ("reddit.com"), never which of its pages
-- AI answers cite or for which prompts, so nobody could act on it. For the
-- few sites a night raises, this reads each one's most cited pages and the
-- prompts whose answers cite it most, in the brand's window.
--
-- Reads from the domain index (citation_urls.domain is stored without
-- "www." and lower case) and the (url_id, brand_id) index on citations: a
-- handful of sites' URLs, not the brand's whole window.

create or replace function public.ae_source_pages(
  p_brand_id uuid,
  p_from timestamptz,
  p_domains text[]
)
returns jsonb
language sql stable
as $$
  with u as materialized (
    select id, url, domain
    from public.citation_urls
    where domain = any (p_domains)
  ),
  hit as materialized (
    select distinct u.domain, u.url, prc.prompt_result_id as rid
    from u
    join public.prompt_result_citations prc
      on prc.url_id = u.id and prc.brand_id = p_brand_id and prc.created_at >= p_from
  ),
  pages as (
    select domain, url, count(*) as answers,
           row_number() over (partition by domain order by count(*) desc, url) as rank
    from hit
    group by domain, url
  ),
  prompts as (
    select hit.domain, r.prompt_id, count(distinct hit.rid) as answers,
           row_number() over (
             partition by hit.domain order by count(distinct hit.rid) desc, r.prompt_id
           ) as rank
    from hit
    join public.prompt_results r on r.id = hit.rid
    where r.prompt_id is not null
    group by hit.domain, r.prompt_id
  )
  select coalesce(jsonb_object_agg(d.domain, jsonb_build_object(
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object('url', p.url, 'answers', p.answers) order by p.rank)
      from pages p where p.domain = d.domain and p.rank <= 5
    ), '[]'::jsonb),
    'prompts', coalesce((
      select jsonb_agg(jsonb_build_object('id', q.prompt_id, 'answers', q.answers) order by q.rank)
      from prompts q where q.domain = d.domain and q.rank <= 5
    ), '[]'::jsonb)
  )), '{}'::jsonb)
  from (select distinct domain from hit) d
$$;

revoke all on function public.ae_source_pages(uuid, timestamptz, text[]) from public, anon, authenticated;
grant execute on function public.ae_source_pages(uuid, timestamptz, text[]) to service_role;

notify pgrst, 'reload schema';
