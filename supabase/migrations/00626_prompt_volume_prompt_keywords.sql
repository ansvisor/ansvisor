-- Which of a prompt's keywords are made of its own words (owner, 2026-12-14).
--
-- The Demand card showed a prompt's keywords, and they weren't the prompt's:
-- the analysis asked for five broad head terms of its category, so two
-- near-identical prompts could get 1 and 4 bars from whichever broad term
-- the model happened to pick. The analysis now gives two or three searches
-- made of the prompt's own words, which the Demand bars count, and two or
-- three broader searches close to its topic, shown as what feeds it.
--
-- prompt_volumes.keywords keeps every keyword, the prompt's own first, so
-- each older reader is unchanged. prompt_keywords says which of them are
-- the prompt's own. NULL: analyzed before this, so the nightly volume sweep
-- analyzes the prompt again (server/src/lib/volume-sweep.js), within its
-- nightly limit, brand by brand. Schema only: no row is written here.

ALTER TABLE public.prompt_volumes ADD COLUMN IF NOT EXISTS prompt_keywords text[];

COMMENT ON COLUMN public.prompt_volumes.prompt_keywords IS
  'The keywords made of the prompt''s own words, which the Demand bars count; the rest of keywords are broader searches that feed it. NULL: analyzed before 2026-12-14, analyzed again by the nightly volume sweep.';
