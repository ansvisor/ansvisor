-- ============================================================================
-- 00763: several Content plan drafts created one after another
-- ============================================================================
-- Content › Plan's bulk Create: the rows a person picked wait here and the
-- API writes them one at a time per workspace (server/src/lib/content-queue.js),
-- so the page can be closed and a restart loses nothing.
--
--   * content_draft_queue: one row per opportunity asked for.
--       preparing -> its draft and what the agent is given are being made
--       waiting   -> its turn hasn't come
--       writing   -> the Content Agent is on it
--       done      -> the draft is written, in review
--       failed    -> the agent couldn't write it; its draft stays
--       stopped   -> never started: the AI usage or the plan ended first
--       cancelled -> a person cancelled it, or took the draft over
--     An opportunity is in the works once at most (unique index), so asking
--     twice makes one draft.
--   * queue_content_drafts(): opportunities put in the queue in the order
--     given, those open, with no draft and not in it already.
--   * claim_queued_content_draft(): the worker's next one, under SKIP LOCKED,
--     from a workspace with none being written.
--
-- Server only: no session reads or writes it (the API checks the person's
-- brand). Schema only: a new, empty table.

create table if not exists public.content_draft_queue (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  opportunity_id uuid not null references public.content_opportunities(id) on delete cascade,
  draft_id uuid references public.content_drafts(id) on delete set null,
  status text not null default 'preparing' check (status in (
    'preparing', 'waiting', 'writing', 'done', 'failed', 'stopped', 'cancelled')),
  -- A short code of why it ended, never a provider's words.
  error text check (error is null or char_length(error) <= 100),
  -- Its place among those asked for together.
  position integer not null default 0,
  -- What the Content Agent is given (content-writer.js writeDraftInput).
  input jsonb,
  attempts smallint not null default 0,
  -- The workspace's agent was busy: not tried again before this.
  not_before timestamptz,
  requested_by uuid references public.profiles(id) on delete set null,
  started_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists content_draft_queue_one_live
  on public.content_draft_queue (opportunity_id)
  where status in ('preparing', 'waiting', 'writing');
create index if not exists content_draft_queue_brand_idx
  on public.content_draft_queue (brand_id, created_at desc);
create index if not exists content_draft_queue_live_idx
  on public.content_draft_queue (created_at, position)
  where status in ('preparing', 'waiting', 'writing');
create index if not exists content_draft_queue_draft_idx
  on public.content_draft_queue (draft_id);

alter table public.content_draft_queue enable row level security;
revoke all on table public.content_draft_queue from public, anon, authenticated;
grant all on table public.content_draft_queue to service_role;

create or replace function public.queue_content_drafts(
  p_brand_id uuid,
  p_opportunity_ids uuid[],
  p_user_id uuid
)
returns setof public.content_draft_queue
language sql
volatile
security invoker
set search_path = ''
as $$
  insert into public.content_draft_queue (brand_id, opportunity_id, position, requested_by)
  select p_brand_id, o.id, min(asked.n)::integer, p_user_id
  from unnest(p_opportunity_ids) with ordinality as asked (id, n)
  join public.content_opportunities o on o.id = asked.id
  where o.brand_id = p_brand_id
    and o.type = 'owned'
    and o.status in ('new', 'reviewed', 'sent', 'in_progress')
    and not exists (
      select 1 from public.content_drafts d
      where d.opportunity_id = o.id
        and d.archived_at is null
        and d.status in ('draft', 'in_review', 'ready')
    )
  group by o.id
  order by 3
  on conflict (opportunity_id) where status in ('preparing', 'waiting', 'writing') do nothing
  returning *;
$$;

revoke all on function public.queue_content_drafts(uuid, uuid[], uuid) from public, anon, authenticated;
grant execute on function public.queue_content_drafts(uuid, uuid[], uuid) to service_role;

create or replace function public.claim_queued_content_draft()
returns setof public.content_draft_queue
language sql
volatile
security invoker
set search_path = ''
as $$
  with picked as (
    select q.id
    from public.content_draft_queue q
    join public.brands b on b.id = q.brand_id
    where q.status = 'waiting'
      -- One at a time per workspace, and none while its agent was just busy.
      and not exists (
        select 1
        from public.content_draft_queue w
        join public.brands wb on wb.id = w.brand_id
        where wb.organization_id = b.organization_id
          and (w.status = 'writing' or (w.status = 'waiting' and w.not_before > now()))
      )
      -- In the order asked for: an earlier one still being prepared goes first.
      and not exists (
        select 1
        from public.content_draft_queue p
        where p.brand_id = q.brand_id
          and p.status = 'preparing'
          and p.created_at > now() - interval '2 minutes'
          and (p.created_at, p.position) < (q.created_at, q.position)
      )
    order by q.created_at, q.position
    limit 1
    for update of q skip locked
  )
  update public.content_draft_queue q
  set status = 'writing', attempts = q.attempts + 1, started_at = now(),
      not_before = null, updated_at = now()
  from picked
  where q.id = picked.id
  returning q.*;
$$;

revoke all on function public.claim_queued_content_draft() from public, anon, authenticated;
grant execute on function public.claim_queued_content_draft() to service_role;

comment on table public.content_draft_queue is
  'Content › Plan (00763): opportunities whose drafts the Content Agent writes one after another, from asked for to written. Server only.';
comment on function public.queue_content_drafts(uuid, uuid[], uuid) is
  'Content › Plan (00763): puts a brand''s open opportunities with no draft in the queue, each once, in the order given. Service role only.';
comment on function public.claim_queued_content_draft() is
  'Content › Plan (00763): the next draft to write, from a workspace with none being written, marked writing. SKIP LOCKED: two servers never take one. Service role only.';

notify pgrst, 'reload schema';
