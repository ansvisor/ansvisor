'use client';

import { useLocale, useTranslations } from 'next-intl';
import { ExternalLink, Layers, Loader2 } from 'lucide-react';
import type { CitationOutreach, CitationOutreachRow } from '@/lib/actions/citations';
import { CategoryBadge, DomainFavicon } from '@/components/citations/source-cells';
import { ReadError } from '@/components/brand-visibility/read-error';
import { InfoTip } from '@/components/settings/info-tip';
import { TablePager } from '@/components/table-pager';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDate, formatNumber } from '@/lib/format';

/** Pages, prompts and competitors shown in a row; the rest are counted. */
const SHOWN_PAGES = 3;
const SHOWN_PROMPTS = 2;
const SHOWN_COMPETITORS = 3;

/** A page's label without a title: its path, or the site for its home page. */
function pageLabel(url: string): string {
  try {
    const u = new URL(url);
    const path = `${u.pathname}${u.search}`;
    return path && path !== '/' ? path : u.host;
  } catch {
    return url;
  }
}

function More({ count }: { count: number }) {
  const t = useTranslations('citations.page.outreach');
  if (count <= 0) return null;
  return <span className="text-[11px] text-muted-foreground">{t('more', { count })}</span>;
}

function OutreachRow({ row }: { row: CitationOutreachRow }) {
  const t = useTranslations('citations.page');
  const locale = useLocale();
  return (
    <TableRow data-outreach-domain={row.domain} className="align-top">
      <TableCell>
        <div className="flex min-w-0 items-start gap-2">
          <DomainFavicon domain={row.domain} />
          <div className="flex min-w-0 flex-col">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-sm font-medium">{row.domain}</span>
              <a
                href={`https://${row.domain}`}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex shrink-0 items-center text-muted-foreground hover:text-foreground"
                aria-label={t('openDomain', { domain: row.domain })}
              >
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <div className="pt-0.5">
              <CategoryBadge category={row.category} />
            </div>
          </div>
        </div>
      </TableCell>
      <TableCell>
        <ul className="flex max-w-[260px] flex-col gap-1">
          {row.pages.slice(0, SHOWN_PAGES).map((page) => (
            <li key={page.url} className="min-w-0">
              <a
                href={page.url}
                target="_blank"
                rel="noreferrer noopener"
                className="block truncate text-xs text-foreground hover:underline"
                title={`${page.title || page.url} · ${t('outreach.cited', { count: page.answers })}`}
              >
                {page.title || pageLabel(page.url)}
              </a>
            </li>
          ))}
          <li>
            <More count={row.pageCount - Math.min(row.pages.length, SHOWN_PAGES)} />
          </li>
        </ul>
      </TableCell>
      <TableCell>
        <ul className="flex max-w-[220px] flex-col gap-1">
          {row.prompts.slice(0, SHOWN_PROMPTS).map((prompt) => (
            <li
              key={prompt.id}
              className="line-clamp-2 text-xs text-muted-foreground"
              title={`${prompt.text} · ${t('outreach.cited', { count: prompt.answers })}`}
            >
              {prompt.text}
            </li>
          ))}
          <li>
            <More count={row.promptCount - Math.min(row.prompts.length, SHOWN_PROMPTS)} />
          </li>
        </ul>
      </TableCell>
      <TableCell>
        <div className="flex max-w-[160px] flex-wrap items-center gap-1">
          {row.competitors.slice(0, SHOWN_COMPETITORS).map((name) => (
            <Badge key={name} variant="outline" className="text-[10px] whitespace-nowrap">
              {name}
            </Badge>
          ))}
          <More count={row.competitors.length - SHOWN_COMPETITORS} />
        </div>
      </TableCell>
      <TableCell className="text-end">
        <div className="text-sm tabular-nums">{formatNumber(row.answers)}</div>
        <div className="pt-0.5 text-[11px] whitespace-nowrap text-muted-foreground">
          {formatDate(row.lastSeen, locale)}
        </div>
      </TableCell>
    </TableRow>
  );
}

/**
 * Citations › Outreach list (growth plan items 13–14): the sites AI answers
 * cite next to a competitor and never next to the brand, with the pages
 * cited, the prompts and the competitors named, as a work list for PR and SEO
 * teams; Export CSV in the header downloads it with every page's address.
 * Read when the tab opens (the page owns the read, as for Competitor Gaps).
 */
export function OutreachListTab({
  loading,
  outreach,
  failed,
  onRetry,
  page,
  totalPages,
  start,
  end,
  onPage,
}: {
  loading: boolean;
  outreach: CitationOutreach | null;
  /** The read failed: said, with Retry, not an endless spinner. */
  failed: boolean;
  onRetry: () => void;
  page: number;
  totalPages: number;
  start: number;
  end: number;
  onPage: (page: number) => void;
}) {
  const t = useTranslations('citations.page');
  const tReadError = useTranslations('brandVisibility.readError');

  if (failed) {
    return (
      <ReadError
        compact
        className="border-0 shadow-none"
        title={tReadError('outreach')}
        onRetry={onRetry}
      />
    );
  }
  // Not read yet (the tab just opened), or read again under new filters.
  if (loading || !outreach) {
    return (
      <div className="flex items-center justify-center py-16" role="status">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }

  const { rows, total, stores } = outreach;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {t('outreach.lead')}
          <InfoTip label={t('howItWorks')} text={t('outreach.method')} />
        </p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {/* Stores, marketplaces and companies' own sites: not outreach targets. */}
          {stores > 0 && (
            <span className="flex items-center gap-1.5" data-outreach-stores>
              {t('outreach.storesOut', { count: stores })}
              <InfoTip label={t('outreach.storesWhy')} text={t('outreach.storesInfo')} />
            </span>
          )}
          {total > rows.length && (
            <span>{t('outreach.showing', { shown: rows.length, total })}</span>
          )}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <Layers className="mb-3 h-8 w-8 text-muted-foreground/40" aria-hidden />
          <p className="text-sm font-medium">{t('outreach.empty')}</p>
          <p className="mt-1 text-xs text-muted-foreground">{t('outreach.emptyBody')}</p>
        </div>
      ) : (
        <>
          <Table scrollHint>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">{t('outreach.columns.site')}</TableHead>
                <TableHead className="text-xs">{t('outreach.columns.pages')}</TableHead>
                <TableHead className="text-xs">{t('outreach.columns.prompts')}</TableHead>
                <TableHead className="text-xs">{t('outreach.columns.competitors')}</TableHead>
                <TableHead className="text-end text-xs">{t('outreach.columns.answers')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice(start, end).map((row) => (
                <OutreachRow key={row.domain} row={row} />
              ))}
            </TableBody>
          </Table>
          <TablePager
            page={page}
            totalPages={totalPages}
            total={rows.length}
            start={start}
            end={end}
            onPage={onPage}
          />
        </>
      )}
    </div>
  );
}
