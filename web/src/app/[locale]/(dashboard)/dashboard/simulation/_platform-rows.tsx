'use client';

import { useTranslations } from 'next-intl';
import { ChevronRight } from 'lucide-react';
import { platformLabel } from '@/config/platform-labels';
import { shortUrl, type Comparison, type ResultRow } from '@/lib/simulation/results';
import { wordedReason } from '@/lib/simulation/words';
import { cn } from '@/lib/utils';
import { Change } from './_compare';
import { usePercent } from './_result-parts';

const GRID =
  'grid w-full grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-x-3 gap-y-1 px-3 py-2.5 text-start @2xl:grid-cols-[9rem_3.5rem_minmax(0,1fr)_1rem]';

/** A prompt's result on each platform: the share, the own page and the main reason. */
export function PlatformRows({
  rows,
  onOpen,
  changes = {},
}: {
  rows: ResultRow[];
  /** Without it the rows only tell. */
  onOpen?: (id: string) => void;
  changes?: Comparison['results'];
}) {
  const t = useTranslations('simulation.results');
  const tAll = useTranslations('simulation');
  const percent = usePercent();
  return (
    <ul className="divide-y rounded-lg border">
      {rows.map((row) => {
        const [page] = row.page.pages;
        const line = (
          <>
            <span className="min-w-0 break-words">{platformLabel(row.platform)}</span>
            <span className="text-end font-medium tabular-nums">
              {percent(row.share)}
              <Change of={changes[row.id]} />
            </span>
            <span className="col-span-2 row-start-2 min-w-0 text-[13px] @2xl:col-span-1 @2xl:col-start-3 @2xl:row-start-1">
              {page ? (
                <span dir="ltr" className="block text-start break-all rtl:text-right">
                  {shortUrl(page.url)}
                </span>
              ) : (
                <span className="block text-muted-foreground">{t('pageNotUsed')}</span>
              )}
              {row.reason && (
                <span className="block break-words text-muted-foreground">
                  {wordedReason(tAll, row.reason)}
                </span>
              )}
            </span>
          </>
        );
        return (
          <li key={row.id}>
            {onOpen ? (
              <button
                type="button"
                data-card-image="keep"
                onClick={() => onOpen(row.id)}
                className={cn(
                  GRID,
                  'cursor-pointer transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                )}
              >
                {line}
                <ChevronRight
                  className="col-start-3 row-start-1 size-4 text-muted-foreground @2xl:col-start-4 rtl:rotate-180"
                  aria-hidden
                />
              </button>
            ) : (
              <div className={GRID}>{line}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
