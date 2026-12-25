-- ============================================================================
-- 00710: the month's FAQ pages (#3867)
-- ============================================================================
-- One row per page whose FAQ answers were written, counted per organization
-- per billing period against plan.limits.maxFaqPagesPerMonth (Starter 10,
-- Growth 50). A regenerated FAQ is a set of its own, so it counts again;
-- suggesting questions, editing and a write that failed don't (the server
-- deletes the row). A row outlives its set, so deleting a page's FAQ never
-- hands its slot back. Self-hosted instances aren't limited.
--
--   * approve_faq_sets(): a person's approval and the slots it takes, in one
--     transaction under a per-organization lock: all the pages asked for or
--     none, so two people approving at once never pass the limit and a page
--     never waits for its answers without its slot.
--
-- Schema only: a new, empty table and one function.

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
  p_limit integer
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
begin
  select b.organization_id into v_org from public.brands b where b.id = p_brand_id;
  if v_org is null then
    return 0;
  end if;
  perform pg_advisory_xact_lock(hashtext('faq_page_usage:' || v_org::text));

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
    from public.faq_page_usage u
    where u.organization_id = v_org and u.used_at >= p_since;
    if v_used + cardinality(v_ids) > p_limit then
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

revoke all on function public.approve_faq_sets(uuid, uuid[], uuid, timestamptz, integer)
  from public, anon, authenticated;
grant execute on function public.approve_faq_sets(uuid, uuid[], uuid, timestamptz, integer)
  to service_role;

comment on table public.faq_page_usage is
  'Content › FAQs (#3867, 00710): a page whose answers were written, against the plan''s FAQ pages a month. Server only.';
comment on function public.approve_faq_sets(uuid, uuid[], uuid, timestamptz, integer) is
  'Content › FAQs (#3867, 00710): approves a brand''s waiting sets and takes a monthly FAQ page for each, all or none. Returns how many were approved, or -1 when the month hasn''t enough left. Service role only.';

notify pgrst, 'reload schema';
