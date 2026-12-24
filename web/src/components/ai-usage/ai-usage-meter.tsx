'use client';

import { useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useAiUsage } from '@/components/providers/ai-usage-provider';
import { usePlanContext } from '@/components/providers/plan-provider';
import { AiUsageBanner } from './ai-usage-banner';
import { AiUsageGetMore, ownKeyOffered } from './ai-usage-get-more';
import { StartPlanNowDialog } from './start-plan-now';
import { AskChatButton } from '@/components/chat/panel/ask-chat-button';
import { buttonVariants } from '@/components/ui/button-variants';
import { LoadingDots } from '@/components/ui/loading-dots';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { useUserRole } from '@/hooks/use-user-role';
import {
  aiUsageTone,
  featurePercentLabel,
  percentLabel,
  type UsageCount,
  type UsageLimits,
} from '@/lib/billing/ai-usage';
import { topAgent } from '@/lib/billing/ai-usage-agents';
import { readDraftAiUsage, readUsageLimits } from '@/lib/billing/ai-usage-client';
import type { UsageTone } from '@/lib/content-usage';
import { formatMonthDay, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { isCloud } from '@/config/plans';

/** Black under 80%, amber from 80%, red once used up (AI usage spec §4). */
const METER_CLASS: Record<UsageTone, string> = {
  normal: 'border-border text-foreground',
  warning: 'border-amber-500/70 text-amber-700 dark:border-amber-400/60 dark:text-amber-400',
  exhausted: 'border-red-500/70 text-red-700 dark:border-red-400/60 dark:text-red-400',
  unlimited: 'border-border text-muted-foreground',
};

const FILL_CLASS: Record<UsageTone, string> = {
  normal: 'bg-foreground',
  warning: 'bg-amber-500',
  exhausted: 'bg-red-500',
  unlimited: 'bg-muted-foreground/30',
};

/** The ring's share, in the bar's colours (the Content Editor's status group). */
const STROKE_CLASS: Record<UsageTone, string> = {
  normal: 'stroke-foreground',
  warning: 'stroke-amber-500',
  exhausted: 'stroke-red-500',
  unlimited: 'stroke-muted-foreground/30',
};

const LABEL_KEY = {
  normal: 'meter.label',
  warning: 'meter.labelWarning',
  exhausted: 'meter.labelExhausted',
  unlimited: 'meter.label',
} as const satisfies Record<UsageTone, string>;

const ALIGN_CLASS = { start: 'items-start', end: 'items-end' } as const;

/**
 * A page's header row with the AI usage meter at its far right, on the
 * title's line (AI usage spec §3.1): the same place on every page, however
 * the row's own buttons wrap beside it. When the row has too little room for
 * the title's side to keep 22rem (a phone, or the sidebar and Chat open on
 * a laptop), the pair goes under it, on the right: by the row's own width,
 * not the window's, so a narrow page never squeezes the title (owner, 24 Dec
 * 2026). From 80% of
 * the month's allowance the banner follows the row (spec §4), spaced as the
 * page spaces its parts; `banner={false}` leaves it to the page, for a row
 * with more of its header under it. Chat's "Ask Chat" follows the meter, at
 * the top right of the page (CHAT-01 item 13); `askChat={false}` leaves it
 * out, for a row in a drawer. Both are a default button's height, so the
 * page's own header buttons line up with them when they are one too and sit
 * where `align` puts them: at the top, on the title's line (most pages), or
 * at the bottom, beside controls with a label above them (a date range).
 * `reserveMeter` keeps the meter's room on the row from a phone's width up
 * whatever the read says, for a page whose tabs share the header: the row
 * looks the same while the read runs, once it lands, and when there is
 * nothing to meter, on every tab. The meter is the Content Editor's narrow
 * one (a ring and "AI 6%", no border; owner's call 2026-11-21) unless
 * `compactMeter={false}`.
 */
export function HeaderWithAiUsage({
  children,
  banner = true,
  askChat = true,
  align = 'start',
  reserveMeter = false,
  compactMeter = true,
  className,
}: {
  children: ReactNode;
  banner?: boolean;
  askChat?: boolean;
  align?: 'start' | 'end';
  /** Keep the meter's room on the row even when it shows nothing (Ansvisor Cloud only). */
  reserveMeter?: boolean;
  /** The Content Editor's narrow meter (AiUsageMeter's `compact`); on by default. */
  compactMeter?: boolean;
  /** On the header row: room for a drawer's close button, for one. */
  className?: string;
}) {
  const meter = <AiUsageMeter compact={compactMeter} />;
  return (
    <>
      <div className={cn('flex flex-wrap gap-x-3 gap-y-2', ALIGN_CLASS[align], className)}>
        {/* The title's side keeps 22rem, or the whole row when it has less. */}
        <div data-slot="header-main" className="min-w-[min(100%,22rem)] flex-1">
          {children}
        </div>
        {/* The meter and Ask Chat centred on each other (the meter is a little
            shorter), the pair placed as the row's align says; under the
            title, on the right, when the row is too narrow for both. */}
        <div data-slot="header-aside" className="ms-auto flex shrink-0 items-center gap-3">
          {reserveMeter && isCloud() ? (
            <div
              data-ai-meter-slot
              className={cn('flex justify-end', compactMeter ? 'min-w-[5.5rem]' : 'min-w-[8.5rem]')}
            >
              {meter}
            </div>
          ) : (
            meter
          )}
          {askChat && <AskChatButton />}
        </div>
      </div>
      {banner && <AiUsageBanner />}
    </>
  );
}

/**
 * "AI 21%" at the far right of a page's header row (AI usage spec §3.1): the
 * share of the workspace's monthly AI allowance used, with a small bar. In
 * the free trial it shows no share (one page read as a big piece of a small
 * trial credit): "Trial credit", "Almost used" from 80%, then "Used up". A
 * click opens what used it, what doesn't count, the limits that aren't AI,
 * and where to get more: getting more and an own key are an admin's to
 * change, so other members are told to ask one. Nothing on a plan without an
 * allowance; while the first read runs, an empty box of its size keeps the
 * header row from shifting. In the Content Editor's header it is `compact`
 * (the owner's layout, 2026-11-14): in the status group after "Saved", a
 * 16 px ring and "AI 4.7%" with no border, amber or red as the bar; with
 * the page's `draftId` the popover adds the page's own share of the month. Once an
 * agent the member may see has used some, a line names the top one
 * (CHAT-27 item 28).
 */
export function AiUsageMeter({
  className,
  compact = false,
  draftId,
}: {
  className?: string;
  compact?: boolean;
  draftId?: string;
}) {
  const t = useTranslations('aiUsage');
  const tFeature = useTranslations('settings.aiUsageMeter.features');
  const tCommon = useTranslations('common');
  const { usage, refresh } = useAiUsage();
  const { canAdmin } = useUserRole();
  const { contractPlan } = usePlanContext();
  const brandId = useBrandStore((s) => s.activeBrandId);
  const [open, setOpen] = useState(false);
  // Start my plan now's dialog, outside the popover: the popover closes as it opens.
  const [starting, setStarting] = useState(false);
  // Undefined until the popover first opens, null while that first read runs;
  // a later opening keeps what it shows until the new read lands.
  const [limits, setLimits] = useState<UsageLimits | null | undefined>(undefined);
  // The latest read, so an earlier one landing late can't replace it.
  const limitsRead = useRef(0);
  // The page's share, as the limits read on each opening: 'none' when it
  // can't be read.
  const [page, setPage] = useState<number | 'loading' | 'none' | undefined>(undefined);
  const pageRead = useRef(0);

  if (usage === undefined) {
    return (
      <span
        aria-hidden
        className={cn(
          'hidden shrink-0 sm:inline-block',
          compact ? 'h-7 w-[5.5rem]' : 'h-8 w-[8.5rem]',
          className,
        )}
      />
    );
  }
  if (usage === null || usage.unlimited) return null;

  const tone = aiUsageTone(usage);
  const trial = !!usage.trial && tone !== 'unlimited';
  const percent = usage.percentUsed ?? 0;
  const used = percentLabel(percent);
  const width = `${Math.min(100, percent)}%`;
  const resets = usage.periodEnd ? formatMonthDay(usage.periodEnd) : null;
  // A warning or a used-up allowance makes Get more the primary button (spec §4).
  const pressing = tone === 'warning' || tone === 'exhausted';
  const top = topAgent(usage);
  const topLine = top
    ? t('popover.topAgent', { name: top.name, percent: featurePercentLabel(top.percent) })
    : null;

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) return;
    refresh();
    setLimits((shown) => shown ?? null);
    const id = ++limitsRead.current;
    void readUsageLimits(brandId).then((read) => {
      if (id === limitsRead.current) setLimits(read);
    });
    if (draftId && !trial) {
      setPage((shown) => (typeof shown === 'number' ? shown : 'loading'));
      const pageId = ++pageRead.current;
      void readDraftAiUsage(draftId).then((read) => {
        if (pageId === pageRead.current) setPage(read ?? 'none');
      });
    }
  };
  const close = () => setOpen(false);

  const count = ({ used: n, limit }: UsageCount) =>
    t('popover.ofLimit', { used: formatNumber(n), limit: formatNumber(limit) });

  return (
    <>
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger
          aria-label={trial ? t(`meter.trialLabel.${tone}`) : t(LABEL_KEY[tone], { percent: used })}
          // The percent alone says little: its name on hover, as the header's title has.
          title={compact && !trial ? t(LABEL_KEY[tone], { percent: used }) : undefined}
          className={cn(
            'inline-flex shrink-0 items-center gap-2 rounded-full border bg-background text-xs font-medium transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-muted',
            compact ? 'h-7 gap-1.5 rounded-md px-1.5 font-normal' : 'h-8 px-3',
            METER_CLASS[tone],
            compact && 'border-transparent bg-transparent',
            compact && tone === 'normal' && 'text-muted-foreground',
            className,
          )}
        >
          {compact && !trial && (
            <svg aria-hidden viewBox="0 0 16 16" className="h-4 w-4 shrink-0 -rotate-90">
              <circle cx="8" cy="8" r="6" fill="none" strokeWidth="2.5" className="stroke-muted" />
              <circle
                cx="8"
                cy="8"
                r="6"
                fill="none"
                strokeWidth="2.5"
                pathLength={100}
                strokeDasharray={`${Math.min(100, percent)} 100`}
                className={STROKE_CLASS[tone]}
              />
            </svg>
          )}
          <span aria-hidden>{t('meter.ai')}</span>
          {trial ? (
            <span aria-hidden>{t(`meter.trial.${tone}`)}</span>
          ) : (
            <>
              {!compact && (
                <span
                  aria-hidden
                  className="block h-1.5 w-11 overflow-hidden rounded-full bg-muted"
                >
                  <span
                    className={cn('block h-full rounded-full', FILL_CLASS[tone])}
                    style={{ width }}
                  />
                </span>
              )}
              {/* As wide as "99.9%": the button keeps its width as the tenths move. */}
              <span
                aria-hidden
                className={cn('inline-block min-w-9 tabular-nums', !compact && 'text-end')}
              >
                {used}
              </span>
            </>
          )}
        </PopoverTrigger>
        <PopoverContent
          align={compact ? 'start' : 'end'}
          className="w-80 max-w-[calc(100vw-2rem)] text-sm"
        >
          <PopoverTitle className="text-xs font-normal text-muted-foreground">
            {usage.planName
              ? t(usage.trial ? 'popover.titleTrial' : 'popover.title', { plan: usage.planName })
              : t('popover.titleNoPlan')}
          </PopoverTitle>
          {trial ? (
            <>
              <p
                className={cn(
                  'mt-0.5 text-base font-semibold',
                  tone === 'warning' && 'text-amber-700 dark:text-amber-400',
                  tone === 'exhausted' && 'text-red-700 dark:text-red-400',
                )}
              >
                {t(`popover.trialState.${tone}`)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{t('popover.trialNote')}</p>
            </>
          ) : (
            <>
              <p className="mt-0.5 text-2xl font-semibold tabular-nums">{used}</p>
              <div
                role="progressbar"
                aria-label={t('popover.titleNoPlan')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.floor(percent)}
                aria-valuetext={used}
                className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted"
              >
                <div className={cn('h-full rounded-full', FILL_CLASS[tone])} style={{ width }} />
              </div>
            </>
          )}
          <p className="mt-1.5 text-xs text-muted-foreground">
            {resets
              ? t(trial ? 'popover.trialEnds' : 'popover.shared', { date: resets })
              : t('popover.sharedNoDate')}
          </p>
          {/* The page's own share: left out when it can't be read. */}
          {draftId && page !== undefined && page !== 'none' && (
            <p className="mt-2 flex items-center justify-between gap-3 rounded-md bg-muted px-2.5 py-1.5 text-[13px]">
              <span>{t('popover.page')}</span>
              {page === 'loading' ? (
                <span className="text-muted-foreground">
                  <LoadingDots />
                  <span className="sr-only">{tCommon('loading')}</span>
                </span>
              ) : (
                <span className="font-medium tabular-nums">{percentLabel(page)}</span>
              )}
            </p>
          )}
          {/* With the new Chat on (chatMetered), an own key runs it only on
            Enterprise or for a key kept from before it (ownKeyAllowed), so
            the line says where Chat keeps working. */}
          {tone === 'exhausted' && (
            <p className="mt-2 text-xs text-red-700 dark:text-red-400">
              {usage.trial
                ? t(usage.chatMetered ? 'popover.exhaustedTrialChat' : 'popover.exhaustedTrial')
                : resets
                  ? t(usage.chatMetered ? 'popover.exhaustedChat' : 'popover.exhausted', {
                      date: resets,
                    })
                  : t(
                      usage.chatMetered ? 'popover.exhaustedNoDateChat' : 'popover.exhaustedNoDate',
                    )}
            </p>
          )}

          {/* Only what used some is listed: none yet, a line says so. The
            trial's shares aren't shown. */}
          {trial ? null : usage.features.length > 0 ? (
            <ul className="mt-3 divide-y border-t text-[13px]">
              {usage.features.map(({ feature, percent: share }) => (
                <li key={feature} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="text-muted-foreground">{tFeature(feature)}</span>
                  <span className="font-medium tabular-nums">{featurePercentLabel(share)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 border-t py-1.5 text-[13px] text-muted-foreground">
              {t('popover.none')}
            </p>
          )}
          {topLine && (
            <p title={topLine} className="truncate border-t py-1.5 text-[13px]">
              {topLine}
            </p>
          )}

          <ul className="mt-1 border-t text-[13px]">
            <li className="flex items-center justify-between gap-3 py-1.5">
              <span className="text-muted-foreground">{t('popover.ownKey')}</span>
              <span className="font-medium">{t('popover.notCounted')}</span>
            </li>
          </ul>

          {limits !== undefined &&
            (limits === null || limits.auditPages || limits.promptLocations) && (
              <>
                <p className="mt-3 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                  {t('popover.otherLimits')}
                </p>
                {limits === null ? (
                  <p className="mt-1 border-t py-1.5 text-muted-foreground">
                    <LoadingDots />
                    <span className="sr-only">{tCommon('loading')}</span>
                  </p>
                ) : (
                  <ul className="mt-1 divide-y border-t text-[13px]">
                    {limits.auditPages && (
                      <li className="flex items-center justify-between gap-3 py-1.5">
                        <span className="text-muted-foreground">{t('popover.auditPages')}</span>
                        <span className="font-medium tabular-nums">{count(limits.auditPages)}</span>
                      </li>
                    )}
                    {limits.promptLocations && (
                      <li className="flex items-center justify-between gap-3 py-1.5">
                        <span className="text-muted-foreground">
                          {t('popover.promptLocations')}
                        </span>
                        <span className="font-medium tabular-nums">
                          {count(limits.promptLocations)}
                        </span>
                      </li>
                    )}
                  </ul>
                )}
              </>
            )}

          {!canAdmin && (
            <p className="mt-3 text-xs text-muted-foreground">
              {t(
                trial
                  ? 'askAdminStart'
                  : ownKeyOffered({ ...usage, contractPlan })
                    ? 'askAdmin'
                    : 'askAdminNoKey',
              )}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-1.5">
            <AiUsageGetMore
              plan={usage.plan}
              trial={usage.trial}
              chatMetered={usage.chatMetered}
              primary={pressing}
              onFollow={close}
              onStartPlan={() => {
                close();
                setStarting(true);
              }}
            />
            <Link
              href="/dashboard/settings/billing#ai-usage"
              onClick={close}
              className={buttonVariants({ variant: 'ghost', size: 'sm' })}
            >
              {t('popover.details')}
            </Link>
          </div>
        </PopoverContent>
      </Popover>
      {trial && canAdmin && <StartPlanNowDialog open={starting} onOpenChange={setStarting} />}
    </>
  );
}
