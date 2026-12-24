-- ============================================================================
-- 00691: Change alerts (sudden moves, the brand and its rivals)
-- ============================================================================
-- An Enterprise team watching thousands of prompts a day wants to hear the
-- day something moves sharply, not at the end of the week: the brand's
-- Visibility score, share of voice, negative sentiment, average position or
-- citation share, per platform, and a tracked competitor's jump ("Rival X
-- gained 12 pts on Gemini").
--
-- Once a brand's day is in (after its last run), the server compares, per
-- platform, the last three days and the last seven days with the 28 days
-- before each, from the daily rollups (insights_brand_daily, insights_competitor_daily):
-- no answer is read again and no model is called. A move past the brand's
-- threshold, on enough answers, is kept as a change alert, and the brand's
-- webhooks that subscribe to change_alert.detected hear about it. A single
-- day is never compared on its own: AI answers swing day to day, so a change
-- must hold across several runs (owner rule, 12-18).
--
--   * brand_change_alert_settings: one row per brand, set by an Admin or a
--     Manager. A metric's threshold null is that metric off; no row is no
--     check. last_checked_day: the newest day checked, so each day is
--     checked once.
--   * brand_change_alerts: the changes found, one row per day, platform,
--     subject (the brand, or a competitor) and metric. Members who may see
--     the brand read them; only the server writes.
--   * change_alert_sums(brand, day): the sums the check compares, per
--     subject, platform and window. Service role only.
--   * notification_preferences gains change_alerts (the e-mail a person may
--     turn off) and webhook_configs gains change_alert.detected.
--
-- Schema and functions only, applied in seconds: two new, empty tables, one
-- function and two checks replaced on small tables. Nothing is backfilled.

set lock_timeout = '5s';

-- ── Settings ────────────────────────────────────────────────────────────────

create table if not exists public.brand_change_alert_settings (
  brand_id uuid primary key references public.brands (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  enabled boolean not null default true,
  -- Points out of 100, either way; null: the metric is off.
  visibility_points numeric(4, 1) default 10
    constraint brand_change_alert_settings_visibility check (visibility_points > 0 and visibility_points <= 100),
  share_of_voice_points numeric(4, 1) default 5
    constraint brand_change_alert_settings_sov check (share_of_voice_points > 0 and share_of_voice_points <= 100),
  negative_sentiment_points numeric(4, 1) default 10
    constraint brand_change_alert_settings_negative check (negative_sentiment_points > 0 and negative_sentiment_points <= 100),
  citation_share_points numeric(4, 1) default 5
    constraint brand_change_alert_settings_citation check (citation_share_points > 0 and citation_share_points <= 100),
  -- Places, either way; null: off.
  position_places numeric(3, 1) default 1
    constraint brand_change_alert_settings_position check (position_places > 0 and position_places <= 20),
  -- Also tell a tracked competitor's moves (visibility, share of voice,
  -- citation share).
  competitors boolean not null default true,
  -- The fewest answers a window needs, on each side, before it is compared.
  min_answers integer not null default 30
    constraint brand_change_alert_settings_min_answers check (min_answers between 10 and 100000),
  last_checked_day date,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists brand_change_alert_settings_org_idx
  on public.brand_change_alert_settings (organization_id);

drop trigger if exists trg_brand_change_alert_settings_updated_at on public.brand_change_alert_settings;
create trigger trg_brand_change_alert_settings_updated_at
  before update on public.brand_change_alert_settings
  for each row execute function public.handle_updated_at();

alter table public.brand_change_alert_settings enable row level security;
revoke all on table public.brand_change_alert_settings from anon, authenticated;
grant select, insert, update, delete on table public.brand_change_alert_settings to authenticated;
grant all on table public.brand_change_alert_settings to service_role;

drop policy if exists "brand_change_alert_settings: member read" on public.brand_change_alert_settings;
create policy "brand_change_alert_settings: member read"
  on public.brand_change_alert_settings
  for select
  to authenticated
  using (brand_id in (select public.user_brand_ids()));

drop policy if exists "brand_change_alert_settings: admin/manager insert" on public.brand_change_alert_settings;
create policy "brand_change_alert_settings: admin/manager insert"
  on public.brand_change_alert_settings
  for insert
  to authenticated
  with check (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
        and p.role in ('admin', 'manager')
        and b.organization_id = brand_change_alert_settings.organization_id
    )
    and public.can_access_brand(brand_id)
  );

drop policy if exists "brand_change_alert_settings: admin/manager update" on public.brand_change_alert_settings;
create policy "brand_change_alert_settings: admin/manager update"
  on public.brand_change_alert_settings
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
        and b.organization_id = brand_change_alert_settings.organization_id
    )
    and public.can_access_brand(brand_id)
  );

drop policy if exists "brand_change_alert_settings: admin/manager delete" on public.brand_change_alert_settings;
create policy "brand_change_alert_settings: admin/manager delete"
  on public.brand_change_alert_settings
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

create or replace trigger brand_change_alert_settings_refuse_demo_brand_writes
  before insert or update or delete on public.brand_change_alert_settings
  for each row execute function public.refuse_demo_brand_writes();

comment on table public.brand_change_alert_settings is
  'Change alerts (00691): a brand''s thresholds for sudden moves, set by an Admin or a Manager. A threshold null is that metric off; no row is no check.';
comment on column public.brand_change_alert_settings.last_checked_day is
  'The newest day the daily check compared; each day is checked once.';

-- ── The changes found ───────────────────────────────────────────────────────

create table if not exists public.brand_change_alerts (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  day date not null,
  platform text not null,
  -- null: the brand itself.
  competitor_id uuid references public.competitors (id) on delete cascade,
  metric text not null
    constraint brand_change_alerts_metric check (
      metric in ('visibility', 'share_of_voice', 'negative_sentiment', 'average_position', 'citation_share')
    ),
  -- '3d': the last three days against the 28 days before them; '7d': the
  -- last seven days against the 28 days before them.
  time_window text not null
    constraint brand_change_alerts_window check (time_window in ('3d', '7d')),
  current_value numeric not null,
  baseline_value numeric not null,
  change numeric not null,
  current_answers integer not null,
  baseline_answers integer not null,
  -- When the brand's webhooks were sent this change (null: not yet, or none).
  notified_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists brand_change_alerts_once
  on public.brand_change_alerts (
    brand_id, day, platform, metric,
    coalesce(competitor_id, '00000000-0000-0000-0000-000000000000'::uuid)
  );

create index if not exists brand_change_alerts_brand_day_idx
  on public.brand_change_alerts (brand_id, day desc);

alter table public.brand_change_alerts enable row level security;
revoke all on table public.brand_change_alerts from anon, authenticated;
grant select on table public.brand_change_alerts to authenticated;
grant all on table public.brand_change_alerts to service_role;

drop policy if exists "brand_change_alerts: member read" on public.brand_change_alerts;
create policy "brand_change_alerts: member read"
  on public.brand_change_alerts
  for select
  to authenticated
  using (brand_id in (select public.user_brand_ids()));

comment on table public.brand_change_alerts is
  'Change alerts (00691): sudden moves found by the daily check, per day, platform, subject (the brand, or competitor_id) and metric. Server only writes.';

-- ── What the check compares ─────────────────────────────────────────────────
-- Per subject ('brand', or a competitor id as the rollups keep it), platform
-- and window, the rollups' additive sums over the 35 days up to p_day:
--   3d       p_day - 2 .. p_day
--   7d       p_day - 6 .. p_day
--   base_3d  p_day - 30 .. p_day - 3
--   base_7d  p_day - 34 .. p_day - 7
-- complete: no day in the window still lacks the later columns (00131,
-- 00587), so negative sentiment, average position and citation share are
-- compared only when it is true.

create or replace function public.change_alert_sums(p_brand_id uuid, p_day date)
returns table (
  subject text,
  platform text,
  time_window text,
  answers bigint,
  mention_answers bigint,
  citation_answers bigint,
  sum_inv_position numeric,
  position_count bigint,
  total_mentions bigint,
  total_citations bigint,
  negative_count bigint,
  sum_position numeric,
  citation_links bigint,
  complete boolean
)
language sql
stable
set search_path = ''
as $$
  with windows (name, day_from, day_to) as (
    values
      ('3d', p_day - 2, p_day),
      ('7d', p_day - 6, p_day),
      ('base_3d', p_day - 30, p_day - 3),
      ('base_7d', p_day - 34, p_day - 7)
  )
  select
    'brand'::text,
    coalesce(d.platform, d.model_used, 'unknown'),
    w.name,
    sum(d.answer_count)::bigint,
    sum(d.mention_answers)::bigint,
    sum(d.citation_answers)::bigint,
    sum(d.sum_inv_position),
    sum(d.position_count)::bigint,
    sum(d.total_mentions)::bigint,
    sum(d.total_citations)::bigint,
    sum(d.negative_count)::bigint,
    sum(d.sum_position),
    sum(d.citation_links)::bigint,
    bool_and(d.negative_count is not null and d.citation_links is not null)
  from public.insights_brand_daily d
  join windows w on d.day between w.day_from and w.day_to
  where d.brand_id = p_brand_id
    and d.day between p_day - 34 and p_day
  group by 2, 3
  union all
  select
    c.competitor_id,
    coalesce(c.platform, c.model_used, 'unknown'),
    w.name,
    sum(c.answer_count)::bigint,
    sum(c.mention_answers)::bigint,
    sum(c.citation_answers)::bigint,
    sum(c.sum_inv_position),
    sum(c.position_count)::bigint,
    sum(c.total_mentions)::bigint,
    sum(c.total_citations)::bigint,
    null::bigint,
    null::numeric,
    null::bigint,
    true
  from public.insights_competitor_daily c
  join windows w on c.day between w.day_from and w.day_to
  where c.brand_id = p_brand_id
    and c.day between p_day - 34 and p_day
  group by 1, 2, 3
$$;

revoke all on function public.change_alert_sums(uuid, date) from public, anon, authenticated;
grant execute on function public.change_alert_sums(uuid, date) to service_role;

comment on function public.change_alert_sums(uuid, date) is
  'Change alerts (00691): the rollup sums per subject, platform and window (3d, 7d, base_3d, base_7d) the daily check compares. Service role only.';

-- ── The e-mail a person may turn off ────────────────────────────────────────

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
      'trial_tips',
      'monthly_summary',
      'change_alerts'
    )
  );

-- ── The webhook event ───────────────────────────────────────────────────────

alter table public.webhook_configs
  drop constraint if exists webhook_configs_events_allowed;

alter table public.webhook_configs
  add constraint webhook_configs_events_allowed
  check (
    events <@ array[
      'opportunity.sent', 'daily_pulse.created', 'action_task.sent', 'content_draft.sent',
      'tracking_run.completed', 'change_alert.detected'
    ]::text[]
  );

comment on column public.webhook_configs.events is
  'Event types subscribed to by this webhook (opportunity.sent, daily_pulse.created, action_task.sent, content_draft.sent, tracking_run.completed, change_alert.detected). webhook.test is always sent by the test action and is not stored here.';

notify pgrst, 'reload schema';
