-- ============================================================================
-- 00758: the currency Google Analytics reports a brand's revenue in
-- ============================================================================
-- Google Analytics' purchase revenue was stored as a plain number, so AI
-- Traffic & Revenue, reports and Portfolio showed amounts without saying what
-- they are in. Every report names its currency (metadata.currencyCode, ISO
-- 4217: the property's own), and the sync now keeps it on the brand.
--
--   * brands.ga_currency: that code. Null until the next sync, or while
--     Analytics doesn't say; the app then says the currency isn't known.
--   * It belongs to the property: guard_brand_google_properties (00473)
--     clears it when the brand's property changes without a new code, and
--     keeps it to the server as it keeps the property.
--
-- Column and function only; the daily sync fills it. It applies in seconds.

alter table public.brands add column if not exists ga_currency text;

comment on column public.brands.ga_currency is
  'ISO 4217 code of the Google Analytics property''s revenue, from its reports (00758). Null: not known.';

create or replace function public.guard_brand_google_properties()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
     and new.ga_property_id is distinct from old.ga_property_id
     and new.ga_currency is not distinct from old.ga_currency
  then
    new.ga_currency := null;
  end if;
  if (select rolbypassrls from pg_catalog.pg_roles where rolname = current_user) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.gsc_property is not null or new.ga_property_id is not null
       or new.ga_currency is not null
    then
      raise exception 'a brand''s Google properties are set server-side' using errcode = '42501';
    end if;
  elsif new.gsc_property is distinct from old.gsc_property
     or new.ga_property_id is distinct from old.ga_property_id
     or new.ga_currency is distinct from old.ga_currency
  then
    raise exception 'a brand''s Google properties are set server-side' using errcode = '42501';
  end if;
  return new;
end;
$$;
