-- ============================================================================
-- 00711: What a page earns after its FAQ was published (#3867)
-- ============================================================================
-- Content › FAQs shows a published page's numbers for the 30 days after its
-- FAQ went live, against the 30 before.
--
--   * faq_page_results(): the editor's Live page numbers (content_page_impact,
--     00209 and 00435: same own domains, page key, answers and visits), but
--     counted around the day the FAQ was seen live instead of up to
--     yesterday. That day itself is in neither window. It also says since
--     when each kind of number is there, so a window without data isn't read
--     as zero.
--   * publish_faq_set(): a set found on the live page becomes the published
--     one, and the one before it 'replaced', in one transaction.
--
-- Service role only. Functions only.

create or replace function public.faq_page_results(
  p_brand_id uuid,
  p_page text,
  p_day date,
  p_days integer default 30
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
set plan_cache_mode to 'force_custom_plan'
as $$
declare
  v_key text := lower(public.normalize_page_path(p_page));
  v_prev_day date := p_day - p_days;
  v_last_day date := p_day + p_days;
  v_prev timestamptz := (p_day - p_days)::timestamp at time zone 'utc';
  v_day timestamptz := p_day::timestamp at time zone 'utc';
  v_cur timestamptz := (p_day + 1)::timestamp at time zone 'utc';
  v_until timestamptz := (p_day + p_days + 1)::timestamp at time zone 'utc';
  v_result jsonb;
begin
  if p_page is null or p_day is null or p_days is null or p_days < 1 or p_days > 90 then
    raise exception 'faq_page_results: a page, a day and 1 to 90 days are needed'
      using errcode = '22023';
  end if;

  with own_domains as (
    select lower(regexp_replace(bd.domain, '^www\.', '')) as domain
    from public.brand_domains bd
    where bd.brand_id = p_brand_id
  ),
  own_urls as materialized (
    select cu.id
    from public.citation_urls cu
    where cu.domain in (select domain from own_domains)
      and lower(public.normalize_page_path(cu.url)) = v_key
  ),
  answers as materialized (
    select pr.id, pr.prompt_id, pr.created_at >= v_cur as is_cur
    from public.prompt_results pr
    where pr.brand_id = p_brand_id
      and pr.created_at >= v_prev
      and pr.created_at < v_until
      and not (pr.created_at >= v_day and pr.created_at < v_cur)
      and pr.platform is distinct from 'chatgpt-shopping'
  ),
  cites as (
    select a.prompt_id, a.is_cur
    from public.prompt_result_citations prc
    join answers a on a.id = prc.prompt_result_id
    where prc.url_id in (select u.id from own_urls u)
      and prc.brand_id = p_brand_id
      and prc.created_at >= v_prev
      and prc.created_at < v_until
  ),
  snippet_days as (
    select distinct (l.created_at at time zone 'utc')::date as day
    from public.ai_traffic_logs l
    where l.brand_id = p_brand_id
      and l.visit_of is null
      and l.created_at >= v_prev
      and l.created_at < v_until
  ),
  visits as (
    select (l.created_at at time zone 'utc')::date as day, 1::bigint as n
    from public.ai_traffic_logs l
    where l.brand_id = p_brand_id
      and l.visit_of is null
      and l.created_at >= v_prev
      and l.created_at < v_until
      and lower(public.normalize_page_path(l.url)) = v_key
    union all
    select g.date, g.sessions::bigint
    from public.ga_ai_traffic_stats g
    where g.brand_id = p_brand_id
      and g.sessions > 0
      and g.landing_page <> ''
      and g.date between v_prev_day and v_last_day
      and lower(public.normalize_page_path(g.landing_page)) = v_key
      and not exists (select 1 from snippet_days s where s.day = g.date)
  ),
  clicks as (
    select g.date as day, g.clicks::bigint as n
    from public.gsc_page_stats g
    where g.brand_id = p_brand_id
      and g.page_key = v_key
      and g.date between v_prev_day and v_last_day
  )
  select jsonb_build_object(
    'citations', (
      select jsonb_build_object(
        'cur', count(*) filter (where is_cur), 'prev', count(*) filter (where not is_cur))
      from cites
    ),
    'prompts', (
      select jsonb_build_object(
        'cur', count(distinct prompt_id) filter (where is_cur),
        'prev', count(distinct prompt_id) filter (where not is_cur))
      from cites
    ),
    'aiVisits', (
      select jsonb_build_object(
        'cur', coalesce(sum(n) filter (where day > p_day), 0),
        'prev', coalesce(sum(n) filter (where day < p_day), 0))
      from visits
    ),
    'gscClicks', (
      select jsonb_build_object(
        'cur', coalesce(sum(n) filter (where day > p_day), 0),
        'prev', coalesce(sum(n) filter (where day < p_day), 0))
      from clicks
    ),
    'trackedSince', (
      select (min(pr.created_at) at time zone 'utc')::date
      from public.prompt_results pr where pr.brand_id = p_brand_id
    ),
    'visitsSince', least(
      (select (min(l.created_at) at time zone 'utc')::date
       from public.ai_traffic_logs l where l.brand_id = p_brand_id),
      (select min(g.date) from public.ga_ai_traffic_stats g where g.brand_id = p_brand_id)
    ),
    'gscSince', (select min(g.date) from public.gsc_page_stats g where g.brand_id = p_brand_id),
    'gscUntil', (select max(g.date) from public.gsc_page_stats g where g.brand_id = p_brand_id)
  ) into v_result;
  return v_result;
end;
$$;

create or replace function public.publish_faq_set(p_set_id uuid)
returns boolean
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_page uuid;
begin
  select s.page_id into v_page
  from public.faq_sets s
  where s.id = p_set_id and s.status in ('ready', 'sent')
  for update;
  if v_page is null then
    return false;
  end if;
  update public.faq_sets
  set status = 'replaced', updated_at = now()
  where page_id = v_page and status = 'published';
  update public.faq_sets
  set status = 'published', published_at = now(), live_checked_at = now(),
      error = null, claimed_at = null, updated_at = now()
  where id = p_set_id;
  return true;
end;
$$;

revoke all on function public.faq_page_results(uuid, text, date, integer) from public, anon, authenticated;
grant execute on function public.faq_page_results(uuid, text, date, integer) to service_role;
revoke all on function public.publish_faq_set(uuid) from public, anon, authenticated;
grant execute on function public.publish_faq_set(uuid) to service_role;

comment on function public.faq_page_results(uuid, text, date, integer) is
  'Content › FAQs (#3867, 00711): a page''s citations, cited prompts, AI visits and Google clicks in the days after its FAQ went live against as many before, and since when each is measured. Service role only.';
comment on function public.publish_faq_set(uuid) is
  'Content › FAQs (#3867, 00711): a set found on the live page becomes the page''s published one; the one before it is replaced. Service role only.';

notify pgrst, 'reload schema';
