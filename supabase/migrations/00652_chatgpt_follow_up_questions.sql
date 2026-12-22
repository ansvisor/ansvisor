-- ============================================================================
-- 00652: ChatGPT's suggested follow-up questions, kept with the answer (#3530)
-- ============================================================================
-- ChatGPT ends many answers with follow-up questions it suggests to the
-- person. The answer provider already returns them with every ChatGPT answer
-- we fetch; until now they were dropped. They are kept on the answer row, and
-- the most frequent ones not yet tracked become prompt suggestions with the
-- source 'chatgpt'.
--
-- prompt_results.follow_up_questions: a jsonb array of question strings, or
-- null when the answer had none (every platform but ChatGPT, and every answer
-- stored before this migration). Nullable with no default, so adding it is a
-- catalog change only: no table rewrite and no backfill.
--
-- prompt_suggestions: 'chatgpt' joins the allowed sources. The check is added
-- NOT VALID and then validated, so the table is not locked against writes
-- while its rows are checked.
--
-- Safe to run twice.

alter table public.prompt_results
  add column if not exists follow_up_questions jsonb;

comment on column public.prompt_results.follow_up_questions is
  'ChatGPT''s suggested follow-up questions for this answer (00652): a jsonb array of strings. Null when the answer had none, for other platforms, and for answers stored before 00652.';

alter table public.prompt_suggestions drop constraint if exists prompt_suggestions_source_check;
alter table public.prompt_suggestions add constraint prompt_suggestions_source_check
  check (source = any (array['llm', 'heuristic', 'gsc', 'ga', 'catalog', 'business_hub', 'chatgpt']))
  not valid;
alter table public.prompt_suggestions validate constraint prompt_suggestions_source_check;

comment on column public.prompt_suggestions.source is
  'Where the suggestion came from: llm, heuristic, gsc, ga, catalog, business_hub (00527: a ChatGPT Business Hub discovery topic, kept 30 days and never replaced by a refresh), or chatgpt (00652: a follow-up question ChatGPT suggested after the brand''s tracked answers).';

notify pgrst, 'reload schema';
