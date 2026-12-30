'use client';

import { useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { actionTexts } from '@/lib/action-center/display';
import { useServerErrorText } from '@/hooks/use-server-error';
import { Plus, StickyNote, Target } from 'lucide-react';
import { toast } from 'sonner';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { numberFormat } from '@/lib/number-format';
import { LOW_SAMPLE_ANSWERS } from '@/lib/insights-summary';
import { dayLabel } from './kpi-format';
import { useUserRole } from '@/hooks/use-user-role';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { setPinnedCompetitors } from '@/lib/actions/brand';
import type { VisibilityRateTrendData } from '@/lib/actions/tracking';
import {
  nextPins,
  trendLines,
  trendMarkers,
  type TrendMarker,
  type TrendMarkerData,
} from '@/lib/insights-trend';
import {
  readTrendView,
  TREND_VIEWS,
  writeTrendView,
  type TrendView,
} from '@/lib/insights-trend-daily';
import { dayInRange, withNote, type BrandNote } from '@/lib/brand-notes';
import { InfoTip } from './_kpi-cards';
import type { BrandGoal } from '@/lib/visibility-goal-read';
import { TrendGoal, TrendGoalDialog } from './_trend-goal';
import { TrendNotesDialog, type NotesView } from './_trend-notes';
import { SEGMENT_ON, SEGMENT_OFF } from '@/components/ui/segmented';

const VisibilityRateTrendChart = dynamic(
  () => import('./_charts').then((m) => m.VisibilityRateTrendChart),
  { ssr: false, loading: () => <Skeleton className="h-[320px] w-full" /> },
);

/**
 * Rolling / Daily (#2371): how the trend's points are scored. A segmented
 * control like the app's other view switches; the choice is kept per browser.
 */
export function TrendViewSwitch({
  view,
  onChange,
}: {
  view: TrendView;
  onChange: (view: TrendView) => void;
}) {
  const t = useTranslations('insights.trend');
  return (
    <div
      role="group"
      aria-label={t('viewLabel')}
      className="inline-flex h-7 rounded-lg border p-0.5 bg-transparent dark:bg-muted/40"
    >
      {TREND_VIEWS.map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={view === v}
          title={t(v === 'daily' ? 'viewDailyHint' : 'viewRollingHint')}
          onClick={() => onChange(v)}
          className={cn(
            'rounded-md px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            view === v ? SEGMENT_ON + ' font-medium' : SEGMENT_OFF,
          )}
        >
          {t(v === 'daily' ? 'viewDaily' : 'viewRolling')}
        </button>
      ))}
    </div>
  );
}

/** The quiet buttons under the chart: Add note, Set a goal. */
const PILL =
  'inline-flex h-6 items-center gap-1 rounded-full border border-dashed px-2 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * The visibility trend card (VIS-007), as in the v2 mockup: the score over
 * the range, your line and the pinned competitors (chips to highlight them,
 * "Pin" to choose up to five, saved on the brand), the Action Center goal,
 * and markers for the days prompts were added and actions were completed
 * (development plan 03): a completed action's marker names it and opens
 * it. The brand's own notes (#4234) are marked the same way; an Admin or a
 * Manager adds them under the chart. Rolling (default) or Daily
 * points (#2371); the headline is the period's score either way.
 */
export function TrendCard({
  brandId,
  data,
  markers,
  rangeLabel,
  answers,
  onPinnedChange,
  onNotesChange,
  goal: brandGoal = null,
  onGoalChange,
  comparedName = null,
  savePins = true,
  className,
}: {
  brandId: string;
  data: VisibilityRateTrendData | null;
  /** Null on the 24h view and when the read failed: no markers, no goal. */
  markers: TrendMarkerData | null;
  /** "last 30 days", "all time", … */
  rangeLabel: string;
  /** The period's answers: under 20 the headline is a low sample (VIS-005). */
  answers?: number;
  onPinnedChange: (pinned: string[]) => void;
  /** Notes can be written here; the range's list after a write. Without it they are read only. */
  onNotesChange?: (notes: BrandNote[]) => void;
  /** The brand's goal with a date (#4235), under the chart; null until read, or where it isn't shown. */
  goal?: BrandGoal | null;
  /** The goal can be set here; called once it changed. Without it the goal is read only. */
  onGoalChange?: () => void;
  /** The period chosen to compare with (#4236): names the dashed line of the trend's `compared`. */
  comparedName?: string | null;
  /**
   * Whether a pin is saved as the brand's (the Overview's pins). A custom
   * dashboard's trend (#3643) keeps its own pins: only onPinnedChange.
   */
  savePins?: boolean;
  className?: string;
}) {
  const t = useTranslations('insights.trend');
  const tKpi = useTranslations('insights.kpi');
  const locale = useLocale();
  const f = numberFormat(locale);
  const { canManage } = useUserRole();
  // A read-only workspace (plan not active): pinning opens the upgrade dialog instead.
  const { guard } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const tTexts = useTranslations('actionCenter.actionTexts');
  const router = useRouter();
  const serverError = useServerErrorText();
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const chartRef = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [notesView, setNotesView] = useState<NotesView | null>(null);
  const tNotes = useTranslations('insights.notes');
  const [goalOpen, setGoalOpen] = useState(false);
  const tGoal = useTranslations('insights.goal');
  const tCompare = useTranslations('insights.compareWith');
  const [view, setView] = useState<TrendView>(() => readTrendView());
  const changeView = (next: TrendView) => {
    setView(next);
    writeTrendView(next);
  };

  if (!data || data.points.length === 0) {
    return (
      <Card className={className}>
        <CardContent className="flex h-[360px] items-center justify-center text-sm text-muted-foreground">
          {t('noData')}
        </CardContent>
      </Card>
    );
  }

  const lines = trendLines(data.entities, data.points, data.pinned);
  const competitors = data.entities.filter((e) => !e.isOwnBrand);
  // The menu edits the lines in view: without pins, the strongest four count
  // as checked, so pinning starts from what the chart shows.
  const onChart = lines.filter((l) => !l.isOwnBrand).map((l) => l.key);

  const togglePin = async (key: string) => {
    const next = nextPins(onChart, key);
    if (saving || !next) return;
    const previous = data.pinned;
    onPinnedChange(next);
    if (!savePins) return;
    setSaving(true);
    try {
      onPinnedChange(await setPinnedCompetitors(brandId, next));
    } catch (err) {
      onPinnedChange(previous);
      toast.error(serverError(err, t('pinFailed')));
    } finally {
      setSaving(false);
    }
  };

  const describe = (m: TrendMarker) => {
    const date = dayLabel(m.day, locale);
    if (m.kind === 'prompts') return t('promptsAdded', { count: m.count, date });
    if (m.kind === 'notes') {
      return m.notes.length === 1
        ? tNotes('marker', { title: m.notes[0].title, date })
        : tNotes('markers', { count: m.notes.length, date });
    }
    return m.actions.length === 1
      ? t('actionCompleted', { title: actionTexts(m.actions[0], tTexts).title, date })
      : t('actionsCompleted', { count: m.actions.length, date });
  };
  // One action opens itself; a day of several opens the completed actions.
  const hrefOf = (m: TrendMarker) =>
    m.kind !== 'actions'
      ? null
      : m.actions.length === 1
        ? `/dashboard/action-center/actions/${m.actions[0].id}`
        : '/dashboard/action-center/actions?status=completed';
  // Every marker is listed below the chart; only those with a point are drawn on it.
  const daily = view === 'daily';
  // `?? []`: a trend read cached before Daily existed has no `daily`.
  const shownPoints = daily ? (data.daily ?? []) : data.points;
  const placed = markers
    ? trendMarkers(markers, shownPoints).map((m) => {
        const href = hrefOf(m);
        return {
          ...m,
          glyph: m.kind === 'prompts' ? '+' : m.kind === 'actions' ? '✓' : '',
          title: describe(m),
          href,
          onOpen: href
            ? () => router.push(href)
            : m.kind === 'notes'
              ? () => setNotesView({ kind: 'day', day: m.day })
              : undefined,
        };
      })
    : [];
  const notes = markers?.notes ?? [];
  // The other period's line, once it has an answer to draw in this view.
  const compared =
    comparedName !== null &&
    (data.compared ?? []).some((p) => (daily ? p.daily : p.rolling) !== null)
      ? {
          name: tCompare('trendLine', {
            brand: lines.find((l) => l.isOwnBrand)?.name ?? '',
            period: comparedName,
          }),
        }
      : null;
  // The latest days with notes are marked; the rest open from "+N notes".
  const unmarkedNotes =
    notes.length - placed.reduce((sum, m) => sum + (m.kind === 'notes' ? m.notes.length : 0), 0);
  // On the 24h view too, charted by run: a note is kept, and marked on the longer ranges.
  const canWriteNotes = canManage && onNotesChange !== undefined;
  const noteSaved = (note: BrandNote) => {
    const inRange =
      markers !== null && dayInRange(note.day, markers.range ?? { from: null, to: null });
    onNotesChange?.(inRange ? withNote(notes, note) : notes.filter((n) => n.id !== note.id));
    // Saved on a day the chart doesn't show: say so, or it looks lost.
    toast.success(tNotes(inRange ? 'saved' : 'savedOutside'));
  };
  const canSetGoal = canManage && onGoalChange !== undefined && brandGoal !== null;
  const openGoal = guard(() => setGoalOpen(true), { action: tActions('setGoal') });
  // The goal's own row names the line it is; without a date, the list does.
  const lineNamed = brandGoal?.goal?.metric === 'ai_visibility';
  const goal =
    markers?.goal != null
      ? { value: markers.goal, label: t('goal', { value: f.number(markers.goal) }) }
      : null;

  return (
    <Card className={className}>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-3xl font-bold tabular-nums">{f.number(data.summary.rate)}</div>
            <div className="text-xs text-muted-foreground">
              {t(daily ? 'subtitlePeriod' : 'subtitle', { range: rangeLabel })}
              {answers !== undefined && answers < LOW_SAMPLE_ANSWERS && (
                <> · {t('lowSample', { count: answers })}</>
              )}
            </div>
            <div className="mt-2">
              <TrendViewSwitch view={view} onChange={changeView} />
            </div>
          </div>
          <div className="flex items-start gap-1">
            <ul className="flex flex-wrap items-center gap-1.5">
              {lines.map((line) => (
                <li
                  key={line.key}
                  tabIndex={0}
                  className="inline-flex h-[26px] cursor-default items-center gap-1.5 rounded-full border px-2.5 text-xs transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  style={{ opacity: hoveredKey !== null && hoveredKey !== line.key ? 0.4 : 1 }}
                  onMouseEnter={() => setHoveredKey(line.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  onFocus={() => setHoveredKey(line.key)}
                  onBlur={() => setHoveredKey(null)}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: line.color }}
                    aria-hidden
                  />
                  <span className={cn(line.isOwnBrand && 'font-medium')}>{line.name}</span>
                </li>
              ))}
              {canManage && competitors.length > 0 && (
                <li data-card-image="skip">
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      disabled={saving}
                      title={t('pinTitle')}
                      className="inline-flex h-[26px] items-center gap-1 rounded-full border border-dashed px-2.5 text-xs text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
                    >
                      <Plus className="h-3 w-3" aria-hidden />
                      {t('pin')}
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="max-h-80 min-w-52 overflow-y-auto">
                      <DropdownMenuGroup>
                        <DropdownMenuLabel>{t('pinMenu')}</DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        {competitors.map((c) => {
                          const checked = onChart.includes(c.key);
                          return (
                            <DropdownMenuCheckboxItem
                              key={c.key}
                              checked={checked}
                              // At least one: an empty list would bring back the
                              // automatic four. A sixth replaces the oldest (nextPins).
                              disabled={saving || (checked && onChart.length === 1)}
                              onCheckedChange={guard(() => togglePin(c.key), {
                                action: tActions('pinCompetitors'),
                              })}
                            >
                              {c.name}
                            </DropdownMenuCheckboxItem>
                          );
                        })}
                      </DropdownMenuGroup>
                      <DropdownMenuSeparator />
                      <div className="px-2 py-1 text-xs text-muted-foreground">{t('pinLimit')}</div>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              )}
            </ul>
            <CardImage card="visibility-trend" title={tKpi('visibility')} chartRef={chartRef} />
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        <div ref={chartRef} data-guide="trend-chart">
          <VisibilityRateTrendChart
            data={data}
            lines={lines}
            markers={placed.filter(
              (m): m is (typeof placed)[number] & { date: string } => m.date !== null,
            )}
            goal={goal}
            hoveredKey={hoveredKey}
            onHover={setHoveredKey}
            view={view}
            period={data.summary.rate}
            comparedName={compared?.name ?? null}
          />
        </div>
        {daily && (
          <div className="space-y-1 text-[11.5px] text-muted-foreground" data-slot="daily-caveat">
            {shownPoints.some((p) => 'lowSample' in p && p.lowSample) && (
              <p className="flex items-center gap-1.5">
                <span
                  className="inline-block h-2 w-2 shrink-0 rounded-full border-[1.5px] border-muted-foreground"
                  aria-hidden
                />
                {t('dailyLowSampleLegend', { count: LOW_SAMPLE_ANSWERS })}
              </p>
            )}
            <p className="flex items-center gap-1.5">
              <span className="tracking-tighter text-muted-foreground/80" aria-hidden>
                · · ·
              </span>
              {t('periodLine', { value: f.number(data.summary.rate) })}
            </p>
            <p>{t('dailyCaveat')}</p>
          </div>
        )}
        {(compared || placed.length > 0 || (goal && !lineNamed) || canWriteNotes || canSetGoal) && (
          <ul className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11.5px] text-muted-foreground">
            {compared && (
              <li data-slot="trend-compared" className="flex items-center gap-1.5">
                <span
                  className="w-4 shrink-0 border-t-2 border-dashed border-foreground/50"
                  aria-hidden
                />
                {compared.name}
                <InfoTip content={tCompare('trendTip')} />
              </li>
            )}
            {placed.map((m) => (
              <li
                key={`${m.kind}-${m.day}`}
                data-slot={`trend-marker-${m.kind}`}
                className="flex items-center gap-1.5"
              >
                {m.kind === 'notes' ? (
                  <StickyNote className="h-3 w-3 shrink-0 text-foreground/70" aria-hidden />
                ) : (
                  <span className="font-semibold text-foreground/70" aria-hidden>
                    {m.glyph}
                  </span>
                )}
                {m.kind === 'notes' ? (
                  <button
                    type="button"
                    onClick={m.onOpen}
                    className="text-start break-words hover:text-foreground hover:underline"
                  >
                    {m.title}
                  </button>
                ) : m.href ? (
                  <Link href={m.href} className="hover:text-foreground hover:underline">
                    {m.title}
                  </Link>
                ) : (
                  m.title
                )}
              </li>
            ))}
            {goal && !lineNamed && (
              <li className="flex items-center gap-1.5">
                <span className="tracking-tighter text-green-600 dark:text-green-500" aria-hidden>
                  - - -
                </span>
                {t('goalLegend')}
              </li>
            )}
            {unmarkedNotes > 0 && (
              <li data-card-image="skip">
                <button
                  type="button"
                  onClick={() => setNotesView({ kind: 'all' })}
                  className="hover:text-foreground hover:underline"
                >
                  {tNotes('more', { count: unmarkedNotes })}
                </button>
              </li>
            )}
            {(canWriteNotes || canSetGoal) && (
              <li data-card-image="skip" className="ms-auto flex flex-wrap items-center gap-1.5">
                {canWriteNotes && (
                  <button
                    type="button"
                    data-action="visibility.addNote"
                    onClick={guard(() => setNotesView({ kind: 'new' }), {
                      action: tActions('writeNotes'),
                    })}
                    className={PILL}
                  >
                    <Plus className="h-3 w-3" aria-hidden />
                    {tNotes('add')}
                  </button>
                )}
                {canSetGoal && !brandGoal.goal && (
                  <button
                    type="button"
                    data-action="visibility.setGoal"
                    onClick={openGoal}
                    className={PILL}
                  >
                    <Target className="h-3 w-3" aria-hidden />
                    {tGoal(brandGoal.scoreTarget === null ? 'set' : 'setDate')}
                  </button>
                )}
              </li>
            )}
          </ul>
        )}
        {brandGoal?.goal && (
          <TrendGoal goal={brandGoal.goal} onEdit={canSetGoal ? openGoal : undefined} />
        )}
        {canSetGoal && (
          <TrendGoalDialog
            brandId={brandId}
            open={goalOpen}
            goal={brandGoal.goal}
            kpiTarget={brandGoal.scoreTarget}
            onClose={() => setGoalOpen(false)}
            onChanged={onGoalChange}
          />
        )}
        <TrendNotesDialog
          brandId={brandId}
          view={notesView}
          notes={notes}
          canEdit={canWriteNotes}
          onClose={() => setNotesView(null)}
          onSaved={noteSaved}
          onDeleted={(id) => onNotesChange?.(notes.filter((n) => n.id !== id))}
        />
      </CardContent>
    </Card>
  );
}
