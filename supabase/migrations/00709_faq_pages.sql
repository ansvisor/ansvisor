-- ============================================================================
-- 00709: FAQs for many pages at once, questions approved first (#3867)
-- ============================================================================
-- Content › FAQs suggests buyers' questions for a brand's existing product,
-- category and service pages, has a person approve them, writes the answers
-- and sends them to the site as a draft (server/src/lib/faqs).
--
--   * faq_pages: a page of the brand's that FAQs were asked for, or whose
--     questions were counted. `url_key` (host without www, path, no query)
--     keeps one row a page.
--   * faq_sets: one set of questions for a page, from asked for to
--     published. A page has one set in the works and one published at most;
--     a new one replaces the published one only once it is published itself.
--       queued     -> the worker reads the page and asks for questions
--       measuring  -> questions kept, still to rank with the run's others
--       review     -> waits for a person
--       approved   -> the worker writes the answers
--       ready      -> answers written
--       sending    -> the worker puts them in the site's draft
--       sent       -> in the site's draft
--       published  -> found on the live page
--       replaced / discarded / failed
--     claimed_at and attempts are the worker's: a run that stops is taken
--     again, a set tried three times fails.
--   * faq_items: a set's questions: the ones to publish, the spares and the
--     removed ones, each with its measured sources, then its answer.
--   * start_faq_sets(): questions asked for, under a per-organization lock so
--     that a workspace never has more than p_limit pages waiting for a
--     person: all the pages asked for or none.
--   * claim_faq_sets(): the worker's next sets, one brand's at a time, under
--     SKIP LOCKED so two servers never take the same one.
--
-- Server only: no session reads or writes these tables (the API checks the
-- person's brand). Schema only: new, empty tables.

create table if not exists public.faq_pages (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  url text not null check (char_length(url) <= 2048 and url ~ '^https?://'),
  url_key text not null check (char_length(url_key) between 1 and 2048),
  name text not null check (char_length(name) between 1 and 300),
  page_type text not null check (page_type in ('product', 'category', 'service')),
  product_id uuid references public.catalog_products(id) on delete set null,
  -- A person typed the address in ("Add address").
  added boolean not null default false,
  -- Questions the live page answers, when it was last read.
  existing_count integer check (existing_count is null or existing_count >= 0),
  checked_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (brand_id, url_key)
);

create table if not exists public.faq_sets (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  page_id uuid not null references public.faq_pages(id) on delete cascade,
  status text not null default 'queued' check (status in (
    'queued', 'measuring', 'review', 'approved', 'ready', 'sending', 'sent',
    'published', 'replaced', 'discarded', 'failed')),
  -- A short code of what went wrong last, never a provider's words.
  error text check (error is null or char_length(error) <= 100),
  -- The FAQ's heading on the page, in the brand's language.
  heading text check (heading is null or char_length(heading) <= 200),
  claimed_at timestamptz,
  attempts smallint not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  written_at timestamptz,
  downloaded_at timestamptz,
  -- Where the draft went: provider, the item's id, its collection, its address there.
  target text check (target is null or char_length(target) <= 40),
  external jsonb,
  sent_at timestamptz,
  published_at timestamptz,
  live_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists faq_sets_one_working
  on public.faq_sets (page_id)
  where status in ('queued', 'measuring', 'review', 'approved', 'ready', 'sending', 'sent');
create unique index if not exists faq_sets_one_published
  on public.faq_sets (page_id) where status = 'published';
create index if not exists faq_sets_brand_idx on public.faq_sets (brand_id, created_at desc);
create index if not exists faq_sets_page_idx on public.faq_sets (page_id, created_at desc);
create index if not exists faq_sets_work_idx
  on public.faq_sets (created_at)
  where status in ('queued', 'measuring', 'approved', 'sending');

create table if not exists public.faq_items (
  id uuid primary key default gen_random_uuid(),
  set_id uuid not null references public.faq_sets(id) on delete cascade,
  brand_id uuid not null references public.brands(id) on delete cascade,
  kind text not null check (kind in ('chosen', 'spare', 'removed')),
  position smallint not null default 0 check (position between 0 and 99),
  question text not null check (char_length(question) between 1 and 300),
  -- [{ type: google|fanout|followup|page|you, volume?, text?, answers? }], measured only.
  sources jsonb not null default '[]'::jsonb,
  -- Neither the page nor the brand's facts answer it: the person is asked.
  needs_info boolean not null default false,
  pinned boolean not null default false,
  answer text check (answer is null or char_length(answer) between 1 and 1000),
  answer_state text not null default 'none' check (answer_state in ('none', 'ready', 'needed')),
  -- Where the answer's fact is: page, catalog, brand or you (the person wrote it).
  answer_source text check (answer_source in ('page', 'catalog', 'brand', 'you')),
  edited boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists faq_items_set_idx on public.faq_items (set_id, position);
create index if not exists faq_items_brand_idx on public.faq_items (brand_id);

do $$
declare
  t text;
begin
  foreach t in array array['faq_pages', 'faq_sets', 'faq_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;
end;
$$;

create or replace function public.claim_faq_sets(
  p_statuses text[],
  p_limit integer default 50,
  p_stale interval default interval '5 minutes'
)
returns setof public.faq_sets
language sql
volatile
security invoker
set search_path = ''
as $$
  with next_brand as (
    select s.brand_id
    from public.faq_sets s
    where s.status = any (p_statuses)
      and (s.claimed_at is null or s.claimed_at < now() - p_stale)
    order by s.created_at
    limit 1
  ),
  picked as (
    select s.id
    from public.faq_sets s
    where s.brand_id = (select brand_id from next_brand)
      and s.status = any (p_statuses)
      and (s.claimed_at is null or s.claimed_at < now() - p_stale)
    order by s.created_at, s.id
    limit least(greatest(coalesce(p_limit, 50), 1), 50)
    for update skip locked
  )
  update public.faq_sets s
  set claimed_at = now(), attempts = s.attempts + 1, updated_at = now()
  from picked
  where s.id = picked.id
  returning s.*;
$$;

revoke all on function public.claim_faq_sets(text[], integer, interval) from public, anon, authenticated;
grant execute on function public.claim_faq_sets(text[], integer, interval) to service_role;

create or replace function public.start_faq_sets(
  p_brand_id uuid,
  p_page_ids uuid[],
  p_user_id uuid,
  p_limit integer,
  p_reopen_since timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_org uuid;
  v_asked integer;
  v_pages uuid[];
  v_open integer;
  v_reopened uuid[];
  v_started integer;
begin
  select b.organization_id into v_org from public.brands b where b.id = p_brand_id;
  perform pg_advisory_xact_lock(hashtext('faq_sets:' || coalesce(v_org, p_brand_id)::text));

  select count(*) into v_asked
  from public.faq_pages p
  where p.brand_id = p_brand_id and p.id = any (p_page_ids);

  -- A page with a set in the works keeps it.
  select coalesce(array_agg(p.id), '{}') into v_pages
  from public.faq_pages p
  where p.brand_id = p_brand_id
    and p.id = any (p_page_ids)
    and not exists (
      select 1 from public.faq_sets s
      where s.page_id = p.id
        and s.status in ('queued', 'measuring', 'review', 'approved', 'ready', 'sending', 'sent')
    );

  select count(*) into v_open
  from public.faq_sets s
  join public.brands b on b.id = s.brand_id
  where (b.organization_id = v_org or b.id = p_brand_id)
    and s.status in ('queued', 'measuring', 'review');
  if v_open + cardinality(v_pages) > p_limit and cardinality(v_pages) > 0 then
    return jsonb_build_object('full', true, 'open', v_open);
  end if;

  update public.faq_sets s
  set status = 'discarded', updated_at = now()
  where s.page_id = any (v_pages) and s.status = 'failed';

  -- Its questions were suggested already, and nothing was published since.
  with latest as (
    select distinct on (s.page_id) s.id, s.page_id, s.status, s.written_at, s.created_at
    from public.faq_sets s
    where s.page_id = any (v_pages)
      and exists (select 1 from public.faq_items i where i.set_id = s.id and i.kind = 'chosen')
    order by s.page_id, s.created_at desc, s.id
  ),
  given as (
    update public.faq_sets s
    set status = 'review', error = null, attempts = 0, claimed_at = null, updated_at = now()
    from latest l
    where s.id = l.id
      and l.status = 'discarded'
      and l.written_at is null
      and l.created_at >= p_reopen_since
    returning s.page_id
  )
  select coalesce(array_agg(page_id), '{}') into v_reopened from given;

  insert into public.faq_sets (brand_id, page_id, created_by)
  select p_brand_id, page_id, p_user_id
  from unnest(v_pages) with ordinality as asked (page_id, n)
  where not page_id = any (v_reopened)
  order by n;
  get diagnostics v_started = row_count;

  return jsonb_build_object(
    'full', false,
    'open', v_open,
    'started', v_started,
    'reopened', cardinality(v_reopened),
    'busy', v_asked - cardinality(v_pages));
end;
$$;

revoke all on function public.start_faq_sets(uuid, uuid[], uuid, integer, timestamptz)
  from public, anon, authenticated;
grant execute on function public.start_faq_sets(uuid, uuid[], uuid, integer, timestamptz)
  to service_role;

comment on table public.faq_pages is
  'Content › FAQs (#3867, 00709): a brand''s page FAQs were asked for, or whose questions were counted. Server only.';
comment on table public.faq_sets is
  'Content › FAQs (#3867, 00709): one set of questions and answers for a page, from asked for to published. Server only.';
comment on table public.faq_items is
  'Content › FAQs (#3867, 00709): a set''s questions with their measured sources and answers. Server only.';
comment on function public.claim_faq_sets(text[], integer, interval) is
  'Content › FAQs (#3867, 00709): the worker''s next sets, one brand''s at a time, marked claimed. SKIP LOCKED: two servers never take one set. Service role only.';

comment on function public.start_faq_sets(uuid, uuid[], uuid, integer, timestamptz) is
  'Content › FAQs (#3867, 00709): asks for questions for a brand''s pages, all or none within the workspace''s p_limit pages waiting. A page discarded since p_reopen_since gets its questions back. Service role only.';

notify pgrst, 'reload schema';
