-- ============================================================================
-- 00653: the entities an answer names, kept with the answer (#3533, step 1)
-- ============================================================================
-- An answer can name the brand while it means something else with the same
-- name: a person, a place, another company. The answer provider already
-- returns what each answer names (`entities`), and ChatGPT tags the names in
-- its text with a category and a short description of which one it means.
-- Until now both were dropped. They are kept on the answer so a later change
-- can flag answers where the brand's name likely means another entity.
--
-- prompt_results.answer_entities: a jsonb array of
--   { "name": text, "type": text | null, "website_url": text | null,
--     "description": text | null }
-- at most 50 a row, or null when the answer named none (and for every answer
-- stored before this migration). Nullable with no default, so adding it is a
-- catalog change only: no table rewrite and no backfill.
--
-- Safe to run twice.

alter table public.prompt_results
  add column if not exists answer_entities jsonb;

comment on column public.prompt_results.answer_entities is
  'The entities the answer names (00653): a jsonb array of { name, type, website_url, description }, from the answer provider''s entities and ChatGPT''s entity tags. Null when it named none, and for answers stored before 00653.';

notify pgrst, 'reload schema';
