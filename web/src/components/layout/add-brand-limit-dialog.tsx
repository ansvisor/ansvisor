'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { buttonVariants } from '@/components/ui/button-variants';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ADD_ONS_HREF } from '@/lib/billing/add-on-links';
import type { BrandRoom } from '@/lib/brand-room';

const BILLING = '/dashboard/settings?tab=billing';

/**
 * Add brand on a plan whose brands are full (UX-09): says so before any form,
 * with the way to more, as the Brands page's header does: Growth adds a brand
 * to its plan, other cloud plans upgrade in Billing.
 */
export function AddBrandLimitDialog({
  room,
  onClose,
  onNavigate,
}: {
  /** The full plan's room; null keeps the dialog closed. */
  room: Extract<BrandRoom, { full: true }> | null;
  onClose: () => void;
  /** Leaving for Billing or the add-ons (the mobile menu closes then). */
  onNavigate?: () => void;
}) {
  const t = useTranslations('brands.limit');
  const tBrands = useTranslations('brands');
  const tCommon = useTranslations('common');
  return (
    <Dialog open={room !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>
            {room && t('body', { count: room.max, plan: room.planName })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tCommon('cancel')}
          </Button>
          {room?.upgrade && (
            <Link
              href={room.upgrade === 'add_on' ? ADD_ONS_HREF : BILLING}
              onClick={() => {
                onClose();
                onNavigate?.();
              }}
              className={buttonVariants()}
            >
              {room.upgrade === 'add_on' ? tBrands('addBrandAddOn') : t('upgrade')}
            </Link>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
