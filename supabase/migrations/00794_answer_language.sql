-- ============================================================================
-- 00794: answers in another language than their prompt (#4237)
-- ============================================================================
-- Tracking now reads each answer's language from its text and compares it with
-- its prompt's (server lib/answer-language.js):
--
--   * prompt_results.answer_language: 'en', 'tr', … or null when it isn't clear.
--   * prompt_results.language_mismatch: true when it is surely another than the
--     prompt's, false when not or unclear, null when not read yet.
--   * mentions_prompt_daily counts both over every answer, naming you or not.
--   * mentions_answer_language: the card's read, per platform and market.
--   * mentions_language_prompts: the prompts with such an answer in a window,
--     so the answers list finds a rare one without walking every answer.
--   * mentions_list and mentions_occurrences take p_other_language, and
--     mentions_list gives the language of an answer in another one.
--
-- A label only: no score or count reads it. Schema and functions only: the new
-- columns have no default or a constant one, so no table is rewritten. Earlier
-- answers are filled by server/src/scripts/backfill-answer-shape.js.

set lock_timeout = '5s';

alter table public.prompt_results
  add column if not exists answer_language text,
  add column if not exists language_mismatch boolean;
comment on column public.prompt_results.answer_language is
  'The answer''s language read from its text, one of the interface''s 13 (#4237). Null: unclear, or not read yet (language_mismatch null too).';
comment on column public.prompt_results.language_mismatch is
  'Whether the answer came in another language than its prompt (#4237); false when unclear, null when saved before 00794 and not filled yet.';

alter table public.mentions_prompt_daily
  add column if not exists language_read  integer not null default 0,
  add column if not exists language_other integer not null default 0;

-- ─── Refresh: 00793's, with the language ────────────────────────────────────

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
    form_read, form_known, form_list, form_text, form_table,
    language_read, language_other)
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
    count(*) filter (where pr.mention_count > 0 and pr.mention_forms @> array['table']),
    -- Every answer, not only the ones naming the brand.
    count(*) filter (where pr.language_mismatch is not null),
    count(*) filter (where pr.language_mismatch)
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
-- Per platform and market: the answers read, and those in another language
-- than their prompt. Every answer counts, whether it names the brand or not.
-- The window and filters are mentions_overview's (00717); counted_from as in
-- mentions_answer_place (00792).

create or replace function public.mentions_answer_language(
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
  answers as materialized (
    select d.day, d.platform, d.region, d.answer_count as answers,
           d.language_read as read, d.language_other as other
    from public.mentions_prompt_daily d
    where not v_raw
      and d.brand_id = p_brand_id
      and d.prompt_id = any (v_ids)
      and d.day between v_day_from and v_day_to
      and (p_platform is null or d.platform = p_platform)
      and (p_region is null or d.region = p_region)
    union all
    select (pr.created_at at time zone 'utc')::date, pr.platform, pr.region, 1,
           (pr.language_mismatch is not null)::int,
           coalesce(pr.language_mismatch, false)::int
    from public.prompt_results pr
    where v_raw
      and pr.brand_id = p_brand_id
      and pr.prompt_id = any (v_ids)
      and pr.platform <> 'chatgpt-shopping'
      and pr.created_at >= v_start
      and pr.created_at < v_end
      and (p_platform is null or pr.platform = p_platform)
      and (p_region is null or pr.region = p_region)
  ),
  summed as (
    select platform, region, sum(read)::bigint as read, sum(other)::bigint as other
    from answers
    group by platform, region
    having sum(read) > 0
  )
  select jsonb_build_object(
    'counted_from', case when exists (select 1 from answers where read < answers)
                    then (select min(day) from answers where read > 0) end,
    'read', (select coalesce(sum(read), 0) from summed),
    'other', (select coalesce(sum(other), 0) from summed),
    'rows', coalesce((
      select jsonb_agg(to_jsonb(s) order by s.other desc, s.read desc, s.platform, s.region)
      from summed s), '[]'::jsonb)
  )
  into v_result;

  return v_result;
end;
$$;

revoke execute on function public.mentions_answer_language(
  uuid, timestamptz, timestamptz, text, text, uuid, text) from public, anon;
grant execute on function public.mentions_answer_language(
  uuid, timestamptz, timestamptz, text, text, uuid, text) to authenticated, service_role;
comment on function public.mentions_answer_language(uuid, timestamptz, timestamptz, text, text, uuid, text) is
  'How many answers came in another language than their prompt, per platform and market, for a window (#4237). Security definer, for a person who can access the brand (can_access_brand), and for the service role, whose callers check the brand first; anyone else reads null.';

-- ─── The prompts with such an answer ────────────────────────────────────────
-- From the rollups by day, and from the answers themselves for the last day,
-- whose rollups may not be refreshed yet.

create or replace function public.mentions_language_prompts(
  p_brand_id  uuid,
  p_date_from timestamptz default null,
  p_date_to   timestamptz default null,
  p_search    text        default null
)
returns setof uuid
language sql
stable
security definer
set search_path to 'public'
as $$
  with marked as (
  select d.prompt_id
  from public.mentions_prompt_daily d
  where (auth.role() is not distinct from 'service_role' or public.can_access_brand(p_brand_id))
    and d.brand_id = p_brand_id
    and d.language_other > 0
    and (p_date_from is null or d.day >= (p_date_from at time zone 'utc')::date)
    and (p_date_to is null or d.day <= (p_date_to at time zone 'utc')::date)
  union
  select pr.prompt_id
  from public.prompt_results pr
  where (auth.role() is not distinct from 'service_role' or public.can_access_brand(p_brand_id))
    and pr.brand_id = p_brand_id
    and pr.created_at >= greatest(p_date_from, now() - interval '1 day')
    and (p_date_to is null or pr.created_at <= p_date_to)
    and pr.language_mismatch
    and pr.prompt_id is not null
  )
  select m.prompt_id
  from marked m
  join public.prompts p on p.id = m.prompt_id
  where nullif(btrim(p_search), '') is null
     or position(btrim(lower(p_search)) in lower(p.text)) > 0;
$$;

revoke execute on function public.mentions_language_prompts(
  uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.mentions_language_prompts(
  uuid, timestamptz, timestamptz, text) to authenticated, service_role;
comment on function public.mentions_language_prompts(uuid, timestamptz, timestamptz, text) is
  'The prompts with an answer in another language than theirs in a window (#4237). Security definer, for a person who can access the brand and for the service role; anyone else reads no rows.';

-- ─── The answers list, filtered by language ─────────────────────────────────
-- 00793's, with p_other_language; dropped first, as there.

drop function if exists public.mentions_list(
  uuid, timestamptz, timestamptz, text, text, uuid, text, text, text, text, text, integer, integer, text, text);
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
  p_form          text default null,
  p_other_language boolean default false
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
      and (not coalesce(p_other_language, false) or pr.language_mismatch)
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
           case when pr.language_mismatch then pr.answer_language end as other_language,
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
               'other_language', r.other_language,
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
  uuid, timestamptz, timestamptz, text, text, uuid, text, text, text, text, text, integer, integer, text, text, boolean) from public, anon;
grant execute on function public.mentions_list(
  uuid, timestamptz, timestamptz, text, text, uuid, text, text, text, text, text, integer, integer, text, text, boolean) to authenticated, service_role;
comment on function public.mentions_list(uuid, timestamptz, timestamptz, text, text, uuid, text, text, text, text, text, integer, integer, text, text, boolean) is
  'The Mentions table (MS-07, 00158; read from its index, 00239): one row per answer naming the brand, a page at a time, with the page''s filters, sorts and groups, and where in the answer the brand first appears (p_place, 00792) and how (p_form, 00793), or came in another language than its prompt (p_other_language, 00794). Security definer, for a person who can access the brand (00434, can_access_brand), and for the service role, whose callers check the brand first; anyone else reads null.';

drop function if exists public.mentions_occurrences(
  uuid, timestamptz, timestamptz, text, text, uuid, text, text, text, text, text);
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
  p_form          text default null,
  p_other_language boolean default false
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
      and (not coalesce(p_other_language, false) or pr.language_mismatch)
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
  uuid, timestamptz, timestamptz, text, text, uuid, text, text, text, text, text, boolean) from public, anon;
grant execute on function public.mentions_occurrences(
  uuid, timestamptz, timestamptz, text, text, uuid, text, text, text, text, text, boolean) to authenticated, service_role;
comment on function public.mentions_occurrences(uuid, timestamptz, timestamptz, text, text, uuid, text, text, text, text, text, boolean) is
  'How many times the answers of mentions_list name the brand, under the same filters (00770, p_place 00792, p_form 00793, p_other_language 00794). Security definer, for a person who can access the brand (can_access_brand), and for the service role, whose callers check the brand first; anyone else reads null.';

notify pgrst, 'reload schema';
