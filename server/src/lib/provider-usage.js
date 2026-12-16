/**
 * What the scraping provider used and refused, for staff's Tracking health
 * page and alerts (health/tracking-health.js, 00632).
 *
 * A task the provider turns down at submission was only logged: when its
 * credits ran out, every brand on it got fewer answers and nobody was told.
 * Each refusal is now counted by kind (credits, rate limit, server error,
 * other), and each finished task's reported credits are summed. The counts
 * are kept in memory and added to the day's row about once a minute
 * (flushProviderUsage), so 40,000 answers a night cost a write a minute, not
 * 40,000.
 *
 * A credit refusal also calls the handler set with onCreditRefusal (the
 * staff e-mail), at most once a minute from this process: the e-mail itself
 * is throttled to once an hour in the database.
 */
import { logger } from './logger.js';

export const FLUSH_INTERVAL_MS = 60_000;
/** A credit refusal calls the handler at most this often. */
export const CREDIT_HANDLER_GAP_MS = 60_000;

/** day|provider → counts not written yet. */
const pending = new Map();
let creditHandler = null;
let lastCreditHandlerAt = 0;
let timer = null;

/**
 * Which kind of refusal an error from a provider's submission is: 'credits'
 * (HTTP 402, or the provider's own out-of-credit code), 'rateLimit' (429),
 * 'server' (5xx) or 'other' (anything else, a network error included).
 *
 * @param {{ status?: number, code?: string | null } | null | undefined} err
 */
export function refusalKind(err) {
  const status = Number(err?.status);
  const code = String(err?.code ?? '').toLowerCase();
  if (status === 402 || code === 'insufficient_credits') return 'credits';
  if (status === 429) return 'rateLimit';
  if (status >= 500 && status < 600) return 'server';
  return 'other';
}

const utcDay = (at) => new Date(at).toISOString().slice(0, 10);

function entry(provider, at) {
  const day = utcDay(at);
  const key = `${day}|${provider}`;
  let row = pending.get(key);
  if (!row) {
    row = {
      day,
      provider,
      credits: 0,
      creditRefusals: 0,
      rateLimit: 0,
      server: 0,
      other: 0,
      firstCreditAt: null,
      lastCreditAt: null,
      balance: null,
    };
    pending.set(key, row);
  }
  return row;
}

/**
 * Count the credits a finished task reported. Anything but a positive number
 * is ignored.
 *
 * @param {string} provider
 * @param {unknown} credits
 * @param {number} [now]
 */
export function noteProviderCredits(provider, credits, now = Date.now()) {
  const n = Number(credits);
  if (!provider || !Number.isFinite(n) || n <= 0) return;
  entry(provider, now).credits += n;
}

/**
 * Count a task the provider refused at submission. A credit refusal keeps
 * the balance the provider reported with it, when it did, and calls the
 * credit handler.
 *
 * @param {string} provider
 * @param {{ status?: number, code?: string | null, balance?: unknown } | null | undefined} err
 * @param {number} [now]
 * @returns {'credits' | 'rateLimit' | 'server' | 'other' | null}
 */
export function noteProviderRefusal(provider, err, now = Date.now()) {
  if (!provider) return null;
  const kind = refusalKind(err);
  const row = entry(provider, now);
  if (kind === 'credits') {
    row.creditRefusals += 1;
    const at = new Date(now).toISOString();
    if (!row.firstCreditAt) row.firstCreditAt = at;
    row.lastCreditAt = at;
    const balance = err?.balance == null ? NaN : Number(err.balance);
    if (Number.isFinite(balance)) row.balance = balance;
    if (creditHandler && now - lastCreditHandlerAt >= CREDIT_HANDLER_GAP_MS) {
      lastCreditHandlerAt = now;
      Promise.resolve()
        .then(() => creditHandler({ provider, now }))
        .catch((e) => logger.error({ err: e }, '[provider-usage] credit refusal handler failed'));
    }
  } else {
    row[kind] += 1;
  }
  return kind;
}

/** Set what a credit refusal calls (null: nothing). */
export function onCreditRefusal(handler) {
  creditHandler = handler;
  lastCreditHandlerAt = 0;
}

/**
 * Add the counts kept in memory to their days. A batch that fails to write
 * goes back into memory for the next flush.
 */
export async function flushProviderUsage() {
  if (pending.size === 0) return;
  // Read here, not at the top: the provider clients import this module, and
  // they stay free of the database client (their tests have none).
  const { default: supabaseAdmin } = await import('../config/supabase.js');
  const rows = [...pending.values()];
  pending.clear();
  for (const row of rows) {
    const { error } = await supabaseAdmin.rpc('tracking_provider_note', {
      p_day: row.day,
      p_provider: row.provider,
      p_credits: row.credits,
      p_refused_credits: row.creditRefusals,
      p_refused_rate_limit: row.rateLimit,
      p_refused_server: row.server,
      p_refused_other: row.other,
      p_first_credit_refusal_at: row.firstCreditAt,
      p_last_credit_refusal_at: row.lastCreditAt,
      p_balance: row.balance,
    });
    if (error) {
      logger.warn({ err: error, day: row.day }, '[provider-usage] could not write the counts');
      mergeBack(row);
    }
  }
}

function mergeBack(row) {
  const key = `${row.day}|${row.provider}`;
  const now = pending.get(key);
  if (!now) {
    pending.set(key, row);
    return;
  }
  now.credits += row.credits;
  now.creditRefusals += row.creditRefusals;
  now.rateLimit += row.rateLimit;
  now.server += row.server;
  now.other += row.other;
  now.firstCreditAt = row.firstCreditAt ?? now.firstCreditAt;
  now.lastCreditAt = now.lastCreditAt ?? row.lastCreditAt;
  now.balance = now.balance ?? row.balance;
}

/** Write the counts every FLUSH_INTERVAL_MS from now on. */
export function startProviderUsageFlush() {
  if (timer) return;
  timer = setInterval(() => {
    flushProviderUsage().catch((err) => logger.error({ err }, '[provider-usage] flush crashed'));
  }, FLUSH_INTERVAL_MS);
  timer.unref?.();
}

/** For tests: forget everything kept in memory. */
export function resetProviderUsage() {
  pending.clear();
  creditHandler = null;
  lastCreditHandlerAt = 0;
}
