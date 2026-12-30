-- ============================================================================
-- 00795: every prompt answered in another language, and a complete probe
-- ============================================================================
-- Follow-up to 00792-00794 (#4241, #4242, #4237):
--
--   * mentions_language_prompts returns one array, as insights_prompt_filter
--     (00592): as rows, the API's row limit could cut a long list short.
--   * answer_shape_unread: whether a day still holds answers whose place, form
--     or language isn't read. The backfill asked for a prompt with none read,
--     so it passed over a day where each has one answer from before 00792 and
--     one from after it.
--
-- Functions only: nothing here writes a row.

set lock_timeout = '5s';

-- ─── The prompts with an answer in another language: 00794's, as an array ───
-- Dropped first: create or replace can't change what a function returns.

drop function if exists public.mentions_language_prompts(uuid, timestamptz, timestamptz, text);
create function public.mentions_language_prompts(
  p_brand_id  uuid,
  p_date_from timestamptz default null,
  p_date_to   timestamptz default null,
  p_search    text        default null
)
returns uuid[]
language sql
stable
security definer
set search_path to 'public'
as $$
  with marked as (
  select d.prompt_id
  from public.mentions_prompt_daily d
  where (auth.role() is not distinct from 'service_role' or public.can_access_brand(p_brand_id))
    and d.brand_id = p_brand_id
    and d.language_other > 0
    and (p_date_from is null or d.day >= (p_date_from at time zone 'utc')::date)
    and (p_date_to is null or d.day <= (p_date_to at time zone 'utc')::date)
  union
  select pr.prompt_id
  from public.prompt_results pr
  where (auth.role() is not distinct from 'service_role' or public.can_access_brand(p_brand_id))
    and pr.brand_id = p_brand_id
    and pr.created_at >= greatest(p_date_from, now() - interval '1 day')
    and (p_date_to is null or pr.created_at <= p_date_to)
    and pr.language_mismatch
    and pr.prompt_id is not null
  )
  select array(
    select m.prompt_id
    from marked m
    join public.prompts p on p.id = m.prompt_id
    where nullif(btrim(p_search), '') is null
       or position(btrim(lower(p_search)) in lower(p.text)) > 0);
$$;

revoke execute on function public.mentions_language_prompts(
  uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.mentions_language_prompts(
  uuid, timestamptz, timestamptz, text) to authenticated, service_role;
comment on function public.mentions_language_prompts(uuid, timestamptz, timestamptz, text) is
  'The prompts with an answer in another language than theirs in a window (#4237), as one array, so no row limit cuts it. Security definer, for a person who can access the brand and for the service role; anyone else reads an empty one.';

-- ─── Whether a day has answers left to read ─────────────────────────────────

create or replace function public.answer_shape_unread(p_brand_id uuid, p_day date)
returns boolean
language sql
stable
set search_path to 'public'
as $$
  select exists (
      select 1
      from public.mentions_prompt_daily d
      where d.brand_id = p_brand_id
        and d.day = p_day
        and (d.language_read < d.answer_count
          or d.place_read < d.mention_answers
          or d.form_read < d.mention_answers))
    or exists (
      select 1
      from public.mentions_competitor_daily c
      where c.brand_id = p_brand_id
        and c.day = p_day
        and (c.place_read < c.mention_answers
          or c.form_read < c.mention_answers));
$$;

revoke execute on function public.answer_shape_unread(uuid, date) from public, anon, authenticated;
grant execute on function public.answer_shape_unread(uuid, date) to service_role;
comment on function public.answer_shape_unread(uuid, date) is
  'Whether a brand''s UTC day still holds answers whose place, form or language isn''t read, from its rollups. For the backfill (server/src/scripts/backfill-answer-shape.js) alone.';
