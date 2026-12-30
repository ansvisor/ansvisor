-- ============================================================================
-- 00785: A brand's free prompt slots, filled from its sources
-- ============================================================================
-- Owner decision, 2026-12-29: the Playbook's "Fill your prompt quota" splits
-- the free slots over where prompts come from (the catalog, keywords, the
-- person's own list, Search Console, ChatGPT's searches and follow-ups)
-- instead of tracking every waiting suggestion. A new brand has no ChatGPT
-- searches yet: their share is kept and written after the next daily run
-- (server/src/lib/prompt-fill.js).
--
-- One row a brand, its latest fill:
--   - run_id: a new one for each fill, so an older one still writing changes
--     nothing.
--   - status: 'writing', 'ready' (prompts wait for the person's review) or
--     'done' (reviewed; parts may still be due tomorrow).
--   - parts: [{ source, want, state, ids }], a source each: how many were
--     asked for, how it stands and the prompt_suggestions it wrote. Ids and
--     counts only, never a prompt's text.
--
-- The people who can see the brand read it; only the API writes it. One new
-- table: schema only, applies in seconds.

create table if not exists public.prompt_fills (
  brand_id uuid primary key references public.brands(id) on delete cascade,
  run_id uuid not null default gen_random_uuid(),
  created_by uuid references public.profiles(id) on delete set null,
  status text not null default 'writing' check (status in ('writing', 'ready', 'done')),
  parts jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.prompt_fills enable row level security;
revoke all on public.prompt_fills from anon, authenticated;
grant select on public.prompt_fills to authenticated;
grant all on public.prompt_fills to service_role;

drop policy if exists "prompt_fills: brand select" on public.prompt_fills;
create policy "prompt_fills: brand select" on public.prompt_fills
  for select
  to authenticated
  using (brand_id in (select public.user_brand_ids()));

comment on table public.prompt_fills is
  'The Playbook''s "Fill your prompt quota" (00785): a brand''s latest split of its free prompt slots over its sources, and the suggestions each wrote. Written by the API only.';

notify pgrst, 'reload schema';
