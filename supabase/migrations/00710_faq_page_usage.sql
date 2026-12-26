-- ============================================================================
-- 00710: FAQs share the month's content allowance (#3867)
-- ============================================================================
-- One row per page whose FAQ answers were written, counted per organization
-- per billing period. Every started group of pages (the server's
-- FAQ_PAGES_PER_CONTENT) uses one of plan.limits.maxOpportunitiesPerMonth,
-- beside opportunity_usage (00125): there is no allowance of its own. A
-- regenerated FAQ is a set of its own, so it counts again; suggesting
-- questions, editing and a write that failed don't (the server deletes the
-- row). A row outlives its set, so deleting a page's FAQ never hands it back.
-- Self-hosted instances aren't limited.
--
--   * approve_faq_sets(): a person's approval and what it uses, in one
--     transaction: all the pages asked for or none, so a page never waits for
--     its answers uncounted.
--   * claim_opportunity_usage() (00125) counts the FAQs too. Both hold the
--     same per-organization lock, so together they never pass the limit. A
--     server from before this calls it without the new argument, as before.
--
-- Schema only: a new, empty table and two functions.

create table if not exists public.faq_page_usage (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  set_id uuid unique references public.faq_sets(id) on delete set null,
  used_at timestamptz not null default now()
);

create index if not exists faq_page_usage_org_period_idx
  on public.faq_page_usage (organization_id, used_at);

alter table public.faq_page_usage enable row level security;
revoke all on table public.faq_page_usage from public, anon, authenticated;
grant all on table public.faq_page_usage to service_role;

create or replace function public.approve_faq_sets(
  p_brand_id uuid,
  p_set_ids uuid[],
  p_user_id uuid,
  p_since timestamptz,
  p_limit integer,
  p_pages_per_content integer
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_org uuid;
  v_ids uuid[];
  v_used integer;
  v_pages integer;
begin
  select b.organization_id into v_org from public.brands b where b.id = p_brand_id;
  if v_org is null then
    return 0;
  end if;
  perform pg_advisory_xact_lock(hashtext('opportunity_usage:' || v_org::text));

  select coalesce(array_agg(w.id), '{}') into v_ids
  from (
    select s.id
    from public.faq_sets s
    where s.id = any (p_set_ids)
      and s.brand_id = p_brand_id
      and s.status = 'review'
      and exists (select 1 from public.faq_items i where i.set_id = s.id and i.kind = 'chosen')
    for update of s
  ) w;

  -- -1: unlimited, nothing to count.
  if p_limit >= 0 then
    select count(*) into v_used
    from public.opportunity_usage u
    where u.organization_id = v_org and u.used_at >= p_since;
    select count(*) into v_pages
    from public.faq_page_usage u
    where u.organization_id = v_org and u.used_at >= p_since;
    if cardinality(v_ids) > 0
      and v_used + ceil((v_pages + cardinality(v_ids))::numeric / p_pages_per_content) > p_limit
    then
      return -1;
    end if;
    insert into public.faq_page_usage (organization_id, set_id)
    select v_org, id from unnest(v_ids) as id
    on conflict (set_id) do update set used_at = now();
  end if;

  update public.faq_sets s
  set status = 'approved', approved_by = p_user_id, approved_at = now(), error = null,
      attempts = 0, claimed_at = null, updated_at = now()
  where s.id = any (v_ids);
  return cardinality(v_ids);
end;
$$;

revoke all on function public.approve_faq_sets(uuid, uuid[], uuid, timestamptz, integer, integer)
  from public, anon, authenticated;
grant execute on function public.approve_faq_sets(uuid, uuid[], uuid, timestamptz, integer, integer)
  to service_role;

-- One function, not two of a name: a call by argument names must find one.
drop function if exists public.claim_opportunity_usage(uuid, timestamptz, integer, integer);
create or replace function public.claim_opportunity_usage(
  p_organization_id uuid,
  p_since timestamptz,
  p_limit integer,
  p_count integer,
  p_faq_pages_per_content integer default null
)
returns setof uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_used integer;
  v_faqs integer := 0;
  v_take integer;
begin
  perform pg_advisory_xact_lock(hashtext('opportunity_usage:' || p_organization_id::text));

  select count(*) into v_used
  from public.opportunity_usage u
  where u.organization_id = p_organization_id and u.used_at >= p_since;

  if p_faq_pages_per_content > 0 then
    select ceil(count(*)::numeric / p_faq_pages_per_content) into v_faqs
    from public.faq_page_usage f
    where f.organization_id = p_organization_id and f.used_at >= p_since;
  end if;

  v_take := greatest(0, least(p_count, p_limit - v_used - v_faqs));

  return query
    insert into public.opportunity_usage (organization_id)
    select p_organization_id from generate_series(1, v_take)
    returning id;
end;
$$;

revoke all on function public.claim_opportunity_usage(uuid, timestamptz, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.claim_opportunity_usage(uuid, timestamptz, integer, integer, integer)
  to service_role;

comment on function public.claim_opportunity_usage(uuid, timestamptz, integer, integer, integer) is
  'Atomically claims up to p_count of an organization''s monthly content allowance for opportunities (CONTENT-001), what its FAQ pages use of it left out (00710). Returns the claimed opportunity_usage ids.';

comment on table public.faq_page_usage is
  'Content › FAQs (#3867, 00710): a page whose answers were written, counted toward the month''s content allowance. Server only.';
comment on function public.approve_faq_sets(uuid, uuid[], uuid, timestamptz, integer, integer) is
  'Content › FAQs (#3867, 00710): approves a brand''s waiting sets and counts them toward the month''s content allowance (opportunity_usage''s), one for every started p_pages_per_content pages, all or none. Returns how many were approved, or -1 when the month hasn''t enough left. Service role only.';

notify pgrst, 'reload schema';
