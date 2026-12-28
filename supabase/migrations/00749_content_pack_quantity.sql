-- 00749: Content packs by quantity, with Site Audits
--
-- A content pack (add_on_products kind 'ai_topup', 00546) is bought one or
-- more at a time, and each also adds Site Audits to the billing month it is
-- paid in. Schema and three catalog rows only; prices don't change.
--
--   * add_on_products.grant_site_audits: the Site Audits one pack adds
--     (100, 200 and 400 for the 5x, 10x and 20x packs).
--   * add_on_purchases.quantity: how many of the product the purchase is for.
--     The webhook grants the product times it, once. Purchases made before
--     were for one.
--   * usage_top_ups.site_audits: what the purchase added to the month's Site
--     Audits. Top-ups already granted keep what they gave: 0.
--
-- Constant defaults: no table is rewritten.

alter table public.add_on_products
  add column if not exists grant_site_audits integer check (grant_site_audits > 0);

alter table public.add_on_products
  drop constraint if exists add_on_products_site_audits_check;

alter table public.add_on_products
  add constraint add_on_products_site_audits_check
    check (kind = 'ai_topup' or grant_site_audits is null);

comment on column public.add_on_products.grant_site_audits is
  'kind = ai_topup: the Site Audits one pack adds to the billing month it is paid in; null adds none (00749).';

-- Run again, it leaves them as staff may have changed them.
update public.add_on_products p
set grant_site_audits = v.audits
from (
  values ('ai_topup_5x', 100), ('ai_topup_10x', 200), ('ai_topup_20x', 400)
) as v(id, audits)
where p.id = v.id
  and p.kind = 'ai_topup'
  and p.grant_site_audits is null;

alter table public.add_on_purchases
  add column if not exists quantity integer not null default 1
    check (quantity between 1 and 10);

comment on column public.add_on_purchases.quantity is
  'How many of the product this purchase is for (content packs: 1 to 10); the webhook grants the product times it, once (00749).';

alter table public.usage_top_ups
  add column if not exists site_audits integer not null default 0
    check (site_audits >= 0);

comment on column public.usage_top_ups.site_audits is
  'Site Audits it adds to the quota window it was paid in (00749).';

notify pgrst, 'reload schema';
