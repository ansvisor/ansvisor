'use client';

import { useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { useLocale, useTranslations } from 'next-intl';
import { Banknote, Target } from 'lucide-react';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useChatPanel } from '@/components/chat/panel/chat-panel-context';
import { formatNumber, intlLocaleOf } from '@/lib/format';
import { formatRelative } from '@/lib/format-relative';
import type { VisitChange } from '@/lib/traffic-change';
import { useOneOrderLine } from '@/lib/use-one-order-line';
import { formatGoogleDays, formatPctChange, formatRatio, formatShare } from '@/lib/traffic-kpis';
import { getPlatformName } from '@/lib/traffic-platforms';
import {
  OTHER_PLATFORM,
  assistantRows,
  dailyMetric,
  dailySeries,
  demandChange,
  demandSource,
  demandTotal,
  demandVsOrganic,
  formatAmount,
  formatCurrencies,
  formatMoneyIn,
  lastOrderAt,
  orderAssistantRows,
  orderCounts,
  orderPageRows,
  orderRevenue,
  orderRevenueChange,
  orderVia,
  ordersTotal,
  pageRows,
  perSession,
  revenueChange,
  snippetByGoal,
  sparkValues,
  type AiValueMode,
  type DailySeries,
  type TrafficAiValue,
  type WonDeals,
} from '@/lib/traffic-ai-value';
import { useGaAmount } from '@/lib/use-ga-amount';
import type { ConversionRate } from '@/lib/traffic-conversions';
import {
  KPI_TREND_TINTS,
  MetricCard,
  Sparkline,
  TREND_TINT,
  type KpiTint,
} from '../(brand-visibility)/insights/_kpi-cards';
import type { Change } from '../(brand-visibility)/insights/kpi-format';
import { assistantColor } from './_chart-labels';

const AiValueBars = dynamic(() => import('./_ai-value-chart').then((m) => m.AiValueBars), {
  ssr: false,
  loading: () => <Skeleton className="h-[220px] w-full" />,
});

/** A count's change as a card shows it: none, "new", "Low sample", or a %. */
export function useChangeDelta() {
  const t = useTranslations('traffic.change');
  return (change: VisitChange): Change | null => {
    if (change.kind === 'none') return null;
    if (change.kind === 'new') return { text: t('new'), tone: 'good' };
    if (change.kind === 'low') return { text: t('lowSample'), tone: 'neutral' };
    return { text: formatPctChange(change.pct), tone: change.pct > 0 ? 'good' : 'bad' };
  };
}

/**
 * A KPI card's stripe on the rail: the change's colour, as on Visibility's
 * Overview. No change, or Low sample, is no comparison: the plain stripe.
 */
export function changeTint(change: VisitChange): KpiTint | typeof TREND_TINT {
  return change.kind === 'none' || change.kind === 'low' ? KPI_TREND_TINTS.none : TREND_TINT;
}

/** The UTC day the page reads as today, for "3 today". */
const todayUtc = () => new Date().toISOString().slice(0, 10);

/** Where the range's days start and end, as the reads take them. */
export interface ValueRange {
  since: string | null;
  until: string;
  /** The page's own words for the range ("last 7 days"). */
  label: string;
}

/** The card's last lines: a sparkline, where the figures come from, and a link. */
function CardFooter({
  lines,
  spark,
  bad,
  fresh,
  action,
}: {
  lines?: ReactNode[];
  spark: number[];
  bad: boolean;
  fresh: string | null;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      {lines?.filter(Boolean).map((line, i) => (
        // Wrapped between words, never cut on a narrow page (owner, 24 Dec 2026).
        <div
          key={i}
          data-slot="ai-value-line"
          className="break-words text-xs text-muted-foreground"
          title={typeof line === 'string' ? line : undefined}
        >
          {line}
        </div>
      ))}
      <Sparkline values={spark} bad={bad} />
      {fresh && (
        <div
          className="text-[11px] leading-snug text-muted-foreground"
          data-slot="ai-value-fresh"
          title={fresh}
        >
          {fresh}
        </div>
      )}
      {action}
    </div>
  );
}

/**
 * "Send purchase revenue from Google Analytics": asks Chat, which answers
 * from the Help article. Low-key, under a Demand card.
 */
function SendPurchasesLink() {
  const t = useTranslations('traffic.aiValue');
  const panel = useChatPanel();
  if (!panel?.available) return null;
  return (
    <button
      type="button"
      data-slot="send-purchases"
      // The question in Chat's box, and the panel open on it: filled alone, the
      // box was out of sight and the link seemed to do nothing.
      onClick={() => {
        panel.fill(t('sendPurchasesQuestion'));
        if (!panel.open) panel.toggle();
      }}
      className="self-start text-start text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
    >
      {t('sendPurchases')}
    </button>
  );
}

/** "Shopify: 46 orders · 3 today": the snippet's orders beside Analytics' revenue, never added. */
function useOrdersLine() {
  const t = useTranslations('traffic.aiValue');
  return (value: TrafficAiValue): string | null => {
    const counts = orderCounts(value, todayUtc());
    const parts = (['shopify', 'tracking'] as const)
      .filter((via) => counts[via].orders > 0)
      .map((via) =>
        t(counts[via].today > 0 ? 'ordersLineToday' : 'ordersLine', {
          source: t(`via.${via}`),
          orders: counts[via].orders,
          today: counts[via].today,
        }),
      );
    return parts.length ? parts.join(' · ') : null;
  };
}

/**
 * The KPI row's first card: AI revenue (Google Analytics, or the snippet's
 * and Shopify's orders), or Demand from AI when there is no revenue anywhere
 * (aiValueMode). `value` undefined while it loads, null when it failed.
 */
export function AiValueCard({
  value,
  mode,
  range,
  gaConnected,
  snippetVisits,
  wonDeals = null,
}: {
  value: TrafficAiValue | null | undefined;
  mode: AiValueMode | null;
  range: ValueRange;
  gaConnected: boolean;
  /**
   * AI visits the snippet counted in the range, or null when the page's
   * visits aren't the snippet's alone: revenue per visit only divides by
   * visits from the same source as the orders.
   */
  snippetVisits: number | null;
  /** HubSpot's AI-sourced deals won in the range: a line of their own, never added. */
  wonDeals?: WonDeals | null;
}) {
  const t = useTranslations('traffic.aiValue');
  const tCommon = useTranslations('common');
  // "HubSpot: 3 deals won · $12,400" (owner, 22 Dec 2026), on every mode's card.
  const dealsLine = wonDeals
    ? wonDeals.amounts.length
      ? t('dealsLineMoney', { count: wonDeals.count, amount: formatCurrencies(wonDeals.amounts) })
      : t('dealsLine', { count: wonDeals.count })
    : null;
  const locale = intlLocaleOf(useLocale());
  const delta = useChangeDelta();
  const ordersLine = useOrdersLine();
  const orderLine = useOneOrderLine();
  const tCurrency = useTranslations('traffic.currency');

  const revenueHead = { label: t('aiRevenue'), tooltip: t('aiRevenueTip'), icon: Banknote };
  if (!value || !mode || mode === 'none')
    return (
      <MetricCard
        {...revenueHead}
        value="—"
        tint={KPI_TREND_TINTS.none}
        footer={
          dealsLine && (
            <div data-slot="won-deals" className="truncate text-xs text-muted-foreground">
              {dealsLine}
            </div>
          )
        }
      />
    );

  const freshGa = value.through
    ? t('freshGa', { day: formatGoogleDays(value.through, value.through, locale) })
    : null;
  const series = (metric: ReturnType<typeof dailyMetric>, currency?: string | null) =>
    sparkValues(dailySeries(value, metric, { ...range, currency }));

  if (mode === 'gaRevenue') {
    const { revenue, transactions, sessions } = value.ai;
    const raw = revenueChange(value);
    const change = delta(raw);
    const per = perSession(revenue, sessions);
    return (
      <MetricCard
        {...revenueHead}
        value={formatMoneyIn(revenue, value.currency)}
        delta={change}
        tint={changeTint(raw)}
        sub={
          revenue === 0 && transactions === 0
            ? t('revenueNone', { range: range.label, sessions })
            : per === null
              ? t('revenueSubNoSessions', { purchases: transactions })
              : t('revenueSub', {
                  purchases: transactions,
                  amount: formatMoneyIn(per, value.currency, 2),
                })
        }
        footer={
          <CardFooter
            lines={[
              revenue > 0 && !value.currency ? tCurrency('unknown') : null,
              orderLine(value.oneOrder, value.currency),
              ordersLine(value),
              dealsLine,
            ]}
            spark={series('revenue')}
            bad={change?.tone === 'bad'}
            fresh={freshGa}
          />
        }
      />
    );
  }

  if (mode === 'snippetRevenue') {
    const amounts = orderRevenue(value);
    const orders = ordersTotal(value);
    const raw = orderRevenueChange(value);
    const change = delta(raw);
    const via = orderVia(value) ?? 'tracking';
    // Per visit only from the snippet's own visits, in one currency.
    const per =
      via === 'tracking' && amounts.length === 1 && snippetVisits
        ? perSession(amounts[0].amount, snippetVisits)
        : null;
    const last = lastOrderAt(value);
    return (
      <MetricCard
        {...revenueHead}
        value={amounts.length ? formatCurrencies(amounts) : formatAmount(0)}
        delta={change}
        tint={changeTint(raw)}
        sub={
          orders === 0
            ? t('ordersNone', { range: range.label })
            : per === null
              ? t('ordersSub', { orders })
              : t('ordersSubPerVisit', {
                  orders,
                  amount: formatMoneyIn(per, amounts[0].currency, 2),
                })
        }
        footer={
          <CardFooter
            lines={[dealsLine]}
            spark={series('orderRevenue', amounts[0]?.currency ?? null)}
            bad={change?.tone === 'bad'}
            fresh={t(last ? 'freshOrders' : 'freshOrdersNone', {
              source: t(`via.${via}`),
              when: formatRelative(last, tCommon),
            })}
          />
        }
      />
    );
  }

  // Demand from AI: the snippet's conversions as the headline when they're
  // on, Analytics' key events beside them; never added together.
  const source = demandSource(value);
  const total = demandTotal(value);
  const raw = demandChange(value);
  const change = delta(raw);
  const { sessions, keyEvents, keyEventSessions } = value.ai;
  const rateKnown = keyEventSessions > 0 || keyEvents === 0;
  const rate = rateKnown ? formatShare(keyEventSessions, sessions) : null;
  const ratio = demandVsOrganic(value.ai, value.organic);
  const gaLine = !gaConnected
    ? null
    : rate === null
      ? t('gaLineNoRate', { keyEvents })
      : ratio === null
        ? t('gaLine', { keyEvents, rate })
        : t('gaLineVsOrganic', { keyEvents, rate, ratio: formatRatio(ratio) });
  const goals = snippetByGoal(value)
    .slice(0, 3)
    .map((g) => t(`goals.${g.goal}` as 'goals.custom', { count: g.conversions }))
    .join(' · ');
  const rateLine =
    rate === null
      ? t('demandSessions', { sessions })
      : ratio === null
        ? t('demandRate', { rate })
        : t('demandRateVsOrganic', { rate, ratio: formatRatio(ratio) });

  return (
    <MetricCard
      label={t('demand')}
      tooltip={t('demandTip')}
      icon={Target}
      value={formatNumber(total)}
      delta={change}
      tint={changeTint(raw)}
      sub={
        total === 0
          ? t('demandNone', { range: range.label, sessions })
          : source === 'snippet'
            ? goals
            : rateLine
      }
      footer={
        <CardFooter
          lines={source === 'snippet' ? [gaLine, dealsLine] : [dealsLine]}
          spark={series(source === 'snippet' ? 'conversions' : 'keyEvents')}
          bad={change?.tone === 'bad'}
          fresh={
            source === 'snippet'
              ? value.snippet?.lastAt
                ? t('freshSnippet', { when: formatRelative(value.snippet.lastAt, tCommon) })
                : t('freshSnippetNone')
              : freshGa
          }
          action={gaConnected ? <SendPurchasesLink /> : undefined}
        />
      }
    />
  );
}

// ─── The section under the cards ─────────────────────────────────────────────

const num = (n: number) => <span className="tabular-nums">{formatNumber(n)}</span>;

function RateCell({ rate }: { rate: ConversionRate }) {
  const t = useTranslations('traffic.aiValue.section');
  if (rate.kind === 'low') {
    return <span className="text-xs text-muted-foreground">{t('lowSample')}</span>;
  }
  if (rate.kind === 'unknown') return <span className="text-muted-foreground">—</span>;
  return <span className="tabular-nums">{formatNumber(rate.pct)}%</span>;
}

function AssistantName({ platform }: { platform: string }) {
  const t = useTranslations('traffic.aiValue.section');
  return (
    <span className="flex items-center gap-2">
      <span
        className="inline-block h-2 w-2 shrink-0 rounded-full"
        style={{ backgroundColor: assistantColor(platform) }}
        aria-hidden
      />
      {platform === OTHER_PLATFORM ? t('other') : getPlatformName(platform)}
    </span>
  );
}

/** A page path from a stored landing page (a path, or a full address). */
function pathOf(page: string): string {
  try {
    return new URL(page).pathname;
  } catch {
    return page || '/';
  }
}

/**
 * "Revenue from AI" (or "Demand from AI"), right under the KPI cards: the
 * card's figure by day and assistant (stacked bars) and a table by
 * assistant or by landing page, from the same source as the card. Nothing
 * when there is nothing to break down.
 */
export function AiValueSection({
  value,
  mode,
  range,
  actions,
}: {
  value: TrafficAiValue;
  mode: AiValueMode;
  range: ValueRange;
  /** The table's export buttons. */
  actions?: ReactNode;
}) {
  const t = useTranslations('traffic.aiValue.section');
  const tValue = useTranslations('traffic.aiValue');
  const locale = intlLocaleOf(useLocale());
  const tCurrency = useTranslations('traffic.currency');
  const gaAmount = useGaAmount();
  const [view, setView] = useState<'assistant' | 'page'>('assistant');

  if (mode === 'none') return null;
  const snippetOrders = mode === 'snippetRevenue';
  const gaRows = snippetOrders ? [] : assistantRows(value, mode);
  const orderRows = snippetOrders ? orderAssistantRows(value) : [];
  if (snippetOrders ? orderRows.length === 0 : gaRows.length === 0) return null;

  const primaryCurrency = snippetOrders ? (orderRevenue(value)[0]?.currency ?? null) : null;
  const metric = dailyMetric(value, mode);
  const series: DailySeries = dailySeries(value, metric, { ...range, currency: primaryCurrency });
  const source = demandSource(value);
  const fresh = value.through ? formatGoogleDays(value.through, value.through, locale) : '';

  const title = mode === 'demand' ? t('demandTitle') : t('revenueTitle');
  const subtitle =
    mode === 'gaRevenue'
      ? t('revenueSub', { range: range.label, day: fresh })
      : mode === 'snippetRevenue'
        ? t('ordersSub', {
            range: range.label,
            source: tValue(`via.${orderVia(value) ?? 'tracking'}`),
          })
        : source === 'snippet'
          ? t('demandSubSnippet', { range: range.label })
          : t('demandSubGa', { range: range.label, day: fresh });
  const chartLabel = t(
    metric === 'revenue' || metric === 'orderRevenue'
      ? 'chartRevenue'
      : metric === 'conversions'
        ? 'chartConversions'
        : 'chartKeyEvents',
  );
  const nameOf = (p: string) => (p === OTHER_PLATFORM ? t('other') : getPlatformName(p));
  const formatPoint = (v: number) =>
    metric === 'orderRevenue' && primaryCurrency
      ? formatMoneyIn(v, primaryCurrency)
      : metric === 'revenue'
        ? formatMoneyIn(v, value.currency)
        : formatNumber(v);

  const pages = snippetOrders ? [] : pageRows(value);
  const orderPages = snippetOrders ? orderPageRows(value) : [];
  const hasPages = snippetOrders ? orderPages.length > 0 : pages.length > 0;
  const shownView = hasPages ? view : 'assistant';
  const withConversions = mode === 'demand' && source === 'snippet';

  const organicPer = perSession(value.organic.revenue, value.organic.sessions);
  const organicRate = formatShare(value.organic.keyEventSessions, value.organic.sessions);

  const assistantTable = snippetOrders ? (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('columns.assistant')}</TableHead>
          <TableHead className="text-end">{t('columns.revenue')}</TableHead>
          <TableHead className="text-end">{t('columns.orders')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {orderRows.map((r) => (
          <TableRow key={r.key}>
            <TableCell>
              <AssistantName platform={r.key} />
            </TableCell>
            <TableCell className="text-end tabular-nums whitespace-nowrap">
              {r.revenue.length ? formatCurrencies(r.revenue) : '—'}
            </TableCell>
            <TableCell className="text-end">{num(r.orders)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  ) : mode === 'gaRevenue' ? (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('columns.assistant')}</TableHead>
          <TableHead className="text-end">{t('columns.revenue')}</TableHead>
          <TableHead className="text-end">{t('columns.purchases')}</TableHead>
          <TableHead className="text-end">{t('columns.perSession')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {gaRows.map((r) => (
          <TableRow key={r.platform}>
            <TableCell>
              <AssistantName platform={r.platform} />
            </TableCell>
            <TableCell className="text-end tabular-nums">
              {formatMoneyIn(r.revenue, value.currency)}
            </TableCell>
            <TableCell className="text-end">{num(r.transactions)}</TableCell>
            <TableCell className="text-end tabular-nums">
              {r.revenuePerSession === null
                ? '—'
                : formatMoneyIn(r.revenuePerSession, value.currency, 2)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  ) : (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('columns.assistant')}</TableHead>
          {withConversions && (
            <TableHead className="text-end">{t('columns.conversions')}</TableHead>
          )}
          <TableHead className="text-end">{t('columns.keyEvents')}</TableHead>
          <TableHead className="text-end">{t('columns.rate')}</TableHead>
          <TableHead className="text-end">{t('columns.vsOrganic')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {gaRows.map((r) => (
          <TableRow key={r.platform}>
            <TableCell>
              <AssistantName platform={r.platform} />
            </TableCell>
            {withConversions && <TableCell className="text-end">{num(r.conversions)}</TableCell>}
            <TableCell className="text-end">{num(r.keyEvents)}</TableCell>
            <TableCell className="text-end">
              <RateCell rate={r.rate} />
            </TableCell>
            <TableCell className="text-end tabular-nums">
              {r.vsOrganic === null ? '—' : formatRatio(r.vsOrganic)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );

  const pageTable = snippetOrders ? (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('columns.page')}</TableHead>
          <TableHead className="text-end">{t('columns.revenue')}</TableHead>
          <TableHead className="text-end">{t('columns.orders')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {orderPages.map((r) => (
          <TableRow key={r.key}>
            <TableCell className="max-w-[16rem] truncate" title={r.key}>
              {pathOf(r.key)}
            </TableCell>
            <TableCell className="text-end tabular-nums whitespace-nowrap">
              {r.revenue.length ? formatCurrencies(r.revenue) : '—'}
            </TableCell>
            <TableCell className="text-end">{num(r.orders)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  ) : (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('columns.page')}</TableHead>
          {mode === 'gaRevenue' ? (
            <>
              <TableHead className="text-end">{t('columns.revenue')}</TableHead>
              <TableHead className="text-end">{t('columns.purchases')}</TableHead>
              <TableHead className="text-end">{t('columns.perSession')}</TableHead>
            </>
          ) : (
            <>
              {withConversions && (
                <TableHead className="text-end">{t('columns.conversions')}</TableHead>
              )}
              <TableHead className="text-end">{t('columns.keyEvents')}</TableHead>
              <TableHead className="text-end">{t('columns.rate')}</TableHead>
            </>
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {pages.map((r) => (
          <TableRow key={r.page}>
            <TableCell className="max-w-[16rem] truncate" title={r.page}>
              {pathOf(r.page)}
            </TableCell>
            {mode === 'gaRevenue' ? (
              <>
                <TableCell className="text-end tabular-nums">
                  {formatMoneyIn(r.revenue, value.currency)}
                </TableCell>
                <TableCell className="text-end">{num(r.transactions)}</TableCell>
                <TableCell className="text-end tabular-nums">
                  {r.revenuePerSession === null
                    ? '—'
                    : formatMoneyIn(r.revenuePerSession, value.currency, 2)}
                </TableCell>
              </>
            ) : (
              <>
                {withConversions && (
                  <TableCell className="text-end">{num(r.conversions ?? 0)}</TableCell>
                )}
                <TableCell className="text-end">{num(r.keyEvents)}</TableCell>
                <TableCell className="text-end">
                  <RateCell rate={r.rate} />
                </TableCell>
              </>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );

  const notes: string[] =
    mode === 'gaRevenue'
      ? [
          organicPer === null || value.organic.revenue === 0
            ? t('organicNoRevenue')
            : t('organicPerSession', { amount: gaAmount(organicPer, value.currency, 2) }),
          value.currency ? tCurrency('known', { currency: value.currency }) : tCurrency('unknown'),
        ]
      : mode === 'snippetRevenue'
        ? [
            t('ordersNote'),
            ...(orderRevenue(value).length > 1 && primaryCurrency
              ? [t('chartCurrency', { currency: primaryCurrency })]
              : []),
          ]
        : [
            ...(organicRate === null ? [] : [t('organicRate', { rate: organicRate })]),
            ...(withConversions ? [t('sources')] : []),
          ];
  if (shownView === 'page') {
    const total = snippetOrders ? orderPages.length : value.pageCount;
    const shown = snippetOrders ? orderPages.length : pages.length;
    if (total > shown) notes.unshift(t('pagesShown', { shown, total }));
  }

  return (
    <Card data-slot="ai-value-section">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div className="min-w-0">
            <CardTitle className="text-sm font-medium">{title}</CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
          </div>
          <div className="flex items-center gap-2">
            {hasPages && (
              <Tabs value={shownView} onValueChange={(v) => setView(v as 'assistant' | 'page')}>
                <TabsList variant="line" aria-label={title}>
                  <TabsTrigger value="assistant">{t('byAssistant')}</TabsTrigger>
                  <TabsTrigger value="page">{t('byPage')}</TabsTrigger>
                </TabsList>
              </Tabs>
            )}
            {actions}
            <CardImage card="ai-value" />
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* Side by side from 1,280px: the demand table's five columns need the room. */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <AiValueBars series={series} label={chartLabel} nameOf={nameOf} format={formatPoint} />
            <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
              {series.platforms.map((p) => (
                <span key={p} className="flex items-center gap-1.5">
                  <span
                    className="inline-block h-2 w-2 rounded-sm"
                    style={{ backgroundColor: assistantColor(p) }}
                    aria-hidden
                  />
                  {nameOf(p)}
                </span>
              ))}
            </div>
          </div>
          <div className="min-w-0 overflow-x-auto [&_th]:whitespace-normal">
            {shownView === 'page' ? pageTable : assistantTable}
            {notes.map((note) => (
              <p key={note} className="mt-2 text-xs text-muted-foreground">
                {note}
              </p>
            ))}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {t(
            mode === 'snippetRevenue' || (mode === 'demand' && source === 'snippet')
              ? 'footnoteSnippet'
              : 'footnote',
          )}
        </p>
      </CardContent>
    </Card>
  );
}
