-- ============================================================================
-- 00716: a large brand's prompts and stored 30 days, read as columns
-- ============================================================================
-- Tracked Prompts reads two things of every prompt before its first row shows:
--   * the prompts themselves, through PostgREST a page of 1,000 at a time, one
--     after the other: ten round trips for 10,000 prompts, each sorting the
--     whole roster again and carrying columns the table never shows
--     (source_data, up to 4 KB a prompt);
--   * their stored 30 days (prompt_summaries_30d_read, 00630), one jsonb object
--     per prompt and platform with its 24 column names spelled out each time:
--     building it took seconds, longer than everything else on the page.
--
-- Both are given here once per brand, as one JSON value with an array per
-- column, so a name is written once and nothing is parsed to jsonb first:
--   * brand_prompts_columns(brand): the columns the table shows, oldest first,
--     with how many target URLs each prompt has and how many were cited.
--   * prompt_summaries_30d_columns(brand): the rows of
--     prompt_summaries_30d_read, null in the same cases.
--
-- Functions only; it fills and rebuilds nothing. prompt_summaries_30d_read
-- stays for a web app deployed before this.

create or replace function public.brand_prompts_columns(p_brand_id uuid)
returns json
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  return (
    with roster as (
      select p.*
      from public.prompt_sets s
      join public.prompts p on p.prompt_set_id = s.id
      where s.brand_id = p_brand_id
    ),
    targets as (
      select t.prompt_id,
             count(*) as urls,
             count(*) filter (where t.cited_count > 0) as cited
      from public.prompt_target_urls t
      where t.prompt_id in (select r.id from roster r)
      group by t.prompt_id
    )
    select json_build_object(
      'id',                 coalesce(json_agg(o.id), '[]'::json),
      'prompt_set_id',      coalesce(json_agg(o.prompt_set_id), '[]'::json),
      'text',               coalesce(json_agg(o.text), '[]'::json),
      'category',           coalesce(json_agg(o.category), '[]'::json),
      'topic_id',           coalesce(json_agg(o.topic_id), '[]'::json),
      'platforms',          coalesce(json_agg(o.platforms), '[]'::json),
      'regions',            coalesce(json_agg(o.regions), '[]'::json),
      'models',             coalesce(json_agg(o.models), '[]'::json),
      'tags',               coalesce(json_agg(o.tags), '[]'::json),
      'is_active',          coalesce(json_agg(o.is_active), '[]'::json),
      'work_status',        coalesce(json_agg(o.work_status), '[]'::json),
      'created_at',         coalesce(json_agg(o.created_at), '[]'::json),
      'waiting_since',      coalesce(json_agg(o.waiting_since), '[]'::json),
      'funnel_stage',       coalesce(json_agg(o.funnel_stage), '[]'::json),
      'daily_runs',         coalesce(json_agg(o.daily_runs), '[]'::json),
      'tracking_frequency', coalesce(json_agg(o.tracking_frequency), '[]'::json),
      'weekly_day',         coalesce(json_agg(o.weekly_day), '[]'::json),
      'target_urls',        coalesce(json_agg(o.target_urls), '[]'::json),
      'cited_urls',         coalesce(json_agg(o.cited_urls), '[]'::json)
    )
    from (
      select r.*,
             coalesce(t.urls, 0)  as target_urls,
             coalesce(t.cited, 0) as cited_urls
      from roster r
      left join targets t on t.prompt_id = r.id
      order by r.created_at, r.id
    ) o
  );
end;
$$;

create or replace function public.prompt_summaries_30d_columns(p_brand_id uuid)
returns json
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_brand public.prompt_summaries_30d_brands%rowtype;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  select * into v_brand
  from public.prompt_summaries_30d_brands b
  where b.brand_id = p_brand_id
    and b.computed_at > now() - interval '36 hours';
  if not found then
    return null;
  end if;

  return json_build_object(
    'computed_at', v_brand.computed_at,
    'window_from', v_brand.window_from,
    'window_to',   v_brand.window_to,
    'columns', (
      select json_build_object(
        'prompt_id',               coalesce(json_agg(s.prompt_id), '[]'::json),
        'platform',                coalesce(json_agg(s.platform), '[]'::json),
        'runs',                    coalesce(json_agg(s.runs), '[]'::json),
        'visible_runs',            coalesce(json_agg(s.visible_runs), '[]'::json),
        'mention_answers',         coalesce(json_agg(s.mention_answers), '[]'::json),
        'citation_answers',        coalesce(json_agg(s.citation_answers), '[]'::json),
        'sum_visibility',          coalesce(json_agg(s.sum_visibility), '[]'::json),
        'sum_visibility_visible',  coalesce(json_agg(s.sum_visibility_visible), '[]'::json),
        'total_mentions',          coalesce(json_agg(s.total_mentions), '[]'::json),
        'total_citations',         coalesce(json_agg(s.total_citations), '[]'::json),
        'sum_inv_position',        coalesce(json_agg(s.sum_inv_position), '[]'::json),
        'inv_position_count',      coalesce(json_agg(s.inv_position_count), '[]'::json),
        'last_run_at',             coalesce(json_agg(s.last_run_at), '[]'::json),
        'position_sum',            coalesce(json_agg(s.position_sum), '[]'::json),
        'position_count',          coalesce(json_agg(s.position_count), '[]'::json),
        'entity_sum',              coalesce(json_agg(s.entity_sum), '[]'::json),
        'entity_count',            coalesce(json_agg(s.entity_count), '[]'::json),
        'prev_runs',               coalesce(json_agg(s.prev_runs), '[]'::json),
        'prev_position_sum',       coalesce(json_agg(s.prev_position_sum), '[]'::json),
        'prev_position_count',     coalesce(json_agg(s.prev_position_count), '[]'::json),
        'prev_mention_answers',    coalesce(json_agg(s.prev_mention_answers), '[]'::json),
        'prev_citation_answers',   coalesce(json_agg(s.prev_citation_answers), '[]'::json),
        'prev_sum_inv_position',   coalesce(json_agg(s.prev_sum_inv_position), '[]'::json),
        'prev_inv_position_count', coalesce(json_agg(s.prev_inv_position_count), '[]'::json),
        'prev_visibility_stored',  coalesce(json_agg(s.prev_visibility_stored), '[]'::json)
      )
      from public.prompt_summaries_30d s
      where s.brand_id = p_brand_id
    )
  );
end;
$$;

comment on function public.brand_prompts_columns(uuid) is
  'A brand''s prompts for the Tracked Prompts table (00716), oldest first, as one JSON value with an array per column. Security definer, for a person who can access the brand (can_access_brand) and the service role; anyone else reads null.';
comment on function public.prompt_summaries_30d_columns(uuid) is
  'prompt_summaries_30d_read''s rows as an array per column (00716), quicker to build and send for a large brand; null without rows from the last 36 hours. Security definer, for a person who can access the brand (can_access_brand) and the service role; anyone else reads null.';

revoke execute on function public.brand_prompts_columns(uuid) from public, anon;
grant execute on function public.brand_prompts_columns(uuid) to authenticated, service_role;
revoke execute on function public.prompt_summaries_30d_columns(uuid) from public, anon;
grant execute on function public.prompt_summaries_30d_columns(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
