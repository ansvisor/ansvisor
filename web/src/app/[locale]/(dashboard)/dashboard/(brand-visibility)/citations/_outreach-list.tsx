'use client';

import { useLocale, useTranslations } from 'next-intl';
import { ExternalLink, Layers, Star } from 'lucide-react';
import { RowsLoading } from '@/components/ui/rows-loading';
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
import type { FavoriteSites } from '@/lib/actions/favorite-sites';
import { formatDate, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { PickChip } from './_competitor-gaps';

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

/** Every site, only those never cited where the brand is, or the starred ones. */
export type OutreachScope = 'all' | 'never' | 'favorites';

/** The rows a choice shows. */
export function shownOutreachRows(
  outreach: CitationOutreach,
  scope: OutreachScope,
  favorites: readonly string[],
): CitationOutreachRow[] {
  if (scope === 'favorites') return outreach.rows.filter((r) => favorites.includes(r.domain));
  return scope === 'never'
    ? outreach.rows.filter((row) => row.presentAnswers === 0)
    : outreach.rows;
}

function More({ count }: { count: number }) {
  const t = useTranslations('citations.page.outreach');
  if (count <= 0) return null;
  return <span className="text-[11px] text-muted-foreground">{t('more', { count })}</span>;
}

function OutreachRow({
  row,
  starred,
  onStar,
}: {
  row: CitationOutreachRow;
  starred: boolean;
  /** Absent for a person who can't change the stars. */
  onStar?: (starred: boolean) => void;
}) {
  const t = useTranslations('citations.page');
  const locale = useLocale();
  return (
    <TableRow data-outreach-domain={row.domain} className="align-top">
      <TableCell>
        <div className="flex min-w-0 items-start gap-2">
          {(onStar || starred) && (
            <button
              type="button"
              aria-pressed={starred}
              aria-label={t(starred ? 'outreach.unstar' : 'outreach.star', { domain: row.domain })}
              title={t(starred ? 'outreach.unstar' : 'outreach.star', { domain: row.domain })}
              disabled={!onStar}
              onClick={() => onStar?.(!starred)}
              data-outreach-star={row.domain}
              data-card-image="skip"
              className="-ms-1 rounded p-1 text-muted-foreground enabled:hover:text-foreground"
            >
              <Star
                className={cn('h-4 w-4', starred && 'fill-gold text-gold-foreground')}
                aria-hidden
              />
            </button>
          )}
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
        <ul className="flex max-w-[380px] flex-col gap-1">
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
      <TableCell className="whitespace-normal">
        <ul className="flex max-w-[380px] min-w-[200px] flex-col gap-1">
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
        <div className="flex max-w-[220px] flex-wrap items-center gap-1">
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
        {row.presentAnswers > 0 && (
          <div className="pt-0.5 text-[11px] whitespace-nowrap text-muted-foreground">
            {t('outreach.withYou', { count: row.presentAnswers })}
          </div>
        )}
        <div className="pt-0.5 text-[11px] whitespace-nowrap text-muted-foreground">
          {formatDate(row.lastSeen, locale)}
        </div>
      </TableCell>
    </TableRow>
  );
}

/**
 * Citations › Outreach list (growth plan items 13–14): the sites AI answers
 * cite when they name a competitor and not the brand, with the pages
 * cited, the prompts and the competitors named, as a work list for PR and SEO
 * teams; Export CSV in the header downloads it with every page's address.
 * Read when the tab opens (the page owns the read, as for Competitor Gaps).
 */
export function OutreachListTab({
  loading,
  outreach,
  rows,
  scope,
  onScopeChange,
  favorites,
  onFavorite,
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
  /** The rows of the choice made (shownOutreachRows). */
  rows: CitationOutreachRow[];
  scope: OutreachScope;
  onScopeChange: (scope: OutreachScope) => void;
  /** The starred sites; null until they are read, or when they can't be. */
  favorites: FavoriteSites | null;
  onFavorite: (domain: string, favorite: boolean) => void;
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
  const tLoading = useTranslations('brandVisibility');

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
    return <RowsLoading label={tLoading('loading')} toolbar />;
  }

  const { stores } = outreach;
  const starred = new Set(favorites?.domains);
  const starredCount = outreach.rows.filter((row) => starred.has(row.domain)).length;
  const total =
    scope === 'favorites' ? rows.length : scope === 'never' ? outreach.neverTotal : outreach.total;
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

      <div className="flex flex-wrap items-center gap-1.5" data-card-image="skip">
        <PickChip
          pressed={scope === 'all'}
          onClick={() => onScopeChange('all')}
          count={outreach.total}
        >
          {t('outreach.all')}
        </PickChip>
        <PickChip
          pressed={scope === 'never'}
          onClick={() => onScopeChange('never')}
          count={outreach.neverTotal}
        >
          {t('outreach.never')}
        </PickChip>
        {favorites && (
          <PickChip
            pressed={scope === 'favorites'}
            onClick={() => onScopeChange('favorites')}
            count={starredCount}
          >
            <Star className="h-3 w-3" aria-hidden />
            {t('outreach.favorites')}
          </PickChip>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <Layers className="mb-3 h-8 w-8 text-muted-foreground/40" aria-hidden />
          <p className="text-sm font-medium">
            {t(scope === 'favorites' ? 'outreach.noFavorites' : 'outreach.empty')}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {t(scope === 'favorites' ? 'outreach.noFavoritesBody' : 'outreach.emptyBody')}
          </p>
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
                <OutreachRow
                  key={row.domain}
                  row={row}
                  starred={starred.has(row.domain)}
                  onStar={favorites?.canEdit ? (next) => onFavorite(row.domain, next) : undefined}
                />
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
