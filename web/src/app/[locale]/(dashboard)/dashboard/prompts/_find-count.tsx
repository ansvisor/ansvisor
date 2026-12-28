'use client';

import { useTranslations } from 'next-intl';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { InfoTip } from '@/components/settings/info-tip';
import { cn } from '@/lib/utils';

/**
 * How many prompts Find New Prompts writes: a row of choices as the stages'
 * above it (owner, 2026-12-28), same heading, text and boxes. More than the
 * plan's most can't be picked.
 */
export function FindCount({
  counts,
  count,
  max,
  onCount,
}: {
  counts: readonly number[];
  count: number;
  max: number;
  onCount: (count: number) => void;
}) {
  const t = useTranslations('prompts.suggestions.count');
  return (
    <div>
      <div className="flex items-center justify-between gap-2 px-1.5 py-1 text-xs font-medium text-muted-foreground">
        <span id="find-prompts-count">{t('label')}</span>
        <InfoTip label={t('aboutLabel')} text={t('about', { max })} />
      </div>
      <div className="px-1.5 pb-2">
        <div
          role="group"
          aria-labelledby="find-prompts-count"
          data-slot="find-prompts-count"
          className="flex h-8 rounded-lg border bg-transparent p-0.5 text-[13px] dark:bg-muted/40"
        >
          {counts.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={count === n}
              disabled={n > max}
              onClick={() => onCount(n)}
              className={cn(
                'min-w-0 flex-1 rounded-md px-1.5 tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40',
                count === n ? SEGMENT_ON + ' font-medium' : SEGMENT_OFF,
              )}
            >
              {n}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
