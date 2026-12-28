import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useServerErrorText } from '@/hooks/use-server-error';
import { toast } from 'sonner';
import { useRouter } from '@/i18n/navigation';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import type { AgentDetail } from '@/lib/chat/agents';
import type { ChatDenialCard } from '@/lib/chat/events';
import { nextRunOf } from '@/lib/chat/agent-view';
import {
  changeAgent,
  deleteAgent,
  duplicateAgent,
  runAgentNow,
  type AgentChange,
  type AgentRefused,
} from './agent-requests';
import type { AgentWords } from './agent-words';
import type { RunAsk } from './run-now-dialog';

/** An agent's runs: the Runs section of its page. */
export const agentRunsHref = (id: string) => `/dashboard/agents/${id}#runs`;

/** What a button does to an agent. */
export type AgentButton = AgentChange | 'run' | 'duplicate' | 'delete';

const CHANGE_TOAST: Record<Exclude<AgentChange, 'activate'>, string> = {
  pause: 'toast.paused',
  resume: 'toast.resumed',
  archive: 'toast.archived',
  restore: 'toast.restored',
  'take-over': 'toast.tookOver',
};

/** What the read-only workspace's upgrade dialog names: the server's words for the ask. */
const ASKED: Record<AgentButton, string> = {
  activate: 'activate',
  pause: 'pause',
  resume: 'resume',
  archive: 'archive',
  restore: 'restore',
  'take-over': 'takeOver',
  run: 'run',
  duplicate: 'duplicate',
  delete: 'delete',
};

/**
 * The agents' buttons (CHAT-21 §B item 7, §C item 9, §G), Delete
 * included (an archived agent's, once confirmed): one call each,
 * a toast when it's done, and when the server refuses, its answer —
 * the out-of-permission card (CHAT-20 §4c) for a role, the plan or a
 * Settings › Chat switch, the upgrade dialog for a read-only workspace,
 * or its words in a toast. A read-only workspace gets the dialog before
 * anything is sent. One button at a time per agent. Run now asks first
 * (UX-03, RunNowDialog: `runAsk`, `confirmRun`, `cancelRun`), and its toast
 * links to the agent's runs.
 */
export function useAgentActions(
  words: AgentWords,
  handlers: {
    /** The agent's detail after a change of state, and the button that made it. */
    onChanged?: (agent: AgentDetail, button: AgentChange) => void;
    /** Runs were queued. */
    onRan?: (agentId: string) => void;
    /** The copy, a draft. */
    onDuplicated?: (copy: AgentDetail) => void;
    /** It was deleted (archived ones only): its runs and files stay. */
    onDeleted?: (agentId: string) => void;
  } = {},
) {
  const t = useTranslations('chatAgents');
  const serverError = useServerErrorText();
  const { isLocked, openUpgrade } = useUpgradeGate();
  const [busy, setBusy] = useState<{ id: string; button: AgentButton } | null>(null);
  const [denial, setDenial] = useState<ChatDenialCard | null>(null);
  // Run now's question, open for this agent.
  const [runAsk, setRunAsk] = useState<RunAsk | null>(null);
  const router = useRouter();
  const { onChanged, onRan, onDuplicated, onDeleted } = handlers;

  const refused = useCallback(
    (button: AgentButton, answer: AgentRefused) => {
      if (answer.denial) setDenial(answer.denial);
      else if (answer.failure === 'subscription') openUpgrade(t(`asked.${ASKED[button]}`));
      else toast.error(serverError(answer, answer.message ?? t('toast.failed')));
    },
    [openUpgrade, t, serverError],
  );

  const act = useCallback(
    async (agent: RunAsk, button: AgentButton, options: { confirmed?: boolean } = {}) => {
      if (busy) return;
      setDenial(null);
      if (isLocked) {
        openUpgrade(t(`asked.${ASKED[button]}`));
        return;
      }
      // Run now queues runs and spends AI usage: it asks first.
      if (button === 'run' && !options.confirmed) {
        setRunAsk(agent);
        return;
      }
      setBusy({ id: agent.id, button });
      try {
        if (button === 'run') {
          const answer = await runAgentNow(agent.id, agent.onBrand?.id);
          if (!answer.ok) return refused(button, answer);
          const fresh = answer.runs.filter((run) => !run.repeated);
          // The way to the runs it queued: the agent's Runs.
          const openRuns = {
            label: t('toast.openRuns'),
            onClick: () => router.push(agentRunsHref(agent.id)),
          };
          if (fresh.length === 0) toast(t('toast.ranAgain'), { action: openRuns });
          else {
            toast(t('toast.ran', { count: fresh.length, brand: fresh[0].brand }), {
              action: openRuns,
            });
          }
          onRan?.(agent.id);
          return;
        }
        if (button === 'duplicate') {
          const answer = await duplicateAgent(agent.id);
          if (!answer.ok) return refused(button, answer);
          toast(t('toast.duplicated', { name: answer.agent.name }));
          onDuplicated?.(answer.agent);
          return;
        }
        if (button === 'delete') {
          const answer = await deleteAgent(agent.id);
          if (!answer.ok) return refused(button, answer);
          toast(t('toast.deleted', { name: agent.name }));
          onDeleted?.(agent.id);
          return;
        }
        const answer = await changeAgent(agent.id, button);
        if (!answer.ok) return refused(button, answer);
        if (button === 'activate') {
          const next = nextRunOf(answer.agent.triggers);
          toast(
            next.kind === 'at'
              ? t('toast.activated', { when: words.when(next.at, next.zone) })
              : next.kind === 'event'
                ? t('toast.activatedEvent')
                : t('toast.activatedManual'),
          );
        } else {
          toast(t(CHANGE_TOAST[button], { name: answer.agent.name }));
        }
        onChanged?.(answer.agent, button);
      } finally {
        setBusy(null);
      }
    },
    [
      busy,
      isLocked,
      openUpgrade,
      refused,
      t,
      words,
      router,
      onChanged,
      onRan,
      onDuplicated,
      onDeleted,
    ],
  );

  const confirmRun = useCallback(() => {
    const asked = runAsk;
    setRunAsk(null);
    if (asked) void act(asked, 'run', { confirmed: true });
  }, [runAsk, act]);

  const isBusy = (id: string, button?: AgentButton) =>
    !!busy && busy.id === id && (!button || busy.button === button);

  return {
    act,
    isBusy,
    denial,
    clearDenial: () => setDenial(null),
    runAsk,
    confirmRun,
    cancelRun: () => setRunAsk(null),
  };
}
