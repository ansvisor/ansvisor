-- ============================================================================
-- 00569: the Citations page's domain and URL lists in one call each
-- ============================================================================
-- citations_domains(_daily) return a row per cited domain, and PostgREST
-- answers at most 1000 rows (max_rows). To count every domain (Unique
-- domains, Total citations and Source types add up the whole list, and the
-- source scope is resolved from it), the web has read the list a page at a
-- time since 23 Nov. Every page is its own request, and Postgres runs the
-- whole aggregate over the window again for each one: a large brand's 90 days
-- (~17,500 domains) ran it 18 to 21 times, four at a time, and the URL list
-- (top 2000) twice. That load could push the page past the 8 s statement
-- timeout, and the Overview and Mentions reads beside it.
--
-- These return the same rows as one jsonb array, which max_rows does not
-- cut, so each list is a single call and a single aggregation, as
-- prompt_position_summaries_json (00153) does for the Positions column:
--   * citations_domains_json        → citations_domains (00541)
--   * citations_domains_daily_json  → citations_domains_daily (00118)
--   * citations_urls_json           → citations_urls (00541)
--   * citations_urls_daily_json     → citations_urls_daily (00541)
-- Each takes its function's arguments, with the same defaults, and calls it
-- once: the rows, their counting rules and the access check stay in one
-- place. Each array is ordered as the web's pages were (citations, then the
-- domain or URL).
--
-- Security invoker, so the function called decides exactly as before:
-- citations_domains, citations_urls and citations_urls_daily are security
-- definer and let through the service role or a person with
-- can_access_brand (00426, 00541); citations_domains_daily is security
-- invoker and RLS scopes the rollups. Execute for authenticated and
-- service_role, as the definer ones grant.
--
-- The four row functions stay: a web build deployed before this migration
-- reads them a page at a time, and the current build falls back to them
-- until this is applied.
--
-- Schema only: four new functions, no table, index or row touched; it
-- applies in seconds. To roll back, drop the four functions.

create or replace function public.citations_domains_json(
  p_brand_id uuid,
  p_date_from timestamptz default null,
  p_date_to timestamptz default null,
  p_models text[] default null,
  p_regions text[] default null,
  p_prompt_ids uuid[] default null,
  p_topic_ids uuid[] default null
)
returns jsonb
language sql
stable
security invoker
set search_path to 'public'
as $$
  select coalesce(
           jsonb_agg(to_jsonb(d) order by d.total_citations desc, d.domain),
           '[]'::jsonb)
  from public.citations_domains(
         p_brand_id, p_date_from, p_date_to, p_models, p_regions, p_prompt_ids, p_topic_ids
       ) d;
$$;

create or replace function public.citations_domains_daily_json(
  p_brand_id uuid,
  p_day_from date default null,
  p_day_to date default null,
  p_models text[] default null,
  p_regions text[] default null,
  p_topic_ids uuid[] default null
)
returns jsonb
language sql
stable
security invoker
set search_path to 'public'
as $$
  select coalesce(
           jsonb_agg(to_jsonb(d) order by d.total_citations desc, d.domain),
           '[]'::jsonb)
  from public.citations_domains_daily(
         p_brand_id, p_day_from, p_day_to, p_models, p_regions, p_topic_ids
       ) d;
$$;

create or replace function public.citations_urls_json(
  p_brand_id uuid,
  p_date_from timestamptz default null,
  p_date_to timestamptz default null,
  p_models text[] default null,
  p_regions text[] default null,
  p_prompt_ids uuid[] default null,
  p_topic_ids uuid[] default null,
  p_limit integer default 2000,
  p_domains text[] default null,
  p_exclude_domains text[] default null
)
returns jsonb
language sql
stable
security invoker
set search_path to 'public'
as $$
  select coalesce(
           jsonb_agg(to_jsonb(u) order by u.total_citations desc, u.url),
           '[]'::jsonb)
  from public.citations_urls(
         p_brand_id, p_date_from, p_date_to, p_models, p_regions, p_prompt_ids, p_topic_ids,
         p_limit, p_domains, p_exclude_domains
       ) u;
$$;

create or replace function public.citations_urls_daily_json(
  p_brand_id uuid,
  p_day_from date default null,
  p_day_to date default null,
  p_models text[] default null,
  p_regions text[] default null,
  p_topic_ids uuid[] default null,
  p_limit integer default 2000,
  p_domains text[] default null,
  p_exclude_domains text[] default null
)
returns jsonb
language sql
stable
security invoker
set search_path to 'public'
as $$
  select coalesce(
           jsonb_agg(to_jsonb(u) order by u.total_citations desc, u.url),
           '[]'::jsonb)
  from public.citations_urls_daily(
         p_brand_id, p_day_from, p_day_to, p_models, p_regions, p_topic_ids,
         p_limit, p_domains, p_exclude_domains
       ) u;
$$;

revoke execute on function public.citations_domains_json(
  uuid, timestamptz, timestamptz, text[], text[], uuid[], uuid[]
) from public, anon;
grant execute on function public.citations_domains_json(
  uuid, timestamptz, timestamptz, text[], text[], uuid[], uuid[]
) to authenticated, service_role;

revoke execute on function public.citations_domains_daily_json(
  uuid, date, date, text[], text[], uuid[]
) from public, anon;
grant execute on function public.citations_domains_daily_json(
  uuid, date, date, text[], text[], uuid[]
) to authenticated, service_role;

revoke execute on function public.citations_urls_json(
  uuid, timestamptz, timestamptz, text[], text[], uuid[], uuid[], integer, text[], text[]
) from public, anon;
grant execute on function public.citations_urls_json(
  uuid, timestamptz, timestamptz, text[], text[], uuid[], uuid[], integer, text[], text[]
) to authenticated, service_role;

revoke execute on function public.citations_urls_daily_json(
  uuid, date, date, text[], text[], uuid[], integer, text[], text[]
) from public, anon;
grant execute on function public.citations_urls_daily_json(
  uuid, date, date, text[], text[], uuid[], integer, text[], text[]
) to authenticated, service_role;

comment on function public.citations_domains_json(
  uuid, timestamptz, timestamptz, text[], text[], uuid[], uuid[]
) is
  'citations_domains (00541) as one jsonb array, ordered by citations then domain, so PostgREST''s max_rows does not cut a large brand''s domains and the aggregate runs once per read. Security invoker: citations_domains checks access.';
comment on function public.citations_domains_daily_json(
  uuid, date, date, text[], text[], uuid[]
) is
  'citations_domains_daily (00118) as one jsonb array, ordered by citations then domain, so PostgREST''s max_rows does not cut a large brand''s domains and the aggregate runs once per read. Security invoker: RLS scopes the rollups.';
comment on function public.citations_urls_json(
  uuid, timestamptz, timestamptz, text[], text[], uuid[], uuid[], integer, text[], text[]
) is
  'citations_urls (00541) as one jsonb array of its top p_limit URLs, ordered by citations then URL, so PostgREST''s max_rows does not cut them at 1000. Security invoker: citations_urls checks access.';
comment on function public.citations_urls_daily_json(
  uuid, date, date, text[], text[], uuid[], integer, text[], text[]
) is
  'citations_urls_daily (00541) as one jsonb array of its top p_limit URLs, ordered by citations then URL, so PostgREST''s max_rows does not cut them at 1000. Security invoker: citations_urls_daily checks access.';

notify pgrst, 'reload schema';
