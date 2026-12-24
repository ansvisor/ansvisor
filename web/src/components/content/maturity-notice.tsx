'use client';

import { CircleCheck, CircleDashed } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { InfoTip } from '@/components/settings/info-tip';
import { moveReason, previewExampleKey, type OpportunityMaturity } from '@/lib/content/maturity';
import { cn } from '@/lib/utils';

/**
 * The gray "Preview" mark on an opportunity written from demand in the
 * brand's first week (maturity.ts): before its title in Opportunities' list
 * and board, and on its Plan row.
 */
export function PreviewBadge({ className }: { className?: string }) {
  const t = useTranslations('content.maturity');
  return (
    <Badge
      variant="outline"
      className={cn(
        'align-middle bg-muted text-[10px] font-normal text-muted-foreground',
        className,
      )}
      title={t('badgeHint')}
    >
      {t('badge')}
    </Badge>
  );
}

/**
 * Above Opportunities' list and the Plan: in the brand's first week, that
 * the ranking is a preview, x of 7 days in, with how it is made behind the
 * (i); once firm, for a week, that it firmed up and the biggest move it made.
 * The move's line shows only when something moved. `siteType` is the one the
 * brand set: its example of demand, else a neutral one.
 */
export function MaturityNotice({
  maturity,
  siteType,
  className,
}: {
  maturity: OpportunityMaturity | null;
  siteType: string | null | undefined;
  className?: string;
}) {
  const t = useTranslations('content.maturity');
  if (!maturity) return null;

  if (maturity.state === 'preview') {
    const { days, need } = maturity;
    return (
      <div
        role="status"
        data-maturity="preview"
        className={cn(
          'flex items-start gap-2.5 rounded-lg border bg-muted/30 px-3 py-2.5 text-sm',
          className,
        )}
      >
        <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 space-y-0.5">
          <p className="flex items-center gap-1.5 font-medium">
            {t('previewTitle', { days, need })}
            <InfoTip
              label={t('previewInfoLabel')}
              text={[
                t('previewInfo', { need }),
                t(`previewExample.${previewExampleKey(siteType)}`),
              ]}
            />
          </p>
          <p className="text-xs text-muted-foreground">
            {t('previewLine', { left: Math.max(need - days, 0) })}
          </p>
        </div>
      </div>
    );
  }

  const [top, ...others] = maturity.moves;
  const reason = top ? moveReason(top) : null;
  return (
    <div
      role="status"
      data-maturity="firm"
      className={cn(
        'flex items-start gap-2.5 rounded-lg border bg-muted/30 px-3 py-2.5 text-sm',
        className,
      )}
    >
      <CircleCheck
        className="mt-0.5 h-4 w-4 shrink-0 text-green-600 dark:text-green-400"
        aria-hidden
      />
      <div className="min-w-0 space-y-0.5">
        <p className="font-medium">{t('firmTitle', { need: maturity.need })}</p>
        {top && reason && (
          <p className="text-xs text-muted-foreground">
            {t(top.to > top.from ? 'movedDown' : 'movedUp', {
              title: top.title,
              from: top.from,
              to: top.to,
              reason: t(reason.key, reason.values),
            })}
            {others.length > 0 && ` ${t('moreMoved', { count: others.length })}`}
          </p>
        )}
      </div>
    </div>
  );
}
