'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { LucideIcon } from 'lucide-react';
import type {
  ReadinessFix,
  ReadinessLevelKey,
  SiteReadiness,
} from '@/lib/public-tools/agent-readiness';
import { cn } from '@/lib/utils';
import { TOOL_CARD } from './tool-page';

/** What the free readiness check (#3833) and the comparison of two sites (#3848) share. */

export const LEVELS: ReadinessLevelKey[] = [
  'reachable',
  'findable',
  'readable',
  'usable',
  'buyable',
];
/** Why a site couldn't be read, each with its words; any other reads as `unreachable`. */
const REASONS = ['turned_away', 'timeout', 'robots', 'not_a_page', 'error_page'];

const bar = 'block h-2 rounded-full bg-muted';

/** The words for why a site couldn't be read (`readinessTool.unreadable`). */
export const unreadableKey = (reason: string) =>
  `unreadable.${REASONS.includes(reason) ? reason : 'unreachable'}` as 'unreadable.timeout';

/** The five levels at a glance; with none reached yet, only their names. */
export function LevelStrip({ result }: { result?: Pick<SiteReadiness, 'level' | 'levels'> }) {
  const t = useTranslations('auditReadiness');
  const applying = result?.levels.filter((l) => l.status !== 'na') ?? [];
  return (
    <ol className="grid grid-cols-5 gap-1.5" aria-hidden>
      {LEVELS.map((key, i) => {
        const at = applying.findIndex((l) => l.key === key);
        const reached = result !== undefined && at >= 0 && at < result.level;
        const next = result !== undefined && at === result.level;
        return (
          <li key={key} className="min-w-0">
            <span
              className={cn(
                bar,
                reached && 'bg-foreground',
                next && 'inset-ring-[1.5px] inset-ring-gold',
                result && at < 0 && 'opacity-50',
              )}
            />
            <span
              className={cn(
                'mt-1.5 block text-center text-xs @xl:text-start',
                reached || next ? 'font-medium' : 'text-muted-foreground',
              )}
            >
              {i + 1}
              <span className="hidden @xl:inline"> · {t(`levels.${key}.name`)}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function FiveLevels({ title, text }: { title: string; text: string }) {
  const tLevels = useTranslations('auditReadiness.levels');
  return (
    <section className={cn(TOOL_CARD, 'p-5')}>
      <h2 className="font-semibold">{title}</h2>
      <p className="text-sm text-muted-foreground">{text}</p>
      <ol className="mt-2 divide-y">
        {LEVELS.map((key, i) => (
          <li key={key} className="flex gap-3 py-3 last:pb-0">
            <span
              aria-hidden
              className="grid size-5 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground"
            >
              {i + 1}
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-medium">{tLevels(`${key}.name`)}</h3>
              <p className="text-xs text-muted-foreground">{tLevels(`${key}.hint`)}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function Notice({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className={cn(TOOL_CARD, 'flex gap-3.5 p-5')}>
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 space-y-1 text-sm break-words text-muted-foreground">
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        {children}
      </div>
    </section>
  );
}

export function Fix({ fix, number }: { fix: ReadinessFix; number: number }) {
  const t = useTranslations('readinessTool');
  const tCodes = useTranslations('auditReadiness.codes');
  const tAudit = useTranslations('audit');
  // This page's own code, for a home page that is empty without JavaScript.
  const own = fix.code === 'text_none';
  if (!own && !tCodes.has(`${fix.code}.title`)) return null;
  const word = (part: 'title' | 'text' | 'fix') => {
    if (own) return t(`textNone.${part}`);
    const key = `${fix.code}.${part}`;
    return tCodes.has(key) ? tCodes(key, fix.params) : null;
  };
  const text = word('text');
  return (
    <li className="flex gap-3 py-3.5 text-sm">
      <span
        aria-hidden
        className="grid size-5.5 shrink-0 place-items-center rounded-full text-xs font-semibold inset-ring-[1.5px] inset-ring-gold"
      >
        {number}
      </span>
      <div className="min-w-0 space-y-0.5 break-words text-muted-foreground">
        <h3 className="font-medium text-foreground">{word('title')}</h3>
        {text && <p>{text}</p>}
        <p>
          <span className="font-medium text-foreground">{tAudit('fix')}: </span>
          {word('fix')}
        </p>
        {fix.page !== '/' && <p className="text-xs break-all">{t('onPage', { page: fix.page })}</p>}
      </div>
    </li>
  );
}
