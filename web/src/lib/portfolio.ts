import type { Brand } from '@/types';
import {
  REPORT_TEMPLATE_CARDS,
  type ReportTemplateDef,
  type ReportTemplateId,
} from '@/lib/reports/templates';

/**
 * Portfolio (development plan, item 06): every brand of the account on one
 * screen, from each brand's own figures. Shown only to an account with two
 * brands or more, the demo brand not counted.
 */

export const PORTFOLIO_PATH = '/dashboard/portfolio';

/** The weeks the visibility line covers, the last one this week. */
export const PORTFOLIO_WEEKS = 4;

/** The account's own brands: the demo brand's sample data is not one. */
export function accountBrands<B extends Pick<Brand, 'isDemo'>>(brands: B[]): B[] {
  return brands.filter((brand) => !brand.isDemo);
}

/** Whether the account has a portfolio to show: two brands or more. */
export function hasPortfolio(brands: Pick<Brand, 'isDemo'>[]): boolean {
  return accountBrands(brands).length >= 2;
}

export interface DayRange {
  dayFrom: string;
  dayTo: string;
}

const DAY_MS = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * The last `weeks` seven-day windows of whole UTC days, oldest first, the
 * last ending today: the daily rollups' windows, as a 7-day range on
 * Visibility reads.
 */
export function weekWindows(now: Date, weeks = PORTFOLIO_WEEKS): DayRange[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Array.from({ length: weeks }, (_, i) => {
    const back = weeks - 1 - i;
    return {
      dayFrom: isoDay(today - (back * 7 + 6) * DAY_MS),
      dayTo: isoDay(today - back * 7 * DAY_MS),
    };
  });
}

export interface PortfolioBrand {
  id: string;
  name: string;
  domain: string | null;
  logoUrl: string | null;
  isActive: boolean;
  /** The client the agency groups it under (00600); null for none. */
  clientGroup: string | null;
  /** The member who looks after it (00600); null for no one. */
  ownerId: string | null;
  /** This week's AI visibility score; null with no answers this week. */
  visibility: number | null;
  /** The score of each of the last weeks, oldest first. */
  trend: (number | null)[];
  /** Points since last week; null when either week has no answers. */
  change: number | null;
  /** Prompts lost on an engine this week; null when it couldn't be read. */
  lostPrompts: number | null;
  /** New, in progress or on hold. */
  openActions: number | null;
  /** When its latest report was made; null with none. */
  lastReport: string | null;
  /**
   * What AI visits bought over the last four weeks and the four before
   * (Google Analytics' purchase revenue, in the property's currency: the sync
   * keeps no currency code, so brands are never added up). Null without
   * Analytics data, or with no purchases from AI in either window.
   */
  aiRevenue: AiRevenue | null;
  /** Its figures couldn't be read: the row says so. */
  failed: boolean;
}

export interface AiRevenue {
  current: number;
  previous: number;
}

/**
 * The AI revenue column's windows: the four weeks the visibility line covers
 * and the four weeks just before, as whole days.
 */
export function revenueWindows(weeks: DayRange[]): { current: DayRange; previous: DayRange } {
  const current = { dayFrom: weeks[0].dayFrom, dayTo: weeks[weeks.length - 1].dayTo };
  const days = (Date.parse(current.dayTo) - Date.parse(current.dayFrom)) / DAY_MS + 1;
  const previousTo = Date.parse(current.dayFrom) - DAY_MS;
  return {
    current,
    previous: { dayFrom: isoDay(previousTo - (days - 1) * DAY_MS), dayTo: isoDay(previousTo) },
  };
}

/** Whole percent against the four weeks before; null with nothing before to compare. */
export function revenueChange(revenue: AiRevenue | null): number | null {
  if (!revenue || revenue.previous <= 0) return null;
  return Math.round(((revenue.current - revenue.previous) / revenue.previous) * 100);
}

export const PORTFOLIO_SORTS = ['drops', 'visibility', 'actions', 'name'] as const;
export type PortfolioSort = (typeof PORTFOLIO_SORTS)[number];

/** Nulls go last whichever way a number sorts. */
function byNumber(a: number | null, b: number | null, direction: 1 | -1): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return (a - b) * direction;
}

/**
 * Drops first (the biggest fall first, then the smallest rise), visibility
 * or open actions highest first, or by name; ties by name. Not by AI revenue:
 * each brand's amount is in its own Analytics currency, so an order across
 * brands would compare unlike amounts, as a total would.
 */
export function sortPortfolio(
  brands: PortfolioBrand[],
  sort: PortfolioSort,
  locale: string,
): PortfolioBrand[] {
  const name = (a: PortfolioBrand, b: PortfolioBrand) =>
    a.name.localeCompare(b.name, locale, { sensitivity: 'base' });
  const compare: Record<PortfolioSort, (a: PortfolioBrand, b: PortfolioBrand) => number> = {
    drops: (a, b) => byNumber(a.change, b.change, 1) || name(a, b),
    visibility: (a, b) => byNumber(a.visibility, b.visibility, -1) || name(a, b),
    actions: (a, b) => byNumber(a.openActions, b.openActions, -1) || name(a, b),
    name,
  };
  return [...brands].sort(compare[sort]);
}

export interface PortfolioSummary {
  brands: number;
  /** The mean of the brands' scores this week; null when none has one. */
  averageVisibility: number | null;
  /** The mean of their changes since last week, over those with one. */
  averageChange: number | null;
  /** Brands whose score fell since last week. */
  down: number;
  lostPrompts: number;
  openActions: number;
}

const mean = (values: number[]) =>
  values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null;

export function summarizePortfolio(brands: PortfolioBrand[]): PortfolioSummary {
  const numbers = (pick: (b: PortfolioBrand) => number | null) =>
    brands.map(pick).filter((value): value is number => value !== null);
  return {
    brands: brands.length,
    averageVisibility: mean(numbers((b) => b.visibility)),
    averageChange: mean(numbers((b) => b.change)),
    down: numbers((b) => b.change).filter((change) => change < 0).length,
    lostPrompts: numbers((b) => b.lostPrompts).reduce((a, b) => a + b, 0),
    openActions: numbers((b) => b.openActions).reduce((a, b) => a + b, 0),
  };
}

// ─── Client groups and owners (00600) ───────────────────────────────────────

/** The longest client group a brand takes, as the database checks it. */
export const CLIENT_GROUP_MAX = 80;

/** A client group as stored: spaces collapsed and trimmed; null for none or too long. */
export function normalizeClientGroup(input: string | null | undefined): string | null {
  const group = (input ?? '').replace(/\s+/g, ' ').trim();
  return group && group.length <= CLIENT_GROUP_MAX ? group : null;
}

/** The client groups in use, each once, in the person's alphabetical order. */
export function clientGroups(
  brands: Pick<PortfolioBrand, 'clientGroup'>[],
  locale: string,
): string[] {
  const groups = new Map<string, string>();
  for (const { clientGroup } of brands) {
    if (clientGroup && !groups.has(clientGroup.toLocaleLowerCase(locale))) {
      groups.set(clientGroup.toLocaleLowerCase(locale), clientGroup);
    }
  }
  return [...groups.values()].sort((a, b) => a.localeCompare(b, locale, { sensitivity: 'base' }));
}

/**
 * A filter's two fixed choices: every brand, or the brands with no value.
 * Not words a client group could be ("All", "None").
 */
export const ALL = '__all__';
export const NONE = '__none__';

export interface PortfolioFilter {
  /** ALL, NONE (no client group) or a client group. */
  client: string;
  /** ALL, NONE (no owner) or a member's id. */
  owner: string;
}

export const NO_FILTER: PortfolioFilter = { client: ALL, owner: ALL };

/** The brands a filter keeps; a client group matches whatever its case. */
export function filterPortfolio<B extends Pick<PortfolioBrand, 'clientGroup' | 'ownerId'>>(
  brands: B[],
  filter: PortfolioFilter,
  locale: string,
): B[] {
  const client = filter.client.toLocaleLowerCase(locale);
  return brands.filter((brand) => {
    const group = brand.clientGroup?.toLocaleLowerCase(locale) ?? null;
    const clientOk =
      filter.client === ALL || (filter.client === NONE ? group === null : group === client);
    const ownerOk =
      filter.owner === ALL ||
      (filter.owner === NONE ? brand.ownerId === null : brand.ownerId === filter.owner);
    return clientOk && ownerOk;
  });
}

// ─── Bulk actions (growth plan item 20) ─────────────────────────────────────

export type PortfolioBulkAction = 'pause' | 'report';

/**
 * One brand's result: done; skipped (a pause of a brand already paused); or
 * failed, because the person may not change it or it went wrong.
 */
export type PortfolioBulkResult =
  | { outcome: 'done' }
  | { outcome: 'skipped' }
  | { outcome: 'failed'; reason: 'notAllowed' | 'error' };

/**
 * Brands worked on at once, as the page caps its reads (AT_ONCE): a pause is
 * one small write; a report reads the brand's whole period and asks AI for
 * its summary, so two at a time.
 */
export const BULK_AT_ONCE: Record<PortfolioBulkAction, number> = { pause: 4, report: 2 };

/** The templates a bulk report offers: the Reports page's cards. */
export function isBulkReportTemplate(id: unknown): id is ReportTemplateId {
  return typeof id === 'string' && (REPORT_TEMPLATE_CARDS as readonly string[]).includes(id);
}

const PRESET_DAYS: Record<ReportTemplateDef['defaultPreset'], number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

/**
 * A template's default period as a Reports card's Generate makes it: the
 * last 7, 30 or 90 days up to now.
 */
export function templatePeriod(
  preset: ReportTemplateDef['defaultPreset'],
  now: Date,
): { dateFrom: string; dateTo: string } {
  return {
    dateFrom: new Date(now.getTime() - PRESET_DAYS[preset] * DAY_MS).toISOString(),
    dateTo: now.toISOString(),
  };
}

/**
 * Works through `items` at most `atOnce` at a time, in order, the next
 * starting as one finishes, and hands each one's result to `onResult` as it
 * comes. Work that throws gives `failed` (logged): it never stops the rest.
 */
export async function runFewAtATime<T, R>(
  items: readonly T[],
  atOnce: number,
  work: (item: T) => Promise<R>,
  failed: R,
  onResult: (item: T, result: R) => void = () => {},
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      let result: R;
      try {
        result = await work(items[index]);
      } catch (err) {
        console.error('[portfolio] bulk action failed', err);
        result = failed;
      }
      results[index] = result;
      onResult(items[index], result);
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, atOnce), items.length) }, worker));
  return results;
}
