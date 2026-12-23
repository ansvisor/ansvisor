-- ============================================================================
-- 00668: citation decay, where one page stopped being cited (#3648)
-- ============================================================================
-- Citations › Decay opens a page's details: on which prompts and platforms
-- answers stopped citing it, the last day each did, and which pages those
-- answers cite now instead. The daily rollups (00118) carry no prompt, so
-- this reads the citation rows (prompt_result_citations, 00058), for one page
-- only: its url_id through prompt_result_citations_url_brand_idx, then the answers
-- of those prompts after the page's last citation on each.
--
-- citation_url_decay_detail returns one jsonb value:
--   * pairs: per prompt and model, the page's citations over the period, in
--     its last p_recent_days, and its last cited day;
--   * replacements: per prompt and model the page is no longer cited on, the
--     answers since its last citation and the 3 pages they cite most.
--
-- Function only: no table, column or index, and nothing is filled, so it
-- applies in seconds. Safe to run twice.

set lock_timeout = '5s';

create or replace function public.citation_url_decay_detail(
  p_brand_id    uuid,
  p_url         text,
  p_day_from    date,
  p_day_to      date,
  p_models      text[] default null,
  p_regions     text[] default null,
  p_prompt_ids  uuid[] default null,
  p_recent_days integer default 7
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
  v_url_id bigint;
  v_from   timestamptz := p_day_from::timestamp at time zone 'utc';
  v_to     timestamptz := (p_day_to + 1)::timestamp at time zone 'utc';
  v_recent timestamptz := (p_day_to + 1 - greatest(p_recent_days, 1))::timestamp at time zone 'utc';
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  select cu.id into v_url_id from public.citation_urls cu where cu.url = p_url;
  if v_url_id is null then
    return jsonb_build_object('pairs', '[]'::jsonb, 'replacements', '[]'::jsonb);
  end if;

  return (
    with cited as (
      select pr.prompt_id, pr.model_used, pr.created_at
      from public.prompt_result_citations c
      join public.prompt_results pr on pr.id = c.prompt_result_id
      where c.url_id = v_url_id
        and c.brand_id = p_brand_id
        and c.created_at >= v_from and c.created_at < v_to
        and pr.brand_id = p_brand_id
        and pr.prompt_id is not null
        and pr.platform <> 'chatgpt-shopping'
        and (p_models     is null or pr.model_used = any (p_models))
        and (p_regions    is null or pr.region = any (p_regions))
        and (p_prompt_ids is null or pr.prompt_id = any (p_prompt_ids))
    ),
    pairs as materialized (
      select c.prompt_id, c.model_used,
             count(*)::integer as citations,
             (count(*) filter (where c.created_at >= v_recent))::integer as recent,
             max(c.created_at) as last_at
      from cited c
      group by c.prompt_id, c.model_used
    ),
    -- The answers to each pair's prompt and model after the page's last
    -- citation there, for the pairs it is no longer cited on.
    since as materialized (
      select pr.id, p.prompt_id, p.model_used
      from pairs p
      join public.prompt_results pr
        on pr.brand_id = p_brand_id
       and pr.prompt_id = p.prompt_id
       and pr.model_used is not distinct from p.model_used
       and pr.created_at > p.last_at
       and pr.created_at < v_to
      where p.recent = 0
        and pr.platform <> 'chatgpt-shopping'
        and (p_regions is null or pr.region = any (p_regions))
    ),
    instead as (
      select s.prompt_id, s.model_used, c.url_id, count(*)::integer as citations,
             row_number() over (partition by s.prompt_id, s.model_used
                                order by count(*) desc, c.url_id) as rn
      from since s
      join public.prompt_result_citations c on c.prompt_result_id = s.id
      where c.url_id <> v_url_id
      group by s.prompt_id, s.model_used, c.url_id
    )
    select jsonb_build_object(
      'pairs', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'prompt_id', p.prompt_id,
                 'prompt_text', pp.text,
                 'model', p.model_used,
                 'citations', p.citations,
                 'recent', p.recent,
                 'last_cited', (p.last_at at time zone 'utc')::date)
               order by p.recent > 0, p.citations desc, p.prompt_id)
        from pairs p
        left join public.prompts pp on pp.id = p.prompt_id
      ), '[]'::jsonb),
      'replacements', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'prompt_id', a.prompt_id,
                 'model', a.model_used,
                 'answers', a.answers,
                 'urls', coalesce((
                   select jsonb_agg(jsonb_build_object(
                            'url', cu.url, 'domain', cu.domain, 'title', cu.title,
                            'citations', i.citations)
                          order by i.rn)
                   from instead i
                   join public.citation_urls cu on cu.id = i.url_id
                   where i.prompt_id = a.prompt_id
                     and i.model_used is not distinct from a.model_used
                     and i.rn <= 3
                 ), '[]'::jsonb)))
        from (
          select s.prompt_id, s.model_used, count(*)::integer as answers
          from since s
          group by s.prompt_id, s.model_used
        ) a
      ), '[]'::jsonb)
    )
  );
end;
$$;

comment on function public.citation_url_decay_detail(uuid, text, date, date, text[], text[], uuid[], integer) is
  'Citation decay (#3648): for one cited page over [p_day_from, p_day_to], its citations per prompt and model (total, in the last p_recent_days, last cited day) and, where it is no longer cited, the answers since and the 3 pages they cite most, as one jsonb value. Reads prompt_result_citations for the one page only. Security definer, for a person who can access the brand (can_access_brand) and the service role; anyone else reads null.';

revoke execute on function public.citation_url_decay_detail(uuid, text, date, date, text[], text[], uuid[], integer)
  from public, anon;
grant execute on function public.citation_url_decay_detail(uuid, text, date, date, text[], text[], uuid[], integer)
  to authenticated, service_role;

reset lock_timeout;

notify pgrst, 'reload schema';
