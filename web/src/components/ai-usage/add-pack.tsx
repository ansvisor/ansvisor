'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Plus } from 'lucide-react';
import { useAiUsage } from '@/components/providers/ai-usage-provider';
import { usePlanContext } from '@/components/providers/plan-provider';
import { AFTER_PAYMENT_READ_MS } from '@/components/settings/add-ons-card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { ContentPackPromise } from './content-pack';
import { TopUpPicker } from './top-up-picker';

/**
 * Whether the workspace's plan sells content packs: an active Growth or
 * Enterprise. Starter's way to more is Growth, and a trial's starting its plan.
 */
export function useSellsPacks(): boolean {
  const { isCloud, ownPlanId, subscriptionActive, trialEndsAt } = usePlanContext();
  return (
    isCloud &&
    subscriptionActive &&
    !trialEndsAt &&
    (ownPlanId === 'growth' || ownPlanId === 'enterprise')
  );
}

/**
 * Add pack (#3872): the content packs in a window, from where the month's
 * content allowance shows. Nothing where the plan sells none. Every member
 * opens it; only Admins pay, the others can ask one.
 */
export function AddPackButton({
  onBought,
  className,
}: {
  /** A moment after a pack is paid, once it counts: read the allowance again. */
  onBought?: () => void;
  className?: string;
}) {
  const t = useTranslations('contentPack');
  const sells = useSellsPacks();
  const { refresh } = useAiUsage();
  const [open, setOpen] = useState(false);
  const later = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(later.current), []);

  if (!sells) return null;
  return (
    <>
      <Button
        size="sm"
        className={className}
        data-action="contentPack.open"
        onClick={() => setOpen(true)}
      >
        <Plus aria-hidden />
        {t('add')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          data-slot="content-pack-window"
          className="max-h-[90vh] overflow-y-auto p-5 sm:max-w-3xl"
        >
          <div className="pe-8">
            <ContentPackPromise title={<DialogTitle>{t('title')}</DialogTitle>} />
          </div>
          <TopUpPicker
            askAdmin
            onBought={() => {
              window.clearTimeout(later.current);
              later.current = window.setTimeout(() => {
                refresh();
                onBought?.();
              }, AFTER_PAYMENT_READ_MS);
            }}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
