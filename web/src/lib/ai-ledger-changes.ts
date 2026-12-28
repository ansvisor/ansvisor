/**
 * Revenue ledger › AI revenue on changed pages (00620; the owner's ledger
 * plan of 12 Dec 2026, PR 3): for each change the Proof Engine logged with
 * a page address, the AI orders, forms and deals on that page in the 30 days
 * before it went live and in the 30 days after it, beside its proof. The
 * ledger tab lists them, the action's Proof card says its own in one line,
 * and Reports' "AI revenue from changed pages" card ties a proven change to
 * its revenue.
 *
 * Visibility's lift is what the Proof Engine proves; the revenue difference
 * is only shown, never credited to the change. Currencies are never added
 * together, and orders never with deals, as in lib/ai-ledger.ts.
 *
 * A plain module, so the reads, the ledger card, the Proof card, Reports and
 * their tests share one set of rules.
 */

import {
  changeOf,
  changeProofTag,
  ledgerProofTag,
  mainMoney,
  moneyList,
  type LedgerChange,
  type LedgerProofTag,
  type Money,
  type ProofConfidence,
} from '@/lib/ai-ledger';
import { checkpointDue } from '@/lib/impact/report';

/** The ledger card's changes: those shipped in the last 90 days. */
export const CHANGE_REVENUE_DAYS = 90;
/** Each window's days, before the change and after it. */
export const CHANGE_WINDOW_DAYS = 30;
/** The changes one read returns at most, the newest first. */
export const CHANGE_REVENUE_LIMIT = 50;

const DAY_MS = 86_400_000;

/** What AI visits to a change's page brought in one window. */
export interface ChangeWindow {
  /**
   * The snippet's and the pixel's orders and bookings, revenue per currency
   * (an order without a value is counted, never summed); or Google
   * Analytics' purchases, one amount without a currency, when the ledger
   * reads those (via 'ga4').
   */
  orders: { count: number; revenue: Money[] };
  /** The snippet's other conversions. */
  forms: number;
  /** HubSpot's won and open deals, per currency; null when the plan doesn't include them. */
  deals: { wonCount: number; openCount: number; won: Money[]; open: Money[] } | null;
}

/** One change and its page's two windows. */
export interface ChangeRevenue {
  change: LedgerChange;
  /** The page, as the ledger keys it ("/gift-guide"). */
  page: string;
  before: ChangeWindow;
  after: ChangeWindow;
  /** The after window's days so far: 1–30. */
  afterDays: number;
  /** Fewer than 30 days since the change went live: the after window is still filling. */
  partial: boolean;
}

export interface AiChangeRevenue {
  /** Where the orders come from: the snippet and the pixel, or Google Analytics' purchases. */
  via: 'snippet' | 'ga4';
  /** When the after windows end, as the database read it. */
  asOf: string;
  /** The newest change first; only those whose page had a record in a window. */
  changes: ChangeRevenue[];
}

// ─── Reading the function's answer ────────────────────────────────────────────

const num = (v: unknown) => Number(v) || 0;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const records = (v: unknown) => (Array.isArray(v) ? v.filter(isRecord) : []);

/**
 * Analytics' revenue is one amount, in the property's currency when it's known
 * (00755): read as it is, since moneyList never adds an amount without one.
 */
function analyticsRevenue(v: unknown, currency: string | null): Money[] {
  const [first] = records(v);
  return first && num(first.amount) > 0
    ? [{ currency, amount: num(first.amount), count: num(first.count) }]
    : [];
}

function windowOf(
  v: unknown,
  via: AiChangeRevenue['via'],
  gaCurrency: string | null,
): ChangeWindow {
  const w = isRecord(v) ? v : {};
  const orders = isRecord(w.orders) ? w.orders : {};
  const deals = isRecord(w.deals) ? w.deals : null;
  return {
    orders: {
      count: num(orders.count),
      revenue:
        via === 'ga4' ? analyticsRevenue(orders.revenue, gaCurrency) : moneyList(orders.revenue),
    },
    forms: num(w.forms),
    deals: deals
      ? {
          wonCount: num(deals.won_count),
          openCount: num(deals.open_count),
          won: moneyList(deals.won),
          open: moneyList(deals.open),
        }
      : null,
  };
}

/**
 * The after window's days so far, as the card says them ("12 days"): whole
 * days begun since the change went live, 1 to 30.
 */
export function afterDaysOf(shippedAt: string, asOf: string): number {
  const elapsed = Date.parse(asOf) - Date.parse(shippedAt);
  if (!Number.isFinite(elapsed)) return CHANGE_WINDOW_DAYS;
  return Math.min(CHANGE_WINDOW_DAYS, Math.max(1, Math.ceil(elapsed / DAY_MS)));
}

/**
 * ai_revenue_by_change's jsonb as the ledger card reads it; null for an answer without one (no
 * access). `gaCurrency` is the Analytics property's (brands.ga_currency).
 */
export function parseChangeRevenue(
  raw: unknown,
  gaCurrency: string | null = null,
): AiChangeRevenue | null {
  if (!isRecord(raw)) return null;
  const asOf = typeof raw.as_of === 'string' && raw.as_of ? raw.as_of : new Date().toISOString();
  const via = raw.via === 'ga4' ? 'ga4' : 'snippet';
  const changes: ChangeRevenue[] = [];
  for (const r of records(raw.changes)) {
    const change = changeOf(r);
    const page = typeof r.page === 'string' && r.page ? r.page : null;
    if (!change || !page || !change.shippedAt) continue;
    changes.push({
      change,
      page,
      before: windowOf(r.before, via, gaCurrency),
      after: windowOf(r.after, via, gaCurrency),
      afterDays: afterDaysOf(change.shippedAt, asOf),
      partial: Date.parse(asOf) - Date.parse(change.shippedAt) < CHANGE_WINDOW_DAYS * DAY_MS,
    });
  }
  return { via, asOf, changes };
}

// ─── What the card says ───────────────────────────────────────────────────────

/** Whether a window holds a record: an order, a form, or a won or open deal. */
export function hasWindowData(w: ChangeWindow): boolean {
  return (
    w.orders.count > 0 ||
    w.orders.revenue.length > 0 ||
    w.forms > 0 ||
    (w.deals !== null && (w.deals.wonCount > 0 || w.deals.openCount > 0))
  );
}

/** Whether the change's page had a record before it or after it. */
export function hasChangeData(c: ChangeRevenue): boolean {
  return hasWindowData(c.before) || hasWindowData(c.after);
}

/** The changes the ledger card lists: those with a record; none hides the card. */
export function changeRevenueRows(data: AiChangeRevenue | null): ChangeRevenue[] {
  return data ? data.changes.filter(hasChangeData) : [];
}

/**
 * One line of a window, in the card's order: the orders (or Analytics'
 * purchases) with their amounts, the forms, the won deals with theirs, the
 * open deals with theirs. Amounts stay in their own currencies.
 */
export type WindowFact =
  | { kind: 'orders' | 'purchases'; count: number; money: Money[] }
  | { kind: 'forms'; count: number }
  | { kind: 'won' | 'open'; count: number; money: Money[] };

/** Amounts worth saying: a currency's sum, or Analytics' one amount; never a zero. */
const amounts = (money: readonly Money[]) => money.filter((m) => m.amount > 0);

export function windowFacts(w: ChangeWindow, via: AiChangeRevenue['via']): WindowFact[] {
  const facts: WindowFact[] = [];
  if (w.orders.count > 0) {
    facts.push({
      kind: via === 'ga4' ? 'purchases' : 'orders',
      count: w.orders.count,
      money: amounts(w.orders.revenue),
    });
  }
  if (w.forms > 0) facts.push({ kind: 'forms', count: w.forms });
  if (w.deals?.wonCount) {
    facts.push({ kind: 'won', count: w.deals.wonCount, money: amounts(w.deals.won) });
  }
  if (w.deals?.openCount) {
    facts.push({ kind: 'open', count: w.deals.openCount, money: amounts(w.deals.open) });
  }
  return facts;
}

/**
 * A change's proof as the card shows it, from the existing tags: Proven with
 * its effect and confidence, Measuring with the day of its verdict (day 14),
 * or No meaningful change; null for a decline or a change that couldn't be
 * measured, as the ledger's Change column leaves them.
 */
export interface ChangeProof {
  tag: LedgerProofTag;
  /** For Proven: the verdict's confidence. */
  confidence: ProofConfidence | null;
  /** For Measuring: the day the 14-day verdict is due, YYYY-MM-DD. */
  verdictOn: string | null;
}

export function changeProof(change: LedgerChange): ChangeProof | null {
  const tag = ledgerProofTag(change);
  if (!tag) return null;
  return {
    tag,
    confidence: tag.kind === 'proven' ? change.confidence : null,
    verdictOn: tag.kind === 'measuring' ? checkpointDue(change.shippedAt, 'd14') : null,
  };
}

// ─── The Proof card ───────────────────────────────────────────────────────────

/**
 * The action's change and its page's windows, for the Proof card's line: the
 * ship event the Proof card shows (the action's first), only when its page
 * had a record. Null otherwise: the card stays as it was.
 */
export function changeRevenueFor(
  data: AiChangeRevenue | null,
  shipEventId: string,
): ChangeRevenue | null {
  return data?.changes.find((c) => c.change.id === shipEventId && hasChangeData(c)) ?? null;
}

// ─── Reports ──────────────────────────────────────────────────────────────────

/**
 * Reports' proof tie-in: the change with proven lift whose page brought the
 * most AI orders after it (or won deals, without orders), with the amount in
 * its main currency and the same currency's amount in the 30 days before.
 */
export interface ProofRevenueTieIn {
  page: string;
  kind: 'orders' | 'deals';
  /** The after window's amount; null currency: Analytics' isn't known yet. */
  amount: Money;
  /** The same currency's amount in the 30 days before; 0 for none. */
  before: number;
  /** The after window's days so far. */
  days: number;
}

/** A window's orders' amount the sentence says: its main currency's, or Analytics' one amount. */
function ordersMoney(w: ChangeWindow, via: AiChangeRevenue['via']): Money | null {
  if (via === 'ga4') return amounts(w.orders.revenue)[0] ?? null;
  return mainMoney(amounts(w.orders.revenue));
}

function amountIn(money: readonly Money[], currency: string | null): number {
  return money.find((m) => m.currency === currency)?.amount ?? 0;
}

export function proofRevenueTieIn(data: AiChangeRevenue | null): ProofRevenueTieIn | null {
  if (!data) return null;
  const candidates: (ProofRevenueTieIn & { count: number; effect: number })[] = [];
  for (const c of data.changes) {
    const tag = changeProofTag(c.change);
    if (tag?.kind !== 'proven') continue;
    const orders = ordersMoney(c.after, data.via);
    if (orders) {
      candidates.push({
        page: c.page,
        kind: 'orders',
        amount: orders,
        before: amountIn(c.before.orders.revenue, orders.currency),
        days: c.afterDays,
        count: c.after.orders.count,
        effect: tag.effect,
      });
      continue;
    }
    const won = c.after.deals ? mainMoney(amounts(c.after.deals.won)) : null;
    if (won && c.after.deals) {
      candidates.push({
        page: c.page,
        kind: 'deals',
        amount: won,
        before: amountIn(c.before.deals?.won ?? [], won.currency),
        days: c.afterDays,
        count: c.after.deals.wonCount,
        effect: tag.effect,
      });
    }
  }
  // Orders before deals, then the most of them, then the biggest lift; the newest on a tie.
  candidates.sort(
    (a, b) =>
      Number(b.kind === 'orders') - Number(a.kind === 'orders') ||
      b.count - a.count ||
      b.effect - a.effect,
  );
  const best = candidates[0];
  if (!best) return null;
  return {
    page: best.page,
    kind: best.kind,
    amount: best.amount,
    before: best.before,
    days: best.days,
  };
}
