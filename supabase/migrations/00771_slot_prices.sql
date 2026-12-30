-- ============================================================================
-- 00771: new prices for extra tracking slots (owner's decision, 29 Dec 2026)
-- ============================================================================
-- 100 slots a month cost $20 on the standard platforms ($15 before), $60 on
-- ChatGPT Ads and Meta AI ($45) and $80 on Perplexity, Claude, Grok and
-- Microsoft Copilot ($60). Yearly stays ten months.
--
-- Stripe's prices can't change their amount, so each has a new price with a
-- lookup key of its own (…_v2). The row lets go of the old price's id: the
-- first purchase finds the new one by its key and checks the amount. Until
-- that price is open in Stripe, the platform's slots aren't sold.
--
-- A subscription keeps the price it has: its old item still counts by its
-- metadata (addon, platform, units), and moves to the new price when its
-- number of slots changes.
--
-- A row staff priced otherwise is left as it is; running it again changes
-- nothing.
update public.add_on_products p
set price_cents = n.cents * case when p.billing = 'yearly' then 10 else 1 end,
    stripe_lookup_key = p.stripe_lookup_key || '_v2',
    stripe_price_id = null
from (values (1500, 2000), (4500, 6000), (6000, 8000)) as n(old_cents, cents)
where p.kind = 'slots'
  and p.stripe_lookup_key ~ '^addon_slots_.*_(month|year)$'
  and p.price_cents = n.old_cents * case when p.billing = 'yearly' then 10 else 1 end;
