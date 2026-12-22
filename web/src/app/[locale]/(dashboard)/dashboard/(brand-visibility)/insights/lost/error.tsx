'use client';

import { useTranslations } from 'next-intl';
import { TabError } from '@/components/brand-visibility/tab-error';

/** Lost this week broke while drawing: the other tabs still open. */
export default function LostError(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations('brandVisibility.readError');
  return <TabError {...props} title={t('lost')} />;
}
