/**
 * The AI bots source card's state (AT-010), kept apart from the card so it is
 * tested on its own.
 */

import type { BotConnection, BotConnections, BotUsage } from '@/lib/actions/ai-bots';
import type { TrafficBotErrors, TrafficBots } from '@/lib/actions/traffic';
import { isNoPlan } from '@/lib/billing/no-plan';
import { PLANS, type PlanId } from '@/config/plans';

/**
 * locked — the plan has no bot report (Starter: Upgrade); without an active
 *   plan, the plan it was on decides (reportLocked);
 * off — nothing connected yet;
 * waiting — connected, no request has arrived yet;
 * on — requests arrive.
 */
export type BotsCardState = 'locked' | 'off' | 'waiting' | 'on';

/** The newest request any connection sent, or null. */
export function lastBotEvent(connections: BotConnection[]): string | null {
  return connections.reduce<string | null>(
    (latest, c) => (c.lastEventAt && (!latest || c.lastEventAt > latest) ? c.lastEventAt : latest),
    null,
  );
}

/**
 * Read-only once the plan has ended: the workspace is locked (`isLocked`,
 * useUpgradeGate) and the plan it was on (`planId`, usePlanContext).
 */
export interface BotPlan {
  isLocked?: boolean;
  planId?: PlanId;
}

/**
 * The report is locked on a plan without it (cap 0). Without an active plan
 * (isNoPlan) the caps read 0 whatever the plan was, so the plan it was on
 * decides: one without the report (Starter) keeps its Upgrade; one with it
 * shows its connections and stored data, and connecting opens the plan dialog.
 */
function reportLocked(usage: BotUsage, { isLocked = false, planId }: BotPlan): boolean {
  if (isNoPlan(usage, isLocked)) {
    return planId !== undefined && PLANS[planId]?.limits.maxBotEventsPerMonth === 0;
  }
  return usage.cap === 0;
}

export function botsCardState(
  { connections, usage }: BotConnections,
  plan: BotPlan = {},
): BotsCardState {
  if (reportLocked(usage, plan)) return 'locked';
  if (connections.length === 0) return 'off';
  return lastBotEvent(connections) ? 'on' : 'waiting';
}

/** The first day of the month after `month` ("2026-10-01" → "2026-11-01"); null if malformed. */
function nextMonth(month: string): string | null {
  if (!/^\d{4}-\d{2}-01$/.test(month)) return null;
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
}

/**
 * The day detailed rows start again when this month's cap was reached
 * ("Detailed rows paused until Nov 1, totals still counted", spec §6.3);
 * null while under the cap.
 */
export function rowsPausedUntil(usage: BotUsage): string | null {
  if (!usage.cappedAt || usage.cap <= 0) return null;
  return nextMonth(usage.month);
}

/** Connections that send log files, counted against the raw cap (a Worker's batches aren't). */
export function hasLogSender({ connections }: BotConnections): boolean {
  return connections.some((c) => c.kind !== 'cloudflare_worker');
}

/**
 * The day log files are read again when this month's raw cap was reached
 * (§6.3). Past it a Logpush job's or a Vercel drain's files are only
 * counted: no rows and no totals, so the report stops until then. Null
 * while under the cap, or without a log sender.
 *
 * Read against today's plan, as the server decides (raw < cap), not from
 * rawCappedAt: 00184 sets that once a month and never clears it, so a raised
 * plan reads files again under it, and a lowered one stops without it.
 */
export function logsPausedUntil(info: BotConnections): string | null {
  const { usage } = info;
  if (usage.rawCap <= 0 || usage.raw < usage.rawCap || !hasLogSender(info)) return null;
  return nextMonth(usage.month);
}

/**
 * What the bot report section shows (AT-011, spec §3.7): locked with sample
 * data and Upgrade (Starter); sample data under Connect while nothing is
 * connected; waiting for the first request; or the brand's own data.
 */
export type BotReportState = 'locked' | 'off' | 'waiting' | 'data';

export function botReportState(
  info: BotConnections,
  report: TrafficBots | null,
  plan: BotPlan = {},
): BotReportState {
  if (reportLocked(info.usage, plan)) return 'locked';
  // Bots counted before a connection was revoked still show.
  if (report?.lastSeen) return 'data';
  return info.connections.length === 0 ? 'off' : 'waiting';
}

/**
 * The sample the locked and unconnected report shows: the mockup's numbers
 * (spec §3.7), last seen 2 hours, 40 minutes and 5 minutes before `now`.
 */
export function sampleBotTypes(now = Date.now()): TrafficBots['types'] {
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  return [
    { type: 'training', hits: 8420, pages: 612, lastSeen: ago(120), bots: ['gptbot', 'claudebot'] },
    {
      type: 'search',
      hits: 3115,
      pages: 488,
      lastSeen: ago(40),
      bots: ['oai-searchbot', 'perplexitybot'],
    },
    {
      type: 'user',
      hits: 1302,
      pages: 214,
      lastSeen: ago(5),
      bots: ['chatgpt-user', 'claude-user'],
    },
  ];
}

/**
 * What Where AI bots get stuck shows (#3834): nothing to read in the range;
 * no request with a status, so errors can't be told ('unknown', never "no
 * errors"); every request fine; or the pages with an error.
 */
export type BotErrorsState = 'empty' | 'unknown' | 'clean' | 'errors';

export function botErrorsState(errors: TrafficBotErrors): BotErrorsState {
  if (errors.rows.length > 0) return 'errors';
  if (errors.requests === 0) return 'empty';
  return errors.noStatus >= errors.requests ? 'unknown' : 'clean';
}

/** Whether a Cloudflare Worker sends requests: those its firewall stops never reach it. */
export function hasWorker({ connections }: BotConnections): boolean {
  return connections.some((c) => c.kind === 'cloudflare_worker');
}

/** The sample Where AI bots get stuck shows while locked or not connected. */
export function sampleBotErrors(now = Date.now()): TrafficBotErrors {
  const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
  const row = (
    page: string,
    type: TrafficBotErrors['rows'][number]['type'],
    kind: TrafficBotErrors['rows'][number]['kind'],
    status: number,
    hits: number,
    hours: number,
    bots: string[],
    okDays: number | null = null,
  ) => ({
    page,
    type,
    kind,
    status,
    hits,
    lastAt: ago(hours),
    lastOkAt: okDays === null ? null : ago(okDays * 24),
    bots,
    action: null,
  });
  const rows = [
    row('/pricing', 'user', 'blocked', 403, 38, 0.2, ['chatgpt-user', 'claude-user'], 16),
    row('/products/ridge-2-tent', 'user', 'missing', 404, 21, 1, ['chatgpt-user']),
    row('/checkout/shipping-costs', 'user', 'server', 503, 6, 26, ['perplexity-user'], 2),
    row(
      '/guides/boot-care',
      'search',
      'blocked',
      403,
      64,
      3,
      ['oai-searchbot', 'perplexitybot'],
      16,
    ),
    row('/blog/best-tents-2024', 'search', 'missing', 404, 17, 50, ['perplexitybot']),
    row('/catalog/winter.pdf', 'training', 'missing', 410, 9, 122, ['gptbot']),
  ];
  return {
    since: ago(29 * 24).slice(0, 10),
    until: ago(0).slice(0, 10),
    requests: 12_837,
    noStatus: 0,
    unkeptDays: 0,
    pages: 6,
    hits: 155,
    userHits: 65,
    counts: { blocked: 2, missing: 3, server: 1 },
    rows,
  };
}
