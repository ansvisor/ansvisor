'use client';

import { ArrowDown, ArrowUp } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

/**
 * How a prompt's AI Visibility Score moved against the period before, as
 * long, beside its Visibility (owner, 22 Dec 2026), like the Positions
 * column's arrow. Its slot keeps its width when there is no change, so the
 * bars stay in line.
 */
export function VisibilityChange({
  score,
  previous,
}: {
  score: number | null;
  previous: number | null | undefined;
}) {
  const t = useTranslations('prompts.visibilityChange');
  const delta =
    score !== null && previous !== null && previous !== undefined
      ? Math.round((score - previous) * 10) / 10
      : 0;
  return (
    <span className="inline-flex w-9 shrink-0 items-center justify-start" data-visibility-change>
      {delta !== 0 && (
        <span
          className={cn(
            'inline-flex items-center text-[10px] font-medium tabular-nums',
            delta > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400',
          )}
          // Both scores, never a change in points (#3815).
          title={t(delta > 0 ? 'up' : 'down', { now: score!, before: previous! })}
          aria-label={t(delta > 0 ? 'up' : 'down', { now: score!, before: previous! })}
          role="img"
        >
          {delta > 0 ? (
            <ArrowUp className="h-3 w-3" aria-hidden />
          ) : (
            <ArrowDown className="h-3 w-3" aria-hidden />
          )}
          {Math.abs(delta)}
        </span>
      )}
    </span>
  );
}
