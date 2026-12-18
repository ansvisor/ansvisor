'use client';

import { Check, Clock, RotateCw, UserRound } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { buttonVariants } from '@/components/ui/button';
import { CHOOSE_PLAN_HREF } from '@/components/providers/upgrade-gate';
import { stepActionHref } from '@/lib/playbooks/links';
import type { DoneRule, StepAction } from '@/lib/playbooks/definitions';
import type { PlaybookStep } from '@/lib/playbooks/state';
import { cn } from '@/lib/utils';
import { oneMainButton, playbookColumnOf } from '@/lib/playbooks/board';
import {
  AddCompetitorsButton,
  AddPromptsButton,
  ConnectButton,
  EditorButton,
  PromptSuggestionsNote,
  StepAssignPicker,
  useActionLabel,
  useAssigneeName,
} from './playbook-step-actions';

/** The rule's numbers its "Ticks itself …" line names. */
function doneWhenValues(rule: DoneRule): Record<string, number> {
  switch (rule.kind) {
    case 'prompts_quota':
      return { share: Math.round(rule.share * 100) };
    case 'competitors':
    case 'topics':
    case 'drafts':
    case 'prompts_added':
      return { min: rule.min };
    case 'data_days':
      return { days: rule.days };
    case 'day':
      return { day: rule.day };
    default:
      return {};
  }
}

const OWNER_TONE: Record<PlaybookStep['owner'], string> = {
  manager: 'bg-violet-500',
  content: 'bg-sky-500',
  tech: 'bg-amber-500',
  auto: 'bg-muted-foreground',
};

/**
 * One step of the playbook: what to do and why, who does it and about how
 * long, how it ticks itself, its progress when it counts something, and
 * the buttons that start the work. A done or skipped step keeps its line
 * and loses its buttons; a skipped one can be brought back. A step whose
 * data has a line says it (step.detail): the snippet's first AI visit
 * beside its title, Turn on conversions' AI visits of the last 7 days in
 * place of its why.
 *
 * Its status box (Plan v3, item 8): a tick when done, a clock while its
 * data is on its way, blue once its count has started, empty to do. It has
 * one main button at most; a long label ends in "…" so nothing moves.
 */
export function PlaybookStepRow({
  step,
  canManage,
  agentsOn,
  busy,
  onSkip,
  onOpen,
}: {
  step: PlaybookStep;
  /** Admins and managers: they skip a step (00584). */
  canManage: boolean;
  /** Agents are on the workspace's plan and menu. */
  agentsOn: boolean;
  busy: boolean;
  onSkip: (skipped: boolean) => void;
  /** A button of the step was followed (the day-14 report is read when opened from it). */
  onOpen: () => void;
}) {
  const t = useTranslations('playbooks');
  const format = useFormatter();
  const complete = step.state === 'done' || step.state === 'skipped';
  const detail = step.detail ?? null;
  const time =
    step.minutes >= 60
      ? t('page.hours', { count: Math.round(step.minutes / 60) })
      : step.minutes > 0
        ? t('page.minutes', { count: step.minutes })
        : null;
  const tag =
    step.state === 'waiting'
      ? t('page.waiting')
      : step.state === 'later'
        ? t('page.later')
        : step.state === 'skipped'
          ? t('page.skipped')
          : null;
  const assignee = useAssigneeName(step);
  const progressKind = step.done.kind as keyof typeof PROGRESS_KINDS;
  const showProgress = step.progress && progressKind in PROGRESS_KINDS && !complete;
  const underWay = step.state === 'open' && playbookColumnOf(step) === 'in_progress';
  const actions = oneMainButton(step.actions);

  return (
    <li
      id={`playbook-step-${step.key}`}
      data-step={step.key}
      data-state={step.state}
      className="grid scroll-mt-24 grid-cols-[28px_minmax(0,1fr)] gap-x-3 gap-y-3 border-t py-5 first:border-t-0 sm:grid-cols-[28px_minmax(0,1fr)_auto] sm:gap-x-6"
    >
      <span
        aria-hidden="true"
        className={cn(
          'mt-0.5 flex size-6 items-center justify-center rounded-full border',
          step.state === 'done' &&
            'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500',
          step.state === 'skipped' && 'border-dashed text-muted-foreground',
          step.state === 'waiting' && 'border-amber-500 text-amber-600 dark:text-amber-400',
          underWay && 'border-blue-500 bg-blue-500/15 dark:border-blue-400 dark:bg-blue-400/15',
        )}
        data-step-status={underWay ? 'in_progress' : step.state}
      >
        {step.state === 'done' ? (
          <Check className="size-3.5" strokeWidth={3} />
        ) : step.state === 'waiting' ? (
          <Clock className="size-3.5" />
        ) : null}
      </span>
      <div className="min-w-0 space-y-2">
        <h3
          className={cn(
            'flex flex-wrap items-center gap-2 text-[15px] font-semibold leading-snug',
            complete && 'text-muted-foreground',
          )}
        >
          <span className={cn(step.state === 'done' && 'line-through decoration-1')}>
            {t(`steps.${step.key}.title`)}
          </span>
          {detail?.kind === 'first_visit' && (
            <span className="text-[13px] font-normal text-muted-foreground" data-step-detail>
              {t('page.firstVisit', {
                date: format.dateTime(new Date(detail.at), { month: 'short', day: 'numeric' }),
              })}
            </span>
          )}
          {tag && (
            <span className="inline-flex h-5 items-center rounded-full border px-1.5 text-[11px] font-semibold text-muted-foreground">
              {tag}
            </span>
          )}
        </h3>
        {!complete && (
          <p className="max-w-2xl text-sm leading-relaxed text-foreground/75">
            {detail?.kind === 'recent_visits'
              ? t('page.recentVisits', { count: detail.count })
              : t(`steps.${step.key}.why`)}
          </p>
        )}
        {step.state === 'later' && (
          <p className="text-sm text-muted-foreground">{t('page.laterHint')}</p>
        )}
        {showProgress && step.progress && (
          <div className="flex max-w-md items-center gap-3" data-progress>
            <div
              className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={step.progress.target}
              aria-valuenow={step.progress.value}
            >
              <div
                className={cn(
                  'h-full rounded-full',
                  step.state === 'waiting' ? 'bg-amber-500' : 'bg-primary',
                )}
                style={{ width: `${(step.progress.value / step.progress.target) * 100}%` }}
              />
            </div>
            <span className="shrink-0 text-sm font-medium tabular-nums">
              {t(`progress.${progressKind}`, step.progress)}
            </span>
          </div>
        )}
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-0.5 text-[13px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 font-medium text-foreground/80">
            <span className={cn('size-2 rounded-full', OWNER_TONE[step.owner])} />
            {t(`owners.${step.owner}`)}
          </span>
          {assignee && !canManage && (
            <span className="inline-flex items-center gap-1" data-assignee>
              <UserRound className="size-3.5" aria-hidden="true" />
              {t('page.assignedTo', { name: assignee })}
            </span>
          )}
          {time && (
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3.5" aria-hidden="true" />
              {time}
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <RotateCw className="size-3.5" aria-hidden="true" />
            {t(`doneWhen.${step.done.kind}`, doneWhenValues(step.done))}
          </span>
          {!complete && actions.some((action) => action.kind === 'add_prompts') && (
            <PromptSuggestionsNote className="font-medium text-foreground/80" />
          )}
        </p>
      </div>
      {!complete && step.state !== 'waiting' ? (
        <div className="col-start-2 flex flex-col gap-2.5 sm:col-start-3 sm:w-[300px] sm:items-end">
          {/* The buttons that do the work first; giving it to a person and skipping on a quieter line under them. */}
          <div className="flex flex-wrap gap-2 sm:justify-end">
            {actions
              .filter((action) => action.kind !== 'assign')
              .map((action) => (
                <StepButton
                  key={action.label}
                  action={action}
                  step={step}
                  agentsOn={agentsOn}
                  onOpen={onOpen}
                />
              ))}
          </div>
          <div className="flex flex-wrap items-center gap-3 sm:justify-end">
            {actions
              .filter((action) => action.kind === 'assign')
              .map((action) => (
                <StepButton
                  key={action.label}
                  action={action}
                  step={step}
                  agentsOn={agentsOn}
                  onOpen={onOpen}
                />
              ))}
            {canManage && step.owner !== 'auto' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onSkip(true)}
                title={t('page.skipHint')}
                className="text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50"
              >
                {t('page.skip')}
              </button>
            )}
          </div>
        </div>
      ) : step.state === 'skipped' && canManage ? (
        <div className="col-start-2 sm:col-start-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => onSkip(false)}
            className="text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground disabled:opacity-50"
          >
            {t('page.unskip')}
          </button>
        </div>
      ) : null}
    </li>
  );
}

/** The kinds of rule whose count shows as a bar. */
const PROGRESS_KINDS = {
  prompts_quota: true,
  competitors: true,
  data_days: true,
  drafts: true,
  prompts_added: true,
  topics: true,
} as const;

/**
 * A step's button. Assigning, adding the suggested prompts or competitors,
 * connecting and starting the Editor happen in place (playbook-step-actions);
 * a link opens its page, and an agent's sets up its ready agent (the plans,
 * without agents on the plan).
 */
export function StepButton({
  action,
  step,
  agentsOn,
  onOpen,
  short = false,
}: {
  action: StepAction;
  step: PlaybookStep;
  agentsOn: boolean;
  onOpen: () => void;
  /** A narrow board card: the button says only its verb. */
  short?: boolean;
}) {
  if (action.kind === 'assign') return <StepAssignPicker step={step} />;
  const link = <StepLink action={action} agentsOn={agentsOn} onOpen={onOpen} short={short} />;
  if (action.kind === 'add_prompts')
    return <AddPromptsButton primary={!!action.primary} fallback={link} short={short} />;
  if (action.kind === 'add_competitors')
    return <AddCompetitorsButton primary={!!action.primary} fallback={link} short={short} />;
  if (action.kind === 'connect')
    return <ConnectButton action={action} fallback={link} short={short} />;
  if (action.kind === 'editor')
    return <EditorButton action={action} fallback={link} onOpen={onOpen} short={short} />;
  return link;
}

/** A button that opens the step's page. */
function StepLink({
  action,
  agentsOn,
  onOpen,
  short,
}: {
  action: StepAction;
  agentsOn: boolean;
  onOpen: () => void;
  short: boolean;
}) {
  const t = useTranslations('playbooks.actions');
  const labelOf = useActionLabel(short);
  const upgrade = action.kind === 'agent' && !agentsOn;
  const href = upgrade ? CHOOSE_PLAN_HREF : stepActionHref(action);
  if (!href) return null;
  return (
    <Link
      href={href}
      onClick={upgrade ? undefined : onOpen}
      data-action={action.label}
      className={cn(
        buttonVariants({ variant: action.primary && !upgrade ? 'default' : 'outline' }),
        'h-8 max-w-full',
      )}
      title={upgrade ? t('agent_upgrade') : t(action.label)}
    >
      <span className="truncate">{labelOf(upgrade ? 'agent_upgrade' : action.label).text}</span>
    </Link>
  );
}
