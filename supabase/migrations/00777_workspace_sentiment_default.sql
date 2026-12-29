-- ============================================================================
-- 00777: a new brand follows its workspace's sentiment switch
-- ============================================================================
-- Ansvisor staff can turn sentiment off for a whole workspace on its account
-- page: `organizations.automation_settings.sentiment.enabled = false` (00631),
-- which turns it off on every brand it has (brands.sentiment_enabled, 00622).
-- A brand added later starts off too.
--
-- The trigger fires after brands_guard_server_columns (triggers of one kind
-- fire by name), which goes on refusing the column from an end user's JWT.
--
-- One function and one trigger: no table, index or row is touched.
create or replace function public.brand_sentiment_from_workspace()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.organizations o
    where o.id = new.organization_id
      and o.automation_settings -> 'sentiment' ->> 'enabled' = 'false'
  ) then
    new.sentiment_enabled := false;
  end if;
  return new;
end;
$$;

revoke all on function public.brand_sentiment_from_workspace() from public, anon, authenticated;

drop trigger if exists brands_sentiment_from_workspace on public.brands;

create trigger brands_sentiment_from_workspace
  before insert on public.brands
  for each row
  execute function public.brand_sentiment_from_workspace();
