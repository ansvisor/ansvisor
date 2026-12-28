/**
 * AI Traffic › Revenue ledger (00612): the orders, forms and deals AI
 * assistants brought, in one list, each tied to the last change shipped on
 * its page. The orders and forms are the tracking snippet's and the Shopify
 * pixel's (00286); Google Analytics' AI purchases join by day, platform and page
 * only when neither credited an order with a value in the range, so an
 * order is counted once, and its other key events (00614) only when neither
 * counted a conversion at all; HubSpot's AI-sourced deals come with the
 * plan's crm_integrations (00520).
 *
 * Currencies are never added together, and orders never with deals: every
 * total here is per currency, and the tab shows them apart. Each sentence it
 * says is a template over these figures, never a model's.
 *
 * A plain module, so the action, the tab, its export and their tests share
 * one set of rules.
 */

import { percentChange } from '@/lib/format';
import { proofTagOf, type ProofTag } from '@/lib/impact/proof';
import { OUTCOMES, type ImpactOutcome } from '@/lib/impact/report';
import { actionCode } from '@/lib/action-center/action-ref';
import type { OrderNote } from '@/lib/one-order';
import { getPlatformName } from '@/lib/traffic-platforms';

/** The records the tab reads at most: it lists and pages these; the counts cover every one. */
export const LEDGER_LIMIT = 500;
/** The records an export reads at most: the function's own cap. */
export const LEDGER_EXPORT_LIMIT = 2000;

export const LEDGER_KINDS = ['order', 'form', 'deal', 'ga_day', 'ga_key'] as const;
/**
 * An order or a form (the snippet, the pixel), a HubSpot deal, or a day of
 * Analytics' purchases (ga_day) or of its other key events (ga_key, 00614).
 */
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export const LEDGER_SOURCES = ['shopify', 'snippet', 'page', 'ga4', 'hubspot'] as const;
/**
 * Where a record came from: the Shopify pixel, the tracking snippet, one of the brand's
 * thank-you pages (00616, markThankYouPages), Google Analytics, HubSpot.
 */
export type LedgerSource = (typeof LEDGER_SOURCES)[number];

export const DEAL_STATUSES = ['won', 'open', 'lost'] as const;
export type DealStatus = (typeof DEAL_STATUSES)[number];

export type ProofConfidence = 'low' | 'medium' | 'high';

/** The last change shipped on a record's page before it (ship_events, 00421). */
export interface LedgerChange {
  id: string;
  /** The action it belongs to; null for a change shipped without one. */
  actionId: string | null;
  /** The action's code, "AC-03"; null without an action. */
  actionCode: string | null;
  title: string;
  shippedAt: string;
  /** Its measurement (impact_measurements); null before one exists. */
  outcome: ImpactOutcome | null;
  confidence: ProofConfidence | null;
  /** The measurement's primary effect, in points. */
  effect: number | null;
}

export interface LedgerEntry {
  id: string;
  occurredAt: string;
  kind: LedgerKind;
  /** A deal's: won, open or lost; null for every other kind. */
  status: DealStatus | null;
  /** The AI platform's key (chatgpt.com), or the raw source the list doesn't name. */
  aiSource: string | null;
  /** The page the AI visit landed on, as a key ("/gift-guide"); null when Analytics names none. */
  landing: string | null;
  /** Null when sent without a value (or, for an order, without its currency). */
  value: number | null;
  /** Null for Analytics, which stores none, and for a record without a value. */
  currency: string | null;
  source: LedgerSource;
  /** An order's or a form's goal (order, booking, signup, demo, newsletter, custom). */
  goal: string | null;
  /** The form's or the call's own name ("pricing-demo"). */
  label: string | null;
  /** Analytics' purchases that day on that page, for a ga_day. */
  purchases: number | null;
  /** Analytics' key events that day on that page less its purchases, for a ga_key. */
  keyEvents: number | null;
  change: LedgerChange | null;
}

/** An amount in one currency, and how many records it adds up. Null currency: counted, never summed. */
export interface Money {
  currency: string | null;
  amount: number;
  count: number;
}

export interface LedgerTotals {
  orders: {
    count: number;
    /** Per currency, the most orders first; orders without a value aren't in it. */
    revenue: Money[];
    /** The period before, as long; null when the snippet wasn't counting through all of it. */
    prev: { count: number; revenue: Money[] } | null;
  };
  forms: {
    count: number;
    goals: { goal: string; count: number }[];
    prev: number | null;
  };
  /** Null when the plan doesn't include HubSpot (crm_integrations). */
  deals: {
    connected: boolean;
    wonCount: number;
    openCount: number;
    lostCount: number;
    won: Money[];
    open: Money[];
  } | null;
  /** Google Analytics' AI purchases, when the list holds its days. */
  ga: {
    purchases: number;
    revenue: number;
    /** Analytics' own AI sessions in the range (00760): what its revenue is divided by. */
    sessions: number | null;
    /** The property's currency (00755); null while it isn't known. */
    currency: string | null;
    prev: { purchases: number; revenue: number } | null;
    /** One order that makes much of the revenue or its change (one-order.ts). */
    oneOrder?: OrderNote | null;
  } | null;
  /**
   * Google Analytics' key events from AI sessions less its purchases, when
   * the list holds them: only when the snippet and the pixel counted no
   * conversion in the range (00614). The period before is null when
   * Analytics doesn't cover all of it.
   */
  gaKeys: { keyEvents: number; prev: number | null } | null;
  /** The landing page orders brought the most revenue to. */
  topPage: { page: string; currency: string | null; revenue: number; orders: number } | null;
}

export interface AiLedger {
  /** The newest first, at most the limit read. */
  entries: LedgerEntry[];
  /** Every record of each kind in the range, past the limit too. */
  counts: Record<LedgerKind, number>;
  /** Records per AI source, the most first. */
  sources: { source: string; count: number }[];
  totals: LedgerTotals;
}

// ─── Reading the function's answer ────────────────────────────────────────────

const num = (v: unknown) => Number(v) || 0;
const maybeNum = (v: unknown) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
const list = (v: unknown) =>
  Array.isArray(v) ? (v as unknown[]).filter(isRecord) : ([] as Record<string, unknown>[]);
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
const oneOf = <T extends string>(values: readonly T[], v: unknown): T | null =>
  (values as readonly unknown[]).includes(v) ? (v as T) : null;

/** A jsonb list of amounts per currency, read defensively and kept apart by currency. */
export function moneyList(v: unknown): Money[] {
  return sumByCurrency(
    list(v).map((m) => ({ currency: str(m.currency), amount: num(m.amount), count: num(m.count) })),
  );
}

/** A change as the function returns it (ship_events with its action and measurement); null without one. */
export function changeOf(v: unknown): LedgerChange | null {
  if (!isRecord(v) || !str(v.id)) return null;
  const actionNo = maybeNum(v.action_no);
  const actionId = str(v.action_id);
  return {
    id: String(v.id),
    actionId,
    actionCode:
      actionId && actionNo !== null
        ? actionCode({ actionNo, brandNo: maybeNum(v.brand_no) })
        : null,
    title: str(v.title) ?? '',
    shippedAt: String(v.shipped_at ?? ''),
    outcome: oneOf(OUTCOMES, v.outcome),
    confidence: oneOf(['low', 'medium', 'high'] as const, v.confidence),
    effect: maybeNum(v.effect),
  };
}

function entryOf(r: Record<string, unknown>): LedgerEntry | null {
  const kind = oneOf(LEDGER_KINDS, r.kind);
  const source = oneOf(LEDGER_SOURCES, r.source);
  if (!kind || !source || !str(r.id) || !str(r.occurred_at)) return null;
  return {
    id: String(r.id),
    occurredAt: String(r.occurred_at),
    kind,
    status: kind === 'deal' ? oneOf(DEAL_STATUSES, r.status) : null,
    aiSource: str(r.ai_source),
    landing: str(r.landing),
    value: maybeNum(r.value),
    currency: str(r.currency),
    source,
    goal: str(r.goal),
    label: str(r.label),
    purchases: maybeNum(r.purchases),
    keyEvents: maybeNum(r.key_events),
    change: changeOf(r.change),
  };
}

/**
 * ai_revenue_ledger's jsonb as the tab reads it; null for an answer without one (no access).
 * `gaCurrency` is the Analytics property's (brands.ga_currency): the function leaves its
 * purchases without one.
 */
export function parseAiLedger(raw: unknown, gaCurrency: string | null = null): AiLedger | null {
  if (!isRecord(raw)) return null;
  const counts = isRecord(raw.counts) ? raw.counts : {};
  const totals = isRecord(raw.totals) ? raw.totals : {};
  const orders = isRecord(totals.orders) ? totals.orders : {};
  const ordersPrev = isRecord(orders.prev) ? orders.prev : null;
  const forms = isRecord(totals.forms) ? totals.forms : {};
  const deals = isRecord(totals.deals) ? totals.deals : null;
  const ga = isRecord(totals.ga) ? totals.ga : null;
  const gaPrev = ga && isRecord(ga.prev) ? ga.prev : null;
  const gaKeys = isRecord(totals.ga_keys) ? totals.ga_keys : null;
  const top = isRecord(totals.top_page) ? totals.top_page : null;
  return {
    entries: list(raw.entries)
      .map(entryOf)
      .filter((e): e is LedgerEntry => e !== null)
      .map((e) => (e.kind === 'ga_day' ? { ...e, currency: e.currency ?? gaCurrency } : e)),
    counts: {
      order: num(counts.order),
      form: num(counts.form),
      deal: num(counts.deal),
      ga_day: num(counts.ga_day),
      ga_key: num(counts.ga_key),
    },
    sources: list(raw.sources)
      .map((s) => ({ source: String(s.source ?? ''), count: num(s.count) }))
      .filter((s) => s.source !== ''),
    totals: {
      orders: {
        count: num(orders.count),
        revenue: moneyList(orders.revenue),
        prev: ordersPrev
          ? { count: num(ordersPrev.count), revenue: moneyList(ordersPrev.revenue) }
          : null,
      },
      forms: {
        count: num(forms.count),
        goals: list(forms.goals)
          .map((g) => ({ goal: String(g.goal ?? ''), count: num(g.count) }))
          .filter((g) => g.goal !== ''),
        prev: maybeNum(forms.prev),
      },
      deals: deals
        ? {
            connected: deals.connected === true,
            wonCount: num(deals.won_count),
            openCount: num(deals.open_count),
            lostCount: num(deals.lost_count),
            won: moneyList(deals.won),
            open: moneyList(deals.open),
          }
        : null,
      ga: ga
        ? {
            purchases: num(ga.purchases),
            revenue: num(ga.revenue),
            sessions: maybeNum(ga.sessions),
            currency: gaCurrency,
            prev: gaPrev
              ? { purchases: num(gaPrev.purchases), revenue: num(gaPrev.revenue) }
              : null,
          }
        : null,
      gaKeys: gaKeys ? { keyEvents: num(gaKeys.key_events), prev: maybeNum(gaKeys.prev) } : null,
      topPage:
        top && str(top.page)
          ? {
              page: String(top.page),
              currency: str(top.currency) ?? (ga ? gaCurrency : null),
              revenue: num(top.revenue),
              orders: num(top.orders),
            }
          : null,
    },
  };
}

/**
 * The ledger with the records thank-you pages counted (00616) told apart by their ids:
 * ai_revenue_ledger names them the snippet's, as they are, and they read "Thank-you page".
 */
export function markThankYouPages(ledger: AiLedger, pageIds: ReadonlySet<string>): AiLedger {
  if (pageIds.size === 0) return ledger;
  return {
    ...ledger,
    entries: ledger.entries.map((e) =>
      e.source === 'snippet' && pageIds.has(e.id) ? { ...e, source: 'page' } : e,
    ),
  };
}

/** A thank-you page's record with an amount: the page's fixed value, never one it read. */
export function isFixedValue(entry: Pick<LedgerEntry, 'source' | 'value'>): boolean {
  return entry.source === 'page' && entry.value !== null;
}

// ─── Money ────────────────────────────────────────────────────────────────────

/**
 * Amounts added up per currency, never across: one row per currency, the
 * most records first, then the most money. Without a currency a record is
 * counted but its amount never added (it may be in any currency, or none).
 */
export function sumByCurrency(
  items: readonly { currency: string | null; amount: number | null; count?: number }[],
): Money[] {
  const sums = new Map<string | null, Money>();
  for (const item of items) {
    const currency = item.currency || null;
    const row = sums.get(currency) ?? { currency, amount: 0, count: 0 };
    if (currency !== null) row.amount += item.amount ?? 0;
    row.count += item.count ?? 1;
    sums.set(currency, row);
  }
  return [...sums.values()].sort(
    (a, b) =>
      Number(a.currency === null) - Number(b.currency === null) ||
      b.count - a.count ||
      b.amount - a.amount ||
      (a.currency ?? '').localeCompare(b.currency ?? ''),
  );
}

/** The currency most records came in, with its amount; null when none has one. */
export function mainMoney(money: readonly Money[]): Money | null {
  return sumByCurrency(money).find((m) => m.currency !== null) ?? null;
}

/** The % change of an amount in one currency against the period before; null with nothing to compare. */
export function moneyChange(
  current: Money | null,
  previous: readonly Money[] | null,
): number | null {
  if (!current?.currency || !previous) return null;
  const before = previous.find((m) => m.currency === current.currency);
  return percentChange(current.amount, before?.amount ?? 0);
}

// ─── What the tab says ────────────────────────────────────────────────────────

/**
 * The orders the tab's first card and sentence count: the snippet's and the
 * pixel's, or Google Analytics' purchases when the list holds its days
 * (then the snippet's orders without a value are left out: they may be the
 * same purchases, 00762).
 */
export interface OrderFigures {
  via: 'snippet' | 'ga4';
  count: number;
  /** Per currency; Analytics' revenue is one amount, in its property's (null: not known). */
  revenue: Money[];
  /** The count before; null when there is nothing to compare with. */
  prevCount: number | null;
  /** The main currency's revenue change, %, or null. */
  revenueChange: number | null;
}

export function orderFigures(ledger: AiLedger): OrderFigures {
  const { ga, orders } = ledger.totals;
  if (ga) {
    return {
      via: 'ga4',
      count: ga.purchases,
      revenue:
        ga.revenue > 0 ? [{ currency: ga.currency, amount: ga.revenue, count: ga.purchases }] : [],
      prevCount: ga.prev?.purchases ?? null,
      revenueChange: ga.prev ? percentChange(ga.revenue, ga.prev.revenue) : null,
    };
  }
  return {
    via: 'snippet',
    count: orders.count,
    revenue: orders.revenue,
    prevCount: orders.prev?.count ?? null,
    revenueChange: moneyChange(mainMoney(orders.revenue), orders.prev?.revenue ?? null),
  };
}

/**
 * The forms the tab's second card and sentence count: the snippet's, or
 * Google Analytics' key events beyond its purchases when the list holds
 * them (00614). Those are listed only when the snippet counted no
 * conversion in the range, so the two never add up the same visit twice.
 */
export interface FormFigures {
  via: 'snippet' | 'ga4';
  count: number;
  /** The count before; null when there is nothing to compare with. */
  prevCount: number | null;
}

export function formFigures(ledger: AiLedger): FormFigures {
  const { gaKeys, forms } = ledger.totals;
  if (gaKeys) return { via: 'ga4', count: gaKeys.keyEvents, prevCount: gaKeys.prev };
  return { via: 'snippet', count: forms.count, prevCount: forms.prev };
}

const FORM_GOALS = ['signup', 'demo', 'newsletter', 'custom'] as const;
export type FormGoal = (typeof FORM_GOALS)[number];
/** A form's goal as the ledger names it; another name counts as custom, as the snippet files it. */
export const formGoalOf = (goal: string | null): FormGoal =>
  (FORM_GOALS as readonly string[]).includes(goal ?? '') ? (goal as FormGoal) : 'custom';

/** The snippet's forms by goal as the ledger names them, the most first. */
export function leadGoals(ledger: AiLedger): { goal: FormGoal; count: number }[] {
  const counts = new Map<FormGoal, number>();
  for (const g of ledger.totals.forms.goals) {
    const goal = formGoalOf(g.goal);
    counts.set(goal, (counts.get(goal) ?? 0) + g.count);
  }
  return [...counts]
    .map(([goal, count]) => ({ goal, count }))
    .sort((a, b) => b.count - a.count || a.goal.localeCompare(b.goal));
}

/**
 * The landing page most of the snippet's forms started on; null without one,
 * or when the list doesn't hold every form of the range (LEDGER_LIMIT).
 */
export function leadsTopPage(ledger: AiLedger): { page: string; count: number } | null {
  const forms = ledger.entries.filter((e) => e.kind === 'form');
  if (forms.length === 0 || forms.length < ledger.counts.form) return null;
  const counts = new Map<string, number>();
  for (const { landing } of forms) {
    if (landing) counts.set(landing, (counts.get(landing) ?? 0) + 1);
  }
  const [top] = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return top ? { page: top[0], count: top[1] } : null;
}

/** HubSpot's deals once it is connected for the brand: without a CRM there is nothing to show. */
export function connectedDeals(ledger: AiLedger): LedgerTotals['deals'] {
  return ledger.totals.deals?.connected ? ledger.totals.deals : null;
}

/** Every record in the range, past the limit read. */
export function ledgerTotal(ledger: AiLedger): number {
  return LEDGER_KINDS.reduce((sum, kind) => sum + ledger.counts[kind], 0);
}

/** Whether the list holds fewer records than the range has. */
export function isLedgerCapped(ledger: AiLedger): boolean {
  return ledger.entries.length < ledgerTotal(ledger);
}

/** Whether the range has anything to show, in the list or the totals. */
export function hasLedgerData(ledger: AiLedger): boolean {
  return ledgerTotal(ledger) > 0;
}

/**
 * The parts of the tab's summary sentence, each null when there is nothing
 * to say: the orders (with the main currency's revenue and its change), the
 * forms or Analytics' key events, the won deals (with their main currency's
 * amount) and the page orders brought the most revenue to.
 */
export interface LedgerSummary {
  orders: {
    count: number;
    money: Money | null;
    /** Further currencies the orders came in, said as "and N more". */
    moreCurrencies: number;
    change: number | null;
    via: OrderFigures['via'];
  } | null;
  /** The snippet's forms. */
  forms: number | null;
  /** Google Analytics' key events beyond purchases, in place of the forms (00614). */
  keyEvents: number | null;
  won: { count: number; money: Money | null } | null;
  topPage: string | null;
}

export function ledgerSummary(ledger: AiLedger): LedgerSummary {
  const orders = orderFigures(ledger);
  const forms = formFigures(ledger);
  // Analytics' revenue is one amount, its currency known or not; the snippet's, one per currency.
  const money = orders.via === 'ga4' ? (orders.revenue[0] ?? null) : mainMoney(orders.revenue);
  const currencies = orders.revenue.filter((m) => m.currency !== null).length;
  const deals = ledger.totals.deals;
  return {
    orders:
      orders.count > 0
        ? {
            count: orders.count,
            money,
            moreCurrencies: Math.max(0, currencies - 1),
            change: money ? orders.revenueChange : null,
            via: orders.via,
          }
        : null,
    forms: forms.via === 'snippet' && forms.count > 0 ? forms.count : null,
    keyEvents: forms.via === 'ga4' && forms.count > 0 ? forms.count : null,
    won:
      deals && deals.wonCount > 0 ? { count: deals.wonCount, money: mainMoney(deals.won) } : null,
    topPage: ledger.totals.topPage?.page ?? null,
  };
}

/** Which of the list's columns have anything to show: an empty one is left out, with a line saying what fills it. */
export function ledgerColumns(entries: readonly LedgerEntry[]): {
  landing: boolean;
  change: boolean;
  /** Only when the records have more than one: a single source is said once, under the table. */
  source: boolean;
} {
  return {
    source: new Set(entries.map((e) => e.source)).size > 1,
    landing: entries.some((e) => e.landing !== null),
    change: entries.some((e) => e.change !== null),
  };
}

/** Records shown under one day's heading. */
export interface LedgerDay {
  /** The day as `dayOf` gives it. */
  day: string;
  entries: LedgerEntry[];
  /**
   * The day's orders per currency, over every record kept, not the page
   * alone. Deals and forms aren't in it: they're never added to orders.
   */
  revenue: { currency: string | null; amount: number }[];
}

/**
 * The page's records under their days, in the order they come, each day with
 * its total. `dayOf` names a record's day on the reader's clock; `all` is
 * every record the filters keep, so a day split over two pages has one total.
 * `partial` is a day the list holds only part of: it gets no total.
 */
export function ledgerDays(
  page: readonly LedgerEntry[],
  all: readonly LedgerEntry[],
  dayOf: (entry: LedgerEntry) => string,
  partial: string | null = null,
): LedgerDay[] {
  const days = new Map<string, LedgerDay>();
  for (const entry of page) {
    const day = dayOf(entry);
    const group = days.get(day);
    if (group) group.entries.push(entry);
    else days.set(day, { day, entries: [entry], revenue: [] });
  }
  for (const entry of all) {
    if (entry.value === null || filterKindOf(entry.kind) !== 'order') continue;
    const day = dayOf(entry);
    const group = days.get(day);
    if (!group || day === partial) continue;
    const sum = group.revenue.find((r) => r.currency === entry.currency);
    if (sum) sum.amount += entry.value;
    else group.revenue.push({ currency: entry.currency, amount: entry.value });
  }
  return [...days.values()];
}

// ─── The list ─────────────────────────────────────────────────────────────────

/** The list's kind chips: Analytics' purchase days are orders, its key-event days forms. */
export const LEDGER_FILTER_KINDS = ['all', 'order', 'form', 'deal'] as const;
export type LedgerFilterKind = (typeof LEDGER_FILTER_KINDS)[number];

const filterKindOf = (kind: LedgerKind): Exclude<LedgerFilterKind, 'all'> =>
  kind === 'ga_day' ? 'order' : kind === 'ga_key' ? 'form' : kind;

/** A chip's count: every record of its kinds in the range, past the limit read. */
export function filterKindCount(ledger: AiLedger, kind: LedgerFilterKind): number {
  if (kind === 'all') return ledgerTotal(ledger);
  if (kind === 'order') return ledger.counts.order + ledger.counts.ga_day;
  if (kind === 'form') return ledger.counts.form + ledger.counts.ga_key;
  return ledger.counts[kind];
}

export interface LedgerFilters {
  kind: LedgerFilterKind;
  /** A form's goal, as formGoalOf names it; none for every one. */
  goal?: FormGoal;
  /** An AI source's key; empty for all. */
  aiSource: string;
  search: string;
}

/** The records a kind, an AI source and a search keep: the page, the label, the source or the change. */
export function filterLedger(
  entries: readonly LedgerEntry[],
  { kind, goal, aiSource, search }: LedgerFilters,
): LedgerEntry[] {
  const needle = search.trim().toLowerCase();
  return entries.filter((e) => {
    if (kind !== 'all' && filterKindOf(e.kind) !== kind) return false;
    if (goal && formGoalOf(e.goal) !== goal) return false;
    if (aiSource && e.aiSource !== aiSource) return false;
    if (!needle) return true;
    return [
      e.landing,
      e.label,
      e.goal,
      e.aiSource,
      e.aiSource ? getPlatformName(e.aiSource) : null,
      e.change?.title,
      e.change?.actionCode,
    ].some((text) => text?.toLowerCase().includes(needle));
  });
}

/**
 * The change's proof tag, as the Actions list shows it (Proof Engine PR 3):
 * Proven with its effect for a verdict that counts, or Measuring; null for
 * any other, or without a measurement.
 */
export function changeProofTag(change: LedgerChange | null): ProofTag | null {
  if (!change?.outcome) return null;
  return proofTagOf({
    outcome: change.outcome,
    confidence: change.confidence,
    metrics: change.effect === null ? [] : [{ effect: change.effect }],
  });
}

/** A ledger row's tag: the Actions list's, or the ledger's own "No meaningful change". */
export type LedgerProofTag = ProofTag | { kind: 'noChange' };

/**
 * The tag the ledger's Change column shows (the owner's mockup of 12 Dec):
 * Proven or Measuring as the Actions list tags them, and No meaningful
 * change for a change measured without one, which the list leaves untagged.
 * None for a decline or a change that couldn't be measured, as there.
 */
export function ledgerProofTag(change: LedgerChange | null): LedgerProofTag | null {
  if (change?.outcome === 'no_meaningful_change') return { kind: 'noChange' };
  return changeProofTag(change);
}
