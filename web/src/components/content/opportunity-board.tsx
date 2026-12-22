'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DOT_CLASS, DotBadge } from '@/components/ui/dot-badge';
import { PreviewBadge } from '@/components/content/maturity-notice';
import { OpportunityStageBadge } from '@/components/content/opportunity-stages';
import { LoadingDots } from '@/components/ui/loading-dots';
import { StatusBoard } from '@/components/board/status-board';
import { IMPACT_DOT, STATUS_DOT } from '@/components/content/opportunity-badges';
import { useAiText } from '@/hooks/use-ai-text';
import { useServerErrorText } from '@/hooks/use-server-error';
// Side by side with the page's other reads (content-reads.ts).
import { getOpportunities, getOpportunityColumns } from '@/lib/content-reads';
import {
  OPPORTUNITY_BOARD_CARDS,
  OPPORTUNITY_BOARD_COLUMNS,
  appendOpportunityPage,
  boardFilters,
  boardRereadLimit,
  markReviewedOnBoard,
  type OpportunityBoardColumn,
} from '@/lib/content/opportunity-board';
import type { ContentOpportunity } from '@/types';

/** Each column's cards read so far, and how many it holds in all. */
export type OpportunityColumnsRead = Record<
  OpportunityBoardColumn,
  { items: ContentOpportunity[]; total: number }
>;

/**
 * Content › Opportunities' Board: the opportunities the list's filters keep,
 * one column per status in the list's sort, each read from the server a page
 * at a time. A card opens its panel, where its work is done; a new one can be
 * marked reviewed on the card. The rest move on their own as their work does.
 *
 * It reads its columns again whenever the list is read (`version`), with the
 * filters of that read, so a change made anywhere on the page shows here too.
 * Keyed by brand, so another brand's cards never show while it reads.
 */
export function OpportunityBoard({
  brandId,
  filters,
  version,
  onOpen,
  onReviewed,
}: {
  brandId: string;
  /** The filters of the list's last read; their status is left out. */
  filters: Record<string, string>;
  /** Goes up with each read of the list. */
  version: number;
  onOpen: (id: string) => void;
  /**
   * Marks a new opportunity reviewed: whether it was saved, or undefined when
   * it didn't run (read-only: the upgrade dialog opened instead).
   */
  onReviewed: (id: string) => Promise<boolean> | undefined;
}) {
  const t = useTranslations('content');
  const serverError = useServerErrorText();
  const [columns, setColumns] = useState<OpportunityColumnsRead | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loadingMore, setLoadingMore] = useState<OpportunityBoardColumn | null>(null);
  // How many cards each column shows, so a read after a change keeps them;
  // other filters start again from each column's first cards.
  const shown = useRef<Partial<Record<OpportunityBoardColumn, number>>>({});
  const shownFor = useRef('');

  useEffect(() => {
    let cancelled = false;
    const scope = JSON.stringify(boardFilters(filters));
    if (scope !== shownFor.current) {
      shown.current = {};
      shownFor.current = scope;
    }
    getOpportunityColumns(
      brandId,
      boardFilters(filters),
      OPPORTUNITY_BOARD_COLUMNS.map((status) => ({
        status,
        limit: boardRereadLimit(shown.current[status] ?? 0),
      })),
    ).then(
      (read) => {
        if (cancelled) return;
        const next = {} as OpportunityColumnsRead;
        for (const status of OPPORTUNITY_BOARD_COLUMNS) {
          const column = read.find((c) => c.status === status);
          next[status] = { items: column?.opportunities ?? [], total: column?.total ?? 0 };
          shown.current[status] = next[status].items.length;
        }
        setColumns(next);
        setFailed(false);
      },
      (err) => {
        if (cancelled) return;
        console.error('Failed to load the board:', err);
        setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [brandId, filters, version, attempt]);

  const showMore = async (status: OpportunityBoardColumn) => {
    if (!columns) return;
    setLoadingMore(status);
    try {
      const page = await getOpportunities(brandId, {
        ...boardFilters(filters),
        status,
        limit: OPPORTUNITY_BOARD_CARDS,
        offset: columns[status].items.length,
      });
      const items = appendOpportunityPage(columns[status].items, page.opportunities);
      shown.current[status] = items.length;
      setColumns((prev) => prev && { ...prev, [status]: { items, total: page.total } });
    } catch (err) {
      toast.error(serverError(err, t('loadError')));
    } finally {
      setLoadingMore(null);
    }
  };

  // The card moves to Reviewed at once; one that isn't saved reads the board again.
  const markReviewed = async (id: string) => {
    const saving = onReviewed(id);
    if (!saving) return;
    setColumns((prev) => prev && markReviewedOnBoard(prev, id));
    if (!(await saving)) setAttempt((n) => n + 1);
  };

  return (
    <OpportunityColumns
      columns={columns}
      failed={failed}
      loadingMore={loadingMore}
      onMore={(status) => void showMore(status)}
      onRetry={() => setAttempt((n) => n + 1)}
      onOpen={onOpen}
      onReviewed={(id) => void markReviewed(id)}
    />
  );
}

/**
 * The Board's columns as read: what OpportunityBoard draws. Null columns
 * are still being read; a failed read says so in each, with Try again.
 */
export function OpportunityColumns({
  columns,
  failed,
  loadingMore,
  onMore,
  onRetry,
  onOpen,
  onReviewed,
}: {
  columns: OpportunityColumnsRead | null;
  failed: boolean;
  /** The column whose next cards are being read. */
  loadingMore: OpportunityBoardColumn | null;
  onMore: (status: OpportunityBoardColumn) => void;
  onRetry: () => void;
  onOpen: (id: string) => void;
  onReviewed: (id: string) => void;
}) {
  const t = useTranslations('content');
  const tBoard = useTranslations('content.board');
  const tCommon = useTranslations('common');

  // The cards' titles in the person's interface language (LOC-010).
  const aiText = useAiText(
    'opportunity',
    columns ? OPPORTUNITY_BOARD_COLUMNS.flatMap((s) => columns[s].items.map((o) => o.id)) : [],
  );

  const placeholder = failed ? (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
      {t('loadError')}
      <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={onRetry}>
        {tCommon('retry')}
      </Button>
    </div>
  ) : (
    <div className="flex justify-center py-6">
      <LoadingDots size="sm" label={tBoard('loading')} className="text-muted-foreground" />
    </div>
  );

  // How the cards move sits behind an (i) beside the List | Board switch
  // (content/page.tsx): over the columns it took a line (owner, 10 Dec 2026).
  return (
    <StatusBoard
      slot="opportunity-board"
      label={tBoard('label')}
      idPrefix="opportunity-board"
      pageSize={OPPORTUNITY_BOARD_CARDS}
      columns={OPPORTUNITY_BOARD_COLUMNS.map((status) => ({
        key: status,
        title: t(`status.${status}`),
        hint: tBoard(`columns.${status}`),
        dot: DOT_CLASS[STATUS_DOT[status] ?? 'muted'],
        items: columns?.[status].items ?? [],
        total: columns?.[status].total ?? 0,
        onMore: () => onMore(status),
        loadingMore: loadingMore === status,
        // A failed read says so in every column, even over cards read before.
        placeholder: columns && !failed ? undefined : placeholder,
      }))}
      cardKey={(opportunity) => opportunity.id}
      renderCard={(opportunity) => (
        <OpportunityCard
          opportunity={opportunity}
          title={aiText(opportunity.id, 'title', opportunity.title)}
          onOpen={onOpen}
          onReviewed={onReviewed}
        />
      )}
      emptyText={tBoard('empty')}
      moreText={(count) => tBoard('more', { count })}
      moreAction="content.board.more"
    />
  );
}

function OpportunityCard({
  opportunity,
  title,
  onOpen,
  onReviewed,
}: {
  opportunity: ContentOpportunity;
  title: string;
  onOpen: (id: string) => void;
  onReviewed: (id: string) => void;
}) {
  const t = useTranslations('content');
  const tBoard = useTranslations('content.board');
  const impact = opportunity.impact as 'high' | 'medium' | 'low';
  const type = opportunity.type as 'owned' | 'earned';

  return (
    <div
      data-slot="opportunity-card"
      data-opportunity-id={opportunity.id}
      className="rounded-lg border bg-card p-3 shadow-xs transition-colors hover:border-foreground/20"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
        <DotBadge tone={IMPACT_DOT[opportunity.impact] ?? 'muted'}>
          {t(`impact.${impact}`)}
        </DotBadge>
        {/* Its funnel stage beside its impact (owner, 12 Dec 2026). */}
        <OpportunityStageBadge opportunity={opportunity} className="text-[10px]" />
        <span data-slot="opportunity-card-score" className="inline-flex items-center gap-1">
          <span className="text-muted-foreground">{tBoard('score')}</span>
          <span className="font-semibold tabular-nums">
            {Math.round(opportunity.opportunityScore)}
          </span>
        </span>
        <Badge variant="outline" className="text-[10px]" title={t(`typeHint.${type}`)}>
          {t(`type.${type}`)}
        </Badge>
        {/* Written from demand in the brand's first week (maturity.ts). */}
        {opportunity.sourceData?.preview && <PreviewBadge />}
      </div>

      <button
        type="button"
        data-action="content.board.open"
        onClick={() => onOpen(opportunity.id)}
        className="mt-2 block w-full text-start text-sm font-medium leading-snug wrap-break-word hover:underline focus-visible:underline focus-visible:outline-none"
      >
        <span className="line-clamp-3">{title}</span>
      </button>

      {opportunity.status === 'new' && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-2.5 h-7 gap-1.5 text-xs"
          data-action="content.board.reviewed"
          onClick={() => onReviewed(opportunity.id)}
        >
          <Check className="h-3.5 w-3.5" />
          {t('markReviewed')}
        </Button>
      )}
    </div>
  );
}
