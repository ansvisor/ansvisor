'use client';

import dynamic from 'next/dynamic';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Markdown for a page that shows an answer only once one is opened: the
 * renderer and its code highlighter (about 380 KB) come with the first
 * answer, not with the page.
 */
export const Markdown = dynamic(() => import('./markdown').then((m) => m.Markdown), {
  loading: () => (
    <div className="space-y-2" aria-hidden>
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-11/12" />
      <Skeleton className="h-4 w-4/5" />
    </div>
  ),
});
