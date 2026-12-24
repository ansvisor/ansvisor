'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { refusalError } from '@/lib/server-error';
import { useCaughtErrorText } from '@/hooks/use-server-error';

/**
 * Stripe's billing page (Manage billing): the payment method, billing address
 * and tax ID. Opened from Billing's summary card, and from the toast when a
 * plan's payment fails (Update card). `portalLoading` while it opens.
 */
export function useBillingPortal() {
  const t = useTranslations('settings');
  const caughtError = useCaughtErrorText();
  const [portalLoading, setPortalLoading] = useState(false);

  async function handleOpenPortal() {
    setPortalLoading(true);
    try {
      const res = await fetch('/api/stripe/portal', { method: 'POST' });
      if (!res.ok) {
        const err = await res.json();
        throw refusalError(err, t('portalFailed'), res.status);
      }
      const { url } = await res.json();
      window.location.href = url;
      // No loading reset — we're navigating away to Stripe.
    } catch (err) {
      toast.error(caughtError(err, t('portalFailed')));
      setPortalLoading(false);
    }
  }

  return { handleOpenPortal, portalLoading };
}
