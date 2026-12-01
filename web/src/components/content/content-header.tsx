'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { SectionTabs } from '@/components/layout/section-tabs';

/**
 * Content's own header, one title for the whole area (the redesign, as the
 * Action Center's): "Content" on each of its pages, the page's line under it,
 * with the AI usage and Ask Chat every page's header has. `page` names the
 * page in the heading for screen readers ("Content: Plan"); the tabs under
 * the header show it to everyone.
 *
 * Under it, one row: Content's pages as tabs on the left (SectionTabs, read
 * from the menu's list, with their dots), and the page's `actions` on the
 * right: its period, its secondary actions as icons named on hover, and at
 * most one word button. A page under one (a draft open in the editor, an
 * opportunity) draws no header: SectionTabs shows nothing there either.
 */
export function ContentHeader({
  page,
  subtitle,
  actions,
}: {
  /** The page shown, read after the title by screen readers. */
  page: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  const t = useTranslations('content.header');
  return (
    <>
      <HeaderWithAiUsage>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">
            {t('title')}
            <span className="sr-only">{t('pageSuffix', { page })}</span>
          </h1>
          {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
        </div>
      </HeaderWithAiUsage>
      <div
        data-slot="content-tabs-row"
        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
      >
        <div className="min-w-0 max-w-full">
          <SectionTabs section="/dashboard/content" />
        </div>
        {actions && (
          <div
            data-slot="content-actions"
            className="ms-auto flex shrink-0 flex-wrap items-center gap-1"
          >
            {actions}
          </div>
        )}
      </div>
    </>
  );
}
