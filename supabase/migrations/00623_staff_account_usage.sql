-- ============================================================================
-- 00623: what each workspace and brand used, for the staff Accounts page
-- ============================================================================
-- Ansvisor staff see, on the staff Accounts page (/dashboard/admin/accounts,
-- 00618), what a workspace and each of its brands used in a period: the AI
-- answers tracking collected, the metered AI calls and what we paid for
-- them, content drafts, content opportunities and site audits. The page
-- turns it into an estimate of what the workspace costs us (an answer rate
-- set on the server, never in the code, plus the AI spend recorded here).
--
-- staff_account_usage(org ids, since) returns one row per workspace and
-- brand, and one with no brand for what isn't tied to one of the
-- workspace's brands (Chat, briefs, an AI call whose prompt, action or draft
-- is gone). The demo brand is left out, as the plan leaves it out. An AI
-- call paid with the customer's own key counts as a use but costs us
-- nothing.
--
-- Everything it reads is already recorded and indexed for these reads:
-- prompt_results (brand_id, created_at), prompt_improve_usage and
-- site_audit_usage (organization_id, used_at), content_drafts and
-- content_opportunities (brand_id, created_at). Service role only, like
-- staff_organizations_by_email (00618).
--
-- Schema only (CLAUDE.md rule 2): one function, nothing filled or indexed.

create or replace function public.staff_account_usage(p_org_ids uuid[], p_since timestamptz)
returns table (
  organization_id uuid,
  brand_id uuid,
  answers bigint,
  ai_uses bigint,
  ai_cost_usd numeric,
  content_drafts bigint,
  opportunities bigint,
  site_audits bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with org_brands as (
    select b.id as b_id, b.organization_id as org_id
    from public.brands b
    where b.organization_id = any (p_org_ids)
      and b.is_demo = false
  ),
  usage_rows as (
    -- The AI answers tracking collected for the brand.
    select ob.org_id, ob.b_id,
           count(*)::bigint as n_answers, 0::bigint as n_ai, 0::numeric as cost,
           0::bigint as n_drafts, 0::bigint as n_opps, 0::bigint as n_audits
    from org_brands ob
    join public.prompt_results r on r.brand_id = ob.b_id
    where r.created_at >= p_since
    group by ob.org_id, ob.b_id

    union all

    -- Metered AI calls: the brand of their prompt, action or draft, when it
    -- is one of the workspace's own brands.
    select u.organization_id, ob.b_id,
           0, count(*)::bigint, coalesce(sum(u.cost_usd) filter (where not u.own_key), 0),
           0, 0, 0
    from public.prompt_improve_usage u
    left join public.prompts p on p.id = u.prompt_id
    left join public.prompt_sets ps on ps.id = p.prompt_set_id
    left join public.actions a on a.id = u.action_id
    left join public.content_drafts d on d.id = u.content_draft_id
    left join org_brands ob
      on ob.b_id = coalesce(ps.brand_id, a.brand_id, d.brand_id)
     and ob.org_id = u.organization_id
    where u.organization_id = any (p_org_ids)
      and u.used_at >= p_since
    group by u.organization_id, ob.b_id

    union all

    -- The suggestions' relevance checks, metered apart.
    select s.organization_id, ob.b_id,
           0, count(*)::bigint, coalesce(sum(s.cost_usd), 0),
           0, 0, 0
    from public.suggestion_relevance_usage s
    left join org_brands ob
      on ob.b_id = s.brand_id
     and ob.org_id = s.organization_id
    where s.organization_id = any (p_org_ids)
      and s.used_at >= p_since
    group by s.organization_id, ob.b_id

    union all

    select ob.org_id, ob.b_id, 0, 0, 0, count(*)::bigint, 0, 0
    from org_brands ob
    join public.content_drafts d on d.brand_id = ob.b_id
    where d.created_at >= p_since
    group by ob.org_id, ob.b_id

    union all

    select ob.org_id, ob.b_id, 0, 0, 0, 0, count(*)::bigint, 0
    from org_brands ob
    join public.content_opportunities o on o.brand_id = ob.b_id
    where o.created_at >= p_since
    group by ob.org_id, ob.b_id

    union all

    -- Site audits charged to the plan, by the audited brand.
    select su.organization_id, ob.b_id, 0, 0, 0, 0, 0, count(*)::bigint
    from public.site_audit_usage su
    left join public.site_audits sa on sa.id = su.audit_id
    left join org_brands ob
      on ob.b_id = sa.brand_id
     and ob.org_id = su.organization_id
    where su.organization_id = any (p_org_ids)
      and su.used_at >= p_since
    group by su.organization_id, ob.b_id
  )
  select ur.org_id, ur.b_id,
         sum(ur.n_answers)::bigint, sum(ur.n_ai)::bigint, sum(ur.cost),
         sum(ur.n_drafts)::bigint, sum(ur.n_opps)::bigint, sum(ur.n_audits)::bigint
  from usage_rows ur
  group by ur.org_id, ur.b_id
$$;

revoke all on function public.staff_account_usage(uuid[], timestamptz) from public, anon, authenticated;
grant execute on function public.staff_account_usage(uuid[], timestamptz) to service_role;

comment on function public.staff_account_usage(uuid[], timestamptz) is
  'What each workspace and its brands used since a time (AI answers, metered AI calls and their cost to us, content drafts, opportunities, site audits), for Ansvisor staff''s Accounts page. A row with no brand holds what is not tied to one. Service role only (00623).';
