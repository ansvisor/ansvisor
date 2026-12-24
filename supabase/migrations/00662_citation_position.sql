-- ============================================================================
-- 00662: citation position, where the brand's site ranks among an answer's
-- sources (#3646)
-- ============================================================================
-- Being cited is good; being one of the first sources shown is better. The
-- answer's sources are stored in the provider's order (prompt_results.citations,
-- and prompt_result_citations.position since 00058), so the rank is read from
-- what is already there: no new fetching.
--
--   * prompt_results.citation_position: the 1-based rank of the brand's first
--     own-domain source among the answer's distinct source pages, null when
--     the answer cites none of the brand's domains. Written with the answer
--     by the tracking worker and the Cloro webhook (ownCitationPosition in
--     server/src/lib/response-parser.js, the same domain match as
--     citation_count), and again when the brand's domains change
--     (citation-recount.js). Nullable with no default, so adding it is a
--     catalog change only: no table rewrite.
--   * citation_position_summary: per platform (and per prompt, when asked)
--     the cited answers and the sum of their ranks over a window, and over
--     the period before it for the change. One jsonb value, so PostgREST's
--     1000-row cap never cuts a large brand's prompts.
--
-- Schema and functions only; it fills nothing, so it applies in seconds.
-- Answers stored before it keep a null rank, which every read skips: the
-- metric starts from the next run, and the older answers are filled by
-- server/src/scripts/backfill-citation-position.js, a brand and a day at a
-- time, which can stop and run again.
--
-- Safe to run twice.

set lock_timeout = '5s';

alter table public.prompt_results
  add column if not exists citation_position smallint;

comment on column public.prompt_results.citation_position is
  'Citation position (#3646): the 1-based rank of the brand''s first own-domain source among the answer''s distinct source pages, in the provider''s order; null when the answer cites none of the brand''s domains. Set exactly when citation_count > 0. Older answers are filled by server/src/scripts/backfill-citation-position.js.';

-- Each platform's (and, with p_by_prompt, each prompt and platform's) cited
-- answers and rank sum over [p_from, p_to], and over [p_prev_from, p_from)
-- for the change against the period before. p_models narrows to model slugs
-- (the Citations page's platform filter), p_regions to locations, and
-- p_prompt_ids to prompts (a topic resolved to its prompts by the caller).
-- ChatGPT Shopping is left out, as in every analytics read (#155).
create or replace function public.citation_position_summary(
  p_brand_id    uuid,
  p_from        timestamptz,
  p_to          timestamptz,
  p_prev_from   timestamptz default null,
  p_models      text[] default null,
  p_regions     text[] default null,
  p_prompt_ids  uuid[] default null,
  p_by_prompt   boolean default false
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set plan_cache_mode to 'force_custom_plan'
as $$
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'prompt_id', s.prompt_id,
             'platform', s.platform,
             'answers', s.answers,
             'position_sum', s.position_sum,
             'prev_answers', s.prev_answers,
             'prev_position_sum', s.prev_position_sum))
    from (
      select case when p_by_prompt then pr.prompt_id end as prompt_id,
             pr.platform,
             (count(*) filter (where pr.created_at >= p_from))::integer as answers,
             coalesce(sum(pr.citation_position) filter (where pr.created_at >= p_from), 0)::bigint
               as position_sum,
             (count(*) filter (where pr.created_at < p_from))::integer as prev_answers,
             coalesce(sum(pr.citation_position) filter (where pr.created_at < p_from), 0)::bigint
               as prev_position_sum
      from public.prompt_results pr
      where pr.brand_id = p_brand_id
        and pr.citation_position is not null
        and pr.prompt_id is not null
        and pr.platform <> 'chatgpt-shopping'
        and pr.created_at >= coalesce(p_prev_from, p_from)
        and pr.created_at <= p_to
        and (p_models     is null or pr.model_used = any (p_models))
        and (p_regions    is null or pr.region = any (p_regions))
        and (p_prompt_ids is null or pr.prompt_id = any (p_prompt_ids))
      group by 1, 2
    ) s
  ), '[]'::jsonb);
end;
$$;

comment on function public.citation_position_summary(uuid, timestamptz, timestamptz, timestamptz, text[], text[], uuid[], boolean) is
  'Citation position (#3646): cited answers and rank sums per platform (and prompt, with p_by_prompt) over [p_from, p_to] and [p_prev_from, p_from), as one jsonb array. Security definer, for a person who can access the brand (can_access_brand) and the service role; anyone else reads null.';

revoke execute on function public.citation_position_summary(uuid, timestamptz, timestamptz, timestamptz, text[], text[], uuid[], boolean)
  from public, anon;
grant execute on function public.citation_position_summary(uuid, timestamptz, timestamptz, timestamptz, text[], text[], uuid[], boolean)
  to authenticated, service_role;

reset lock_timeout;
