'use client';

import { useTranslations } from 'next-intl';
import { Database, FileText, FileUp, ShoppingBag, Tags, type LucideIcon } from 'lucide-react';
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

/**
 * Find New Prompts' first part: where to start (owner, 2026-12-27: topics,
 * pages and the person's own keywords were missed at the menu's end). Data
 * keeps the menu open on its sources below; the others open their windows.
 */
export function FindStart({
  picks,
  pickedCount,
  picked,
  onData,
  onTopics,
  onPicks,
  onKeywords,
}: {
  /** What this brand can pick from: a store's catalog, a site's pages, or neither. */
  picks: 'products' | 'pages' | null;
  /** How many items the last list was written from; 0 without one. */
  pickedCount: number;
  /** Whether the next list comes from the picked items rather than a source. */
  picked: boolean;
  onData: () => void;
  onTopics: () => void;
  onPicks: () => void;
  onKeywords: () => void;
}) {
  const t = useTranslations('prompts.suggestions.start');
  const tiles: {
    key: 'data' | 'topics' | 'pages' | 'products' | 'keywords';
    icon: LucideIcon;
    action: string;
    onClick: () => void;
  }[] = [
    { key: 'data', icon: Database, action: 'suggestions.startData', onClick: onData },
    { key: 'topics', icon: Tags, action: 'suggestions.openByTopic', onClick: onTopics },
    ...(picks
      ? [
          {
            key: picks,
            icon: picks === 'products' ? ShoppingBag : FileText,
            action: 'suggestions.openPicks',
            onClick: onPicks,
          },
        ]
      : []),
    { key: 'keywords', icon: FileUp, action: 'suggestions.openKeywords', onClick: onKeywords },
  ];
  // Four tiles make two rows, icon at the side; three share one, icon on top.
  const stacked = tiles.length === 3;
  return (
    <DropdownMenuGroup data-slot="find-prompts-start">
      <DropdownMenuLabel>{t('label')}</DropdownMenuLabel>
      <div className={cn('grid gap-1.5 px-1.5 pb-1.5', stacked ? 'grid-cols-3' : 'grid-cols-2')}>
        {tiles.map(({ key, icon: Icon, action, onClick }) => {
          const on = key === 'data' ? !picked : key === picks && picked;
          return (
            <DropdownMenuItem
              key={key}
              data-action={action}
              aria-current={on ? 'true' : undefined}
              closeOnClick={key !== 'data'}
              onClick={onClick}
              className={cn(
                'gap-2 rounded-lg border px-2 py-1.5',
                stacked && 'flex-col gap-1 text-center',
                on && 'border-gold bg-muted/50',
              )}
            >
              <Icon
                className={cn(
                  'size-4',
                  on ? 'text-gold-foreground dark:text-gold' : 'text-muted-foreground',
                )}
              />
              <span className="grid w-full min-w-0">
                <span className="text-[13px] leading-snug font-medium">{t(key)}</span>
                <span className="text-xs text-muted-foreground">
                  {on && key !== 'data' ? t('picked', { count: pickedCount }) : t(`hint.${key}`)}
                </span>
              </span>
            </DropdownMenuItem>
          );
        })}
      </div>
    </DropdownMenuGroup>
  );
}
