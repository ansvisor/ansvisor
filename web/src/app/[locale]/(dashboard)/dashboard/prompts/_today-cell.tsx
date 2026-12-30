'use client';

import { useTranslations } from 'next-intl';
import { AIProviderAvatar, resolveAIProvider } from '@/components/ai-provider-avatar';
import { platformLabel } from '@/config/platform-labels';
import { rowDone, type RunRow } from '@/lib/run-progress';
import { cn } from '@/lib/utils';

/** The Today column's width: three platforms and "Updated" on one line, in every language. */
export const TODAY_COLUMN = 210;

/** Up to this many platforms each show as a circle; past it, the count alone. */
const CIRCLES_MAX = 4;

/**
 * A row's answers of the run that goes on: a circle per platform, gold once
 * its answer is in, and "Next", "1 of 3 in" or "Updated". A dash for a
 * prompt the run doesn't ask (paused, or weekly on another day).
 */
export function TodayCell({ row }: { row: RunRow | undefined }) {
  const t = useTranslations('prompts.today');
  if (!row) return <span className="text-xs text-muted-foreground">—</span>;
  const arrived = new Set(row.in);
  const done = rowDone(row);
  return (
    <span
      className="inline-flex items-center gap-2 whitespace-nowrap text-xs"
      data-today={done ? 'done' : arrived.size > 0 ? 'arriving' : 'waiting'}
    >
      {row.due.length <= CIRCLES_MAX && (
        <span className="inline-flex items-center gap-1">
          {row.due.map((id) => (
            <span
              key={id}
              title={platformLabel(id)}
              data-in={arrived.has(id) || undefined}
              className={cn(
                'inline-flex h-5 w-5 items-center justify-center rounded-full border transition-colors duration-700',
                arrived.has(id)
                  ? 'border-gold bg-gold/25'
                  : 'border-dashed border-muted-foreground/30 opacity-50',
              )}
            >
              <AIProviderAvatar provider={resolveAIProvider(id, id)} plain className="h-3 w-3" />
            </span>
          ))}
        </span>
      )}
      <span className={done ? 'font-medium text-foreground' : 'text-muted-foreground'}>
        {done
          ? t('done')
          : arrived.size > 0
            ? t('arriving', { done: arrived.size, total: row.due.length })
            : t('waiting')}
      </span>
    </span>
  );
}
