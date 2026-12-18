'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { ActionIcon } from '@/components/action-center/action-table';
import { actionTexts } from '@/lib/action-center/display';
import { platformLabel } from '@/config/platform-labels';
import { getPlatformColor } from '@/lib/platform-colors';
import type { FeedResult, ThisMonthFeedItem } from '@/lib/insights-this-month';
import { cn } from '@/lib/utils';

/**
 * A completed action with its measured result, as Visibility › Overview's
 * "Ansvisor this month for you" card and Action Center › Actions › Summary
 * list them: the before → after it measured, or Measuring.
 */
export function ResultTag({ result }: { result: FeedResult }) {
  const t = useTranslations('insights.thisMonth');
  const chip = 'rounded-md px-2 py-0.5 text-xs tabular-nums';
  const now = cn(
    chip,
    'bg-emerald-100 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-400',
  );
  if (result.kind === 'measuring') {
    return <span className={cn(chip, 'bg-muted text-muted-foreground')}>{t('measuring')}</span>;
  }
  const before =
    result.kind === 'rank' ? `#${result.before}` : result.before > 0 ? String(result.before) : '—';
  const after =
    result.kind === 'rank' ? `#${result.after}` : t('citations', { count: result.after });
  return (
    <span
      className="flex shrink-0 items-center gap-1.5 text-[13px] font-semibold"
      aria-label={
        result.kind === 'rank'
          ? t('rankLabel', { before: result.before, after: result.after })
          : t('citationsLabel', { before: result.before, after: result.after })
      }
    >
      <span className={cn(chip, 'bg-muted text-muted-foreground')}>{before}</span>
      <span aria-hidden>→</span>
      <span className={now}>{after}</span>
    </span>
  );
}

export function FeedRow({ item, now }: { item: ThisMonthFeedItem; now: Date }) {
  const tTexts = useTranslations('actionCenter.actionTexts');
  const tTypes = useTranslations('actionCenter.actionCategories');
  const format = useFormatter();
  const texts = actionTexts(
    { kind: item.kind, payload: item.payload } as Parameters<typeof actionTexts>[0],
    tTexts,
  );
  const platform = item.result?.kind === 'rank' ? item.result.platform : null;
  return (
    <li className="grid grid-cols-[34px_minmax(0,1fr)_auto] items-center gap-3">
      <span className="flex h-[34px] w-[34px] items-center justify-center rounded-[10px] bg-muted">
        <ActionIcon
          kind={item.kind}
          category={item.category}
          className="h-4 w-4 text-muted-foreground"
        />
      </span>
      <div className="min-w-0">
        <p className="truncate text-sm">{texts.title}</p>
        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground">
          <span>{tTypes(item.category)}</span>
          <span aria-hidden>·</span>
          <span>{format.relativeTime(new Date(item.completedAt), now)}</span>
          {platform && (
            <>
              <span aria-hidden>·</span>
              <span
                className="inline-block h-2 w-2 shrink-0 rounded-full"
                style={{ background: getPlatformColor(platform) }}
                aria-hidden
              />
              <span className="truncate">{platformLabel(platform)}</span>
            </>
          )}
        </p>
      </div>
      {item.result ? <ResultTag result={item.result} /> : <span />}
    </li>
  );
}
