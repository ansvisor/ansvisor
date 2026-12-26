'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight, Check, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { LoadingDots } from '@/components/ui/loading-dots';
import { StatusBoard } from '@/components/board/status-board';
import { WorkStatusBadge } from '@/components/prompts/work-status';
import { pct, scoreColor } from '@/components/audit/audit-report';
import { Link } from '@/i18n/navigation';
import { useServerErrorText } from '@/hooks/use-server-error';
import {
  getAuditPageColumns,
  getAuditPages,
  type AuditedPage,
  type AuditPageWorkStatus,
} from '@/lib/actions/audits';
import {
  AUDIT_BOARD_CARDS,
  AUDIT_BOARD_COLUMNS,
  appendAuditBoardPage,
  auditBoardColumn,
  auditBoardRereadLimit,
  moveAuditBoardCard,
  type AuditBoardColumn,
  type AuditBoardColumns,
} from '@/lib/audit/page-board';
import { nextPromptWorkStatus } from '@/lib/prompt-board';
import { formatDate, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { pageLabel } from './_pages-table';

/** Each column's dot: the colour its Work chip has in the list. */
const COLUMN_DOT: Record<AuditBoardColumn, string> = {
  none: 'bg-muted-foreground/40',
  todo: 'bg-amber-500',
  in_progress: 'bg-blue-500',
  done: 'bg-emerald-500',
};

/** The button on a card, by where it takes the page. */
const MOVE_ICON = { none: Plus, todo: ArrowRight, in_progress: Check } as const;

/**
 * Sets a page's work status; undefined when it didn't run (the workspace is
 * read-only and the upgrade dialog opened), else whether it was saved.
 */
export type AuditWorkStatusChange = (
  page: AuditedPage,
  status: AuditPageWorkStatus | null,
) => Promise<boolean> | undefined;

/**
 * Site Audit › Pages' Board: the audited pages in one column per work
 * status, each read from the server a page at a time, most recently audited
 * first. A card opens the page's report; its button moves it on (no status →
 * To do → In progress → Done) and its Work chip sets any status, for those
 * who may change it.
 *
 * It reads its columns again whenever the list is read (`version`), with the
 * list's This batch filter (`since`), so a change made elsewhere on the page
 * shows here too. Keyed by brand and batch, so it starts again from each
 * column's first cards, and another brand's cards never show while it reads.
 */
export function AuditPageBoard({
  brandId,
  since,
  version,
  primaryHost,
  onStatusChange,
}: {
  brandId: string;
  /** The list's This batch filter: only the pages audited since then. */
  since?: string;
  /** Goes up with each read of the list. */
  version: number;
  primaryHost: string | null;
  /** Left out for those who can't set a page's work status. */
  onStatusChange?: AuditWorkStatusChange;
}) {
  const tBoard = useTranslations('audit.board');
  const serverError = useServerErrorText();
  const [columns, setColumns] = useState<AuditBoardColumns | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loadingMore, setLoadingMore] = useState<AuditBoardColumn | null>(null);
  // How many cards each column shows, so a read after a change keeps them.
  const shown = useRef<Partial<Record<AuditBoardColumn, number>>>({});

  useEffect(() => {
    let cancelled = false;
    getAuditPageColumns(
      brandId,
      AUDIT_BOARD_COLUMNS.map((workStatus) => ({
        workStatus,
        limit: auditBoardRereadLimit(shown.current[workStatus] ?? 0),
      })),
      since,
    ).then(
      (read) => {
        if (cancelled) return;
        const next = {} as AuditBoardColumns;
        for (const column of AUDIT_BOARD_COLUMNS) {
          const found = read.find((c) => c.workStatus === column);
          next[column] = { items: found?.pages ?? [], total: found?.total ?? 0 };
          shown.current[column] = next[column].items.length;
        }
        setColumns(next);
        setFailed(false);
      },
      (err) => {
        if (cancelled) return;
        console.error('Failed to load the Site Audit board:', err);
        setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [brandId, since, version, attempt]);

  const showMore = async (column: AuditBoardColumn) => {
    if (!columns) return;
    setLoadingMore(column);
    try {
      const page = await getAuditPages(
        brandId,
        columns[column].items.length,
        AUDIT_BOARD_CARDS,
        since,
        column,
      );
      const items = appendAuditBoardPage(columns[column].items, page.pages);
      shown.current[column] = items.length;
      setColumns((prev) => prev && { ...prev, [column]: { items, total: page.total } });
    } catch (err) {
      toast.error(serverError(err, tBoard('loadFailed')));
    } finally {
      setLoadingMore(null);
    }
  };

  // The card moves at once; a status that isn't saved reads the board again.
  const move = async (page: AuditedPage, status: AuditPageWorkStatus | null) => {
    const saving = onStatusChange?.(page, status);
    if (!saving) return;
    setColumns((prev) => prev && moveAuditBoardCard(prev, page, status));
    if (!(await saving)) setAttempt((n) => n + 1);
  };

  return (
    <AuditPageColumns
      columns={columns}
      failed={failed}
      loadingMore={loadingMore}
      primaryHost={primaryHost}
      onMore={(column) => void showMore(column)}
      onRetry={() => setAttempt((n) => n + 1)}
      onMove={onStatusChange ? (page, status) => void move(page, status) : undefined}
    />
  );
}

/**
 * The Board's columns as read: what AuditPageBoard draws. Null columns are
 * still being read; a failed read says so in each, with Try again.
 */
export function AuditPageColumns({
  columns,
  failed,
  loadingMore,
  primaryHost,
  onMore,
  onRetry,
  onMove,
}: {
  columns: AuditBoardColumns | null;
  failed: boolean;
  /** The column whose next cards are being read. */
  loadingMore: AuditBoardColumn | null;
  primaryHost: string | null;
  onMore: (column: AuditBoardColumn) => void;
  onRetry: () => void;
  /** Sets a page's work status; left out for those who can't. */
  onMove?: (page: AuditedPage, status: AuditPageWorkStatus | null) => void;
}) {
  const t = useTranslations('audit');
  const tBoard = useTranslations('audit.board');
  const tWork = useTranslations('prompts.workStatus');
  const tCommon = useTranslations('common');

  const placeholder = failed ? (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
      {tBoard('loadFailed')}
      <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={onRetry}>
        {tCommon('retry')}
      </Button>
    </div>
  ) : (
    <div className="flex justify-center py-6">
      <LoadingDots size="sm" label={tBoard('loading')} className="text-muted-foreground" />
    </div>
  );

  return (
    <StatusBoard
      slot="audit-page-board"
      label={tBoard('label')}
      idPrefix="audit-page-board"
      pageSize={AUDIT_BOARD_CARDS}
      columns={AUDIT_BOARD_COLUMNS.map((column) => ({
        key: column,
        title: tWork(column),
        hint: tBoard(`columns.${column}`),
        dot: COLUMN_DOT[column],
        items: columns?.[column].items ?? [],
        total: columns?.[column].total ?? 0,
        onMore: () => onMore(column),
        loadingMore: loadingMore === column,
        // A failed read says so in every column, even over cards read before.
        placeholder: columns && !failed ? undefined : placeholder,
      }))}
      cardKey={(page) => page.key}
      renderCard={(page) => (
        <AuditPageCard
          page={page}
          label={pageLabel(page, primaryHost)}
          scoreLabel={t('pages.score')}
          issuesLabel={t('pages.issues')}
          lastAuditLabel={t('pages.lastAudit')}
          onMove={onMove}
        />
      )}
      emptyText={tBoard('empty')}
      moreText={(count) => tBoard('more', { count })}
      moreAction="audit.board.more"
    />
  );
}

function AuditPageCard({
  page,
  label,
  scoreLabel,
  issuesLabel,
  lastAuditLabel,
  onMove,
}: {
  page: AuditedPage;
  label: string;
  scoreLabel: string;
  issuesLabel: string;
  lastAuditLabel: string;
  onMove?: (page: AuditedPage, status: AuditPageWorkStatus | null) => void;
}) {
  const tMove = useTranslations('prompts.board.move');
  const status = page.workStatus ?? null;
  const column = auditBoardColumn(status);
  const next = nextPromptWorkStatus(status);
  // Done has no button: its Work chip sets any status.
  const from = column === 'done' ? null : column;
  const MoveIcon = from ? MOVE_ICON[from] : null;
  const moveLabel = from ? tMove(from) : null;

  return (
    <div
      data-slot="audit-page-card"
      data-page-key={page.key}
      className="rounded-lg border bg-card p-3 shadow-xs transition-colors hover:border-foreground/20"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span data-slot="audit-page-card-score" className="inline-flex items-center gap-1">
          <span className="text-muted-foreground">{scoreLabel}</span>
          <span className={cn('font-semibold tabular-nums', scoreColor(page.score))}>
            {pct(page.score) ?? '—'}
          </span>
        </span>
        <span data-slot="audit-page-card-issues" className="inline-flex items-center gap-1">
          <span className="text-muted-foreground">{issuesLabel}</span>
          <span className="font-semibold tabular-nums">
            {page.issues === null ? '—' : formatNumber(page.issues)}
          </span>
        </span>
        <span className="ms-auto text-muted-foreground" title={lastAuditLabel}>
          {formatDate(page.lastAuditedAt)}
        </span>
      </div>

      <Link
        href={`/dashboard/audit/${page.auditId}`}
        title={page.url}
        data-action="audit.board.open"
        className="mt-2 block text-sm font-medium leading-snug wrap-anywhere rounded-sm hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="line-clamp-2">{label}</span>
      </Link>

      <div className="mt-2.5 flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <WorkStatusBadge
            status={status}
            onChange={onMove ? (value) => onMove(page, value) : undefined}
          />
        </div>
        {next && MoveIcon && moveLabel && onMove && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-7 w-7 shrink-0"
            aria-label={moveLabel}
            title={moveLabel}
            data-action={`audit.board.move.${column}`}
            onClick={() => onMove(page, next)}
          >
            <MoveIcon className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    </div>
  );
}
