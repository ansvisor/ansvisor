'use client';

import { Fragment, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight, ChevronDown, ChevronRight, ExternalLink, Layers, Loader2 } from 'lucide-react';
import type {
  CitationGapDomain,
  CitationGapPage,
  CitationGapPages,
  CitationGaps,
  CitationGapSite,
} from '@/lib/actions/citations';
import type { SourceCategory } from '@/lib/citations/classify';
import { ReadError } from '@/components/brand-visibility/read-error';
import { YOUTUBE_DOMAINS } from '@/lib/citations/youtube';
import { useChatPanel } from '@/components/chat/panel/chat-panel-context';
import { CategoryBadge, DomainFavicon } from '@/components/citations/source-cells';
import { InfoTip } from '@/components/settings/info-tip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import { GOLD_SELECTED } from '@/components/ui/selected';
import { cn } from '@/lib/utils';
import { EmptyRows } from './_domains-table';

/** Competitors shown before "+N more"; the picked one always shows. */
const SHOWN_COMPETITORS = 8;

/** The sites on All competitors: every one, or only those never cited where the brand is. */
export type GapScope = 'all' | 'never';
export type GapView = 'byCompetitor' | 'list';
/** The sites, each with its pages under it, or every page in one list. */
export type GapRows = 'sites' | 'pages';
/** Whether the brand is in the answers citing a page: never, in some, in all. */
export type GapStatus = 'missing' | 'sometimes' | 'present';

export const gapStatus = (page: CitationGapPage): GapStatus =>
  page.presentAnswers === 0 ? 'missing' : page.gapAnswers === 0 ? 'present' : 'sometimes';

/** A read of pages, for a site opened or for the whole list. */
export type GapPagesRead =
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'read'; read: CitationGapPages };

const STATUSES = ['missing', 'sometimes', 'present'] as const;

const STATUS_TONE: Record<GapStatus, string> = {
  missing:
    'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300',
  sometimes:
    'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200',
  present:
    'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300',
};

const isYoutube = (domain: string) => (YOUTUBE_DOMAINS as readonly string[]).includes(domain);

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
          ? cn('border-gold', GOLD_SELECTED)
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
  url,
  brandName,
  competitor,
}: {
  site: Pick<CitationGapSite, 'domain' | 'category' | 'gapAnswers'>;
  /** One of its pages; the site as a whole without it. */
  url?: string;
  brandName: string;
  /** The competitor picked; null on All competitors. */
  competitor: string | null;
}) {
  const t = useTranslations('citations.page.gaps');
  const panel = useChatPanel();
  const kind = isYoutube(site.domain) ? 'video' : NEXT_STEP[site.category];
  const label = t(`steps.${url && kind === 'feature' ? 'featurePage' : kind}`);
  if (!panel?.available) return <span className="text-xs text-muted-foreground">{label}</span>;
  const values = { domain: url ?? site.domain, count: site.gapAnswers, brand: brandName };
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

/** Whether the brand is in the answers citing the page. */
function StatusBadge({ page }: { page: CitationGapPage }) {
  const t = useTranslations('citations.page.gaps');
  const status = gapStatus(page);
  return (
    <Badge
      variant="outline"
      className={cn('text-[11px] whitespace-nowrap', STATUS_TONE[status])}
      data-gap-status={status}
    >
      {t(`status.${status}`)}
    </Badge>
  );
}

/** The page's address without its scheme, as it is read. */
const shownAddress = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

/** Only the site's own address: the answer didn't say which page it read. */
export const isSiteOnly = (url: string) => !/[/?#]/.test(shownAddress(url));

function PageRow({
  page,
  brandName,
  competitor,
  nested,
}: {
  page: CitationGapPage;
  brandName: string;
  competitor: string | null;
  /** Under its site, whose icon it doesn't repeat. */
  nested?: boolean;
}) {
  const t = useTranslations('citations.page.gaps');
  const [open, setOpen] = useState(false);
  const siteOnly = isSiteOnly(page.url);
  const tone = nested ? 'bg-muted/40 hover:bg-muted/60' : undefined;
  return (
    <Fragment>
      <TableRow className={tone} data-gap-page={page.url}>
        <TableCell className={cn('max-w-[420px]', nested && 'ps-14')}>
          <div className="flex min-w-0 items-start gap-2">
            {!nested && <DomainFavicon domain={page.domain} />}
            <a
              href={page.url}
              target="_blank"
              rel="noreferrer noopener"
              className="group min-w-0 rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              title={page.title && !siteOnly ? `${page.title}\n${page.url}` : page.url}
            >
              <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
                <span className="truncate group-hover:underline">
                  {(!siteOnly && page.title) || shownAddress(page.url)}
                </span>
                <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden />
              </span>
              {siteOnly && (
                <span className="block text-xs whitespace-normal text-muted-foreground">
                  {t('siteOnly')}
                </span>
              )}
              {page.title && !siteOnly && (
                <span className="block truncate text-xs text-muted-foreground" dir="ltr">
                  {shownAddress(page.url)}
                </span>
              )}
            </a>
          </div>
        </TableCell>
        <TableCell>
          <StatusBadge page={page} />
        </TableCell>
        <TableCell className="text-end text-sm font-medium tabular-nums">
          {formatNumber(page.gapAnswers)}
        </TableCell>
        <TableCell className="text-end text-sm text-muted-foreground tabular-nums">
          {formatNumber(page.presentAnswers)}
        </TableCell>
        <TableCell>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="inline-flex items-center gap-1 rounded-md text-xs whitespace-nowrap outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {t('promptCount', { count: page.promptCount })}
            <ChevronDown
              className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')}
              aria-hidden
            />
          </button>
        </TableCell>
        <TableCell>
          {page.gapAnswers > 0 ? (
            <NextStep
              site={page}
              url={siteOnly ? undefined : page.url}
              brandName={brandName}
              competitor={competitor}
            />
          ) : (
            <span className="text-xs text-muted-foreground">–</span>
          )}
        </TableCell>
      </TableRow>
      {open && (
        <TableRow className={cn('border-t-0', tone)}>
          <TableCell colSpan={6} className="pt-0 whitespace-normal">
            <ul className="ms-14 flex flex-col gap-1.5 border-s-2 border-gold ps-3">
              {page.prompts.map((prompt) => (
                <li key={prompt.id} className="flex flex-wrap items-baseline gap-x-3 text-xs">
                  <span className="min-w-0">{prompt.text}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {t('promptAnswers', {
                      missing: prompt.gapAnswers,
                      present: prompt.presentAnswers,
                    })}
                  </span>
                </li>
              ))}
              {page.promptCount > page.prompts.length && (
                <li className="text-xs text-muted-foreground">
                  {t('morePrompts', { count: page.promptCount - page.prompts.length })}
                </li>
              )}
            </ul>
          </TableCell>
        </TableRow>
      )}
    </Fragment>
  );
}

/** Reading, or a failed read with Retry, where the pages will be. */
function PagesPending({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  const t = useTranslations('citations.page');
  return failed ? (
    <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
      {t('gaps.pagesFailed')}
      <Button variant="outline" size="sm" className="h-7 text-xs" onClick={onRetry}>
        {t('youtube.retry')}
      </Button>
    </div>
  ) : (
    <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground" role="status">
      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
      {t('gaps.pagesLoading')}
    </div>
  );
}

function GapTableHead({ first }: { first: string }) {
  const t = useTranslations('citations.page');
  return (
    <TableHeader>
      <TableRow>
        <TableHead className="text-xs">{first}</TableHead>
        <TableHead className="text-xs">{t('gaps.columns.status')}</TableHead>
        <TableHead className="text-end text-xs">{t('columns.competitorAnswers')}</TableHead>
        <TableHead className="text-end text-xs">{t('columns.alsoCitesUs')}</TableHead>
        <TableHead className="text-xs">{t('gaps.columns.prompts')}</TableHead>
        <TableHead className="text-xs">{t('columns.nextStep')}</TableHead>
      </TableRow>
    </TableHeader>
  );
}

function SitesTable({
  sites,
  brandName,
  competitor,
  readPages,
}: {
  sites: CitationGapSite[];
  brandName: string;
  competitor: string | null;
  readPages: (domains: string[]) => Promise<CitationGapPages>;
}) {
  const t = useTranslations('citations.page');
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [reads, setReads] = useState<Record<string, GapPagesRead>>({});

  const load = (domain: string) => {
    const set = (read: GapPagesRead) => setReads((prev) => ({ ...prev, [domain]: read }));
    set({ state: 'loading' });
    readPages([domain])
      .then((read) => set({ state: 'read', read }))
      .catch(() => set({ state: 'failed' }));
  };
  const toggle = (domain: string) => {
    const next = new Set(open);
    if (!next.delete(domain)) {
      next.add(domain);
      if (reads[domain]?.state !== 'read') load(domain);
    }
    setOpen(next);
  };

  return (
    <Table scrollHint>
      <GapTableHead first={t('gaps.columns.site')} />
      <TableBody>
        {sites.map((site) => {
          const isOpen = open.has(site.domain);
          const read = reads[site.domain];
          const pages = read?.state === 'read' ? read.read : null;
          const all = pages
            ? pages.totals.missing + pages.totals.sometimes + pages.totals.present
            : 0;
          return (
            <Fragment key={site.domain}>
              <TableRow data-gap-site={site.domain}>
                <TableCell>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => toggle(site.domain)}
                    className="flex w-full min-w-0 items-start gap-2 rounded-md text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <ChevronRight
                      className={cn(
                        'mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform',
                        isOpen ? 'rotate-90' : 'rtl:-scale-x-100',
                      )}
                      aria-hidden
                    />
                    <DomainFavicon domain={site.domain} />
                    <span className="flex min-w-0 flex-col items-start">
                      <span className="max-w-full truncate text-sm font-medium">{site.domain}</span>
                      <span className="flex flex-wrap items-center gap-1 pt-0.5">
                        <CategoryBadge category={site.category} />
                        {!competitor &&
                          site.competitors.map((name) => (
                            <Badge
                              key={name}
                              variant="outline"
                              className="text-[10px] whitespace-nowrap"
                            >
                              {name}
                            </Badge>
                          ))}
                      </span>
                    </span>
                  </button>
                </TableCell>
                <TableCell />
                <TableCell className="text-end text-sm font-medium tabular-nums">
                  {formatNumber(site.gapAnswers)}
                </TableCell>
                <TableCell className="text-end text-sm text-muted-foreground tabular-nums">
                  {formatNumber(site.presentAnswers)}
                </TableCell>
                <TableCell />
                <TableCell>
                  <NextStep site={site} brandName={brandName} competitor={competitor} />
                </TableCell>
              </TableRow>
              {isOpen &&
                pages?.pages.map((page) => (
                  <PageRow
                    key={page.url}
                    page={page}
                    brandName={brandName}
                    competitor={competitor}
                    nested
                  />
                ))}
              {isOpen && (!pages || pages.pages.length === 0 || all > pages.pages.length) && (
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableCell colSpan={6} className="ps-14 whitespace-normal">
                    {!pages ? (
                      <PagesPending
                        failed={read?.state === 'failed'}
                        onRetry={() => load(site.domain)}
                      />
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {pages.pages.length === 0
                          ? t('gaps.noPages')
                          : t('gaps.showing', { shown: pages.pages.length, total: all })}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              )}
            </Fragment>
          );
        })}
      </TableBody>
    </Table>
  );
}

/** The pages the page list shows: every status, or the one picked. */
export function shownGapPages(read: GapPagesRead, status: GapStatus | 'all'): CitationGapPage[] {
  if (read.state !== 'read') return [];
  return read.read.pages.filter((page) => status === 'all' || gapStatus(page) === status);
}

/** Every page of the sites listed, with a filter by whether the brand is there. */
function PagesList({
  read,
  onRetry,
  status,
  onStatusChange,
  brandName,
  competitor,
}: {
  read: GapPagesRead;
  onRetry: () => void;
  status: GapStatus | 'all';
  onStatusChange: (status: GapStatus | 'all') => void;
  brandName: string;
  competitor: string | null;
}) {
  const t = useTranslations('citations.page');
  if (read.state !== 'read') {
    return <PagesPending failed={read.state === 'failed'} onRetry={onRetry} />;
  }
  const { totals } = read.read;
  const total =
    status === 'all' ? totals.missing + totals.sometimes + totals.present : totals[status];
  const pages = shownGapPages(read, status);
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5" data-card-image="skip">
        {(['all', ...STATUSES] as const).map((id) => (
          <PickChip
            key={id}
            pressed={status === id}
            onClick={() => onStatusChange(id)}
            count={id === 'all' ? totals.missing + totals.sometimes + totals.present : totals[id]}
          >
            {id === 'all' ? t('gaps.allPages') : t(`gaps.status.${id}`)}
          </PickChip>
        ))}
        {total > pages.length && (
          <span className="ms-auto text-xs text-muted-foreground">
            {t('gaps.showing', { shown: pages.length, total })}
          </span>
        )}
      </div>
      {pages.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{t('gaps.noPages')}</p>
      ) : (
        <Table scrollHint>
          <GapTableHead first={t('gaps.columns.page')} />
          <TableBody>
            {pages.map((page) => (
              <PageRow
                key={`${page.domain} ${page.url}`}
                page={page}
                brandName={brandName}
                competitor={competitor}
              />
            ))}
          </TableBody>
        </Table>
      )}
    </>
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
  rowsView,
  onRowsViewChange,
  pagesRead,
  onPagesRetry,
  status,
  onStatusChange,
  readPages,
  readKey,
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
  /** The sites, or their pages in one list. */
  rowsView: GapRows;
  onRowsViewChange: (rows: GapRows) => void;
  /** The page list's read, and its filter. */
  pagesRead: GapPagesRead;
  onPagesRetry: () => void;
  status: GapStatus | 'all';
  onStatusChange: (status: GapStatus | 'all') => void;
  /** Reads the pages of a site opened, for the competitor and filters on screen. */
  readPages: (domains: string[]) => Promise<CitationGapPages>;
  /** What those are: the sites close and their pages are dropped when it changes. */
  readKey: string;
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
          className="inline-flex gap-0.5 rounded-md border p-0.5 text-xs"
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
                view === id ? GOLD_SELECTED : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t(id === 'list' ? 'gapList' : 'byCompetitor')}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {rowsView === 'sites' && total > sites.length && sites.length > 0 && (
            <span className="text-xs text-muted-foreground">
              {t('outreach.showing', { shown: sites.length, total })}
            </span>
          )}
          <div
            className="inline-flex gap-0.5 rounded-md border p-0.5 text-xs"
            role="group"
            aria-label={t('gaps.rowsLabel')}
            data-card-image="skip"
          >
            {(['sites', 'pages'] as const).map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={rowsView === id}
                data-gap-rows={id}
                onClick={() => onRowsViewChange(id)}
                className={cn(
                  'rounded px-2.5 py-1 transition-colors',
                  rowsView === id ? GOLD_SELECTED : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {t(`gaps.rows.${id}`)}
              </button>
            ))}
          </div>
        </div>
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
          {sites.length > 0 && rowsView === 'pages' ? (
            <PagesList
              read={pagesRead}
              onRetry={onPagesRetry}
              status={status}
              onStatusChange={onStatusChange}
              brandName={brandName}
              competitor={competitor?.name ?? null}
            />
          ) : sites.length > 0 ? (
            <SitesTable
              key={readKey}
              sites={sites}
              brandName={brandName}
              competitor={competitor?.name ?? null}
              readPages={readPages}
            />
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
