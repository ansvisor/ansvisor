-- ============================================================================
-- 00607: Visibility score alerts (growth plan, second 10, item 20)
-- ============================================================================
-- An agency with many brands can't open each one every morning. An Admin or
-- a Manager sets a brand's alert line, a Visibility score out of 100
-- (Settings › Notifications, "Visibility score alerts"). Once a day the
-- server works out the brand's score the way Portfolio and Visibility show
-- it (the last seven days, ai_visibility_aggregates_daily), and when it has
-- fallen below the line, the brand's people who keep "Visibility score
-- alert" on in Your e-mails get one e-mail.
--
--   * threshold: the line, a whole number from 1 to 100.
--   * alerted_at: when the e-mail for this fall went. While it is set no
--     other e-mail goes, however long the score stays below. The daily check
--     empties it once the score is back at the line or above, so the next
--     fall is told again. Saving a new line empties it too.
--   * last_score, checked_at: the daily check's latest score (null with no
--     answers in the week) and when it ran, shown beside the line.
--
-- One row per brand; no row is no alert. Members who may see the brand read
-- its row; Admins and Managers of its workspace who may see it add, change
-- and remove it. The daily check writes with the service role.
--
-- Schema only: a new, empty table, and the e-mail kinds a person may save
-- (00554, 00588) gain visibility_threshold.

create table if not exists public.brand_visibility_alerts (
  brand_id uuid primary key references public.brands (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  threshold smallint not null
    constraint brand_visibility_alerts_threshold_range check (threshold between 1 and 100),
  alerted_at timestamptz,
  last_score numeric(4, 1)
    constraint brand_visibility_alerts_score_range check (last_score between 0 and 100),
  checked_at timestamptz,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The daily check reads every row; a workspace's Settings page reads its own.
create index if not exists brand_visibility_alerts_org_idx
  on public.brand_visibility_alerts (organization_id);

drop trigger if exists trg_brand_visibility_alerts_updated_at on public.brand_visibility_alerts;
create trigger trg_brand_visibility_alerts_updated_at
  before update on public.brand_visibility_alerts
  for each row execute function public.handle_updated_at();

alter table public.brand_visibility_alerts enable row level security;
revoke all on table public.brand_visibility_alerts from anon, authenticated;
grant select, insert, update, delete on table public.brand_visibility_alerts to authenticated;
grant all on table public.brand_visibility_alerts to service_role;

drop policy if exists "brand_visibility_alerts: member read" on public.brand_visibility_alerts;
create policy "brand_visibility_alerts: member read"
  on public.brand_visibility_alerts
  for select
  to authenticated
  using (brand_id in (select public.user_brand_ids()));

drop policy if exists "brand_visibility_alerts: admin/manager insert" on public.brand_visibility_alerts;
create policy "brand_visibility_alerts: admin/manager insert"
  on public.brand_visibility_alerts
  for insert
  to authenticated
  with check (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
        and p.role in ('admin', 'manager')
        and b.organization_id = brand_visibility_alerts.organization_id
    )
    and public.can_access_brand(brand_id)
  );

drop policy if exists "brand_visibility_alerts: admin/manager update" on public.brand_visibility_alerts;
create policy "brand_visibility_alerts: admin/manager update"
  on public.brand_visibility_alerts
  for update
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
      where p.id = auth.uid()
        and p.role in ('admin', 'manager')
        and b.organization_id = brand_visibility_alerts.organization_id
    )
    and public.can_access_brand(brand_id)
  );

drop policy if exists "brand_visibility_alerts: admin/manager delete" on public.brand_visibility_alerts;
create policy "brand_visibility_alerts: admin/manager delete"
  on public.brand_visibility_alerts
  for delete
  to authenticated
  using (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid() and p.role in ('admin', 'manager')
    )
    and public.can_access_brand(brand_id)
  );

-- A demo brand's line is refused, as every brand table people write (00381).
create or replace trigger brand_visibility_alerts_refuse_demo_brand_writes
  before insert or update or delete on public.brand_visibility_alerts
  for each row execute function public.refuse_demo_brand_writes();

comment on table public.brand_visibility_alerts is
  'Visibility score alerts (00607): a brand''s alert line out of 100, set by an Admin or a Manager. The daily check e-mails the brand''s people once when the score falls below it (alerted_at) and re-arms once it is back.';
comment on column public.brand_visibility_alerts.alerted_at is
  'When the e-mail for the current fall went; null: armed. Emptied when the score is back at the line or above, or a new line is saved.';
comment on column public.brand_visibility_alerts.last_score is
  'The daily check''s latest Visibility score (the last seven days); null with no answers.';

-- ── The e-mail a person may turn off (Settings › Notifications, Your e-mails)

alter table public.notification_preferences
  drop constraint if exists notification_preferences_kind_check;

alter table public.notification_preferences
  add constraint notification_preferences_kind_check check (
    kind in (
      'daily_pulse',
      'traffic_digest',
      'visibility_threshold',
      'critical_action',
      'due_actions',
      'weekly_actions',
      'run_finished',
      'audit_finished',
      'score_dropped',
      'drafts_review',
      'ai_usage',
      'trial_tips'
    )
  );
