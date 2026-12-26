-- ============================================================================
-- 00741: Prompt suggestions from Ansvisor Prompt Data Sets
-- ============================================================================
-- Prompts › Suggestions › Find New Prompts can bring prompts in from a
-- published data set of the brand's industry (00740,
-- server/src/lib/data-set-suggestions.js). prompt_suggestions.source gains
-- 'data_set'; its source_data keeps the industry, the keywords the prompt was
-- written from and their Google searches a month.
--
-- A check: schema only, applies in seconds. Added NOT VALID and validated
-- after, as 00739 did.

alter table public.prompt_suggestions drop constraint if exists prompt_suggestions_source_check;
alter table public.prompt_suggestions add constraint prompt_suggestions_source_check
  check (source = any (array['llm', 'heuristic', 'gsc', 'ga', 'catalog', 'business_hub', 'chatgpt', 'keyword_import', 'fanout', 'gap', 'data_set']))
  not valid;
alter table public.prompt_suggestions validate constraint prompt_suggestions_source_check;

comment on column public.prompt_suggestions.source is
  'Where the suggestion came from: llm, heuristic, gsc, ga, catalog, business_hub (00527), chatgpt (a ChatGPT follow-up question, #3530), keyword_import (00666), fanout (a search ChatGPT ran for a tracked prompt, 00683), gap (a tracked prompt whose answers name competitors and not the brand, 00739) or data_set (a prompt of an Ansvisor Prompt Data Set, 00741).';
