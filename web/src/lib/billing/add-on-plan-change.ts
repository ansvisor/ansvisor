import { stripe } from '@/lib/stripe';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { addOnsThroughPlanChange, type CartItem, type PeriodRow } from './add-on-cart';
import { resolveAddOnPrice, type ResolvableRow } from './add-on-prices';

/**
 * The add-on items through a plan change (00546): on Growth they move to
 * the new interval's prices in the same update (tracking slots on
 * Enterprise too, 00564); on any other plan they end, their unused time
 * credited. Null when one has no price on the new interval: the change
 * doesn't go ahead. Billing's plan change (api/stripe/subscription) and an
 * agency plan bought (api/stripe/agency) send these with the plan's item.
 * Server only.
 */
export async function addOnItemChanges(
  items: CartItem[],
  target: { planId: string; interval: 'month' | 'year' },
): Promise<Record<string, unknown>[] | null> {
  const { data, error } = await supabaseAdmin
    .from('add_on_products')
    .select(
      'id, kind, billing, active, price_cents, currency, grant_prompts, grant_brands, platform, grant_slots, stripe_price_id, stripe_lookup_key',
    )
    .in('kind', ['tracking', 'brand', 'slots']);
  if (error) throw new Error(error.message);
  const catalog = (data ?? []) as (PeriodRow & ResolvableRow)[];
  const plan = addOnsThroughPlanChange(items, catalog, target);
  if (plan.missing.length) return null;
  const changes: Record<string, unknown>[] = plan.removals.map((id) => ({ id, deleted: true }));
  for (const swap of plan.swaps) {
    const price = await resolveAddOnPrice(stripe, swap.row as PeriodRow & ResolvableRow);
    if (!price) return null;
    changes.push({ id: swap.itemId, price });
  }
  return changes;
}
