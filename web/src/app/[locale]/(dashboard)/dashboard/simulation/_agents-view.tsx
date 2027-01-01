'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useUserRole } from '@/hooks/use-user-role';
import { getAgentRun, getAgentSetup } from '@/lib/actions/simulation-agents';
import { isClosed } from '@/lib/simulation/access';
import type { AgentRun, AgentSetup } from '@/lib/simulation/agents';
import { isUsedUp } from '@/lib/simulation/allowance';
import { useBrandStore } from '@/stores/use-brand-store';
import { AgentRunCard } from './_agents-run-card';
import { AgentSetupForm } from './_agents-setup';
import { ClosedView, UsedUpCard } from './_closed';

/** How often a run under way is looked at. */
const POLL_MS = 4000;

interface Loaded {
  brandId: string;
  /** Null for who can't set it up. */
  setup: AgentSetup | null;
  run: AgentRun | null;
  failure: string | null;
}

const isLive = (run: AgentRun | null | undefined) =>
  run?.status === 'waiting' || run?.status === 'running';

/** The AI agents' side: their set-up, and the run under way. */
export function AgentsView({ switcher }: { switcher: ReactNode }) {
  const t = useTranslations('simulation');
  const brandId = useBrandStore((s) => s.activeBrandId);
  const { canManage } = useUserRole();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!brandId) return;
    let current = true;
    const read = async (): Promise<Omit<Loaded, 'brandId'>> => {
      if (!canManage) return { setup: null, run: await getAgentRun(brandId), failure: null };
      const got = await getAgentSetup(brandId);
      return got.ok
        ? { setup: got.setup, run: got.setup.run, failure: null }
        : { setup: null, run: null, failure: got.failure };
    };
    read()
      .catch(() => ({ setup: null, run: null, failure: 'failed' }))
      .then((got) => {
        if (current) setLoaded({ brandId, ...got });
      });
    return () => {
      current = false;
    };
  }, [brandId, canManage, attempt]);

  const setRun = useCallback(
    (forBrand: string, run: AgentRun) =>
      setLoaded((was) => (was?.brandId === forBrand ? { ...was, run } : was)),
    [],
  );

  // Another brand's answer is not this one's.
  const shown = loaded?.brandId === brandId ? loaded : null;
  const live = isLive(shown?.run);
  useEffect(() => {
    if (!live || !brandId) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    // One look at a time: the next waits for the one before it.
    const look = () => {
      timer = setTimeout(async () => {
        // A look that failed changes nothing: the next one may answer.
        const run = await getAgentRun(brandId).catch(() => null);
        if (!current) return;
        if (run) setRun(brandId, run);
        // It ended: what is left and what was done is read again.
        if (run && !isLive(run)) setAttempt((n) => n + 1);
        else look();
      }, POLL_MS);
    };
    look();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [live, brandId, setRun]);

  if (shown?.failure && isClosed(shown.failure)) return <ClosedView why={shown.failure} />;
  const setup = shown?.setup ?? null;
  const usedUp = !live && isUsedUp(setup?.allowance);

  return (
    <div className="space-y-6">
      <HeaderWithAiUsage>
        <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('aiAgents.subtitle')}</p>
      </HeaderWithAiUsage>
      {switcher}
      <div className="max-w-3xl space-y-4">
        {!shown ? (
          <Skeleton className="h-96 w-full rounded-xl" />
        ) : shown.failure ? (
          <div
            role="alert"
            className="space-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10"
          >
            <p>{t('loadFailed')}</p>
            <Button
              variant="outline"
              onClick={() => {
                setLoaded(null);
                setAttempt((n) => n + 1);
              }}
            >
              {t('retry')}
            </Button>
          </div>
        ) : (
          <>
            {shown.run && <AgentRunCard run={shown.run} />}
            {usedUp && <UsedUpCard brandId={shown.brandId} limit={setup!.allowance!.limit} />}
            {!canManage && !live && (
              <p className="text-sm text-muted-foreground">{t('managersOnly')}</p>
            )}
            {setup && !live && !usedUp && (
              <AgentSetupForm
                // A new one after each run: what was done is no longer picked.
                key={`${shown.brandId}:${shown.run?.id}:${shown.run?.status}`}
                brandId={shown.brandId}
                setup={setup}
                onStarted={(runId, tasks) =>
                  setRun(shown.brandId, {
                    id: runId,
                    status: 'waiting',
                    error: null,
                    tasks_total: tasks,
                    tasks_done: 0,
                    finished_at: null,
                  })
                }
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
