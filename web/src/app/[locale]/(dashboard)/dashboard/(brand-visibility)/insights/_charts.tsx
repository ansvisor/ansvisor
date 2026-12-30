'use client';

import { useRef, useState, useEffect } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { PLATFORM_LABELS } from '@/config/platform-labels';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  LineChart,
  Line,
  ReferenceLine,
} from 'recharts';
import type {
  ProviderComparisonRow,
  VisibilityTrendPoint,
  VisibilityRateTrendData,
  VisibilityRateTrendEntity,
  SoVByPlatform,
} from '@/lib/actions/tracking';
import { getFaviconUrl } from '@/lib/favicon';
import { trendAxisTop, type TrendLine, type TrendMarker } from '@/lib/insights-trend';
import type { TrendView } from '@/lib/insights-trend-daily';
import { numberFormat } from '@/lib/number-format';
import { formatNumber } from '@/lib/format';
import { dayLabel } from './kpi-format';
import { axisDays } from '@/lib/chart-axis';
import { loneDot } from '@/lib/chart-dot';

// ─── Adaptive Y-axis ─────────────────────────────────────────────────────────
// Visibility scores are theoretically 0–100 but realistic values for most
// brands cluster in the 5–30 band. Pinning the Y-axis to 100 makes bars look
// uniformly stubby and kills the perceived difference between, say, 8 and 22.
// We rescale upward with 30% headroom, but snap to a "nice" tick value so
// gridlines stay clean — and keep a minimum ceiling of 20 so very low values
// don't look absurdly zoomed (a 3-point chart shouldn't fill the canvas).

const NICE_YMAX_STEPS = [20, 25, 30, 40, 50, 60, 80, 100] as const;

function niceVisibilityYMax(values: number[]): number {
  if (values.length === 0) return 20;
  const actualMax = Math.max(0, ...values);
  if (actualMax <= 0) return 20;
  const target = actualMax * 1.3;
  for (const step of NICE_YMAX_STEPS) if (target <= step) return step;
  return 100;
}

// ─── Auto-sizing wrapper ─────────────────────────────────────────────────────
// Replaces ResponsiveContainer which has issues with React 19

function ChartContainer({
  height,
  children,
}: {
  height: number;
  children: (width: number) => React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const update = () => setWidth(el.clientWidth);
    update();

    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={ref} style={{ width: '100%', height }}>
      {width > 0 && children(width)}
    </div>
  );
}

// ─── Custom Tooltips ──────────────────────────────────────────────────────────

/**
 * The visibility trend tooltip's window note (#2371): every point is the
 * rolling window ENDING on its day, not a standalone daily score, and shows
 * the window's answer count. All time has no fixed window: its points cover
 * everything up to their day.
 */
export function TrendWindowNote({
  windowDays,
  answers,
  dateLabel,
}: {
  windowDays: number | null;
  answers: number;
  dateLabel: string;
}) {
  const t = useTranslations('insights.trend');
  return (
    <p className="text-muted-foreground mb-1">
      {windowDays === null
        ? t('windowCumulative', { date: dateLabel, count: answers })
        : t('windowRolling', { days: windowDays, date: dateLabel, count: answers })}
    </p>
  );
}

/**
 * The Daily view's tooltip note (#2371): the point scores that day's answers
 * only, with their count, and says when they are a low sample. A day in the
 * range without answers says so instead of showing a zero.
 */
export function TrendDailyNote({ answers, lowSample }: { answers: number; lowSample: boolean }) {
  const t = useTranslations('insights.trend');
  if (answers === 0) return <p className="text-muted-foreground mb-1">{t('dailyNoAnswers')}</p>;
  return (
    <p className="text-muted-foreground mb-1">
      {t('dailyPoint', { count: answers })}
      {lowSample && (
        <span className="font-medium text-amber-600 dark:text-amber-500">
          {' · '}
          {t('dailyLowSample')}
        </span>
      )}
    </p>
  );
}

function AreaTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { name: string; value: number; color: string }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-background px-3 py-2 shadow-md text-xs">
      <p className="font-medium text-foreground mb-1">{label}</p>
      {payload.map((entry) => (
        <div key={entry.name} className="flex items-center gap-2">
          <span
            className="inline-block h-2 w-2 rounded-full shrink-0"
            style={{ backgroundColor: entry.color }}
          />
          <span className="text-muted-foreground capitalize">{entry.name}:</span>
          <span className="font-medium text-foreground">{entry.value}</span>
        </div>
      ))}
    </div>
  );
}

// ─── Exported Charts ──────────────────────────────────────────────────────────

export function TrendChart({ data }: { data: VisibilityTrendPoint[] }) {
  const t = useTranslations('insights.page');
  const hasCompetitors = data.some((d) => d.competitors !== null);
  // Adaptive Y ceiling (see niceVisibilityYMax): a fixed 0–100 axis flattens
  // realistic low-single-digit visibility averages into a floor-hugging line.
  const yMax = niceVisibilityYMax(
    data.flatMap((d) => [d.score, ...(d.competitors !== null ? [d.competitors] : [])]),
  );

  if (data.length === 0) {
    return (
      <div className="flex items-center justify-center h-[192px] text-sm text-muted-foreground">
        {t('noTrend')}
      </div>
    );
  }

  return (
    <ChartContainer height={192}>
      {(width) => (
        <AreaChart
          width={width}
          height={192}
          data={data}
          margin={{ top: 4, right: 4, left: -24, bottom: 0 }}
        >
          <defs>
            <linearGradient id="gradScore" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#6366f1" stopOpacity={0.2} />
              <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="gradCompetitors" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#94a3b8" stopOpacity={0.15} />
              <stop offset="95%" stopColor="#94a3b8" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" className="stroke-border" vertical={false} />
          <XAxis
            dataKey="date"
            ticks={axisDays(
              data.map((d) => d.date),
              width,
            )}
            tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
            tickLine={false}
            axisLine={false}
            className="fill-muted-foreground"
          />
          <YAxis
            tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
            tickLine={false}
            axisLine={false}
            className="fill-muted-foreground"
            domain={[0, yMax]}
          />
          <Tooltip content={<AreaTooltip />} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
          <Area
            type="monotone"
            dataKey="score"
            name={t('yourBrand')}
            stroke="#6366f1"
            strokeWidth={2}
            fill="url(#gradScore)"
            dot={loneDot(data, 'score', '#6366f1')}
            activeDot={{ r: 4 }}
          />
          {hasCompetitors && (
            <Area
              type="monotone"
              dataKey="competitors"
              name={t('avgCompetitor')}
              stroke="#94a3b8"
              strokeWidth={2}
              fill="url(#gradCompetitors)"
              dot={loneDot(data, 'competitors', '#94a3b8')}
              activeDot={{ r: 4 }}
              strokeDasharray="4 4"
            />
          )}
        </AreaChart>
      )}
    </ChartContainer>
  );
}

// ─── Visibility Rate trend (one line per brand, logo at the line's end) ──────

/** Circle-clipped logo rendered on a line's last data point. */
export function LogoDot(props: {
  cx?: number;
  cy?: number;
  index?: number;
  lastIndex: number;
  color: string;
  logoUrl: string;
  entityKey: string;
  /** The brand, whose initial a saved picture shows when the logo can't be read. */
  name?: string;
  dimmed?: boolean;
  /** Your line: its end logo is ringed in gold, with a soft pulse around it. */
  own?: boolean;
  /**
   * The Daily view marks every day (its line breaks on days without
   * answers, so a lone day would otherwise not show): a filled dot, or a
   * hollow one on a low-sample day.
   */
  lowSampleAt?: (index: number) => boolean;
}) {
  const { cx, cy, index, lastIndex, color, logoUrl, entityKey, dimmed, own, lowSampleAt } = props;
  if (cx == null || cy == null) return <g />;
  if (index !== lastIndex) {
    if (!lowSampleAt || index == null) return <g />;
    const low = lowSampleAt(index);
    return (
      <circle
        cx={cx}
        cy={cy}
        r={low ? 2.5 : 2}
        fill={low ? 'var(--background)' : color}
        stroke={color}
        strokeWidth={low ? 1.5 : 0}
        opacity={dimmed ? 0.25 : 1}
        data-low-sample={low || undefined}
      />
    );
  }
  const r = 11;
  const clipId = `rate-trend-logo-${entityKey}`;
  return (
    <g opacity={dimmed ? 0.25 : 1} data-own-end={own || undefined}>
      {own && (
        <circle
          cx={cx}
          cy={cy}
          r={r + 3}
          fill="none"
          stroke="var(--gold)"
          strokeWidth={1.5}
          className="origin-center [transform-box:fill-box] motion-safe:animate-ping"
          aria-hidden
        />
      )}
      <defs>
        <clipPath id={clipId}>
          <circle cx={cx} cy={cy} r={r - 2.5} />
        </clipPath>
      </defs>
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill="#ffffff"
        stroke={own ? 'var(--gold)' : color}
        strokeWidth={2}
      />
      <image
        href={logoUrl}
        data-logo-name={props.name}
        x={cx - (r - 2.5)}
        y={cy - (r - 2.5)}
        width={(r - 2.5) * 2}
        height={(r - 2.5) * 2}
        clipPath={`url(#${clipId})`}
        preserveAspectRatio="xMidYMid slice"
      />
    </g>
  );
}

/**
 * A marker's badge at the foot of its dashed line: "+" prompts added, "✓"
 * actions completed, a sheet of paper your own notes; the last two open what
 * they mark. Its name is the badge's tooltip; the
 * list under the chart has the same link for the keyboard.
 */
function MarkerBadge({
  viewBox,
  glyph,
  note = false,
  title,
  stack,
  onOpen,
}: {
  viewBox?: { x?: number; y?: number; height?: number };
  glyph: string;
  /** Your own notes: drawn as a sheet of paper in place of the glyph. */
  note?: boolean;
  title: string;
  /** Badges on the same day stack upwards. */
  stack: number;
  onOpen?: () => void;
}) {
  if (viewBox?.x == null || viewBox.y == null || viewBox.height == null) return <g />;
  const cx = viewBox.x;
  const cy = viewBox.y + viewBox.height - 9 - stack * 20;
  return (
    <g
      data-slot="trend-marker-badge"
      className={onOpen ? 'cursor-pointer' : undefined}
      onClick={onOpen}
    >
      <title>{title}</title>
      <circle cx={cx} cy={cy} r={8} className="fill-background stroke-muted-foreground/50" />
      {note ? (
        // lucide's sticky-note, drawn at 9px: an icon component can't be placed in a chart's SVG.
        <g
          transform={`translate(${cx - 4.5} ${cy - 4.5}) scale(0.375)`}
          fill="none"
          strokeWidth={2.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="stroke-foreground"
        >
          <path d="M21 9a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2z" />
          <path d="M15 3v5a1 1 0 0 0 1 1h5" />
        </g>
      ) : (
        <text
          x={cx}
          y={cy + 3.5}
          textAnchor="middle"
          fontSize={10}
          fontWeight={600}
          className="fill-muted-foreground"
        >
          {glyph}
        </text>
      )}
    </g>
  );
}

/** The goal line's label, left-aligned above it: the right end is where the lines' logos sit. */
function GoalLabel({ viewBox, text }: { viewBox?: { x?: number; y?: number }; text: string }) {
  if (viewBox?.x == null || viewBox.y == null) return <g />;
  return (
    <text
      x={viewBox.x + 4}
      y={viewBox.y - 4}
      fontSize={10}
      className="fill-green-600 dark:fill-green-500"
    >
      {text}
    </text>
  );
}

/** The other period's line among a point's values; no competitor's id reads so. */
const COMPARED_KEY = 'compared';

/**
 * The visibility trend (VIS-007): the given lines (yours and the pinned or
 * strongest competitors, colored by the caller), the Action Center goal as a
 * dashed line, and a dashed marker per day prompts were added, actions
 * completed or notes written. Hover state lives with the caller, so its chips highlight lines too.
 */
export function VisibilityRateTrendChart({
  data,
  lines,
  markers,
  goal,
  hoveredKey,
  onHover,
  view = 'rolling',
  period = null,
  comparedName = null,
}: {
  data: VisibilityRateTrendData;
  /**
   * Rolling (default): each point is the trailing window ending on its day.
   * Daily: each day's own answers (#2371).
   */
  view?: TrendView;
  /**
   * Daily view: the selected period's score (the headline), drawn as a
   * muted dotted line so it reads apart from the day points.
   */
  period?: number | null;
  /** Draws the trend's `compared` (#4236) as a dashed line, under this name; none without it. */
  comparedName?: string | null;
  lines: TrendLine<VisibilityRateTrendEntity>[];
  /** Markers placed on a point (`date` set); one with `onOpen` opens what it marks. */
  markers: (TrendMarker & { date: string; glyph: string; title: string; onOpen?: () => void })[];
  goal: { value: number; label: string } | null;
  hoveredKey: string | null;
  onHover: (key: string | null) => void;
}) {
  const daily = view === 'daily';
  const points = daily ? (data.daily ?? []) : data.points;
  const locale = useLocale();
  const f = numberFormat(locale);
  // The points' `date` stays the key markers are placed by; what the axis and
  // tooltip print is the day in the UI's locale (VIS-005).
  const labelOf = new Map(points.map((p) => [p.date, dayLabel(p.day, locale)]));
  const shown = lines.map((line) => ({
    ...line,
    logoUrl: line.logoUrl ?? (line.domain ? getFaviconUrl(line.domain, 64) : ''),
  }));

  const others = new Map(
    comparedName === null
      ? []
      : (data.compared ?? []).map((p) => [p.day, daily ? p.daily : p.rolling] as const),
  );
  const own = shown.find((line) => line.isOwnBrand);
  const chartData = points.map((p) => ({
    [COMPARED_KEY]: others.get(p.day) ?? null,
    date: p.date,
    answers: p.answers,
    lowSample: 'lowSample' in p ? p.lowSample : false,
    ...p.values,
  }));
  const lastIndex = points.length - 1;
  const lowSampleAt = daily ? (i: number) => chartData[i]?.lowSample === true : undefined;
  const periodLine = daily ? period : null;

  // Y axis ticks run 5, 15, 25, … and the top one sits just above the
  // highest score in view, the goal included (a 60 peak → axis ends at 65),
  // so the lines use the full canvas instead of being squashed under an
  // always-100 scale.
  const yTop = trendAxisTop(
    [
      ...shown.flatMap((e) => points.map((p) => p.values[e.key] ?? 0)),
      periodLine ?? 0,
      ...[...others.values()].map((v) => v ?? 0),
    ],
    goal?.value ?? null,
  );
  const yTicks: number[] = [];
  for (let tick = 5; tick <= yTop; tick += 10) yTicks.push(tick);

  // Badges on the same day stack, so a prompt and an action marker don't overlap.
  const stackOf = (i: number) =>
    markers.slice(0, i).filter((m) => m.date === markers[i].date).length;

  return (
    <ChartContainer height={320}>
      {(width) => (
        <LineChart
          width={width}
          height={320}
          data={chartData}
          margin={{ top: 8, right: 26, left: -24, bottom: 0 }}
        >
          <XAxis
            dataKey="date"
            ticks={axisDays(
              points.map((p) => p.date),
              width,
            )}
            tickFormatter={(date: string) => labelOf.get(date) ?? date}
            tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
            tickLine={false}
            axisLine={false}
            className="fill-muted-foreground"
          />
          <YAxis
            domain={[0, yTop]}
            ticks={yTicks}
            tickFormatter={(v: number) => f.number(v)}
            tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
            tickLine={false}
            axisLine={false}
            className="fill-muted-foreground"
          />
          <Tooltip
            isAnimationActive={false}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const ordered = payload
                .filter((entry) => typeof entry.value === 'number')
                .sort((a, b) => ((b.value as number) ?? 0) - ((a.value as number) ?? 0));
              const dateLabel = labelOf.get(String(label)) ?? String(label);
              const point = payload[0]?.payload as
                | { answers?: number; lowSample?: boolean }
                | undefined;
              const pointAnswers = point?.answers ?? 0;
              return (
                <div className="rounded-lg border bg-background px-3 py-2 shadow-md text-xs">
                  <p className="font-medium text-foreground mb-1">{dateLabel}</p>
                  {daily ? (
                    <TrendDailyNote answers={pointAnswers} lowSample={point?.lowSample === true} />
                  ) : (
                    <TrendWindowNote
                      windowDays={data.windowDays}
                      answers={pointAnswers}
                      dateLabel={dateLabel}
                    />
                  )}
                  {ordered.map((entry) => {
                    const entity =
                      entry.dataKey === COMPARED_KEY
                        ? { key: COMPARED_KEY, name: comparedName, color: own?.color }
                        : shown.find((e) => e.key === entry.dataKey);
                    if (!entity) return null;
                    return (
                      <div key={entity.key} className="flex items-center gap-2">
                        <span
                          className="inline-block h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: entity.color }}
                        />
                        <span className="text-muted-foreground">{entity.name}:</span>
                        <span className="font-medium text-foreground">
                          {typeof entry.value === 'number' ? f.number(entry.value) : entry.value}
                        </span>
                      </div>
                    );
                  })}
                </div>
              );
            }}
          />
          {periodLine != null && (
            <ReferenceLine
              y={periodLine}
              className="stroke-muted-foreground/60"
              strokeDasharray="1 3"
            />
          )}
          {goal && (
            <ReferenceLine
              y={goal.value}
              className="stroke-green-600 dark:stroke-green-500"
              strokeDasharray="4 4"
              label={<GoalLabel text={goal.label} />}
            />
          )}
          {markers.map((m, i) => (
            <ReferenceLine
              key={`${m.kind}-${m.day}`}
              x={m.date}
              className="stroke-muted-foreground/40"
              strokeDasharray="2 3"
              label={
                <MarkerBadge
                  glyph={m.glyph}
                  note={m.kind === 'notes'}
                  title={m.title}
                  stack={stackOf(i)}
                  onOpen={m.onOpen}
                />
              }
            />
          ))}
          {others.size > 0 && (
            <Line
              type="monotone"
              dataKey={COMPARED_KEY}
              stroke={own?.color}
              strokeOpacity={hoveredKey !== null ? 0.15 : 0.5}
              strokeWidth={2}
              strokeDasharray="6 4"
              dot={false}
              activeDot={{ r: 3 }}
              isAnimationActive={false}
            />
          )}
          {/* Render order = z-order: lines are drawn lowest-rate first so
              when end-of-line logos overlap, the higher rate sits on top.
              A hovered line always wins. */}
          {[...shown]
            .sort((a, b) => {
              if (a.key === hoveredKey) return 1;
              if (b.key === hoveredKey) return -1;
              return (
                (points[lastIndex]?.values[a.key] ?? 0) - (points[lastIndex]?.values[b.key] ?? 0)
              );
            })
            .map((entity) => {
              const dimmed = hoveredKey !== null && hoveredKey !== entity.key;
              // Yours leads in ink; a competitor stays faint grey until hovered (idea 7).
              const hovered = entity.key === hoveredKey;
              const opacity = dimmed ? 0.15 : entity.isOwnBrand || hovered ? 1 : 0.55;
              return (
                <Line
                  key={entity.key}
                  type="monotone"
                  dataKey={entity.key}
                  stroke={entity.color}
                  strokeOpacity={opacity}
                  strokeWidth={entity.isOwnBrand ? 2.75 : hovered ? 2.25 : 1.5}
                  isAnimationActive={false}
                  onMouseEnter={() => onHover(entity.key)}
                  onMouseLeave={() => onHover(null)}
                  dot={
                    <LogoDot
                      lastIndex={lastIndex}
                      color={entity.color}
                      logoUrl={entity.logoUrl}
                      name={entity.name}
                      entityKey={entity.key}
                      dimmed={dimmed}
                      own={entity.isOwnBrand}
                      lowSampleAt={lowSampleAt}
                    />
                  }
                  activeDot={{ r: 3 }}
                />
              );
            })}
        </LineChart>
      )}
    </ChartContainer>
  );
}

// ─── Share of Voice Charts ───────────────────────────────────────────────────

export function ShareOfVoicePlatformChart({
  data,
  overallSov,
}: {
  data: SoVByPlatform[];
  overallSov: number;
}) {
  const t = useTranslations('insights.page');
  if (data.length === 0) {
    return (
      <div className="flex items-center justify-center h-[280px] text-sm text-muted-foreground">
        {t('noShareOfVoice')}
      </div>
    );
  }

  const palette = [
    '#6366f1',
    '#8b5cf6',
    '#3b82f6',
    '#22c55e',
    '#f97316',
    '#f59e0b',
    '#06b6d4',
    '#ec4899',
  ];

  const chartData = data.map((d, index) => ({
    ...d,
    fill: palette[index % palette.length],
    voiceMentions: d.brandMentions + d.competitorMentions,
  }));
  const totalVoiceMentions = chartData.reduce((sum, d) => sum + d.voiceMentions, 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="text-center">
        <div className="text-4xl font-bold tabular-nums">{overallSov}%</div>
        <div className="text-xs text-muted-foreground mt-0.5">{t('overallShareOfVoice')}</div>
      </div>

      <ChartContainer height={200}>
        {(width) => {
          const size = Math.min(width, 220);
          return (
            <PieChart width={width} height={200}>
              <Pie
                data={chartData}
                cx={width / 2}
                cy={100}
                innerRadius={size * 0.28}
                outerRadius={size * 0.44}
                paddingAngle={2}
                dataKey="voiceMentions"
                nameKey="provider"
              >
                {chartData.map((entry) => (
                  <Cell key={entry.provider} fill={entry.fill} stroke="none" />
                ))}
              </Pie>
              <Tooltip
                isAnimationActive={false}
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const p = payload[0].payload as SoVByPlatform & {
                    fill: string;
                    voiceMentions: number;
                  };
                  const platformShare =
                    totalVoiceMentions > 0 ? (p.voiceMentions / totalVoiceMentions) * 100 : 0;
                  return (
                    <div className="rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-sm max-w-[240px]">
                      <div className="font-medium">{p.provider}</div>
                      <div className="text-muted-foreground">
                        {t.rich('sovTooltip', {
                          sov: p.sov.toFixed(1),
                          brand: formatNumber(p.brandMentions),
                          total: formatNumber(p.voiceMentions),
                          strong: (chunks) => (
                            <span className="font-medium text-foreground">{chunks}</span>
                          ),
                        })}
                      </div>
                      <div className="mt-1 text-muted-foreground">
                        {t('sovSlice', {
                          share: platformShare.toFixed(1),
                          provider: p.provider,
                        })}
                      </div>
                    </div>
                  );
                }}
              />
            </PieChart>
          );
        }}
      </ChartContainer>

      <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5">
        {chartData.map((d) => (
          <li key={d.provider} className="flex items-center gap-2 text-xs">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-sm"
              style={{ background: d.fill }}
              aria-hidden
            />
            <span className="truncate text-foreground">{d.provider}</span>
            <span className="ml-auto tabular-nums text-muted-foreground">{d.sov.toFixed(1)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
