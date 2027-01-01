-- ============================================================================
-- 00830: move a brand to another account
-- ============================================================================
-- Ansvisor staff prepare a brand in one workspace and hand it over to the
-- customer's own. move_brand_to_organization(...) does it in one transaction:
-- either everything moves or nothing does.
--
-- Most of a brand's data hangs on its brand_id alone and follows the brand by
-- itself. What this function decides is the rest:
--
-- 1. Follows the brand: rows that also name the workspace and describe the
--    brand (alerts, dashboards, shipped work, favorite sites, …).
-- 2. Stays with the old workspace: its chats, files, memory, activity log and
--    usage counters. They keep its organization_id, which their row-level
--    security checks, so the new workspace never reads them. Chats and files
--    lose their brand_id, so their owners can still open them.
-- 3. Is set aside, because its row-level security asks only for the brand: the
--    team's notes, who may open the brand, notification settings, report
--    recipients and the contacts read from its HubSpot. Kept in brand_move_kept and put back if the brand returns.
-- 4. Ends: share links, integrations, their credentials, webhooks and Google
--    properties. They are the old workspace's own accounts and are connected
--    again by whoever has the brand. Never copied to brand_move_kept.
--
-- A brand with work running is refused ('busy'), so nothing writes to it, or
-- is billed to the wrong workspace, half-way.
--
-- The brand arrives paused with p_pause (its tracking, and every prompt), and
-- the new workspace turns on what its own rights allow.
--
-- Service role only. New tables with both brand_id and organization_id have to
-- be named here: web/src/lib/brand-move-migration.test.ts fails until they are.
--
-- Schema and functions only, applied in seconds: two empty tables; no row of
-- an existing table is changed.

set lock_timeout = '5s';

-- ── 1. The moves ────────────────────────────────────────────────────────────
create table if not exists public.brand_moves (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  from_organization_id uuid references public.organizations (id) on delete set null,
  to_organization_id uuid references public.organizations (id) on delete set null,
  staff_email text not null,
  paused boolean not null,
  -- The later move that brought the brand back.
  returned_by uuid references public.brand_moves (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists brand_moves_brand_idx
  on public.brand_moves (brand_id, created_at desc);
create index if not exists brand_moves_from_idx
  on public.brand_moves (from_organization_id, created_at desc);
create index if not exists brand_moves_to_idx
  on public.brand_moves (to_organization_id, created_at desc);

alter table public.brand_moves enable row level security;
revoke all on table public.brand_moves from anon, authenticated;
grant select, insert, update, delete on table public.brand_moves to service_role;

comment on table public.brand_moves is
  'Brands moved between workspaces by Ansvisor staff (00830). Service role only.';

create table if not exists public.brand_move_kept (
  id bigint generated always as identity primary key,
  move_id uuid not null references public.brand_moves (id) on delete cascade,
  table_name text not null,
  row_data jsonb not null
);

create index if not exists brand_move_kept_move_idx on public.brand_move_kept (move_id);

alter table public.brand_move_kept enable row level security;
revoke all on table public.brand_move_kept from anon, authenticated;
grant select, insert, update, delete on table public.brand_move_kept to service_role;

comment on table public.brand_move_kept is
  'The old workspace''s own rows about a moved brand (00830), put back if the brand returns to it. Never holds credentials. Service role only.';

-- ── 2. A dashboard follows its brand ────────────────────────────────────────
-- As before, a dashboard's brand, organization and creator can't change; its
-- organization may only become its brand's own, which it already is for
-- every write but a brand's move.
create or replace function public.dashboards_keep_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.brand_id is distinct from old.brand_id
    or new.created_by is distinct from old.created_by
    or (
      new.organization_id is distinct from old.organization_id
      and not exists (
        select 1 from public.brands b
        where b.id = new.brand_id and b.organization_id = new.organization_id
      )
    ) then
    raise exception 'A dashboard''s brand, organization and creator can''t change'
      using errcode = '42501';
  end if;
  -- Only its creator makes a dashboard private or shares it with the team.
  if new.visibility is distinct from old.visibility
    and old.created_by is distinct from auth.uid()
    and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the creator of a dashboard changes who sees it'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ── 3. Why a brand can't move now ───────────────────────────────────────────
create or replace function public.brand_work_running(p_brand_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1 from public.tracking_runs r
      where r.brand_id = p_brand_id and r.completed_at is null
        and r.started_at > now() - interval '3 hours'
    ) or exists (
      select 1 from public.cloro_pending_tasks c
      where c.brand_id = p_brand_id and c.submitted_at > now() - interval '3 hours'
    ) then 'tracking'
    when exists (
      select 1 from public.jobs j
      where j.brand_id = p_brand_id and j.status in ('waiting', 'active')
        and j.created_at > now() - interval '1 day'
    ) or exists (
      select 1 from public.keyword_imports k
      where k.brand_id = p_brand_id and k.status in ('uploading', 'grouping', 'writing')
        and k.updated_at > now() - interval '1 day'
    ) or exists (
      select 1 from public.prompt_fills f
      where f.brand_id = p_brand_id and f.status = 'writing'
        and f.updated_at > now() - interval '1 day'
    ) or exists (
      select 1 from public.content_draft_queue q
      where q.brand_id = p_brand_id and q.status in ('preparing', 'waiting', 'writing')
        and q.updated_at > now() - interval '1 day'
    ) or exists (
      select 1 from public.chat_agent_runs a
      where a.brand_id = p_brand_id and a.status in ('queued', 'running')
        and a.queued_at > now() - interval '1 day'
    ) then 'jobs'
  end;
$$;

revoke all on function public.brand_work_running(uuid) from public, anon, authenticated;
grant execute on function public.brand_work_running(uuid) to service_role;

-- ── 4. The move ─────────────────────────────────────────────────────────────
create or replace function public.move_brand_to_organization(
  p_brand_id uuid,
  p_from_organization_id uuid,
  p_to_organization_id uuid,
  p_staff_email text,
  p_pause boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_brand public.brands%rowtype;
  v_move uuid;
  v_back uuid;
  v_busy text;
  v_slug text;
  v_table text;
  v_row record;
  v_columns text;
  v_prompts integer;
begin
  -- One move of a brand at a time; nobody edits the brand meanwhile.
  select * into v_brand from public.brands
  where id = p_brand_id and organization_id = p_from_organization_id
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_brand.is_demo then
    return jsonb_build_object('ok', false, 'reason', 'demo_brand');
  end if;
  if v_brand.pitch_expires_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'pitch_project');
  end if;
  if p_to_organization_id = p_from_organization_id then
    return jsonb_build_object('ok', false, 'reason', 'same_account');
  end if;
  perform 1 from public.organizations where id = p_to_organization_id for share;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'account_not_found');
  end if;
  v_busy := public.brand_work_running(p_brand_id);
  if v_busy is not null then
    return jsonb_build_object('ok', false, 'reason', 'busy', 'busy', v_busy);
  end if;

  insert into public.brand_moves
    (brand_id, from_organization_id, to_organization_id, staff_email, paused)
  values
    (p_brand_id, p_from_organization_id, p_to_organization_id, p_staff_email, p_pause)
  returning id into v_move;

  -- (3) Set aside: only the brand guards these rows.
  foreach v_table in array array[
    'brand_notes', 'member_brands', 'team_brands', 'notification_preferences', 'pulse_settings',
    'hubspot_ai_contacts', 'hubspot_ai_deals'
  ] loop
    execute format(
      'with gone as (delete from public.%I t where t.brand_id = $1 returning t.*)
       insert into public.brand_move_kept (move_id, table_name, row_data)
       select $2, %L, to_jsonb(gone) from gone', v_table, v_table)
    using p_brand_id, v_move;
  end loop;

  -- (2) Chats and files stay openable for their owners, without the brand.
  foreach v_table in array array['chat_conversations', 'chat_files'] loop
    execute format(
      'with changed as (
         update public.%I t set brand_id = null
         where t.brand_id = $1 and t.organization_id = $3 returning t.id)
       insert into public.brand_move_kept (move_id, table_name, row_data)
       select $2, %L, jsonb_build_object(''id'', id) from changed', v_table, v_table)
    using p_brand_id, v_move, p_from_organization_id;
  end loop;

  -- The old workspace's own automation no longer works on the brand.
  update public.chat_schedules set enabled = false
  where brand_id = p_brand_id and organization_id = p_from_organization_id and enabled;
  update public.chat_agent_runs
  set status = 'stopped', stop_reason = 'brand_gone', finished_at = coalesce(finished_at, now())
  where brand_id = p_brand_id and organization_id = p_from_organization_id
    and status in ('queued', 'running', 'needs_you', 'paused_cap');
  update public.warehouse_exports set status = 'paused'
  where organization_id = p_from_organization_id and brand_ids = array[p_brand_id];
  update public.warehouse_exports set brand_ids = array_remove(brand_ids, p_brand_id)
  where organization_id = p_from_organization_id
    and p_brand_id = any (brand_ids) and cardinality(brand_ids) > 1;
  update public.invitations set brand_ids = array_remove(brand_ids, p_brand_id)
  where organization_id = p_from_organization_id and p_brand_id = any (brand_ids);
  update public.sso_connections set brand_ids = array_remove(brand_ids, p_brand_id)
  where organization_id = p_from_organization_id and p_brand_id = any (brand_ids);

  -- (4) Links people outside hold stop opening.
  update public.report_share_links l set revoked_at = now()
  from public.reports r
  where r.id = l.report_id and r.brand_id = p_brand_id and l.revoked_at is null;
  update public.dashboard_share_links l set revoked_at = now()
  from public.dashboards d
  where d.id = l.dashboard_id and d.brand_id = p_brand_id and l.revoked_at is null;
  update public.content_share_links set revoked_at = now()
  where brand_id = p_brand_id and revoked_at is null;
  update public.answer_exports set expires_at = now()
  where brand_id = p_brand_id and (expires_at is null or expires_at > now());
  update public.trash_items set expires_at = now()
  where brand_id = p_brand_id and expires_at > now();

  -- Connections and their credentials.
  delete from public.brand_integrations where brand_id = p_brand_id;
  delete from public.brand_cms_connections where brand_id = p_brand_id;
  delete from public.brand_bing_webmaster where brand_id = p_brand_id;
  delete from public.webhook_deliveries where brand_id = p_brand_id;
  delete from public.webhook_configs where brand_id = p_brand_id;
  delete from public.ads_accounts where brand_id = p_brand_id;
  delete from public.shopify_oauth_states where brand_id = p_brand_id;
  delete from public.catalog_source_credentials c
  using public.catalog_sources s
  where s.id = c.source_id and s.brand_id = p_brand_id;
  update public.shopify_installs i set source_id = null
  from public.catalog_sources s
  where s.id = i.source_id and s.brand_id = p_brand_id;
  update public.ai_bot_connections set revoked_at = now()
  where brand_id = p_brand_id and revoked_at is null;

  -- The old workspace's people and author profiles leave the brand's work.
  delete from public.content_author_defaults where brand_id = p_brand_id;
  update public.content_drafts
  set author_id = null, reviewer_id = null, conversation_id = null
  where brand_id = p_brand_id
    and (author_id is not null or reviewer_id is not null or conversation_id is not null);
  update public.actions set assignee_id = null
  where brand_id = p_brand_id and assignee_id is not null;
  update public.brand_playbook_steps set assignee_id = null
  where brand_id = p_brand_id and assignee_id is not null;

  -- Paused first, so the new workspace never counts them.
  if p_pause then
    update public.prompts p set is_active = false, waiting_since = null
    from public.prompt_sets s
    where s.id = p.prompt_set_id and s.brand_id = p_brand_id
      and (p.is_active or p.waiting_since is not null);
    get diagnostics v_prompts = row_count;
  end if;

  -- A slug is unique in its workspace.
  v_slug := v_brand.slug;
  if exists (
    select 1 from public.brands
    where organization_id = p_to_organization_id and slug = v_slug
  ) then
    v_slug := v_slug || '-' || substr(p_brand_id::text, 1, 8);
  end if;

  update public.brands
  set organization_id = p_to_organization_id,
      slug = v_slug,
      is_active = is_active and not p_pause,
      owner_id = null,
      client_group = null,
      client_logo_path = null,
      gsc_property = null,
      gsc_shopping_property = null,
      gsc_pages_backfilled_property = null,
      ga_property_id = null
  where id = p_brand_id;

  -- (1) What describes the brand and also names its workspace.
  foreach v_table in array array[
    'ads_ad_drafts', 'brand_change_alert_settings', 'brand_change_alerts',
    'brand_favorite_sites', 'brand_visibility_alerts', 'brand_youtube_channels',
    'brand_youtube_videos', 'content_draft_deliveries', 'dashboards', 'keyword_imports',
    'ship_events'
  ] loop
    execute format('update public.%I set organization_id = $2 where brand_id = $1', v_table)
    using p_brand_id, p_to_organization_id;
  end loop;

  -- The plan's prompts in use, counted for the workspace the brand is in now.
  perform public.refresh_prompt_usage_counters(array[p_brand_id]);

  -- Back where it was: that workspace's own rows are put back. A row whose
  -- person left since is left out.
  select id into v_back from public.brand_moves
  where brand_id = p_brand_id and from_organization_id = p_to_organization_id
    and returned_by is null and id <> v_move
  order by created_at desc limit 1;
  if v_back is not null then
    for v_row in
      select table_name, row_data from public.brand_move_kept where move_id = v_back order by id
    loop
      begin
        if v_row.table_name in ('chat_conversations', 'chat_files') then
          execute format(
            'update public.%I set brand_id = $1 where id = $2 and organization_id = $3 and brand_id is null',
            v_row.table_name)
          using p_brand_id, (v_row.row_data ->> 'id')::uuid, p_to_organization_id;
        else
          -- A generated column is worked out again, never written.
          select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_columns
          from pg_catalog.pg_attribute a
          where a.attrelid = format('public.%I', v_row.table_name)::regclass
            and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';
          execute format(
            'insert into public.%1$I (%2$s) overriding system value
             select %2$s from jsonb_populate_record(null::public.%1$I, $1)
             on conflict do nothing', v_row.table_name, v_columns)
          using v_row.row_data;
        end if;
      exception when foreign_key_violation or check_violation then
        null;
      end;
    end loop;
    delete from public.brand_move_kept where move_id = v_back;
    update public.brand_moves set returned_by = v_move where id = v_back;
  end if;

  insert into public.staff_account_changes (organization_id, staff_email, action, details)
  select o.id, p_staff_email, o.action,
    jsonb_build_object(
      'before', jsonb_build_object('brand_id', p_brand_id, 'brand_name', v_brand.name,
        'organization_id', p_from_organization_id),
      'after', jsonb_build_object('brand_id', p_brand_id, 'brand_name', v_brand.name,
        'organization_id', p_to_organization_id, 'paused', p_pause))
  from (values
    (p_from_organization_id, 'brand_moved_out'),
    (p_to_organization_id, 'brand_moved_in')
  ) as o (id, action);

  return jsonb_build_object(
    'ok', true, 'move_id', v_move, 'returned', v_back is not null,
    'prompts_paused', coalesce(v_prompts, 0));
end;
$$;

revoke all on function public.move_brand_to_organization(uuid, uuid, uuid, text, boolean)
  from public, anon, authenticated;
grant execute on function public.move_brand_to_organization(uuid, uuid, uuid, text, boolean)
  to service_role;

comment on function public.move_brand_to_organization(uuid, uuid, uuid, text, boolean) is
  'Moves a brand with its data to another workspace (00830), or back. All or nothing. Ansvisor staff only, through the server.';

-- ── 5. The staff's log takes the move ───────────────────────────────────────
-- Not valid, as 00765 has it: old rows aren't read, new ones are checked.
alter table public.staff_account_changes
  drop constraint if exists staff_account_changes_action_check;

alter table public.staff_account_changes
  add constraint staff_account_changes_action_check
  check (action in (
    'contract_plan_assigned',
    'contract_plan_changed',
    'contract_plan_removed',
    'agency_plans_turned_on',
    'agency_plans_turned_off',
    'brand_sentiment_turned_off',
    'brand_sentiment_turned_on',
    'brand_stopped',
    'brand_started',
    'account_stopped',
    'account_started',
    'plan_limit_changed',
    'automation_settings_changed',
    'daily_runs_changed',
    'sso_connected',
    'sso_changed',
    'sso_disconnected',
    'weekly_tracking_changed',
    'pitch_extended',
    'pitch_ended',
    'pitch_deleted',
    'prompt_writing_changed',
    'brand_moved_out',
    'brand_moved_in'
  )) not valid;

notify pgrst, 'reload schema';
