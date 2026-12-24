/**
 * What a paid overlap action's signal measured (AC queue 6, 12-10): the
 * prompts AI already names the brand for near the top, whose Google Ads
 * spend on the matching search terms is rising (lib/ads/paid-watch.js), the
 * costliest first: each one's spend in the last 30 days and the 30 before,
 * in its first currency, its clicks and its search terms. Read from the
 * signal's targets; no fetch and no model.
 */

const str = (value) => (typeof value === 'string' ? value.trim() : '');
const list = (value) => (Array.isArray(value) ? value : []);
const num = (value) =>
  value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
    ? null
    : Number(value);

/** The amount in `currency` of a spend list, or null. */
const amountIn = (spend, currency) => {
  const row = list(spend).find((s) => (s?.currencyCode ?? null) === currency);
  return row ? num(row.amount) : null;
};

/**
 * `{ prompt, currency, spend, before, clicks, terms, total }` for the
 * costliest prompt (the first with spend kept, else the first), or null for
 * an action with no paid overlap signal or no prompt. `currency` is an ISO
 * code or null; `spend` null with none kept; `before` the same currency's
 * spend the 30 days before (0 with none); `terms` its search terms, at most
 * three; `total` how many prompts the action names.
 */
export function paidFacts(payload = {}, signals = []) {
  const signal = list(signals).find((s) => s?.kind === 'paid_overlap');
  if (!signal) return null;
  const stored = new Map(
    list(signal.payload?.targets)
      .filter((target) => str(target?.id))
      .map((target) => [str(target.id), target]),
  );
  const targets = list(payload.targets).length ? list(payload.targets) : [...stored.values()];
  const rows = targets.map((target) => ({ ...(stored.get(str(target?.id)) ?? {}), ...target }));
  const first =
    rows.find((row) => list(row.spend).length > 0 && str(row.label)) ??
    rows.find((row) => str(row.label));
  if (!first) return null;
  const [spend] = list(first.spend);
  const currency = /^[A-Z]{3}$/.test(str(spend?.currencyCode)) ? str(spend.currencyCode) : null;
  const amount = num(spend?.amount);
  return {
    prompt: str(first.label),
    currency,
    spend: amount,
    before:
      amount === null ? null : (amountIn(first.previousSpend, spend?.currencyCode ?? null) ?? 0),
    clicks: num(first.clicks),
    terms: list(first.terms).map(str).filter(Boolean).slice(0, 3),
    total: Math.max(rows.length, num(payload.targetCount) ?? 0),
  };
}
