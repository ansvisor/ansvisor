'use client';

import { isValidElement, useEffect, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  Banknote,
  Flag,
  Globe,
  LayoutGrid,
  MousePointerClick,
  PieChart,
  Timer,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { CardImageRow } from '@/components/card-image';
import type { DateRangePreset } from '@/components/filters/date-range-filter';
import {
  type TrafficDateWindow,
  type TrafficGoogleTotals,
  type TrafficSources,
  type TrafficSummary,
} from '@/lib/actions/traffic';
import { useGaAmount } from '@/lib/use-ga-amount';
import { formatNumber, intlLocaleOf } from '@/lib/format';
import { LOW_SAMPLE_VISITS, visitChange } from '@/lib/traffic-change';
import {
  formatGoogleDays,
  formatRatio,
  formatShare,
  gscLatestDays,
  isShortRange,
  organicRatio,
} from '@/lib/traffic-kpis';
import { getPlatformName, isNamedPlatform } from '@/lib/traffic-platforms';
import { googleSourceStatus, TRAFFIC_SECTION_SOURCES } from '@/lib/traffic-sources';
import {
  KPI_RAIL_ITEM,
  KPI_TREND_TINTS,
  KpiRail,
  MetricCard,
  TREND_TINT,
  type KpiTint,
} from '../(brand-visibility)/insights/_kpi-cards';
import { SummaryLine } from './_summary-line';
import { SourceKpiCard } from './_source-gate';
import { getTrafficGoogleTotals } from '@/lib/traffic-reads';
import { fromKeptRead } from '@/lib/traffic-read-cache';
import { useRangeReady } from './_range-ready';
import type { Change } from '../(brand-visibility)/insights/kpi-format';
import {
  AI_SALES_ID,
  AiPurchasesCard,
  AiValueCard,
  AiValueSection,
  SellingAssistantsCard,
  changeTint,
  useChangeDelta,
  type SalesView,
} from './_ai-value';
import { aiValueMode, isRevenueMode } from '@/lib/traffic-ai-value';
import { utcDay } from '@/lib/dates';

type CardHead = { label: string; tooltip: string; icon: LucideIcon };
/** A card's figures; `tint` only when its stripe isn't its change's (a Low sample). */
type CardBody = {
  value: string;
  delta?: Change | null;
  sub?: ReactNode;
  tint?: KpiTint | typeof TREND_TINT;
};
type GaTotals = NonNullable<TrafficGoogleTotals['ga']>;

/** A Google card while its numbers load, or when they failed to. */
const PENDING: CardBody = { value: '—' };

/** A link-styled button inside a card's sub-line. */
function SubAction({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="font-medium text-foreground underline underline-offset-2"
    >
      {children}
    </button>
  );
}

/**
 * The AI Traffic page's KPI cards (AT-017, spec §3.2), on the rail of
 * Visibility's Overview: one row that slides sideways, each card with a
 * stripe in its change's colour. In order:
 *
 * 1. AI-referred visits, top platform and platforms, from the tracking
 *    snippet; and AI share of traffic: those visits against every session
 *    Google Analytics recorded on the same days ("0.5% · 4 of 812 sessions").
 * 2. From Google Analytics, engaged visits and key events from AI; from
 *    Google Search Console, Google clicks. The spec's AI Overviews card waits
 *    for Google to expose that report (§10.1), so the row has three.
 *
 * A Google card whose source has no data yet shows the compact connection
 * state instead (AT-016). Comparisons with Google organic come with AT-005.
 */
export function TrafficKpis({
  brandId,
  dateWindow,
  preset,
  summary,
  summaryLoading,
  sources,
  sourcesFailed,
  canConnect,
  onConnected,
  onRangeChange,
  rangeLabel,
  queriesRevision = 0,
  conversionsOn = false,
  valueActions,
}: {
  brandId: string;
  dateWindow: TrafficDateWindow;
  preset: DateRangePreset;
  summary: TrafficSummary | null;
  /** The summary is still the previous range's while a new one loads. */
  summaryLoading: boolean;
  /** The Google sources' states; null while they load. */
  sources: TrafficSources | null;
  /** The states couldn't be read: try the numbers anyway, as the GA card does. */
  sourcesFailed: boolean;
  canConnect: boolean;
  onConnected: () => void;
  /** Switches the page's range, for "see 30d". */
  onRangeChange: (preset: DateRangePreset) => void;
  /** The page's own words for the range, for the summary line (AT-007). */
  rangeLabel: string;
  /** Bumped when Google queries were tracked: the summary line counts them again. */
  queriesRevision?: number;
  /**
   * The brand has conversions from AI visits on: the first card reads the
   * snippet's and Shopify's orders and conversions even without Analytics.
   */
  conversionsOn?: boolean;
  /** The "Revenue from AI" table's export buttons. */
  valueActions?: ReactNode;
}) {
  const t = useTranslations('traffic.kpis');
  const tPage = useTranslations('traffic');
  const tVisits = useTranslations('traffic.visits');
  const tPlatforms = useTranslations('traffic.platforms');
  const tValue = useTranslations('traffic.aiValue');
  const gaAmount = useGaAmount();
  const locale = intlLocaleOf(useLocale());
  const delta = useChangeDelta();
  // The tab picked in the section under the cards; the Purchases card picks it too.
  const [salesView, setSalesView] = useState<SalesView | null>(null);

  const sourceReady = (state: TrafficSources['ga'] | undefined) =>
    state ? googleSourceStatus(state) === 'connected' : sourcesFailed;
  const gaReady = sourceReady(sources?.ga);
  const gscReady = sourceReady(sources?.gsc);
  const latestDays = gscLatestDays(preset);
  const key = [
    brandId,
    dateWindow.dateFrom,
    dateWindow.dateTo,
    gaReady,
    gscReady,
    latestDays,
    conversionsOn,
  ].join('|');
  const reads = gaReady || gscReady || conversionsOn;
  // The loaded totals carry the request they answer, as on the GA card, so
  // no loading flag is reset inside the effect. Totals for another range
  // show as "—" until the new ones arrive, and AI share of traffic waits for
  // the summary too: it divides one range's visits by the same range's
  // sessions, and either one from the old range would give a wrong share.
  // Back on its tab, it starts on what it read a moment ago (traffic-read-cache.ts).
  const [loaded, setLoaded] = useState<{ key: string; totals: TrafficGoogleTotals | null } | null>(
    () =>
      reads
        ? fromKeptRead(
            'googleTotals',
            [
              brandId,
              dateWindow,
              { ga: gaReady, gsc: gscReady, gscLatestDays: latestDays, value: true },
            ],
            (totals: TrafficGoogleTotals) => ({ key, totals }),
          )
        : null,
  );

  useEffect(() => {
    if (!reads) return;
    let cancelled = false;
    getTrafficGoogleTotals(brandId, dateWindow, {
      ga: gaReady,
      gsc: gscReady,
      gscLatestDays: latestDays,
      // What AI visits are worth, in the same read (the first card and the section).
      value: true,
    })
      .then((totals) => {
        if (!cancelled) setLoaded({ key, totals });
      })
      .catch((err) => {
        // Best effort: these cards add to the page and must not take it down.
        console.error('Failed to load the Google totals:', err);
        if (!cancelled) setLoaded({ key, totals: null });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, dateWindow, gaReady, gscReady, latestDays, key, reads]);
  useRangeReady('kpis', !reads || loaded?.key === key);

  const totalVisits = summary?.totalVisits ?? 0;
  const totalVisitsPrev = summary?.totalVisitsPrev ?? 0;
  const totalPageviews = summary?.totalPageviews ?? 0;
  const analyticsDays = summary?.analyticsDays.length ?? 0;
  // From the summary, not the selected range: while a new range loads, the
  // numbers on screen are still the previous range's.
  const comparable = summary?.hasPreviousPeriod ?? false;
  // The most visits among the platforms it can name, as the summary line and
  // the weekly e-mail pick it: a key only the public beacon sent isn't one.
  const topPlatform = summary?.platformBreakdown.find(
    (p) => p.visits > 0 && isNamedPlatform(p.platform),
  );
  // Its visits through a surface, most first, as the platform table lists them.
  const topSurface = topPlatform?.surfaces[0];
  const totals = loaded?.key === key ? loaded.totals : null;
  const ga = totals?.ga ?? null;
  const gsc = totals?.gsc ?? null;
  // What AI visits are worth: undefined while it loads, null when it failed.
  const value = loaded?.key === key ? (loaded.totals?.value ?? null) : undefined;
  const wonDeals = loaded?.key === key ? (loaded.totals?.wonDeals ?? null) : null;
  // Analytics counts when it's connected, or when its state couldn't be read.
  const valueMode = value ? aiValueMode(value, { gaConnected: gaReady }) : null;
  const valueRange = {
    since: utcDay(dateWindow.dateFrom) ?? null,
    until: utcDay(dateWindow.dateTo) ?? new Date().toISOString().slice(0, 10),
    label: rangeLabel,
  };

  /** A Google card's compact state while its source has no data yet; null once it has. */
  const gate = (section: keyof typeof TRAFFIC_SECTION_SOURCES, card: CardHead) => {
    const provider = TRAFFIC_SECTION_SOURCES[section];
    const state = provider === 'google-analytics' ? sources?.ga : sources?.gsc;
    if (!state || googleSourceStatus(state) === 'connected') return null;
    return (
      <SourceKpiCard
        {...card}
        provider={provider}
        state={state}
        canConnect={canConnect}
        onConnected={onConnected}
      />
    );
  };

  /** An Analytics card's numbers: "—" while they load, and a note when the days have none. */
  const fromGa = (fill: (totals: GaTotals) => CardBody): CardBody =>
    !ga ? PENDING : ga.sessions === 0 ? { value: '—', sub: t('noRangeData') } : fill(ga);

  const aiRevenue = {
    label: tValue('aiRevenue'),
    tooltip: tValue('aiRevenueTip'),
    icon: Banknote,
  };
  // Without Analytics, the connect card, unless the snippet's orders or
  // conversions give the first card something to show.
  const revenueGate = gate('aiRevenue', aiRevenue);
  const valueCard =
    revenueGate &&
    (value === undefined ? !conversionsOn : valueMode === null || valueMode === 'none') ? (
      revenueGate
    ) : (
      <AiValueCard
        value={value}
        mode={valueMode}
        range={valueRange}
        gaConnected={gaReady}
        // The page's visits are the snippet's alone when Analytics filled no day.
        snippetVisits={summary && analyticsDays === 0 ? totalVisits : null}
        wonDeals={wonDeals}
      />
    );

  const aiShare = { label: t('aiShare'), tooltip: t('aiShareTip'), icon: PieChart };
  const engaged = { label: t('engaged'), tooltip: t('engagedTip'), icon: Timer };
  const keyEvents = { label: t('keyEvents'), tooltip: t('keyEventsTip'), icon: Flag };
  const clicks = {
    label: t('googleClicks'),
    tooltip: t('googleClicksTip'),
    icon: MousePointerClick,
  };

  const clicksBody = (): CardBody => {
    if (!gsc) return PENDING;
    const days = formatGoogleDays(gsc.since, gsc.until, locale);
    const change = visitChange(gsc.clicks, gsc.prevClicks ?? 0, {
      comparable: gsc.prevClicks !== null,
    });
    return {
      value: formatNumber(gsc.clicks),
      delta: delta(change),
      tint: changeTint(change),
      sub:
        // Short ranges read Google's latest reported hours or days (§3.01),
        // the ones it is still counting marked provisional (00685).
        gsc.hourly
          ? t('latestHours')
          : latestDays === 1
            ? t(gsc.provisionalFrom ? 'latestDayProvisional' : 'latestDay', { days })
            : latestDays
              ? t(gsc.provisionalFrom ? 'latestDaysProvisional' : 'latestDays', { days })
              : gsc.prevClicks === null
                ? t('allTime')
                : t('clicksPrevious', { previous: gsc.prevClicks }),
    };
  };

  // Analytics' sessions for the summary line: undefined while they load,
  // null without Analytics, so the line never states a fact from a source
  // that isn't connected (§3.8b rule 5).
  const visitsChange = visitChange(totalVisits, totalVisitsPrev, { comparable });

  const gaSessions = !gaReady
    ? null
    : loaded?.key === key
      ? (loaded.totals?.ga?.sessions ?? null)
      : undefined;

  return (
    <div className="space-y-3">
      <CardImageRow
        card="ai-traffic-figures"
        title={tPage('title')}
        stale={summaryLoading}
        className="space-y-3"
      >
        <SummaryLine
          brandId={brandId}
          dateWindow={dateWindow}
          rangeLabel={rangeLabel}
          summary={summary}
          summaryLoading={summaryLoading}
          gaSessions={gaSessions}
          gscReady={sources || sourcesFailed ? gscReady : undefined}
          queriesRevision={queriesRevision}
        />
        <KpiRail>
          {[
            // What AI visits are worth, first (the owner's mockup), then the
            // purchases behind it and the assistants that brought them.
            valueCard,
            ...(value && valueMode && isRevenueMode(valueMode)
              ? [
                  <AiPurchasesCard
                    key="purchases"
                    value={value}
                    mode={valueMode}
                    onShow={() => {
                      setSalesView('purchases');
                      document
                        .getElementById(AI_SALES_ID)
                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                  />,
                  <SellingAssistantsCard key="selling" value={value} mode={valueMode} />,
                ]
              : []),
            // One visit per session; the sub-line gives the pageviews and the
            // previous period's visits (AT-003). Google Analytics reports no
            // pageviews, so when it filled any day (AT-004) the line says how
            // many instead of a pageview count that would cover only part of
            // the range.
            <MetricCard
              key="visits"
              main
              label={t('visits')}
              tooltip={t('visitsTip')}
              icon={Users}
              value={formatNumber(totalVisits)}
              delta={delta(visitsChange)}
              tint={changeTint(visitsChange)}
              sub={
                analyticsDays > 0
                  ? comparable
                    ? tVisits('kpiSubAnalytics', { previous: totalVisitsPrev, days: analyticsDays })
                    : tVisits('kpiSubAnalyticsNoPrevious', { days: analyticsDays })
                  : comparable
                    ? tVisits('kpiSub', { pageviews: totalPageviews, previous: totalVisitsPrev })
                    : tVisits('kpiSubNoPrevious', { pageviews: totalPageviews })
              }
            />,
            <MetricCard
              key="topPlatform"
              label={t('topPlatform')}
              tooltip={t('topPlatformTip')}
              icon={Globe}
              value={topPlatform ? getPlatformName(topPlatform.platform) : '—'}
              sub={
                !topPlatform
                  ? t('noData')
                  : topSurface
                    ? // Part of the platform's visits: ChatGPT Shopping (#1283).
                      t('topPlatformSurfaceSub', {
                        visits: topPlatform.visits,
                        surfaceVisits: topSurface.visits,
                        surface: tPlatforms(`surfaceNames.${topSurface.surface}`, {
                          platform: getPlatformName(topPlatform.platform),
                        }),
                      })
                    : t('topPlatformSub', { visits: topPlatform.visits })
              }
              tint={KPI_TREND_TINTS.none}
            />,
            <MetricCard
              key="platforms"
              label={t('platforms')}
              tooltip={t('platformsTip')}
              icon={LayoutGrid}
              value={formatNumber(summary?.platformBreakdown.length ?? 0)}
              sub={t('platformsSub')}
              tint={KPI_TREND_TINTS.none}
            />,
            gate('aiShare', aiShare) ?? (
              <MetricCard
                {...aiShare}
                tint={KPI_TREND_TINTS.none}
                {...(summaryLoading
                  ? // The visits and the sessions must be the same range's.
                    PENDING
                  : fromGa(({ sessions }) => ({
                      value: formatShare(totalVisits, sessions) ?? '—',
                      sub: t('aiShareSub', { visits: totalVisits, sessions }),
                    })))}
              />
            ),
            // What AI visitors do, and Google's own clicks.
            gate('engagedVisits', engaged) ?? (
              <MetricCard
                {...engaged}
                // Its only change is Low sample: no comparison.
                tint={KPI_TREND_TINTS.none}
                {...fromGa(({ aiSessions, aiEngagedSessions, organic }) =>
                  aiSessions === 0
                    ? { value: '—', sub: t('noAiSessions') }
                    : {
                        value: formatShare(aiEngagedSessions, aiSessions) ?? '—',
                        // A rate on a handful of sessions says more about chance (§5.4).
                        delta: aiSessions < LOW_SAMPLE_VISITS ? delta({ kind: 'low' }) : null,
                        // Beside Google organic's, as the mockup draws it (AT-005).
                        sub:
                          organic.sessions > 0
                            ? t('engagedVsOrganic', {
                                rate: formatShare(organic.engagedSessions, organic.sessions)!,
                              })
                            : t('engagedSub', { engaged: aiEngagedSessions, sessions: aiSessions }),
                      },
                )}
              />
            ),
            gate('keyEvents', keyEvents) ?? (
              <MetricCard
                {...keyEvents}
                tint={TREND_TINT}
                {...fromGa((totals) => {
                  const {
                    aiSessions,
                    aiKeyEvents,
                    aiKeyEventSessions,
                    aiRevenue,
                    currency,
                    organic,
                  } = totals;
                  // Rows synced before the session key event rate have key events
                  // but no count of the sessions holding them: no rate until the
                  // history is re-read.
                  const rateKnown = aiKeyEventSessions > 0 || aiKeyEvents === 0;
                  const rate = rateKnown ? formatShare(aiKeyEventSessions, aiSessions) : null;
                  const ratio = organicRatio(
                    {
                      sessions: aiSessions,
                      keyEvents: aiKeyEvents,
                      keyEventSessions: aiKeyEventSessions,
                    },
                    organic,
                  );
                  // None in a short range is usual: the card offers the month (spec §3.2).
                  const noneYet = aiKeyEvents === 0 && isShortRange(preset);
                  const low = !noneYet && rate !== null && aiSessions < LOW_SAMPLE_VISITS;
                  return {
                    value: formatNumber(aiKeyEvents),
                    // Against Google organic: its colour; Low sample: no comparison.
                    ...(low ? { tint: KPI_TREND_TINTS.none } : {}),
                    // With a rate on show — few sessions: it's chance (§5.4); enough
                    // on both sides: against Google organic's (AT-005).
                    delta:
                      noneYet || rate === null
                        ? null
                        : aiSessions < LOW_SAMPLE_VISITS
                          ? delta({ kind: 'low' })
                          : ratio === null
                            ? null
                            : {
                                text: t('vsOrganic', { ratio: formatRatio(ratio) }),
                                tone: ratio > 1.05 ? 'good' : ratio < 0.95 ? 'bad' : 'neutral',
                              },
                    sub: noneYet ? (
                      <>
                        {t('keyEventsNone', { range: preset })} ·{' '}
                        <SubAction onClick={() => onRangeChange('30d')}>{t('see30d')}</SubAction>
                      </>
                    ) : rate === null ? (
                      t('keyEventsSub', { sessions: aiSessions })
                    ) : aiRevenue > 0 ? (
                      // Purchase revenue, when the property reports it (AT-005).
                      t('keyEventRateRevenue', {
                        rate,
                        revenue: gaAmount(aiRevenue, currency),
                      })
                    ) : (
                      t('keyEventRate', { rate })
                    ),
                  };
                })}
              />
            ),
            gate('googleClicks', clicks) ?? (
              <MetricCard {...clicks} tint={TREND_TINT} {...clicksBody()} />
            ),
          ].map((card, i) => (
            <div
              key={i}
              data-slot="kpi-rail-item"
              // A card that only says which source to connect has no figure to show.
              data-card-image={
                isValidElement(card) && card.type === SourceKpiCard ? 'skip' : undefined
              }
              className={KPI_RAIL_ITEM}
            >
              {card}
            </div>
          ))}
        </KpiRail>
      </CardImageRow>
      {/* Right under the cards: the first card's figure by day, assistant and page. */}
      {value && valueMode && valueMode !== 'none' && (
        <AiValueSection
          value={value}
          mode={valueMode}
          range={valueRange}
          purchases={{ brandId, dateWindow }}
          view={salesView}
          onView={setSalesView}
          actions={valueActions}
        />
      )}
    </div>
  );
}
