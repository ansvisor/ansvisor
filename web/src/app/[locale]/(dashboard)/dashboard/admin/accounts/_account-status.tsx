'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { PLANS, type PlanId } from '@/config/plans';
import type { ContractPlanId } from '@/lib/agency-plans';
import { daysUntil } from '@/lib/settings-dots';

/** The staff page's word for a Stripe status, as Billing's badge colours it. */
const VARIANT: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  active: 'default',
  trialing: 'secondary',
  past_due: 'destructive',
  canceled: 'destructive',
};

const KNOWN = new Set(['active', 'trialing', 'past_due', 'canceled', 'incomplete']);

/**
 * A workspace's subscription status; a trial says how many days are left.
 * One Ansvisor staff stopped (00625) says so, rather than that it ended.
 */
export function AccountStatusBadge({
  status,
  endsAt,
  stoppedAt = null,
}: {
  status: string | null;
  endsAt: string | null;
  stoppedAt?: string | null;
}) {
  const t = useTranslations('staffAccounts.status');
  if (stoppedAt) {
    return (
      <Badge variant="destructive" data-slot="staff-account-stopped">
        {t('stopped')}
      </Badge>
    );
  }
  const value = status ?? 'incomplete';
  const label =
    value === 'trialing' && endsAt
      ? t('trialDaysLeft', { days: Math.max(0, daysUntil(endsAt, new Date())) })
      : KNOWN.has(value)
        ? t(value as 'active')
        : t('other', { status: value });
  return <Badge variant={VARIANT[value] ?? 'outline'}>{label}</Badge>;
}

/** The plan's name: the agency contract plan's, else the plan's own. */
export function usePlanName() {
  const tContract = useTranslations('contractPlans');
  return (planId: PlanId, contractPlan: ContractPlanId | null) =>
    contractPlan ? tContract(contractPlan) : PLANS[planId].name;
}
