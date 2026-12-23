-- ============================================================================
-- 00671: Custom roles (#3649), part 2a: the database holds a custom role's writes
-- ============================================================================
-- 00670 added custom roles: a role on a Manager or Analyst base that holds
-- only some of what its base may do. Row-level security reads the base role,
-- so on its own it would still let a "Content editor" (a Manager without
-- prompts) change prompts. This migration makes the database refuse a
-- signed-in person's own write to a table that belongs to a permission their
-- custom role doesn't hold:
--
--   prompts  prompts, prompt_sets, topics, competitors, prompt_target_urls,
--            prompt_notes
--   drafts   content_opportunities, content_plan_marks, and deleting a draft
--            (content_drafts)
--   daily    Action Center work (actions, action_tasks, action_events) and
--            writing in the Content Editor (content_drafts, its sources and
--            inputs)
--
-- The rest of each permission (tracking, AI, publishing, agents, members,
-- billing, Site Audit runs) goes through the server with the service role,
-- which checks has_permission() itself (part 2b), as does Chat (part 2c).
--
-- Nothing changes for anyone without a custom role: the check runs only for
-- a person who has one (profiles.custom_role_id), so the built-in roles keep
-- exactly what their row-level policies give them today, silent no-ops
-- included. Nobody has a custom role yet. Writes by the service role (the
-- server, the workers) and by no one signed in are the server's own and
-- pass: it checks before it writes.
--
-- One check per statement (a statement-level trigger), not per row: a bulk
-- insert of a thousand prompts asks once. Only the statement the person ran
-- is checked: a cascade or another trigger it sets off follows a write that
-- was already allowed (pg_trigger_depth). Schema and functions only.

-- Whether the database refuses the caller's write for this permission: they
-- are signed in, it isn't the service role, they hold a custom role and the
-- role hasn't the permission. Security definer, as has_permission (00670):
-- it reads the caller's profile and role, nobody else's.
create or replace function public.custom_role_denies(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and coalesce(auth.role(), '') <> 'service_role'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.custom_role_id is not null
    )
    and not public.has_permission(p_permission);
$$;

-- Every role that can reach these tables' triggers runs it, anon included: a
-- write by no one signed in gets false at once and meets the row rules as
-- before, rather than a "permission denied" from the trigger.
revoke all on function public.custom_role_denies(text) from public;
grant execute on function public.custom_role_denies(text) to anon, authenticated, service_role;

comment on function public.custom_role_denies(text) is
  'Custom roles (00671): whether the signed-in caller holds a custom role without the permission, so their own write is refused. False for the service role, for no one signed in and for everyone without a custom role.';

-- The trigger: refuses the statement when custom_role_denies(its permission).
-- The permission is the trigger's argument.
create or replace function public.enforce_custom_role_permission()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Only the person's own statement: what it sets off in turn (a foreign
  -- key's cascade, another table's trigger) follows a write already allowed.
  if pg_catalog.pg_trigger_depth() > 1 then
    return null;
  end if;
  if public.custom_role_denies(tg_argv[0]) then
    raise exception 'Your role does not allow this (%).', tg_argv[0]
      using errcode = '42501', hint = 'custom_role:' || tg_argv[0];
  end if;
  return null;
end;
$$;

comment on function public.enforce_custom_role_permission() is
  'Custom roles (00671): a statement trigger that refuses a signed-in person''s write when their custom role lacks the permission named in the trigger''s argument.';

-- ─── prompts ────────────────────────────────────────────────────────────────

drop trigger if exists prompts_custom_role_prompts on public.prompts;
create trigger prompts_custom_role_prompts
  before insert or update or delete on public.prompts
  for each statement execute function public.enforce_custom_role_permission('prompts');

drop trigger if exists prompt_sets_custom_role_prompts on public.prompt_sets;
create trigger prompt_sets_custom_role_prompts
  before insert or update or delete on public.prompt_sets
  for each statement execute function public.enforce_custom_role_permission('prompts');

drop trigger if exists topics_custom_role_prompts on public.topics;
create trigger topics_custom_role_prompts
  before insert or update or delete on public.topics
  for each statement execute function public.enforce_custom_role_permission('prompts');

drop trigger if exists competitors_custom_role_prompts on public.competitors;
create trigger competitors_custom_role_prompts
  before insert or update or delete on public.competitors
  for each statement execute function public.enforce_custom_role_permission('prompts');

drop trigger if exists prompt_target_urls_custom_role_prompts on public.prompt_target_urls;
create trigger prompt_target_urls_custom_role_prompts
  before insert or update or delete on public.prompt_target_urls
  for each statement execute function public.enforce_custom_role_permission('prompts');

drop trigger if exists prompt_notes_custom_role_prompts on public.prompt_notes;
create trigger prompt_notes_custom_role_prompts
  before insert or update or delete on public.prompt_notes
  for each statement execute function public.enforce_custom_role_permission('prompts');

-- ─── drafts ─────────────────────────────────────────────────────────────────

drop trigger if exists content_opportunities_custom_role_drafts on public.content_opportunities;
create trigger content_opportunities_custom_role_drafts
  before insert or update or delete on public.content_opportunities
  for each statement execute function public.enforce_custom_role_permission('drafts');

drop trigger if exists content_plan_marks_custom_role_drafts on public.content_plan_marks;
create trigger content_plan_marks_custom_role_drafts
  before insert or update or delete on public.content_plan_marks
  for each statement execute function public.enforce_custom_role_permission('drafts');

drop trigger if exists content_drafts_custom_role_drafts on public.content_drafts;
create trigger content_drafts_custom_role_drafts
  before delete on public.content_drafts
  for each statement execute function public.enforce_custom_role_permission('drafts');

-- ─── daily ──────────────────────────────────────────────────────────────────

drop trigger if exists actions_custom_role_daily on public.actions;
create trigger actions_custom_role_daily
  before insert or update or delete on public.actions
  for each statement execute function public.enforce_custom_role_permission('daily');

drop trigger if exists action_tasks_custom_role_daily on public.action_tasks;
create trigger action_tasks_custom_role_daily
  before insert or update or delete on public.action_tasks
  for each statement execute function public.enforce_custom_role_permission('daily');

drop trigger if exists action_events_custom_role_daily on public.action_events;
create trigger action_events_custom_role_daily
  before insert or update or delete on public.action_events
  for each statement execute function public.enforce_custom_role_permission('daily');

drop trigger if exists content_drafts_custom_role_daily on public.content_drafts;
create trigger content_drafts_custom_role_daily
  before insert or update on public.content_drafts
  for each statement execute function public.enforce_custom_role_permission('daily');

drop trigger if exists content_draft_sources_custom_role_daily on public.content_draft_sources;
create trigger content_draft_sources_custom_role_daily
  before insert or update or delete on public.content_draft_sources
  for each statement execute function public.enforce_custom_role_permission('daily');

drop trigger if exists content_draft_inputs_custom_role_daily on public.content_draft_inputs;
create trigger content_draft_inputs_custom_role_daily
  before insert or update or delete on public.content_draft_inputs
  for each statement execute function public.enforce_custom_role_permission('daily');
