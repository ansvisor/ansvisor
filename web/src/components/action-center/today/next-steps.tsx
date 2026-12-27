'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from '@/i18n/navigation';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useHiddenMenuSections } from '@/components/providers/menu-access-provider';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useUserRole } from '@/hooks/use-user-role';
import { AGENTS_SECTION, ACTION_CENTER_PLAYBOOK } from '@/lib/action-center/tabs';
import {
  markPlaybookStepOpened,
  skipPlaybookStep,
  type PlaybookView,
} from '@/lib/actions/playbooks';
import { numberedSteps, type NumberedStep } from '@/lib/playbooks/board';
import { buttonVariants } from '@/components/ui/button';
import { ActionGroup, ActionRow, RowBadge } from '../action-rows';
import { PlaybookStepRow } from '../playbook/playbook-step';
import {
  PlaybookActionsContext,
  type PlaybookActionsValue,
} from '../playbook/playbook-step-actions';

/** How many of the playbook's next steps Today lists. */
export const NEXT_STEPS = 2;

/** The steps Today lists: the first open ones, or none before a route is picked or once all are done. */
export function nextPlaybookSteps(playbook: PlaybookView | null): NumberedStep[] {
  if (!playbook?.started) return [];
  return numberedSteps(playbook.phases)
    .filter(({ step }) => step.state === 'open')
    .slice(0, NEXT_STEPS);
}

/** A brand's open setup steps, for its first day. */
export function openSetupSteps(playbook: PlaybookView | null): NumberedStep[] {
  if (!playbook) return [];
  return numberedSteps(playbook.phases).filter(
    ({ step, phase }) => phase === 'setup' && step.state !== 'done' && step.state !== 'skipped',
  );
}

/**
 * Playbook steps on Today, with the Playbook's own rows and buttons: a skip
 * or a change made in place reads the playbook again (`onChanged`).
 */
export function PlaybookStepRows({
  brandId,
  playbook,
  steps,
  lead = false,
  badge,
  onChanged,
}: {
  brandId: string;
  playbook: PlaybookView;
  steps: readonly NumberedStep[];
  /** The first row is the one to start with. */
  lead?: boolean;
  badge?: (step: NumberedStep, index: number) => ReactNode;
  onChanged: () => void;
}) {
  const t = useTranslations('playbooks.page');
  const { canManage } = useUserRole();
  const chatAgentic = useChatAgentic();
  const { canUse } = useFeatureGate();
  const hidden = useHiddenMenuSections();
  const agentsOn = chatAgentic && canUse('ai_agent') && !hidden.has(AGENTS_SECTION);
  const [busy, setBusy] = useState(false);
  const actions = useMemo<PlaybookActionsValue>(
    () => ({ brandId, siteType: playbook.type, members: [], canManage, onChanged }),
    [brandId, playbook.type, canManage, onChanged],
  );
  const skip = async (key: string, skipped: boolean) => {
    setBusy(true);
    try {
      const result = await skipPlaybookStep(brandId, key, skipped);
      if (!result.ok) toast.error(t('skipFailed'));
      else onChanged();
    } catch (err) {
      console.error('[playbook] could not skip the step:', err);
      toast.error(t('skipFailed'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <PlaybookActionsContext.Provider value={actions}>
      {steps.map((numbered, index) => {
        // Giving a step to a person is on the Playbook, which reads who can take it.
        const step = {
          ...numbered.step,
          actions: numbered.step.actions.filter((action) => action.kind !== 'assign'),
        };
        return (
          <PlaybookStepRow
            key={step.key}
            step={step}
            badge={badge ? badge(numbered, index) : numbered.n}
            lead={lead && index === 0}
            canManage={canManage}
            agentsOn={agentsOn}
            busy={busy}
            onSkip={(skipped) => void skip(step.key, skipped)}
            onOpen={() => {
              // The day-14 report needs to know it was opened from its step.
              if (playbook.started && canManage && step.done.kind === 'day')
                void markPlaybookStepOpened(brandId, step.key).catch(() => {});
            }}
          />
        );
      })}
    </PlaybookActionsContext.Provider>
  );
}

const Arrow = () => <ArrowRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />;

/** Before a route is picked: the recommended one named, and the way to pick. */
export function ChooseRouteRow({
  playbook,
  lead = false,
}: {
  playbook: PlaybookView;
  lead?: boolean;
}) {
  const t = useTranslations('playbooks');
  const tCard = useTranslations('actionCenter.today.playbook');
  const tVerbs = useTranslations('actionCenter.views.verbs');
  return (
    <ActionRow
      data-playbook-next="choose"
      badge={
        <RowBadge>
          <Arrow />
        </RowBadge>
      }
      title={tCard('chooseGoal')}
      why={
        <>
          {tCard('choose', { goal: t(`options.${playbook.recommendation.option}.name`) })}.{' '}
          {tCard('chooseAbout')}
        </>
      }
      buttons={
        <Link
          href={ACTION_CENTER_PLAYBOOK}
          title={tCard('chooseGoal')}
          className={buttonVariants({ variant: lead ? 'default' : 'outline', size: 'sm' })}
        >
          {tVerbs('choose')}
        </Link>
      }
    />
  );
}

/**
 * "Next in your playbook", last on Today: the next one or two open steps
 * with their own buttons; before a route is picked, a row that asks for one.
 * Gone once every step is done, while the open ones wait for data, or when
 * the playbook can't be read.
 */
export function NextStepsSection({
  brandId,
  playbook,
  onChanged,
}: {
  brandId: string;
  playbook: PlaybookView;
  onChanged: () => void;
}) {
  const t = useTranslations('playbooks');
  const tGroups = useTranslations('actionCenter.views.groups');
  const steps = nextPlaybookSteps(playbook);
  if (playbook.started && steps.length === 0) return null;
  return (
    <ActionGroup
      part="playbook"
      title={tGroups('playbook')}
      aside={
        playbook.started
          ? tGroups('playbookAside', {
              route: t(`options.${playbook.option.key}.short`),
              day: Math.min(playbook.day ?? 1, 14),
            })
          : null
      }
    >
      <ul className="space-y-1.5">
        {playbook.started ? (
          <PlaybookStepRows
            brandId={brandId}
            playbook={playbook}
            steps={steps}
            badge={() => <Arrow />}
            onChanged={onChanged}
          />
        ) : (
          <ChooseRouteRow playbook={playbook} />
        )}
      </ul>
    </ActionGroup>
  );
}
