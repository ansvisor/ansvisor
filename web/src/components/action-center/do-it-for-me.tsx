'use client';

import { lazy, Suspense, useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, WandSparkles } from 'lucide-react';
import { doItForMe, readDoIt, type AgentRefused } from '@/components/chat/agents/agent-requests';
import type { RunAsk } from '@/components/chat/agents/run-now-dialog';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useServerErrorText } from '@/hooks/use-server-error';
import type { ActionItem } from '@/lib/actions/action-center';
import { actionCodeNo } from '@/lib/action-center/action-ref';
import { doItPresetId } from '@/lib/action-center/do-it-for-me';
import type { DoItPlan } from '@/lib/chat/agent-do-it';
import type { ChatDenialCard } from '@/lib/chat/events';
import { announceActionRun } from './action-runs-section';
import { useCanRunAgent } from './run-agent-button';
import { useShowChat } from './use-show-chat';

/**
 * Do it for me (growth plan item 18), in the drawer's top row beside its ⋯
 * menu: one click on an action whose type has a ready-made agent
 * (action-center/do-it-for-me.ts) asks Run now's question (UX-03) — that
 * agent, set up first from its template as a draft when the brand has none,
 * and its estimate of the AI usage — and one confirm runs it on the action,
 * as Run agent's picker does. Then its chat opens beside the action, or the
 * toast says it waits its turn, and the drawer's Agent runs list shows it.
 * Who sees it is Run agent's rule (useCanRunAgent); a read-only workspace
 * gets the upgrade dialog, as Run agent's. An action with no ready-made
 * agent shows no button: Run agent's picker in the ⋯ menu stays its way,
 * and opens (`onNoFit`) when the server finds none. Its question's code
 * loads on the first click, not with every Action Center page.
 */

const RunNowDialog = lazy(() =>
  import('@/components/chat/agents/run-now-dialog').then((module) => ({
    default: module.RunNowDialog,
  })),
);
const AgentDenial = lazy(() =>
  import('@/components/chat/agents/agent-parts').then((module) => ({
    default: module.AgentDenial,
  })),
);

/** A run's states once it ended (chat_agent_runs.status). */
const ENDED = ['stopped', 'failed', 'skipped'];

type DoItAction = Pick<ActionItem, 'id' | 'actionNo' | 'brandNo' | 'status' | 'kind' | 'category'>;

interface DoItProps {
  action: DoItAction;
  /** The action's title as the page names it. */
  title: string;
  /** Opens Run agent's picker: no ready-made agent fits after all. */
  onNoFit: () => void;
}

export function DoItForMeButton(props: DoItProps) {
  const canRun = useCanRunAgent(props.action);
  if (!canRun || doItPresetId(props.action) === null) return null;
  return <DoItForMe {...props} />;
}

function DoItForMe({ action, title, onNoFit }: DoItProps) {
  const t = useTranslations('actionCenter.actionsPage.doItForMe');
  const tRun = useTranslations('actionCenter.actionsPage.runAgent');
  const tPresets = useTranslations('chatAgents.presets');
  const tActions = useTranslations('readOnly.actions');
  const serverError = useServerErrorText();
  const { isLocked, openUpgrade } = useUpgradeGate();
  const showChat = useShowChat();
  // Its question's code, loaded on the first click while the agent is read.
  const [asked, setAsked] = useState(false);
  const [reading, setReading] = useState(false);
  const [plan, setPlan] = useState<DoItPlan | null>(null);
  const [starting, setStarting] = useState(false);
  const [denial, setDenial] = useState<ChatDenialCard | null>(null);
  const no = actionCodeNo(action);

  /** The ready-made agent's name in the person's language. */
  const presetName = useCallback(
    (preset: string) => (tPresets.has(`${preset}.name`) ? tPresets(`${preset}.name`) : preset),
    [tPresets],
  );

  const refused = useCallback(
    (answer: AgentRefused) => {
      setPlan(null);
      if (answer.failure === 'subscription') openUpgrade(tActions('runAgentOnAction'));
      else if (answer.code === 'no_agent_fits') onNoFit();
      else if (answer.denial) setDenial(answer.denial);
      else toast.error(serverError(answer, answer.message ?? t('failed')));
    },
    [onNoFit, openUpgrade, serverError, t, tActions],
  );

  const ask = async () => {
    if (reading || starting) return;
    // The plan gate first, as Run agent's: nothing is read for a read-only workspace.
    if (isLocked) {
      openUpgrade(tActions('runAgentOnAction'));
      return;
    }
    setAsked(true);
    setReading(true);
    try {
      const answer = await readDoIt(action.id);
      if (!answer.ok) return refused(answer);
      if (!answer.plan) return onNoFit();
      setPlan(answer.plan);
    } finally {
      setReading(false);
    }
  };

  const confirm = async () => {
    if (!plan || starting) return;
    setStarting(true);
    try {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const answer = await doItForMe(action.id, presetName(plan.preset), timezone);
      if (!answer.ok) return refused(answer);
      setPlan(null);
      announceActionRun(action.id);
      const run = answer.runs[0];
      const words = { agent: answer.agent.name, no };
      // An agent set up now says so, and where to turn it on.
      const setUp = answer.agent.created
        ? { description: t('toast.setUp', { agent: answer.agent.name }) }
        : null;
      const say = (text: string) => (setUp ? toast(text, setUp) : toast(text));
      // Ended before it started (the action closed meanwhile): say why, not "queued".
      if (run && ENDED.includes(run.status)) {
        const why = tRun('toast.didntStart', { reason: answer.stopReason ?? 'other' });
        if (setUp) toast.error(why, setUp);
        else toast.error(why);
      } else if (answer.chatId) {
        say(run?.repeated ? tRun('toast.repeated') : tRun('toast.started', words));
        showChat(answer.chatId);
      } else if (run?.coalesced) {
        say(tRun('toast.coalesced', words));
      } else if (run?.repeated) {
        say(tRun('toast.repeated'));
      } else {
        say(tRun('toast.queued', words));
      }
    } finally {
      setStarting(false);
    }
  };

  const name = plan ? (plan.agent?.name ?? presetName(plan.preset)) : '';
  const runAsk: RunAsk | null = plan
    ? {
        id: plan.agent?.id ?? plan.preset,
        name,
        maxRunShare: plan.ask.maxRunShare,
        usage30d: plan.ask.usage30d,
        ...(plan.ask.keyProvider !== undefined ? { keyProvider: plan.ask.keyProvider } : {}),
      }
    : null;

  return (
    <>
      <Button
        type="button"
        size="sm"
        data-action="actionCenter.doItForMe"
        aria-label={t('buttonLabel', { title })}
        title={t('hint')}
        aria-busy={reading || undefined}
        disabled={reading || starting}
        onClick={() => void ask()}
        // The size of the drawer's top row: its ⋯ menu beside it.
        className="h-7 gap-1.5 text-xs"
      >
        {reading ? (
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
        ) : (
          <WandSparkles className="h-3 w-3" aria-hidden />
        )}
        {t('button')}
      </Button>
      {asked && (
        <Suspense fallback={null}>
          <RunNowDialog
            ask={runAsk}
            busy={starting}
            title={t('title', { no })}
            confirmLabel={t('confirm')}
            confirmAction="actionCenter.doItForMe.confirm"
            estimateTip={t('estimateTip')}
            onConfirm={() => void confirm()}
            onCancel={() => setPlan(null)}
          >
            {plan && (
              <p data-slot="do-it-agent" className="text-sm">
                {plan.agent
                  ? t('runs', { agent: name })
                  : t('setUp', { agent: name, brand: plan.brand })}
              </p>
            )}
          </RunNowDialog>
          <Dialog open={denial !== null} onOpenChange={(open) => !open && setDenial(null)}>
            <DialogContent showCloseButton={false}>
              <DialogTitle className="sr-only">{t('button')}</DialogTitle>
              {denial && <AgentDenial denial={denial} onClose={() => setDenial(null)} />}
            </DialogContent>
          </Dialog>
        </Suspense>
      )}
    </>
  );
}
