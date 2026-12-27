import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

/** The pieces the Guide's clips are drawn with (guide-clip.tsx). */

/** What a scene is told: which of its beats it shows, from 0. */
export type SceneProps = { beat: number };

function Line({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'grid grid-cols-[14px_minmax(0,1fr)_auto_64px_14px] items-center gap-2 border-t px-2.5 py-2 first:border-t-0',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Box({ on, at }: { on?: boolean; at?: string }) {
  return (
    <span
      data-at={at}
      className={cn('size-3 rounded-[4px] border border-muted-foreground', on && 'bg-foreground')}
    />
  );
}

export function Pill({
  children,
  tone = 'green',
}: {
  children: ReactNode;
  tone?: 'green' | 'grey';
}) {
  return (
    <span
      className={cn(
        'rounded-full px-1.5 py-px text-[10px] whitespace-nowrap',
        tone === 'green'
          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
          : 'bg-muted text-muted-foreground',
      )}
    >
      {children}
    </span>
  );
}

export function Key({ children, main, at }: { children: ReactNode; main?: boolean; at?: string }) {
  return (
    <span
      data-at={at}
      className={cn(
        'inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium whitespace-nowrap',
        main ? 'bg-primary text-primary-foreground' : 'border bg-muted text-foreground',
      )}
    >
      {children}
    </span>
  );
}

export const Mark = (chunks: ReactNode) => (
  <mark className="rounded-sm bg-emerald-100 px-0.5 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300">
    {chunks}
  </mark>
);

export function PromptLines({
  rows,
}: {
  rows: {
    text: string;
    score: number | null;
    state?: 'paused' | 'new';
    on?: boolean;
    id?: string;
  }[];
}) {
  const t = useTranslations('prompts');
  const tCommon = useTranslations('common');
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <Line className="text-muted-foreground">
        <Box />
        <span>{tCommon('prompt')}</span>
        <span />
        <span className="truncate">{t('columns.labels.visibility')}</span>
        <span />
      </Line>
      {rows.map((row) => (
        <Line key={row.text}>
          <Box on={row.on} at={row.id && `${row.id}-box`} />
          <span className="truncate">{row.text}</span>
          <Pill tone={row.state === 'paused' ? 'grey' : 'green'}>
            {t(`status.${row.state ?? 'active'}`)}
          </Pill>
          {row.score === null ? (
            <span className="text-muted-foreground">–</span>
          ) : (
            <span className="flex items-center gap-1.5 tabular-nums">
              {row.score}
              <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                <span
                  className="block h-full rounded-full bg-amber-500"
                  style={{ width: `${row.score}%` }}
                />
              </span>
            </span>
          )}
          <span data-at={row.id && `${row.id}-menu`} className="text-center">
            …
          </span>
        </Line>
      ))}
    </div>
  );
}

/** A day the clip shows, counted back from a fixed one: a clip needs no clock. */
export function Day({ ago }: { ago: number }) {
  return <span className="tabular-nums">{`2026-12-${28 - ago}`}</span>;
}
