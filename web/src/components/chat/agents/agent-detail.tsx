'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { AgentAvatar } from '@/components/agentic/agent-avatar';
import { ListDot } from '@/components/agentic/list-dot';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Link, useRouter } from '@/i18n/navigation';
import type { AgentGoLiveDetail } from '@/lib/chat/agent-go-live';
import type { AgentDetail as Agent, AgentRunView } from '@/lib/chat/agents';
import type { OperatorDetailView, OperatorItemView } from '@/lib/chat/operator/views';
import {
  RUN_FILTERS,
  engineName,
  barWidth,
  percentOf,
  runDot,
  runMatches,
  triggerZone,
  type RunFilter,
} from '@/lib/chat/agent-view';
import { cn } from '@/lib/utils';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import { AgentImpactCard } from './agent-impact-card';
import {
  AgentDenial,
  CHIP,
  GoLiveBadge,
  OperatorBadge,
  StatusLine,
  liveRunOf,
} from './agent-parts';
import { readAgent, readAgentRuns } from './agent-requests';
import { useAgentWords, type AgentWords } from './agent-words';
import { useAgentActions, type AgentButton } from './use-agent-actions';
import { RunNowDialog } from './run-now-dialog';

/**
 * An agent's detail (CHAT-21 §C; governance mockup `#g-agent`; CHAT-27 item
 * 25): its name, state, owner and This period's AI use; the buttons the
 * server says the person may use (`can`): Activate, Pause or Resume, Restore,
 * Open run, Edit (W2-15's four steps), Run now, and under ⋯ Duplicate,
 * Take over and Archive, or Delete for an archived agent, which asks first. Then its
 * skills, mode, connections and model; its triggers with the next run; what
 * it did in the last 30 days (agent-impact-card.tsx); its last 50 runs,
 * each with its AI use against its cap ("3.2% of 10%"), state, trigger and brand, opening the run's chat; and beside them who it
 * belongs to, what it may reach and what it may spend — all as shares of
 * the monthly AI limit, never dollars. An AEO Operator's page adds a Today
 * panel (today's plan: each agent, why, its run and chat, the budget used)
 * and its last 7 plans (AEO Operator plan §4.3); a run's "Ran N agents ▾"
 * opens each one's status, share, chat and agent.
 */

/** The run table's columns (mockup `.tr.run`): run · trigger and brand · result · outcome · AI use. */
const RUN_COLS =
  'grid grid-cols-[92px_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,150px)_88px] items-center gap-3 px-3.5 max-[1180px]:grid-cols-[84px_minmax(0,1fr)_minmax(0,1fr)_84px]';
const HIDE_NARROW = 'max-[1180px]:hidden';
const EM = 'block truncate text-[11.5px] not-italic text-muted-foreground';

/** The outcome pill (mockup `.oc`), in both themes. */
const OUTCOME_PILL: Record<string, string> = {
  improved:
    'border-green-200 bg-green-100 text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-400',
  pending: 'bg-card text-foreground',
  no_meaningful_change: 'bg-muted text-foreground/70',
  declined:
    'border-red-200 bg-red-100 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-400',
  not_measurable: 'border-dashed bg-card text-muted-foreground',
};

type DetailState =
  | { status: 'loading' }
  | { status: 'ready'; agent: Agent }
  | { status: 'missing' }
  | { status: 'error' };

function SideCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-3 overflow-hidden rounded-[14px] border bg-card shadow-[0_1px_2px_rgba(10,10,10,.04)]">
      <h2 className="border-b px-3.5 py-[11px] text-[13px] font-semibold">{title}</h2>
      <dl className="m-0 grid grid-cols-[104px_minmax(0,1fr)] gap-x-3 gap-y-2 px-3.5 py-3 text-[12.5px]">
        {children}
      </dl>
    </section>
  );
}

/**
 * Publishing on its own (AUTONOMOUS-GO-LIVE §7.2): the permission's state
 * (on with its limit, off in Settings › Chat, off since the agent changed),
 * who allowed it, and the pages it took live in the last 24 hours.
 */
function GoLiveCard({ goLive, when }: { goLive: AgentGoLiveDetail; when: (at: string) => string }) {
  const t = useTranslations('chatAgents.detail.goLive');
  const format = useFormatter();
  const given = goLive.permission;
  const status = !given
    ? t('statusNone')
    : given.changed
      ? t('statusChanged')
      : goLive.switch === 'off'
        ? t('statusOff')
        : t('statusOn', { limit: given.dailyLimit });
  return (
    <section
      data-slot="agent-go-live-card"
      className="mb-3 overflow-hidden rounded-[14px] border bg-card shadow-[0_1px_2px_rgba(10,10,10,.04)]"
    >
      <h2 className="border-b px-3.5 py-[11px] text-[13px] font-semibold">{t('title')}</h2>
      <dl className="m-0 grid grid-cols-[104px_minmax(0,1fr)] gap-x-3 gap-y-2 px-3.5 py-3 text-[12.5px]">
        <Row label={t('status')} slot="goLiveStatus">
          {status}
        </Row>
        {given && (
          <Row label={t('allowedBy')} slot="goLiveBy">
            {t('allowedByValue', {
              name: given.by ?? t('formerMember'),
              date: format.dateTime(new Date(given.at), { dateStyle: 'medium' }),
            })}
          </Row>
        )}
      </dl>
      <div className="border-t px-3.5 py-3 text-[12.5px]">
        <h3 className="mb-1.5 text-muted-foreground">{t('recent')}</h3>
        {goLive.recent.length === 0 ? (
          <p className="text-muted-foreground">{t('recentNone')}</p>
        ) : (
          <ul data-slot="agent-go-live-recent" className="grid gap-1.5">
            {goLive.recent.map((step) => (
              <li key={`${step.at}-${step.title}`} className="min-w-0">
                <b className="block truncate font-medium" title={step.title}>
                  {t('recentItem', { title: step.title || t('untitled'), target: step.target })}
                </b>
                <em className={EM}>
                  {when(step.at)}
                  {step.takenDown && ` · ${t('takenDown')}`}
                </em>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function Row({ label, children, slot }: { label: string; children: ReactNode; slot?: string }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd data-row={slot} className="m-0 min-w-0 break-words">
        {children}
      </dd>
    </>
  );
}

function RunRow({
  run,
  words,
  metered,
}: {
  run: AgentRunView;
  words: AgentWords;
  /** The workspace has an AI limit to share (none self-hosted): "—" otherwise. */
  metered: boolean;
}) {
  const t = useTranslations('chatAgents');
  const tRuns = useTranslations('chatAgents.detail.runs');
  const tCalls = useTranslations('chatAgents.calls');
  // The agents it ran open under its row, each with its own share (CHAT-27 item 25).
  const [callsOpen, setCallsOpen] = useState(false);
  const trigger =
    run.triggerKind === 'manual' && run.by
      ? t('manualBy', { name: run.by })
      : run.triggerKind === 'agent' && run.calledBy
        ? tCalls('calledBy', { agent: run.calledBy })
        : t.has(`runTrigger.${run.triggerKind}`)
          ? t(`runTrigger.${run.triggerKind}`)
          : run.triggerKind;
  const calls = run.calls ?? [];
  const status = t.has(`runStatus.${run.status}`) ? t(`runStatus.${run.status}`) : run.status;
  const reason =
    run.status === 'stopped' && run.stopReason && t.has(`stopReason.${run.stopReason}`)
      ? t(`stopReason.${run.stopReason}`)
      : run.status === 'skipped' && run.skippedReason && t.has(`skippedReason.${run.skippedReason}`)
        ? t(`skippedReason.${run.skippedReason}`)
        : null;
  const used = percentOf(run.usageShare);
  const cap = percentOf(run.maxShare);
  const started = run.startedAt ?? run.queuedAt;
  const cells = (
    <>
      <span role="cell" className="min-w-0">
        {run.chatId ? (
          // The whole row opens the run's chat; the link stays a link, in its cell.
          <Link
            href={`/dashboard/chat/${run.chatId}`}
            data-action="agent.openRunRow"
            title={tRuns('openChat')}
            className="block truncate font-medium tabular-nums outline-none after:absolute after:inset-0 after:content-['']"
          >
            {words.when(started)}
          </Link>
        ) : (
          <b className="block truncate font-medium tabular-nums">{words.when(started)}</b>
        )}
        <em className={EM}>{tRuns('version', { version: run.version })}</em>
      </span>
      <span role="cell" className="min-w-0">
        <b className="block truncate font-medium" title={trigger}>
          {trigger}
        </b>
        <em className={EM}>{run.brand ?? tRuns('noBrand')}</em>
        {calls.length > 0 && (
          <button
            type="button"
            data-action="agent.toggleRunCalls"
            aria-expanded={callsOpen}
            onClick={() => setCallsOpen((open) => !open)}
            // Above the row's link, which fills the row.
            className="relative z-10 mt-0.5 text-[11.5px] text-foreground/80 underline-offset-2 hover:underline"
          >
            {tCalls('callsLine', { count: calls.length })} {callsOpen ? '▴' : '▾'}
          </button>
        )}
      </span>
      <span role="cell" className="flex min-w-0 items-start gap-1.5">
        <ListDot state={runDot(run.status)} decorative className="mt-px" />
        <span className="min-w-0">
          <span className="block truncate">{status}</span>
          {reason && <em className={EM}>{reason}</em>}
        </span>
      </span>
      <span role="cell" className={cn('min-w-0', HIDE_NARROW)}>
        {run.outcome && OUTCOME_PILL[run.outcome] ? (
          <>
            <span
              data-slot="run-outcome"
              className={cn(
                'inline-flex items-center rounded-[7px] border px-2 py-px text-xs whitespace-nowrap',
                OUTCOME_PILL[run.outcome],
              )}
            >
              {t(`outcomes.${run.outcome}`)}
            </span>
            {run.outcomeConfidence && t.has(`confidence.${run.outcomeConfidence}`) && (
              <em className={cn(EM, 'mt-0.5 text-[11px]')}>
                {t(`confidence.${run.outcomeConfidence}`)}
              </em>
            )}
          </>
        ) : (
          <span className="text-muted-foreground">{tRuns('noOutcome')}</span>
        )}
      </span>
      <span
        role="cell"
        data-slot="run-ai-use"
        title={metered ? tRuns('aiUseTip', { used, cap }) : undefined}
        className="text-xs text-muted-foreground tabular-nums"
      >
        {metered ? tRuns('aiUse', { used, cap }) : tRuns('noOutcome')}
      </span>
    </>
  );
  return (
    <>
      <div
        role="row"
        data-slot="agent-run"
        className={cn(
          RUN_COLS,
          'relative min-h-[52px] border-t py-2.5 text-[13px]',
          run.chatId &&
            'hover:bg-muted/40 has-[a:focus-visible]:ring-[3px] has-[a:focus-visible]:ring-ring/50 has-[a:focus-visible]:ring-inset',
        )}
      >
        {cells}
      </div>
      {callsOpen &&
        calls.map((call, i) => (
          <div
            key={`${call.agent}-${i}`}
            role="row"
            data-slot="agent-run-call"
            className={cn(RUN_COLS, 'border-t border-dashed bg-muted/30 py-2 text-[12.5px]')}
          >
            <span role="cell" className="text-muted-foreground">
              ↳
            </span>
            <span role="cell" className="min-w-0 truncate font-medium">
              {/* One the person can't see is never named, nor linked (agents.ts readCalls). */}
              {call.hidden ? (
                tCalls('canCall.hidden')
              ) : call.agentId ? (
                <>
                  {tCalls('step.ranPrefix')}{' '}
                  <Link
                    href={`/dashboard/agents/${call.agentId}`}
                    data-action="agent.openCallAgent"
                    title={tCalls('openAgent', { agent: call.agent })}
                    className="underline-offset-2 hover:underline"
                  >
                    {call.agent}
                  </Link>
                </>
              ) : (
                tCalls('step.ran', { agent: call.agent || '—' })
              )}
            </span>
            <span role="cell" className="flex min-w-0 items-start gap-1.5">
              <ListDot state={runDot(call.status)} decorative className="mt-px" />
              <span className="min-w-0">
                <span className="block truncate">
                  {t.has(`runStatus.${call.status}`) ? t(`runStatus.${call.status}`) : call.status}
                </span>
                {call.chatId && (
                  <Link
                    href={`/dashboard/chat/${call.chatId}`}
                    data-action="agent.openCallChat"
                    className={cn(EM, 'underline underline-offset-2 hover:text-foreground')}
                  >
                    {tCalls('openChat')}
                  </Link>
                )}
              </span>
            </span>
            <span role="cell" className={HIDE_NARROW} />
            <span role="cell" className="text-xs text-muted-foreground tabular-nums">
              {metered
                ? tRuns('aiUse', {
                    used: percentOf(call.usageShare),
                    cap: percentOf(call.maxShare),
                  })
                : tRuns('noOutcome')}
            </span>
          </div>
        ))}
    </>
  );
}

/** A plan's day, "Wed, Nov 18", as its own calendar date. */
function useDayLabel() {
  const format = useFormatter();
  return (day: string) =>
    format.dateTime(new Date(`${day}T12:00:00.000Z`), {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
}

/** One agent of today's plan: its agent, why today, its run and chat, and its AI use. */
function OperatorItemRow({
  item,
  state,
  words,
  metered,
}: {
  item: OperatorItemView;
  state: NonNullable<OperatorDetailView['today']>['state'];
  words: AgentWords;
  metered: boolean;
}) {
  const t = useTranslations('chatAgents');
  const tPanel = useTranslations('chatAgents.operatorUi.panel');
  const tCalls = useTranslations('chatAgents.calls');
  const tSkipped = useTranslations('chatAgents.children.skipped');
  const why = words.operatorWhy(item.reasons);
  const status =
    item.status !== null
      ? t.has(`runStatus.${item.status}`)
        ? t(`runStatus.${item.status}`)
        : item.status
      : item.skipped
        ? tPanel('notStarted')
        : state === 'waiting'
          ? tPanel('startsOnApproval')
          : state === 'starting'
            ? tPanel('starting')
            : tPanel('didNotRun');
  const skippedWhy =
    item.status === null && item.skipped && tSkipped.has(item.skipped)
      ? tSkipped(item.skipped)
      : null;
  return (
    <div
      role="row"
      data-slot="operator-item"
      data-status={item.status ?? item.skipped ?? 'none'}
      className={cn(OPERATOR_COLS, 'border-t py-2.5 text-[13px]')}
    >
      <span role="cell" className="min-w-0">
        {item.hidden ? (
          <b className="block truncate font-medium text-muted-foreground">
            {tCalls('canCall.hidden')}
          </b>
        ) : item.agentId ? (
          <Link
            href={`/dashboard/agents/${item.agentId}`}
            data-action="operator.openAgent"
            title={tCalls('openAgent', { agent: item.agent })}
            className="block truncate font-medium underline-offset-2 hover:underline"
          >
            {item.agent}
          </Link>
        ) : (
          <b className="block truncate font-medium">{item.agent || tPanel('deletedAgent')}</b>
        )}
        {why && (
          <em data-slot="operator-item-why" className={EM} title={why}>
            {why}
          </em>
        )}
      </span>
      <span role="cell" className="flex min-w-0 items-start gap-1.5">
        <ListDot
          state={item.status !== null ? runDot(item.status) : 'idle'}
          decorative
          className="mt-px"
        />
        <span className="min-w-0">
          <span data-slot="operator-item-status" className="block truncate">
            {status}
          </span>
          {skippedWhy && <em className={EM}>{skippedWhy}</em>}
          {item.chatId && (
            <Link
              href={`/dashboard/chat/${item.chatId}`}
              data-action="operator.openChat"
              className={cn(EM, 'underline underline-offset-2 hover:text-foreground')}
            >
              {tCalls('openChat')}
            </Link>
          )}
        </span>
      </span>
      <span
        role="cell"
        data-slot="operator-item-ai-use"
        className="text-xs text-muted-foreground tabular-nums"
      >
        {!metered
          ? '—'
          : item.status !== null
            ? tPanel('aiUse', { used: percentOf(item.usageShare), cap: percentOf(item.share) })
            : tPanel('upTo', { share: percentOf(item.share) })}
      </span>
    </div>
  );
}

/** Today panel's columns: agent and why · its run · AI use. */
const OPERATOR_COLS =
  'grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_96px] items-start gap-3 px-3.5 max-[640px]:grid-cols-[minmax(0,1fr)_minmax(0,110px)]';

/**
 * An AEO Operator's Today panel (AEO Operator plan §4.3): today's plan on its
 * schedule's clock, its state, the budget it used of today's, and each agent
 * with why it runs, its run and chat; Review in Chat while its card waits.
 * Before today's plan, when it plans next.
 */
function OperatorToday({
  view,
  daily,
  metered,
  nextRun,
  words,
}: {
  view: OperatorDetailView;
  /** Its daily budget (max_run_share). */
  daily: number;
  metered: boolean;
  nextRun: string;
  words: AgentWords;
}) {
  const tPanel = useTranslations('chatAgents.operatorUi.panel');
  const dayLabel = useDayLabel();
  const plan = view.today;
  const budget = plan?.budgetShare ?? null;
  return (
    <section
      data-slot="operator-today"
      data-state={plan?.state ?? 'none'}
      aria-labelledby="operator-today-title"
      className="mt-[22px] overflow-hidden rounded-[14px] border bg-card shadow-[0_1px_2px_rgba(10,10,10,.04)]"
    >
      <div className="flex flex-wrap items-center gap-2 border-b px-3.5 py-[11px]">
        <h2 id="operator-today-title" className="text-[15px] font-semibold">
          {tPanel('title')}
        </h2>
        <span className="text-xs text-muted-foreground">{dayLabel(view.day)}</span>
        {plan && (
          <span
            data-slot="operator-today-state"
            className={cn(
              'rounded-full border px-2 py-px text-[11.5px] font-medium',
              plan.state === 'waiting'
                ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                : 'bg-muted/50 text-foreground/80',
            )}
          >
            {words.planState(plan.state)}
          </span>
        )}
        {plan?.chatId && (
          <Link
            href={`/dashboard/chat/${plan.chatId}`}
            data-action="operator.openPlan"
            className={cn(
              buttonVariants({
                size: 'sm',
                variant: plan.state === 'waiting' ? 'default' : 'outline',
              }),
              'ms-auto',
            )}
          >
            {plan.state === 'waiting' ? tPanel('review') : tPanel('openPlan')}
          </Link>
        )}
      </div>
      {!plan ? (
        <p
          data-slot="operator-today-empty"
          className="px-3.5 py-4 text-[13px] text-muted-foreground"
        >
          {tPanel('empty')} {nextRun}
        </p>
      ) : (
        <>
          {metered && budget !== null && (
            <div data-slot="operator-budget" className="border-b px-3.5 py-2.5 text-[12.5px]">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <b className="font-medium tabular-nums">
                  {tPanel('budget', { used: percentOf(plan.usedShare), budget: percentOf(budget) })}
                </b>
                {budget < daily - 1e-9 && (
                  <em className="text-[11.5px] text-muted-foreground not-italic">
                    {tPanel('paced', { daily: percentOf(daily) })}
                  </em>
                )}
              </div>
              <span
                aria-hidden
                className="mt-1.5 block h-[4px] w-full max-w-[360px] overflow-hidden rounded-full bg-muted"
              >
                <span
                  className="block h-full rounded-full bg-foreground/70"
                  style={{ width: `${budget > 0 ? barWidth(plan.usedShare / budget) : 0}%` }}
                />
              </span>
            </div>
          )}
          {plan.items.length === 0 ? (
            <p className="px-3.5 py-4 text-[13px] text-muted-foreground">
              {tPanel(
                `none.${plan.state === 'skipped' || plan.state === 'expired' ? plan.state : 'nothing'}`,
              )}
            </p>
          ) : (
            <div role="table" aria-label={tPanel('title')}>
              <div
                role="row"
                className={cn(
                  OPERATOR_COLS,
                  'bg-muted/50 py-2 text-[11px] tracking-[.3px] text-muted-foreground uppercase',
                )}
              >
                <span role="columnheader">{tPanel('columns.agent')}</span>
                <span role="columnheader">{tPanel('columns.run')}</span>
                <span role="columnheader" className="max-[640px]:hidden">
                  {tPanel('columns.aiUse')}
                </span>
              </div>
              {plan.items.map((item, i) => (
                <OperatorItemRow
                  key={`${item.agentId ?? 'hidden'}-${i}`}
                  item={item}
                  state={plan.state}
                  words={words}
                  metered={metered}
                />
              ))}
            </div>
          )}
          {(plan.state === 'skipped' || plan.state === 'expired') && plan.items.length > 0 && (
            <p className="border-t px-3.5 py-2.5 text-xs text-muted-foreground">
              {tPanel(`none.${plan.state}`)}
            </p>
          )}
          {plan.passedCount > 0 && (
            <p
              data-slot="operator-passed"
              className="border-t px-3.5 py-2.5 text-xs text-muted-foreground"
            >
              {tPanel('passed', { count: plan.passedCount })}
            </p>
          )}
        </>
      )}
    </section>
  );
}

/** An AEO Operator's last 7 plans: day, state, the agents it ran and the AI they used. */
function OperatorHistory({ view, metered }: { view: OperatorDetailView; metered: boolean }) {
  const tHistory = useTranslations('chatAgents.operatorUi.history');
  const tOperator = useTranslations('chatAgents.operatorUi');
  const dayLabel = useDayLabel();
  const cols =
    'grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,90px)_minmax(0,110px)] items-center gap-3 px-3.5';
  return (
    <section data-slot="operator-history" aria-labelledby="operator-history-title">
      <div className="mt-[22px] mb-2.5 flex items-center gap-2">
        <h2 id="operator-history-title" className="text-[15px] font-semibold">
          {tHistory('title')}
        </h2>
      </div>
      <div className="overflow-hidden rounded-[14px] border bg-card shadow-[0_1px_2px_rgba(10,10,10,.04)]">
        {view.history.length === 0 ? (
          <p className="px-3.5 py-4 text-[13px] text-muted-foreground">{tHistory('empty')}</p>
        ) : (
          <div role="table" aria-label={tHistory('title')}>
            <div
              role="row"
              className={cn(
                cols,
                'bg-muted/50 py-2 text-[11px] tracking-[.3px] text-muted-foreground uppercase',
              )}
            >
              <span role="columnheader">{tHistory('columns.day')}</span>
              <span role="columnheader">{tHistory('columns.plan')}</span>
              <span role="columnheader">{tHistory('columns.agents')}</span>
              <span role="columnheader">{tHistory('columns.aiUse')}</span>
            </div>
            {view.history.map((row, i) => (
              <div
                key={`${row.day}-${i}`}
                role="row"
                data-slot="operator-history-row"
                data-state={row.state}
                className={cn(cols, 'border-t py-2 text-[13px]')}
              >
                <span role="cell" className="truncate font-medium tabular-nums">
                  {dayLabel(row.day)}
                </span>
                <span role="cell" className="truncate">
                  {tOperator(`planState.${row.state}`)}
                </span>
                <span role="cell" className="tabular-nums">
                  {row.agents}
                </span>
                <span role="cell" className="text-xs text-muted-foreground tabular-nums">
                  {metered
                    ? row.budgetShare !== null
                      ? tHistory('aiUse', {
                          used: percentOf(row.usedShare),
                          budget: percentOf(row.budgetShare),
                        })
                      : percentOf(row.usedShare)
                    : '—'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export function AgentDetail({
  id,
  now: nowProp,
  timeZone,
}: {
  id: string;
  now?: Date;
  timeZone?: string;
}) {
  const t = useTranslations('chatAgents');
  const tDetail = useTranslations('chatAgents.detail');
  const tCalls = useTranslations('chatAgents.calls');
  const tOperator = useTranslations('chatAgents.operatorUi');
  const router = useRouter();
  const [state, setState] = useState<DetailState>({ status: 'loading' });
  const [runs, setRuns] = useState<AgentRunView[] | null | 'loading'>('loading');
  const [filter, setFilter] = useState<RunFilter>('all');
  // Delete asks first (§B item 7): the dialog, open.
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Only the newest read lands: a slower, older one never covers a fresher answer.
  const asked = useRef(0);
  const runsAsked = useRef(0);

  const load = useCallback(async () => {
    const ask = ++asked.current;
    const runsAsk = ++runsAsked.current;
    const [agent, list] = await Promise.all([readAgent(id), readAgentRuns(id)]);
    if (ask === asked.current) {
      setState(
        agent === 'missing'
          ? { status: 'missing' }
          : agent
            ? { status: 'ready', agent }
            : { status: 'error' },
      );
    }
    if (runsAsk === runsAsked.current) setRuns(list);
  }, [id]);

  const reloadRuns = useCallback(async () => {
    const ask = ++runsAsked.current;
    const list = await readAgentRuns(id);
    if (ask === runsAsked.current) setRuns(list);
  }, [id]);

  useEffect(() => {
    // The agent and its runs, read from the API.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Run now's "Open runs" (#runs) lands on the Runs block (UX-03): it shows
  // only once the agent and its runs are read, after the browser looked for
  // it. Once per visit, so a later read doesn't pull the page back.
  const scrolledToRuns = useRef(false);
  const runsShown = state.status === 'ready' && runs !== 'loading';
  useEffect(() => {
    if (!runsShown || scrolledToRuns.current || window.location.hash !== '#runs') return;
    scrolledToRuns.current = true;
    document.getElementById('runs')?.scrollIntoView({ block: 'start' });
  }, [runsShown]);

  // A fresh clock with every read, so "Today" and "Next run" stay right.
  const now = useMemo(() => nowProp ?? new Date(), [nowProp, state]); // eslint-disable-line react-hooks/exhaustive-deps
  const words = useAgentWords(now, timeZone);
  const actions = useAgentActions(words, {
    onChanged: (fresh, button) => {
      // The server's answer is the newest: a read still on its way is dropped.
      asked.current++;
      setState({ status: 'ready', agent: fresh });
      // Archiving cancels its waiting runs: read them again, so none stays "Queued".
      if (button === 'archive') void reloadRuns();
    },
    onRan: () => void load(),
    onDuplicated: (copy) => router.push(`/dashboard/agents/${copy.id}`),
    onDeleted: () => {
      // A read still on its way would bring back "isn't available": it is dropped.
      asked.current++;
      setConfirmDelete(false);
      router.push('/dashboard/agents?tab=yours');
    },
  });

  // Chat's side panel sees the page (the owner's plan of 2026-11-16, step 9): the agent it holds
  // open, by id, so "its runs" are this agent's (list_agent_runs), and the runs' filter picked.
  const openAgent = state.status === 'ready' ? state.agent : null;
  useChatPageContext(
    openAgent
      ? {
          pageName: openAgent.name,
          view: {
            ...(filter !== 'all' ? { tab: filter } : {}),
            open: { ref: openAgent.id, label: openAgent.name },
          },
        }
      : null,
  );

  if (state.status === 'loading') {
    return (
      <div aria-hidden className="max-w-[1100px] space-y-3">
        <Skeleton className="h-12 w-72" />
        <Skeleton className="h-[74px] w-full rounded-[14px]" />
        <Skeleton className="h-48 w-full rounded-[14px]" />
      </div>
    );
  }
  if (state.status === 'missing' || state.status === 'error') {
    return (
      <p
        role="alert"
        data-slot="agent-error"
        className="max-w-[640px] rounded-[14px] border px-3.5 py-7 text-center text-[13px] text-muted-foreground"
      >
        {state.status === 'missing' ? tDetail('notFound') : tDetail('loadFailed')}{' '}
        {state.status === 'error' ? (
          <button
            type="button"
            data-action="agent.retry"
            onClick={() => {
              setState({ status: 'loading' });
              void load();
            }}
            className="underline underline-offset-2 hover:text-foreground"
          >
            {tDetail('retry')}
          </button>
        ) : (
          <Link
            href="/dashboard/agents?tab=yours"
            data-action="agents.back"
            className="underline underline-offset-2 hover:text-foreground"
          >
            {tDetail('backToAgents')}
          </Link>
        )}
      </p>
    );
  }

  const a = state.agent;
  const can = a.can;
  const live = liveRunOf(a);
  const liveRun = a.recentRuns.find(
    (run) => (run.status === 'running' || run.status === 'needs_you') && run.chatId,
  );
  const busy = actions.isBusy(a.id);
  const press = (button: AgentButton) => () => void actions.act(a, button);
  const spinner = (button: AgentButton) =>
    actions.isBusy(a.id, button) ? (
      <Loader2 aria-hidden className="animate-spin motion-reduce:animate-none" />
    ) : null;
  // The state button in the mockup's Pause slot: what its state allows next.
  const stateButton: AgentButton | null =
    a.status === 'draft' && can.activate
      ? 'activate'
      : a.status === 'active' && can.pause
        ? 'pause'
        : a.status === 'paused' && can.resume
          ? 'resume'
          : a.status === 'archived' && can.restore
            ? 'restore'
            : null;
  const more: AgentButton[] = [
    ...(can.duplicate ? (['duplicate'] as const) : []),
    ...(can.takeOver ? (['take-over'] as const) : []),
    ...(can.archive ? (['archive'] as const) : []),
    // Only an archived agent can be deleted (§G); it asks first.
    ...(can.delete ? (['delete'] as const) : []),
  ];
  const settings = a.settings;
  const shownRuns = runs === 'loading' || runs === null ? [] : runs;
  const filtered = shownRuns.filter((run) => runMatches(run, filter));
  const period = a.usagePeriod;
  const scope = settings?.scope;
  // It publishes and sends on its own now (AUTONOMOUS-GO-LIVE §7.2): the switch on, the permission valid.
  const goLiveLimit =
    a.goLive?.switch === 'on' && a.goLive.permission?.on ? a.goLive.permission.dailyLimit : null;
  const metered = a.usagePeriod !== null;
  // An AEO Operator: its agents and how many a day, in place of connections, model and Can call.
  const operatorSettings = a.operator ? (settings?.operator ?? null) : null;
  const operatorAgentsLine = operatorSettings
    ? [
        operatorSettings.allowed === null
          ? tOperator('agentsAll')
          : tOperator('agentsPicked', { count: operatorSettings.allowed.length }),
        ...(operatorSettings.includeWorkspace ? [tOperator('agentsWorkspace')] : []),
      ].join(' · ')
    : null;

  return (
    <div className="max-w-[1100px]">
      {actions.denial && <AgentDenial denial={actions.denial} onClose={actions.clearDenial} />}
      <RunNowDialog
        ask={actions.runAsk}
        onConfirm={actions.confirmRun}
        onCancel={actions.cancelRun}
      />

      <Link
        href="/dashboard/agents?tab=yours"
        data-action="agents.back"
        className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft aria-hidden className="size-3.5" />
        {tDetail('backToAgents')}
      </Link>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <AgentAvatar
          tone="muted"
          decorative
          state={live === 'running' ? 'working' : live === 'needsYou' ? 'waiting' : 'idle'}
        />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[22px] font-bold tracking-[-.4px]" title={a.name}>
            {a.name}
          </h1>
          <StatusLine agent={a} words={words} />
          <p
            data-slot="agent-meta"
            className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground"
          >
            <span className="inline-flex items-center gap-1.5">
              {a.ownerInitials && (
                <span
                  aria-hidden
                  className="flex size-5 items-center justify-center rounded-full bg-muted text-[9.5px] font-semibold text-foreground/70"
                >
                  {a.ownerInitials}
                </span>
              )}
              {tDetail('owner')}:{' '}
              {a.mine ? tDetail('you') : (a.ownerInitials ?? tDetail('ownerNone'))}
            </span>
            <span aria-hidden>·</span>
            <span>{tDetail(`visibility.${a.visibility}`)}</span>
            {a.operator && (
              <>
                <span aria-hidden>·</span>
                <OperatorBadge />
                <span data-slot="agent-daily-budget" className="tabular-nums">
                  {words.dailyBudget(a.maxRunShare)}
                </span>
              </>
            )}
            {period && (
              <>
                <span aria-hidden>·</span>
                <span data-slot="agent-this-period" className="tabular-nums">
                  {tDetail('thisPeriod', { share: percentOf(period.share) })}
                  {a.maxMonthShare !== null &&
                    ` · ${tDetail('monthCap', { cap: percentOf(a.maxMonthShare) })}`}
                </span>
              </>
            )}
          </p>
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {stateButton && (
            <Button
              variant="outline"
              data-action={`agent.${stateButton}`}
              disabled={busy}
              onClick={press(stateButton)}
            >
              {spinner(stateButton)}
              {t(`actions.${stateButton}`)}
            </Button>
          )}
          {liveRun && (
            <Link
              href={`/dashboard/chat/${liveRun.chatId}`}
              data-action="agent.openRun"
              className={buttonVariants({ variant: 'outline' })}
            >
              {t('actions.openRun')}
            </Link>
          )}
          {can.edit && (
            <Link
              href={`/dashboard/agents/${a.id}/edit`}
              data-action="agent.edit"
              className={buttonVariants({ variant: 'outline' })}
            >
              {t('actions.edit')}
            </Link>
          )}
          {can.run && (
            <Button data-action="agent.runNow" disabled={busy} onClick={press('run')}>
              {spinner('run')}
              {t('actions.runNow')}
            </Button>
          )}
          {more.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                data-action="agent.more"
                aria-label={t('actions.more')}
                disabled={busy}
                className={buttonVariants({ variant: 'ghost', size: 'icon' })}
              >
                <span aria-hidden>⋯</span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                {more.map((button) => (
                  <DropdownMenuItem
                    key={button}
                    data-action={`agent.${button === 'take-over' ? 'takeOver' : button}`}
                    onClick={button === 'delete' ? () => setConfirmDelete(true) : press(button)}
                    className={cn(
                      'text-[13px]',
                      (button === 'archive' || button === 'delete') && 'text-destructive',
                    )}
                  >
                    {t(`actions.${button === 'take-over' ? 'takeOver' : button}`)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {can.delete && (
        <Dialog open={confirmDelete} onOpenChange={(open) => !busy && setConfirmDelete(open)}>
          <DialogContent data-slot="agent-delete-dialog">
            <DialogHeader>
              <DialogTitle>{t('deleteDialog.title')}</DialogTitle>
              <DialogDescription>{t('deleteDialog.body', { name: a.name })}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                variant="outline"
                data-action="agent.deleteCancel"
                disabled={busy}
                onClick={() => setConfirmDelete(false)}
              >
                {t('deleteDialog.cancel')}
              </Button>
              <Button
                variant="destructive"
                data-action="agent.deleteConfirm"
                disabled={busy}
                // Refused, the dialog closes so the answer (a card or its words) shows.
                onClick={() => void actions.act(a, 'delete').then(() => setConfirmDelete(false))}
              >
                {spinner('delete')}
                {t('deleteDialog.confirm')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      <div
        data-slot="agent-fields"
        className="grid grid-cols-4 overflow-hidden rounded-[14px] border bg-card shadow-[0_1px_2px_rgba(10,10,10,.04)] max-[900px]:grid-cols-2"
      >
        {(
          [
            [
              'skills',
              (settings?.skills ?? a.skills).map((skill) => (
                <span key={skill} className={CHIP}>
                  <code className="font-mono">/{skill}</code>
                </span>
              )),
            ],
            [
              'mode',
              <>
                {a.mode && <span className={CHIP}>{t(`modes.${a.mode}`)}</span>}
                {goLiveLimit !== null && <GoLiveBadge limit={goLiveLimit} />}
              </>,
            ],
            operatorSettings
              ? [
                  'agents',
                  <span key="agents" data-slot="operator-agents" className="text-[12.5px]">
                    {operatorAgentsLine}
                  </span>,
                ]
              : [
                  'connections',
                  settings && settings.connections.length > 0 ? (
                    settings.connections.map((c) => (
                      <span
                        key={c.key}
                        className={CHIP}
                        title={t(c.required ? 'connections.required' : 'connections.optional')}
                      >
                        {words.connection(c.key)}
                        <em className="text-[10.5px] text-muted-foreground not-italic">
                          {t(c.required ? 'connections.required' : 'connections.optional')}
                        </em>
                      </span>
                    ))
                  ) : (
                    <span className="text-[12.5px] text-muted-foreground">
                      {t('connections.none')}
                    </span>
                  ),
                ],
            operatorSettings
              ? [
                  'maxRuns',
                  <span key="maxRuns" data-slot="operator-max-runs" className="text-[12.5px]">
                    {tOperator('maxRunsValue', { count: operatorSettings.maxRuns })}
                  </span>,
                ]
              : [
                  'model',
                  <>
                    <span className={CHIP}>{words.model(settings?.model)}</span>
                    <span className="text-[11.5px] text-muted-foreground">
                      {period && period.ownKeyShare > 0 ? t('model.ownKey') : t('model.limit')}
                    </span>
                  </>,
                ],
          ] as [string, ReactNode][]
        ).map(([field, value], i) => (
          <div
            key={field}
            data-field={field}
            className={cn(
              'min-w-0 px-3.5 py-3',
              i > 0 && 'border-s',
              i === 2 && 'max-[900px]:border-s-0 max-[900px]:border-t',
              i === 3 && 'max-[900px]:border-t',
            )}
          >
            <small className="mb-1.5 block text-[11px] tracking-[.3px] text-muted-foreground/80 uppercase">
              {tDetail(`fields.${field}`)}
            </small>
            <div className="flex flex-wrap items-center gap-1 text-[13px]">{value}</div>
          </div>
        ))}
      </div>

      <div className="mt-1 grid items-start gap-4 min-[1000px]:grid-cols-[minmax(0,1fr)_288px]">
        <div className="min-w-0">
          {a.operatorDay && (
            <>
              <OperatorToday
                view={a.operatorDay}
                daily={a.maxRunShare}
                metered={metered}
                nextRun={a.status === 'active' ? words.nextRun(a.triggers).line : t('line.draft')}
                words={words}
              />
              <OperatorHistory view={a.operatorDay} metered={metered} />
            </>
          )}
          <div className="mt-[22px] mb-2.5 flex items-center gap-2">
            <h2 className="text-[15px] font-semibold">{tDetail('triggers')}</h2>
            <span className="rounded-md bg-muted px-1.5 text-[11.5px] font-medium text-foreground/70 tabular-nums">
              {a.triggers.length}
            </span>
          </div>
          <div
            data-slot="agent-triggers"
            className="overflow-hidden rounded-[14px] border bg-card shadow-[0_1px_2px_rgba(10,10,10,.04)]"
          >
            {a.triggers.length === 0 && (
              <p className="px-3.5 py-3 text-[13px] text-muted-foreground">
                {tDetail('triggersEmpty')}
              </p>
            )}
            {a.triggers.map((trigger, i) => {
              // A schedule's times on its own clock, named (its rule reads that clock).
              const zone = triggerZone(trigger);
              const title = words.trigger(trigger);
              const detail = !trigger.enabled
                ? t('trigger.off')
                : a.status !== 'active'
                  ? t('trigger.notFiring', { status: a.status })
                  : trigger.kind === 'schedule'
                    ? trigger.nextFireAt
                      ? `${t('line.nextRun', { when: words.when(trigger.nextFireAt, zone) })}${
                          zone ? ` · ${t('trigger.timeZone', { zone })}` : ''
                        }`
                      : t('trigger.onceDone')
                    : t(`trigger.firesWhen.${trigger.kind}`);
              const state = tDetail('triggerState', {
                trigger: title,
                state: trigger.enabled ? 'on' : 'off',
              });
              return (
                <div
                  key={i}
                  data-slot="agent-trigger"
                  data-kind={trigger.kind}
                  className={cn(
                    'grid grid-cols-[118px_minmax(0,1fr)_30px] items-center gap-3 px-3.5 py-[11px] text-[13px]',
                    i > 0 && 'border-t',
                    !trigger.enabled && 'text-muted-foreground',
                  )}
                >
                  <span className="text-xs text-muted-foreground">
                    {t(`trigger.types.${trigger.kind}`)}
                  </span>
                  <div className="min-w-0">
                    <b className="block truncate font-medium">{title}</b>
                    <em className={cn(EM, 'text-xs')}>
                      {detail}
                      {trigger.lastFiredAt &&
                        ` · ${t('trigger.lastFired', { when: words.when(trigger.lastFiredAt, zone) })}`}
                    </em>
                  </div>
                  {/* Its state; switching a trigger is in the agent's settings (W2-15). */}
                  <span
                    role="img"
                    aria-label={state}
                    title={state}
                    className={cn(
                      'relative inline-block h-[18px] w-[30px] rounded-full',
                      trigger.enabled ? 'bg-foreground' : 'bg-foreground/20',
                    )}
                  >
                    <span
                      className={cn(
                        'absolute top-0.5 size-3.5 rounded-full bg-background',
                        trigger.enabled ? 'start-[14px]' : 'start-0.5',
                      )}
                    />
                  </span>
                </div>
              );
            })}
          </div>

          <AgentImpactCard id={a.id} />

          <div className="mt-[22px] mb-2.5 flex flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-semibold">{tDetail('runs.title')}</h2>
            {Array.isArray(runs) && (
              <span className="rounded-md bg-muted px-1.5 text-[11.5px] font-medium text-foreground/70 tabular-nums">
                {runs.length}
              </span>
            )}
            <div
              role="group"
              aria-label={tDetail('runs.filtersLabel')}
              className="ms-auto inline-flex gap-px rounded-[9px] border bg-muted/60 p-0.5"
            >
              {RUN_FILTERS.map((f) => (
                <button
                  key={f}
                  type="button"
                  data-action="agent.filterRuns"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                  className={cn(
                    'rounded-[7px] px-2.5 py-[3px] text-xs whitespace-nowrap text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
                    filter === f && 'bg-background font-medium text-foreground shadow-sm',
                  )}
                >
                  {tDetail(`runs.filters.${f}`)}
                </button>
              ))}
            </div>
          </div>
          <div
            id="runs"
            data-slot="agent-runs"
            className="overflow-hidden rounded-[14px] border bg-card shadow-[0_1px_2px_rgba(10,10,10,.04)]"
          >
            <div role="table" aria-label={tDetail('runs.title')}>
              <div
                role="row"
                className={cn(
                  RUN_COLS,
                  'bg-muted/50 py-2 text-[11px] tracking-[.3px] text-muted-foreground uppercase',
                )}
              >
                <span role="columnheader">{tDetail('runs.columns.started')}</span>
                <span role="columnheader">{tDetail('runs.columns.trigger')}</span>
                <span role="columnheader">{tDetail('runs.columns.result')}</span>
                <span role="columnheader" className={HIDE_NARROW}>
                  {tDetail('runs.columns.outcome')}
                </span>
                <span role="columnheader">{tDetail('runs.columns.aiUse')}</span>
              </div>
              {Array.isArray(runs) &&
                filtered.map((run, i) => (
                  <RunRow key={`${run.queuedAt}-${i}`} run={run} words={words} metered={metered} />
                ))}
            </div>
            {runs === 'loading' && (
              <div aria-hidden className="flex flex-col gap-2 border-t p-3.5">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-9 w-full" />
                ))}
              </div>
            )}
            {runs === null && (
              <p
                role="alert"
                data-slot="agent-runs-error"
                className="border-t px-3.5 py-6 text-center text-[13px] text-muted-foreground"
              >
                {tDetail('runs.loadFailed')}{' '}
                <button
                  type="button"
                  data-action="agent.retryRuns"
                  onClick={() => {
                    setRuns('loading');
                    void reloadRuns();
                  }}
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  {tDetail('retry')}
                </button>
              </p>
            )}
            {Array.isArray(runs) && filtered.length === 0 && (
              <p className="border-t px-3.5 py-6 text-center text-[13px] text-muted-foreground">
                {runs.length === 0 ? tDetail('runs.empty') : tDetail('runs.emptyFiltered')}
              </p>
            )}
          </div>
        </div>

        <aside className="min-w-0 min-[1000px]:mt-[22px]">
          <SideCard title={tDetail('side.access')}>
            <Row label={tDetail('side.owner')} slot="owner">
              {a.mine ? tDetail('you') : (a.ownerInitials ?? tDetail('ownerNone'))}
            </Row>
            <Row label={tDetail('side.shared')} slot="visibility">
              {tDetail(`visibility.${a.visibility}`)}
            </Row>
            <Row label={tDetail('side.runsAs')}>{tDetail('side.runsAsValue')}</Row>
            <Row label={tDetail('side.approvals')}>{tDetail('side.approvalsValue')}</Row>
            {operatorSettings ? (
              <Row label={tOperator('agentsLabel')} slot="operatorAgents">
                {operatorAgentsLine}
              </Row>
            ) : (
              <Row label={tCalls('canCall.label')} slot="canCall">
                {(a.settings?.canCall ?? []).length > 0
                  ? (a.settings?.canCall ?? [])
                      .map(
                        (id) =>
                          a.canCall?.options.find((o) => o.id === id)?.name ??
                          tCalls('canCall.hidden'),
                      )
                      .join(', ')
                  : tCalls('canCall.none')}
              </Row>
            )}
          </SideCard>

          {a.goLive && (a.goLive.permission || a.goLive.recent.length > 0) && (
            <GoLiveCard goLive={a.goLive} when={(at) => words.when(at)} />
          )}

          <SideCard title={tDetail('side.scope')}>
            <Row label={tDetail('side.brands')} slot="brands">
              {scope?.all_brands
                ? t('scope.all')
                : a.brands.length > 0
                  ? a.brands.map((b) => b.name).join(', ')
                  : t('scope.none')}
            </Row>
            {!operatorSettings && (
              <Row label={tDetail('side.engines')} slot="engines">
                {scope?.engines && scope.engines.length > 0
                  ? scope.engines.map(engineName).join(', ')
                  : tDetail('side.enginesAll')}
              </Row>
            )}
            {scope?.topic_ids && scope.topic_ids.length > 0 && (
              <Row label={tDetail('side.topics')}>
                {tDetail('side.topicsValue', { count: scope.topic_ids.length })}
              </Row>
            )}
            {scope?.tags && scope.tags.length > 0 && (
              <Row label={tDetail('side.tags')}>{scope.tags.join(', ')}</Row>
            )}
            {scope?.urls && scope.urls.length > 0 && (
              <Row label={tDetail('side.urls')}>
                {tDetail('side.urlsValue', { count: scope.urls.length })}
              </Row>
            )}
          </SideCard>

          <SideCard title={tDetail('side.aiUse')}>
            <Row
              label={operatorSettings ? tOperator('dailyBudgetLabel') : tDetail('side.perRun')}
              slot="perRun"
            >
              {percentOf(a.maxRunShare)}
            </Row>
            <Row label={tDetail('side.monthCap')} slot="monthCap">
              {a.maxMonthShare !== null ? percentOf(a.maxMonthShare) : tDetail('side.monthCapNone')}
            </Row>
            <Row label={tDetail('side.thisPeriod')} slot="thisPeriod">
              {period ? percentOf(period.share) : tDetail('side.notMetered')}
            </Row>
            <Row label={tDetail('side.days30')} slot="days30">
              {a.usage30d
                ? tDetail('side.days30Value', {
                    share: percentOf(a.usage30d.share),
                    runs: a.usage30d.runs,
                  })
                : tDetail('side.notMetered')}
            </Row>
            <dd className="col-span-2 m-0 text-[11.5px] text-muted-foreground">
              {tDetail('side.aiUseNote')}
            </dd>
          </SideCard>
        </aside>
      </div>
    </div>
  );
}
