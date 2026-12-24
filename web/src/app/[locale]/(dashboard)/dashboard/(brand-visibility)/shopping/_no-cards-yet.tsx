'use client';

import { useTranslations } from 'next-intl';
import { Loader2, ShoppingBag } from 'lucide-react';
import { FirstRunEmptyState } from '@/components/first-run/first-run-empty-state';
import type { FirstRun } from '@/hooks/use-first-run';
import { AddFeed } from './_add-feed';

/** The Product Visibility tab's views. */
export type ShoppingView = 'shelf' | 'categories' | 'products' | 'readiness' | 'competitors';

/**
 * A view of the Product Visibility tab before the brand has any shopping
 * card in the period (a first run, say), in place of an empty table: what
 * the view will show, then where the answers are (the first run's progress,
 * "being collected" while this browser's run goes on, or what brings
 * shopping cards), then "Add feed" while the brand has no catalog.
 */
export function NoCardsYet({
  view,
  firstRun,
  collecting,
  catalogMissing,
  canConnect,
}: {
  view: ShoppingView;
  /** The brand's first tracking run while it goes on (useFirstRun). */
  firstRun: FirstRun | null;
  /** A run this browser started is under way. */
  collecting: boolean;
  /** The brand's catalog sources were read, and it has none. */
  catalogMissing: boolean;
  canConnect: boolean;
}) {
  const t = useTranslations('shopping');
  return (
    <div
      data-slot="shopping-no-cards"
      className="space-y-4 rounded-xl border border-dashed px-4 py-8 sm:px-6"
    >
      <div className="mx-auto max-w-lg text-center">
        <ShoppingBag className="mx-auto h-10 w-10 text-muted-foreground/40" aria-hidden />
        <h3 className="mt-3 text-sm font-medium">{t(`noCards.${view}.title`)}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{t(`noCards.${view}.description`)}</p>
      </div>
      {firstRun ? (
        <FirstRunEmptyState run={firstRun} className="mx-auto max-w-xl" />
      ) : collecting ? (
        <p
          role="status"
          className="mx-auto flex max-w-xl items-center justify-center gap-2 text-sm text-muted-foreground"
        >
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" aria-hidden />
          {t('noCards.collecting')}
        </p>
      ) : (
        <div className="mx-auto max-w-xl text-center text-sm">
          <p className="font-medium">{t('emptyTitle')}</p>
          <p className="mt-1 text-muted-foreground">{t('emptyDescription')}</p>
        </div>
      )}
      {catalogMissing && <AddFeed canConnect={canConnect} className="mx-auto max-w-xl" />}
    </div>
  );
}
