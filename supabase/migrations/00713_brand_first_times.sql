-- ============================================================================
-- 00713: a brand's first times in AI (#3849)
-- ============================================================================
-- Visibility › Overview shows a new brand four first times, each with its day
-- and its proof: the first AI bot that read the site, the first answer that
-- names the brand, the first that cites its site, and the first visit from
-- an AI answer.
--
--   * brand_first_times: one row per first time reached, written once and
--     never changed. The rows it is found in don't stay: a deleted prompt
--     takes its answers along, a change of domains counts citations again,
--     bot visits are kept 90 days (400 as daily counters), and Google
--     Analytics' first sync brings older days in later. `proof` keeps the
--     little the card shows of it.
--   * read_brand_first_times(brand): looks for the ones not reached yet, keeps
--     what it finds, and returns them all with whether the AI bot logs and the
--     visit sources are connected. An existing brand is filled at its first
--     read, from what is still stored; nothing is filled here.
--
-- Only what happened since the brand was added counts. A source that keeps
-- days, not times (the bot counters, Google Analytics), counts from the day
-- after: on the day itself it can't tell before from after.
--
-- Every read is one brand's, on an index it has: insights_brand_daily finds
-- the day of the first cited answer, so prompt_results is read from there
-- only; its mentions have a partial index of their own.
--
-- Schema and functions only: a new, empty table.

create table if not exists public.brand_first_times (
  brand_id uuid not null references public.brands(id) on delete cascade,
  kind text not null check (kind in ('bot', 'mention', 'citation', 'visit')),
  reached_at timestamptz not null,
  -- Known to the day only (bot counters, Google Analytics).
  day_only boolean not null default false,
  proof jsonb not null default '{}'::jsonb check (jsonb_typeof(proof) = 'object'),
  created_at timestamptz not null default now(),
  primary key (brand_id, kind)
);

alter table public.brand_first_times enable row level security;
revoke all on table public.brand_first_times from anon, authenticated;
grant select on table public.brand_first_times to authenticated;
grant all on table public.brand_first_times to service_role;

drop policy if exists "brand_first_times: member select" on public.brand_first_times;
create policy "brand_first_times: member select"
  on public.brand_first_times
  for select
  to authenticated
  using (brand_id in (select public.user_brand_ids()));

comment on table public.brand_first_times is
  'A brand''s first times in AI (#3849, 00713): first AI bot, mention, citation and visit since the brand was added, each written once by read_brand_first_times and never changed.';

create or replace function public.read_brand_first_times(p_brand_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public'
set plan_cache_mode to 'force_custom_plan'
as $$
declare
  v_brand public.brands%rowtype;
  v_since timestamptz;
  v_day date;
  v_have text[];
  v_from timestamptz;
  v_at timestamptz;
  v_other_day date;
  v_proof jsonb;
  v_ga boolean;
begin
  if not public.can_access_brand(p_brand_id)
    and auth.role() is distinct from 'service_role' then
    return null;
  end if;

  select * into v_brand from public.brands b where b.id = p_brand_id;
  -- The demo brand's sample data is older than the brand itself.
  if not found or v_brand.is_demo then
    return null;
  end if;
  v_since := v_brand.created_at;
  v_day := (v_since at time zone 'utc')::date;

  select coalesce(array_agg(f.kind), '{}') into v_have
  from public.brand_first_times f
  where f.brand_id = p_brand_id;

  -- The first AI bot: its request while it is kept, else its day's counter.
  if not 'bot' = any (v_have) then
    v_at := null;
    select e.occurred_at,
      jsonb_build_object('bot', e.bot, 'type', e.bot_type, 'page', nullif(e.page, '(other)'),
        'status', e.status)
    into v_at, v_proof
    from public.ai_bot_events e
    where e.brand_id = p_brand_id and e.occurred_at >= v_since
    order by e.occurred_at
    limit 1;

    select min(d.day) into v_other_day
    from public.ai_bot_daily d
    where d.brand_id = p_brand_id and d.day > v_day;

    if v_other_day is not null
      and (v_at is null or v_other_day < (v_at at time zone 'utc')::date) then
      insert into public.brand_first_times (brand_id, kind, reached_at, day_only, proof)
      select p_brand_id, 'bot', d.day::timestamp at time zone 'utc', true,
        jsonb_build_object('bot', d.bot, 'type', d.bot_type, 'page', nullif(d.page, '(other)'))
      from public.ai_bot_daily d
      where d.brand_id = p_brand_id and d.day = v_other_day
      order by (d.page = '(other)'), d.hits desc, d.bot, d.page
      limit 1
      on conflict do nothing;
    elsif v_at is not null then
      insert into public.brand_first_times (brand_id, kind, reached_at, proof)
      values (p_brand_id, 'bot', v_at, v_proof)
      on conflict do nothing;
    end if;
  end if;

  -- The first answer that names the brand (idx_prompt_results_brand_mentions),
  -- with the words around the name. ChatGPT Shopping is left out, as in every
  -- Visibility read.
  if not 'mention' = any (v_have) then
    insert into public.brand_first_times (brand_id, kind, reached_at, proof)
    select p_brand_id, 'mention', r.created_at,
      jsonb_build_object(
        'result_id', r.id, 'prompt_id', r.prompt_id, 'prompt', left(p.text, 500),
        'platform', r.platform, 'model', r.model_used, 'region', r.region,
        'position', r.mention_position, 'of', r.mentioned_entity_count,
        'quote', substr(r.response, r.cut, 360),
        'quote_start', r.cut = 1,
        'quote_end', char_length(r.response) < r.cut + 360
      )
    from (
      select pr.*,
        greatest(1, strpos(lower(pr.response), lower(v_brand.name)) - 140) as cut
      from public.prompt_results pr
      where pr.brand_id = p_brand_id
        and pr.mention_count > 0
        and pr.platform <> 'chatgpt-shopping'
      order by pr.created_at
      limit 1
    ) r
    join public.prompts p on p.id = r.prompt_id
    on conflict do nothing;
  end if;

  -- The first answer that cites the brand's site. Few answers may: the daily
  -- figures say from which day to read, else from their last one on.
  if not 'citation' = any (v_have) then
    select coalesce(
      min(d.day) filter (where d.citation_answers > 0),
      max(d.day)
    )::timestamp at time zone 'utc'
    into v_from
    from public.insights_brand_daily d
    where d.brand_id = p_brand_id;

    insert into public.brand_first_times (brand_id, kind, reached_at, proof)
    select p_brand_id, 'citation', r.created_at,
      jsonb_build_object(
        'result_id', r.id, 'prompt_id', r.prompt_id, 'prompt', left(p.text, 500),
        'platform', r.platform, 'model', r.model_used, 'region', r.region,
        'position', r.citation_position,
        'url', (
          select left(regexp_replace(c.value ->> 'url', '[?#].*$', ''), 1000)
          from jsonb_array_elements(
            case when jsonb_typeof(r.citations) = 'array' then r.citations else '[]'::jsonb end
          ) with ordinality c(value, n)
          cross join lateral (
            select lower(substring(c.value ->> 'url' from '^(?:[a-zA-Z]+://)?(?:www\.)?([^/:?#]+)')) as host
          ) h
          join public.brand_domains bd on bd.brand_id = p_brand_id
          cross join lateral (
            select lower(substring(bd.domain from '^(?:[a-zA-Z]+://)?(?:www\.)?([^/:?#]+)')) as own
          ) o
          where h.host = o.own or right(h.host, char_length(o.own) + 1) = '.' || o.own
          order by c.n
          limit 1
        )
      )
    from (
      select pr.*
      from public.prompt_results pr
      where pr.brand_id = p_brand_id
        and pr.created_at >= coalesce(v_from, v_since)
        and pr.citation_count > 0
        and pr.platform <> 'chatgpt-shopping'
      order by pr.created_at
      limit 1
    ) r
    join public.prompts p on p.id = r.prompt_id
    on conflict do nothing;
  end if;

  v_ga := nullif(v_brand.ga_property_id, '') is not null
    and exists (
      select 1
      from public.brand_integrations bi
      join public.integration_accounts a on a.id = bi.account_id
      where bi.brand_id = p_brand_id
        and bi.provider = 'google-analytics'
        and a.status = 'connected'
    );

  -- The first visit from an AI answer: the snippet's (the pageviews that
  -- start a visit), or an earlier day Google Analytics reports one on. The
  -- page's path only, nothing about the visitor.
  if not 'visit' = any (v_have) then
    v_at := null;
    select l.created_at,
      jsonb_build_object('source', 'snippet', 'platform', l.source_platform,
        'page', left(public.normalize_page_path(l.url), 1000))
    into v_at, v_proof
    from public.ai_traffic_logs l
    where l.brand_id = p_brand_id and l.visit_of is null and l.created_at >= v_since
    order by l.created_at
    limit 1;

    select min(g.date) into v_other_day
    from public.ga_ai_traffic_stats g
    where g.brand_id = p_brand_id and g.date > v_day and g.sessions > 0;

    if v_other_day is not null
      and (v_at is null or v_other_day < (v_at at time zone 'utc')::date) then
      insert into public.brand_first_times (brand_id, kind, reached_at, day_only, proof)
      select p_brand_id, 'visit', g.date::timestamp at time zone 'utc', true,
        jsonb_build_object('source', 'google_analytics', 'platform', g.platform,
          'page', case when g.landing_page not in ('', '(not set)')
            then left(public.normalize_page_path(g.landing_page), 1000) end)
      from public.ga_ai_traffic_stats g
      where g.brand_id = p_brand_id and g.date = v_other_day and g.sessions > 0
      order by g.sessions desc, g.platform nulls last, g.landing_page
      limit 1
      on conflict do nothing;
    elsif v_at is not null then
      insert into public.brand_first_times (brand_id, kind, reached_at, proof)
      values (p_brand_id, 'visit', v_at, v_proof)
      on conflict do nothing;
    end if;
  end if;

  return jsonb_build_object(
    'since', v_since,
    'bots_connected', exists (
      select 1 from public.ai_bot_connections c
      where c.brand_id = p_brand_id and c.revoked_at is null
    ),
    -- The snippet as AI Traffic finds it: on the home page (00433), or by a
    -- visit it ever sent.
    'visits_connected', v_ga or v_brand.snippet_found_at is not null or exists (
      select 1 from public.ai_traffic_logs l
      where l.brand_id = p_brand_id and l.visit_of is null
    ),
    'first', coalesce((
      select jsonb_object_agg(f.kind, jsonb_build_object(
        'at', f.reached_at,
        'day_only', f.day_only,
        'proof', case
          -- A deleted prompt's answer can't be opened: its proof stays, the link goes.
          when f.proof ? 'result_id' and not exists (
            select 1 from public.prompt_results pr
            where pr.id = (f.proof ->> 'result_id')::uuid
          ) then f.proof - 'result_id' - 'prompt_id'
          else f.proof
        end
      ))
      from public.brand_first_times f
      where f.brand_id = p_brand_id
    ), '{}'::jsonb)
  );
end;
$$;

revoke all on function public.read_brand_first_times(uuid) from public, anon;
grant execute on function public.read_brand_first_times(uuid) to authenticated, service_role;

comment on function public.read_brand_first_times(uuid) is
  'A brand''s first times in AI (#3849, 00713): finds and keeps the ones not reached yet, once each, and returns them with whether the AI bot logs and the visit sources are connected; null for a brand the caller can''t see and for the demo brand.';

notify pgrst, 'reload schema';
