'use client';

import { useSentimentShown } from '@/components/brand-visibility/use-sentiment-shown';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocale, useTranslations } from 'next-intl';
import { Skeleton } from '@/components/ui/skeleton';
import {
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Eye,
  Filter,
  HelpCircle,
  Layers,
  Link2,
  ListOrdered,
  MessageCircle,
  MessagesSquare,
  PieChart,
  Pin,
  Quote,
  Sigma,
  Smile,
  Target,
  Trophy,
  Globe,
  type LucideIcon,
} from 'lucide-react';
import { CardImageRow } from '@/components/card-image';
import { toast } from 'sonner';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { numberFormat } from '@/lib/number-format';
import { LOW_SAMPLE_ANSWERS } from '@/lib/insights-summary';
import type {
  CompetitorComparisonData,
  CoverageKpi,
  InsightsSummary,
  ShareOfVoiceData,
  TrackedPromptsKpi,
  VisibilityRateTrendData,
} from '@/lib/actions/tracking';
import type { PromptComparison } from '@/lib/insights-same-prompts';
import type { KpiSeriesDay } from '@/lib/insights-kpis';
import {
  DEFAULT_KPI_PINS,
  KPI_PINS_STORAGE_KEY,
  kpiRail,
  normalizeKpiPins,
  placeTrackedAnswers,
  toggleKpiPin,
  TRACKED_ANSWERS_PLACED_KEY,
  type KpiKey,
} from '@/lib/insights-kpi-pins';
import { readKpiPins, saveKpiPins } from '@/lib/actions/kpi-pins';
import {
  actionsHrefForKpi,
  CARD_ACTION_KPI,
  type OpenActionCounts,
} from '@/lib/insights-kpi-actions';
import {
  atLeastCount,
  changeFrom,
  changeWords,
  countChange,
  lowerIsGood,
  namedRate,
  signedChange,
  signedValue,
  TONE_TEXT,
  upIsGood,
  type Change,
  type Tone,
  rateSamples,
  type RateSample,
} from './kpi-format';
import { FormulaDialog, type FormulaSection } from './_formula-dialog';
import { comparedCard, type Compared } from './compare-format';
import { isFirstMeasurement } from './summary-format';

// ─── Info tooltip ─────────────────────────────────────────────────────────────

/** Half the tooltip's width (w-56, 224px) and an 8px margin from the window's edge. */
const INFO_TIP_HALF_WIDTH = 120;

/** How a card's number was worked out, from its own figures: a heading, then a sum a line. */
export interface TipMath {
  title: string;
  lines: string[];
}

export function InfoTip({ content, math }: { content: string; math?: TipMath | null }) {
  const t = useTranslations('insights.page');
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const tooltipId = useId();

  function show() {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    // Centred on the icon, but kept on screen: an icon by the window's edge
    // (a table's last column) would push half the tooltip past it.
    const x = Math.min(
      Math.max(r.left + r.width / 2, INFO_TIP_HALF_WIDTH),
      window.innerWidth - INFO_TIP_HALF_WIDTH,
    );
    setPos({ x, y: r.bottom + 6 });
  }

  function hide() {
    setPos(null);
  }

  return (
    <>
      <span
        ref={ref}
        tabIndex={0}
        role="img"
        data-card-image="skip"
        aria-label={t('moreInfo')}
        aria-describedby={pos ? tooltipId : undefined}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onKeyDown={(e) => {
          if (e.key === 'Escape') hide();
        }}
        className="inline-flex items-center cursor-help rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <HelpCircle className="h-3 w-3 text-muted-foreground/60 hover:text-muted-foreground transition-colors" />
      </span>
      {pos &&
        createPortal(
          <div
            id={tooltipId}
            role="tooltip"
            style={{ left: pos.x, top: pos.y, transform: 'translateX(-50%)' }}
            className="pointer-events-none fixed z-[9999] w-56 rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md"
          >
            {content}
            {math && (
              <div data-slot="tip-math" className="mt-2 border-t pt-2">
                <p className="font-medium">{math.title}</p>
                {math.lines.map((line) => (
                  <p key={line} className="mt-0.5 tabular-nums text-muted-foreground">
                    {line}
                  </p>
                ))}
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

// ─── Card parts ───────────────────────────────────────────────────────────────

/**
 * A daily sparkline. Days without a value are skipped; fewer than two
 * points draw nothing. Grey normally, red when the card's change is bad.
 */
export function Sparkline({
  values,
  bad,
  tint,
}: {
  values: (number | null)[];
  bad: boolean;
  /** The card's colour: the line in it over a soft fill down to the card's foot. */
  tint?: KpiTint;
}) {
  const points = values
    .map((v, i) => (v === null ? null : { i, v }))
    .filter((p): p is { i: number; v: number } => p !== null);
  if (points.length < 2) return <div className={tint ? 'h-10' : 'h-6'} aria-hidden />;
  const min = Math.min(...points.map((p) => p.v));
  const max = Math.max(...points.map((p) => p.v));
  const last = values.length - 1 || 1;
  const coords = points
    .map(({ i, v }) => {
      const x = (i / last) * 100;
      const y = max === min ? 12 : 22 - ((v - min) / (max - min)) * 20;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  if (tint) {
    const first = coords.split(' ')[0].split(',')[0];
    const last = coords.split(' ').at(-1)!.split(',')[0];
    return (
      <svg
        viewBox="0 0 100 24"
        preserveAspectRatio="none"
        data-slot="kpi-spark-fill"
        className={cn(
          '-mx-4 h-10 w-[calc(100%+2rem)]',
          // On the rail the line takes the card's tone, never red: the change pill says up or down.
          tint.line,
        )}
        aria-hidden
      >
        <polygon
          points={`${first},24 ${coords} ${last},24`}
          fill="currentColor"
          fillOpacity={0.16}
        />
        <polyline
          points={coords}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 100 24"
      preserveAspectRatio="none"
      className={cn(
        'h-6 w-full',
        bad ? 'text-red-500 dark:text-red-400' : 'text-muted-foreground/50',
      )}
      aria-hidden
    >
      <polyline
        points={coords}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/** A card's look on the rail: its top stripe, its title, its dot, its line. */
export interface KpiTint {
  card: string;
  ink: string;
  dot: string;
  line: string;
}

/**
 * The rail's cards (owner's Option C, 21 Dec 2026): a plain card (white, the
 * dark card on the dark theme) with a thin stripe along its top, the title and
 * its dot in the same colour, lightened on the dark theme. The colour follows
 * the card's change (the owner, same day): green when it got better, orange
 * when it got worse, yellow when it held; a card that shows no change (Tracked
 * prompts, or no earlier period) has a colour of its own. The number stays in
 * the ink; the change pill still says up or down.
 */
export const KPI_TREND_TINTS = {
  good: {
    card: 'before:absolute before:inset-x-0 before:top-0 before:h-[3px] before:bg-[#2f9e6a]',
    ink: 'text-[#2f9e6a] dark:text-[color-mix(in_srgb,#2f9e6a_45%,white)]',
    dot: 'bg-[#2f9e6a]',
    line: 'text-[#2f9e6a] dark:text-[color-mix(in_srgb,#2f9e6a_45%,white)]',
  },
  bad: {
    card: 'before:absolute before:inset-x-0 before:top-0 before:h-[3px] before:bg-[#e07a2f]',
    ink: 'text-[#e07a2f] dark:text-[color-mix(in_srgb,#e07a2f_45%,white)]',
    dot: 'bg-[#e07a2f]',
    line: 'text-[#e07a2f] dark:text-[color-mix(in_srgb,#e07a2f_45%,white)]',
  },
  neutral: {
    card: 'before:absolute before:inset-x-0 before:top-0 before:h-[3px] before:bg-[#d4a72c]',
    // Yellow text is hard to read on white: a darker yellow for the title and line.
    ink: 'text-[#9a7612] dark:text-[color-mix(in_srgb,#d4a72c_45%,white)]',
    dot: 'bg-[#d4a72c]',
    line: 'text-[#9a7612] dark:text-[color-mix(in_srgb,#d4a72c_45%,white)]',
  },
  none: {
    card: 'before:absolute before:inset-x-0 before:top-0 before:h-[3px] before:bg-[#5f7f9a]',
    ink: 'text-[#5f7f9a] dark:text-[color-mix(in_srgb,#5f7f9a_45%,white)]',
    dot: 'bg-[#5f7f9a]',
    line: 'text-[#5f7f9a] dark:text-[color-mix(in_srgb,#5f7f9a_45%,white)]',
  },
} as const satisfies Record<Tone | 'none', KpiTint>;

/** On the rail: the card's colour follows its change (KPI_TREND_TINTS). */
export const TREND_TINT = 'trend';

/** A card that never shows a change: always the colour of its own. */
const NO_CHANGE_CARDS: ReadonlySet<KpiKey> = new Set(['trackedPrompts']);

const tintOf = (key: KpiKey): KpiTint | typeof TREND_TINT =>
  NO_CHANGE_CARDS.has(key) ? KPI_TREND_TINTS.none : TREND_TINT;

/** The change as a pill: green up, red down, neutral at ±0, with dark-theme pairs. */
const DELTA_PILL: Record<Tone, string> = {
  good: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  bad: 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  neutral: 'bg-muted text-muted-foreground',
};

/** The plan's prompt locations as a fill bar: amber from 80%, red when full. */
function QuotaBar({ used, limit, label }: { used: number; limit: number; label: string }) {
  const pct = Math.min(100, Math.round((used / limit) * 100));
  return (
    <div
      role="img"
      aria-label={label}
      data-card-image="skip"
      className="my-[9px] h-1.5 overflow-hidden rounded-full bg-muted"
    >
      <div
        className={cn(
          'h-full rounded-full',
          used >= limit ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-foreground/60',
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

interface MetricCardProps {
  label: string;
  tooltip: string;
  /** Under the tooltip's words: the sum behind the number. */
  math?: TipMath | null;
  icon: LucideIcon;
  value: React.ReactNode;
  delta?: Change | null;
  /** Beside the value, smaller: "of 36 site pages". */
  unit?: React.ReactNode;
  sub?: React.ReactNode;
  /** The line is about the plan, not the brand: the row's picture, often sent to clients, leaves it out. */
  subAboutPlan?: boolean;
  spark?: (number | null)[] | null;
  quota?: { used: number; limit: number; label: string } | null;
  /** In place of the sparkline, like Mentions' sentiment split. */
  footer?: React.ReactNode;
  onClick?: () => void;
  clickLabel?: string;
  /** Opens Formulas on this card's section; the button's accessible name. */
  onFormula?: () => void;
  formulaLabel?: string;
  /** "Based on N answers · See answers": the answers behind the number. */
  answers?: { text: string; action: string; label: string; onSee: () => void } | null;
  /**
   * "N open actions · View →" at the card's foot: the Actions list on the
   * KPI this card measures (lib/insights-kpi-actions.ts). Shown from one.
   */
  openActions?: { text: string; action: string; label: string; onOpen: () => void } | null;
  /** Compact: a smaller card under the main ones, with less padding and a smaller value. */
  size?: 'default' | 'compact';
  /** On the rail: the card's stripe and a filled line (KpiTint), or TREND_TINT for its change's. */
  tint?: KpiTint | typeof TREND_TINT;
  /**
   * The page's main number (the owner's mockup, idea 6): its card takes the
   * warm light in its corner; the number keeps its colour. One a page.
   */
  main?: boolean;
  /**
   * Pin or unpin the card in the Overview's row: the button shows on hover
   * (always under "Show all"); a pinned card's place, 1 to 5, while open.
   */
  pin?: {
    pinned: boolean;
    label: string;
    onToggle: () => void;
    order?: number;
    alwaysShown?: boolean;
  };
}

/** One KPI card, as in the v2 mockup: label, value with its change, a line of context, a sparkline. */
export function MetricCard({
  label,
  tooltip,
  math,
  icon: Icon,
  value,
  delta,
  unit,
  sub,
  spark,
  subAboutPlan = false,
  quota,
  footer,
  onClick,
  clickLabel,
  onFormula,
  formulaLabel,
  answers,
  openActions,
  size = 'default',
  main = false,
  pin,
  tint: tintProp,
}: MetricCardProps) {
  const clickable = typeof onClick === 'function';
  const compact = size === 'compact';
  // On the rail the colour follows the change: none shown, the card's own.
  const tint = tintProp === TREND_TINT ? KPI_TREND_TINTS[delta ? delta.tone : 'none'] : tintProp;
  return (
    <Card
      data-kpi-size={compact ? 'compact' : undefined}
      data-kpi-main={main ? '' : undefined}
      onClick={onClick}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-label={clickable ? clickLabel : undefined}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
      data-kpi-pinned={pin?.pinned ? '' : undefined}
      className={cn(
        'group relative flex min-w-0 flex-col rounded-xl px-4',
        compact ? 'gap-1 pt-2.5 pb-2' : 'gap-1.5 pt-3.5 pb-2.5',
        tint && ['overflow-hidden', tint.card],
        clickable &&
          'cursor-pointer transition-colors hover:border-foreground/30 hover:bg-accent/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      )}
    >
      <div
        className={cn(
          'flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider',
          tint ? tint.ink : 'text-muted-foreground',
        )}
      >
        {tint && (
          <span
            data-slot="kpi-tone-dot"
            className={cn('h-1.5 w-1.5 shrink-0 rounded-full', tint.dot)}
            aria-hidden
          />
        )}
        {/* Up to two lines, broken between words, never mid-word; the full
            text on hover. A narrow card (sidebar and Chat open) cut it to
            "MENTIO…" on one line (owner, 24 Dec 2026). */}
        <span data-slot="kpi-label" className="line-clamp-2 min-w-0" title={label}>
          {label}
        </span>
        <InfoTip content={tooltip} math={math} />
        {onFormula && (
          <button
            type="button"
            aria-label={formulaLabel}
            title={formulaLabel}
            data-slot="kpi-formula"
            // Inside a clickable card: open Formulas, not the card's own page.
            onClick={(e) => {
              e.stopPropagation();
              onFormula();
            }}
            onKeyDown={(e) => e.stopPropagation()}
            className="inline-flex items-center rounded-sm text-muted-foreground/60 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Sigma className="h-3 w-3" aria-hidden />
          </button>
        )}
        <span className="flex-1" />
        {pin && (
          <button
            type="button"
            aria-label={pin.label}
            aria-pressed={pin.pinned}
            title={pin.label}
            data-slot="kpi-pin"
            // Inside a clickable card: pin it, not open its page.
            onClick={(e) => {
              e.stopPropagation();
              pin.onToggle();
            }}
            onKeyDown={(e) => e.stopPropagation()}
            className={cn(
              'inline-flex h-5 shrink-0 items-center gap-0.5 rounded-sm px-0.5 text-muted-foreground transition-opacity hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              pin.alwaysShown ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
            )}
          >
            {pin.order !== undefined && (
              <span className="text-[10px] font-semibold tabular-nums">{pin.order}</span>
            )}
            <Pin className={cn('h-3 w-3', pin.pinned && 'fill-current')} aria-hidden />
          </button>
        )}
        <span className="relative flex h-4 w-4 items-center justify-center">
          <Icon
            className={cn(
              'h-3.5 w-3.5 text-muted-foreground transition-opacity',
              clickable && 'group-hover:opacity-0',
            )}
          />
          {clickable && (
            <ArrowUpRight
              className="absolute h-4 w-4 text-foreground opacity-0 transition-opacity group-hover:opacity-100"
              aria-hidden
            />
          )}
        </span>
      </div>
      <div className="flex items-baseline gap-2">
        <span
          className={cn(
            'font-semibold leading-tight tracking-tight tabular-nums',
            compact ? 'text-xl' : 'text-[28px]',
            // Never red or green: a coloured number reads as a fall or a rise.
            tint && 'text-foreground',
          )}
        >
          {value}
        </span>
        {unit && <span className="text-sm text-muted-foreground tabular-nums">{unit}</span>}
        {delta && (
          <span
            data-slot="kpi-delta"
            data-tone={delta.tone}
            className={cn(
              'text-xs font-medium tabular-nums',
              tint ? ['rounded-full px-1.5 py-0.5', DELTA_PILL[delta.tone]] : TONE_TEXT[delta.tone],
            )}
          >
            {delta.text}
          </span>
        )}
      </div>
      {/* The card's lines wrap between words, never cut: on a page narrowed by
          the sidebar and Chat they read "You appear in 247 of 2,3…" (owner,
          24 Dec 2026). */}
      <div
        data-slot="kpi-sub"
        data-card-image={subAboutPlan ? 'skip' : undefined}
        className="break-words text-xs text-muted-foreground"
        title={typeof sub === 'string' ? sub : undefined}
      >
        {sub}
      </div>
      {footer ? (
        footer
      ) : quota ? (
        <QuotaBar used={quota.used} limit={quota.limit} label={quota.label} />
      ) : (
        <Sparkline values={spark ?? []} bad={delta?.tone === 'bad'} tint={tint} />
      )}
      {answers && (
        <div className="-mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1 text-[11px] text-muted-foreground">
          <span data-slot="kpi-answers-text" className="min-w-0 break-words">
            {answers.text}
          </span>
          <span aria-hidden data-card-image="skip">
            ·
          </span>
          <button
            type="button"
            aria-label={answers.label}
            data-slot="kpi-see-answers"
            // Inside a clickable card: open the answers, not the card's own action.
            onClick={(e) => {
              e.stopPropagation();
              answers.onSee();
            }}
            onKeyDown={(e) => e.stopPropagation()}
            className="shrink-0 rounded-sm font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {answers.action}
          </button>
        </div>
      )}
      {openActions && (
        <button
          type="button"
          aria-label={openActions.label}
          data-slot="kpi-open-actions"
          // Inside a clickable card: open the actions, not the card's own page.
          onClick={(e) => {
            e.stopPropagation();
            openActions.onOpen();
          }}
          onKeyDown={(e) => e.stopPropagation()}
          // Edge to edge along the card's foot, as the mockup's bar; at the foot
          // of a card stretched to its row, so a row's bars line up.
          className={cn(
            '-mx-4 mt-auto flex min-w-0 items-center gap-2 rounded-b-xl border-t px-4 text-start text-xs transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            compact ? '-mb-2 py-1.5' : '-mb-2.5 py-2',
          )}
        >
          <span
            data-slot="kpi-open-actions-text"
            className="min-w-0 break-words text-muted-foreground"
          >
            {openActions.text}
          </span>
          <span className="ms-auto inline-flex shrink-0 items-center gap-1 font-medium text-foreground">
            {openActions.action}
            <ArrowRight className="h-3 w-3 rtl:rotate-180" aria-hidden />
          </span>
        </button>
      )}
    </Card>
  );
}

// ─── The rail ─────────────────────────────────────────────────────────────────

/**
 * A card's place on the rail: as many cards as fit by the row's own width,
 * two, three, four, then five. Its card stretches to the row's height. Never
 * wider than its share, so a long title (the AI Traffic page's, in Turkish)
 * goes onto a second line, not a wider card. Each card keeps ~15rem, room
 * for "TRACKED AI ANSWERS" and its icons on one line, so every number on
 * the row sits at the same height: three from 48rem, four from 64rem, five
 * from 80rem. With the sidebar and Chat open the title was cut to
 * "MENTIO…" (owner, 24 Dec 2026).
 */
export const KPI_RAIL_ITEM =
  'flex min-w-0 shrink-0 basis-[calc((100%-0.75rem)/2)] snap-start @3xl:basis-[calc((100%-1.5rem)/3)] @5xl:basis-[calc((100%-2.25rem)/4)] @7xl:basis-[calc((100%-3rem)/5)] [&>*]:flex-1';

/**
 * The cards on one row that slides sideways (owner's mockup, 21 Dec 2026):
 * as many as fit, by the row's own width, and round arrow buttons at its
 * ends to slide to the rest. An arrow is dimmed at its end of the row, and
 * neither shows when every card fits. Each card goes in a KPI_RAIL_ITEM;
 * the AI Traffic page's cards use it too.
 */
export function KpiRail({
  children,
  onMore,
}: {
  children: React.ReactNode;
  /** Whether cards wait past the end, as the rail is measured and scrolled. */
  onMore?: (more: boolean) => void;
}) {
  const t = useTranslations('insights.kpi');
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });
  const railId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const max = el.scrollWidth - el.clientWidth;
      // Right to left, scrollLeft runs from 0 down to −max.
      const at = Math.abs(el.scrollLeft);
      setEdges({ start: at <= 1, end: at >= max - 1 });
    };
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => {
      el.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => onMore?.(!edges.end), [onMore, edges.end]);

  const slide = (dir: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    const rtl = getComputedStyle(el).direction === 'rtl';
    // Most of a view at a time, so the card at the edge stays in sight.
    el.scrollBy?.({ left: dir * (rtl ? -1 : 1) * el.clientWidth * 0.8, behavior: 'smooth' });
  };
  const fits = edges.start && edges.end;
  const arrow = (dir: 1 | -1) => {
    const atEnd = dir === -1 ? edges.start : edges.end;
    const Icon = dir === -1 ? ChevronLeft : ChevronRight;
    return (
      <button
        type="button"
        data-slot={dir === -1 ? 'kpi-rail-prev' : 'kpi-rail-next'}
        aria-label={t(dir === -1 ? 'railPrev' : 'railNext')}
        aria-controls={railId}
        disabled={atEnd}
        onClick={() => slide(dir)}
        className={cn(
          // Black with a white arrow, so it stands out over the cards (owner,
          // 22 Dec 2026); the theme's primary, so it turns light in dark mode.
          'absolute top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md transition-opacity hover:bg-primary/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-0',
          dir === -1 ? '-start-3' : '-end-3',
        )}
      >
        <Icon className="h-4 w-4 rtl:rotate-180" aria-hidden />
      </button>
    );
  };
  return (
    <div data-slot="kpi-rail" className="@container relative">
      {!fits && arrow(-1)}
      <div
        ref={ref}
        id={railId}
        data-slot="kpi-row-main"
        data-card-image="wrap"
        className="flex snap-x snap-mandatory gap-3 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {children}
      </div>
      {!fits && arrow(1)}
    </div>
  );
}

// ─── The cards ────────────────────────────────────────────────────────────────

interface KpiRowsProps {
  summary: InsightsSummary;
  trend: VisibilityRateTrendData | null;
  /** The trend's read failed and the page is reading it again: loading, not "No data". */
  trendPending?: boolean;
  trackedPrompts: TrackedPromptsKpi | null;
  coverage: CoverageKpi | null;
  sov: ShareOfVoiceData | null;
  competitors: CompetitorComparisonData | null;
  comparison: PromptComparison | null;
  series: KpiSeriesDay[] | null;
  /**
   * Visibility's breakdown (Mentions opens its own page), or on its Answers
   * tab the answers behind Visibility or Mentions.
   */
  onBreakdown: (metric: 'visibility' | 'mentions', tab?: 'answers') => void;
  onNavigate: (path: string) => void;
  /** The Mentions page on the same range and filters, for the Mentions and Net sentiment cards. */
  mentionsHref?: string;
  /** Open actions by the KPI each serves; a card shows its count from one. */
  openActions?: OpenActionCounts | null;
  /**
   * The brand's figures are old (lib/brand-freshness): the day they are from
   * (null when not known) and whether tracking is paused. No card shows a
   * change; the cards that would say what it is against say the day instead.
   */
  stale?: { day: string | null; paused: boolean } | null;
  /**
   * The brand's first days (lib/insights-first-days): no card shows a change
   * or a sparkline, and "vs previous period" reads "first measurement".
   */
  firstDays?: boolean;
  /**
   * The AI model filter's platform name when it isn't "All": every card then
   * counts that platform's answers only, and says so, so "240+ answers" isn't
   * read as every platform's. With onAllPlatforms, a button clears the filter.
   */
  platform?: string | null;
  onAllPlatforms?: () => void;
  /** The period chosen to compare with (#4236): each card then shows both periods' figures. */
  compared?: Compared | null;
  /**
   * One card alone, without the rail, pins or the platform note: a custom
   * dashboard's KPI widget (#3643) shows the same card the Overview does.
   */
  only?: KpiKey | null;
}

/**
 * The Insights KPI cards (VIS-003) on one rail (owner's mockup, 21 Dec
 * 2026): the person's pinned cards first (Tracked prompts, Tracked AI
 * answers, Visibility, Mentions and Citations until they pin), then share of
 * voice and the rates, and Net sentiment last. Changes are against the
 * previous period; the values themselves cover every prompt in the window.
 */
export function KpiRows({
  summary,
  trend,
  trendPending = false,
  trackedPrompts,
  coverage,
  sov,
  competitors,
  comparison,
  series,
  onBreakdown,
  onNavigate,
  mentionsHref = '/dashboard/mentions',
  openActions = null,
  stale = null,
  firstDays = false,
  platform = null,
  onAllPlatforms,
  compared = null,
  only = null,
}: KpiRowsProps) {
  const t = useTranslations('insights.kpi');
  const tChange = useTranslations('metrics.change');
  const words = changeWords(tChange);
  const tCompare = useTranslations('insights.compareWith');
  const locale = useLocale();
  const f = numberFormat(locale);
  const none = t('noData');
  const pct = (n: number | null) => (n === null ? none : f.percent(n));
  // Answers came in, but none names the brand: the cards that measure how
  // it is named say so, not "No data", which reads as nothing arriving.
  const unnamed = summary.totalResults > 0 && summary.mentioningResults === 0;
  const named = (value: React.ReactNode, sub: React.ReactNode) =>
    unnamed ? { value: t('notNamedYet'), sub: t('notNamedSub') } : { value, sub };

  // Every rate comes with its sample size (VIS-005): in the tooltip, and
  // under 20 answers as "Low sample" on the context line, with no change
  // shown for so few answers. A card without a value has nothing to qualify.
  const samples = rateSamples(summary);
  const low = (s: RateSample) => s.count < LOW_SAMPLE_ANSWERS;
  // The answers in the period are never an exact number (owner, 14 Dec
  // 2026): "Based on 1.6K+ answers", as on Tracked AI answers.
  const rateTip = (tip: string, s: RateSample) =>
    `${tip} ${t(`sampleTip.${s.of}`, { count: s.count, shown: atLeastCount(s.count, locale) })}`;
  const rateSub = (s: RateSample, sub: React.ReactNode, hasValue = true) =>
    hasValue && low(s)
      ? t(s.of === 'links' ? 'lowSampleLinks' : 'lowSample', { count: s.count })
      : sub;
  // A brand's first measurement has no earlier period: no card shows a
  // change, and Tracked prompts no "+N" new prompts (every prompt is new).
  // Nor do figures that are old: nothing came in since to move them.
  // Nor in a brand's first days: a day or two compare next to nothing.
  const first = isFirstMeasurement({ comparison }) || stale !== null || firstDays;
  const changeOf = (delta: Change | null) => (first ? null : delta);
  const rateDelta = (s: RateSample, delta: Change | null) => (low(s) ? null : changeOf(delta));
  const neutral = (delta: Change | null): Change | null => delta && { ...delta, tone: 'neutral' };
  // A share's change as what it was (#3815): "up from 11%", never "+5 pts".
  const share = (current: number | null, change: number | null): Change | null =>
    changeFrom(current, change, words, { percent: true, locale });
  // A count's change as how many were won or lost (#3815): "1.7K fewer";
  // the exact numbers and the percent go in the tooltip.
  const countTip = (
    tip: string,
    current: number,
    previous: number | null,
    pctChange: number | null,
  ) =>
    previous === null || pctChange === null || first
      ? tip
      : `${tip} ${t('countTip', {
          previous: f.number(previous),
          current: f.number(current),
          percent: upIsGood(pctChange, { percent: true, locale })!.text,
        })}`;
  // How often AI answers name the brand, beside the score (#3815): "Named in 1 in 5 AI answers."
  const namedLine = (() => {
    const rate = namedRate(summary.mentioningResults, summary.totalResults, locale);
    return rate
      ? tChange(
          'namedIn',
          rate.kind === 'oneIn'
            ? { kind: 'oneIn', n: rate.n }
            : { kind: 'share', share: rate.share },
        )
      : null;
  })();

  // "How is this calculated?" on each card with a Formulas section: the
  // dialog opens on that section, with the card's sample size when it has one.
  const [formula, setFormula] = useState<FormulaSection | null>(null);
  // Cards wait past the rail's end: the title says how to see them.
  const [more, setMore] = useState(false);
  const formulaFor = (section: FormulaSection, metric: string) => ({
    onFormula: () => setFormula(section),
    formulaLabel: t('howCalculated', { metric }),
  });
  // "Based on N answers · See answers": the panel's Answers tab, for the
  // answers each card counts. Nothing to list without any.
  const seeAnswers = (metric: 'visibility' | 'mentions', count: number, text: string) =>
    count > 0
      ? {
          text,
          action: t('seeAnswers'),
          label: t('seeAnswersLabel', { metric: t(metric) }),
          onSee: () => onBreakdown(metric, 'answers'),
        }
      : null;
  // "N open actions · View →" on a card with a KPI of its own and open work.
  const actionsFor = (card: KpiKey): MetricCardProps['openActions'] => {
    const kpi = CARD_ACTION_KPI[card];
    const count = kpi ? (openActions?.[kpi] ?? 0) : 0;
    if (!kpi || count === 0) return null;
    return {
      text: t('openActions', { count }),
      action: t('openActionsView'),
      label: t('openActionsLabel', { count, metric: t(card) }),
      onOpen: () => onNavigate(actionsHrefForKpi(kpi)),
    };
  };
  const formulaSamples: Partial<Record<FormulaSection, RateSample>> = {
    visibility: samples.visibility,
    sentiment: samples.netSentiment,
    position: samples.avgPosition,
    citationRate: samples.citationRate,
    firstPlace: samples.firstPlace,
    citationShare: samples.citationShare,
    shareOfVoice: samples.shareOfVoice,
  };

  const own = competitors?.brands.findIndex((b) => b.isOwnBrand) ?? -1;
  const visibilitySub =
    competitors && own >= 0
      ? t('rankOf', { rank: f.number(own + 1), count: f.number(competitors.brands.length) })
      : coverage
        ? t('appearedIn', {
            visible: f.number(coverage.visiblePrompts),
            active: f.number(coverage.activePrompts),
          })
        : null;
  // Under a change, what it is against; nothing without one. Old figures say their day.
  const vsPrevious = (change: number | null) =>
    stale
      ? stale.day && t('asOf', { date: stale.day })
      : firstDays
        ? t('firstMeasurement')
        : change === null || first
          ? null
          : t('vsPrevious');

  const quota =
    trackedPrompts && trackedPrompts.quotaLimit !== -1
      ? { used: trackedPrompts.quotaUsed, limit: trackedPrompts.quotaLimit }
      : null;
  const trackedSub = !trackedPrompts
    ? null
    : stale?.paused
      ? // Paused: none of them is tracked now, whatever the plan leaves.
        t('trackingPaused')
      : !quota
        ? t('unlimited', { count: trackedPrompts.quotaUsed })
        : quota.used > quota.limit
          ? // Only after a downgrade or a lowered limit: adding stops at the limit.
            t('overLimit', { count: quota.used - quota.limit })
          : quota.used === quota.limit
            ? t('limitReached')
            : t('slotsLeft', { count: quota.limit - quota.used });

  // No small daily line in a brand's first days: a point or two draw nothing worth reading.
  const daily = <K extends keyof KpiSeriesDay>(key: K) =>
    series && !firstDays ? series.map((d) => d[key] as number | null) : null;

  // The person's row (profiles.kpi_pins), this browser's copy first so the
  // row doesn't move when the profile answers. A row pinned before Tracked
  // AI answers existed gets it after Tracked prompts, once: this browser
  // then remembers, so unpinning it sticks. (Another browser that never
  // placed it places it once more.)
  const placedBefore = () => {
    try {
      return localStorage.getItem(TRACKED_ANSWERS_PLACED_KEY) === '1';
    } catch {
      return true;
    }
  };
  const [pins, setPins] = useState<KpiKey[]>(() => {
    try {
      const local = normalizeKpiPins(
        JSON.parse(localStorage.getItem(KPI_PINS_STORAGE_KEY) ?? 'null'),
      );
      if (!local) return [...DEFAULT_KPI_PINS];
      return (!placedBefore() && placeTrackedAnswers(local)) || local;
    } catch {
      return [...DEFAULT_KPI_PINS];
    }
  });
  useEffect(() => {
    // One card alone has no row, so it needs no pins.
    if (only) return;
    let live = true;
    void readKpiPins().then((saved) => {
      if (!live || !saved) return;
      const placed = placedBefore() ? null : placeTrackedAnswers(saved);
      const row = placed ?? saved;
      setPins(row);
      try {
        localStorage.setItem(KPI_PINS_STORAGE_KEY, JSON.stringify(row));
        localStorage.setItem(TRACKED_ANSWERS_PLACED_KEY, '1');
      } catch {}
      if (placed) void saveKpiPins(placed);
    });
    return () => {
      live = false;
    };
  }, [only]);
  // No Net sentiment card, pinned or not, when staff turned the brand's
  // sentiment off (00622): every answer is saved neutral then.
  const sentimentShown = useSentimentShown();
  const hidden = (key: KpiKey) => !sentimentShown && key === 'netSentiment';
  // Every card on one rail: the pinned first, Net sentiment last (owner, 21 Dec 2026).
  const rail = kpiRail(pins).filter((key) => !hidden(key));
  const togglePin = (key: KpiKey) => {
    const change = toggleKpiPin(pins, key);
    const name = t(key);
    if (change.kind === 'kept') {
      toast(t('pinKeepOne'));
      return;
    }
    setPins(change.pins);
    try {
      localStorage.setItem(KPI_PINS_STORAGE_KEY, JSON.stringify(change.pins));
    } catch {}
    void saveKpiPins(change.pins);
    toast(
      change.kind === 'unpinned'
        ? t('unpinned', { metric: name })
        : change.replaced
          ? t('pinnedReplaced', { metric: name, replaced: t(change.replaced) })
          : t('pinned', { metric: name }),
    );
  };
  const pinFor = (key: KpiKey, pinned: boolean) => ({
    pinned,
    alwaysShown: false,
    label: t(pinned ? 'unpinLabel' : 'pinLabel', { metric: t(key) }),
    onToggle: () => togglePin(key),
  });

  // A period chosen to compare with (#4236): the change and the line under it
  // are both periods' figures. Tracked prompts and answers aren't compared.
  const comparedFor = (
    key: KpiKey,
  ): Partial<Pick<MetricCardProps, 'sub' | 'delta' | 'tooltip'>> => {
    if (!compared || stale || firstDays) return {};
    if (key === 'trackedPrompts') return { delta: null };
    if (key === 'trackedAnswers') return { delta: null, sub: t('trackedAnswersSub') };
    // Counts have no sample to be low, and Coverage counts prompts.
    const sample =
      key === 'mentions' || key === 'citations' || key === 'coverage' ? null : samples[key];
    return {
      ...comparedCard(compared, key, {
        t: tCompare,
        words,
        locale,
        low: sample !== null && low(sample),
      }),
      // Its own words, not the previous period's counts.
      ...(key === 'mentions' ? { tooltip: tCompare('mentionsTip') } : {}),
      ...(key === 'citations' ? { tooltip: tCompare('citationsTip') } : {}),
    };
  };

  // The twelve cards, by key; the row and "Show all" place them.
  const CARDS: Record<
    KpiKey,
    (
      extra: Pick<MetricCardProps, 'pin' | 'size' | 'openActions' | 'tint'> &
        Partial<Pick<MetricCardProps, 'sub' | 'delta' | 'tooltip'>>,
    ) => React.ReactElement
  > = {
    visibility: (extra) => (
      <MetricCard
        main
        label={t('visibility')}
        tooltip={[namedLine, rateTip(t('visibilityTip'), samples.visibility)]
          .filter(Boolean)
          .join(' ')}
        icon={Eye}
        // No trend read: "No data", never a 0 that reads as a score.
        value={
          trend ? (
            f.number(trend.summary.rate)
          ) : trendPending ? (
            <Skeleton data-slot="kpi-pending" className="h-9 w-24" />
          ) : (
            none
          )
        }
        unit={trend ? tChange('outOf100') : undefined}
        delta={rateDelta(
          samples.visibility,
          changeFrom(trend?.summary.rate ?? null, trend?.summary.change ?? null, words, { locale }),
        )}
        // The rank stays beside a short mark (the count is in the tooltip):
        // the card is narrow, and the leaderboard is marked too.
        sub={
          trend && low(samples.visibility)
            ? visibilitySub
              ? `${visibilitySub} · ${t('lowSampleShort')}`
              : t('lowSample', { count: samples.visibility.count })
            : visibilitySub
        }
        spark={trend && !firstDays ? trend.points.map((p) => p.values.you ?? null) : null}
        onClick={() => onBreakdown('visibility')}
        {...formulaFor('visibility', t('visibility'))}
        answers={seeAnswers(
          'visibility',
          summary.totalResults,
          t('basedOnAnswers', {
            count: summary.totalResults,
            shown: atLeastCount(summary.totalResults, locale),
          }),
        )}
        clickLabel={t('viewBreakdown', { metric: t('visibility') })}
        {...extra}
      />
    ),
    mentions: (extra) => (
      <MetricCard
        label={t('mentions')}
        tooltip={countTip(
          t('mentionsTip'),
          summary.totalMentions,
          summary.prevMentions,
          summary.mentionsChange,
        )}
        icon={MessageCircle}
        value={f.compact(summary.totalMentions)}
        delta={changeOf(
          summary.mentionsChange === null
            ? null
            : countChange(summary.totalMentions, summary.prevMentions, words, locale),
        )}
        sub={vsPrevious(summary.mentionsChange)}
        spark={daily('mentions')}
        onClick={() => onNavigate(mentionsHref)}
        clickLabel={t('openMentions')}
        {...formulaFor('mentions', t('mentions'))}
        answers={seeAnswers(
          'mentions',
          summary.mentioningResults,
          t('answersNameYou', { count: summary.mentioningResults }),
        )}
        {...extra}
      />
    ),
    citations: (extra) => (
      <MetricCard
        label={t('citations')}
        tooltip={countTip(
          t('citationsTip'),
          summary.totalCitations,
          summary.prevCitations,
          summary.citationsChange,
        )}
        icon={Quote}
        value={f.compact(summary.totalCitations)}
        delta={changeOf(
          summary.citationsChange === null
            ? null
            : countChange(summary.totalCitations, summary.prevCitations, words, locale),
        )}
        sub={vsPrevious(summary.citationsChange)}
        spark={daily('citations')}
        // The card counts the brand's own citations: Citations on Brand.
        onClick={() => onNavigate('/dashboard/citations?scope=own')}
        clickLabel={t('openCitations')}
        {...formulaFor('citations', t('citations'))}
        {...extra}
      />
    ),
    netSentiment: (extra) => (
      <MetricCard
        label={t('netSentiment')}
        tooltip={rateTip(t('netSentimentTip'), samples.netSentiment)}
        icon={Smile}
        {...named(
          summary.netSentiment === null ? none : signedValue(summary.netSentiment, locale),
          rateSub(
            samples.netSentiment,
            summary.netSentiment === null
              ? null
              : t('sentimentSplit', {
                  positive: f.percent(summary.positiveSentimentPct),
                  negative: f.percent(summary.negativeSentimentPct ?? 0),
                }),
            summary.netSentiment !== null,
          ),
        )}
        delta={rateDelta(
          samples.netSentiment,
          changeFrom(summary.netSentiment, summary.netSentimentChange, words, { locale }),
        )}
        spark={daily('netSentiment')}
        onClick={() => onNavigate(mentionsHref)}
        clickLabel={t('openSentiment')}
        {...formulaFor('sentiment', t('netSentiment'))}
        {...extra}
      />
    ),
    trackedPrompts: (extra) => (
      <MetricCard
        label={t('trackedPrompts')}
        tooltip={
          quota
            ? t('trackedPromptsTip', {
                used: f.number(quota.used),
                limit: f.number(quota.limit),
              })
            : t('trackedPromptsTipUnlimited')
        }
        icon={Layers}
        value={f.number(trackedPrompts?.activeInPeriod ?? 0)}
        delta={
          comparison && comparison.newPrompts > 0 && !first
            ? { text: signedChange(comparison.newPrompts, locale), tone: 'neutral' }
            : null
        }
        sub={trackedSub}
        subAboutPlan={!stale?.paused}
        quota={
          quota
            ? {
                ...quota,
                label: t('quotaLabel', {
                  used: f.number(quota.used),
                  limit: f.number(quota.limit),
                }),
              }
            : null
        }
        onClick={() => onNavigate('/dashboard/prompts')}
        clickLabel={t('openPrompts')}
        {...extra}
      />
    ),
    trackedAnswers: (extra) => (
      <MetricCard
        label={t('trackedAnswers')}
        tooltip={t('trackedAnswersTip')}
        icon={MessagesSquare}
        // Never the exact count (owner, 14 Dec 2026): rounded down, such
        // as "19K+".
        value={atLeastCount(summary.totalResults, locale)}
        // More answers come from more prompts or platforms, neither good
        // nor bad in itself: a neutral change, as Tracked prompts' new ones.
        delta={changeOf(
          neutral(upIsGood(summary.answersChange ?? null, { percent: true, locale })),
        )}
        // A platform filter: whose answers these are comes before what they're against.
        sub={
          platform
            ? t('platformOnly', { platform })
            : (vsPrevious(summary.answersChange ?? null) ?? t('trackedAnswersSub'))
        }
        onClick={() => onBreakdown('visibility', 'answers')}
        clickLabel={t('openAnswers')}
        {...extra}
      />
    ),
    coverage: (extra) => (
      <MetricCard
        label={t('coverage')}
        tooltip={t('coverageTip')}
        icon={Target}
        value={pct(coverage?.value ?? null)}
        delta={changeOf(share(coverage?.value ?? null, coverage?.change ?? null))}
        // Coverage counts prompts, and its line already gives them.
        sub={
          coverage
            ? t('coverageSub', {
                visible: f.number(coverage.visiblePrompts),
                active: f.number(coverage.activePrompts),
              })
            : null
        }
        spark={daily('coverage')}
        {...formulaFor('coverage', t('coverage'))}
        {...extra}
      />
    ),
    shareOfVoice: (extra) => (
      <MetricCard
        label={t('shareOfVoice')}
        tooltip={rateTip(t('shareOfVoiceTip'), samples.shareOfVoice)}
        icon={PieChart}
        value={pct(sov ? sov.overallSov : null)}
        delta={rateDelta(
          samples.shareOfVoice,
          share(sov ? sov.overallSov : null, sov?.overallSovChange ?? null),
        )}
        sub={rateSub(samples.shareOfVoice, t('shareOfVoiceSub'), !!sov)}
        spark={daily('shareOfVoice')}
        {...formulaFor('shareOfVoice', t('shareOfVoice'))}
        {...extra}
      />
    ),
    avgPosition: (extra) => (
      <MetricCard
        label={t('avgPosition')}
        tooltip={rateTip(t('avgPositionTip'), samples.avgPosition)}
        icon={ListOrdered}
        {...named(
          summary.avgPosition === null ? none : `#${f.number(summary.avgPosition)}`,
          rateSub(samples.avgPosition, t('avgPositionSub'), summary.avgPosition !== null),
        )}
        delta={rateDelta(samples.avgPosition, lowerIsGood(summary.avgPositionChange, locale))}
        spark={daily('avgPosition')}
        {...formulaFor('position', t('avgPosition'))}
        {...extra}
      />
    ),
    citationRate: (extra) => (
      <MetricCard
        label={t('citationRate')}
        tooltip={rateTip(t('citationRateTip'), samples.citationRate)}
        icon={Link2}
        value={pct(summary.citationRate)}
        delta={rateDelta(
          samples.citationRate,
          share(summary.citationRate, summary.citationRateChange),
        )}
        sub={rateSub(samples.citationRate, t('citationRateSub'), summary.citationRate !== null)}
        spark={daily('citationRate')}
        {...formulaFor('citationRate', t('citationRate'))}
        {...extra}
      />
    ),
    firstPlace: (extra) => (
      <MetricCard
        label={t('firstPlace')}
        tooltip={rateTip(t('firstPlaceTip'), samples.firstPlace)}
        icon={Trophy}
        {...named(
          pct(summary.firstPlace),
          rateSub(samples.firstPlace, t('firstPlaceSub'), summary.firstPlace !== null),
        )}
        delta={rateDelta(samples.firstPlace, share(summary.firstPlace, summary.firstPlaceChange))}
        spark={daily('firstPlace')}
        {...formulaFor('firstPlace', t('firstPlace'))}
        {...extra}
      />
    ),
    citationShare: (extra) => (
      <MetricCard
        label={t('citationShare')}
        tooltip={rateTip(t('citationShareTip'), samples.citationShare)}
        icon={Globe}
        value={pct(summary.citationShare)}
        delta={rateDelta(
          samples.citationShare,
          share(summary.citationShare, summary.citationShareChange),
        )}
        sub={rateSub(samples.citationShare, t('citationShareSub'), summary.citationShare !== null)}
        spark={daily('citationShare')}
        // Who else the answers cite: Citations on every domain.
        onClick={() => onNavigate('/dashboard/citations')}
        clickLabel={t('openCitationShare')}
        {...formulaFor('citationShare', t('citationShare'))}
        {...extra}
      />
    ),
  };

  if (only) {
    if (hidden(only)) return null;
    return (
      <>
        {CARDS[only]({ openActions: actionsFor(only), tint: tintOf(only) })}
        <FormulaDialog
          open={formula !== null}
          onOpenChange={(next) => {
            if (!next) setFormula(null);
          }}
          section={formula}
          samples={formulaSamples}
        />
      </>
    );
  }

  return (
    <section aria-label={t('sectionLabel')}>
      <CardImageRow
        card="overview-figures"
        className="flex flex-col gap-3"
        hint={more ? t('railHint') : undefined}
      >
        {platform && (
          <div
            data-slot="kpi-platform-note"
            className="-mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground"
          >
            <Filter className="h-3 w-3 shrink-0" aria-hidden />
            <span>
              <span className="font-medium text-foreground">{t('platformOnly', { platform })}</span>
              {' · '}
              {t('platformNote', { platform })}
            </span>
            {onAllPlatforms && (
              <button
                type="button"
                data-slot="kpi-all-platforms"
                onClick={onAllPlatforms}
                className="rounded-sm font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t('showAllPlatforms')}
              </button>
            )}
          </div>
        )}
        <KpiRail onMore={setMore}>
          {rail.map((key) => (
            <div key={key} data-slot="kpi-rail-item" className={KPI_RAIL_ITEM}>
              {CARDS[key]({
                // Net sentiment stays last, so it has no pin to move it forward.
                pin: key === 'netSentiment' ? undefined : pinFor(key, pins.includes(key)),
                openActions: actionsFor(key),
                // Its group's tone; only the change pill is green or red.
                tint: tintOf(key),
                ...comparedFor(key),
              })}
            </div>
          ))}
        </KpiRail>
      </CardImageRow>

      <FormulaDialog
        open={formula !== null}
        onOpenChange={(next) => {
          if (!next) setFormula(null);
        }}
        section={formula}
        samples={formulaSamples}
      />
    </section>
  );
}
