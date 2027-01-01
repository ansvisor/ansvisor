'use client';

import { useTranslations } from 'next-intl';
import { TriangleAlert } from 'lucide-react';
import { isCloud } from '@/config/plans';
import type { AgentRun } from '@/lib/simulation/agents';

/** The failures with words of their own; the rest read as `failed`. */
const FAILURES = ['search', 'provider', 'stopped'] as const;
/** Those worded as in the customers' runs: both sides use the same key and queue. */
const SHARED_FAILURES = ['own_key', 'spending_limit', 'busy'] as const;

/** An AI agents' run under way, or how the latest one ended. */
export function AgentRunCard({ run }: { run: AgentRun }) {
  const t = useTranslations('simulation.aiAgents.run');
  const tRun = useTranslations('simulation.run');
  const { status, error, in_line: inLine, tasks_done: done, tasks_total: total } = run;
  if (status === 'done') {
    return (
      <p role="status" className="rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10">
        {t('done', { count: total })}
      </p>
    );
  }
  if (status === 'failed') {
    const shared = SHARED_FAILURES.find((known) => known === error);
    return (
      <div
        role="alert"
        className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
      >
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <div className="space-y-1">
          <p className="font-medium">{tRun('failedTitle')}</p>
          <p>
            {shared
              ? tRun(`failed.${shared}`)
              : t(`failed.${FAILURES.find((known) => known === error) ?? 'failed'}`)}
          </p>
          {isCloud() && <p>{tRun('notCounted')}</p>}
        </div>
      </div>
    );
  }
  const part = total ? Math.round((100 * done) / total) : 0;
  return (
    <div className="space-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10">
      <p role="status" className="text-base font-medium">
        {inLine ? tRun('inLine') : done ? t('progress', { done, total }) : t('searching')}
      </p>
      <div
        role="progressbar"
        aria-label={tRun('progress')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={part}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full rounded-full bg-gold transition-[width]"
          style={{ width: `${Math.max(4, part)}%` }}
        />
      </div>
      {inLine && <p>{tRun('inLineHint')}</p>}
      <p className="text-muted-foreground">{tRun('leave')}</p>
    </div>
  );
}
