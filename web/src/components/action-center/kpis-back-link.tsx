'use client';

import { useTranslations } from 'next-intl';
import { ArrowLeft } from 'lucide-react';
import { Link } from '@/i18n/navigation';

/** Actions › Summary, where KPIs opens from (History moved into Actions, PR 6b). */
export const ACTIONS_SUMMARY_HREF = '/dashboard/action-center/actions?view=summary';

/** The KPIs page's way back to the Summary it opens from. */
export function KpisBackLink() {
  const t = useTranslations('actionCenter.actionsPage.board.view');
  return (
    <Link
      href={ACTIONS_SUMMARY_HREF}
      data-action="kpis.back.summary"
      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
    >
      <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
      {t('summary')}
    </Link>
  );
}
