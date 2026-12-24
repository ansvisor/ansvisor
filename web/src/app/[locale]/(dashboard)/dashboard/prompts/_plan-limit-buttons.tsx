'use client';

import { useTranslations } from 'next-intl';
import { ExternalLink } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { buttonVariants } from '@/components/ui/button-variants';
import { CONTACT_SALES_URL, PLANS } from '@/config/plans';
import { track } from '@/lib/analytics';
import { useUpgradeWallShown } from '@/lib/friction-events';
import { ADD_TRACKING_HREF } from '@/lib/billing/add-on-links';
import { Button } from '@/components/ui/button';
import { usePlanContext } from '@/components/providers/plan-provider';
import { useUserRole } from '@/hooks/use-user-role';
import { START_PLAN_EVENT } from '@/components/billing/start-plan-dialog';

const BILLING = '/dashboard/settings?tab=billing';

/**
 * Where to go past the plan's prompt limit (Simplify PR 16): Starter sees Growth's limit in
 * billing; Growth adds more tracking on Billing's add-ons card (00546);
 * Enterprise (custom limits) is raised by Ansvisor, so it contacts us. Self-hosted has no limit and no button. Each showing
 * counts as an upgrade wall, as before. A trial without a card (00582)
 * starts its plan today instead, for an admin (the trial band's dialog).
 */
export function PlanLimitButtons({
  planId,
  source,
  growthPrompts = PLANS.growth.limits.maxPrompts,
  size = 'default',
}: {
  planId: string;
  /** Where it shows, for `prompt_limit_see_growth`. */
  source: 'dialog' | 'import' | 'suggestions' | 'locations' | 'resume';
  growthPrompts?: number;
  /** Small beside the add paths' notes, as _prompt-limit-actions.tsx was. */
  size?: 'default' | 'sm';
}) {
  const t = useTranslations('prompts.waiting.dialog');
  const tNoCard = useTranslations('noCardTrial');
  const { noCardTrial, trialExtended } = usePlanContext();
  const { canAdmin } = useUserRole();
  useUpgradeWallShown(
    planId === 'self_hosted'
      ? null
      : { reason: 'plan_limit', feature: 'max_prompts', source: 'prompts' },
  );
  if (planId === 'self_hosted') return null;
  if (noCardTrial && canAdmin) {
    // The hybrid trial (00655): extending once comes first while it's unused.
    const open = (way: 'extend' | 'now') =>
      window.dispatchEvent(new CustomEvent(START_PLAN_EVENT, { detail: way }));
    return (
      <>
        {!trialExtended && (
          <Button
            size={size}
            onClick={() => {
              track('prompt_limit_extend_trial', { source });
              open('extend');
            }}
          >
            {tNoCard('unlock')}
          </Button>
        )}
        <Button
          variant="outline"
          size={size}
          onClick={() => {
            track('prompt_limit_start_plan', { source });
            open('now');
          }}
        >
          {tNoCard('startPlan')}
        </Button>
      </>
    );
  }
  if (planId === 'starter') {
    return (
      <Link
        href={BILLING}
        onClick={() => track('prompt_limit_see_growth', { source })}
        className={buttonVariants({ variant: 'outline', size })}
      >
        {t('seeGrowth', { count: growthPrompts })}
      </Link>
    );
  }
  if (planId === 'growth') {
    return (
      <Link
        href={ADD_TRACKING_HREF}
        onClick={() => track('add_on_entry', { source })}
        className={buttonVariants({ variant: 'outline', size })}
      >
        {t('addTracking')}
      </Link>
    );
  }
  return (
    <a
      href={CONTACT_SALES_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={buttonVariants({ variant: 'outline', size })}
    >
      {t('contact')}
      <ExternalLink />
    </a>
  );
}
