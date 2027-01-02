'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { Button } from '@/components/ui/button';
import { useUserRole } from '@/hooks/use-user-role';
import { requestEarlyAccess } from '@/lib/actions/purchase-requests';
import { isSubscriptionInactive } from '@/lib/api-failure';
import type { AccessKind } from '@/lib/purchase-requests';
import { useBrandStore } from '@/stores/use-brand-store';

/**
 * Asks the team to open an area in early access (owner, 2027-01-02): one
 * button, then a word that it arrived, also when the page is opened again.
 * Only admins and managers ask; the others are told whom to go to. It is kept
 * for staff's Requests page and e-mailed to the team (the API,
 * lib/purchase-requests.js).
 */
export function AskAccess({
  area,
  asked,
  onAsked,
}: {
  area: AccessKind;
  asked: boolean;
  /** The request arrived: every ask on the page says so. */
  onAsked?: () => void;
}) {
  const t = useTranslations('earlyAccess');
  const brandId = useBrandStore((s) => s.activeBrandId);
  const { canManage } = useUserRole();
  const { guard, openUpgrade } = useUpgradeGate();
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');

  const ask = guard(
    async () => {
      if (!brandId) return;
      setState('busy');
      try {
        const result = await requestEarlyAccess(brandId, area);
        if (result.ok) {
          setState('done');
          onAsked?.();
          return;
        }
        setState('idle');
        if (result.failure === 'subscription' || result.failure === 'plan') openUpgrade();
        else toast.error(t('failed'));
      } catch (err) {
        setState('idle');
        if (isSubscriptionInactive(err)) openUpgrade();
        else toast.error(t('failed'));
      }
    },
    { action: t('ask') },
  );

  if (asked || state === 'done') {
    return (
      <div role="status" className="flex items-start gap-2 text-sm" data-slot="early-access-asked">
        <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-green-600 dark:text-green-400" />
        <div>
          <p className="font-medium">{t('asked.title')}</p>
          <p className="text-muted-foreground">{t('asked.text')}</p>
        </div>
      </div>
    );
  }
  if (!canManage) {
    return (
      <p className="text-sm text-muted-foreground" data-slot="early-access-manager">
        {t('askManager')}
      </p>
    );
  }
  return (
    <Button
      data-action="earlyAccess.ask"
      data-area={area}
      disabled={state === 'busy' || !brandId}
      onClick={() => void ask()}
    >
      {t('ask')}
    </Button>
  );
}
