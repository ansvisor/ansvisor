-- 00769: the platforms a brand's active prompts are asked on
--
-- Visibility's platform choices and the Competitors breakdown listed every
-- platform the app or the plan knows, tracked or not. They list the brand's
-- own now. Read here rather than from the prompts row by row: a brand can
-- hold thousands of them, past the API's 1,000-row page.
--
-- A function only: no table, index or data is touched.

create or replace function public.brand_tracked_platforms(p_brand_id uuid)
returns text[]
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(array_agg(distinct pl.platform order by pl.platform), '{}')
  from public.prompt_sets ps
  join public.prompts p on p.prompt_set_id = ps.id
  cross join lateral unnest(p.platforms) as pl(platform)
  where ps.brand_id = p_brand_id
    and p.is_active
    and pl.platform <> 'chatgpt-shopping';
$$;

revoke all on function public.brand_tracked_platforms(uuid) from public, anon;
grant execute on function public.brand_tracked_platforms(uuid) to authenticated, service_role;

comment on function public.brand_tracked_platforms(uuid) is
  'The platforms the brand''s active prompts are asked on (00769), sorted, shopping left out: Visibility''s platform choices and the Competitors breakdown list these. Security invoker.';

notify pgrst, 'reload schema';
