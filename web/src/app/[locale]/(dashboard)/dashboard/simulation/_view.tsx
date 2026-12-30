'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useUserRole } from '@/hooks/use-user-role';
import { getSimulationRun, getSimulationSetup, type SetupRead } from '@/lib/actions/simulation';
import { isLive, type SimulationRun } from '@/lib/simulation/setup';
import { useBrandStore } from '@/stores/use-brand-store';
import { RunCard } from './_run-card';
import { SetupForm } from './_setup-form';

/** How often a run under way is looked at. */
const POLL_MS = 4000;

interface Loaded {
  brandId: string;
  setup: SetupRead | null;
  run: SimulationRun | null;
  failed: boolean;
}

/**
 * Customer simulation's page: the set-up in three steps, and the run under
 * way. Admins and managers set it up; everyone sees how the run stands.
 */
export function SimulationView() {
  const t = useTranslations('simulation');
  const brandId = useBrandStore((s) => s.activeBrandId);
  const { canManage } = useUserRole();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!brandId) return;
    let current = true;
    Promise.all([canManage ? getSimulationSetup(brandId) : null, getSimulationRun(brandId)]).then(
      ([setup, run]) => {
        if (current) setLoaded({ brandId, setup, run, failed: setup?.ok === false });
      },
      () => {
        if (current) setLoaded({ brandId, setup: null, run: null, failed: true });
      },
    );
    return () => {
      current = false;
    };
  }, [brandId, canManage, attempt]);

  const setRun = useCallback(
    (forBrand: string, run: SimulationRun | null) =>
      setLoaded((was) => (was?.brandId === forBrand ? { ...was, run } : was)),
    [],
  );

  // Another brand's answer is not this one's.
  const shown = loaded?.brandId === brandId ? loaded : null;
  const live = isLive(shown?.run ?? null);
  useEffect(() => {
    if (!live || !brandId) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    // One look at a time: the next waits for the one before it.
    const look = () => {
      timer = setTimeout(async () => {
        const run = await getSimulationRun(brandId).catch(() => null);
        if (!current) return;
        // A look that failed changes nothing: the next one may answer.
        if (run) setRun(brandId, run);
        look();
      }, POLL_MS);
    };
    look();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [live, brandId, setRun]);

  return (
    <div className="space-y-6">
      <HeaderWithAiUsage>
        <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
      </HeaderWithAiUsage>
      <div className="max-w-3xl space-y-4">
        {!shown ? (
          <Skeleton className="h-96 w-full rounded-xl" />
        ) : shown.failed ? (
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
            {shown.run && <RunCard run={shown.run} />}
            {!canManage && !live && (
              <p className="text-sm text-muted-foreground">{t('managersOnly')}</p>
            )}
            {shown.setup?.ok && !live && (
              <SetupForm
                key={shown.brandId}
                brandId={shown.brandId}
                setup={shown.setup.setup}
                onStarted={(runId, choice) => {
                  setLoaded(
                    (was) =>
                      was && {
                        ...was,
                        setup: was.setup?.ok
                          ? { ok: true, setup: { ...was.setup.setup, chosen: choice } }
                          : was.setup,
                      },
                  );
                  setRun(shown.brandId, {
                    id: runId,
                    status: 'waiting',
                    error: null,
                    answersTotal: 0,
                    answersRead: 0,
                    finishedAt: null,
                  });
                }}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
