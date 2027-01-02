-- ============================================================================
-- 00846: Requests to try an area in early access
-- ============================================================================
-- purchase_requests (00816) also keeps a workspace's request to try Customer
-- Simulation or Ads while they are in early access. Such a request has no
-- amount and no period; one to buy more still needs both.
--
-- Schema only: the table is small, and its rows all fit the new checks.

set lock_timeout = '5s';

alter table public.purchase_requests
  alter column amount drop not null,
  alter column period drop not null,
  drop constraint if exists purchase_requests_kind_check,
  drop constraint if exists purchase_requests_amounts_check;

alter table public.purchase_requests
  add constraint purchase_requests_kind_check check (
    kind in ('simulation_questions', 'simulation_access', 'ads_access')
  ),
  add constraint purchase_requests_amounts_check check (
    case
      when kind in ('simulation_access', 'ads_access') then amount is null and period is null
      else amount is not null and period is not null
    end
  );

comment on table public.purchase_requests is
  'Customers asking to buy more than their plan holds (00816), or to try an area in early access (00846), read by staff. For the servers only.';

reset lock_timeout;

notify pgrst, 'reload schema';
