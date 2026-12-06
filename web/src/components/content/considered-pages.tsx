'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown, ChevronRight, ExternalLink } from 'lucide-react';
import { pageHref, pagesSetAside } from '@/lib/content/considered-pages';
import type { ContentOpportunityDecision, ContentOpportunitySourceData } from '@/types';

/**
 * The brand's pages the generator weighed for this need and set aside, with
 * its one-line reason for each (#2394), so a Create can be checked against
 * the pages that might already answer it. Collapsed until asked for; nothing
 * on a row made before the pages were recorded.
 */
export function ConsideredPagesSection({
  decision,
  sourceData,
}: {
  decision: ContentOpportunityDecision;
  sourceData: ContentOpportunitySourceData;
}) {
  const t = useTranslations('content.detail');
  const [open, setOpen] = useState(false);
  const pages = pagesSetAside(decision, sourceData);
  if (!pages.length) return null;

  return (
    <div className="space-y-1.5" data-testid="considered-pages">
      <button
        type="button"
        className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        {t('consideredTitle', { count: pages.length })}
      </button>
      {open && (
        <>
          <p className="text-[11px] text-muted-foreground">{t('consideredHint')}</p>
          <ul className="space-y-1.5">
            {pages.map((p) => {
              const href = pageHref(p.url);
              const label = p.title || p.url;
              return (
                <li key={p.url} className="rounded-md border p-2.5">
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1.5 text-sm font-medium hover:underline"
                    >
                      <span className="line-clamp-1">{label}</span>
                      <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground" />
                    </a>
                  ) : (
                    <p className="text-sm font-medium line-clamp-1">{label}</p>
                  )}
                  {p.title && <p className="text-xs text-muted-foreground truncate">{p.url}</p>}
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {t('targetStats', {
                      citations: p.aiCitations ?? 0,
                      sessions: p.gaSessions ?? 0,
                    })}
                  </p>
                  {p.reason && <p className="text-xs mt-1">{p.reason}</p>}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
