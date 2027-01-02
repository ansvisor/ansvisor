import type Stripe from 'stripe';
import { isCloud } from '@/config/plans';
import { contractPlanOf } from '@/lib/agency-plans';
import { mayDoAdminWork } from '@/lib/custom-role-permissions';
import { simulationAccess, type AccessOrg, type AccessRow } from '@/lib/simulation/access';
import { simulationEnabled } from '@/lib/simulation/flag';
import type { PackOffer, PackSize } from '@/lib/simulation/packs';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { resolveAddOnPrice, type ResolvableRow } from './add-on-prices';
import { addMonthsUtc, loadStripe } from './add-ons';
import { quotaWindowEnd } from './quota-window';

/**
 * Who may buy simulation packs (00840) and what is on sale: Growth and the
 * agency plans, in Settings › Billing's cart. Starter is shown Growth. An
 * Enterprise account made by hand has its number in its contract; a trial and
 * a free account can't buy. Nothing while the simulation is off, off the
 * cloud, or while a pack has no Stripe price.
 */

interface PlanRow {
  plan?: unknown;
  contract_plan?: unknown;
}

/** Whether this plan buys packs: Growth, and an agency's contract. */
export const sellsSimulations = (org: PlanRow): boolean =>
  org.plan === 'growth' || contractPlanOf(org) !== null;

type SaleRow = ResolvableRow & { grant_simulations: number };

/** A page waits for this answer: no packs are better than a slow page. */
const QUICK = { timeout: 2500, maxNetworkRetries: 0 };
/** A sale with no price, or no answer, is asked about again after this long, not on each page. */
const ASK_AGAIN_MS = 5 * 60_000;
let nothingAt = 0;
/** For the tests. */
export const askAgain = () => void (nothingAt = 0);

/** The packs on sale, smallest first: those whose Stripe price is open. */
export async function simulationPacksOnSale(stripe?: Stripe | null): Promise<PackSize[]> {
  if (!isCloud() || !simulationEnabled() || Date.now() - nothingAt < ASK_AGAIN_MS) return [];
  const { data, error } = await supabaseAdmin
    .from('add_on_products')
    .select(
      'id, kind, price_cents, currency, billing, grant_simulations, stripe_lookup_key, stripe_price_id',
    )
    .eq('kind', 'simulations')
    .eq('active', true)
    .eq('sale', 'self_serve');
  if (error) throw new Error(error.message);
  const client = stripe ?? (await loadStripe());
  const rows = (data ?? []) as SaleRow[];
  const open = client
    ? await Promise.all(
        rows.map(async (row) => (await resolveAddOnPrice(client, row, QUICK)) && row),
      ).catch((err) => {
        nothingAt = Date.now();
        throw err;
      })
    : [];
  const sizes = open
    .filter((row): row is SaleRow => Boolean(row))
    .map((row) => ({ units: row.grant_simulations, priceCents: row.price_cents }))
    .sort((a, b) => a.units - b.units);
  if (!sizes.length) nothingAt = Date.now();
  return sizes;
}

/**
 * What the signed-in person's workspace can do for more simulations. Null for
 * anyone who can't pay for it, and when it can't be read: the page then says
 * to write to us, as without packs.
 */
export async function readPackOffer(): Promise<PackOffer> {
  try {
    if (!isCloud() || !simulationEnabled()) return null;
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('organization_id, role')
      .eq('id', user.id)
      .maybeSingle();
    const organizationId = profile?.organization_id as string | undefined;
    if (!organizationId) return null;
    const { data: org } = await supabaseAdmin
      .from('organizations')
      .select(
        'plan, contract_plan, subscription_status, trial_without_card, stripe_subscription_id, cancel_at_period_end',
      )
      .eq('id', organizationId)
      .maybeSingle();
    if (
      !org ||
      org.subscription_status !== 'active' ||
      org.trial_without_card ||
      !org.stripe_subscription_id ||
      org.cancel_at_period_end
    )
      return null;
    const buys = sellsSimulations(org);
    if (!buys && org.plan !== 'starter') return null;
    if (!(await mayDoAdminWork(user.id, organizationId, profile?.role, 'billing'))) return null;
    if (!(await simulationPacksOnSale()).length) return null;
    return buys ? 'buy' : 'growth';
  } catch (err) {
    console.error('[simulation-packs] Offer not read:', err);
    return null;
  }
}

/** Settings › Billing's pack card. */
export interface PlanSimulationsView {
  /** `growth`: Starter, which is shown what Growth has. */
  mode: 'buy' | 'growth';
  /** The plan's own number: what is left of it and when it starts again. */
  month: { left: number; limit: number; resetsAt: string };
  /** What packs hold, and when the first of them ends; null without one. */
  packs: { left: number; until: string } | null;
  sizes: PackSize[];
}

/** Null where there is nothing to show: see above. A read that failed hides the card, not the cart. */
export async function simulationsView(
  organizationId: string,
  org: AccessOrg & PlanRow & { subscription_ends_at?: string | null },
): Promise<PlanSimulationsView | null> {
  try {
    if (!isCloud() || !simulationEnabled()) return null;
    const buys = sellsSimulations(org);
    if ((!buys && org.plan !== 'starter') || org.subscription_status !== 'active') return null;
    const sizes = await simulationPacksOnSale();
    if (!sizes.length) return null;
    const own = await supabaseAdmin
      .from('simulation_allowances')
      .select('monthly_prompts, free_from')
      .eq('organization_id', organizationId)
      .maybeSingle();
    if (own.error) throw new Error(own.error.message);
    const { limit, since, open } = simulationAccess(org, own.data as AccessRow | null);
    // Nothing to buy for what it may not use yet (early access).
    if (!open) return null;
    // A number given once is a trial's: it can't buy.
    if (since) return null;
    const end = quotaWindowEnd(org.subscription_ends_at);
    const [used, bought] = await Promise.all([
      supabaseAdmin.rpc('simulation_prompts_used', {
        p_organization_id: organizationId,
        p_since: addMonthsUtc(end, -1).toISOString(),
      }),
      supabaseAdmin.rpc('simulation_packs_left', { p_organization_id: organizationId }),
    ]);
    if (used.error) throw new Error(used.error.message);
    if (bought.error) throw new Error(bought.error.message);
    const [row] = (used.data ?? []) as { prompts: number }[];
    const held = ((bought.data ?? []) as { prompts_left: number; expires_at: string }[]).filter(
      (p) => p.prompts_left > 0,
    );
    return {
      mode: buys ? 'buy' : 'growth',
      month: {
        left: Math.max(0, limit - Number(row?.prompts ?? 0)),
        limit,
        resetsAt: end.toISOString(),
      },
      packs: held.length
        ? { left: held.reduce((sum, p) => sum + p.prompts_left, 0), until: held[0].expires_at }
        : null,
      sizes,
    };
  } catch (err) {
    console.error('[simulation-packs] Card not read:', err);
    return null;
  }
}
