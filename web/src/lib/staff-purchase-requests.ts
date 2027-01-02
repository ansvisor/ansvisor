import { PLANS, type PlanId } from '@/config/plans';
import { contractPlanOf, type ContractPlanId } from '@/lib/agency-plans';
import { DEFAULT_RECIPIENTS, type AccessKind, type RequestPeriod } from '@/lib/purchase-requests';
import { supabaseAdmin } from '@/lib/supabase/admin';

/**
 * What Ansvisor staff's Requests page reads (/dashboard/admin/requests,
 * 00816): the customers asking to buy more or to try an area in early access
 * (00846), and whom the e-mail about one goes to. Read with the service role, so only after the page has checked the
 * person is staff (lib/chat/staff.ts). The writes are
 * lib/actions/staff-purchase-requests.ts. Server only; plain module.
 */

/** The requests listed at most, the newest first. */
export const REQUESTS_LIMIT = 200;

interface Wish {
  kind: 'simulation_questions';
  amount: number;
  period: RequestPeriod;
}
/** To try an area: nothing to count. */
interface AccessWish {
  kind: AccessKind;
}

export type StaffRequest = (Wish | AccessWish) & {
  id: string;
  account: { id: string; name: string };
  /** Null once the brand is deleted. */
  brand: string | null;
  email: string;
  /** Who asked; null when they can't be read. */
  person: { name: string | null; role: string | null } | null;
  /** The account's plan now; null before it has one. */
  plan: { id: PlanId; contract: ContractPlanId | null; trial: boolean } | null;
  note: string | null;
  createdAt: string;
  emailed: boolean;
  doneAt: string | null;
  doneBy: string | null;
};

/** Requests still to be dealt with, or those that were. */
export async function listPurchaseRequests(done: boolean): Promise<StaffRequest[]> {
  const select = supabaseAdmin
    .from('purchase_requests')
    .select(
      'id, email, requested_by, kind, amount, period, note, created_at, emailed_at, done_at, done_by, organizations(id, name, plan, contract_plan, subscription_status, trial_without_card), brands(name)',
    );
  const { data, error } = await (
    done ? select.not('done_at', 'is', null) : select.is('done_at', null)
  )
    .order('created_at', { ascending: false })
    .limit(REQUESTS_LIMIT);
  if (error) throw new Error(`purchase requests: ${error.message}`);
  const rows = data ?? [];
  const asked = [...new Set(rows.map((row) => row.requested_by))];
  // A list without the names is better than none.
  const people = asked.length
    ? await supabaseAdmin.from('profiles').select('id, full_name, role').in('id', asked)
    : null;
  if (people?.error) console.error('[staff-purchase-requests] No names', people.error.message);
  return rows.map((row) => {
    const account = [row.organizations].flat()[0];
    const person = people?.data?.find(({ id }) => id === row.requested_by);
    const wish = (
      row.kind === 'simulation_questions'
        ? { kind: row.kind, amount: row.amount, period: row.period }
        : { kind: row.kind }
    ) as Wish | AccessWish;
    return {
      ...wish,
      id: row.id,
      account: { id: account?.id ?? '', name: account?.name ?? '' },
      brand: [row.brands].flat()[0]?.name ?? null,
      email: row.email,
      person: person ? { name: person.full_name, role: person.role } : null,
      plan:
        account?.plan && account.plan in PLANS
          ? {
              id: account.plan as PlanId,
              contract: contractPlanOf(account),
              trial:
                account.subscription_status === 'trialing' || account.trial_without_card === true,
            }
          : null,
      note: row.note,
      createdAt: row.created_at,
      emailed: row.emailed_at !== null,
      doneAt: row.done_at,
      doneBy: row.done_by,
    };
  });
}

/** How many wait, for the staff pages' tab; null when it can't be read, so that page still opens. */
export async function countOpenRequests(): Promise<number | null> {
  const { count, error } = await supabaseAdmin
    .from('purchase_requests')
    .select('id', { count: 'exact', head: true })
    .is('done_at', null);
  if (error) console.error('[staff-purchase-requests] Could not count', error.message);
  return error ? null : (count ?? 0);
}

/** Whom a request is e-mailed to. */
export async function readRequestRecipients(): Promise<string[]> {
  const { data, error } = await supabaseAdmin
    .from('purchase_request_settings')
    .select('recipients')
    .maybeSingle();
  if (error) throw new Error(`purchase request settings: ${error.message}`);
  return data?.recipients?.length ? data.recipients : DEFAULT_RECIPIENTS;
}
