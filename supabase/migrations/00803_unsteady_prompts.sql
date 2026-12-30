-- Prompts AI names the brand in only sometimes (owner, 30 Dec 2026).
--
-- unsteady_prompts(brand, region) reads mentions_prompt_daily (00157) for the
-- last 30 UTC days and answers the brand's tracked prompts, with each platform
-- they are unsteady on:
--
--   * unsteady over 30 days: the brand is named in 20% to 80% of that
--     platform's answers, over at least 14 days with an answer;
--   * and not settled since: named in under 70% of the last 7 days' answers,
--     of which there are at least 3. A prompt AI names steadily now is left
--     out, whatever the month says.
--
-- Platform by platform, not over all of them: a prompt named sometimes on one
-- and never on the others reads as "rarely" on average.
--
-- Answers null for a brand the caller can't see. Function only: nothing is
-- stored or filled, so it applies in seconds.

create or replace function public.unsteady_prompts(
  p_brand_id uuid,
  p_region   text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
as $$
declare
  v_today  date := (now() at time zone 'utc')::date;
  v_result jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  with sums as (
    select d.prompt_id, d.platform,
           count(distinct d.day)                                   as days,
           sum(d.answer_count)                                     as answers,
           sum(d.mention_answers)                                  as named,
           sum(d.answer_count)    filter (where d.day > v_today - 7) as answers_7,
           sum(d.mention_answers) filter (where d.day > v_today - 7) as named_7
    from public.mentions_prompt_daily d
    where d.brand_id = p_brand_id
      and d.day > v_today - 30
      and d.platform is not null
      and (p_region is null or d.region = p_region)
    group by d.prompt_id, d.platform
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'prompt_id', s.prompt_id,
           'platform',  s.platform,
           'answers',   s.answers,
           'named',     s.named,
           'answers_7', s.answers_7,
           'named_7',   s.named_7) order by s.prompt_id, s.platform), '[]'::jsonb)
  into v_result
  from sums s
  join public.prompts p on p.id = s.prompt_id and p.is_active
  where s.days >= 14
    and s.named * 5 between s.answers and s.answers * 4
    and s.answers_7 >= 3
    and s.named_7 * 10 < s.answers_7 * 7;

  return v_result;
end;
$$;

revoke all on function public.unsteady_prompts(uuid, text) from public, anon;
grant execute on function public.unsteady_prompts(uuid, text) to authenticated, service_role;

comment on function public.unsteady_prompts(uuid, text) is
  'The tracked prompts AI names the brand in only sometimes (00803): per platform, 20-80% of the last 30 days'' answers over 14 days or more, and under 70% of the last 7 days''. Null for a brand the caller can''t see.';

notify pgrst, 'reload schema';
