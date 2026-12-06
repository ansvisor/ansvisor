'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';

/**
 * The Action Center's own header, one title for the whole area (the
 * redesign): "Action Center" on every tab, and a line on the tab shown under
 * it, with the AI usage and Ask Chat every page's header has. `page` names
 * the tab in the heading for screen readers ("Action Center: Signals"); the
 * tabs under the header show it to everyone. `aside` sits at the line's
 * right: Today's "Since yesterday: … · … waiting for you".
 */
export function ActionCenterHeader({
  page,
  subtitle,
  note,
  aside,
}: {
  /** The tab shown, read after the title by screen readers. */
  page?: string;
  subtitle: ReactNode;
  /** A second line under the subtitle, such as Today's "Since yesterday: 3 changes" (AC-07). */
  note?: ReactNode;
  aside?: ReactNode;
}) {
  const t = useTranslations('actionCenter.header');
  return (
    <HeaderWithAiUsage>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">
            {t('title')}
            {page && <span className="sr-only">{t('pageSuffix', { page })}</span>}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
          {note && <p className="mt-0.5 text-[13px] text-muted-foreground">{note}</p>}
        </div>
        {aside && <p className="text-[13px] text-muted-foreground">{aside}</p>}
      </div>
    </HeaderWithAiUsage>
  );
}
