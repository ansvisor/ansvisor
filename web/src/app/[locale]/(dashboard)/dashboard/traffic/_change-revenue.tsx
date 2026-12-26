'use client';

import { useEffect, useRef, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { ProofTagBadge } from '@/components/action-center/action-table';
import { CHANGE_REVENUE_ANCHOR, WindowCell } from '@/components/ledger/change-revenue';
import { TablePager, usePagination } from '@/components/table-pager';
import { Badge } from '@/components/ui/badge';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { actionHref } from '@/lib/action-center/queue';
import {
  changeProof,
  changeRevenueRows,
  type AiChangeRevenue,
  type ChangeRevenue,
} from '@/lib/ai-ledger-changes';
import { getTrafficChangeRevenue } from '@/lib/traffic-reads';
import { fromKeptRead } from '@/lib/traffic-read-cache';
import { InfoTip } from '../(brand-visibility)/insights/_kpi-cards';
import { useRangeReady } from './_range-ready';

/**
 * Revenue ledger › AI revenue on changed pages (the owner's mockup of 12 Dec
 * 2026, section 2; 00620), under the ledger: each change the Proof Engine
 * logged with a page address in the last 90 days whose page had AI orders,
 * forms or deals, with its proof beside the 30 days before it and the 30
 * days after it (the days so far while fewer have passed). The windows are
 * the change's own, not the page's range. The footer says what the revenue
 * is and that not all of a difference is the change's: the lift is proven,
 * the revenue only shown. No change with a record, no card.
 */

/** Changes a page of the card shows. */
export const CHANGE_REVENUE_PAGE_SIZE = 10;

export function ChangeRevenueCard({ brandId }: { brandId: string }) {
  const t = useTranslations('traffic.ledger.changes');
  // The result carries the brand it answers; the page's range doesn't apply.
  const [loaded, setLoaded] = useState<{
    brandId: string;
    result: AiChangeRevenue | null;
  } | null>(() =>
    fromKeptRead('changeRevenue', [brandId], (result: AiChangeRevenue | null) => ({
      brandId,
      result,
    })),
  );

  useEffect(() => {
    let cancelled = false;
    getTrafficChangeRevenue(brandId)
      .then((result) => {
        if (!cancelled) setLoaded({ brandId, result });
      })
      .catch((err) => {
        // Best effort: the card stays away; the ledger above doesn't depend on it.
        console.error('Failed to load the revenue on changed pages:', err);
        if (!cancelled) setLoaded({ brandId, result: null });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId]);

  const ready = loaded?.brandId === brandId;
  useRangeReady('changeRevenue', ready);
  const data = ready ? loaded.result : null;
  const rows = changeRevenueRows(data);
  const pager = usePagination(rows.length, brandId, CHANGE_REVENUE_PAGE_SIZE);

  // "See in Revenue ledger" from an action's Proof card: once the card is on screen.
  const cardRef = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);
  const shown = rows.length > 0;
  useEffect(() => {
    if (!shown || scrolled.current) return;
    if (window.location.hash !== `#${CHANGE_REVENUE_ANCHOR}`) return;
    scrolled.current = true;
    cardRef.current?.scrollIntoView({ block: 'start' });
  }, [shown]);

  if (!data || rows.length === 0) return null;

  return (
    <Card data-slot="change-revenue" ref={cardRef} className="scroll-mt-24">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle
            id={CHANGE_REVENUE_ANCHOR}
            className="flex items-center gap-1.5 text-sm font-medium"
          >
            {t('title')}
            <InfoTip content={t('info')} />
          </CardTitle>
          {/* The dates are each change's own. */}
          <CardImage card="revenue-by-change" range="" />
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="ps-6">{t('columns.change')}</TableHead>
              <TableHead>{t('columns.proof')}</TableHead>
              <TableHead className="text-end">{t('columns.before')}</TableHead>
              <TableHead className="pe-6 text-end">{t('columns.after')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.slice(pager.start, pager.end).map((row) => (
              <ChangeRow key={row.change.id} row={row} via={data.via} />
            ))}
          </TableBody>
        </Table>
        <TablePager
          page={pager.page}
          totalPages={pager.totalPages}
          total={rows.length}
          start={pager.start}
          end={pager.end}
          onPage={pager.setPage}
        />
        <p
          data-slot="change-revenue-footer"
          className="border-t px-6 py-3 text-xs text-muted-foreground"
        >
          {t('footer')}
        </p>
      </CardContent>
    </Card>
  );
}

function ChangeRow({ row, via }: { row: ChangeRevenue; via: AiChangeRevenue['via'] }) {
  const { change, page } = row;
  return (
    <TableRow data-change={change.id} className="align-top hover:bg-muted/50">
      <TableCell className="max-w-[320px] ps-6">
        <p className="line-clamp-2 text-sm font-medium" title={change.title}>
          {change.title}
        </p>
        <p className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
          {change.actionId && change.actionCode && (
            <>
              <Link
                href={actionHref(change.actionId)}
                data-action="traffic.ledger.openAction"
                className="shrink-0 font-medium text-foreground underline-offset-4 hover:underline"
              >
                {change.actionCode}
              </Link>
              <span aria-hidden>·</span>
            </>
          )}
          <span className="truncate font-mono" title={page}>
            {page}
          </span>
        </p>
      </TableCell>
      <TableCell>
        <ProofCell row={row} />
      </TableCell>
      <TableCell>
        <WindowCell window={row.before} via={via} />
      </TableCell>
      <TableCell className="pe-6">
        <WindowCell window={row.after} via={via} strong days={row.partial ? row.afterDays : null} />
      </TableCell>
    </TableRow>
  );
}

/**
 * The change's proof, with the tags the Actions list and the ledger already
 * use: Proven with its confidence, Measuring with the day of its verdict, No
 * meaningful change; a dash for a decline or a change that couldn't be
 * measured, as the ledger's Change column.
 */
function ProofCell({ row }: { row: ChangeRevenue }) {
  const t = useTranslations('traffic.ledger');
  const format = useFormatter();
  const proof = changeProof(row.change);
  if (!proof) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex flex-col items-start gap-1">
      {proof.tag.kind === 'noChange' ? (
        // The ledger's own tag, gray as Measuring: measured, without a change.
        <Badge variant="outline" data-proof-tag="no-change" className="text-muted-foreground">
          {t('table.noChange')}
        </Badge>
      ) : (
        <ProofTagBadge tag={proof.tag} />
      )}
      {proof.confidence && (
        <span className="text-xs text-muted-foreground">
          {t('changes.confidence', { level: proof.confidence })}
        </span>
      )}
      {proof.verdictOn && (
        <span className="text-xs text-muted-foreground">
          {t('changes.verdict', {
            date: format.dateTime(new Date(`${proof.verdictOn}T12:00:00Z`), {
              month: 'short',
              day: 'numeric',
            }),
          })}
        </span>
      )}
    </div>
  );
}
