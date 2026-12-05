-- ============================================================================
-- 00584: Playbooks (Action Center's first tab)
-- ============================================================================
-- A brand runs one playbook: a goal picked from three for its site type
-- (web/src/lib/playbooks/definitions.ts), walked through in four phases. Its
-- steps tick themselves from the brand's data, as Getting started's do
-- (00196), so only what the data can't show is kept here:
--   - brand_playbooks: the goal picked, when, by whom, and what was measured
--     when it started (the prompts tracked, the goal's value), so a step
--     like "track 30 new prompts" and the goal's change read against it;
--   - brand_playbook_steps: a step given to a person, skipped, or its page
--     opened from it (the day-14 report: the data can't show it's been read).
-- Option and step keys are the web's: not enums, so a new one takes no
-- migration. Switching the goal keeps the steps done (they're the data's).
--
-- Two new empty tables: applies in seconds. Members read; admins and
-- managers write, as Getting started (00197). The demo brand's sample data
-- keeps none (00381).

create table if not exists public.brand_playbooks (
  brand_id uuid primary key references public.brands(id) on delete cascade,
  option text not null check (option ~ '^[a-z_]{1,40}$'),
  started_at timestamptz not null default now(),
  started_by uuid references public.profiles(id) on delete set null,
  -- What was measured when the playbook started: { prompts, goal }.
  baseline jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

comment on table public.brand_playbooks is
  'Playbooks (Action Center): the goal a brand runs (an option of its site type''s playbook, web/src/lib/playbooks), since when, and what was measured then.';

create table if not exists public.brand_playbook_steps (
  brand_id uuid not null references public.brands(id) on delete cascade,
  step text not null check (step ~ '^[a-z_]{1,40}$'),
  assignee_id uuid references public.profiles(id) on delete set null,
  skipped_at timestamptz,
  opened_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (brand_id, step)
);

comment on table public.brand_playbook_steps is
  'Playbooks (Action Center): a step given to a person, skipped, or opened from the playbook. Done is never stored: the brand''s data shows it.';

create or replace trigger brand_playbooks_updated_at
  before update on public.brand_playbooks
  for each row execute function public.handle_updated_at();

create or replace trigger brand_playbook_steps_updated_at
  before update on public.brand_playbook_steps
  for each row execute function public.handle_updated_at();

alter table public.brand_playbooks enable row level security;
alter table public.brand_playbook_steps enable row level security;

create policy "brand_playbooks: member select"
  on public.brand_playbooks
  for select
  using (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
    )
  );

create policy "brand_playbooks: admin/manager insert"
  on public.brand_playbooks
  for insert
  with check (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
        and p.role = any (array['admin'::public.user_role, 'manager'::public.user_role])
    )
  );

create policy "brand_playbooks: admin/manager update"
  on public.brand_playbooks
  for update
  using (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
        and p.role = any (array['admin'::public.user_role, 'manager'::public.user_role])
    )
  )
  with check (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
        and p.role = any (array['admin'::public.user_role, 'manager'::public.user_role])
    )
  );

create policy "brand_playbook_steps: member select"
  on public.brand_playbook_steps
  for select
  using (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
    )
  );

create policy "brand_playbook_steps: admin/manager insert"
  on public.brand_playbook_steps
  for insert
  with check (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
        and p.role = any (array['admin'::public.user_role, 'manager'::public.user_role])
    )
  );

create policy "brand_playbook_steps: admin/manager update"
  on public.brand_playbook_steps
  for update
  using (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
        and p.role = any (array['admin'::public.user_role, 'manager'::public.user_role])
    )
  )
  with check (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
        and p.role = any (array['admin'::public.user_role, 'manager'::public.user_role])
    )
  );

create or replace trigger brand_playbooks_refuse_demo_brand_writes
  before insert or update or delete on public.brand_playbooks
  for each row execute function public.refuse_demo_brand_writes();

create or replace trigger brand_playbook_steps_refuse_demo_brand_writes
  before insert or update or delete on public.brand_playbook_steps
  for each row execute function public.refuse_demo_brand_writes();
