'use client';

import { useFormatter, useNow, useTranslations } from 'next-intl';
import { Bot, MessageSquare } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import type { ActionRun } from '@/lib/action-center/action-runs';
import { cn } from '@/lib/utils';

/** Fired when Run agent or Run with Chat started a run on an action: its drawer reads it again. */
export const ACTION_RUN_STARTED_EVENT = 'ansvisor:action-run-started';

/** Says an action has a new run, for the drawer showing it (run-agent-picker.tsx). */
export function announceActionRun(actionId: string) {
  window.dispatchEvent(new CustomEvent(ACTION_RUN_STARTED_EVENT, { detail: { actionId } }));
}

const TONE: Partial<Record<ActionRun['status'], string>> = {
  failed: 'text-red-700 dark:text-red-400',
  needs_you: 'text-amber-700 dark:text-amber-400',
  paused_cap: 'text-amber-700 dark:text-amber-400',
};

/**
 * The runs on an action (UX audit UX-13), at the top of its Overview: who
 * ran (an agent or Chat), where it stands and when, with its chat one click
 * away. What Run agent started stays here once its toast has gone.
 */
export function ActionRunsSection({ runs }: { runs: ActionRun[] }) {
  const t = useTranslations('actionCenter.actionsPage.drawer.runs');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  if (runs.length === 0) return null;
  return (
    <section aria-labelledby="action-runs-title">
      <p id="action-runs-title" className="text-xs font-medium text-muted-foreground">
        {t('title')}
      </p>
      <ul className="mt-2 space-y-1.5">
        {runs.map((run) => {
          const Icon = run.kind === 'chat' ? MessageSquare : Bot;
          return (
            <li
              key={run.id}
              data-slot="action-run"
              className="flex items-center gap-2 rounded-md border px-3 py-2 text-xs"
            >
              <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">
                <span className="font-medium">
                  {run.kind === 'chat' ? t('chat') : run.agent ? run.agent : t('deletedAgent')}
                </span>{' '}
                <span className={cn('ms-1', TONE[run.status] ?? 'text-muted-foreground')}>
                  {t('status', { status: run.status })}
                </span>{' '}
                <span className="ms-1 text-muted-foreground">
                  · {format.relativeTime(new Date(run.at), now)}
                </span>
              </span>
              {run.href && (
                <Link
                  href={run.href}
                  className="shrink-0 font-medium text-primary underline-offset-2 hover:underline"
                >
                  {t('open')}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
