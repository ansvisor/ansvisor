-- ============================================================================
-- 00722: Citation position's read from an index alone
-- ============================================================================
-- citation_position_summary (00662) averages the rank of the brand's first
-- source over a range and the one before it. The rank is in no index, so the
-- read brought in every answer of both ranges from the table, 180 days of
-- them at 90 days, to use the few that cite the brand. When those answers
-- aren't in memory yet, that is most of the wait on a range's first pick.
--
-- This partial index holds the cited answers only, with every column the
-- function reads. The function and its results stay as they are.
--
-- On a synthetic 1.2 million answers (300,000 for the brand, 1 in 6 citing
-- it), right after a database restart: 90 days 4,179 -> 22 ms, 30 days
-- 1,258 -> 8 ms; pages read 109,518 -> 1,217 at 90 days. The index takes
-- 19 MB there and was built in 5 seconds.
--
-- On a large prompt_results, build the index by hand first, which doesn't
-- hold back tracking's writes; this migration then finds it in place:
--   create index concurrently if not exists idx_prompt_results_brand_cited
--     on public.prompt_results (brand_id, created_at desc)
--     include (prompt_id, platform, model_used, region, citation_position)
--     where citation_position is not null;
-- A concurrent build that is stopped leaves an invalid index behind: drop it
-- (drop index concurrently) and build it again before applying this.
--
-- Safe to run twice.

create index if not exists idx_prompt_results_brand_cited
  on public.prompt_results (brand_id, created_at desc)
  include (prompt_id, platform, model_used, region, citation_position)
  where citation_position is not null;
