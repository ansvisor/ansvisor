'use client';

import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import {
  ArrowRight,
  Crown,
  FileText,
  Handshake,
  Plug,
  Search,
  ShoppingCart,
  Sparkles,
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { ProofTagBadge } from '@/components/action-center/action-table';
import { AskWhyInChat } from '@/components/brand-visibility/ask-why-in-chat';
import { CHOOSE_PLAN_HREF } from '@/components/providers/upgrade-gate';
import { TablePager, usePagination } from '@/components/table-pager';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button-variants';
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
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useUserRole } from '@/hooks/use-user-role';
import { actionHref } from '@/lib/action-center/queue';
import {
  LEDGER_FILTER_KINDS,
  filterKindCount,
  filterLedger,
  formFigures,
  hasLedgerData,
  isFixedValue,
  isLedgerCapped,
  ledgerProofTag,
  ledgerSummary,
  mainMoney,
  orderFigures,
  type AiLedger,
  type LedgerChange,
  type LedgerEntry,
  type LedgerFilterKind,
  type Money,
} from '@/lib/ai-ledger';
import { brandSettingsPath } from '@/lib/brand-path';
import { formatMoney, formatNumber } from '@/lib/format';
import { numberFormat } from '@/lib/number-format';
import { formatMoneyIn } from '@/lib/traffic-ai-value';
import { getPlatformName } from '@/lib/traffic-platforms';
import { HUBSPOT_SETTINGS_PATH, googleSourceStatus } from '@/lib/traffic-sources';
import { getTrafficLedger, getTrafficVisibility } from '@/lib/traffic-reads';
import { fromKeptRead } from '@/lib/traffic-read-cache';
import type { SourceState } from '@/lib/actions/integrations';
import type { TrafficDateWindow, TrafficSummary, TrafficVisibility } from '@/lib/actions/traffic';
import { cn } from '@/lib/utils';
import { InfoTip, MetricCard } from '../(brand-visibility)/insights/_kpi-cards';
import { TONE_TEXT, upIsGood } from '../(brand-visibility)/insights/kpi-format';
import { SourceUnavailable } from './_source-gate';
import { useRangeReady } from './_range-ready';

/**
 * AI Traffic › Revenue ledger (the owner's mockup of 12 Dec 2026, section 1;
 * 00612): at the top of the tab that was Conversions, what visitors from AI
 * assistants brought in the page's range. A sentence that sums it up, with
 * "Ask why in Chat"; three cards (orders, forms, HubSpot deals); the strip
 * from visibility to revenue; and the ledger itself, every order, form and
 * deal with the last change shipped on its page. The two cards that were the
 * tab stay below it, as they were. Without a conversion from the snippet in
 * the range, Google Analytics' key events from AI sessions fill the forms'
 * place, one row per day and AI platform (00614).
 *
 * The rules are lib/ai-ledger.ts's: currencies are never added together and
 * orders never with deals, so there is no "total revenue". Every plan sees
 * the ledger; HubSpot's deals come with crm_integrations, as the AI-sourced
 * pipeline's do, and the server reads them only then.
 */

/** Rows a page of the ledger shows. */
export const LEDGER_PAGE_SIZE = 25;

const FORM_GOALS = ['signup', 'demo', 'newsletter', 'custom'] as const;
type FormGoal = (typeof FORM_GOALS)[number];
/** A form's goal as the ledger names it; another name counts as custom, as the snippet files it. */
const formGoalOf = (goal: string | null): FormGoal =>
  (FORM_GOALS as readonly string[]).includes(goal ?? '') ? (goal as FormGoal) : 'custom';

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
  domain,
  canConnect,
  onConnected,
  conversionsEnabled,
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
  domain: string | undefined;
  canConnect: boolean;
  onConnected: () => void;
  /** Whether the brand follows AI visitors to conversions (CE-017). */
  conversionsEnabled: boolean;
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

  let body: ReactNode;
  if (!current) {
    body = <Skeleton className="h-48 w-full" />;
  } else if (!ledger) {
    body = <p className="text-sm text-muted-foreground">{t('failed')}</p>;
  } else if (!hasLedgerData(ledger)) {
    body = (
      <EmptyLedger
        brandId={brandId}
        ledger={ledger}
        rangeLabel={rangeLabel}
        ga={ga}
        domain={domain}
        canConnect={canConnect}
        onConnected={onConnected}
        conversionsEnabled={conversionsEnabled}
      />
    );
  } else {
    body = (
      <>
        <LedgerSummaryLine ledger={ledger} />
        <LedgerKpis ledger={ledger} />
        <ScoreToRevenue
          ledger={ledger}
          visibility={visibility?.key === key ? visibility.result : null}
          summary={summary}
        />
        <LedgerTable ledger={ledger} exportActions={exportActions} />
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
    | 'forms'
    | 'keyEvents'
    | 'won'
    | 'wonMoney'
    | 'topPage';
  values: Record<string, string | number>;
};

/** The facts the sentence says, each only when there is something to say. */
export function summaryFacts(ledger: AiLedger, locale: string): SummaryFact[] {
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
              values: { amount: money(s.orders.money), count: s.orders.moreCurrencies },
            }
          : { key: 'revenue', values: { amount: money(s.orders.money) } },
      );
      const change = upIsGood(s.orders.change, { percent: true, locale });
      if (change) facts.push({ key: 'change', values: { change: change.text } });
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
  const facts = summaryFacts(ledger, locale);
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

const footButton = cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-6 self-start text-xs');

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

function LedgerKpis({ ledger }: { ledger: AiLedger }) {
  const t = useTranslations('traffic.ledger');
  const tGoals = useTranslations('traffic.aiValue.goals');
  const locale = useLocale();
  const { canUse, requiredPlanFor } = useFeatureGate();
  const { canManage, canAdmin } = useUserRole();

  const orders = orderFigures(ledger);
  const main = orders.via === 'ga4' ? (orders.revenue[0] ?? null) : mainMoney(orders.revenue);
  // The other currencies, each on its own: never added to the main one.
  const others = orders.revenue.filter((m) => m.currency !== null && m.currency !== main?.currency);
  const countText =
    orders.via === 'ga4'
      ? t('kpis.purchasesCount', { count: orders.count })
      : t('kpis.ordersCount', { count: orders.count });

  // The snippet's forms by goal, or Google Analytics' key events in their place.
  const forms = formFigures(ledger);
  const goals = ledger.totals.forms.goals
    .slice(0, 3)
    .map((g) => tGoals(formGoalOf(g.goal), { count: g.count }))
    .join(' · ');

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3" data-slot="ledger-kpis">
      <MetricCard
        label={t('kpis.orders')}
        tooltip={t('kpis.ordersTip')}
        icon={ShoppingCart}
        value={main ? money(main) : formatNumber(orders.count)}
        delta={main ? upIsGood(orders.revenueChange, { percent: true, locale }) : null}
        sub={
          orders.count === 0
            ? t('kpis.noOrders')
            : others.length > 0
              ? `${countText} · ${t('kpis.alsoIn', { amounts: others.map(money).join(' · ') })}`
              : countText
        }
        footer={
          <SourceFoot>
            {t(`sources.${orders.via === 'ga4' ? 'ga4' : orderSourceKey(ledger)}`)}
          </SourceFoot>
        }
      />
      <MetricCard
        label={t('kpis.forms')}
        tooltip={t('kpis.formsTip')}
        icon={FileText}
        value={formatNumber(forms.count)}
        delta={
          forms.prevCount === null ? null : upIsGood(forms.count - forms.prevCount, { locale })
        }
        sub={
          forms.via === 'ga4'
            ? t('kpis.keyEventsCount', { count: forms.count })
            : forms.count === 0
              ? t('kpis.noForms')
              : goals
        }
        footer={<SourceFoot>{t(`sources.${forms.via}`)}</SourceFoot>}
      />
      <DealsCard
        ledger={ledger}
        allowed={canUse('crm_integrations')}
        plan={requiredPlanFor('crm_integrations')}
        canManage={canManage}
        canAdmin={canAdmin}
      />
    </div>
  );
}

/**
 * HubSpot's deals: won ones' amount, the open ones' beside it, never added
 * to the orders. Below Growth the card says which plan brings them; without
 * HubSpot, that it isn't connected, with Connect for those who may.
 */
function DealsCard({
  ledger,
  allowed,
  plan,
  canManage,
  canAdmin,
}: {
  ledger: AiLedger;
  allowed: boolean;
  plan: string;
  canManage: boolean;
  canAdmin: boolean;
}) {
  const t = useTranslations('traffic.ledger.kpis');
  const tSources = useTranslations('traffic.ledger.sources');
  const deals = ledger.totals.deals;
  const card = (props: { value: string; sub: ReactNode; footer: ReactNode; locked?: boolean }) => (
    <MetricCard
      label={t('deals')}
      tooltip={t('dealsTip')}
      icon={props.locked ? Crown : Handshake}
      value={props.value}
      sub={props.sub}
      footer={props.footer}
    />
  );

  if (!allowed || !deals) {
    return card({
      locked: true,
      value: '—',
      sub: t('locked', { plan }),
      footer: canAdmin ? (
        <Link href={CHOOSE_PLAN_HREF} className={footButton}>
          {t('upgrade')}
        </Link>
      ) : (
        <SourceFoot>{t('askAdmin')}</SourceFoot>
      ),
    });
  }
  if (!deals.connected) {
    return card({
      value: '—',
      sub: t('hubspotOff'),
      footer: canManage ? (
        <Link href={HUBSPOT_SETTINGS_PATH} className={footButton}>
          {t('connect')}
        </Link>
      ) : (
        <SourceFoot>{tSources('hubspot')}</SourceFoot>
      ),
    });
  }
  const won = mainMoney(deals.won);
  const open = mainMoney(deals.open);
  return card({
    value: won ? money(won) : formatNumber(deals.wonCount),
    sub:
      deals.wonCount + deals.openCount === 0
        ? t('noDeals')
        : open
          ? t('dealsOpenSub', { won: deals.wonCount, open: deals.openCount, amount: money(open) })
          : t('dealsSub', { won: deals.wonCount, open: deals.openCount }),
    footer: <SourceFoot>{tSources('hubspot')}</SourceFoot>,
  });
}

// ─── From visibility to revenue ───────────────────────────────────────────────

/**
 * The strip from score to revenue: the AI visibility score (left out when it
 * can't be read), the AI visits the page counts, the orders and forms they
 * brought, and the orders' revenue in the main currency. Each step's line
 * says how it follows from the one before.
 */
function ScoreToRevenue({
  ledger,
  visibility,
  summary,
}: {
  ledger: AiLedger;
  visibility: TrafficVisibility | null;
  summary: TrafficSummary | null;
}) {
  const t = useTranslations('traffic.ledger.flow');
  const locale = useLocale();
  const f = numberFormat(locale);
  const orders = orderFigures(ledger);
  const main = orders.via === 'ga4' ? (orders.revenue[0] ?? null) : mainMoney(orders.revenue);
  const currencies = orders.revenue.filter((m) => m.currency !== null).length;
  const visits = summary?.totalVisits ?? null;
  const conversions = orders.count + formFigures(ledger).count;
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
  steps.push({
    id: 'conversions',
    label: t('conversions'),
    value: formatNumber(conversions),
    sub: visits ? t('conversionsSub', { share: f.percent((conversions / visits) * 100, 1) }) : null,
  });
  steps.push({
    id: 'revenue',
    label: t('revenue'),
    value: main ? money(main) : '—',
    // Per visit only in one currency: a share of all AI visits in each would mislead.
    sub:
      main && visits && currencies <= 1
        ? t('perVisit', {
            amount: main.currency
              ? formatMoneyIn(main.amount / visits, main.currency, 2)
              : f.number(main.amount / visits, 2),
          })
        : null,
  });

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

function LedgerRow({ entry }: { entry: LedgerEntry }) {
  const t = useTranslations('traffic.ledger');
  const format = useFormatter();
  const at = new Date(entry.occurredAt);
  const thisYear = at.getUTCFullYear() === new Date().getUTCFullYear();
  // Analytics' days and HubSpot's deals are dates; the snippet's records have their time.
  const when =
    entry.kind === 'ga_day' || entry.kind === 'ga_key' || entry.kind === 'deal'
      ? format.dateTime(at, {
          month: 'short',
          day: 'numeric',
          ...(thisYear ? {} : { year: 'numeric' }),
          timeZone: 'UTC',
        })
      : format.dateTime(at, {
          month: 'short',
          day: 'numeric',
          ...(thisYear ? {} : { year: 'numeric' }),
          hour: 'numeric',
          minute: '2-digit',
        });
  // An open deal isn't revenue yet, nor is a lost one: their amounts are gray.
  const notRevenue = entry.kind === 'deal' && entry.status !== 'won';
  return (
    <TableRow data-kind={entry.kind} className="hover:bg-muted/50">
      <TableCell className="ps-6 whitespace-nowrap text-xs text-muted-foreground tabular-nums">
        {when}
      </TableCell>
      <TableCell className="text-sm">
        <RecordLabel entry={entry} />
      </TableCell>
      <TableCell className="text-sm">
        {entry.aiSource ? getPlatformName(entry.aiSource) : '—'}
      </TableCell>
      <TableCell className="max-w-[220px]">
        {entry.landing ? (
          <span
            className="line-clamp-1 font-mono text-xs text-muted-foreground"
            title={entry.landing}
          >
            {entry.landing}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
      <TableCell
        data-slot="ledger-amount"
        className={cn('text-end text-sm tabular-nums', notRevenue && 'text-muted-foreground')}
      >
        {entry.value === null ? '—' : formatMoney(entry.value, entry.currency)}
        {isFixedValue(entry) && (
          <span className="block text-[11px] text-muted-foreground">{t('table.fixedValue')}</span>
        )}
      </TableCell>
      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
        {t(`sources.${entry.source}`)}
      </TableCell>
      <TableCell className="pe-6">
        <ChangeCell change={entry.change} />
      </TableCell>
    </TableRow>
  );
}

function LedgerTable({ ledger, exportActions }: { ledger: AiLedger; exportActions?: ReactNode }) {
  const t = useTranslations('traffic.ledger.table');
  const [kind, setKind] = useState<LedgerFilterKind>('all');
  const [aiSource, setAiSource] = useState('');
  const [search, setSearch] = useState('');
  const rows = useMemo(
    () => filterLedger(ledger.entries, { kind, aiSource, search }),
    [ledger.entries, kind, aiSource, search],
  );
  const pager = usePagination(rows.length, `${kind}|${aiSource}|${search}`, LEDGER_PAGE_SIZE);
  // No Deals chip on a plan without them.
  const kinds = LEDGER_FILTER_KINDS.filter(
    (k) => k !== 'deal' || ledger.totals.deals !== null || ledger.counts.deal > 0,
  );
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
          {exportActions}
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-2">
          {kinds.map((k) => (
            <button
              key={k}
              type="button"
              data-kind-filter={k}
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                'flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors',
                kind === k
                  ? SEGMENT_ON + ' border-transparent dark:border-foreground/30'
                  : SEGMENT_OFF,
              )}
            >
              {t(`kinds.${k}`)}
              <span className="text-xs text-muted-foreground tabular-nums">
                {formatNumber(filterKindCount(ledger, k))}
              </span>
            </button>
          ))}
          <div className="ms-auto flex flex-wrap items-center gap-2">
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
                <TableHead className="ps-6">{t('columns.date')}</TableHead>
                <TableHead>{t('columns.record')}</TableHead>
                <TableHead>{t('columns.aiSource')}</TableHead>
                <TableHead>{t('columns.landing')}</TableHead>
                <TableHead className="text-end">{t('columns.amount')}</TableHead>
                <TableHead>{t('columns.source')}</TableHead>
                <TableHead className="pe-6">{t('columns.change')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice(pager.start, pager.end).map((entry) => (
                <LedgerRow key={entry.id} entry={entry} />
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
        {(hasOpenDeals || isLedgerCapped(ledger)) && (
          <div className="space-y-1 border-t px-6 py-3 text-xs text-muted-foreground">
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

// ─── Nothing yet ──────────────────────────────────────────────────────────────

/**
 * A range without a record: what fills the ledger, and what each source
 * needs. Conversions from AI visits (the snippet and the Shopify pixel),
 * Google Analytics (its state in full, as the other sections show it) and
 * HubSpot (the plan that brings it, or Connect).
 */
function EmptyLedger({
  brandId,
  ledger,
  rangeLabel,
  ga,
  domain,
  canConnect,
  onConnected,
  conversionsEnabled,
}: {
  brandId: string;
  ledger: AiLedger;
  rangeLabel: string;
  ga: SourceState | null;
  domain: string | undefined;
  canConnect: boolean;
  onConnected: () => void;
  conversionsEnabled: boolean;
}) {
  const t = useTranslations('traffic.ledger.empty');
  const { requiredPlanFor } = useFeatureGate();
  const { canManage } = useUserRole();
  const gaMissing = ga !== null && googleSourceStatus(ga) !== 'connected';
  const deals = ledger.totals.deals;
  const link = (href: string, text: string) => (
    <Link href={href} className="font-medium text-foreground underline-offset-4 hover:underline">
      {text}
    </Link>
  );

  const rows: { id: string; icon: ReactNode; text: string; action?: ReactNode }[] = [
    {
      id: 'conversions',
      icon: <ShoppingCart className="h-3.5 w-3.5" />,
      text: conversionsEnabled ? t('conversionsOn') : t('conversionsOff'),
      action: conversionsEnabled
        ? undefined
        : canManage
          ? link(brandSettingsPath(brandId, 'tracking'), t('turnOn'))
          : t('askManager'),
    },
    {
      id: 'ga',
      icon: <Plug className="h-3.5 w-3.5" />,
      text: gaMissing ? t('gaOff') : t('gaOn'),
    },
    {
      id: 'hubspot',
      icon: deals ? <Handshake className="h-3.5 w-3.5" /> : <Crown className="h-3.5 w-3.5" />,
      text: !deals
        ? t('hubspotLocked', { plan: requiredPlanFor('crm_integrations') })
        : deals.connected
          ? t('hubspotOn')
          : t('hubspotOff'),
      action:
        deals && !deals.connected && canManage
          ? link(HUBSPOT_SETTINGS_PATH, t('connectHubspot'))
          : undefined,
    },
  ];

  return (
    <Card data-slot="ledger-empty">
      <CardContent className="space-y-3">
        <div className="space-y-1">
          <p className="text-sm font-semibold">{t('title', { range: rangeLabel })}</p>
          <p className="max-w-3xl text-xs text-muted-foreground">{t('body')}</p>
        </div>
        <ul className="space-y-2 text-xs">
          {rows.map((row) => (
            <li key={row.id} data-source={row.id} className="flex items-start gap-2">
              <span className="mt-0.5 text-muted-foreground">{row.icon}</span>
              <span className="text-muted-foreground">
                {row.text}
                {row.action && <> {row.action}</>}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
      {gaMissing && ga && (
        <div className="border-t">
          <SourceUnavailable
            provider="google-analytics"
            state={ga}
            domain={domain}
            canConnect={canConnect}
            onConnected={onConnected}
          />
        </div>
      )}
    </Card>
  );
}
