'use client';

import { useEffect } from 'react';
import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { buttonVariants } from '@/components/ui/button';
import { ACTION_CENTER_PLAYBOOK } from '@/lib/action-center/tabs';
import type { PlaybookView } from '@/lib/actions/playbooks';
import { cn } from '@/lib/utils';
import { rememberPlaybookDone } from '@/lib/playbooks/done-tab';
import { useBrandStore } from '@/stores/use-brand-store';
import { TodaySection } from './today-parts';
import { useTodayPart } from './use-today';

/** Where the card's button goes: the playbook, at the step. */
export const playbookStepHref = (key: string) => `${ACTION_CENTER_PLAYBOOK}#playbook-step-${key}`;

/**
 * The playbook's next step, first on Today (owner 2026-12-04): what to do,
 * why, who usually does it and the day of the 14, with a button to the step
 * on Action Center › Playbook. Before a goal is picked it asks for one, the
 * recommended goal named; gone once every step is done, or when the read
 * fails (Today's other parts carry on).
 */
export function PlaybookTodayCard({ read }: { read: Promise<PlaybookView | null> | null }) {
  const t = useTranslations('playbooks');
  const tCard = useTranslations('actionCenter.today.playbook');
  const load = useTodayPart(read);
  const brandId = useBrandStore((s) => s.activeBrandId);
  // Every step done: the Playbook tab steps aside to the row's end (lib/playbooks/done-tab.ts).
  const allDone = load.status === 'ready' ? load.data.started && !load.data.next : null;
  useEffect(() => {
    if (brandId && allDone !== null) rememberPlaybookDone(brandId, allDone);
  }, [brandId, allDone]);
  if (load.status !== 'ready') return null;
  const playbook = load.data;
  if (playbook.started && !playbook.next) return null;

  const goal = t(
    `options.${playbook.started ? playbook.option.key : playbook.recommendation.option}.name`,
  );
  const next = playbook.started ? playbook.next : null;
  return (
    <TodaySection
      part="playbook"
      title={tCard('title')}
      sub={
        playbook.started
          ? tCard('progress', {
              goal,
              day: Math.min(playbook.day ?? 1, 14),
              complete: playbook.complete,
              total: playbook.total,
            })
          : tCard('choose', { goal })
      }
    >
      <div
        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        data-playbook-next={next?.key ?? 'choose'}
      >
        {next ? (
          <div className="min-w-0 space-y-1">
            <p className="font-semibold">{t(`steps.${next.key}.title`)}</p>
            <p className="text-sm text-muted-foreground">
              {next.detail?.kind === 'recent_visits'
                ? t('page.recentVisits', { count: next.detail.count })
                : t(`steps.${next.key}.why`)}
            </p>
            <p className="text-xs text-muted-foreground">
              {tCard('who', { owner: t(`owners.${next.owner}`) })}
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{tCard('chooseAbout')}</p>
        )}
        <Link
          href={next ? playbookStepHref(next.key) : ACTION_CENTER_PLAYBOOK}
          className={cn(buttonVariants({ size: 'sm' }), 'shrink-0 self-start sm:self-center')}
        >
          {next ? tCard('goToStep') : tCard('chooseGoal')}
          <ArrowRight />
        </Link>
      </div>
    </TodaySection>
  );
}
