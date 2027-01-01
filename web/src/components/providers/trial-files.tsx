'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { closeDownloads } from '@/lib/download';

/**
 * Rendered while a trial goes without downloads (lib/account-trial.ts): every
 * download button is hidden (globals.css, `data-files="closed"`), and a save
 * that is still asked for says so instead. The routes that make a file refuse
 * it themselves (lib/account-trial-room.ts).
 */
export function TrialFiles() {
  const t = useTranslations('serverErrors');
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.files = 'closed';
    closeDownloads(() => toast.info(t('trial_closed')));
    return () => {
      delete root.dataset.files;
      closeDownloads(null);
    };
  }, [t]);
  return null;
}
