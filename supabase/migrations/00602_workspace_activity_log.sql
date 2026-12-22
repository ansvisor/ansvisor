-- ============================================================================
-- 00602: The workspace's activity log (growth plan items 15 and 16)
-- ============================================================================
-- Who changed what, and when, across the workspace: the team, brands,
-- prompts and the CMS. One row per change, written by the server alone
-- (lib/activity-log/record.ts in the web app, lib/activity-log.js in the
-- API server). Settings › Activity log lists it to Admins on Enterprise; the
-- rows are written on every plan. Schema and functions only: nothing is
-- backfilled, the log starts empty.
--
-- Built as Ads' log is (00530):
--
--   * Append-only, Admins and the service role included: the trigger refuses
--     every update, delete and truncate. Four ways out, each narrow:
--       - purge_workspace_activity_log(), the retention purge: rows older
--         than 18 months, for the service role only (the API server's daily
--         run calls it);
--       - the workspace itself deleted: its rows go with it (the foreign
--         key's cascade, once the organization is gone);
--       - a person deleted: actor_id is set to null and nothing else changes
--         (the foreign key's set null). The row stays;
--       - a brand deleted: brand_id is set to null and nothing else changes
--         (the foreign key's set null). The row stays, readable to those who
--         see every brand, as a workspace row is; brand.created and
--         brand.deleted keep its name in details. "Brand deleted" is written
--         with no brand_id: the brand is gone by then, and target_id names it.
--   * target_id has no foreign key: a row outlives its prompt or draft.
--   * details is short and safe: ids, counts, a role, a provider, a name of
--     a brand or a title. Never a token, a key or a person's details: the
--     check below refuses the obvious keys and e-mail addresses, the helpers
--     more.
--   * An Admin of the workspace reads its rows, a brand's rows while they can
--     access the brand, a row with no brand while they see every brand (as
--     Ads' log, 00530; Admins see every brand). Only the server inserts.

create table if not exists public.workspace_activity_log (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- Null for a workspace change (the team), and once the brand is deleted.
  brand_id uuid references public.brands (id) on delete set null,
  -- The person who made the change; null once their account is deleted.
  actor_id uuid references public.profiles (id) on delete set null,
  -- team.member_invited, brand.created, prompt.bulk_deleted…
  action text not null check (action ~ '^[a-z][a-z_]{1,39}\.[a-z][a-z_]{1,39}$'),
  -- What it changed: member, invitation, brand, prompt, draft, cms.
  target_type text check (target_type is null or target_type ~ '^[a-z][a-z_]{1,39}$'),
  target_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (target_id is null or target_type is not null),
  check (jsonb_typeof(details) = 'object' and octet_length(details::text) <= 2048),
  -- No key that names a secret or a person's details, and no e-mail address, anywhere in it.
  constraint workspace_activity_log_no_secrets_check check (
    not jsonb_path_exists(
      details,
      'strict $.** ? (@.type() == "object").keyvalue() ? (@.key like_regex "token|secret|passw|api_?key|authori[sz]ation|bearer|cookie|credential|private_?key|e_?mail|phone|first_?name|last_?name|full_?name|birth|ip_?addr|user_?agent" flag "i")'
    )
    and not jsonb_path_exists(
      details,
      'strict $.** ? (@.type() == "string" && @ like_regex "[^@[:space:]]+@[^@[:space:]]+\\.[a-z]{2,}" flag "i")'
    )
  )
);

-- The page: the workspace's rows newest first, or one person's.
create index if not exists workspace_activity_log_organization_created_idx
  on public.workspace_activity_log (organization_id, created_at desc, id desc);
create index if not exists workspace_activity_log_actor_created_idx
  on public.workspace_activity_log (organization_id, actor_id, created_at desc);
-- The foreign keys' set null, when a person or a brand is deleted.
create index if not exists workspace_activity_log_actor_idx
  on public.workspace_activity_log (actor_id)
  where actor_id is not null;
create index if not exists workspace_activity_log_brand_idx
  on public.workspace_activity_log (brand_id)
  where brand_id is not null;

comment on table public.workspace_activity_log is
  'The workspace''s activity log (00602): one row per change to the team, brands, prompts and the CMS: who, what, its target and short safe details. Append-only: the trigger refuses every update, delete and truncate, but for purge_workspace_activity_log() (rows older than 18 months), the workspace''s own deletion, and actor_id or brand_id set to null when the person or the brand is deleted. Admins read the workspace''s rows of the brands they can access; the server inserts.';

-- ─── Append-only ────────────────────────────────────────────────────────────

create or replace function public.workspace_activity_log_append_only()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    -- The retention purge: a row past 18 months, inside purge_workspace_activity_log().
    if current_setting('workspace.activity_log_purge', true) = 'on'
      and old.created_at < now() - interval '18 months' then
      return old;
    end if;
    -- The workspace deleted: the foreign key's cascade, once it is gone.
    if not exists (select 1 from public.organizations o where o.id = old.organization_id) then
      return old;
    end if;
  end if;
  -- A person or a brand deleted: the foreign keys' set null on actor_id or
  -- brand_id, and nothing else.
  if tg_op = 'UPDATE'
    and (new.actor_id is not distinct from old.actor_id or new.actor_id is null)
    and (new.brand_id is not distinct from old.brand_id or new.brand_id is null)
    and (new.actor_id is distinct from old.actor_id or new.brand_id is distinct from old.brand_id)
    and (to_jsonb(new) - 'actor_id' - 'brand_id') = (to_jsonb(old) - 'actor_id' - 'brand_id') then
    return new;
  end if;
  raise exception 'The workspace activity log is append-only: its rows cannot be changed or deleted'
    using errcode = '42501';
end;
$$;

drop trigger if exists workspace_activity_log_append_only on public.workspace_activity_log;
create trigger workspace_activity_log_append_only
  before update or delete on public.workspace_activity_log
  for each row execute function public.workspace_activity_log_append_only();

drop trigger if exists workspace_activity_log_no_truncate on public.workspace_activity_log;
create trigger workspace_activity_log_no_truncate
  before truncate on public.workspace_activity_log
  for each statement execute function public.workspace_activity_log_append_only();

-- The one purge path, for the retention job: rows older than p_before, which
-- must be at least 18 months ago, oldest first, p_limit at a time. Answers
-- how many it deleted.
create or replace function public.purge_workspace_activity_log(
  p_before timestamptz,
  p_limit integer default 5000
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer;
begin
  if p_before is null or p_before > now() - interval '18 months' then
    raise exception 'Workspace activity log rows are kept for at least 18 months';
  end if;
  perform set_config('workspace.activity_log_purge', 'on', true);
  delete from public.workspace_activity_log
  where id in (
    select id from public.workspace_activity_log
    where created_at < p_before
    order by created_at
    limit greatest(1, least(coalesce(p_limit, 5000), 10000))
  );
  get diagnostics v_deleted = row_count;
  perform set_config('workspace.activity_log_purge', 'off', true);
  return v_deleted;
end;
$$;

revoke all on function public.purge_workspace_activity_log(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.purge_workspace_activity_log(timestamptz, integer) to service_role;

-- ─── Who reads and writes ───────────────────────────────────────────────────
-- The service role reads and inserts, nothing more.

alter table public.workspace_activity_log enable row level security;

revoke all on table public.workspace_activity_log from anon, authenticated, service_role;
grant select on table public.workspace_activity_log to authenticated;
grant select, insert on table public.workspace_activity_log to service_role;

-- The workspace's Admins, while they belong to it; a brand's rows only while
-- they can access the brand, a row with no brand while they see every brand,
-- as Ads' log (00530). Admins see every brand (user_has_all_brands).
drop policy if exists "workspace_activity_log: admin select" on public.workspace_activity_log;
create policy "workspace_activity_log: admin select"
  on public.workspace_activity_log
  for select
  to authenticated
  using (
    organization_id in (
      select p.organization_id
      from public.profiles p
      where p.id = auth.uid()
        and p.role = 'admin'
    )
    and (
      brand_id in (select public.user_brand_ids())
      or (brand_id is null and (select public.user_has_all_brands()))
    )
  );

notify pgrst, 'reload schema';
