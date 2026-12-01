-- ============================================================================
-- 00575: A brand's other names
-- ============================================================================
-- An e-commerce brand saved as "Lacoste (Eren)" showed no mentions: answers
-- name it "Lacoste", and a mention was counted on the saved name alone.
-- Tracking now matches the brand by its name, that name without a note in
-- brackets, and the other names saved here (Settings › General, "Other
-- names"), as a competitor is matched by the names merged into it (00543).
--
-- aliases: at most 20 names of at most 100 characters each, as the app saves
-- them (trimmed, each once). Admins and managers change them, as the brand's
-- other settings (brands: admin/manager update).
--
-- Schema only: a column with a constant default, nothing backfilled.

alter table public.brands
  add column if not exists aliases text[] not null default '{}'
    check (
      cardinality(aliases) <= 20
      and char_length(array_to_string(aliases, '')) <= 2000
    );

comment on column public.brands.aliases is
  '00575: other names AI answers may use for the brand (at most 20, 100 characters each), matched as its name when answers are counted.';

notify pgrst, 'reload schema';
