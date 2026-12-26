'use client';

import { useCallback, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  Briefcase,
  FileText,
  LayoutGrid,
  MessageCircle,
  Package,
  Pencil,
  Search,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { InfoTip } from '@/components/settings/info-tip';
import { LoadingDots } from '@/components/ui/loading-dots';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import type {
  FaqPageType,
  FaqSet,
  FaqSetStatus,
  FaqSource,
  FaqsResult,
} from '@/lib/content/faqs-client';
import { faqContentUse, type ContentUsage } from '@/lib/content-usage';
import { cn } from '@/lib/utils';

/** What the steps of Content › FAQs share: page types, the page rail and banner, small marks. */

const TYPE: Record<FaqPageType, { icon: LucideIcon; tone: string }> = {
  product: { icon: Package, tone: 'bg-amber-500/15 text-amber-700 dark:text-amber-400' },
  category: { icon: LayoutGrid, tone: 'bg-sky-500/15 text-sky-700 dark:text-sky-400' },
  service: { icon: Briefcase, tone: 'bg-violet-500/15 text-violet-700 dark:text-violet-400' },
};

export function TypeTile({ type, large = false }: { type: FaqPageType; large?: boolean }) {
  const { icon: Icon, tone } = TYPE[type];
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center rounded-lg',
        large ? 'size-11' : 'size-8',
        tone,
      )}
    >
      <Icon className={large ? 'size-5' : 'size-4'} />
    </span>
  );
}

const PILL = 'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs whitespace-nowrap';

export function TypePill({ type }: { type: FaqPageType }) {
  const t = useTranslations('content.faqs.types');
  return <span className={cn(PILL, TYPE[type].tone)}>{t(type)}</span>;
}

const STATE_TONE: Partial<Record<FaqSetStatus, string>> = {
  review: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  ready: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  sent: 'bg-sky-500/10 text-sky-700 dark:text-sky-400',
  published: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  failed: 'bg-red-500/10 text-red-700 dark:text-red-400',
};

export function StatePill({ status }: { status: FaqSetStatus }) {
  const t = useTranslations('content.faqs.states');
  return (
    <span className={cn(PILL, STATE_TONE[status] ?? 'bg-muted text-muted-foreground')}>
      {t(status)}
    </span>
  );
}

export function NumberDot({ n }: { n: number }) {
  return (
    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground text-xs font-semibold text-background tabular-nums">
      {n}
    </span>
  );
}

const SOURCE_ICON: Record<FaqSource['type'], LucideIcon> = {
  google: Search,
  fanout: Sparkles,
  followup: MessageCircle,
  page: FileText,
  you: Pencil,
};

/** Where a question comes from, with Google's monthly searches when measured. */
export function SourceChips({ sources }: { sources: FaqSource[] }) {
  const t = useTranslations('content.faqs.sources');
  const format = useFormatter();
  return (
    <span className="mt-1 flex flex-wrap gap-1.5">
      {sources.map((source) => {
        const Icon = SOURCE_ICON[source.type];
        return (
          <span
            key={source.type}
            className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"
          >
            <Icon aria-hidden className="size-3 shrink-0" />
            {t(source.type)}
            {source.type === 'google' && source.volume
              ? `\u00a0· ${t('volume', { volume: format.number(source.volume) })}`
              : ''}
          </span>
        );
      })}
    </span>
  );
}

/** Words for what the server is doing, with moving dots. */
export function Working({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1">
      {children}
      <LoadingDots />
    </span>
  );
}

/** The run's pages on the left, the one shown ringed; a row of them on a narrow screen. */
export function PageRail({
  sets,
  activeId,
  onPick,
  note,
}: {
  sets: FaqSet[];
  activeId: string;
  onPick: (id: string) => void;
  note: (set: FaqSet) => ReactNode;
}) {
  const t = useTranslations('content.faqs');
  return (
    <nav aria-label={t('rail')} className="min-w-0 self-start">
      <p className="mb-2 px-1 text-xs font-semibold text-muted-foreground">{t('rail')}</p>
      <ul className="flex gap-2 overflow-x-auto p-0.5 @3xl:max-h-[calc(100dvh-12rem)] @3xl:flex-col @3xl:overflow-y-auto">
        {sets.map((set) => {
          const active = set.id === activeId;
          return (
            <li key={set.id} className="w-60 shrink-0 @3xl:w-auto">
              <button
                type="button"
                aria-current={active ? 'true' : undefined}
                onClick={() => onPick(set.id)}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-2.5 rounded-xl p-2.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active
                    ? 'bg-card shadow-sm ring-2 ring-gold'
                    : 'ring-1 ring-foreground/10 hover:bg-card',
                )}
              >
                <TypeTile type={set.page.type} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{set.page.name}</span>
                  <span className="block text-xs text-muted-foreground">{note(set)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Which page the questions under it are for, with what can be done with it. */
export function PageBanner({
  page,
  label,
  children,
}: {
  page: FaqSet['page'];
  label: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-b bg-muted/40 px-4 py-3">
      <div className="flex min-w-0 flex-1 basis-60 items-center gap-3">
        <TypeTile type={page.type} large />
        <div className="min-w-0">
          <div className="text-xs text-muted-foreground">{label}</div>
          <h2 className="truncate text-base font-semibold">{page.name}</h2>
          <a
            href={page.url}
            target="_blank"
            rel="noopener noreferrer"
            dir="ltr"
            className="block truncate text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            {page.url.replace(/^https?:\/\//, '')}
          </a>
        </div>
      </div>
      {children && <div className="flex max-w-full flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function RailAndPanel({ rail, children }: { rail: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-4 @3xl:grid-cols-[250px_minmax(0,1fr)]">
      {rail}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A refusal said in a toast, or the plans' dialog on a read-only workspace. */
export function useFaqsFailure() {
  const t = useTranslations('content.faqs.errors');
  const tActions = useTranslations('readOnly.actions');
  const { openUpgrade } = useUpgradeGate();
  return useCallback(
    (result: Extract<FaqsResult<unknown>, { ok: false }>) => {
      if (result.code === 'subscription') openUpgrade(tActions('faqs'));
      else
        toast.error(t(result.code, { remaining: result.remaining ?? 0, limit: result.limit ?? 0 }));
    },
    [openUpgrade, t, tActions],
  );
}

/** The month's content allowance, and the day it renews. */
export type FaqAllowance = (ContentUsage['opportunities'] & { renews?: string | null }) | null;

/**
 * What writing these pages' FAQs uses of the month's content allowance; when it renews once it isn't enough;
 * nothing where it is unlimited.
 */
export function ContentUse({ allowance, pages }: { allowance: FaqAllowance; pages: number }) {
  const t = useTranslations('content.faqs.questions');
  const tUsage = useTranslations('content.usage');
  const format = useFormatter();
  if (!allowance || allowance.limit === -1 || !allowance.faqPagesPerContent) return null;
  const count = faqContentUse(allowance, pages);
  const uses = t('uses', { count, remaining: allowance.remaining });
  const short = allowance.remaining === 0 || count > allowance.remaining;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1',
        short ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground',
      )}
    >
      {uses}
      {short &&
        allowance.renews &&
        `\u00a0· ${tUsage('resets', {
          date: format.dateTime(new Date(allowance.renews), {
            month: 'short',
            day: 'numeric',
            timeZone: 'UTC',
          }),
        })}`}
      <InfoTip label={uses} text={t('ratio', { per: allowance.faqPagesPerContent })} />
    </span>
  );
}

const REASONS = [
  'no_plan',
  'ai_budget',
  'no_text',
  'no_questions',
  'no_answers',
  'page_unreadable',
  'no_connection',
  'no_item',
  'several_items',
  'no_field',
  'complex_body',
  'conflict',
  'refused',
  'unreachable',
  'shopify_full',
  'nothing_ready',
] as const;

/** Why a page's last run didn't end, in words. */
export function useReason() {
  const t = useTranslations('content.faqs.reasons');
  return (code: string) => t(REASONS.find((r) => r === code) ?? 'failed');
}

/** Saves a downloaded file. */
export function saveHtml({ name, html }: { name: string; html: string }) {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
