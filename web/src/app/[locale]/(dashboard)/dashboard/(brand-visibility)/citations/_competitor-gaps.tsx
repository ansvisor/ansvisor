'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight, ExternalLink, Layers } from 'lucide-react';
import type { CitationGapDomain, CitationGaps, CitationGapSite } from '@/lib/actions/citations';
import type { SourceCategory } from '@/lib/citations/classify';
import { ReadError } from '@/components/brand-visibility/read-error';
import { useChatPanel } from '@/components/chat/panel/chat-panel-context';
import { CategoryBadge, DomainFavicon } from '@/components/citations/source-cells';
import { InfoTip } from '@/components/settings/info-tip';
import { Badge } from '@/components/ui/badge';
import { RowsLoading } from '@/components/ui/rows-loading';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { EmptyRows } from './_domains-table';

/** Competitors shown before "+N more"; the picked one always shows. */
const SHOWN_COMPETITORS = 8;

/** The sites on All competitors: every one, or only those never cited where the brand is. */
export type GapScope = 'all' | 'never';
export type GapView = 'byCompetitor' | 'list';

/** What gets a brand onto a site of each kind. */
const NEXT_STEP: Record<SourceCategory, 'reply' | 'post' | 'feature' | 'write'> = {
  forum: 'reply',
  social: 'post',
  news: 'feature',
  review: 'feature',
  editorial: 'feature',
  institutional: 'write',
  corporate: 'write',
  other: 'write',
  you: 'write',
  competitor: 'write',
};

/** A pressed-or-not chip, for the competitors and the lists' filters. */
export function PickChip({
  pressed,
  onClick,
  count,
  children,
  ...props
}: {
  pressed: boolean;
  onClick: () => void;
  count?: number;
  children: React.ReactNode;
  'data-gap-rival'?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
        pressed
          ? 'border-foreground bg-foreground text-background'
          : 'bg-card text-muted-foreground hover:text-foreground',
      )}
      {...props}
    >
      {children}
      {count !== undefined && (
        <span className="tabular-nums opacity-70">{formatNumber(count)}</span>
      )}
    </button>
  );
}

/** The next step for a site: opens Chat with the question written, unsent. */
function NextStep({
  site,
  brandName,
  competitor,
}: {
  site: CitationGapSite;
  brandName: string;
  /** The competitor picked; null on All competitors. */
  competitor: string | null;
}) {
  const t = useTranslations('citations.page.gaps');
  const panel = useChatPanel();
  const label = t(`steps.${NEXT_STEP[site.category]}`);
  if (!panel?.available) return <span className="text-xs text-muted-foreground">{label}</span>;
  const values = { domain: site.domain, count: site.gapAnswers, brand: brandName };
  return (
    <button
      type="button"
      data-action="citations.gapStep"
      title={t('stepHint')}
      onClick={() => {
        panel.fill(competitor ? t('ask', { ...values, competitor }) : t('askAny', values));
        if (!panel.open) panel.toggle();
      }}
      className="inline-flex items-center gap-1 rounded-md text-xs font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {label}
      <ArrowRight className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden />
    </button>
  );
}

function SitesTable({
  sites,
  brandName,
  competitor,
}: {
  sites: CitationGapSite[];
  brandName: string;
  competitor: string | null;
}) {
  const t = useTranslations('citations.page');
  return (
    <Table scrollHint>
      <TableHeader>
        <TableRow>
          <TableHead className="text-xs">{t('columns.domain')}</TableHead>
          <TableHead className="text-end text-xs">{t('columns.competitorAnswers')}</TableHead>
          <TableHead className="text-end text-xs">{t('columns.alsoCitesUs')}</TableHead>
          {!competitor && (
            <TableHead className="text-xs">{t('columns.whichCompetitors')}</TableHead>
          )}
          <TableHead className="text-xs">{t('columns.nextStep')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sites.map((site) => (
          <TableRow key={site.domain} data-gap-site={site.domain}>
            <TableCell>
              <div className="flex min-w-0 items-start gap-2">
                <DomainFavicon domain={site.domain} />
                <div className="flex min-w-0 flex-col">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-sm font-medium">{site.domain}</span>
                    <a
                      href={`https://${site.domain}`}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex shrink-0 items-center text-muted-foreground hover:text-foreground"
                      aria-label={t('openDomain', { domain: site.domain })}
                    >
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <div className="pt-0.5">
                    <CategoryBadge category={site.category} />
                  </div>
                </div>
              </div>
            </TableCell>
            <TableCell className="text-end text-sm font-medium tabular-nums">
              {formatNumber(site.gapAnswers)}
            </TableCell>
            <TableCell className="text-end text-sm text-muted-foreground tabular-nums">
              {formatNumber(site.presentAnswers)}
            </TableCell>
            {!competitor && (
              <TableCell className="whitespace-normal">
                <div className="flex max-w-[320px] flex-wrap gap-1">
                  {site.competitors.map((name) => (
                    <Badge key={name} variant="outline" className="text-[10px] whitespace-nowrap">
                      {name}
                    </Badge>
                  ))}
                </div>
              </TableCell>
            )}
            <TableCell>
              <NextStep site={site} brandName={brandName} competitor={competitor} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** A site never cited where the brand is, as the other list's rows. */
const neverSite = (gap: CitationGapDomain): CitationGapSite => ({
  domain: gap.domain,
  category: gap.category,
  gapAnswers: gap.competitorAnswers,
  presentAnswers: 0,
  competitors: gap.competitors,
});

/** The sites the tab shows, for its table, its exports and what Chat is told. */
export function shownGapSites(
  gaps: CitationGaps,
  view: GapView,
  scope: GapScope,
  competitorId: string,
): CitationGapSite[] {
  if (view === 'byCompetitor') return gaps.sitesByCompetitor[competitorId] ?? [];
  return scope === 'never' ? gaps.gapDomains.map(neverSite) : gaps.sites;
}

function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <Layers className="mb-3 h-8 w-8 text-muted-foreground/40" aria-hidden />
      <p className="text-sm font-medium">{title}</p>
      <p className="mt-1 text-xs text-muted-foreground">{body}</p>
    </div>
  );
}

/**
 * Citations › Competitor Gaps: the sites AI answers cite when they name a
 * competitor and not the brand, one competitor at a time or all together,
 * beside how often the same site is cited where the brand is, and what to do
 * about each. The page owns the read and what is picked, so the exports and
 * Chat carry what is shown.
 */
export function CompetitorGapsTab({
  loading,
  gaps,
  brandName,
  failed,
  onRetry,
  view,
  onViewChange,
  scope,
  onScopeChange,
  competitorId,
  onSelect,
}: {
  loading: boolean;
  gaps: CitationGaps | null;
  brandName: string;
  /** The gaps' read failed: said, with Retry, not an endless "Checking…". */
  failed: boolean;
  onRetry: () => void;
  view: GapView;
  onViewChange: (view: GapView) => void;
  scope: GapScope;
  onScopeChange: (scope: GapScope) => void;
  competitorId: string;
  onSelect: (id: string) => void;
}) {
  const tReadError = useTranslations('brandVisibility.readError');
  const tLoading = useTranslations('brandVisibility');
  const t = useTranslations('citations.page');
  const [allRivals, setAllRivals] = useState(false);

  if (failed && !loading) {
    return (
      <ReadError
        compact
        className="border-0 shadow-none"
        title={tReadError('gaps')}
        onRetry={onRetry}
      />
    );
  }
  // Not read yet (the tab just opened), or read again under new filters.
  if (loading || !gaps) {
    return <RowsLoading label={tLoading('loading')} toolbar />;
  }

  const sites = shownGapSites(gaps, view, scope, competitorId);
  const competitor =
    view === 'byCompetitor' ? gaps.competitors.find((c) => c.id === competitorId) : undefined;
  const rivals = allRivals
    ? gaps.competitors
    : gaps.competitors.filter((c, i) => i < SHOWN_COMPETITORS || c.id === competitorId);
  const hidden = gaps.competitors.length - rivals.length;
  const total = competitor ? (gaps.siteTotals[competitor.id] ?? 0) : 0;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex rounded-md border p-0.5 text-xs"
          role="group"
          aria-label={t('tabGaps')}
        >
          {(['byCompetitor', 'list'] as const).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => onViewChange(id)}
              className={cn(
                'rounded px-2.5 py-1 transition-colors',
                view === id
                  ? 'bg-muted font-medium text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t(id === 'list' ? 'gapList' : 'byCompetitor')}
            </button>
          ))}
        </div>
        {total > sites.length && sites.length > 0 && (
          <span className="text-xs text-muted-foreground">
            {t('outreach.showing', { shown: sites.length, total })}
          </span>
        )}
      </div>

      {gaps.lowVisibility && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          {t('lowVisibility')}
        </div>
      )}

      {view === 'byCompetitor' && gaps.competitors.length === 0 ? (
        <Empty title={t('noCompetitorData')} body={t('noCompetitorDataBody')} />
      ) : (
        <>
          {view === 'byCompetitor' ? (
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label={t('competitor')}
              data-guide="gap-competitor"
              data-card-image="skip"
            >
              {rivals.map((c) => (
                <PickChip
                  key={c.id}
                  pressed={c.id === competitorId}
                  onClick={() => onSelect(c.id)}
                  count={gaps.siteTotals[c.id] ?? 0}
                  data-gap-rival={c.id}
                >
                  {c.name}
                </PickChip>
              ))}
              {hidden > 0 && (
                <button
                  type="button"
                  onClick={() => setAllRivals(true)}
                  className="px-1.5 text-xs text-muted-foreground hover:text-foreground"
                >
                  {t('outreach.more', { count: hidden })}
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5" data-card-image="skip">
              <PickChip pressed={scope === 'all'} onClick={() => onScopeChange('all')}>
                {t('outreach.all')}
              </PickChip>
              <PickChip pressed={scope === 'never'} onClick={() => onScopeChange('never')}>
                {t('outreach.never')}
              </PickChip>
            </div>
          )}
          <p className="flex items-center gap-1.5 text-sm">
            <span>
              {competitor
                ? t('gaps.lead', { competitor: competitor.name, brand: brandName })
                : t('gaps.leadAny', { brand: brandName })}
            </span>
            <InfoTip label={t('howItWorks')} text={t('gapMethodology')} />
          </p>
          {sites.length > 0 ? (
            <SitesTable sites={sites} brandName={brandName} competitor={competitor?.name ?? null} />
          ) : view === 'list' ? (
            <Empty title={t('noGaps')} body={t('noGapsBody')} />
          ) : (
            <EmptyRows />
          )}
        </>
      )}
    </div>
  );
}
