'use client';

import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

/** A page or a tab on its way: one sign turning in the middle of it (owner, 2027-01-02). */
export function PageLoading({ className }: { className?: string }) {
  const t = useTranslations('common');
  return (
    <div
      role="status"
      aria-busy
      data-slot="page-loading"
      className={cn('flex min-h-96 w-full items-center justify-center', className)}
    >
      <Loader2 className="size-8 animate-spin text-muted-foreground" aria-hidden />
      <span className="sr-only">{t('loading')}</span>
    </div>
  );
}
