'use client';

import { useTranslations } from 'next-intl';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useUserRole } from '@/hooks/use-user-role';
import type { PlanOffer } from '@/lib/plan-offer';
import { OfferPlans } from './offer-plans';

/**
 * The plans offered to a handed-over account, wherever the plan cards open
 * for others: the only ones it sees. Someone who isn't an admin is asked to
 * turn to one (`askAdmin`). `preview` for staff.
 */
export function OfferDialog({
  open,
  onOpenChange,
  offer,
  askAdmin,
  preview = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  offer: PlanOffer;
  askAdmin?: string;
  preview?: boolean;
}) {
  const t = useTranslations('handOver.offer');
  const { canAdmin } = useUserRole();
  const ask = !preview && !canAdmin ? askAdmin : undefined;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-slot="offer-dialog"
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[min(56rem,calc(100%-2rem))]"
      >
        <DialogHeader className="items-center text-center">
          <DialogTitle className="text-xl">{t('title')}</DialogTitle>
          <DialogDescription>{t('body')}</DialogDescription>
        </DialogHeader>
        {ask ? (
          <p className="text-center text-sm">{ask}</p>
        ) : (
          <OfferPlans offer={offer} preview={preview} />
        )}
      </DialogContent>
    </Dialog>
  );
}
