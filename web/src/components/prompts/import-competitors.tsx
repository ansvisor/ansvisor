'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { InfoTip } from '@/components/settings/info-tip';
import { formatNumber } from '@/lib/format';
import { MAX_IMPORT_COMPETITORS, type ToolCompetitor } from '@/lib/tool-import';

/**
 * Bulk import from another tool (#3841): the competitors its file names, all
 * ticked but the ones tracked already, which stay as they are.
 */
export function ImportCompetitors({
  competitors,
  isTracked,
  dropped,
  onToggle,
  leftOut,
  disabled = false,
}: {
  competitors: readonly ToolCompetitor[];
  isTracked: (competitor: ToolCompetitor) => boolean;
  /** The names unticked. */
  dropped: ReadonlySet<string>;
  onToggle: (name: string) => void;
  /** Competitors past the most one file brings. */
  leftOut: number;
  disabled?: boolean;
}) {
  const t = useTranslations('prompts.bulkImport.competitors');
  return (
    <div data-slot="import-competitors">
      <p className="mb-1.5 flex items-center gap-1 text-xs font-medium text-muted-foreground">
        {t('title')}
        <InfoTip label={t('title')} text={t('tip')} />
      </p>
      <ul className="max-h-48 divide-y overflow-y-auto rounded-lg border border-foreground/20 bg-card shadow-xs">
        {competitors.map((competitor) => {
          const tracked = isTracked(competitor);
          return (
            <li key={competitor.name}>
              <label className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm">
                <Checkbox
                  checked={!tracked && !dropped.has(competitor.name)}
                  onCheckedChange={() => onToggle(competitor.name)}
                  disabled={disabled || tracked}
                />
                <span className="min-w-0 flex-1 break-words">
                  <span className="font-medium">{competitor.name}</span>{' '}
                  <span className="text-xs text-muted-foreground">
                    {competitor.domain || t('noWebsite')}
                  </span>
                </span>
                {tracked && (
                  <Badge variant="outline" className="shrink-0 text-[10px] text-muted-foreground">
                    {t('tracked')}
                  </Badge>
                )}
              </label>
            </li>
          );
        })}
      </ul>
      {leftOut > 0 && (
        <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-400">
          {t('leftOut', { max: formatNumber(MAX_IMPORT_COMPETITORS), more: formatNumber(leftOut) })}
        </p>
      )}
    </div>
  );
}
