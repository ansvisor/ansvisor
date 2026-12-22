-- ============================================================================
-- 00641: answer text retention (Scale PR 15)
-- ============================================================================
-- An AI answer's full text is kept for 13 months (owner, 2026-12-17). After
-- that the row stays, with its scores, counts, mentions and citations, so
-- every trend, total and rollup reads as before; only `response` is emptied.
--
-- Schema only: this file adds the function and changes no row. The nightly
-- job (server/src/lib/answer-retention.js) calls it brand by brand, a small
-- batch at a time: idempotent (an emptied row is never picked again) and
-- resumable (a stopped night carries on the next one).

create or replace function public.clear_old_answer_text(
  p_brand_id uuid,
  p_before timestamptz,
  p_limit integer default 2000
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cleared integer;
begin
  if p_brand_id is null then
    raise exception 'A brand is required';
  end if;
  if p_before is null or p_before > now() - interval '13 months' then
    raise exception 'Answer text is kept for at least 13 months';
  end if;
  update public.prompt_results
  set response = ''
  where id in (
    select id from public.prompt_results
    where brand_id = p_brand_id
      and created_at < p_before
      and response <> ''
    order by created_at
    limit greatest(1, least(coalesce(p_limit, 2000), 5000))
  );
  get diagnostics v_cleared = row_count;
  return v_cleared;
end;
$$;

comment on function public.clear_old_answer_text(uuid, timestamptz, integer) is
  'Answer text retention (00641): empties response on a brand''s answers older than p_before (at least 13 months ago), oldest first, p_limit at a time; scores, counts and citations stay. Answers how many it emptied. Called nightly by the server, brand by brand.';

revoke all on function public.clear_old_answer_text(uuid, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.clear_old_answer_text(uuid, timestamptz, integer) to service_role;
