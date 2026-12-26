-- ============================================================================
-- 00742: Visibility gaps read from the daily rollups
-- ============================================================================
-- gap_suggestion_candidates (00739) unpacked every answer's competitor list
-- over two weeks for each prompt that rarely names the brand. On a brand with
-- hundreds of prompts that took over half a minute on a first read, and Find
-- New Prompts waits for it to show how many items each source has.
--
-- The same figures are already kept per prompt, engine, region and day
-- (insights_prompt_daily and insights_competitor_prompt_daily, 00130). The
-- answers naming a competitor on one such row are those of the competitor
-- named in most of them: exact with one answer a row, as tracking asks each
-- prompt once a day, and never too many with several.
--
-- Same arguments, columns and order. A function: schema only, applies in
-- seconds.

create or replace function public.gap_suggestion_candidates(
  p_brand_id uuid,
  p_since date,
  p_min_answers integer default 4,
  p_max_brand_share numeric default 0.2,
  p_min_rival_share numeric default 0.5,
  p_limit integer default 200
)
returns table (
  prompt_id uuid,
  prompt_text text,
  topic_id uuid,
  answers bigint,
  brand_answers bigint,
  rival_answers bigint,
  rivals text[],
  trends jsonb,
  trend_keyword text
)
language sql
stable
set search_path = public
as $$
  with quiet as (
    -- Prompts answered on two days or more that rarely name the brand.
    select d.prompt_id, sum(d.answer_count) as answers,
      coalesce(sum(d.mention_answers), 0) as brand_answers
    from insights_prompt_daily d
    where d.brand_id = p_brand_id
      and d.day >= p_since
    group by d.prompt_id
    having count(distinct d.day) >= 2
       and sum(d.answer_count) >= p_min_answers
       and coalesce(sum(d.mention_answers), 0) <= p_max_brand_share * sum(d.answer_count)
  ),
  sighting as (
    -- The brand's own competitors, as it names them now.
    select r.prompt_id, r.day, r.model_used, r.platform, r.region, c.name,
      r.mention_answers as named
    from insights_competitor_prompt_daily r
    join competitors c on c.id::text = r.competitor_id and c.brand_id = p_brand_id
    where r.brand_id = p_brand_id
      and r.day >= p_since
      and r.mention_answers > 0
      and r.prompt_id in (select q.prompt_id from quiet q)
  ),
  rival as (
    select x.prompt_id, sum(x.named) as rival_answers
    from (
      select s.prompt_id, max(s.named) as named
      from sighting s
      group by s.prompt_id, s.day, s.model_used, s.platform, s.region
    ) x
    group by x.prompt_id
  ),
  named as (
    select n.prompt_id, array_agg(n.name order by n.place) as rivals
    from (
      select s.prompt_id, s.name,
        row_number() over (partition by s.prompt_id order by sum(s.named) desc, s.name) as place
      from sighting s
      group by s.prompt_id, s.name
    ) n
    where n.place <= 3
    group by n.prompt_id
  )
  select q.prompt_id, p.text, p.topic_id,
    q.answers::bigint, q.brand_answers::bigint, r.rival_answers::bigint,
    n.rivals, d.trends, d.keyword
  from quiet q
  join rival r on r.prompt_id = q.prompt_id
  join named n on n.prompt_id = q.prompt_id
  join prompts p on p.id = q.prompt_id and p.is_active
  join prompt_sets s on s.id = p.prompt_set_id and s.brand_id = p_brand_id
  left join prompt_demand d on d.prompt_id = q.prompt_id
  where r.rival_answers >= p_min_rival_share * q.answers
  order by (r.rival_answers - q.brand_answers)::numeric / q.answers desc, q.answers desc, q.prompt_id
  limit greatest(0, p_limit)
$$;

comment on function public.gap_suggestion_candidates(uuid, date, integer, numeric, numeric, integer) is
  'Find New Prompts › Gaps (00739, read from the daily rollups since 00742): the brand''s active prompts whose answers since p_since name competitors in at least p_min_rival_share and the brand in at most p_max_brand_share of them, answered on two days or more, widest gap first, with the competitors named most and Google Trends as last read for the prompt. Service role only.';

revoke all on function public.gap_suggestion_candidates(uuid, date, integer, numeric, numeric, integer)
  from public, anon, authenticated;
grant execute on function public.gap_suggestion_candidates(uuid, date, integer, numeric, numeric, integer)
  to service_role;

notify pgrst, 'reload schema';
