-- ============================================================================
-- 00838: Influencers: the people and communities AI answers cite
-- ============================================================================
-- Execution gets an Influencers page: the channels, writers and communities
-- behind the social, video and blog addresses a brand's AI answers cite.
-- Which creator an address belongs to is read from the address itself
-- (web/src/lib/creators/address.ts); the functions below only count.
--
--   * brand_creators: the creators a brand follows, how far the contact is,
--     a note, and accounts an editor joined as one person. No contact
--     details: no e-mail, no follower counts. It names the brand only, so
--     its rows go with a brand that moves to another account (00830).
--   * youtube_video_channels: which channel a cited video is on, from
--     YouTube's public oEmbed answer, kept so each video is asked once. The
--     same for every brand; the server alone reads and writes it.
--   * citation_creator_urls: the cited addresses on those sites, with the
--     answers citing each in the window and in the days before it, from the
--     daily rollups.
--   * citation_creator_stats: for groups of addresses (a creator each), the
--     distinct answers citing any of them, those naming the brand and each
--     competitor, and the prompts they answer.
--
-- The functions are security definer because citation_urls has no select
-- policy, and read nothing unless the caller can access the brand or is the
-- service role. Schema and functions only: both tables start empty.

set lock_timeout = '5s';

create table if not exists public.brand_creators (
  brand_id uuid not null references public.brands (id) on delete cascade,
  -- As address.ts writes it: the channel, a colon and the handle.
  creator_key text not null
    constraint brand_creators_key check (char_length(creator_key) between 3 and 300),
  channel text not null
    constraint brand_creators_channel check (char_length(channel) between 1 and 40),
  label text not null
    constraint brand_creators_label check (char_length(label) between 1 and 300),
  url text not null
    constraint brand_creators_url check (url ~ '^https?://' and char_length(url) <= 2048),
  -- False for an account kept only because it is joined to another.
  followed boolean not null default true,
  stage text not null default 'following'
    constraint brand_creators_stage check (
      stage in ('following', 'contacted', 'replied', 'agreed', 'live')
    ),
  -- The day their piece about the brand went out: results compare around it.
  live_on date,
  note text not null default ''
    constraint brand_creators_note check (char_length(note) <= 500),
  -- The same person's main account, when an editor joined the two.
  joined_to text
    constraint brand_creators_joined check (joined_to is null or joined_to <> creator_key),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (brand_id, creator_key)
);

alter table public.brand_creators enable row level security;
revoke all on table public.brand_creators from anon, authenticated;
grant select, insert, update, delete on table public.brand_creators to authenticated;
grant all on table public.brand_creators to service_role;

drop policy if exists "brand_creators: member read" on public.brand_creators;
create policy "brand_creators: member read"
  on public.brand_creators
  for select
  to authenticated
  using (brand_id in (select public.user_brand_ids()));

drop policy if exists "brand_creators: admin/manager write" on public.brand_creators;
create policy "brand_creators: admin/manager write"
  on public.brand_creators
  for all
  to authenticated
  using (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid() and p.role in ('admin', 'manager')
    )
    and public.can_access_brand(brand_id)
  )
  with check (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid() and p.role in ('admin', 'manager')
    )
    and public.can_access_brand(brand_id)
  );

create or replace trigger brand_creators_refuse_demo_brand_writes
  before insert or update or delete on public.brand_creators
  for each row execute function public.refuse_demo_brand_writes();

comment on table public.brand_creators is
  'Influencers (00838): the creators a brand follows, the contact''s stage and note, and accounts joined as one person. No contact details.';

create table if not exists public.youtube_video_channels (
  video_id text primary key
    constraint youtube_video_channels_id check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  -- Null when YouTube names no channel (a private or removed video).
  channel_name text,
  channel_url text,
  checked_at timestamptz not null default now()
);

alter table public.youtube_video_channels enable row level security;
-- Service role only: no policies.
revoke all on table public.youtube_video_channels from anon, authenticated;
grant all on table public.youtube_video_channels to service_role;

comment on table public.youtube_video_channels is
  'The channel each cited YouTube video is on (00838), from YouTube''s public oEmbed answer. Public facts shared by every brand; server only.';

create or replace function public.citation_creator_urls(
  p_brand_id uuid,
  p_day_from date,
  p_day_to date,
  p_previous_from date,
  p_rank_to date,
  p_domains text[],
  p_limit integer default 4000
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
as $$
declare
  result jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  with per_url as materialized (
    select d.url_id,
           coalesce(sum(d.results) filter (where d.day >= p_day_from), 0)::bigint as answers,
           coalesce(sum(d.results) filter (where d.day < p_day_from), 0)::bigint as previous,
           coalesce(sum(d.results) filter (where d.day > p_day_to - 7), 0)::bigint as week,
           coalesce(sum(d.results) filter (
             where d.day > p_day_to - 14 and d.day <= p_day_to - 7), 0)::bigint as week_before,
           -- The page orders its platforms by these days, which move once a week.
           coalesce(sum(d.results) filter (
             where d.day > p_rank_to - 30 and d.day <= p_rank_to), 0)::bigint as ranked,
           array_agg(distinct d.model_used) filter (
             where d.day >= p_day_from and d.model_used is not null) as models
    from public.citation_url_daily d
    where d.brand_id = p_brand_id
      and d.day between p_previous_from and p_day_to
    group by d.url_id
  ),
  listed as (
    select p.*, cu.url, cu.title
    from per_url p
    join public.citation_urls cu on cu.id = p.url_id
    where exists (
      select 1 from unnest(p_domains) e
      where cu.domain = e or right(cu.domain, length(e) + 1) = '.' || e
    )
    order by p.answers desc, p.previous desc, cu.url
    limit least(greatest(coalesce(p_limit, 4000), 1), 10000)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', l.url_id, 'url', l.url, 'title', l.title,
           'answers', l.answers, 'previous', l.previous,
           'week', l.week, 'week_before', l.week_before, 'ranked', l.ranked,
           'models', coalesce(to_jsonb(l.models), '[]'::jsonb)
         ) order by l.answers desc, l.previous desc, l.url), '[]'::jsonb)
  into result
  from listed l;

  return result;
end;
$$;

revoke all on function public.citation_creator_urls(uuid, date, date, date, date, text[], integer)
  from public, anon;
grant execute on function public.citation_creator_urls(uuid, date, date, date, date, text[], integer)
  to authenticated, service_role;

comment on function public.citation_creator_urls(uuid, date, date, date, date, text[], integer) is
  'Influencers (00838): a brand''s cited addresses on the given sites (subdomains count) with the answers citing each in the window, in the days before it, in its last two weeks and in the 30 days ending p_rank_to, from the daily rollups. For a person who can access the brand, and the service role. Anyone else reads null.';

create or replace function public.citation_creator_stats(
  p_brand_id uuid,
  p_date_from timestamptz,
  p_date_to timestamptz,
  p_groups jsonb,
  p_with_prompts boolean default false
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
  result jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  with groups as materialized (
    select distinct g.key, i.value::bigint as url_id
    from jsonb_each(case when jsonb_typeof(p_groups) = 'object' then p_groups else '{}'::jsonb end) g,
    lateral jsonb_array_elements_text(
      case when jsonb_typeof(g.value) = 'array' then g.value else '[]'::jsonb end
    ) i
    where i.value ~ '^[0-9]{1,18}$'
  ),
  cited as materialized (
    select distinct g.key, c.prompt_result_id as rid
    from groups g
    join public.prompt_result_citations c on c.url_id = g.url_id and c.brand_id = p_brand_id
    where c.created_at >= p_date_from and c.created_at < p_date_to
  ),
  -- Each answer once, by its key: LIMIT 1 keeps the planner from starting at
  -- the brand's answers (00611).
  answers as materialized (
    select c.rid, r.named, r.prompt_id, r.model_used, r.rivals
    from (select distinct rid from cited) c
    cross join lateral (
      select coalesce(pr.mention_count, 0) > 0 as named,
             pr.prompt_id, pr.model_used, pr.competitor_mentions as rivals
      from public.prompt_results pr
      where pr.id = c.rid
        and pr.brand_id = p_brand_id
        and pr.platform <> 'chatgpt-shopping'
      limit 1
    ) r
  ),
  totals as (
    select c.key,
           count(*)::bigint as answers,
           (count(*) filter (where a.named))::bigint as named,
           count(distinct a.prompt_id)::bigint as prompts,
           array_agg(distinct a.model_used) filter (where a.model_used is not null) as models,
           mode() within group (order by p.topic_id) as topic_id
    from cited c
    join answers a on a.rid = c.rid
    left join public.prompts p on p.id = a.prompt_id
    group by c.key
  ),
  rivals as (
    select c.key, x.e ->> 'competitor_id' as id, count(distinct c.rid)::bigint as answers
    from cited c
    join answers a on a.rid = c.rid,
    lateral jsonb_array_elements(
      case when jsonb_typeof(a.rivals) = 'array' then a.rivals else '[]'::jsonb end
    ) x(e)
    where coalesce((x.e ->> 'mention_count')::numeric, 0) > 0
      and x.e ->> 'competitor_id' is not null
    group by c.key, x.e ->> 'competitor_id'
  ),
  per_prompt as (
    select c.key, a.prompt_id, p.text,
           count(*)::bigint as answers,
           (count(*) filter (where a.named))::bigint as named,
           array_agg(distinct a.model_used) filter (where a.model_used is not null) as models
    from cited c
    join answers a on a.rid = c.rid
    join public.prompts p on p.id = a.prompt_id
    where p_with_prompts
    group by c.key, a.prompt_id, p.text
  )
  select coalesce(jsonb_object_agg(t.key, jsonb_build_object(
           'answers', t.answers,
           'named', t.named,
           'prompts', t.prompts,
           'models', coalesce(to_jsonb(t.models), '[]'::jsonb),
           'topic', (select tp.name from public.topics tp where tp.id = t.topic_id),
           'rivals', coalesce((
             select jsonb_object_agg(r.id, r.answers) from rivals r where r.key = t.key
           ), '{}'::jsonb),
           'prompt_list', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', pp.prompt_id, 'text', pp.text, 'answers', pp.answers,
                      'named', pp.named, 'models', coalesce(to_jsonb(pp.models), '[]'::jsonb)
                    ) order by pp.answers desc, pp.text)
             from per_prompt pp where pp.key = t.key
           ), '[]'::jsonb)
         )), '{}'::jsonb)
  into result
  from totals t;

  return result;
end;
$$;

revoke all on function public.citation_creator_stats(uuid, timestamptz, timestamptz, jsonb, boolean)
  from public, anon;
grant execute on function public.citation_creator_stats(uuid, timestamptz, timestamptz, jsonb, boolean)
  to authenticated, service_role;

comment on function public.citation_creator_stats(uuid, timestamptz, timestamptz, jsonb, boolean) is
  'Influencers (00838): for groups of cited addresses ({key: [citation_urls.id]}), the distinct answers of the window citing any of them, those naming the brand and each competitor (by id), and the prompts they answer. For a person who can access the brand, and the service role. Anyone else reads null.';

reset lock_timeout;

notify pgrst, 'reload schema';
