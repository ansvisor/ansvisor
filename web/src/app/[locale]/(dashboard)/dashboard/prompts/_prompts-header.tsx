'use client';

import { useCallback, useEffect, useState, type MouseEvent } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { BarChart3, CreditCard, Download, Loader2, MoreHorizontal, Plug } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AREA_TABS, areaTabClass } from '@/components/layout/area-tabs';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { PROMPTS_SECTIONS, type PromptsSection } from '@/lib/prompts-routes';
import { formatRegionDisplay } from '@/lib/region';
import { cn } from '@/lib/utils';
import { TabDot, useTabDots } from '@/components/layout/tab-dots';
import type { LocationsWarning } from './_usage-cards';
import { useDataSourcesDismissed } from './_data-sources-panel';
import { InfoTip } from '@/components/settings/info-tip';

/**
 * The Prompts page's header pieces (the owner's one-row mockup, 2026-11-30,
 * after the simpler header of 2026-11-17): the line under the title, the
 * page's five tabs, Export CSV and the "…" menu beside Add prompt, the
 * Location filter in the table's filter row, and the quiet lines in the
 * table's status line: the prompt locations near the plan's limit, and how
 * many prompts still need their volume analyzed.
 */

/**
 * "233 tracked · 709 left on your plan (i)", under the Prompts title: the
 * tracked prompts (Tracked's count), and the prompt locations the plan has
 * free, said short with what they count behind the (i) (owner, 12 Dec 2026:
 * "prompt locations" read as jargon there). Each part shows once it is
 * known; the second is left out
 * with no limit (self-hosted) and once the plan ended, which the table's
 * status line says. The line keeps its height while they load, so the
 * header doesn't move. A paused brand tracks none of its prompts: "49
 * prompts · tracking paused", every prompt counted, paused ones too, as
 * Visibility's Overview counts them (the owner's mockup of 11 Dec 2026),
 * never "0 tracked" beside its 49.
 */
export function PromptsSummaryLine({
  tracked,
  pausedBrandPrompts,
  locationsLeft,
}: {
  /** Tracked prompts (Active + New); undefined until the prompts are read. */
  tracked?: number;
  /** The brand is paused: all its prompts, once read; undefined otherwise. */
  pausedBrandPrompts?: number;
  /** The plan's free prompt locations; null when there is none to say. */
  locationsLeft: number | null;
}) {
  const t = useTranslations('prompts.header.summary');
  const parts = [
    pausedBrandPrompts !== undefined
      ? t('pausedBrand', { count: pausedBrandPrompts })
      : tracked !== undefined
        ? t('tracked', { count: tracked })
        : null,
    locationsLeft !== null ? t('locationsLeft', { count: locationsLeft }) : null,
  ].filter((part): part is string => part !== null);
  return (
    <p
      data-prompts-summary
      className="mt-1 flex min-h-5 flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground tabular-nums"
    >
      {parts.map((part, i) => (
        <span key={i} className="inline-flex items-center gap-x-1.5">
          {i > 0 && <span aria-hidden>·</span>}
          {part}
        </span>
      ))}
      {locationsLeft !== null && (
        <InfoTip label={t('locationsLeftLabel')} text={t('locationsLeftTip')} />
      )}
    </p>
  );
}

/** Export CSV, an icon beside "…" (it was the menu's first item): says why when there's nothing to export. */
export function PromptsExportButton({
  onExport,
  disabled = false,
}: {
  onExport: () => void;
  /** No prompts to export yet: the button says so and does nothing. */
  disabled?: boolean;
}) {
  const t = useTranslations('prompts.header');
  const tCommon = useTranslations('common');
  return (
    <HeaderIconAction label={tCommon('exportCsv')} reason={disabled ? t('exportHint') : undefined}>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={tCommon('exportCsv')}
        onClick={onExport}
        disabled={disabled}
        className="text-muted-foreground"
        data-action="export-csv"
      >
        <Download className="h-4 w-4" />
      </Button>
    </HeaderIconAction>
  );
}

/**
 * "…" beside Add prompt: Plan & usage, and Show usage (the usage cards that
 * used to fold under the Tracked Prompts bar). Each item does what its button
 * did; one the tab doesn't offer is left out. Prompts are managed on this
 * page itself, so the brand's Manage prompts page has no item here, and
 * Export CSV is an icon of its own beside it (PromptsExportButton). While
 * Suggestions' data sources panel is hidden, Connect data sources brings it
 * back (owner, 30 Nov 2026).
 */
export function PromptsMoreMenu({
  planHref,
  usage,
  onShowSources,
}: {
  /** Plan & usage; none on self-hosted, or before the counts are read. */
  planHref?: string;
  /** Show or hide the usage cards; left out off Tracked, where they don't show. */
  usage?: { open: boolean; onToggle: () => void; warning: LocationsWarning | null };
  /** Brings the hidden data sources panel back, on Suggestions. */
  onShowSources?: () => void;
}) {
  const t = useTranslations('prompts.header');
  const tUsage = useTranslations('prompts.usage');
  const tSources = useTranslations('prompts.dataSources');
  const format = useFormatter();
  const sourcesHidden = useDataSourcesDismissed();
  const showSources = onShowSources && sourcesHidden ? onShowSources : undefined;
  // Nothing to offer on this tab: no menu.
  if (!planHref && !usage && !showSources) return null;
  return (
    <DropdownMenu>
      <HeaderIconAction label={t('moreActions')}>
        <DropdownMenuTrigger
          render={
            <Button type="button" variant="ghost" size="icon" className="text-muted-foreground" />
          }
          aria-label={t('moreActions')}
        >
          <MoreHorizontal />
        </DropdownMenuTrigger>
      </HeaderIconAction>
      <DropdownMenuContent align="end" className="w-60">
        {planHref && (
          <DropdownMenuItem
            render={<Link href={planHref} />}
            className="gap-2"
            data-action="plan-usage"
          >
            <CreditCard />
            {tUsage('planAndUsage')}
          </DropdownMenuItem>
        )}
        {planHref && usage && <DropdownMenuSeparator />}
        {usage && (
          <DropdownMenuItem onClick={usage.onToggle} className="gap-2" data-action="usage-cards">
            <BarChart3 />
            <span className="flex min-w-0 flex-col">
              {usage.open ? t('hideUsage') : t('showUsage')}
              {/* Folded, the cards still say when the plan's prompt locations are nearly or fully used. */}
              {!usage.open && usage.warning && (
                <span
                  className={cn(
                    'text-xs tabular-nums',
                    usage.warning.tone === 'full'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-amber-700 dark:text-amber-400',
                  )}
                >
                  {tUsage('collapsedLocations', {
                    used: format.number(usage.warning.used),
                    limit: format.number(usage.warning.limit),
                  })}
                </span>
              )}
            </span>
          </DropdownMenuItem>
        )}
        {showSources && (planHref || usage) && <DropdownMenuSeparator />}
        {showSources && (
          <DropdownMenuItem onClick={showSources} className="gap-2" data-action="show-sources">
            <Plug />
            {tSources('connectAll')}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A plain click; one with a modifier key opens the route in a new tab or window. */
function plainClick(e: MouseEvent) {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}

/** The counts beside the tabs; each is left out until it is known. */
export interface PromptsTabCounts {
  tracked?: number;
  suggestions?: number;
  topics?: number;
}

/**
 * The Prompts page's tabs, one row (the owner's mockup, 2026-11-30): Tracked,
 * Suggestions, Topics, Fan-outs and Volumes, each its own route
 * (PROMPT-001), in the menu's order (PROMPTS_SECTIONS). Volumes was named
 * Insights; its address stays /dashboard/prompts/insights, so every link to
 * it still opens it. A click moves the page in place, as the tabs it replaces
 * did; the links' addresses let a new tab open on the same view. Tracked,
 * Suggestions and Topics carry their counts once known, and each tab the
 * menu's dot for its page (Tracked's green or yellow, Suggestions' yellow).
 * All five are the menu's one Prompts section, so menu access shows or
 * hides them together, with the Prompts line.
 */
export function PromptsTabs({
  current,
  onSelect,
  counts,
}: {
  current: PromptsSection['slug'];
  onSelect: (section: PromptsSection) => void;
  counts: PromptsTabCounts;
}) {
  const t = useTranslations('prompts.header');
  const tNav = useTranslations('nav');
  const format = useFormatter();
  const dots = useTabDots();
  const labels: Record<PromptsSection['slug'], string> = {
    tracked: t('view.tracked'),
    suggestions: t('view.suggestions'),
    topics: tNav('topics'),
    'fan-outs': t('tabs.fanouts'),
    insights: t('tabs.volumes'),
  };
  const countOf: Partial<Record<PromptsSection['slug'], number | undefined>> = {
    tracked: counts.tracked,
    suggestions: counts.suggestions,
    topics: counts.topics,
  };
  return (
    <nav
      aria-label={tNav('sectionTabs', { section: tNav('prompts') })}
      className={cn(AREA_TABS, 'flex-nowrap overflow-x-auto')}
    >
      {PROMPTS_SECTIONS.map((section) => {
        const active = section.slug === current;
        const count = countOf[section.slug];
        return (
          <Link
            key={section.slug}
            href={section.href}
            prefetch={false}
            aria-current={active ? 'page' : undefined}
            onClick={(e: MouseEvent) => {
              if (!plainClick(e)) return;
              e.preventDefault();
              if (!active) onSelect(section);
            }}
            className={areaTabClass(active)}
          >
            {labels[section.slug]}
            {count !== undefined && (
              <span className="text-xs font-normal text-muted-foreground tabular-nums">
                {format.number(count)}
              </span>
            )}
            <TabDot dot={dots.dotOf(section.href)} />
          </Link>
        );
      })}
    </nav>
  );
}

/** What GET /api/prompts/counts answers. */
function isListCounts(body: unknown): body is { suggestions: number; topics: number } {
  const counts = body as { suggestions?: unknown; topics?: unknown } | null;
  return !!counts && typeof counts.suggestions === 'number' && typeof counts.topics === 'number';
}

type ListCounts = { brandId: string; suggestions?: number; topics?: number };

/**
 * Suggestions' and Topics' counts for the tabs: read for the brand from GET
 * /api/prompts/counts (again on `version`, after a change to the brand's
 * prompts), and from each tab's own list once it has read it (`report`), so
 * a count follows what is added, dismissed or deleted there. A failed read
 * leaves the tabs without their counts: nothing else waits on them.
 */
export function usePromptListCounts(brandId: string | null, version: number) {
  const [counts, setCounts] = useState<ListCounts | null>(null);

  useEffect(() => {
    if (!brandId) return;
    const controller = new AbortController();
    fetch(`/api/prompts/counts?brandId=${encodeURIComponent(brandId)}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (res) => (res.ok ? ((await res.json()) as unknown) : null))
      .then((body) => {
        if (!isListCounts(body)) return;
        setCounts((prev) => ({
          ...(prev?.brandId === brandId ? prev : {}),
          brandId,
          suggestions: body.suggestions,
          topics: body.topics,
        }));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [brandId, version]);

  const report = useCallback(
    (key: 'suggestions' | 'topics', count: number) => {
      if (!brandId) return;
      setCounts((prev) => ({
        ...(prev?.brandId === brandId ? prev : {}),
        brandId,
        [key]: count,
      }));
    },
    [brandId],
  );

  // Another brand's counts never show while the new brand's load.
  const current = counts?.brandId === brandId ? counts : null;
  return { suggestions: current?.suggestions, topics: current?.topics, report };
}

/**
 * The Location filter, in the table's filter row: which tracked location the
 * figures describe. Empty is every location blended.
 */
export function LocationFilter({
  regions,
  value,
  onChange,
}: {
  regions: string[];
  value: string;
  onChange: (region: string) => void;
}) {
  const t = useTranslations('prompts.header.location');
  const locale = useLocale();
  const items = [
    { value: '__all__', label: t('all') },
    ...regions.map((r) => ({ value: r, label: formatRegionDisplay(r, locale) })),
  ];
  return (
    <Select
      value={value || null}
      onValueChange={(v) => onChange(!v || v === '__all__' ? '' : String(v))}
      items={items}
    >
      <SelectTrigger className="h-8 text-xs" aria-label={t('label')}>
        <SelectValue placeholder={t('all')}>
          {(v) => (v && v !== '__all__' ? formatRegionDisplay(String(v), locale) : t('all'))}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * "● 46 / 50 prompt locations used · Plan & usage": the plan's prompt
 * locations, once nearly (amber) or fully (red) used, in the table's status
 * line, so the limit stays in sight with the usage cards folded. Plan &
 * usage goes where the menu's does; without a plan page (self-hosted) the
 * line has no link.
 */
export function LocationsWarningLine({
  warning,
  planHref,
}: {
  warning: LocationsWarning;
  planHref?: string;
}) {
  const t = useTranslations('prompts.header');
  const tUsage = useTranslations('prompts.usage');
  const format = useFormatter();
  const full = warning.tone === 'full';
  return (
    <p
      data-locations-warning={warning.tone}
      className={cn(
        'flex flex-wrap items-center gap-x-1.5 text-xs',
        full ? 'text-red-600 dark:text-red-400' : 'text-amber-700 dark:text-amber-400',
      )}
    >
      <span
        aria-hidden
        className={cn('h-1.5 w-1.5 shrink-0 rounded-full', full ? 'bg-red-500' : 'bg-amber-500')}
      />
      <span className="tabular-nums">
        {t('locationsUsed', {
          used: format.number(warning.used),
          limit: format.number(warning.limit),
        })}
      </span>
      {planHref && (
        <>
          <span aria-hidden>·</span>
          <Link
            href={planHref}
            className="rounded-sm font-medium underline underline-offset-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            {tUsage('planAndUsage')}
          </Link>
        </>
      )}
    </p>
  );
}

/**
 * "● Your plan ended: prompts aren't tracked until you choose a plan · Plan &
 * usage": in place of the prompt locations' count, once the plan ended.
 */
export function PlanEndedLine({ planHref }: { planHref?: string }) {
  const t = useTranslations('prompts.header');
  const tUsage = useTranslations('prompts.usage');
  return (
    <p
      data-plan-ended
      className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground"
    >
      <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/60" />
      <span>{t('planEnded')}</span>
      {planHref && (
        <>
          <span aria-hidden>·</span>
          <Link
            href={planHref}
            className="rounded-sm font-medium underline underline-offset-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            {tUsage('planAndUsage')}
          </Link>
        </>
      )}
    </p>
  );
}

/**
 * "● Volume and competition missing for 2 prompts · Analyze": active prompts
 * without a volume, whose Volume and Competition stay empty until their
 * volume is analyzed. The prompts themselves are tracked (visibility,
 * mentions, citations, positions): only these two columns are missing.
 * Analyze runs the volume analysis for them, as the banner's button did, and
 * says so to a screen reader; it is left out for members, and says so when
 * the month's analyses are used up.
 */
export function NotAnalyzedLine({
  count,
  onAnalyze,
  analyzing = false,
  progress = null,
  limitReached = false,
}: {
  count: number;
  /** Undefined for members, who can't analyze. */
  onAnalyze?: () => void;
  analyzing?: boolean;
  /** The run's own count, once it reports one. */
  progress?: { done: number; total: number } | null;
  /** The month's volume analyses are used up. */
  limitReached?: boolean;
}) {
  const t = useTranslations('prompts.header.notAnalyzed');
  const format = useFormatter();
  return (
    <p
      data-not-analyzed
      className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground"
      title={limitReached ? t('limitHint') : t('hint')}
    >
      <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
      <span>{t('count', { count })}</span>
      {onAnalyze && analyzing ? (
        <>
          <span aria-hidden>·</span>
          <span role="status" className="inline-flex items-center gap-1">
            <Loader2 aria-hidden className="h-3 w-3 animate-spin" />
            {progress
              ? t('analyzingProgress', {
                  done: format.number(progress.done),
                  total: format.number(progress.total),
                })
              : t('analyzing')}
          </span>
        </>
      ) : limitReached ? (
        <>
          <span aria-hidden>·</span>
          <span>{t('limitReached')}</span>
        </>
      ) : onAnalyze ? (
        <>
          <span aria-hidden>·</span>
          <button
            type="button"
            onClick={onAnalyze}
            aria-label={t('analyzeLabel', { count })}
            className="rounded-sm font-medium text-foreground underline underline-offset-2 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            {t('analyze')}
          </button>
        </>
      ) : null}
    </p>
  );
}
