'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight, Check, Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { StatusBoard } from '@/components/board/status-board';
import { WorkStatusBadge } from '@/components/prompts/work-status';
import { Link } from '@/i18n/navigation';
import type { PromptWorkStatus } from '@/lib/actions/prompt-workflow';
import type { PromptVisibilitySummary } from '@/lib/actions/tracking';
import type { PromptPositionCell } from '@/lib/prompt-position-summary';
import {
  PROMPT_BOARD_CARDS,
  PROMPT_BOARD_COLUMNS,
  nextPromptWorkStatus,
  promptBoardColumn,
  promptBoardColumns,
  type PromptBoardColumn,
} from '@/lib/prompt-board';
import { visibilityColorClass } from '@/lib/visibility-tone';
import { cn } from '@/lib/utils';
import type { Prompt } from '@/types';

/** Each column's dot: the colour its Work chip has in the table. */
const COLUMN_DOT: Record<PromptBoardColumn, string> = {
  none: 'bg-muted-foreground/40',
  todo: 'bg-amber-500',
  in_progress: 'bg-blue-500',
  done: 'bg-emerald-500',
};

/** The button on a card, by where it takes the prompt. */
const MOVE_ICON = { none: Plus, todo: ArrowRight, in_progress: Check } as const;

/**
 * Tracked Prompts' Board: the prompts the table's filters keep, one column
 * per work status, each in the table's order. A card opens the prompt; its
 * button moves it on (no status → To do → In progress → Done), its Work chip
 * sets any status and dragging it to a column sets that one's, for those who
 * may change it.
 */
export function PromptBoard({
  prompts,
  statusOf,
  visibility,
  positions,
  onStatusChange,
}: {
  /** The prompts the table's filters keep, in the table's order. */
  prompts: Prompt[];
  /** A prompt's work status, with changes not saved yet. */
  statusOf: (prompt: Prompt) => PromptWorkStatus | null;
  visibility: Record<string, PromptVisibilitySummary>;
  positions: Record<string, PromptPositionCell>;
  /** Sets a prompt's work status; left out for those who can't. */
  onStatusChange?: (prompt: Prompt, status: PromptWorkStatus | null) => void;
}) {
  const t = useTranslations('prompts.board');
  const tWork = useTranslations('prompts.workStatus');
  const columns = useMemo(() => promptBoardColumns(prompts, statusOf), [prompts, statusOf]);

  return (
    <StatusBoard
      slot="prompt-board"
      label={t('label')}
      idPrefix="prompt-board"
      pageSize={PROMPT_BOARD_CARDS}
      columns={PROMPT_BOARD_COLUMNS.map((column) => ({
        key: column,
        title: tWork(column),
        hint: t(`columns.${column}`),
        dot: COLUMN_DOT[column],
        items: columns[column],
      }))}
      cardKey={(prompt) => prompt.id}
      renderCard={(prompt) => (
        <PromptCard
          prompt={prompt}
          status={statusOf(prompt)}
          visibility={visibility[prompt.id]}
          position={positions[prompt.id]}
          onStatusChange={onStatusChange}
        />
      )}
      emptyText={t('empty')}
      moreText={(count) => t('more', { count })}
      moreAction="prompts.board.more"
      onDropCard={
        onStatusChange
          ? (id, to) => {
              const prompt = prompts.find((p) => p.id === id);
              const column = PROMPT_BOARD_COLUMNS.find((c) => c === to);
              if (!prompt || !column || promptBoardColumn(statusOf(prompt)) === column) return;
              onStatusChange(prompt, column === 'none' ? null : column);
            }
          : undefined
      }
    />
  );
}

function PromptCard({
  prompt,
  status,
  visibility,
  position,
  onStatusChange,
}: {
  prompt: Prompt;
  status: PromptWorkStatus | null;
  visibility: PromptVisibilitySummary | undefined;
  position: PromptPositionCell | undefined;
  onStatusChange?: (prompt: Prompt, status: PromptWorkStatus | null) => void;
}) {
  const t = useTranslations('prompts.board');
  const tPerformance = useTranslations('prompts.performance');
  const column = promptBoardColumn(status);
  const next = nextPromptWorkStatus(status);
  const MoveIcon = next ? MOVE_ICON[column as keyof typeof MOVE_ICON] : null;
  const moveLabel = next ? t(`move.${column}`) : null;
  const score = visibility ? (visibility.score ?? 0) : null;
  const topic = prompt.category?.trim();

  return (
    <div
      data-slot="prompt-card"
      data-prompt-id={prompt.id}
      className="rounded-lg border bg-card p-3 shadow-xs transition-colors hover:border-foreground/20"
    >
      {(score !== null || position?.performance || topic) && (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
          {score !== null && (
            <span data-slot="prompt-card-visibility" className="inline-flex items-center gap-1">
              <span className="text-muted-foreground">{t('visibility')}</span>
              <span className={cn('font-semibold tabular-nums', visibilityColorClass(score))}>
                {score}
              </span>
            </span>
          )}
          {position?.performance && (
            <Badge
              variant="outline"
              data-slot="prompt-card-performance"
              className="text-[10px]"
              title={tPerformance('title')}
            >
              {tPerformance(position.performance)}
            </Badge>
          )}
          {topic && (
            <span className="min-w-0 max-w-full truncate text-muted-foreground" title={topic}>
              {topic}
            </span>
          )}
        </div>
      )}

      <Link
        href={`/dashboard/prompts/${prompt.id}`}
        data-action="prompts.board.open"
        // The card drags, not the link in it.
        draggable={false}
        className="mt-2 block text-sm font-medium leading-snug wrap-break-word hover:underline focus-visible:underline focus-visible:outline-none"
      >
        <span className="line-clamp-3">{prompt.text}</span>
      </Link>

      <div className="mt-2.5 flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <WorkStatusBadge
            status={status}
            onChange={onStatusChange ? (value) => onStatusChange(prompt, value) : undefined}
          />
        </div>
        {next && MoveIcon && moveLabel && onStatusChange && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-7 w-7 shrink-0"
            aria-label={moveLabel}
            title={moveLabel}
            data-action={`prompts.board.move.${column}`}
            onClick={() => onStatusChange(prompt, next)}
          >
            <MoveIcon className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    </div>
  );
}
