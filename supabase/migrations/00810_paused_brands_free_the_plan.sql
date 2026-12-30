-- ============================================================================
-- 00810: A paused brand's prompts leave the plan's count
-- ============================================================================
-- Pausing a brand (brands.is_active = false, 00020) stops its tracking, but
-- its prompts stay active and went on using the plan's prompt locations and
-- platform slots. The plan limits what is tracked, not what is saved, so a
-- paused brand's prompts no longer count:
--
--   * org_prompt_location_usage (maxPrompts) and org_platform_slot_usage
--     (slots): 00677's definitions, with paused brands left out.
--   * prompt_usage_summary: the account's active prompts and locations on the
--     usage cards leave them out too (00390's definition). The brand's own
--     counts and the number of brands stay as they were.
--
-- Resuming a brand is measured by the web app (setBrandActive): the brand's
-- newest prompts past the plan's room wait (00535), so pausing one brand,
-- filling its room and resuming it can't get past the limit.
--
-- Functions only: no row is touched, and create or replace keeps the grants.

set lock_timeout = '5s';

create or replace function public.org_prompt_location_usage(p_organization_id uuid)
returns table (brand_id uuid, locations bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with per_brand as (
    select b.id,
           (
             coalesce(sum(greatest(coalesce(array_length(p.regions, 1), 0), 1) * p.daily_runs)
               filter (where not w.weekly), 0)
             + ceil(coalesce(sum(greatest(coalesce(array_length(p.regions, 1), 0), 1))
               filter (where w.weekly), 0)::numeric / public.weekly_prompt_divisor())
           )::bigint as locations
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    join public.brands b on b.id = ps.brand_id
    join public.organizations o on o.id = b.organization_id
    cross join lateral (
      select p.tracking_frequency = 'weekly'
             and public.weekly_tracking_allowed(o.plan, o.weekly_tracking) as weekly
    ) w
    where b.organization_id = p_organization_id
      and not b.is_demo
      and b.pitch_expires_at is null
      and b.is_active
      and p.is_active
      and (
        coalesce(auth.role(), '') = 'service_role'
        or exists (
          select 1 from public.profiles pf
          where pf.id = auth.uid() and pf.organization_id = p_organization_id
        )
      )
    group by b.id
  ),
  shown as (
    select
      case
        when coalesce(auth.role(), '') = 'service_role'
          or u.id in (select public.user_brand_ids())
        then u.id
      end as brand_id,
      u.locations
    from per_brand u
  )
  select s.brand_id, sum(s.locations)::bigint
  from shown s
  group by s.brand_id;
$$;

comment on function public.org_prompt_location_usage(uuid) is
  'Active prompt locations per brand for one org (#691, 00128): the plan-quota unit, one per region entry per active prompt, minimum one, times its runs a day (00638), a weekly prompt''s at a fifth (00659); paused prompts, paused brands (00810), pitch projects (00677) and the demo brand (00380) don''t count. Security definer (00390): the whole organization for its members and the server, nothing for anyone else; the brands the caller can''t access come back as one row with a null brand_id.';

create or replace function public.org_platform_slot_usage(p_organization_id uuid)
returns table (platform text, slots bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select pl.platform,
         (
           coalesce(sum(greatest(coalesce(array_length(p.regions, 1), 0), 1) * p.daily_runs)
             filter (where not w.weekly), 0)
           + ceil(coalesce(sum(greatest(coalesce(array_length(p.regions, 1), 0), 1))
             filter (where w.weekly), 0)::numeric / public.weekly_prompt_divisor())
         )::bigint
  from public.prompts p
  join public.prompt_sets ps on ps.id = p.prompt_set_id
  join public.brands b on b.id = ps.brand_id
  join public.organizations o on o.id = b.organization_id
  cross join lateral (
    select p.tracking_frequency = 'weekly'
           and public.weekly_tracking_allowed(o.plan, o.weekly_tracking) as weekly
  ) w
  cross join lateral unnest(p.platforms) as pl(platform)
  where b.organization_id = p_organization_id
    and not b.is_demo
    and b.pitch_expires_at is null
    and b.is_active
    and p.is_active
    and (
      coalesce(auth.role(), '') = 'service_role'
      or exists (
        select 1 from public.profiles pf
        where pf.id = auth.uid() and pf.organization_id = p_organization_id
      )
    )
  group by pl.platform;
$$;

comment on function public.org_platform_slot_usage(uuid) is
  'Tracking slots in use per platform for one org (00564): the locations of its active prompts on each platform, counted as org_prompt_location_usage counts them; paused brands (00810), pitch projects (00677) and the demo brand (00380) don''t count. For the organization''s members and the server; nothing for anyone else.';

create or replace function public.prompt_usage_summary(p_brand_id uuid)
returns table (
  brand_active integer,
  brand_paused integer,
  account_active integer,
  account_brands integer,
  account_locations integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce(bc.active_prompts, 0),
    coalesce(bc.paused_prompts, 0),
    coalesce(acct.active_prompts, 0)::integer,
    (
      select count(*)
      from public.brands b2
      where b2.organization_id = b.organization_id
        and not b2.is_demo
    )::integer,
    coalesce(acct.active_locations, 0)::integer
  from public.brands b
  left join public.prompt_usage_counters bc on bc.brand_id = b.id
  left join lateral (
    select sum(c.active_prompts) as active_prompts, sum(c.active_locations) as active_locations
    from public.prompt_usage_counters c
    join public.brands cb on cb.id = c.brand_id
    where c.organization_id = b.organization_id
      and not cb.is_demo
      and cb.is_active
  ) acct on true
  where b.id = p_brand_id
    and (coalesce(auth.role(), '') = 'service_role' or public.can_access_brand(b.id));
$$;

comment on function public.prompt_usage_summary(uuid) is
  'One brand''s active/paused prompts and its account''s active prompts, brands and active prompt locations, from prompt_usage_counters only (PROMPT-012); the account''s prompts and locations leave out the demo brand (00380) and paused brands (00810). Security definer (00390): for the server or a person who can access the brand; the account totals count every brand.';

notify pgrst, 'reload schema';
