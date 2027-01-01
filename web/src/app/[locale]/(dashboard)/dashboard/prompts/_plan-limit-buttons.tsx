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
import { ContactUs } from '@/components/billing/offer-plans';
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
  const { noCardTrial, trialExtended, offer } = usePlanContext();
  const { canAdmin } = useUserRole();
  useUpgradeWallShown(
    planId === 'self_hosted'
      ? null
      : { reason: 'plan_limit', feature: 'max_prompts', source: 'prompts' },
  );
  if (planId === 'self_hosted') return null;
  if (offer) return <OfferButton size={size} />;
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

/**
 * On an account staff offer its own plans (lib/plan-offer.ts): to those, or,
 * with none offered or one bought, to us. Never to another plan.
 */
function OfferButton({ size }: { size: 'default' | 'sm' }) {
  const t = useTranslations('handOver.offer');
  const { offer, boughtOffer } = usePlanContext();
  if (!offer || boughtOffer || (!offer.deal && offer.plans.length === 0)) return <ContactUs />;
  return (
    <Link href={BILLING} className={buttonVariants({ variant: 'outline', size })}>
      {t('see')}
    </Link>
  );
}

/**
 * One "Upgrade" for the locked preview at the plan's prompt limit (#3810):
 * the same way on as PlanLimitButtons, under one verb (owner, 2026-12-18:
 * a card's button stays one verb). A trial without a card opens its Start
 * plan popup for an admin; Starter goes to billing, where Growth is offered;
 * Growth adds tracking; a custom plan contacts us. Nothing on self-hosted.
 */
export function PlanUpgradeButton({ planId, label }: { planId: string; label: string }) {
  const { noCardTrial, offer } = usePlanContext();
  const { canAdmin } = useUserRole();
  const source = 'locked_preview';
  if (planId === 'self_hosted') return null;
  if (offer) return <OfferButton size="sm" />;
  if (noCardTrial && canAdmin) {
    return (
      <Button
        size="sm"
        onClick={() => {
          track('prompt_limit_start_plan', { source });
          window.dispatchEvent(new CustomEvent(START_PLAN_EVENT, { detail: 'now' }));
        }}
      >
        {label}
      </Button>
    );
  }
  if (planId === 'starter' || planId === 'growth') {
    const growth = planId === 'growth';
    return (
      <Link
        href={growth ? ADD_TRACKING_HREF : BILLING}
        onClick={() => track(growth ? 'add_on_entry' : 'prompt_limit_see_growth', { source })}
        className={buttonVariants({ size: 'sm' })}
      >
        {label}
      </Link>
    );
  }
  return (
    <a
      href={CONTACT_SALES_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={buttonVariants({ size: 'sm' })}
    >
      {label}
      <ExternalLink />
    </a>
  );
}
