-- ============================================================================
-- 00793: how an answer names a brand: in a list, a sentence or a table (#4242)
-- ============================================================================
-- Tracking now stores every form a brand appears in, read from the answer's own
-- formatting (server lib/answer-forms.js), beside the place of 00792:
--
--   * prompt_results.mention_forms: 'list', 'text' (headings too) and 'table',
--     each once; {unknown} when the answer came with no formatting to read.
--     Null when the answer doesn't name the brand, or was saved before this.
--     Each named competitor_mentions entry carries the same key.
--   * mentions_prompt_daily and mentions_competitor_daily count them. An answer
--     in two forms counts in both, so shares can add up to more than 100%.
--   * mentions_answer_forms: the card's read, over the rollups, with the
--     prompts that put a competitor in a list or table and never yours.
--   * mentions_list and mentions_occurrences take p_form, and mentions_list
--     gives each answer's forms.
--
-- The visibility score doesn't read any of this. Schema and functions only: the
-- new columns have no default or a constant one, so no table is rewritten.
-- Earlier answers are filled by server/src/scripts/backfill-answer-shape.js.

set lock_timeout = '5s';

alter table public.prompt_results add column if not exists mention_forms text[];
comment on column public.prompt_results.mention_forms is
  'How the answer names the brand: list, text and table, or unknown when it came with no formatting (#4242). Null: not named, or saved before 00793 and not filled yet.';

alter table public.mentions_prompt_daily
  add column if not exists form_read  integer not null default 0,
  add column if not exists form_known integer not null default 0,
  add column if not exists form_list  integer not null default 0,
  add column if not exists form_text  integer not null default 0,
  add column if not exists form_table integer not null default 0;
alter table public.mentions_competitor_daily
  add column if not exists form_read  integer not null default 0,
  add column if not exists form_known integer not null default 0,
  add column if not exists form_list  integer not null default 0,
  add column if not exists form_text  integer not null default 0,
  add column if not exists form_table integer not null default 0;

-- ─── Refresh: 00792's, with the forms ───────────────────────────────────────

create or replace function public.refresh_mentions_daily(
  p_brand_id uuid,
  p_day_from date,
  p_day_to   date
) returns void
language plpgsql
set search_path to 'public'
as $$
declare
  -- The range's bounds as instants, so the answers are found by range.
  v_from timestamptz := p_day_from::timestamp at time zone 'utc';
  v_to   timestamptz := (p_day_to + 1)::timestamp at time zone 'utc';
begin
  -- One refresh per brand at a time, as refresh_insights_daily (00164); the
  -- lock releases at commit.
  perform pg_advisory_xact_lock(
    hashtextextended('refresh_mentions_daily:' || p_brand_id::text, 0));

  delete from public.mentions_prompt_daily
    where brand_id = p_brand_id and day between p_day_from and p_day_to;
  delete from public.mentions_competitor_daily
    where brand_id = p_brand_id and day between p_day_from and p_day_to;

  insert into public.mentions_prompt_daily (
    brand_id, day, prompt_id, platform, region,
    answer_count, mention_answers, mention_occurrences,
    positive_answers, negative_answers, position_sum, position_count, last_answer_at,
    place_read, place_beginning, place_middle, place_end,
    form_read, form_known, form_list, form_text, form_table)
  select
    p_brand_id,
    (pr.created_at at time zone 'utc')::date,
    pr.prompt_id, pr.platform, pr.region,
    count(*),
    count(*) filter (where pr.mention_count > 0),
    coalesce(sum(pr.mention_count), 0),
    count(*) filter (where pr.mention_count > 0 and pr.sentiment = 'positive'),
    count(*) filter (where pr.mention_count > 0 and pr.sentiment = 'negative'),
    coalesce(sum(pr.mention_position)
      filter (where pr.mention_count > 0 and pr.mention_position is not null), 0),
    count(*) filter (where pr.mention_count > 0 and pr.mention_position is not null),
    max(pr.created_at),
    count(*) filter (where pr.mention_count > 0 and pr.mention_place is not null),
    count(*) filter (where pr.mention_count > 0 and pr.mention_place = 'beginning'),
    count(*) filter (where pr.mention_count > 0 and pr.mention_place = 'middle'),
    count(*) filter (where pr.mention_count > 0 and pr.mention_place = 'end'),
    count(*) filter (where pr.mention_count > 0 and pr.mention_forms is not null),
    count(*) filter (where pr.mention_count > 0 and pr.mention_forms is not null and not pr.mention_forms @> array['unknown']),
    count(*) filter (where pr.mention_count > 0 and pr.mention_forms @> array['list']),
    count(*) filter (where pr.mention_count > 0 and pr.mention_forms @> array['text']),
    count(*) filter (where pr.mention_count > 0 and pr.mention_forms @> array['table'])
  from public.prompt_results pr
  where pr.brand_id = p_brand_id
    and pr.prompt_id is not null
    and pr.platform <> 'chatgpt-shopping'
    and pr.created_at >= v_from
    and pr.created_at < v_to
  group by 2, pr.prompt_id, pr.platform, pr.region;

  insert into public.mentions_competitor_daily (
    brand_id, day, prompt_id, platform, region, competitor_id,
    mention_answers, co_mention_answers,
    place_read, place_beginning, place_middle, place_end,
    form_read, form_known, form_list, form_text, form_table)
  select
    p_brand_id,
    (pr.created_at at time zone 'utc')::date,
    pr.prompt_id, pr.platform, pr.region,
    cm.value->>'competitor_id',
    count(*),
    count(*) filter (where pr.mention_count > 0),
    count(*) filter (where cm.value->>'mention_place' is not null),
    count(*) filter (where cm.value->>'mention_place' = 'beginning'),
    count(*) filter (where cm.value->>'mention_place' = 'middle'),
    count(*) filter (where cm.value->>'mention_place' = 'end'),
    count(*) filter (where cm.value ? 'mention_forms'),
    count(*) filter (where cm.value ? 'mention_forms'
                       and not cm.value->'mention_forms' ? 'unknown'),
    count(*) filter (where cm.value->'mention_forms' ? 'list'),
    count(*) filter (where cm.value->'mention_forms' ? 'text'),
    count(*) filter (where cm.value->'mention_forms' ? 'table')
  from public.prompt_results pr
  cross join lateral jsonb_array_elements(coalesce(pr.competitor_mentions, '[]'::jsonb)) cm
  where pr.brand_id = p_brand_id
    and pr.prompt_id is not null
    and pr.platform <> 'chatgpt-shopping'
    and pr.created_at >= v_from
    and pr.created_at < v_to
    and cm.value ? 'competitor_id'
    and coalesce((cm.value->>'mention_count')::int, 0) > 0
  group by 2, pr.prompt_id, pr.platform, pr.region, cm.value->>'competitor_id';
end;
$$;

-- ─── The card's read ────────────────────────────────────────────────────────
-- Per platform (your brand) and per brand (yours, then each competitor): the
-- answers naming it, those whose form was read and known, and those in each
-- form. The window and filters are mentions_overview's (00717).
--
-- gaps: the prompts whose answers put a competitor in a list or table while
-- none in the window puts your brand in one; the newest such answer of each,
-- to open. counted_from as in mentions_answer_place (00792).

create or replace function public.mentions_answer_forms(
  p_brand_id  uuid,
  p_date_from timestamptz,
  p_date_to   timestamptz default null,
  p_platform  text        default null,
  p_region    text        default null,
  p_topic_id  uuid        default null,
  p_search    text        default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set jit to 'off'
as $$
declare
  v_to       timestamptz := coalesce(p_date_to, now());
  v_from     timestamptz := least(p_date_from, coalesce(p_date_to, now()));
  v_days     integer;
  v_raw      boolean;
  v_day_to   date;
  v_day_from date;
  v_start    timestamptz;
  v_end      timestamptz;
  v_search   text := nullif(btrim(lower(coalesce(p_search, ''))), '');
  v_ids      uuid[];
  v_result   jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  v_days     := greatest(1, ceil(extract(epoch from v_to - v_from) / 86400.0 - 1.0 / 24)::integer);
  v_raw      := v_days < 2;
  v_day_to   := (v_to at time zone 'utc')::date;
  v_day_from := v_day_to - (v_days - 1);
  if v_raw then
    v_start := v_from;
    v_end   := v_to + interval '1 microsecond';
  else
    v_start := v_day_from::timestamp at time zone 'utc';
    v_end   := (v_day_to + 1)::timestamp at time zone 'utc';
  end if;

  v_ids := array(
    select p.id
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    where ps.brand_id = p_brand_id
      and (p_topic_id is null or p.topic_id = p_topic_id)
      and (v_search is null or position(v_search in lower(p.text)) > 0));

  with
  own as materialized (
    select d.day, d.prompt_id, d.platform, d.mention_answers as named, d.form_read as read,
           d.form_known as known, d.form_list as list, d.form_text as text, d.form_table as tbl
    from public.mentions_prompt_daily d
    where not v_raw
      and d.brand_id = p_brand_id
      and d.prompt_id = any (v_ids)
      and d.day between v_day_from and v_day_to
      and (p_platform is null or d.platform = p_platform)
      and (p_region is null or d.region = p_region)
    union all
    select (pr.created_at at time zone 'utc')::date, pr.prompt_id, pr.platform, 1,
           (pr.mention_forms is not null)::int,
           coalesce(not pr.mention_forms @> array['unknown'], false)::int,
           coalesce(pr.mention_forms @> array['list'], false)::int,
           coalesce(pr.mention_forms @> array['text'], false)::int,
           coalesce(pr.mention_forms @> array['table'], false)::int
    from public.prompt_results pr
    where v_raw
      and pr.brand_id = p_brand_id
      and pr.prompt_id = any (v_ids)
      and pr.mention_count > 0
      and pr.platform <> 'chatgpt-shopping'
      and pr.created_at >= v_start
      and pr.created_at < v_end
      and (p_platform is null or pr.platform = p_platform)
      and (p_region is null or pr.region = p_region)
  ),
  comp as materialized (
    select c.prompt_id, c.competitor_id, c.mention_answers as named, c.form_read as read,
           c.form_known as known, c.form_list as list, c.form_text as text, c.form_table as tbl
    from public.mentions_competitor_daily c
    where not v_raw
      and c.brand_id = p_brand_id
      and c.prompt_id = any (v_ids)
      and c.day between v_day_from and v_day_to
      and (p_platform is null or c.platform = p_platform)
      and (p_region is null or c.region = p_region)
    union all
    select pr.prompt_id, cm.value->>'competitor_id', 1,
           (cm.value ? 'mention_forms')::int,
           coalesce(not cm.value->'mention_forms' ? 'unknown', false)::int,
           coalesce(cm.value->'mention_forms' ? 'list', false)::int,
           coalesce(cm.value->'mention_forms' ? 'text', false)::int,
           coalesce(cm.value->'mention_forms' ? 'table', false)::int
    from public.prompt_results pr
    cross join lateral jsonb_array_elements(coalesce(pr.competitor_mentions, '[]'::jsonb)) cm
    where v_raw
      and pr.brand_id = p_brand_id
      and pr.prompt_id = any (v_ids)
      and pr.platform <> 'chatgpt-shopping'
      and pr.created_at >= v_start
      and pr.created_at < v_end
      and (p_platform is null or pr.platform = p_platform)
      and (p_region is null or pr.region = p_region)
      and cm.value ? 'competitor_id'
      and coalesce((cm.value->>'mention_count')::int, 0) > 0
  ),
  parts as (
    select 'platform' as kind, platform as key, named, read, known, list, text, tbl from own
    union all
    select 'brand', '', named, read, known, list, text, tbl from own
    union all
    select 'brand', competitor_id, named, read, known, list, text, tbl from comp
  ),
  summed as (
    select kind, key, sum(named)::bigint as named, sum(read)::bigint as read,
           sum(known)::bigint as known, sum(list)::bigint as list,
           sum(text)::bigint as text, sum(tbl)::bigint as "table"
    from parts
    group by kind, key
    having sum(named) > 0
  ),
  -- Only competitors still on the brand: a removed one is nobody's rival.
  rivals as (
    select c.prompt_id, co.name, sum(c.list + c.tbl)::bigint as shown
    from comp c
    join public.competitors co on co.id::text = c.competitor_id and co.brand_id = p_brand_id
    group by c.prompt_id, co.id, co.name
    having sum(c.list + c.tbl) > 0
  ),
  gaps as (
    select r.prompt_id, sum(r.shown)::bigint as shown,
           (array_agg(r.name order by r.shown desc, r.name))[1:3] as names
    from rivals r
    where not exists (
      select 1 from own o where o.prompt_id = r.prompt_id and o.list + o.tbl > 0)
    group by r.prompt_id
  ),
  top_gaps as (
    select g.*, p.text
    from gaps g
    join public.prompts p on p.id = g.prompt_id
    order by g.shown desc, p.text
    limit 20
  )
  select jsonb_build_object(
    'counted_from', case when exists (select 1 from own where read < named)
                    then (select min(day) from own where read > 0) end,
    'platforms', coalesce((
      select jsonb_agg(to_jsonb(s) - 'kind' order by s.named desc, s.key)
      from summed s where s.kind = 'platform'), '[]'::jsonb),
    'brands', coalesce((
      select jsonb_agg((to_jsonb(s) - 'kind') || jsonb_build_object('name', co.name)
                       order by (s.key = '') desc, s.named desc, co.name)
      from summed s
      left join public.competitors co on co.id::text = s.key and co.brand_id = p_brand_id
      where s.kind = 'brand' and (s.key = '' or co.id is not null)), '[]'::jsonb),
    'gaps_total', (select count(*) from gaps),
    'gaps', coalesce((
      select jsonb_agg(jsonb_build_object(
               'prompt_id', g.prompt_id, 'text', g.text, 'names', to_jsonb(g.names),
               'result_id', a.id, 'platform', a.platform)
             order by g.shown desc, g.text)
      from top_gaps g
      cross join lateral (
        select pr.id, pr.platform
        from public.prompt_results pr
        where pr.prompt_id = g.prompt_id
          and pr.brand_id = p_brand_id
          and pr.platform <> 'chatgpt-shopping'
          and pr.created_at >= v_start
          and pr.created_at < v_end
          and (p_platform is null or pr.platform = p_platform)
          and (p_region is null or pr.region = p_region)
          and exists (
            select 1
            from jsonb_array_elements(coalesce(pr.competitor_mentions, '[]'::jsonb)) cm
            join public.competitors co
              on co.id::text = cm.value->>'competitor_id' and co.brand_id = p_brand_id
            where cm.value->'mention_forms' ?| array['list', 'table'])
        order by pr.created_at desc
        limit 1) a), '[]'::jsonb)
  )
  into v_result;

  return v_result;
end;
$$;

revoke execute on function public.mentions_answer_forms(
  uuid, timestamptz, timestamptz, text, text, uuid, text) from public, anon;
grant execute on function public.mentions_answer_forms(
  uuid, timestamptz, timestamptz, text, text, uuid, text) to authenticated, service_role;
comment on function public.mentions_answer_forms(uuid, timestamptz, timestamptz, text, text, uuid, text) is
  'Whether the answers name your brand and its competitors in a list, a sentence or a table, for a window, and the prompts that list a competitor and never you (#4242). Security definer, for a person who can access the brand (can_access_brand), and for the service role, whose callers check the brand first; anyone else reads null.';

-- ─── The answers list, filtered by form ─────────────────────────────────────
-- 00792's, with p_form; dropped first, as there.

drop function if exists public.mentions_list(
  uuid, timestamptz, timestamptz, text, text, uuid, text, text, text, text, text, integer, integer, text);
create or replace function public.mentions_list(
  p_brand_id      uuid,
  p_date_from     timestamptz,
  p_date_to       timestamptz default null,
  p_platform      text default null,
  p_region        text default null,
  p_topic_id      uuid default null,
  p_search        text default null,
  p_sentiment     text default null,
  p_competitor_id text default null,
  p_sort          text default 'newest',
  p_group         text default null,
  p_limit         integer default 100,
  p_offset        integer default 0,
  p_place         text default null,
  p_form          text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
as $$
declare
  v_to       timestamptz := coalesce(p_date_to, now());
  v_from     timestamptz := least(p_date_from, coalesce(p_date_to, now()));
  v_days     integer;
  v_day_to   date;
  v_start    timestamptz;
  v_end      timestamptz;
  v_search   text := nullif(btrim(lower(coalesce(p_search, ''))), '');
  v_limit    integer := least(greatest(coalesce(p_limit, 100), 1), 100);
  v_offset   integer := greatest(coalesce(p_offset, 0), 0);
  v_group    text := case when p_group in ('prompt', 'platform') then p_group end;
  -- Only these read each answer's competitor_mentions: the rest of the
  -- table's choices are answered from the index alone.
  v_competitors boolean := p_sort = 'co_mentions' or p_competitor_id is not null;
  v_result   jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  -- The same window as mentions_overview's current one.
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
    select p.id, p.text, p.topic_id
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    where ps.brand_id = p_brand_id
      and (p_topic_id is null or p.topic_id = p_topic_id)
      and (v_search is null or position(v_search in lower(p.text)) > 0)
  ),
  -- The brand's mentions in the window, read first, through the partial
  -- index above, and only then joined to the prompts. Driven by the prompts
  -- instead, the planner walks each prompt's whole history: 8.8 s for 30
  -- days of the largest brand, against 0.2 s this way. Every column here is
  -- in that index, so the window is read without visiting the table.
  mention_rows as materialized (
    select pr.id, pr.created_at, pr.prompt_id, pr.platform, pr.sentiment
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
      and (p_place is null or pr.mention_place = p_place)
      and (p_form is null or pr.mention_forms @> array[p_form])
  ),
  hits as (
    select m.id,
           m.created_at,
           m.prompt_id,
           pi.text as prompt_text,
           m.platform,
           m.sentiment,
           co.co_count,
           co.with_competitor
    from mention_rows m
    join prompts_in pi on pi.id = m.prompt_id
    -- Competitors named beside you (the array lists every competitor, named
    -- or not), read from the answer only when the sort or the competitor
    -- filter asks: otherwise v_competitors is false, the plan's one-time
    -- filter skips it, and co_count is never used.
    left join lateral (
      select (select count(*)
                from jsonb_array_elements(coalesce(x.competitor_mentions, '[]'::jsonb)) cm
               where cm.value ? 'competitor_id'
                 and coalesce((cm.value->>'mention_count')::int, 0) > 0) as co_count,
             (p_competitor_id is not null and p_competitor_id <> 'none' and exists (
                select 1
                  from jsonb_array_elements(coalesce(x.competitor_mentions, '[]'::jsonb)) cm
                 where cm.value->>'competitor_id' = p_competitor_id
                   and coalesce((cm.value->>'mention_count')::int, 0) > 0)) as with_competitor
      from public.prompt_results x
      where v_competitors and x.id = m.id
    ) co on true
  ),
  filtered as (
    select h.*,
           case v_group
             when 'prompt' then h.prompt_id::text
             when 'platform' then h.platform
           end as group_key
    from hits h
    where p_competitor_id is null
       or (p_competitor_id = 'none' and h.co_count = 0)
       or h.with_competitor
  ),
  grouped as (
    select f.*,
           case when v_group is not null
                then count(*) over (partition by f.group_key) end as group_count
    from filtered f
  ),
  page as (
    select g.*
    from grouped g
    order by
      case when v_group is not null then g.group_count end desc nulls last,
      case when v_group = 'prompt' then lower(g.prompt_text) end,
      g.group_key,
      case when p_sort = 'negative' then
        case g.sentiment when 'negative' then 0 when 'positive' then 2 else 1 end
      end,
      case when p_sort = 'co_mentions' then g.co_count end desc nulls last,
      case when p_sort = 'oldest' then g.created_at end,
      g.created_at desc,
      g.id
    limit v_limit
    offset v_offset
  ),
  rows_out as (
    select pg.*,
           pr.model_used,
           pr.region,
           pr.mention_count,
           pr.mention_position,
           pr.mention_place,
           pr.mention_forms,
           pr.mentioned_entity_count,
           pr.response,
           pi.topic_id,
           t.name as topic_name,
           coalesce((
             select jsonb_agg(jsonb_build_object(
                      'competitor_id', cm.value->>'competitor_id',
                      'name', coalesce(co.name, cm.value->>'name'),
                      'mention_position', cm.value->'mention_position')
                    order by (cm.value->>'mention_position')::int nulls last,
                             coalesce(co.name, cm.value->>'name'))
               from jsonb_array_elements(coalesce(pr.competitor_mentions, '[]'::jsonb)) cm
               left join public.competitors co
                 on co.id::text = cm.value->>'competitor_id' and co.brand_id = p_brand_id
              where cm.value ? 'competitor_id'
                and coalesce((cm.value->>'mention_count')::int, 0) > 0
           ), '[]'::jsonb) as co_mentioned
    from page pg
    join public.prompt_results pr on pr.id = pg.id
    join prompts_in pi on pi.id = pg.prompt_id
    left join public.topics t on t.id = pi.topic_id
  )
  select jsonb_build_object(
    'total',   (select count(*) from filtered),
    'prompts', (select count(distinct prompt_id) from filtered),
    'rows',    coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id,
               'created_at', r.created_at,
               'prompt_id', r.prompt_id,
               'prompt_text', r.prompt_text,
               'topic_id', r.topic_id,
               'topic_name', r.topic_name,
               'platform', r.platform,
               'model_used', r.model_used,
               'region', r.region,
               'sentiment', r.sentiment,
               'mention_count', r.mention_count,
               'mention_position', r.mention_position,
               'mention_place', r.mention_place,
               'mention_forms', r.mention_forms,
               'mentioned_entity_count', r.mentioned_entity_count,
               'co_mentioned', r.co_mentioned,
               'response', r.response,
               'group_key', r.group_key,
               'group_count', r.group_count)
             order by
               case when v_group is not null then r.group_count end desc nulls last,
               case when v_group = 'prompt' then lower(r.prompt_text) end,
               r.group_key,
               case when p_sort = 'negative' then
                 case r.sentiment when 'negative' then 0 when 'positive' then 2 else 1 end
               end,
               case when p_sort = 'co_mentions' then r.co_count end desc nulls last,
               case when p_sort = 'oldest' then r.created_at end,
               r.created_at desc,
               r.id)
      from rows_out r
    ), '[]'::jsonb)
  )
  into v_result;

  return v_result;
end;
$$;

revoke execute on function public.mentions_list(
  uuid, timestamptz, timestamptz, text, text, uuid, text, text, text, text, text, integer, integer, text, text) from public, anon;
grant execute on function public.mentions_list(
  uuid, timestamptz, timestamptz, text, text, uuid, text, text, text, text, text, integer, integer, text, text) to authenticated, service_role;
comment on function public.mentions_list(uuid, timestamptz, timestamptz, text, text, uuid, text, text, text, text, text, integer, integer, text, text) is
  'The Mentions table (MS-07, 00158; read from its index, 00239): one row per answer naming the brand, a page at a time, with the page''s filters, sorts and groups, and where in the answer the brand first appears (p_place, 00792) and how (p_form, 00793). Security definer, for a person who can access the brand (00434, can_access_brand), and for the service role, whose callers check the brand first; anyone else reads null.';

drop function if exists public.mentions_occurrences(
  uuid, timestamptz, timestamptz, text, text, uuid, text, text, text, text);
create or replace function public.mentions_occurrences(
  p_brand_id      uuid,
  p_date_from     timestamptz,
  p_date_to       timestamptz default null,
  p_platform      text default null,
  p_region        text default null,
  p_topic_id      uuid default null,
  p_search        text default null,
  p_sentiment     text default null,
  p_competitor_id text default null,
  p_place         text default null,
  p_form          text default null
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
      and (p_place is null or pr.mention_place = p_place)
      and (p_form is null or pr.mention_forms @> array[p_form])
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
  uuid, timestamptz, timestamptz, text, text, uuid, text, text, text, text, text) from public, anon;
grant execute on function public.mentions_occurrences(
  uuid, timestamptz, timestamptz, text, text, uuid, text, text, text, text, text) to authenticated, service_role;
comment on function public.mentions_occurrences(uuid, timestamptz, timestamptz, text, text, uuid, text, text, text, text, text) is
  'How many times the answers of mentions_list name the brand, under the same filters (00770, p_place 00792, p_form 00793). Security definer, for a person who can access the brand (can_access_brand), and for the service role, whose callers check the brand first; anyone else reads null.';

notify pgrst, 'reload schema';
