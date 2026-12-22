-- ============================================================================
-- 00658: the day a draft or an opportunity is planned for (Content › Calendar, #3478)
-- ============================================================================
-- Content gets a Calendar: drafts on the day they are planned for, published
-- pages on the day they went live (content_drafts.published_at), and open
-- opportunities on the day someone planned them. No existing column holds a
-- planned day: published_at is when a page actually went live, and an
-- Action Center action's due_date exists only for drafts sent to the team.
--
--   * content_drafts.planned_on: the day the draft is planned to go live.
--     Members who can edit the draft set it (its update rule); not a server
--     column, so guard_content_draft_server_columns leaves it alone.
--   * content_opportunities.planned_on: the day an open opportunity is
--     planned for. Admins and managers set it, as they change the
--     opportunity's status (its update rule).
--
-- A day, not a time: "that day" is what a plan means, with no time zone to
-- get wrong. Both null for every row there is: no default and nothing to
-- fill. The partial indexes hold only the planned rows, so they are empty
-- when built.
--
-- Schema only; it fills nothing, so it applies in seconds. Safe to run twice.

set lock_timeout = '5s';

alter table public.content_drafts
  add column if not exists planned_on date;

alter table public.content_opportunities
  add column if not exists planned_on date;

create index if not exists content_drafts_brand_planned_on
  on public.content_drafts (brand_id, planned_on)
  where planned_on is not null;

create index if not exists content_opportunities_brand_planned_on
  on public.content_opportunities (brand_id, planned_on)
  where planned_on is not null;

comment on column public.content_drafts.planned_on is
  'Content › Calendar (#3478): the day the draft is planned to go live; null when it has no day yet.';
comment on column public.content_opportunities.planned_on is
  'Content › Calendar (#3478): the day an open opportunity is planned for; null when it has no day yet.';

notify pgrst, 'reload schema';
