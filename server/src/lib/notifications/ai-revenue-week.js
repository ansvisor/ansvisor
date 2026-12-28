import supabaseAdmin from '../../config/supabase.js';
import { getPlan, hasFeature } from '../../config/plans.js';
import { formatNumberIn } from '../i18n.js';
import { applyPlanOverrides } from '../plan-guard.js';

/**
 * The Monday summary's AI revenue line (AI Revenue Ledger PR 5; the owner's
 * mockup of 12 Dec, §4): "This week AI brought 11 orders, ₺24,900 (last week
 * ₺19,300)", then the forms and HubSpot deals on their own, with a link to AI
 * Traffic › Revenue ledger. No line for a week with nothing in the ledger.
 *
 * Read from the ledger itself (ai_revenue_ledger, 00612 and 00614) for the
 * summary's week, by the Revenue ledger tab's rules, which
 * web/src/lib/ai-ledger.ts keeps (orderFigures, formFigures, mainMoney,
 * ledgerSummary): each conversion once; Google Analytics' purchases stand
 * in for the orders only when the function lists them, and its key events
 * for the forms; the orders' revenue per currency, the one most orders came
 * in said and the others counted, never added together; orders, forms and
 * deals never added up. Keep the two in step. The week before is the
 * function's own (the period before, as long), in the same currency.
 *
 * Only the function's counts and totals are read (no records), with the
 * service role; nothing is written and no model is asked.
 */

/** The line's link: AI Traffic › Revenue ledger (its address keeps `conversions`). */
export const LEDGER_PATH = '/dashboard/traffic?tab=conversions';

const num = (value) => Number(value) || 0;
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const recordOr = (value) => (isRecord(value) ? value : {});
const list = (value) => (Array.isArray(value) ? value.filter(isRecord) : []);

/**
 * Amounts per currency, the most records first, then the most money, as the
 * tab sorts them (sumByCurrency); one without a currency isn't money.
 */
function moneyList(value) {
  return list(value)
    .map((m) => ({
      currency: typeof m.currency === 'string' && m.currency ? m.currency : null,
      amount: num(m.amount),
      count: num(m.count),
    }))
    .filter((m) => m.currency !== null)
    .sort(
      (a, b) => b.count - a.count || b.amount - a.amount || a.currency.localeCompare(b.currency),
    );
}

/**
 * The orders: the snippet's and the pixel's, or Google Analytics' purchases
 * when the ledger lists its days (orderFigures), with the main currency's
 * revenue, how many other currencies, and the week before when the
 * function compares it (null when it doesn't).
 */
function ordersOf(totals, gaCurrency) {
  const ga = isRecord(totals.ga) ? totals.ga : null;
  if (ga) {
    const count = num(ga.purchases);
    if (count <= 0) return null;
    const revenue = num(ga.revenue);
    const prev = isRecord(ga.prev) ? ga.prev : null;
    return {
      via: 'ga4',
      count,
      // One amount in the property's currency (00755), null while it isn't known.
      money: revenue > 0 ? { currency: gaCurrency, amount: revenue } : null,
      more: 0,
      before: prev
        ? revenue > 0
          ? { currency: gaCurrency, amount: num(prev.revenue) }
          : { count: num(prev.purchases) }
        : null,
    };
  }
  const orders = recordOr(totals.orders);
  const count = num(orders.count);
  if (count <= 0) return null;
  const revenue = moneyList(orders.revenue);
  const main = revenue[0] ?? null;
  const prev = isRecord(orders.prev) ? orders.prev : null;
  return {
    via: 'snippet',
    count,
    money: main ? { currency: main.currency, amount: main.amount } : null,
    more: Math.max(0, revenue.length - 1),
    before: prev
      ? main
        ? {
            currency: main.currency,
            amount: moneyList(prev.revenue).find((m) => m.currency === main.currency)?.amount ?? 0,
          }
        : { count: num(prev.count) }
      : null,
  };
}

/**
 * ai_revenue_ledger's answer as the line says it, or null with nothing to
 * say (no answer, or only lost deals): the orders, the forms or Analytics'
 * key events, the deals won with their main currency's amount, and the
 * deals opened. `gaCurrency` is the Analytics property's (brands.ga_currency).
 * @returns {null | { orders: object|null, forms: number|null, keyEvents: number|null,
 *   won: { count: number, money: { currency: string, amount: number }|null }|null, opened: number|null }}
 */
export function revenueOf(raw, gaCurrency = null) {
  if (!isRecord(raw)) return null;
  const totals = recordOr(raw.totals);
  const orders = ordersOf(totals, gaCurrency);
  const gaKeys = isRecord(totals.ga_keys) ? totals.ga_keys : null;
  const formCount = gaKeys ? num(gaKeys.key_events) : num(recordOr(totals.forms).count);
  const deals = isRecord(totals.deals) ? totals.deals : null;
  const wonCount = num(deals?.won_count);
  const wonMain = moneyList(deals?.won)[0] ?? null;
  const opened = num(deals?.open_count);
  const revenue = {
    orders,
    forms: !gaKeys && formCount > 0 ? formCount : null,
    keyEvents: gaKeys && formCount > 0 ? formCount : null,
    won:
      wonCount > 0
        ? {
            count: wonCount,
            money: wonMain ? { currency: wonMain.currency, amount: wonMain.amount } : null,
          }
        : null,
    opened: opened > 0 ? opened : null,
  };
  return revenue.orders || revenue.forms || revenue.keyEvents || revenue.won || revenue.opened
    ? revenue
    : null;
}

/** An amount in its currency, whole ("₺24,900"); without a currency, the number alone. */
export function moneyIn(locale, { currency, amount }) {
  if (currency) {
    try {
      return formatNumberIn(locale, amount, {
        style: 'currency',
        currency,
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      });
    } catch {
      // Not a currency code Intl knows.
    }
  }
  return formatNumberIn(locale, Math.round(amount));
}

/**
 * The line's text in the person's language: "This week AI brought 11
 * orders, ₺24,900 (last week ₺19,300) · 4 forms · 1 deal won ($12,000)."
 * @param {NonNullable<ReturnType<typeof revenueOf>>} revenue
 * @param {(key: string, values?: object) => string} t
 * @param {string} locale
 */
export function revenueLine(revenue, t, locale) {
  const k = (key, values) => t(`notifications.summary.${key}`, values);
  const facts = [];
  const { orders, won } = revenue;
  if (orders) {
    const ga = orders.via === 'ga4';
    let fact;
    if (!orders.money) {
      fact = k(ga ? 'revenuePurchases' : 'revenueOrders', { count: orders.count });
    } else {
      const said = moneyIn(locale, orders.money);
      const amount = orders.money.currency ? said : k('revenueNoCurrency', { amount: said });
      fact = ga
        ? k('revenuePurchasesMoney', { count: orders.count, amount })
        : orders.more > 0
          ? k('revenueOrdersMore', { count: orders.count, amount, more: orders.more })
          : k('revenueOrdersMoney', { count: orders.count, amount });
    }
    if (orders.before) {
      const value =
        'amount' in orders.before
          ? moneyIn(locale, orders.before)
          : formatNumberIn(locale, orders.before.count);
      fact = `${fact} ${k('revenueBefore', { value })}`;
    }
    facts.push(fact);
  }
  if (revenue.forms) facts.push(k('revenueForms', { count: revenue.forms }));
  if (revenue.keyEvents) facts.push(k('revenueKeyEvents', { count: revenue.keyEvents }));
  if (won) {
    facts.push(
      won.money
        ? k('revenueWonMoney', { count: won.count, amount: moneyIn(locale, won.money) })
        : k('revenueWon', { count: won.count }),
    );
  }
  if (revenue.opened) facts.push(k('revenueOpened', { count: revenue.opened }));
  return k('revenue', { facts: facts.join(' · ') });
}

/**
 * Whether the organization's plan has HubSpot (crm_integrations), with its
 * overrides: the ledger lists deals only then, as the tab decides
 * (getTrafficLedger) and as HubSpot's sync does.
 */
export async function dealsInPlan(organizationId) {
  const { data, error } = await supabaseAdmin
    .from('organizations')
    .select('plan, plan_overrides')
    .eq('id', organizationId)
    .maybeSingle();
  if (error) throw new Error(`organizations: ${error.message}`);
  if (!data) return false;
  return hasFeature(applyPlanOverrides(getPlan(data.plan), data), 'crm_integrations');
}

/** The currency Analytics reports the brand's revenue in (00755); null when unknown or unreadable. */
async function gaCurrencyOf(brandId) {
  const { data, error } = await supabaseAdmin
    .from('brands')
    .select('ga_currency')
    .eq('id', brandId)
    .maybeSingle();
  return error ? null : (data?.ga_currency ?? null);
}

/**
 * What AI visitors brought the brand in the summary's week (`range`, Monday
 * to Sunday, UTC; digestWeek), or null with nothing to say. The week ends on
 * Sunday's last millisecond, as the tab reads a range that ends on a day, so
 * Google Analytics' days are that week's seven.
 * @param {{ brandId: string, organizationId: string, range: { start: string, end: string } }} brand
 */
export async function readRevenueWeek({ brandId, organizationId, range }) {
  const { data, error } = await supabaseAdmin.rpc('ai_revenue_ledger', {
    p_brand_id: brandId,
    p_since: range.start,
    p_until: new Date(Date.parse(range.end) - 1).toISOString(),
    p_deals: await dealsInPlan(organizationId),
    p_limit: 0,
  });
  if (error) throw new Error(`ai_revenue_ledger: ${error.message}`);
  return revenueOf(data, await gaCurrencyOf(brandId));
}
