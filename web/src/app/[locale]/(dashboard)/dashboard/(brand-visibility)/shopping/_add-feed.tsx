'use client';

import { useTranslations } from 'next-intl';
import { PackagePlus } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button-variants';
import { Link } from '@/i18n/navigation';
import { CATALOG_SETTINGS_PATH } from '@/lib/content/feed-match';
import { cn } from '@/lib/utils';

/**
 * "Add feed", for a brand with no product catalog yet: what a feed brings
 * (its prices, stock and product pages in AI answers) and the way to
 * Settings › Integrations › Product catalog. Admins and managers get the
 * button, as the data strip's Connect; others are told who can add one.
 */
export function AddFeed({ canConnect, className }: { canConnect: boolean; className?: string }) {
  const t = useTranslations('shopping.addFeed');
  return (
    <div
      data-slot="add-feed"
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card px-4 py-3 text-start text-sm',
        className,
      )}
    >
      <PackagePlus className="h-5 w-5 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{t('title')}</p>
        <p className="text-muted-foreground">{t('value')}</p>
        {!canConnect && <p className="text-muted-foreground">{t('askAdmin')}</p>}
      </div>
      {canConnect && (
        <Link
          href={CATALOG_SETTINGS_PATH}
          className={cn(buttonVariants({ size: 'sm' }), 'shrink-0')}
        >
          {t('button')}
        </Link>
      )}
    </div>
  );
}
