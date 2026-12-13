-- ============================================================================
-- 00617: is a way of measuring customers from AI visits ready? One answer
-- ============================================================================
-- Conversion setup, part 5 (owner, 13 Dec 2026): once the tracking snippet
-- sees AI visits and the brand measures no customer from them yet, its admins
-- and managers are pointed to set one up: a set-up step in Getting started
-- and the Playbook, a line on Today and one in the weekly summary e-mail.
-- Once a source is ready, all of it goes. Each of them reads this function,
-- so "a source is ready" is decided here only; a later way of measuring (a
-- new source) joins `sources` and `ready` here.
--
-- conversion_setup_facts(brand) returns one jsonb:
--   * first_visit_at: the snippet's first AI visit (ai_traffic_logs), null
--     before any;
--   * visits_7d: the AI visits of the last 7 days, counted as AI Traffic
--     counts visits (the pageviews that start one, visit_of null, AT-003);
--   * sources, each true when that way is ready:
--       - conversions: conversions from AI visits are on (00286) and at
--         least one has been stored, or a test conversion came in
--         (conversion_test_at, 00615); a thank-you page's conversions
--         (00616) are stored conversions too;
--       - google_analytics: Analytics is connected for the brand and mapped
--         to a property (as lib/brand-integrations.ts reads it), and has
--         reported a key event or a purchase in an AI session
--         (ga_ai_traffic_stats);
--       - hubspot: HubSpot is connected for the brand (as the Revenue ledger
--         reads it, 00612);
--       - shopify: the Shopify pixel has sent an order;
--   * ready: any of the sources.
--
-- Security definer, for a person who can access the brand (can_access_brand)
-- and for the service role (the weekly summary e-mail, MCP), as
-- ai_revenue_ledger (00612); anyone else reads null, as does a brand that
-- isn't there.
--
-- Schema and functions only (CLAUDE.md rule 2): no row is written and no
-- index is added. Every read is one brand's, on an index it has:
-- ai_traffic_logs by its visits (brand_id, created_at desc, visit_of null),
-- ai_traffic_events by its conversions (brand_id, occurred_at desc),
-- ga_ai_traffic_stats by (brand_id, date desc) and brand_integrations by its
-- primary key.

create or replace function public.conversion_setup_facts(p_brand_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_enabled boolean;
  v_tested boolean;
  v_ga_property boolean;
  v_first timestamptz;
  v_visits integer;
  v_conversions boolean;
  v_ga boolean;
  v_hubspot boolean;
  v_shopify boolean;
begin
  if not public.can_access_brand(p_brand_id)
    and auth.role() is distinct from 'service_role' then
    return null;
  end if;

  select b.conversions_enabled, nullif(b.ga_property_id, '') is not null,
    b.conversion_test_at is not null
  into v_enabled, v_ga_property, v_tested
  from public.brands b
  where b.id = p_brand_id;
  if not found then
    return null;
  end if;

  -- The visits: the pageviews that start one (idx_ai_traffic_logs_brand_visits).
  select min(l.created_at)
  into v_first
  from public.ai_traffic_logs l
  where l.brand_id = p_brand_id
    and l.visit_of is null;

  select count(*)
  into v_visits
  from public.ai_traffic_logs l
  where l.brand_id = p_brand_id
    and l.visit_of is null
    and l.created_at >= now() - interval '7 days';

  v_conversions := coalesce(v_enabled, false) and (
    v_tested
    or exists (
      select 1
      from public.ai_traffic_events e
      where e.brand_id = p_brand_id
        and e.kind = 'conversion'
    )
  );

  v_shopify := exists (
    select 1
    from public.ai_traffic_events e
    where e.brand_id = p_brand_id
      and e.kind = 'conversion'
      and e.origin = 'shopify'
  );

  v_ga := v_ga_property
    and exists (
      select 1
      from public.brand_integrations bi
      join public.integration_accounts a on a.id = bi.account_id
      where bi.brand_id = p_brand_id
        and bi.provider = 'google-analytics'
        and a.status = 'connected'
    )
    and exists (
      select 1
      from public.ga_ai_traffic_stats g
      where g.brand_id = p_brand_id
        and (g.key_events > 0 or g.transactions > 0 or g.purchase_revenue > 0)
    );

  v_hubspot := exists (
    select 1
    from public.brand_integrations bi
    join public.integration_accounts a on a.id = bi.account_id
    where bi.brand_id = p_brand_id
      and bi.provider = 'hubspot'
      and a.status = 'connected'
  );

  return jsonb_build_object(
    'first_visit_at', v_first,
    'visits_7d', v_visits,
    'sources', jsonb_build_object(
      'conversions', v_conversions,
      'google_analytics', v_ga,
      'hubspot', v_hubspot,
      'shopify', v_shopify
    ),
    'ready', v_conversions or v_ga or v_hubspot or v_shopify
  );
end;
$$;

revoke all on function public.conversion_setup_facts(uuid) from public, anon;
grant execute on function public.conversion_setup_facts(uuid) to authenticated, service_role;

comment on function public.conversion_setup_facts(uuid) is
  'Conversion setup (00617): the snippet''s first AI visit, the AI visits of the last 7 days, and which way of measuring customers from AI visits is ready (conversions, Google Analytics, HubSpot, the Shopify pixel). The one place that decides a source is ready.';
