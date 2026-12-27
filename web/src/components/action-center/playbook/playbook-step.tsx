'use client';

import type { ReactNode } from 'react';
import { Check, Clock } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { buttonVariants } from '@/components/ui/button';
import { InfoTip } from '@/components/settings/info-tip';
import { ActionRow, ROW_LINK, RowBadge, RowTag } from '../action-rows';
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
 * One step of the playbook as a compact row: what to do, who does it and
 * why, its count or about how long it takes, and the buttons that start the
 * work, one word each. How it ticks itself sits behind the (i). A done or
 * skipped step keeps its line and loses its buttons; a skipped one can be
 * brought back. A step whose data has a line says it (step.detail): the
 * snippet's first AI visit beside its title, Turn on conversions' AI visits
 * of the last 7 days in place of its why.
 *
 * Its badge is its number (`badge` puts another there), a tick when done, a
 * clock while its data is on its way, blue once its count has started. It
 * has one main button at most, black only on the row that comes first
 * (`lead`).
 */
export function PlaybookStepRow({
  step,
  badge,
  lead = false,
  canManage,
  agentsOn,
  busy,
  onSkip,
  onOpen,
}: {
  step: PlaybookStep;
  /** Its number in the playbook, or what stands for it. */
  badge: ReactNode;
  /** The row to start with: its main button is the black one. */
  lead?: boolean;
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
  const actions = oneMainButton(step.actions).map((action) => ({
    ...action,
    primary: Boolean(action.primary) && lead,
  }));
  const button = (action: StepAction) => (
    <StepButton
      key={action.label}
      action={action}
      step={step}
      agentsOn={agentsOn}
      onOpen={onOpen}
      short
    />
  );
  const title = t(`steps.${step.key}.title`);

  return (
    <ActionRow
      id={`playbook-step-${step.key}`}
      data-step={step.key}
      data-state={step.state}
      className={complete ? 'border-dashed' : undefined}
      badge={
        <RowBadge
          data-step-status={underWay ? 'in_progress' : step.state}
          className={cn(
            step.state === 'done' &&
              'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500',
            step.state === 'skipped' && 'border-dashed text-muted-foreground',
            step.state === 'waiting' && 'border-amber-500 text-amber-600 dark:text-amber-400',
            underWay && 'border-blue-500 bg-blue-500/15 dark:border-blue-400 dark:bg-blue-400/15',
          )}
        >
          {step.state === 'done' ? (
            <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
          ) : step.state === 'waiting' ? (
            <Clock className="size-3.5" aria-hidden="true" />
          ) : (
            badge
          )}
        </RowBadge>
      }
      title={
        <span
          className={cn(
            complete && 'text-muted-foreground',
            step.state === 'done' && 'line-through decoration-1',
          )}
        >
          {title}
        </span>
      }
      tags={
        <>
          {detail?.kind === 'first_visit' && (
            <span className="text-[13px] font-normal text-muted-foreground" data-step-detail>
              {t('page.firstVisit', {
                date: format.dateTime(new Date(detail.at), { month: 'short', day: 'numeric' }),
              })}
            </span>
          )}
          {tag && <RowTag>{tag}</RowTag>}
          {!complete && (
            <RowTag className="gap-1.5">
              <span
                aria-hidden="true"
                className={cn('size-1.5 rounded-full', OWNER_TONE[step.owner])}
              />
              {assignee && !canManage ? (
                <span data-assignee>{t('page.assignedTo', { name: assignee })}</span>
              ) : (
                t(`owners.${step.owner}`)
              )}
            </RowTag>
          )}
          {!complete && (
            <InfoTip
              label={title}
              text={[
                t(`doneWhen.${step.done.kind}`, doneWhenValues(step.done)),
                ...(step.state === 'later' ? [t('page.laterHint')] : []),
              ]}
            />
          )}
        </>
      }
      why={
        complete
          ? null
          : detail?.kind === 'recent_visits'
            ? t('page.recentVisits', { count: detail.count })
            : t(`steps.${step.key}.why`)
      }
      meta={
        complete ? null : showProgress && step.progress ? (
          <div className="space-y-1" data-progress>
            <span className="block tabular-nums">
              {t(`progress.${progressKind}`, step.progress)}
            </span>
            <div
              className="h-1 overflow-hidden rounded-full bg-muted max-sm:hidden"
              role="progressbar"
              aria-label={t(`progress.${progressKind}`, step.progress)}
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
          </div>
        ) : (
          time
        )
      }
      buttons={
        !complete && step.state !== 'waiting' ? (
          <>
            {canManage && step.owner !== 'auto' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onSkip(true)}
                title={t('page.skipHint')}
                className={ROW_LINK}
              >
                {t('page.skip')}
              </button>
            )}
            {actions.filter((action) => action.kind === 'assign').map(button)}
            {/* The main one last, where every row's main button is. */}
            {[...actions.filter((action) => action.kind !== 'assign')].reverse().map(button)}
          </>
        ) : step.state === 'skipped' && canManage ? (
          <button type="button" disabled={busy} onClick={() => onSkip(false)} className={ROW_LINK}>
            {t('page.unskip')}
          </button>
        ) : null
      }
    >
      {!complete && actions.some((action) => action.kind === 'add_prompts') && (
        <PromptSuggestionsNote className="block ps-14 pe-3 pb-2.5 text-[13px] font-medium text-foreground/80" />
      )}
    </ActionRow>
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
        buttonVariants({ variant: action.primary && !upgrade ? 'default' : 'outline', size: 'sm' }),
        'max-w-full',
      )}
      title={upgrade ? t('agent_upgrade') : t(action.label)}
    >
      <span className="truncate">{labelOf(upgrade ? 'agent_upgrade' : action.label).text}</span>
    </Link>
  );
}
