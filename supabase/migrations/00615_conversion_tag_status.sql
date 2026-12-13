-- ============================================================================
-- 00615: whether a brand's conversions tag works, and its latest test
-- ============================================================================
-- Settings › Brands › Tracking › Conversions from AI visits (CE-017, 00286)
-- gave the tag and the calls to copy, and nothing said whether they work.
-- The card now shows it, from three small columns the server writes and the
-- brand's conversions themselves:
--
--   * brands.conversion_tag_seen_at: when the server last took an event (a
--     page or a conversion, a test's too) from a tag installed with
--     conversions (data-c="1") while the brand has them on. Written at most
--     once per brand every ten minutes (server/src/lib/
--     conversion-tag-status.js), so it reads "seen 5 minutes ago", never to
--     the second.
--   * brands.conversion_test_at, conversion_test_goal, conversion_test_path:
--     the brand's latest test conversion, from a page opened with the card's
--     Test link (?ansvisor_test=1): when, its goal, and its page's path (no
--     query string). A test is never stored as a journey's event
--     (ai_traffic_events) nor as a visit (ai_traffic_logs): these columns
--     are all it leaves. The card shows it for 24 hours.
--
-- Only the server writes them: a member's own insert or update of a brand
-- that sets or changes them is refused (the trigger below, as 00473 does
-- for the brand's Google properties); one that leaves them as they are goes
-- through. Members read them with the brand.
--
-- Columns and a trigger only: nothing is filled, nothing is indexed.

alter table public.brands
  add column if not exists conversion_tag_seen_at timestamptz,
  add column if not exists conversion_test_at timestamptz,
  add column if not exists conversion_test_goal text
    check (conversion_test_goal in ('signup', 'demo', 'order', 'booking', 'newsletter', 'custom')),
  add column if not exists conversion_test_path text
    check (char_length(conversion_test_path) between 1 and 2048);

comment on column public.brands.conversion_tag_seen_at is
  '00615: when the server last took an event from the brand''s tag installed with conversions (data-c="1"), a test''s too; written at most once every ten minutes.';
comment on column public.brands.conversion_test_at is
  '00615: when the brand''s latest test conversion arrived, from the Test link in Settings (?ansvisor_test=1). A test is never stored as an event or a visit.';
comment on column public.brands.conversion_test_goal is
  '00615: the latest test conversion''s goal (signup, demo, order, booking, newsletter, custom).';
comment on column public.brands.conversion_test_path is
  '00615: the path of the page the latest test conversion was sent from, without its query string.';

create or replace function public.guard_brand_conversion_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select rolbypassrls from pg_catalog.pg_roles where rolname = current_user) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.conversion_tag_seen_at is not null
       or new.conversion_test_at is not null
       or new.conversion_test_goal is not null
       or new.conversion_test_path is not null
    then
      raise exception 'a brand''s conversion tag status is set server-side' using errcode = '42501';
    end if;
  elsif new.conversion_tag_seen_at is distinct from old.conversion_tag_seen_at
     or new.conversion_test_at is distinct from old.conversion_test_at
     or new.conversion_test_goal is distinct from old.conversion_test_goal
     or new.conversion_test_path is distinct from old.conversion_test_path
  then
    raise exception 'a brand''s conversion tag status is set server-side' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists brands_guard_conversion_status on public.brands;
create trigger brands_guard_conversion_status
  before insert or update on public.brands
  for each row execute function public.guard_brand_conversion_status();

notify pgrst, 'reload schema';
