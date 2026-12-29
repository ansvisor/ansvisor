-- ============================================================================
-- 00770: how many times the answers on Mentions › Answers name the brand
-- ============================================================================
-- mentions_list (00158, 00434) counts the answers and their prompts. The line
-- above the table now also says how many times those answers name the brand.
--
-- Read apart from the table, not added to mentions_list: that one reads its
-- window from idx_prompt_results_brand_mentions_cover alone (00239), which
-- doesn't hold mention_count. This one reads the same window and filters, and
-- without a sentiment or competitor filter every column it needs is in
-- idx_prompt_results_brand_created_metrics (00232).

create or replace function public.mentions_occurrences(
  p_brand_id      uuid,
  p_date_from     timestamptz,
  p_date_to       timestamptz default null,
  p_platform      text default null,
  p_region        text default null,
  p_topic_id      uuid default null,
  p_search        text default null,
  p_sentiment     text default null,
  p_competitor_id text default null
)
returns bigint
language plpgsql
stable
security definer
set search_path to 'public'
set plan_cache_mode to 'force_custom_plan'
as $$
declare
  v_to     timestamptz := coalesce(p_date_to, now());
  v_from   timestamptz := least(p_date_from, coalesce(p_date_to, now()));
  v_days   integer;
  v_day_to date;
  v_start  timestamptz;
  v_end    timestamptz;
  v_search text := nullif(btrim(lower(coalesce(p_search, ''))), '');
  v_result bigint;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  -- The same window as mentions_list.
  v_days := greatest(1, ceil(extract(epoch from v_to - v_from) / 86400.0 - 1.0 / 24)::integer);
  if v_days < 2 then
    v_start := v_from;
    v_end   := v_to + interval '1 microsecond';
  else
    v_day_to := (v_to at time zone 'utc')::date;
    v_start  := (v_day_to - (v_days - 1))::timestamp at time zone 'utc';
    v_end    := (v_day_to + 1)::timestamp at time zone 'utc';
  end if;

  with
  prompts_in as (
    select p.id
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    where ps.brand_id = p_brand_id
      and (p_topic_id is null or p.topic_id = p_topic_id)
      and (v_search is null or position(v_search in lower(p.text)) > 0)
  ),
  -- The brand's mentions first, then the prompts, as mentions_list does.
  mention_rows as materialized (
    select pr.prompt_id, pr.mention_count
    from public.prompt_results pr
    where pr.brand_id = p_brand_id
      and pr.mention_count > 0
      and pr.platform <> 'chatgpt-shopping'
      and pr.created_at >= v_start
      and pr.created_at < v_end
      and (p_platform is null or pr.platform = p_platform)
      and (p_region is null or pr.region = p_region)
      and (p_sentiment is null
           or (p_sentiment in ('positive', 'negative') and pr.sentiment = p_sentiment)
           or (p_sentiment = 'neutral'
               and pr.sentiment is distinct from 'positive'
               and pr.sentiment is distinct from 'negative'))
      and (p_competitor_id is null
           or (p_competitor_id = 'none') is distinct from exists (
             select 1
             from jsonb_array_elements(coalesce(pr.competitor_mentions, '[]'::jsonb)) cm
             where cm.value ? 'competitor_id'
               and (p_competitor_id = 'none' or cm.value->>'competitor_id' = p_competitor_id)
               and coalesce((cm.value->>'mention_count')::int, 0) > 0))
  )
  select coalesce(sum(m.mention_count), 0)
  into v_result
  from mention_rows m
  join prompts_in pi on pi.id = m.prompt_id;

  return v_result;
end;
$$;

revoke execute on function public.mentions_occurrences(
  uuid, timestamptz, timestamptz, text, text, uuid, text, text, text) from public, anon;
grant execute on function public.mentions_occurrences(
  uuid, timestamptz, timestamptz, text, text, uuid, text, text, text) to authenticated, service_role;

comment on function public.mentions_occurrences(uuid, timestamptz, timestamptz, text, text, uuid, text, text, text) is
  'How many times the answers of mentions_list name the brand, under the same filters (00770). Security definer, for a person who can access the brand (can_access_brand), and for the service role, whose callers check the brand first; anyone else reads null.';
