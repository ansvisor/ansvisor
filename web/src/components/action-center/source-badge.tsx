'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { actionSource, type ActionSource } from '@/lib/action-center/source';
import { cn } from '@/lib/utils';

/** One dot colour per source, the same in both themes. */
const SOURCE_DOT: Record<ActionSource, string> = {
  signals: 'bg-orange-500',
  audit: 'bg-teal-600 dark:bg-teal-400',
  content: 'bg-purple-500',
  prompts: 'bg-blue-500',
  traffic: 'bg-emerald-600 dark:bg-emerald-400',
  mentions: 'bg-pink-500',
  products: 'bg-amber-500',
  chat: 'bg-slate-500 dark:bg-slate-400',
  manual: 'bg-muted-foreground',
};

/** Where an action came from, as a small chip on its row or card (unified work, PR 1). */
export function SourceBadge({
  action,
  hideManual = false,
  className,
}: {
  action: { kind: string; payload?: Record<string, unknown> | null };
  /** Where the row's own tags already say "Added by hand" (actionContextTags). */
  hideManual?: boolean;
  className?: string;
}) {
  const t = useTranslations('actionCenter.actionsPage');
  const source = actionSource(action);
  if (hideManual && source === 'manual') return null;
  return (
    <Badge
      variant="outline"
      data-slot="action-source"
      data-source={source}
      title={t('sourceHint')}
      className={cn('gap-1 text-[10px]', className)}
    >
      <span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full', SOURCE_DOT[source])} />
      {t(`sources.${source}`)}
    </Badge>
  );
}
