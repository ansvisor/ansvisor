'use client';

import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import {
  ArrowRight,
  Globe,
  FileText,
  Handshake,
  Search,
  ShoppingCart,
  Sparkles,
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { ProofTagBadge } from '@/components/action-center/action-table';
import { AskWhyInChat } from '@/components/brand-visibility/ask-why-in-chat';
import { TablePager, usePagination } from '@/components/table-pager';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button-variants';
import { CardImage, CardImageRow } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { GoalCard } from '@/components/ui/goal-card';
import { Input } from '@/components/ui/input';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useUserRole } from '@/hooks/use-user-role';
import { actionHref } from '@/lib/action-center/queue';
import {
  LEDGER_FILTER_KINDS,
  filterKindCount,
  filterLedger,
  formGoalOf,
  connectedDeals,
  leadGoals,
  leadsTopPage,
  formFigures,
  hasLedgerData,
  isFixedValue,
  isLedgerCapped,
  ledgerColumns,
  ledgerDays,
  ledgerProofTag,
  ledgerSummary,
  mainMoney,
  orderFigures,
  type AiLedger,
  type FormGoal,
  type LedgerChange,
  type LedgerEntry,
  type LedgerFilterKind,
  type Money,
} from '@/lib/ai-ledger';
import { formatMoney, formatNumber } from '@/lib/format';
import { numberFormat } from '@/lib/number-format';
import { useGaAmount } from '@/lib/use-ga-amount';
import { oneOrderFact } from '@/lib/use-one-order-line';
import { getPlatformName } from '@/lib/traffic-platforms';
import type { SnippetState } from '@/lib/traffic-sources';
import { getTrafficLedger, getTrafficVisibility } from '@/lib/traffic-reads';
import { getThankYouPages } from '@/lib/actions/thank-you-pages';
import { conversionsSettingsPath } from '@/lib/brand-path';
import { leadsNextStep } from '@/lib/ledger-setup';
import { fromKeptRead } from '@/lib/traffic-read-cache';
import type { SourceState } from '@/lib/actions/integrations';
import type { TrafficDateWindow, TrafficSummary, TrafficVisibility } from '@/lib/actions/traffic';
import { cn } from '@/lib/utils';
import { InfoTip, MetricCard } from '../(brand-visibility)/insights/_kpi-cards';
import { TONE_TEXT, upIsGood } from '../(brand-visibility)/insights/kpi-format';
import { LedgerSetupCard } from './_ledger-setup';
import { useRangeReady } from './_range-ready';

/**
 * AI Traffic › Revenue ledger (the owner's mockup of 12 Dec 2026, section 1;
 * 00612): at the top of the tab that was Conversions, what visitors from AI
 * assistants brought in the page's range. A sentence that sums it up, with
 * "Ask why in Chat"; the cards (orders, leads, and deals with a CRM); the strip
 * from visibility to revenue; and the ledger itself, every order, form and
 * deal with the last change shipped on its page. The two cards that were the
 * tab stay below it, as they were. Without a conversion from the snippet in
 * the range, Google Analytics' key events from AI sessions fill the forms'
 * place, one row per day, AI platform and page (00614, 00760). With nothing in the range,
 * the five ways of filling it take its place, each with its state
 * (_ledger-setup.tsx).
 *
 * The rules are lib/ai-ledger.ts's: currencies are never added together and
 * orders never with deals, so there is no "total revenue". Every plan sees
 * the ledger; HubSpot's deals come with crm_integrations, as the AI-sourced
 * pipeline's do, and the server reads them only then.
 */

/** Rows a page of the ledger shows. */
export const LEDGER_PAGE_SIZE = 25;

const money = (m: Money) => formatMoney(m.amount, m.currency);

/** Where a kind's dot comes from: orders green, forms blue, deals amber, as the mockup. */
const KIND_DOT: Record<LedgerEntry['kind'], string> = {
  order: 'bg-emerald-600 dark:bg-emerald-400',
  ga_day: 'bg-emerald-600 dark:bg-emerald-400',
  form: 'bg-sky-600 dark:bg-sky-400',
  ga_key: 'bg-sky-600 dark:bg-sky-400',
  deal: 'bg-amber-600 dark:bg-amber-400',
};

export function RevenueLedgerSection({
  brandId,
  dateWindow,
  rangeLabel,
  summary,
  ga,
  canConnect,
  onConnected,
  conversionsEnabled,
  sellsOnline,
  snippet,
  onShowCode,
  setupHidden,
  onHideSetup,
  exportActions,
}: {
  brandId: string;
  dateWindow: TrafficDateWindow;
  /** The page's own words for the range, e.g. "last 7 days". */
  rangeLabel: string;
  /** The page's summary, for the AI visits; null while it loads or when it failed. */
  summary: TrafficSummary | null;
  /** Google Analytics' state for the brand; null while unknown. */
  ga: SourceState | null;
  canConnect: boolean;
  onConnected: () => void;
  /** Whether the brand follows AI visitors to conversions (CE-017). */
  conversionsEnabled: boolean;
  /** An online store: orders lead, and its forms are forms, not leads. */
  sellsOnline: boolean;
  /** The tracking snippet's state; null while unknown. */
  snippet: SnippetState | null;
  /** Opens the snippet's code. */
  onShowCode: () => void;
  /** Whether the person hid the ways to track revenue (useLedgerSetupHidden); null while it reads. */
  setupHidden: boolean | null;
  /** The ways' ×: the tab's … menu shows them again. */
  onHideSetup: () => void;
  /** The ledger's Excel / CSV buttons (AT-015). */
  exportActions?: ReactNode;
}) {
  const t = useTranslations('traffic.ledger');
  const key = `${brandId}|${dateWindow.dateFrom ?? ''}|${dateWindow.dateTo ?? ''}`;
  // Each result carries the range it answers, as the other sections' do.
  const [loaded, setLoaded] = useState<{ key: string; result: AiLedger | null } | null>(() =>
    fromKeptRead('ledger', [brandId, dateWindow], (result: AiLedger | null) => ({ key, result })),
  );
  const [visibility, setVisibility] = useState<{
    key: string;
    result: TrafficVisibility | null;
  } | null>(() =>
    fromKeptRead('visibility', [brandId, dateWindow], (result: TrafficVisibility | null) => ({
      key,
      result,
    })),
  );

  useEffect(() => {
    let cancelled = false;
    getTrafficLedger(brandId, dateWindow)
      .then((result) => {
        if (!cancelled) setLoaded({ key, result });
      })
      .catch((err) => {
        // Best effort: the rest of the page doesn't depend on this section.
        console.error('Failed to load the revenue ledger:', err);
        if (!cancelled) setLoaded({ key, result: null });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, dateWindow, key]);

  useEffect(() => {
    let cancelled = false;
    getTrafficVisibility(brandId, dateWindow)
      .then((result) => {
        if (!cancelled) setVisibility({ key, result });
      })
      .catch((err) => {
        // The strip then starts at the AI visits.
        console.error('Failed to load the visibility for the revenue ledger:', err);
        if (!cancelled) setVisibility({ key, result: null });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, dateWindow, key]);

  useRangeReady('ledger', loaded?.key === key);
  useRangeReady('ledgerVisibility', visibility?.key === key);

  const current = loaded?.key === key ? loaded : null;
  const ledger = current?.result ?? null;
  // Every way to fill the ledger, opened from a card's "Other ways".
  const [waysOpen, setWaysOpen] = useState(false);
  const ways = (hidden: boolean | null, onHide: () => void) => (
    <LedgerSetupCard
      brandId={brandId}
      rangeLabel={rangeLabel}
      visits={summary?.totalVisits ?? null}
      ga={ga}
      canConnect={canConnect}
      onConnected={onConnected}
      conversionsEnabled={conversionsEnabled}
      hidden={hidden}
      onHide={onHide}
    />
  );

  let body: ReactNode;
  if (!current) {
    body = <Skeleton className="h-48 w-full" />;
  } else if (!ledger) {
    body = <p className="text-sm text-muted-foreground">{t('failed')}</p>;
  } else if (!hasLedgerData(ledger)) {
    // Nothing in the range: the ways of filling it, each with its state (part 4).
    body = ways(setupHidden, onHideSetup);
  } else {
    body = (
      <>
        <CardImageRow card="revenue-figures" title={t('title')} className="space-y-4">
          <LedgerSummaryLine ledger={ledger} />
          <LedgerKpis
            ledger={ledger}
            brandId={brandId}
            conversionsEnabled={conversionsEnabled}
            sellsOnline={sellsOnline}
            snippet={snippet}
            onShowCode={onShowCode}
            onOtherWays={() => setWaysOpen(true)}
          />
          <ScoreToRevenue
            ledger={ledger}
            visibility={visibility?.key === key ? visibility.result : null}
            summary={summary}
            conversionsEnabled={conversionsEnabled}
            sellsOnline={sellsOnline}
          />
        </CardImageRow>
        {waysOpen && ways(false, () => setWaysOpen(false))}
        <LedgerTable ledger={ledger} sellsOnline={sellsOnline} exportActions={exportActions} />
      </>
    );
  }

  return (
    <section className="space-y-4" aria-labelledby="revenue-ledger-title">
      <h2 id="revenue-ledger-title" className="sr-only">
        {t('title')}
      </h2>
      {body}
    </section>
  );
}

// ─── The sentence ─────────────────────────────────────────────────────────────

type SummaryFact = {
  key:
    | 'orders'
    | 'purchases'
    | 'revenue'
    | 'revenueMore'
    | 'change'
    | 'oneOrder'
    | 'oneOrderBefore'
    | 'forms'
    | 'keyEvents'
    | 'won'
    | 'wonMoney'
    | 'topPage';
  values: Record<string, string | number>;
};

/** The facts the sentence says, each only when there is something to say. */
export function summaryFacts(
  ledger: AiLedger,
  locale: string,
  /** Writes the orders' amount; a page says when its currency isn't known. */
  amount: (m: Money) => string = money,
): SummaryFact[] {
  const order = ledger.totals.ga?.oneOrder;
  const s = ledgerSummary(ledger);
  const facts: SummaryFact[] = [];
  if (s.orders) {
    facts.push({
      key: s.orders.via === 'ga4' ? 'purchases' : 'orders',
      values: { count: s.orders.count },
    });
    if (s.orders.money) {
      facts.push(
        s.orders.moreCurrencies > 0
          ? {
              key: 'revenueMore',
              values: { amount: amount(s.orders.money), count: s.orders.moreCurrencies },
            }
          : { key: 'revenue', values: { amount: amount(s.orders.money) } },
      );
      const change = upIsGood(s.orders.change, { percent: true, locale });
      if (change) facts.push({ key: 'change', values: { change: change.text } });
      // Said right after the change it explains; the period before's only with one.
      if (order && (change || order.period === 'current')) {
        facts.push(
          oneOrderFact(order, locale, (value) =>
            amount({ currency: ledger.totals.ga?.currency ?? null, amount: value, count: 1 }),
          ),
        );
      }
    }
  }
  if (s.forms) facts.push({ key: 'forms', values: { count: s.forms } });
  if (s.keyEvents) facts.push({ key: 'keyEvents', values: { count: s.keyEvents } });
  if (s.won) {
    facts.push(
      s.won.money
        ? { key: 'wonMoney', values: { count: s.won.count, amount: money(s.won.money) } }
        : { key: 'won', values: { count: s.won.count } },
    );
  }
  if (s.topPage) facts.push({ key: 'topPage', values: { page: s.topPage } });
  return facts;
}

/**
 * The tab's sentence, on the dark card the other summary strips sit on: the
 * orders and their revenue against the period before, the forms (or
 * Analytics' key events), the deals won and the page orders brought the
 * most revenue to. "Ask why in Chat" puts the question and the sentence in
 * Chat's box, unsent.
 */
function LedgerSummaryLine({ ledger }: { ledger: AiLedger }) {
  const t = useTranslations('traffic.ledger.summary');
  const locale = useLocale();
  const gaAmount = useGaAmount();
  const facts = summaryFacts(ledger, locale, (m) => gaAmount(m.amount, m.currency));
  if (facts.length === 0) return null;
  const b = (chunks: ReactNode) => <b className="font-semibold">{chunks}</b>;
  const text = facts
    .map((fact) => t.markup(fact.key, { ...fact.values, b: (chunks) => chunks }))
    .join(' · ');
  return (
    <GoalCard
      aria-label={t('label')}
      data-slot="ledger-summary"
      className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 px-3.5 py-2.5 text-[13.5px] sm:px-3.5 sm:py-2.5"
    >
      <Sparkles className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1 tabular-nums">
        {facts.map((fact, i) => (
          <Fragment key={fact.key}>
            {i > 0 && ' · '}
            {t.rich(fact.key, { ...fact.values, b })}
          </Fragment>
        ))}
      </span>
      <AskWhyInChat action="traffic.ledger.askWhy" question={t('askWhyText', { summary: text })} />
    </GoalCard>
  );
}

// ─── The cards ────────────────────────────────────────────────────────────────

/** A card's foot: where its figures come from. */
function SourceFoot({ children }: { children: ReactNode }) {
  return <p className="mt-auto truncate text-[11px] text-muted-foreground">{children}</p>;
}

const stepLink =
  'rounded-sm text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground';

/**
 * Which of the snippet's sources the orders came from: the Shopify pixel, the
 * snippet (its thank-you pages' included), or both.
 */
function orderSourceKey(ledger: AiLedger): 'shopify' | 'snippet' | 'shopifyAndSnippet' {
  const sources = new Set(ledger.entries.filter((e) => e.kind === 'order').map((e) => e.source));
  const snippet = sources.has('snippet') || sources.has('page');
  if (sources.has('shopify') && snippet) return 'shopifyAndSnippet';
  return sources.has('shopify') ? 'shopify' : 'snippet';
}

function LedgerKpis({
  ledger,
  brandId,
  conversionsEnabled,
  sellsOnline,
  snippet,
  onShowCode,
  onOtherWays,
}: {
  ledger: AiLedger;
  brandId: string;
  conversionsEnabled: boolean;
  sellsOnline: boolean;
  snippet: SnippetState | null;
  onShowCode: () => void;
  onOtherWays: () => void;
}) {
  const t = useTranslations('traffic.ledger');
  const tGoals = useTranslations('traffic.aiValue.goals');
  const tCurrency = useTranslations('traffic.currency');
  const locale = useLocale();

  const orders = orderFigures(ledger);
  const main = orders.via === 'ga4' ? (orders.revenue[0] ?? null) : mainMoney(orders.revenue);
  // The other currencies, each on its own: never added to the main one.
  const others = orders.revenue.filter((m) => m.currency !== null && m.currency !== main?.currency);
  const countText =
    orders.via === 'ga4'
      ? t('kpis.purchasesCount', { count: orders.count })
      : t('kpis.ordersCount', { count: orders.count });

  // The snippet counts orders and forms only with conversions on: without it,
  // none counted is not a zero.
  const ordersMeasured = orders.via === 'ga4' || orders.count > 0 || conversionsEnabled;
  // The snippet's forms by goal, or Google Analytics' key events in their place.
  const forms = formFigures(ledger);
  const formsMeasured = forms.via === 'ga4' || forms.count > 0 || conversionsEnabled;
  const goals = leadGoals(ledger)
    .slice(0, 3)
    .map((g) => tGoals(g.goal, { count: g.count }))
    .join(' · ');

  // Orders always lead a store; another brand sees them once it has some.
  const showOrders = sellsOnline || orders.count > 0;
  const topPage = sellsOnline ? null : leadsTopPage(ledger);
  const deals = connectedDeals(ledger);
  const cards = 1 + Number(showOrders) + Number(topPage !== null) + Number(deals !== null);
  // Analytics' key events may be anything the property marks: they keep their own name.
  const formsTitle =
    forms.via === 'ga4' ? 'leads.keyEvents' : sellsOnline ? 'kpis.forms' : 'leads.title';

  return (
    <div
      className={cn(
        'grid grid-cols-1 gap-4',
        cards === 2 && 'sm:grid-cols-2',
        cards === 3 && 'sm:grid-cols-3',
        cards === 4 && 'sm:grid-cols-2 xl:grid-cols-4',
      )}
      data-slot="ledger-kpis"
    >
      {showOrders && (
        <MetricCard
          label={t('kpis.orders')}
          tooltip={t('kpis.ordersTip')}
          icon={ShoppingCart}
          value={!ordersMeasured ? '—' : main ? money(main) : formatNumber(orders.count)}
          delta={main ? upIsGood(orders.revenueChange, { percent: true, locale }) : null}
          sub={
            !ordersMeasured
              ? t('kpis.ordersNotMeasured')
              : orders.count === 0
                ? t('kpis.noOrders')
                : others.length > 0
                  ? `${countText} · ${t('kpis.alsoIn', { amounts: others.map(money).join(' · ') })}`
                  : main && !main.currency
                    ? `${countText} · ${tCurrency('short')}`
                    : countText
          }
          footer={
            ordersMeasured && (
              <SourceFoot>
                {t(`sources.${orders.via === 'ga4' ? 'ga4' : orderSourceKey(ledger)}`)}
              </SourceFoot>
            )
          }
        />
      )}
      <MetricCard
        label={t(formsTitle)}
        tooltip={t(sellsOnline || forms.via === 'ga4' ? 'kpis.formsTip' : 'leads.tip')}
        icon={FileText}
        value={formsMeasured ? formatNumber(forms.count) : '—'}
        delta={
          forms.prevCount === null || !formsMeasured
            ? null
            : upIsGood(forms.count - forms.prevCount, { locale })
        }
        sub={
          !formsMeasured
            ? t('kpis.formsNotMeasured')
            : forms.via === 'ga4'
              ? t('kpis.keyEventsCount', { count: forms.count })
              : forms.count === 0
                ? t(sellsOnline ? 'kpis.noForms' : 'leads.none')
                : goals
        }
        footer={
          forms.via === 'snippet' && forms.count > 0 ? (
            <SourceFoot>{t(leadSourceKey(ledger))}</SourceFoot>
          ) : (
            <LeadsNextStep
              brandId={brandId}
              conversionsEnabled={conversionsEnabled}
              snippet={snippet}
              quiet={sellsOnline}
              onShowCode={onShowCode}
              onOtherWays={onOtherWays}
            />
          )
        }
      />
      {topPage && (
        <MetricCard
          label={t('leads.topPage')}
          tooltip={t('leads.topPageTip')}
          icon={Globe}
          value={
            <span className="block truncate font-mono text-base" title={topPage.page}>
              {topPage.page}
            </span>
          }
          sub={t('leads.topPageSub', { count: topPage.count, total: forms.count })}
        />
      )}
      {deals && <DealsCard deals={deals} />}
    </div>
  );
}

/** Which of the snippet's sources the forms came from: its thank-you pages, itself, or both. */
function leadSourceKey(ledger: AiLedger) {
  const forms = ledger.entries.filter((e) => e.kind === 'form');
  const pages = forms.filter((e) => e.source === 'page').length;
  return pages === 0
    ? 'sources.snippet'
    : pages === forms.length
      ? 'sources.page'
      : 'sources.snippetAndPage';
}

/**
 * What to do next on a forms or leads card with nothing in it: the simplest
 * step that needs no other tool (owner, 28 Dec 2026). The snippet first, then
 * conversions, then a thank-you page. "Other ways" opens the whole list.
 */
function LeadsNextStep({
  brandId,
  conversionsEnabled,
  snippet,
  quiet,
  onShowCode,
  onOtherWays,
}: {
  brandId: string;
  conversionsEnabled: boolean;
  snippet: SnippetState | null;
  /** A store's: a link rather than a button, as its orders come first. */
  quiet: boolean;
  onShowCode: () => void;
  onOtherWays: () => void;
}) {
  const t = useTranslations('traffic.ledger');
  const { canManage } = useUserRole();
  const [pages, setPages] = useState<{ brandId: string; count: number } | null>(null);
  const needsPages = conversionsEnabled && snippet !== 'not_detected';
  useEffect(() => {
    if (!needsPages) return;
    let cancelled = false;
    getThankYouPages(brandId)
      .then((list) => list.length)
      .catch((err) => {
        // The step then offers a page, as with none listed.
        console.error('Failed to load the thank-you pages for the revenue ledger:', err);
        return 0;
      })
      .then((count) => {
        if (!cancelled) setPages({ brandId, count });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, needsPages]);

  const count = pages?.brandId === brandId ? pages.count : null;
  // Room for the step while it is read, so the card doesn't grow.
  if (needsPages && count === null) return <Skeleton className="h-10 w-full" />;
  const step = leadsNextStep({ snippet, conversionsEnabled, thankYouPages: count ?? 0 });
  const label = t(`leads.steps.${step}.action`);
  const button = quiet ? stepLink : cn(buttonVariants({ size: 'sm' }), 'h-7 text-xs');
  return (
    <div className="space-y-2" data-slot="leads-next-step" data-step={step} data-card-image="skip">
      <p className="text-xs text-muted-foreground">
        {t(`leads.steps.${step}.body`, { count: count ?? 0 })}
      </p>
      {canManage ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {step === 'snippet' ? (
            <button type="button" onClick={onShowCode} className={button}>
              {label}
            </button>
          ) : (
            <Link href={conversionsSettingsPath(brandId)} className={button}>
              {label}
            </Link>
          )}
          <button
            type="button"
            onClick={onOtherWays}
            data-slot="leads-other-ways"
            className={stepLink}
          >
            {t('leads.otherWays')}
          </button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">{t('empty.askManager')}</p>
      )}
    </div>
  );
}

/**
 * HubSpot's deals: won ones' amount, the open ones' beside it, never added
 * to the orders or the leads. Only with a CRM connected: without one there is
 * no card, and a lead is never called a deal (owner, 28 Dec 2026).
 */
function DealsCard({ deals }: { deals: NonNullable<AiLedger['totals']['deals']> }) {
  const t = useTranslations('traffic.ledger.kpis');
  const tSources = useTranslations('traffic.ledger.sources');
  const won = mainMoney(deals.won);
  const open = mainMoney(deals.open);
  return (
    <MetricCard
      label={t('deals')}
      tooltip={t('dealsTip')}
      icon={Handshake}
      value={won ? money(won) : formatNumber(deals.wonCount)}
      sub={
        deals.wonCount + deals.openCount === 0
          ? t('noDeals')
          : open
            ? t('dealsOpenSub', { won: deals.wonCount, open: deals.openCount, amount: money(open) })
            : t('dealsSub', { won: deals.wonCount, open: deals.openCount })
      }
      footer={<SourceFoot>{tSources('hubspot')}</SourceFoot>}
    />
  );
}

// ─── From visibility to revenue ───────────────────────────────────────────────

/**
 * The strip from score to revenue: the AI visibility score (left out when it
 * can't be read), the AI visits the page counts, the leads and the orders
 * they brought (a store's orders only), and the orders' revenue in the main currency. Each step's line
 * says how it follows from the one before.
 */
function ScoreToRevenue({
  ledger,
  visibility,
  summary,
  conversionsEnabled,
  sellsOnline,
}: {
  ledger: AiLedger;
  visibility: TrafficVisibility | null;
  summary: TrafficSummary | null;
  conversionsEnabled: boolean;
  sellsOnline: boolean;
}) {
  const t = useTranslations('traffic.ledger.flow');
  const tLedger = useTranslations('traffic.ledger');
  const gaAmount = useGaAmount();
  const locale = useLocale();
  const f = numberFormat(locale);
  const orders = orderFigures(ledger);
  const main = orders.via === 'ga4' ? (orders.revenue[0] ?? null) : mainMoney(orders.revenue);
  const currencies = orders.revenue.filter((m) => m.currency !== null).length;
  const visits = summary?.totalVisits ?? null;
  // Analytics' revenue over Analytics' own AI sessions, as the Overview's card divides it.
  const gaSessions = ledger.totals.ga?.sessions ?? null;
  const perSession = main && gaSessions ? main.amount / gaSessions : null;
  const forms = formFigures(ledger);
  const showOrders = sellsOnline || orders.count > 0;
  const topPlatforms = [...(summary?.platformBreakdown ?? [])]
    .sort((a, b) => b.visits - a.visits)
    .slice(0, 2)
    .filter((p) => p.visits > 0);

  const steps: { id: string; label: string; value: string; sub: ReactNode }[] = [];
  if (visibility) {
    const change = upIsGood(visibility.change, { locale });
    steps.push({
      id: 'visibility',
      label: t('visibility'),
      value: f.number(visibility.score, 1),
      sub: change ? (
        <span className={TONE_TEXT[change.tone]}>
          {t('visibilityChange', { change: change.text })}
        </span>
      ) : (
        t('visibilitySub')
      ),
    });
  }
  steps.push({
    id: 'visits',
    label: t('visits'),
    value: visits === null ? '—' : formatNumber(visits),
    sub:
      visits && topPlatforms.length > 0
        ? topPlatforms
            .map((p) => `${getPlatformName(p.platform)} ${f.percent((p.visits / visits) * 100, 0)}`)
            .join(' · ')
        : null,
  });
  // Leads and orders are steps of their own, never one sum (owner, 28 Dec 2026).
  const share = (count: number) =>
    visits ? t('conversionsSub', { share: f.percent((count / visits) * 100, 1) }) : null;
  if (!sellsOnline) {
    const measured = forms.via === 'ga4' || forms.count > 0 || conversionsEnabled;
    steps.push({
      id: 'leads',
      label: tLedger(forms.via === 'ga4' ? 'leads.keyEvents' : 'leads.title'),
      value: measured ? formatNumber(forms.count) : '—',
      sub: !measured
        ? t('notMeasured')
        : forms.via === 'ga4'
          ? tLedger('sources.ga4')
          : share(forms.count),
    });
  }
  if (showOrders) {
    const measured = orders.via === 'ga4' || orders.count > 0 || conversionsEnabled;
    steps.push({
      id: 'orders',
      label: tLedger('table.kinds.order'),
      value: measured ? formatNumber(orders.count) : '—',
      sub: measured ? share(orders.count) : t('notMeasured'),
    });
    steps.push({
      id: 'revenue',
      label: t('revenue'),
      value: main ? money(main) : '—',
      // Per visit only in one currency: a share of all AI visits in each would mislead.
      sub:
        perSession !== null && main
          ? t('perSession', { amount: gaAmount(perSession, main.currency, 2) })
          : main && visits && currencies <= 1 && orders.via === 'snippet'
            ? t('perVisit', { amount: gaAmount(main.amount / visits, main.currency, 2) })
            : null,
    });
  }

  return (
    <div
      role="list"
      aria-label={t('label')}
      data-slot="ledger-flow"
      className="flex flex-col gap-2 lg:flex-row lg:items-stretch"
    >
      {steps.map((step, i) => (
        <Fragment key={step.id}>
          {i > 0 && (
            <ArrowRight
              aria-hidden
              className="hidden h-4 w-4 shrink-0 self-center text-muted-foreground lg:block rtl:-scale-x-100"
            />
          )}
          <div
            role="listitem"
            data-step={step.id}
            className="min-w-0 flex-1 rounded-lg border bg-card px-3 py-2"
          >
            <p className="truncate text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              {step.label}
            </p>
            <p className="text-lg font-semibold tabular-nums tracking-tight">{step.value}</p>
            <p className="truncate text-xs text-muted-foreground">{step.sub}</p>
          </div>
        </Fragment>
      ))}
    </div>
  );
}

// ─── The ledger ───────────────────────────────────────────────────────────────

/**
 * What a record is: an order or a booking, a form with its name, a deal with
 * its stage, or a day of GA4's purchases or key events.
 */
function RecordLabel({ entry }: { entry: LedgerEntry }) {
  const t = useTranslations('traffic.ledger.table.record');
  let text: string;
  if (entry.kind === 'order') text = entry.goal === 'booking' ? t('booking') : t('order');
  else if (entry.kind === 'form')
    text = t('form', { name: entry.label ?? t(`goals.${formGoalOf(entry.goal)}`) });
  else if (entry.kind === 'deal') text = t('deal', { status: entry.status ?? 'other' });
  else if (entry.kind === 'ga_key') text = t('gaKeys', { count: entry.keyEvents ?? 0 });
  else if (!entry.purchases && (entry.value ?? 0) < 0) text = t('gaRefund');
  else text = t('gaDay', { count: entry.purchases ?? 0 });
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium">
      <i aria-hidden className={cn('inline-block size-[7px] rounded-full', KIND_DOT[entry.kind])} />
      {text}
    </span>
  );
}

/** The last change shipped on the record's page before it: its action, and its proof. */
function ChangeCell({ change }: { change: LedgerChange | null }) {
  const t = useTranslations('traffic.ledger.table');
  const format = useFormatter();
  if (!change) return <span className="text-muted-foreground">—</span>;
  const shipped = change.shippedAt ? new Date(change.shippedAt) : null;
  const hint =
    shipped && !Number.isNaN(shipped.getTime())
      ? t('changeHint', {
          title: change.title,
          date: format.dateTime(shipped, { year: 'numeric', month: 'short', day: 'numeric' }),
        })
      : change.title;
  const tag = ledgerProofTag(change);
  return (
    <span className="inline-flex max-w-[240px] flex-wrap items-center gap-1.5" title={hint}>
      {change.actionId ? (
        <Link
          href={actionHref(change.actionId)}
          data-action="traffic.ledger.openAction"
          className="truncate text-sm font-medium underline-offset-4 hover:underline"
        >
          {change.actionCode ?? change.title}
        </Link>
      ) : (
        <span className="truncate text-xs text-muted-foreground">{change.title}</span>
      )}
      {tag?.kind === 'noChange' ? (
        // The ledger's own tag, gray as Measuring: measured, without a change.
        <Badge variant="outline" data-proof-tag="no-change" className="text-muted-foreground">
          {t('noChange')}
        </Badge>
      ) : (
        <ProofTagBadge tag={tag ?? undefined} />
      )}
    </span>
  );
}

/** Analytics' days and HubSpot's deals are dates; the snippet's records have their time. */
const isDateOnly = (entry: LedgerEntry) =>
  entry.kind === 'ga_day' || entry.kind === 'ga_key' || entry.kind === 'deal';

function LedgerRow({
  entry,
  columns,
}: {
  entry: LedgerEntry;
  columns: ReturnType<typeof ledgerColumns>;
}) {
  const t = useTranslations('traffic.ledger');
  const tCurrency = useTranslations('traffic.currency');
  const format = useFormatter();
  // An open deal isn't revenue yet, nor is a lost one: their amounts are gray.
  const notRevenue = entry.kind === 'deal' && entry.status !== 'won';
  return (
    <TableRow data-kind={entry.kind} className="hover:bg-muted/50">
      <TableCell className="ps-6 text-sm">
        <RecordLabel entry={entry} />
        {!isDateOnly(entry) && (
          <span className="ms-2 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
            {format.dateTime(new Date(entry.occurredAt), { hour: 'numeric', minute: '2-digit' })}
          </span>
        )}
      </TableCell>
      <TableCell className="text-sm">
        {entry.aiSource ? getPlatformName(entry.aiSource) : '—'}
      </TableCell>
      {columns.landing && (
        <TableCell className="max-w-[220px]">
          {entry.landing ? (
            <span
              className="line-clamp-1 font-mono text-xs text-muted-foreground"
              title={entry.landing}
            >
              {entry.landing}
            </span>
          ) : entry.source === 'ga4' ? (
            <span
              className="text-xs text-muted-foreground"
              data-slot="ledger-landing-unknown"
              title={t('table.landingUnknownHint')}
            >
              {t('table.landingUnknown')}
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </TableCell>
      )}
      {columns.change && (
        <TableCell>
          {entry.change || !entry.landing ? (
            <ChangeCell change={entry.change} />
          ) : (
            // Its page is known, and nothing was shipped on it before.
            <span className="text-xs text-muted-foreground">{t('table.noneShipped')}</span>
          )}
        </TableCell>
      )}
      {columns.source && (
        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
          {t(`sources.${entry.source}`)}
        </TableCell>
      )}
      <TableCell
        data-slot="ledger-amount"
        className={cn('pe-6 text-end text-sm tabular-nums', notRevenue && 'text-muted-foreground')}
      >
        {entry.value === null ? '—' : formatMoney(entry.value, entry.currency)}
        {entry.kind === 'ga_day' && !!entry.value && !entry.currency && (
          <span className="block text-[11px] text-muted-foreground">{tCurrency('short')}</span>
        )}
        {isFixedValue(entry) && (
          <span className="block text-[11px] text-muted-foreground">{t('table.fixedValue')}</span>
        )}
      </TableCell>
    </TableRow>
  );
}

/** A filter chip: a kind, or one type of lead. */
interface LedgerChip {
  id: string;
  kind: LedgerFilterKind;
  goal?: FormGoal;
  label: string;
  count: number;
}

function LedgerTable({
  ledger,
  sellsOnline,
  exportActions,
}: {
  ledger: AiLedger;
  sellsOnline: boolean;
  exportActions?: ReactNode;
}) {
  const t = useTranslations('traffic.ledger.table');
  const tLedger = useTranslations('traffic.ledger');
  const tGoals = useTranslations('traffic.ledger.table.record.goals');
  const format = useFormatter();
  const [chip, setChip] = useState<string>('all');
  const [aiSource, setAiSource] = useState('');
  const [search, setSearch] = useState('');
  // A brand that isn't a store filters its leads by goal, where it has several.
  const goals = sellsOnline ? [] : leadGoals(ledger);
  const formChip =
    ledger.totals.gaKeys !== null
      ? tLedger('leads.keyEvents')
      : sellsOnline
        ? t('kinds.form')
        : tLedger('leads.title');
  // No Deals chip without a CRM.
  const chips = LEDGER_FILTER_KINDS.flatMap((k): LedgerChip[] => {
    if (k === 'deal' && !connectedDeals(ledger) && ledger.counts.deal === 0) return [];
    if (k === 'form' && goals.length > 1) {
      return goals.map((g) => ({
        id: `form:${g.goal}`,
        kind: k,
        goal: g.goal,
        label: tGoals(g.goal),
        count: g.count,
      }));
    }
    return [
      {
        id: k,
        kind: k,
        label: k === 'form' ? formChip : t(`kinds.${k}`),
        count: filterKindCount(ledger, k),
      },
    ];
  });
  const picked = chips.find((c) => c.id === chip) ?? chips[0];
  const { kind, goal } = picked;
  const rows = filterLedger(ledger.entries, { kind, goal, aiSource, search });
  // By every record, not the filtered ones: a filter never moves the columns.
  const columns = ledgerColumns(ledger.entries);
  const pager = usePagination(rows.length, `${picked.id}|${aiSource}|${search}`, LEDGER_PAGE_SIZE);
  const thisYear = new Date().getUTCFullYear();
  const dayOf = (entry: LedgerEntry) => {
    const at = new Date(entry.occurredAt);
    return format.dateTime(at, {
      month: 'long',
      day: 'numeric',
      ...(at.getUTCFullYear() === thisYear ? {} : { year: 'numeric' }),
      ...(isDateOnly(entry) ? { timeZone: 'UTC' } : {}),
    });
  };
  // A capped list may stop in the middle of its oldest day: no total for it.
  const oldest = ledger.entries.at(-1);
  const days = ledgerDays(
    rows.slice(pager.start, pager.end),
    rows,
    dayOf,
    oldest && isLedgerCapped(ledger) ? dayOf(oldest) : null,
  );
  // The record, the AI source and the amount, and the columns with something in them.
  const span = 3 + Number(columns.landing) + Number(columns.change) + Number(columns.source);
  const sourceItems = [
    { value: '', label: t('allSources') },
    ...ledger.sources.map((s) => ({ value: s.source, label: getPlatformName(s.source) })),
  ];
  const hasOpenDeals = ledger.entries.some((e) => e.kind === 'deal' && e.status === 'open');

  return (
    <Card data-slot="ledger-table">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-1.5 text-sm font-medium">
            {t('title')}
            <InfoTip content={t('info')} />
          </CardTitle>
          <div className="flex shrink-0 items-center gap-1.5">
            {exportActions}
            {rows.length > 0 && <CardImage card="revenue-ledger" />}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <div role="group" aria-label={t('title')} className="contents">
            {chips.map((c) => (
              <button
                key={c.id}
                type="button"
                data-kind-filter={c.id}
                aria-pressed={picked.id === c.id}
                onClick={() => setChip(c.id)}
                className={cn(
                  'flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors',
                  picked.id === c.id
                    ? SEGMENT_ON + ' border-transparent dark:border-foreground/30'
                    : SEGMENT_OFF,
                )}
              >
                <span className="inline-block first-letter:uppercase">{c.label}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatNumber(c.count)}
                </span>
              </button>
            ))}
          </div>
          <div className="ms-auto flex flex-wrap items-center gap-2" data-card-image="skip">
            <div className="relative w-56">
              <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('search')}
                aria-label={t('search')}
                className="h-8 ps-8 text-xs"
              />
            </div>
            <Select
              value={aiSource}
              onValueChange={(v) => setAiSource(v || '')}
              items={sourceItems}
            >
              <SelectTrigger className="h-8 w-44 text-xs" aria-label={t('allSources')}>
                <SelectValue placeholder={t('allSources')} />
              </SelectTrigger>
              <SelectContent>
                {sourceItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {rows.length === 0 ? (
          <p className="px-6 pb-4 text-sm text-muted-foreground">{t('noMatch')}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="ps-6">{t('columns.record')}</TableHead>
                <TableHead>{t('columns.aiSource')}</TableHead>
                {columns.landing && <TableHead>{t('columns.landing')}</TableHead>}
                {columns.change && <TableHead>{t('columns.change')}</TableHead>}
                {columns.source && <TableHead>{t('columns.source')}</TableHead>}
                <TableHead className="pe-6 text-end">{t('columns.amount')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {days.map((day) => (
                <Fragment key={day.day}>
                  <TableRow data-slot="ledger-day" className="bg-muted/40 hover:bg-muted/40">
                    <TableCell colSpan={span - 1} className="ps-6 py-1.5 text-xs font-medium">
                      {day.day}
                    </TableCell>
                    <TableCell className="py-1.5 pe-6 text-end text-xs font-medium tabular-nums">
                      {day.revenue.map((r) => formatMoney(r.amount, r.currency)).join(' · ')}
                    </TableCell>
                  </TableRow>
                  {day.entries.map((entry) => (
                    <LedgerRow key={entry.id} entry={entry} columns={columns} />
                  ))}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        )}
        <TablePager
          page={pager.page}
          totalPages={pager.totalPages}
          total={rows.length}
          start={pager.start}
          end={pager.end}
          onPage={pager.setPage}
        />
        {ledger.entries.length > 0 && (
          <div className="space-y-1 border-t px-6 py-3 text-xs text-muted-foreground">
            {!columns.source && (
              <p data-slot="ledger-source">
                {t('onlySource', { source: tLedger(`sources.${ledger.entries[0].source}`) })}
              </p>
            )}
            {columns.change && <p data-slot="ledger-not-cause">{t('notCause')}</p>}
            {/* A column with nothing in it is left out: what would fill it. */}
            {!columns.landing && <p data-slot="ledger-no-landing">{t('noLanding')}</p>}
            {!columns.change && <p data-slot="ledger-no-change">{t('noChanges')}</p>}
            {hasOpenDeals && <p>{t('openNote')}</p>}
            {isLedgerCapped(ledger) && (
              <p>
                {t('capped', {
                  shown: formatNumber(ledger.entries.length),
                  total: formatNumber(filterKindCount(ledger, 'all')),
                })}
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
