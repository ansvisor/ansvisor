'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { platformLabel } from '@/config/platform-labels';
import { unsteadyShares, type UnsteadyPlatform } from '@/lib/unsteady-prompts';

/**
 * Under a prompt AI names the brand in only sometimes (00803): a small label
 * whose title says on which platforms, and how often in the last 7 and 30 days.
 */
export function UnsteadyLabel({ on }: { on: readonly UnsteadyPlatform[] | undefined }) {
  const t = useTranslations('prompts.performance');
  const format = useFormatter();
  if (!on?.length) return null;
  const { week, month } = unsteadyShares(on);
  const percent = (share: number) =>
    format.number(share, { style: 'percent', maximumFractionDigits: 0 });
  return (
    <Badge
      variant="outline"
      data-slot="unsteady-label"
      className="border-amber-200 bg-amber-50 text-[10px] text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300"
      title={t('unsteadyTip', {
        platforms: format.list(
          on.map((p) => platformLabel(p.platform)),
          { type: 'conjunction' },
        ),
        week: percent(week),
        month: percent(month),
      })}
    >
      {t('unsteady')}
    </Badge>
  );
}
