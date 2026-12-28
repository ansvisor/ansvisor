-- ============================================================================
-- 00764: A brand's rules for prompt suggestions, in its own words
-- ============================================================================
-- Owner decision, 2026-12-28: before asking for suggestions, a person can set
-- rules for them, such as "only buying questions" or "keep them short". Every
-- suggestion written for the brand follows them: Find New Prompts, By topic,
-- the brand's keywords and a page's prompts.
--
-- prompt_rules: as brand_rules (00450), at most 30 rules of at most 300
-- characters each, as the app saves them (trimmed, each once). Admins and
-- managers change them, as the brand's other settings (brands: admin/manager
-- update). A constant default, so the table isn't rewritten.

alter table public.brands
  add column if not exists prompt_rules text[] not null default '{}'
    check (
      cardinality(prompt_rules) <= 30
      and char_length(array_to_string(prompt_rules, '')) <= 9000
    );

comment on column public.brands.prompt_rules is
  '00764: the brand''s rules for prompt suggestions in its own words (at most 30, 300 characters each), followed by everything that writes suggestions for it.';

notify pgrst, 'reload schema';
