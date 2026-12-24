'use client';

import { ArrowRight, Check, Clock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { GoalCard, GoalEyebrow, goalMainButton } from '@/components/ui/goal-card';
import { StatusBoard } from '@/components/board/status-board';
import type { PlaybookView as PlaybookRead } from '@/lib/actions/playbooks';
import {
  PLAYBOOK_BOARD_COLUMNS,
  boardButton,
  playbookBoardColumns,
  playbookColumnOf,
  stepRange,
  type PlaybookBoardColumn,
  type PlaybookBoardStep,
} from '@/lib/playbooks/board';
import { cn } from '@/lib/utils';
import { phaseMessages, playbookFor } from '@/lib/playbooks/definitions';
import type { SiteType } from '@/lib/content/page-types';
import { StepButton } from './playbook-step';
import { PromptSuggestionsNote } from './playbook-step-actions';

/** Each column's dot: the colour its status has on the Actions board. */
const COLUMN_DOT: Record<PlaybookBoardColumn, string> = {
  todo: 'bg-blue-500',
  in_progress: 'bg-teal-500',
  done: 'bg-green-500',
};

/** Scroll to a Board card and mark it for a moment. */
function goToCard(key: string) {
  const el = document.getElementById(`playbook-card-${key}`);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.animate?.([{ backgroundColor: 'var(--muted)' }, { backgroundColor: 'transparent' }], {
    duration: 1600,
  });
}

/**
 * Action Center › Playbook as a Board (Plan v3, item 8; `?view=board`):
 * the goal on the dark goal card (the goal, its day of 14, steps done, a bar
 * per step and "Next step"), then the steps in three columns, To do, In
 * progress and Done, each card "Step N · phase" with who does it, about how
 * long, its count when it has one, and its one main button. Steps tick
 * themselves from the brand's data, so cards don't move by hand; the goal,
 * Skip and giving a step to someone are on the List.
 */
export function PlaybookBoardView({
  playbook,
  agentsOn,
  onOpen,
}: {
  playbook: PlaybookRead;
  agentsOn: boolean;
  /** A step's button was followed (the day-14 report is read when opened from it). */
  onOpen: (step: PlaybookBoardStep['step']) => void;
}) {
  const t = useTranslations('playbooks');
  const tBoard = useTranslations('playbooks.board');
  const columns = playbookBoardColumns(playbook.phases);
  const all = PLAYBOOK_BOARD_COLUMNS.flatMap((column) => columns[column]).sort((a, b) => a.n - b.n);
  const { option, next, complete, total } = playbook;

  return (
    <div className="space-y-4" data-playbook-view="board">
      <GoalCard
        aria-labelledby="playbook-board-goal"
        className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_auto]"
      >
        <div className="min-w-0 space-y-1.5">
          <GoalEyebrow>{t(`outcomes.${playbookFor(playbook.type).outcome}.measure`)}</GoalEyebrow>
          <h2 id="playbook-board-goal" className="text-lg font-bold tracking-tight">
            {t(`outcomes.${playbookFor(playbook.type).outcome}.name`)}
          </h2>
          <p className="text-sm text-muted-foreground">
            {[
              `${t('page.route')} ${t(`options.${option.key}.short`)}`,
              playbook.day !== null ? t('page.day', { day: Math.min(playbook.day, 14) }) : null,
              t('page.doneCount', { complete, total }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <div className="flex max-w-md gap-1.5 pt-1" aria-hidden="true" data-step-bars>
            {all.map(({ step }) => {
              const column = playbookColumnOf(step);
              return (
                <span
                  key={step.key}
                  data-step-bar={column}
                  className={cn(
                    'h-2 flex-1 rounded-full',
                    column === 'done' && 'bg-green-500',
                    column === 'in_progress' && 'bg-blue-500',
                    column === 'todo' && 'bg-muted',
                  )}
                />
              );
            })}
          </div>
        </div>
        {next ? (
          <Button
            size="sm"
            className={cn(goalMainButton, 'shrink-0 rounded-full')}
            data-playbook-next={next.key}
            onClick={() => goToCard(next.key)}
          >
            {tBoard('next')}
            <ArrowRight aria-hidden="true" className="rtl:rotate-180" />
          </Button>
        ) : (
          <p className="text-sm">{t('page.allDone')}</p>
        )}
      </GoalCard>

      <StatusBoard
        slot="playbook-board"
        label={tBoard('label')}
        idPrefix="playbook-board"
        pageSize={20}
        columns={PLAYBOOK_BOARD_COLUMNS.map((column) => {
          const range = stepRange(columns[column]);
          return {
            key: column,
            title: tBoard(`columns.${column}`),
            hint: range
              ? tBoard('steps', { range, single: range.includes('–') ? 'no' : 'yes' })
              : tBoard(`hint.${column}`),
            dot: COLUMN_DOT[column],
            items: columns[column],
          };
        })}
        cardKey={(card) => card.step.key}
        renderCard={(card) => (
          <StepCard card={card} type={playbook.type} agentsOn={agentsOn} onOpen={onOpen} />
        )}
        emptyText={tBoard('empty')}
        moreText={(count) => tBoard('more', { count })}
        moreAction="playbook.board.more"
      />
    </div>
  );
}

/** One step on the Board. */
function StepCard({
  card,
  type,
  agentsOn,
  onOpen,
}: {
  card: PlaybookBoardStep;
  type: SiteType;
  agentsOn: boolean;
  onOpen: (step: PlaybookBoardStep['step']) => void;
}) {
  const t = useTranslations('playbooks');
  const tBoard = useTranslations('playbooks.board');
  const { step, n, phase } = card;
  const column = playbookColumnOf(step);
  const done = column === 'done';
  const button = done || step.state === 'waiting' ? null : boardButton(step.actions);
  const time =
    step.minutes >= 60
      ? t('page.hours', { count: Math.round(step.minutes / 60) })
      : step.minutes > 0
        ? t('page.minutes', { count: step.minutes })
        : null;
  const progressKind = step.done.kind;
  const counted =
    step.progress && !done && t.has(`progress.${progressKind}`) ? step.progress : null;

  return (
    <div
      id={`playbook-card-${step.key}`}
      data-slot="playbook-board-card"
      data-step={step.key}
      className="rounded-lg border bg-card p-3 shadow-xs"
    >
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {tBoard('stepPhase', { n, phase: t(phaseMessages(type, phase).name) })}
      </p>
      <p
        className={cn(
          'mt-1.5 line-clamp-3 text-sm font-medium leading-snug',
          done && 'text-muted-foreground',
        )}
      >
        {t(`steps.${step.key}.title`)}
      </p>
      {counted && (
        <div className="mt-2 space-y-1" data-progress>
          <div
            className="h-1 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={counted.target}
            aria-valuenow={counted.value}
          >
            <div
              className={cn(
                'h-full rounded-full',
                step.state === 'waiting' ? 'bg-amber-500' : 'bg-blue-500',
              )}
              style={{ width: `${(counted.value / counted.target) * 100}%` }}
            />
          </div>
          <p className="text-[11px] tabular-nums text-muted-foreground">
            {t(`progress.${progressKind}`, counted)}
          </p>
        </div>
      )}
      {!done && step.actions.some((action) => action.kind === 'add_prompts') && (
        <PromptSuggestionsNote className="mt-1.5 block text-[11px] font-medium text-foreground/80" />
      )}
      <div className="mt-2.5 flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {[t(`owners.${step.owner}`), time].filter(Boolean).join(' · ')}
        </span>
        {done ? (
          <span
            className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-green-500/10 px-2 text-[11px] font-medium text-green-700 dark:text-green-400"
            data-step-done={step.state}
          >
            <Check aria-hidden="true" className="size-3" />
            {step.state === 'skipped' ? t('page.skipped') : t('page.doneLabel')}
          </span>
        ) : step.state === 'waiting' ? (
          <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-amber-500/10 px-2 text-[11px] font-medium text-amber-700 dark:text-amber-400">
            <Clock aria-hidden="true" className="size-3" />
            {t('page.waiting')}
          </span>
        ) : button ? (
          <div className="max-w-[11rem] shrink-0 [&_a]:h-7 [&_a]:rounded-full [&_a]:text-xs [&_button]:h-7 [&_button]:rounded-full [&_button]:text-xs">
            <StepButton
              action={button}
              step={step}
              agentsOn={agentsOn}
              onOpen={() => onOpen(step)}
              short
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
