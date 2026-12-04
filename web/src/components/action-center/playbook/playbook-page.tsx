'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useBrandStore } from '@/stores/use-brand-store';
import { useUserRole } from '@/hooks/use-user-role';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useHiddenMenuSections } from '@/components/providers/menu-access-provider';
import { AGENTS_SECTION } from '@/lib/action-center/tabs';
import {
  getPlaybook,
  markPlaybookStepOpened,
  skipPlaybookStep,
  startPlaybook,
} from '@/lib/actions/playbooks';
import type { PlaybookPhaseStatus, PlaybookStatus } from '@/lib/playbooks/state';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { ActionCenterHeader } from '../action-center-header';
import { ActionCenterTabs } from '../action-center-tabs';
import { PlaybookStepRow } from './playbook-step';

type Load =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; brandId: string; playbook: PlaybookStatus | null };

/** Scroll to a step or phase and mark it for a moment. */
function goTo(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.animate?.([{ backgroundColor: 'var(--muted)' }, { backgroundColor: 'transparent' }], {
    duration: 1600,
  });
}

/**
 * Action Center › Playbook, the first tab (owner 2026-12-04): the brand's
 * 14-day road map for its site type's goal. The goal card (the option, its
 * goal, steps done and the next step), the four phases, then each phase's
 * steps, worked out from the brand's data (lib/playbooks/state.ts) so none
 * is ticked by hand. Before it starts, the type's first option shows and
 * Start counts the work from today. Every step's buttons open the page that
 * does the work; admins and managers skip a step or bring it back.
 */
export function PlaybookPage() {
  const t = useTranslations('playbooks');
  const tTabs = useTranslations('actionCenter.tabs');
  const brandId = useBrandStore((s) => s.activeBrandId);
  const brandName = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId)?.name);
  const { canManage } = useUserRole();
  const chatAgentic = useChatAgentic();
  const { canUse } = useFeatureGate();
  const hiddenSections = useHiddenMenuSections();
  const agentsOn = chatAgentic && canUse('ai_agent') && !hiddenSections.has(AGENTS_SECTION);

  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    if (!brandId) return;
    let cancelled = false;
    setLoad((prev) =>
      prev.status === 'ready' && prev.brandId === brandId ? prev : { status: 'loading' },
    );
    getPlaybook(brandId)
      .then((playbook) => {
        if (!cancelled) setLoad({ status: 'ready', brandId, playbook });
      })
      .catch((err: unknown) => {
        console.error('[playbook] could not read the playbook:', err);
        if (!cancelled) setLoad({ status: 'failed' });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, version]);

  const playbook = load.status === 'ready' && load.brandId === brandId ? load.playbook : null;

  const write = async (
    run: () => Promise<{ ok: boolean }>,
    done: string | null,
    failed: string,
  ) => {
    setBusy(true);
    try {
      const result = await run();
      if (!result.ok) {
        toast.error(failed);
        return;
      }
      if (done) toast.success(done);
      reload();
    } catch (err) {
      console.error('[playbook] could not save:', err);
      toast.error(failed);
    } finally {
      setBusy(false);
    }
  };

  const start = () =>
    playbook &&
    brandId &&
    void write(
      () => startPlaybook(brandId, playbook.option.key),
      t('page.started'),
      t('page.startFailed'),
    );

  return (
    <div className="space-y-6">
      <ActionCenterHeader page={tTabs('playbook')} subtitle={t('page.subtitle')} />
      <ActionCenterTabs />
      {!brandId ? (
        <p className="text-sm text-muted-foreground">{t('page.noBrand')}</p>
      ) : load.status === 'failed' ? (
        <div className="space-y-3 rounded-xl border bg-card p-5" data-playbook="failed">
          <p className="text-sm text-muted-foreground">{t('page.loadFailed')}</p>
          <Button variant="outline" size="sm" onClick={reload}>
            {t('page.retry')}
          </Button>
        </div>
      ) : load.status === 'loading' || (load.status === 'ready' && load.brandId !== brandId) ? (
        <PlaybookSkeleton />
      ) : !playbook ? (
        <p className="text-sm text-muted-foreground">{t('page.loadFailed')}</p>
      ) : (
        <div className="space-y-4" data-playbook={playbook.option.key}>
          <GoalCard
            playbook={playbook}
            brandName={brandName ?? null}
            canStart={canManage && !playbook.started}
            busy={busy}
            onStart={start}
          />
          <PhaseStrip phases={playbook.phases} />
          {playbook.phases.map((phase, index) => (
            <PhaseSection
              key={phase.phase}
              phase={phase}
              n={index + 1}
              canManage={canManage}
              agentsOn={agentsOn}
              busy={busy}
              onSkip={(step, skipped) =>
                void write(
                  () => skipPlaybookStep(brandId, step, skipped),
                  null,
                  t('page.skipFailed'),
                )
              }
              onOpen={(step) => {
                // Only the day-14 report needs to know it was opened from its step.
                if (!playbook.started || !canManage) return;
                if (step.done.kind !== 'day') return;
                void markPlaybookStepOpened(brandId, step.key).catch(() => {});
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function GoalCard({
  playbook,
  brandName,
  canStart,
  busy,
  onStart,
}: {
  playbook: PlaybookStatus;
  brandName: string | null;
  canStart: boolean;
  busy: boolean;
  onStart: () => void;
}) {
  const t = useTranslations('playbooks');
  const { option, next, complete, total } = playbook;
  const type = t(`types.${playbook.type}`);
  return (
    <section
      aria-labelledby="playbook-goal-title"
      className="grid gap-5 rounded-xl border bg-card p-5 md:grid-cols-[minmax(0,1fr)_280px]"
    >
      <div className="min-w-0 space-y-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {brandName
            ? t('page.eyebrowBrand', { type, brand: brandName })
            : t('page.eyebrow', { type })}
        </p>
        <h2 id="playbook-goal-title" className="text-xl font-bold tracking-tight">
          {t(`options.${option.key}.name`)}
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {t(`options.${option.key}.about`)}
        </p>
        <p className="text-sm font-medium">{t(`goals.${option.goal}`)}</p>
        {playbook.started && playbook.day !== null ? (
          <p className="text-xs text-muted-foreground" data-playbook-day>
            {t('page.day', { day: Math.min(playbook.day, 14) })}
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <p className="text-xs text-muted-foreground">{t('page.notStarted')}</p>
            {canStart && (
              <Button size="sm" disabled={busy} onClick={onStart} data-playbook-start>
                {t('page.start')}
              </Button>
            )}
          </div>
        )}
      </div>
      <div className="space-y-3 md:border-s md:ps-5">
        <p className="text-sm text-muted-foreground">{t('page.doneCount', { complete, total })}</p>
        <div
          className="h-1.5 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={complete}
        >
          <div
            className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500"
            style={{ width: `${total ? (complete / total) * 100 : 0}%` }}
          />
        </div>
        {next ? (
          <>
            <div className="space-y-0.5">
              <p className="text-xs text-muted-foreground">
                {t('page.next', { owner: t(`owners.${next.owner}`) })}
              </p>
              <p className="text-sm font-semibold" data-playbook-next={next.key}>
                {t(`steps.${next.key}.title`)}
              </p>
            </div>
            <Button size="sm" onClick={() => goTo(`playbook-step-${next.key}`)}>
              {t('page.goToNext')}
              <ArrowRight />
            </Button>
          </>
        ) : (
          <p className="text-sm">{t('page.allDone')}</p>
        )}
      </div>
    </section>
  );
}

/** Where a phase stands: done, or how many of its steps are. */
function phaseStatus(phase: PlaybookPhaseStatus, t: ReturnType<typeof useTranslations>) {
  return phase.complete === phase.steps.length
    ? t('page.phaseDone')
    : t('page.phaseCount', { complete: phase.complete, total: phase.steps.length });
}

function PhaseStrip({ phases }: { phases: PlaybookPhaseStatus[] }) {
  const t = useTranslations('playbooks');
  const current = phases.find((p) => p.complete < p.steps.length)?.phase;
  return (
    <nav
      aria-label={t('page.subtitle')}
      className="grid grid-cols-2 gap-2 md:grid-cols-4"
      data-playbook-phases
    >
      {phases.map((phase, index) => (
        <button
          key={phase.phase}
          type="button"
          onClick={() => goTo(`playbook-phase-${phase.phase}`)}
          aria-current={phase.phase === current ? 'step' : undefined}
          className={cn(
            'flex flex-col items-start gap-0.5 rounded-xl border bg-card px-4 py-3 text-start hover:bg-muted/60',
            phase.phase === current && 'border-primary',
          )}
        >
          <span className="text-xs text-muted-foreground">
            {t('page.phaseShort', { n: index + 1 })}
          </span>
          <span className="text-sm font-semibold">{t(`phases.${phase.phase}.name`)}</span>
          <span className="text-xs text-muted-foreground">{phaseStatus(phase, t)}</span>
        </button>
      ))}
    </nav>
  );
}

function PhaseSection({
  phase,
  n,
  canManage,
  agentsOn,
  busy,
  onSkip,
  onOpen,
}: {
  phase: PlaybookPhaseStatus;
  n: number;
  canManage: boolean;
  agentsOn: boolean;
  busy: boolean;
  onSkip: (step: string, skipped: boolean) => void;
  onOpen: (step: PlaybookPhaseStatus['steps'][number]) => void;
}) {
  const t = useTranslations('playbooks');
  const [showDone, setShowDone] = useState(false);
  const done = phase.steps.filter((s) => s.state === 'done');
  // Done steps fold away while others are left, so what's open leads.
  const fold = done.length > 0 && done.length < phase.steps.length;
  const shown = fold && !showDone ? phase.steps.filter((s) => s.state !== 'done') : phase.steps;
  const titleId = `playbook-phase-${phase.phase}-title`;
  return (
    <section
      id={`playbook-phase-${phase.phase}`}
      aria-labelledby={titleId}
      data-phase={phase.phase}
      className="scroll-mt-24 space-y-1 rounded-xl border bg-card p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 pb-2">
        <div className="min-w-0 space-y-1">
          <h2 id={titleId} className="text-base font-semibold">
            {t('page.phase', { n, name: t(`phases.${phase.phase}.name`) })}
          </h2>
          <p className="text-sm text-muted-foreground">{t(`phases.${phase.phase}.about`)}</p>
        </div>
        <span className="text-sm text-muted-foreground">{phaseStatus(phase, t)}</span>
      </div>
      <ul>
        {shown.map((step) => (
          <PlaybookStepRow
            key={step.key}
            step={step}
            canManage={canManage}
            agentsOn={agentsOn}
            busy={busy}
            onSkip={(skipped) => onSkip(step.key, skipped)}
            onOpen={() => onOpen(step)}
          />
        ))}
      </ul>
      {fold && (
        <button
          type="button"
          onClick={() => setShowDone((v) => !v)}
          className="text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
          data-show-done
        >
          {showDone ? t('page.hideDone') : t('page.showDone', { count: done.length })}
        </button>
      )}
    </section>
  );
}

/** The playbook reading: the goal card, the phases and a phase's rows at their final shape. */
function PlaybookSkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true" data-skeleton="playbook">
      <Skeleton className="h-44 w-full rounded-xl" />
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[72px] rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}
