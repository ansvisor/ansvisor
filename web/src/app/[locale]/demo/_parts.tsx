'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Sparkles } from 'lucide-react';
import { AIProviderAvatar, resolveAIProvider } from '@/components/ai-provider-avatar';
import { areaTabClass, AREA_TABS } from '@/components/layout/area-tabs';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { platformLabel } from '@/config/platform-labels';
import { rangePresetShortLabel } from '@/lib/date-range-labels';
import { numberFormat } from '@/lib/number-format';
import {
  DEMO_PERIODS,
  type DemoPeriod,
  type DemoRank,
  type PublicDemoSnapshot,
} from '@/lib/public-demo/snapshot';
import { cn } from '@/lib/utils';
import {
  changeFrom,
  changeWords,
  TONE_TEXT,
  type Change,
} from '../(dashboard)/dashboard/(brand-visibility)/insights/kpi-format';
import { LockedButton, useDemoLock, type LockedThing } from './_lock';

/** The pages the demo opens; each is an address of its own (/demo#prompts). */
export const DEMO_SECTIONS = [
  'visibility',
  'prompts',
  'competitors',
  'citations',
  'actions',
  'guide',
] as const;
export type DemoSection = (typeof DEMO_SECTIONS)[number];

export interface DemoViewProps {
  snapshot: PublicDemoSnapshot;
  period: DemoPeriod;
  onPeriod: (period: DemoPeriod) => void;
}

const noChanges = () => () => {};

/**
 * The visitor's day ('YYYY-MM-DD', UTC, as the app's days are), which the
 * sample's dates count back from. Null in the server's HTML, whose day may
 * be another by the time it is read.
 */
export function useToday(): string | null {
  return useSyncExternalStore(
    noChanges,
    () => new Date().toISOString().slice(0, 10),
    () => null,
  );
}

/** The period as the app's metrics write it: "24h", "7d", "30d". */
export const presetOf = (period: DemoPeriod) => (period === 1 ? '24h' : `${period}d`);

/** Numbers and changes in the visitor's language, worded as in the app (#3815). */
export function useDemoFormat() {
  const locale = useLocale();
  const words = changeWords(useTranslations('metrics.change'));
  return {
    locale,
    words,
    f: numberFormat(locale),
    change: (
      now: number,
      before: number | null,
      opts: { percent?: boolean; arrow?: boolean } = {},
    ) =>
      changeFrom(now, before === null ? null : Math.round((now - before) * 10) / 10, words, {
        ...opts,
        locale,
      }),
  };
}

export function ChangeText({ change, className }: { change: Change | null; className?: string }) {
  if (!change) return null;
  return (
    <span className={cn('text-xs font-medium', TONE_TEXT[change.tone], className)}>
      {change.text}
    </span>
  );
}

/** A page's heading, with the buttons every page has on the right. */
export function DemoHeader({ title, subtitle }: { title: string; subtitle: string }) {
  const t = useTranslations('publicDemo');
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">{subtitle}</p>
      </div>
      <LockedButton what="ask">
        <Sparkles aria-hidden />
        {t('ask')}
      </LockedButton>
    </div>
  );
}

export type DemoTab =
  | { label: string; current: true }
  | { label: string; section: DemoSection }
  | { label: string; lock: LockedThing };

/** A page's tabs: the one shown, the ones the demo opens, and the ones that open sign-up. */
export function DemoTabs({ label, tabs }: { label: string; tabs: DemoTab[] }) {
  const lock = useDemoLock();
  return (
    <nav className={AREA_TABS} aria-label={label}>
      {tabs.map((tab) => {
        if ('lock' in tab) {
          return (
            <button
              key={tab.label}
              type="button"
              className={cn(areaTabClass(false), 'cursor-pointer')}
              onClick={() => lock(tab.lock)}
            >
              {tab.label}
            </button>
          );
        }
        if ('section' in tab) {
          return (
            <a key={tab.label} href={`#${tab.section}`} className={areaTabClass(false)}>
              {tab.label}
            </a>
          );
        }
        return (
          <span key={tab.label} aria-current="page" className={areaTabClass(true)}>
            {tab.label}
          </span>
        );
      })}
    </nav>
  );
}

export function PeriodPicker({ period, onPeriod }: Pick<DemoViewProps, 'period' | 'onPeriod'>) {
  const t = useTranslations('common');
  return (
    <div
      role="group"
      aria-label={t('dateRange')}
      className="inline-flex rounded-lg border bg-transparent p-0.5 dark:bg-muted/40"
    >
      {DEMO_PERIODS.map((p) => (
        <button
          key={p}
          type="button"
          aria-pressed={p === period}
          onClick={() => onPeriod(p)}
          className={cn(
            'cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
            p === period ? SEGMENT_ON : SEGMENT_OFF,
          )}
        >
          {rangePresetShortLabel(presetOf(p), t)}
        </button>
      ))}
    </div>
  );
}

/** A made-up brand's or site's logo: always one of the app's own files. */
export function DemoLogo({ src, className }: { src: string; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a small local SVG
    <img src={src} alt="" className={cn('size-7 shrink-0 rounded-md', className)} />
  );
}

export function PlatformMarks({ platforms }: { platforms: string[] }) {
  return (
    <span className="flex items-center gap-1.5">
      {platforms.map((id) => (
        <AIProviderAvatar key={id} provider={resolveAIProvider(platformLabel(id))} />
      ))}
    </span>
  );
}

export function ScoreBar({ score }: { score: number }) {
  const { f } = useDemoFormat();
  return (
    <span className="flex items-center gap-2.5">
      <span className="w-9 shrink-0 font-semibold tabular-nums">{f.number(score)}</span>
      <span aria-hidden className="h-1.5 w-20 overflow-hidden rounded-full bg-muted">
        <span
          className="block h-full rounded-full bg-amber-500"
          style={{ width: `${Math.min(100, score)}%` }}
        />
      </span>
    </span>
  );
}

/** You or a competitor with its rank, score and change. */
export function RankRow({ row, rank }: { row: DemoRank; rank: number }) {
  const t = useTranslations('publicDemo');
  const tRank = useTranslations('competitors.rank');
  const { f, change } = useDemoFormat();
  return (
    <li
      className={cn(
        'flex items-center gap-3 rounded-lg border px-3 py-2.5',
        row.own && 'border-foreground bg-muted',
      )}
    >
      <span className="w-5 shrink-0 text-xs text-muted-foreground">{tRank('short', { rank })}</span>
      <DemoLogo src={row.logoUrl} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-1.5">
          <bdi className="min-w-0 text-sm font-semibold">{row.name}</bdi>
          {row.own && (
            <span className="shrink-0 rounded-full bg-primary px-1.5 py-px text-[10px] font-semibold text-primary-foreground">
              {tRank('you')}
            </span>
          )}
        </span>
        <span className="block text-xs text-muted-foreground">
          {t('mentionCount', { count: row.mentions })}
        </span>
      </span>
      <span className="shrink-0 text-end">
        <span className="block text-sm font-semibold tabular-nums">{f.number(row.score)}</span>
        <ChangeText change={change(row.score, row.scoreBefore, { arrow: true })} />
      </span>
    </li>
  );
}

/** A table that scrolls inside its card, never the page. */
export function DemoTable({
  label,
  head,
  minWidth,
  children,
}: {
  label: string;
  head: { label: string; end?: boolean }[];
  minWidth: string;
  children: ReactNode;
}) {
  return (
    <div className="overflow-x-auto">
      <table className={cn('w-full text-sm', minWidth)} aria-label={label}>
        <thead>
          <tr className="border-b text-xs text-muted-foreground">
            {head.map((h) => (
              <th
                key={h.label}
                scope="col"
                className={cn(
                  'px-3 py-2 font-medium whitespace-nowrap first:ps-0 last:pe-0',
                  h.end ? 'text-end' : 'text-start',
                )}
              >
                {h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&_td]:px-3 [&_td]:py-2.5 [&_td:first-child]:ps-0 [&_td:last-child]:pe-0 [&_tr]:border-b [&_tr:last-child]:border-b-0">
          {children}
        </tbody>
      </table>
    </div>
  );
}
