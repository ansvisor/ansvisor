-- ============================================================================
-- 00773: new prices for content packs (owner's decision, 29 Dec 2026)
-- ============================================================================
-- Small $59 ($39 before), Medium $109 ($69), Large $199 ($129). What a pack
-- adds stays as it was.
--
-- As the slots' prices (00771): each has a new Stripe price with a lookup key
-- of its own (…_v2), which the app opens beside the old one the first time it
-- is needed, so the row lets go of the old price's id. A pack is one payment:
-- nothing already bought changes.
--
-- A row staff priced otherwise is left as it is; running it again changes
-- nothing.
update public.add_on_products p
set price_cents = n.cents,
    stripe_lookup_key = p.stripe_lookup_key || '_v2',
    stripe_price_id = null
from (values
  ('ai_topup_5x', 3900, 5900),
  ('ai_topup_10x', 6900, 10900),
  ('ai_topup_20x', 12900, 19900)
) as n(id, old_cents, cents)
where p.id = n.id
  and p.kind = 'ai_topup'
  and p.stripe_lookup_key = 'addon_' || n.id
  and p.price_cents = n.old_cents;
