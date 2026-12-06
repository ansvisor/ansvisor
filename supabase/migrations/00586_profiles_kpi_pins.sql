-- ============================================================================
-- 00586: a person's pinned metric cards on Visibility's Overview
-- ============================================================================
-- profiles.kpi_pins: the cards the person keeps in the Overview's one row,
-- in the order they pinned them, at most five ("visibility", "coverage", …);
-- null until they pin, and the web's defaults apply. Per person, never per
-- workspace or brand, so every device and brand shows the same row (owner,
-- 2026-12-06). Theirs to set, on their own row ("profiles: own row update",
-- 00001): 00228's guard keeps role and organization with the server and
-- leaves this column to the person.
--
-- Schema only: one nullable column on a small table, no backfill. The check
-- only keeps a stray value out; which cards exist is the web app's list
-- (web/src/lib/insights-kpi-pins.ts), so a new card needs no migration.

alter table public.profiles
  add column if not exists kpi_pins text[]
    constraint profiles_kpi_pins_format check (
      kpi_pins is null
      or (
        cardinality(kpi_pins) between 1 and 5
        and array_position(kpi_pins, null) is null
      )
    );

comment on column public.profiles.kpi_pins is
  'The metric cards the person pinned to Visibility Overview''s row, in order, at most five (web/src/lib/insights-kpi-pins.ts); null = the defaults.';
