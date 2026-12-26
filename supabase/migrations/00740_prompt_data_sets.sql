-- ============================================================================
-- 00740: Prompt data sets
-- ============================================================================
-- Prompt sets by industry written from Ansvisor's own keyword lists, beside
-- the open prompt library in the repo (#3532, /prompts/library). Staff send a
-- list on /dashboard/admin/prompt-data-sets; the API reads each keyword's
-- worldwide Google searches, groups them with no model and writes a few
-- prompts a group (server/src/lib/prompt-data-sets.js). A set waits as a
-- draft until staff publish it.
--
--   - prompt_data_sets: one set, an industry (brands.industry's names) in a
--     language, and where it stands. One published at a time for each pair.
--   - prompt_data_set_prompts: its prompts, each with the keywords it covers
--     and the Google searches a month behind them.
--   - publish_prompt_data_set(): a draft takes the published one's place, in
--     one step.
--
-- Not customer data, and not readable by anyone but the API and the web's
-- own server: row-level security is on and there is no policy. New tables
-- and a function: schema only, applies in seconds.

create table if not exists public.prompt_data_sets (
  id uuid primary key default gen_random_uuid(),
  industry text not null check (char_length(industry) between 2 and 60),
  language text not null default 'en' check (char_length(language) between 2 and 16),
  status text not null default 'writing'
    check (status in ('writing', 'draft', 'published', 'failed')),
  keywords integer not null default 0 check (keywords >= 0),
  with_volume integer not null default 0 check (with_volume >= 0),
  prompts integer not null default 0 check (prompts >= 0),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists prompt_data_sets_published_key
  on public.prompt_data_sets (industry, language) where status = 'published';

create table if not exists public.prompt_data_set_prompts (
  id uuid primary key default gen_random_uuid(),
  set_id uuid not null references public.prompt_data_sets(id) on delete cascade,
  text text not null check (char_length(text) between 10 and 300),
  stage text not null check (stage in ('learn', 'compare', 'choose')),
  topic text not null check (char_length(topic) between 1 and 60),
  -- [{ "text": "...", "volume": 1000 }], most searched first.
  keywords jsonb not null default '[]'::jsonb,
  -- Google searches a month, worldwide, behind the prompt. Null: not known.
  volume bigint check (volume is null or volume >= 0)
);

create index if not exists prompt_data_set_prompts_set_idx
  on public.prompt_data_set_prompts (set_id, volume desc nulls last);

alter table public.prompt_data_sets enable row level security;
alter table public.prompt_data_set_prompts enable row level security;
revoke all on public.prompt_data_sets from anon, authenticated;
revoke all on public.prompt_data_set_prompts from anon, authenticated;
grant all on public.prompt_data_sets to service_role;
grant all on public.prompt_data_set_prompts to service_role;

create or replace function public.publish_prompt_data_set(p_set_id uuid)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  v_set public.prompt_data_sets;
begin
  select * into v_set from public.prompt_data_sets
    where id = p_set_id and status = 'draft' and prompts > 0 for update;
  if not found then
    return false;
  end if;
  delete from public.prompt_data_sets
    where industry = v_set.industry and language = v_set.language and status = 'published';
  update public.prompt_data_sets
    set status = 'published', published_at = now(), updated_at = now()
    where id = p_set_id;
  return true;
end;
$$;

revoke all on function public.publish_prompt_data_set(uuid) from public, anon, authenticated;
grant execute on function public.publish_prompt_data_set(uuid) to service_role;

notify pgrst, 'reload schema';
