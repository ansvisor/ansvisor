-- ============================================================================
-- 00613: the thank-you survey, "How did you hear about us?" (AI Revenue Ledger)
-- ============================================================================
-- Many people ask an AI assistant first, then search the brand on Google or
-- type its address: their visit doesn't look like it came from AI. With
-- conversions on (00286), the AI Traffic snippet can ask one question after a
-- conversion (an order or a form, from the site's own call or a form it
-- caught) in a small, unbranded card, and the answers show that no-click
-- effect.
--
--   * Off by default, per brand (`survey_enabled`), and asked only while
--     conversions are on too. The snippet asks the server after a
--     conversion and shows the card only on a yes.
--   * `ai_survey_answers`: one row per answer, one of a fixed list.
--     `ai_visit` says whether the browser had an AI first visit the snippet
--     knew of (00286's first touch, 30 days), `ai_source` that visit's
--     source. An AI assistant answered without one is a no-click visit.
--   * Never a name, an email, an IP address or anything typed in a form: the
--     answer is kept with its conversion's goal, origin, value and currency,
--     and its page, without the query string; a path segment holding an
--     email is stored as "[email]", as in 00286.
--   * `visitor_id`: the journey's id when the visitor agreed to be followed
--     (00286), else a random id made for this one answer.
--   * Shopify's pixel can't show a card, so an answer only ever follows the
--     snippet's own conversions ('call', 'form').
--   * The server stores at most a few answers per visitor id a day.
--   * Members who may see the brand read its answers (directly or through
--     brand_survey_answers); only the server writes them.
--
-- Schema and a read function only: a column with a constant default (no
-- table rewrite) and a new, empty table with its indexes.

alter table public.brands
  add column if not exists survey_enabled boolean not null default false;

comment on column public.brands.survey_enabled is
  'AI Revenue Ledger (00613): after a conversion the AI Traffic snippet asks "How did you hear about us?" (ai_survey_answers). Off by default; asked only while conversions_enabled is on too.';

create table if not exists public.ai_survey_answers (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  visitor_id text not null check (visitor_id ~ '^[A-Za-z0-9_-]{16,64}$'),
  answer text not null check (
    answer in (
      'chatgpt', 'gemini', 'perplexity', 'copilot', 'google', 'social', 'recommendation', 'other'
    )
  ),
  ai_visit boolean not null default false,
  ai_source text check (ai_source is null or char_length(ai_source) between 1 and 64),
  goal text not null check (goal in ('signup', 'demo', 'order', 'booking', 'newsletter', 'custom')),
  origin text not null check (origin in ('call', 'form')),
  value numeric(14, 2) check (value is null or value >= 0),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  url text not null check (char_length(url) between 1 and 2048),
  -- The page's key as AI Traffic's journeys read one (00286).
  page_key text generated always as (lower(public.normalize_page_path(url))) stored,
  occurred_at timestamptz not null default now(),
  -- A source only with the AI visit it came from.
  constraint ai_survey_answers_source check (ai_visit or ai_source is null)
);

-- AI Traffic's survey card: a brand's answers in the page's range.
create index if not exists ai_survey_answers_brand_time
  on public.ai_survey_answers (brand_id, occurred_at desc);

-- The server's limit: one visitor id's answers in a day.
create index if not exists ai_survey_answers_visitor
  on public.ai_survey_answers (brand_id, visitor_id, occurred_at);

alter table public.ai_survey_answers enable row level security;
revoke all on table public.ai_survey_answers from anon, authenticated;
grant select on table public.ai_survey_answers to authenticated;
grant all on table public.ai_survey_answers to service_role;

drop policy if exists "ai_survey_answers: member read" on public.ai_survey_answers;
create policy "ai_survey_answers: member read"
  on public.ai_survey_answers
  for select
  to authenticated
  using (brand_id in (select public.user_brand_ids()));

comment on table public.ai_survey_answers is
  'AI Revenue Ledger (00613): answers to the AI Traffic snippet''s thank-you survey ("How did you hear about us?"), each with its conversion''s goal, origin, value, currency and page (no query string), and whether the browser had an AI first visit (ai_visit, ai_source). No name, email, IP or form content. Members read; the server writes.';

-- The card's counts: answers per answer and AI visit, in a range (null: open).
-- Security invoker, so the table's own read policy decides what a person sees.
create or replace function public.brand_survey_answers(
  p_brand_id uuid,
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns table (answer text, ai_visit boolean, answers bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select a.answer, a.ai_visit, count(*)::bigint
  from public.ai_survey_answers a
  where a.brand_id = p_brand_id
    and (p_from is null or a.occurred_at >= p_from)
    and (p_to is null or a.occurred_at <= p_to)
  group by a.answer, a.ai_visit;
$$;

revoke all on function public.brand_survey_answers(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.brand_survey_answers(uuid, timestamptz, timestamptz)
  to authenticated, service_role;

comment on function public.brand_survey_answers(uuid, timestamptz, timestamptz) is
  'AI Revenue Ledger (00613): a brand''s thank-you survey answers in a range, counted per answer and per AI visit (ai_survey_answers). Security invoker: the table''s member read policy applies.';

notify pgrst, 'reload schema';
