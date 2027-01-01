'use server';

import { revalidatePath } from 'next/cache';
import { isChatStaff } from '@/lib/chat/staff';
import { parseOffer, planOfferOf } from '@/lib/plan-offer';
import { simulationEnabled } from '@/lib/simulation/flag';
import { isUuid } from '@/lib/staff-accounts';
import { overridesOf } from '@/lib/staff-plan-overrides';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import type { Json } from '@/types/supabase';

/** Why it was refused, as the page words it. */
export type PlanOfferResult = { ok: true } | { ok: false; reason: 'invalid' | 'not_found' };

/**
 * Sets the plans a handed-over account may buy (lib/plan-offer.ts): the only
 * ones it ever sees. A plan it already pays for doesn't change; the next one
 * it buys does. With Customer Simulation on, a deal says how many prompts it
 * may simulate. Refused for an account that buys as everyone does.
 *
 * Staff only (STAFF_EMAILS, lib/chat/staff.ts): anyone else is told nothing
 * is there. An error from the database is thrown.
 */
export async function savePlanOffer(
  organizationId: string,
  input: unknown,
): Promise<PlanOfferResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) throw new Error('Not found');
  const offer = parseOffer(input);
  const unsaid = simulationEnabled() && offer?.deal?.simulatedPrompts === undefined;
  if (!isUuid(organizationId) || !offer || (offer.deal && unsaid))
    return { ok: false, reason: 'invalid' };

  const { data: org, error } = await supabaseAdmin
    .from('organizations')
    .select('id, plan_overrides')
    .eq('id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const before = planOfferOf(org?.plan_overrides);
  if (!org || !before) return { ok: false, reason: 'not_found' };

  const { error: writeError } = await supabaseAdmin
    .from('organizations')
    .update({ plan_overrides: { ...overridesOf(org.plan_overrides), offer } as unknown as Json })
    .eq('id', org.id);
  if (writeError) throw new Error(writeError.message);

  const { error: logError } = await supabaseAdmin.from('staff_account_changes').insert({
    organization_id: org.id,
    staff_email: (user.email ?? '').trim().toLowerCase(),
    action: 'plan_offer_changed',
    details: { before: { offer: before }, after: { offer } } as unknown as Json,
  });
  if (logError) throw new Error(logError.message);
  revalidatePath(`/dashboard/admin/accounts/${org.id}`);
  return { ok: true };
}
