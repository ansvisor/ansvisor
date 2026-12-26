-- A new brand reads the summed rollups from its first day.
--
-- Topics and Perception read their summed rollups (00536, 00540) only for
-- the brands listed in fast_rollups_ready and mentions_terms_packed_ready,
-- and only the backfill scripts, run by hand, list one. The refreshes write
-- the summed rows for every brand, in the same transaction as the rows they
-- sum, so a brand added since then has its whole history in them and still
-- read the slower ones.
--
-- A brand added from now on is listed as it is added, as
-- brand_filter_values_new_brand does for the filters. A demo brand stays out,
-- as the scripts leave it. Nothing is filled here: the brands added between
-- the scripts' last run and this migration are listed by running
-- backfill-fast-rollups.js and then backfill-perception-packed.js again,
-- which walk only the brands not listed yet.

create or replace function public.fast_rollups_new_brand()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_demo then
    return null;
  end if;
  insert into public.fast_rollups_ready (brand_id) values (new.id)
  on conflict (brand_id) do nothing;
  insert into public.mentions_terms_packed_ready (brand_id) values (new.id)
  on conflict (brand_id) do nothing;
  return null;
end;
$$;

revoke all on function public.fast_rollups_new_brand() from public, anon, authenticated;

-- Creating a trigger holds brands for a moment: behind a long transaction
-- this gives up after 5 s instead of queueing every write to brands.
set lock_timeout = '5s';

drop trigger if exists brands_fast_rollups_ready on public.brands;
create trigger brands_fast_rollups_ready
  after insert on public.brands
  for each row execute function public.fast_rollups_new_brand();

reset lock_timeout;
