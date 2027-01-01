import { PLANS, isSubscriptionActive, type PlanId, type PlanLimits } from '@/config/plans';
import { contractPlanOf, type ContractPlanId } from '@/lib/agency-plans';
import { ORG_PLAN_COLUMNS, usagePlanFromOrgRow } from '@/lib/guards/plan-row';
import { readMemberEmails } from '@/lib/member-emails';
import { extraRunLocations, isDailyRuns } from '@/lib/daily-runs';
import {
  getOrgLocationUsage,
  promptLocationCount,
  type OrgLocationUsage,
} from '@/lib/prompt-locations';
import {
  AUTOMATION_JOBS,
  JOB_LEDGER_FEATURE,
  sentimentOn,
  settingsFromStored,
  type AutomationJob,
  type AutomationJobs,
  type JobUsage,
} from '@/lib/staff-automation';
import { USAGE_DAYS } from '@/lib/staff-usage';
import {
  toWeeklyTrackingOverride,
  weightedLocations,
  type WeeklyTrackingOverride,
} from '@/lib/weekly-tracking';
import { supabaseAdmin } from '@/lib/supabase/admin';

/**
 * What Ansvisor staff's Accounts page reads (/dashboard/admin/accounts,
 * 00618): finding a workspace, its subscription and limits, what it and its
 * brands used lately and what that cost us (00623), the staff's changes to
 * it, and every account on a plan, a tab each (Starter, Growth, Free trial).
 * Read with the service role, so only after the page has checked the
 * person is staff (lib/chat/staff.ts). The writes are
 * lib/actions/staff-accounts.ts. Server only; plain module.
 */

export const ACCOUNT_SEARCH_LIMIT = 20;
export const STAFF_CHANGES_LIMIT = 50;
/** The hand-made Enterprise accounts listed at most. */
export const HAND_MADE_LIMIT = 100;
/** The accounts a plan's tab lists a page. */
export const PLAN_TAB_PAGE_SIZE = 50;

/**
 * The tabs that list every account on a plan: Starter (and a sign-up that
 * has no plan yet, which the app reads as Starter), Growth, and every
 * account in its free trial, which only that tab lists.
 */
export const PLAN_TABS = ['starter', 'growth', 'trial'] as const;
export type PlanTab = (typeof PLAN_TABS)[number];

/** A ?view= read as a plan's tab; null for any other. */
export function planTabOf(raw: string | null | undefined): PlanTab | null {
  return (PLAN_TABS as readonly string[]).includes(raw ?? '') ? (raw as PlanTab) : null;
}

/** A ?page= read: a whole number from 1, else 1. */
export function pageOf(raw: string | null | undefined): number {
  const page = Number(raw);
  return Number.isInteger(page) && page > 0 ? page : 1;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STRIPE_CUSTOMER = /^cus_[A-Za-z0-9]+$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Whether a value is an organization id (a uuid). */
export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value);

/** Whether a value is a Stripe customer's id (cus_…). */
export const isStripeCustomerId = (value: unknown): value is string =>
  typeof value === 'string' && STRIPE_CUSTOMER.test(value);

/** What a search box's text asks for: an id, a Stripe customer, a person's e-mail or a name. */
export type AccountQuery =
  | { kind: 'id'; value: string }
  | { kind: 'customer'; value: string }
  | { kind: 'email'; value: string }
  | { kind: 'name'; value: string };

/** The search box's text read: null when there is nothing to look for. */
export function parseAccountQuery(raw: string | null | undefined): AccountQuery | null {
  const text = (raw ?? '').trim();
  if (!text) return null;
  if (UUID.test(text)) return { kind: 'id', value: text.toLowerCase() };
  if (STRIPE_CUSTOMER.test(text)) return { kind: 'customer', value: text };
  if (EMAIL.test(text)) return { kind: 'email', value: text.toLowerCase() };
  return { kind: 'name', value: text };
}

/** Text for an ilike pattern, its wildcards (% and _) and escape (\) read as themselves. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

const ACCOUNT_COLUMNS = `id, name, stripe_customer_id, stripe_subscription_id, subscription_ends_at, cancel_at_period_end, agency_plans, staff_stopped_at, ${ORG_PLAN_COLUMNS}`;

/** An organization row as the page reads it. */
interface AccountRow {
  id: string;
  name: string;
  plan: string | null;
  subscription_status: string | null;
  plan_overrides: unknown;
  add_on_prompts?: unknown;
  add_on_brands?: unknown;
  add_on_slots?: unknown;
  trial_without_card?: unknown;
  no_card_trial_plan?: unknown;
  contract_plan: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  subscription_ends_at: string | null;
  cancel_at_period_end: boolean | null;
  agency_plans: boolean | null;
  staff_stopped_at?: string | null;
}

/** What a workspace or a brand used in the last USAGE_DAYS days (00623). */
export interface UsageFigures {
  /** AI answers tracking collected. */
  answers: number;
  /** Metered AI calls (actions, Chat, rewrites, checks), the customer's own key's too. */
  aiUses: number;
  /** What those calls cost us, in dollars: a call on the customer's own key costs nothing. */
  aiCostUsd: number;
  contentDrafts: number;
  opportunities: number;
  siteAudits: number;
  /** answers × the server's answer rate, plus aiCostUsd; null when no rate is set. */
  estCostUsd: number | null;
}

/** One of a workspace's brands with its usage; id null for what isn't tied to a brand. */
export interface BrandUsage {
  id: string | null;
  name: string | null;
  /** brands.is_active: false while the customer has paused it, or staff stopped it. */
  active: boolean;
  /** When Ansvisor staff stopped it (00624): it stays paused until staff start it again. */
  stoppedAt: string | null;
  /** The prompt locations it tracks, as the plan counts them. */
  prompts: number;
  /** When its last AI answer was collected; null without one in the last USAGE_DAYS days. */
  lastAnswerAt: string | null;
  usage: UsageFigures;
}

/** One of an account's brands as its list row names it. */
export interface BrandState {
  id: string;
  name: string;
  /** brands.is_active: false while the customer has paused it, or staff stopped it. */
  active: boolean;
  /** When Ansvisor staff stopped it (00624). */
  stoppedAt: string | null;
}

/** One account in the list. */
export interface AccountSummary {
  id: string;
  name: string;
  /** An Admin's e-mail, the first to join; null when none is read. */
  ownerEmail: string | null;
  /** The plan the row names (Starter for a new sign-up that has none yet). */
  planId: PlanId;
  /** Its agency contract plan, while the plan is Enterprise. */
  contractPlan: ContractPlanId | null;
  /** On Enterprise without a contract plan: a contract set up by hand. */
  handMadeEnterprise: boolean;
  status: string | null;
  /**
   * When Ansvisor staff stopped the whole account (00625), while it stays
   * read-only; null otherwise, and once a plan bought since runs again.
   */
  stoppedAt: string | null;
  subscriptionEndsAt: string | null;
  cancelAtPeriodEnd: boolean;
  /** The brands the plan counts (never the demo brand), and its limit (-1: none). */
  brandsUsed: number;
  brandLimit: number;
  /** Those brands by name, each running, paused or stopped. */
  brandStates: BrandState[];
  /** Prompt locations tracked, and the most its plan, add-ons and own limits allow (-1: none). */
  promptsUsed: number;
  promptLimit: number;
  /** In a free trial without a card (00582). */
  noCardTrial: boolean;
  stripeCustomerId: string | null;
  agencyPlans: boolean;
  /** What it used in the last USAGE_DAYS days. */
  usage: UsageFigures;
}

/** One account in full, for its page. */
export interface AccountDetail extends AccountSummary {
  memberCount: number;
  /** The limits it has now: its plan's, a contract's overrides and add-ons included. */
  limits: PlanLimits;
  /** organizations.plan_overrides as stored: staff set a hand-made Enterprise contract's here. */
  planOverrides: unknown;
  /** Its brands (never the demo brand), then what isn't tied to one when it used anything. */
  brands: BrandUsage[];
}

/** One of the staff's changes to an account (staff_account_changes). */
export interface StaffChange {
  id: string;
  staffEmail: string;
  action:
    | 'contract_plan_assigned'
    | 'contract_plan_changed'
    | 'contract_plan_removed'
    | 'agency_plans_turned_on'
    | 'agency_plans_turned_off'
    // From the staff Sentiment page (00622): before and after name the brand.
    | 'brand_sentiment_turned_off'
    | 'brand_sentiment_turned_on'
    // A brand stopped or started again from its account's page (00624): before and after name it.
    | 'brand_stopped'
    | 'brand_started'
    // A brand handed over to another account (00830), on both accounts: before and after name them.
    | 'brand_moved_out'
    | 'brand_moved_in'
    // The whole account stopped or started again (00625): before and after give its status.
    | 'account_stopped'
    | 'account_started'
    // Its automatic jobs turned off, on or capped (00631): before and after give the settings.
    | 'automation_settings_changed'
    // A hand-made Enterprise contract's own limit (scale PR 8): before and after give it, null for the plan's.
    | 'plan_limit_changed'
    // Its runs per day (00638): before and after give max_daily_runs, 1 for off.
    | 'daily_runs_changed'
    // Weekly tracking (00659, 00661): before and after give weekly_tracking, null for the plan's.
    | 'weekly_tracking_changed'
    // Prompts AI writes (00765): before and after give the settings.
    | 'prompt_writing_changed'
    // Prompts it may simulate a month (00823): before and after give monthly_prompts, null for the plan's.
    | 'simulation_allowance_changed'
    | 'account_access_changed'
    // The plans a handed-over account may buy (00832): before and after give the offer.
    | 'plan_offer_changed'
    // Company sign-in (00639): before and after give its domains, role and brands.
    | 'sso_connected'
    | 'sso_changed'
    | 'sso_disconnected'
    // A pitch project extended, ended or deleted (00677): before and after name it.
    | 'pitch_extended'
    | 'pitch_ended'
    | 'pitch_deleted'
    // A person taken out, or an admin invited (00837): before gives who left and their role.
    | 'member_invited'
    | 'member_removed';
  details: {
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
  };
  /** member_removed: who it was, as their login says now; null when it is gone. */
  person?: string | null;
  createdAt: string;
}

const toPlanIdOf = (plan: string | null): PlanId =>
  plan && plan in PLANS ? (plan as PlanId) : 'starter';

/**
 * What one AI answer costs us all in (collecting and analysing it), in
 * dollars: the server's STAFF_ANSWER_COST_USD. Kept out of the code, which
 * is open source; null when it isn't set, and then there is no estimate.
 */
export function answerCostUsd(raw: string | undefined = process.env.STAFF_ANSWER_COST_USD) {
  const value = Number((raw ?? '').trim());
  return raw?.trim() && Number.isFinite(value) && value >= 0 ? value : null;
}

type Counts = Omit<UsageFigures, 'estCostUsd'>;

const NO_COUNTS: Counts = {
  answers: 0,
  aiUses: 0,
  aiCostUsd: 0,
  contentDrafts: 0,
  opportunities: 0,
  siteAudits: 0,
};

const addCounts = (a: Counts, b: Counts): Counts => ({
  answers: a.answers + b.answers,
  aiUses: a.aiUses + b.aiUses,
  aiCostUsd: a.aiCostUsd + b.aiCostUsd,
  contentDrafts: a.contentDrafts + b.contentDrafts,
  opportunities: a.opportunities + b.opportunities,
  siteAudits: a.siteAudits + b.siteAudits,
});

/** The counts with their estimate: answers at the rate, plus the AI spend recorded. */
export function withEstimate(counts: Counts, rate: number | null): UsageFigures {
  return {
    ...counts,
    estCostUsd: rate === null ? null : counts.answers * rate + counts.aiCostUsd,
  };
}

/** The most costly first; without a rate, the most answers first. */
export function byCost(a: UsageFigures, b: UsageFigures): number {
  return (b.estCostUsd ?? 0) - (a.estCostUsd ?? 0) || b.answers - a.answers || b.aiUses - a.aiUses;
}

/** A row of staff_account_usage (00623). */
interface UsageRow {
  organization_id: string;
  brand_id: string | null;
  answers: number | string | null;
  ai_uses: number | string | null;
  ai_cost_usd: number | string | null;
  content_drafts: number | string | null;
  opportunities: number | string | null;
  site_audits: number | string | null;
}

const num = (value: number | string | null) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Each workspace's usage since USAGE_DAYS days ago, by brand: the brand id,
 * or null for what isn't tied to one of its brands.
 */
async function readUsage(
  orgIds: string[],
  now: Date,
): Promise<Map<string, Map<string | null, Counts>>> {
  const usage = new Map<string, Map<string | null, Counts>>();
  if (orgIds.length === 0) return usage;
  const since = new Date(now.getTime() - USAGE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabaseAdmin.rpc('staff_account_usage', {
    p_org_ids: orgIds,
    p_since: since,
  });
  if (error) throw new Error(error.message);
  for (const row of (data ?? []) as UsageRow[]) {
    const brands = usage.get(row.organization_id) ?? new Map<string | null, Counts>();
    const counts: Counts = {
      answers: num(row.answers),
      aiUses: num(row.ai_uses),
      aiCostUsd: num(row.ai_cost_usd),
      contentDrafts: num(row.content_drafts),
      opportunities: num(row.opportunities),
      siteAudits: num(row.site_audits),
    };
    brands.set(row.brand_id, addCounts(brands.get(row.brand_id) ?? NO_COUNTS, counts));
    usage.set(row.organization_id, brands);
  }
  return usage;
}

/** A workspace's usage, its brands' and what isn't tied to one, added up. */
const totalOf = (brands: Map<string | null, Counts> | undefined): Counts =>
  [...(brands?.values() ?? [])].reduce(addCounts, NO_COUNTS);

function summaryOf(
  row: AccountRow,
  ownerEmail: string | null,
  brands: StaffBrandRow[],
  usage: UsageFigures,
  promptsUsed: number,
): AccountSummary {
  const planId = toPlanIdOf(row.plan);
  const contractPlan = contractPlanOf(row);
  const { limits } = usagePlanFromOrgRow(row).plan;
  return {
    id: row.id,
    name: row.name,
    ownerEmail,
    planId,
    contractPlan,
    handMadeEnterprise: planId === 'enterprise' && !contractPlan,
    status: row.subscription_status,
    stoppedAt:
      row.staff_stopped_at && !isSubscriptionActive(row.subscription_status)
        ? row.staff_stopped_at
        : null,
    subscriptionEndsAt: row.subscription_ends_at,
    cancelAtPeriodEnd: row.cancel_at_period_end === true,
    brandsUsed: brands.length,
    brandLimit: limits.maxBrands,
    promptsUsed,
    promptLimit: limits.maxPrompts,
    brandStates: brands.map((brand) => ({
      id: brand.id,
      name: brand.name,
      active: brand.is_active !== false,
      stoppedAt: brand.staff_stopped_at ?? null,
    })),
    noCardTrial: row.trial_without_card === true,
    stripeCustomerId: row.stripe_customer_id,
    agencyPlans: row.agency_plans === true,
    usage,
  };
}

/** The prompt locations one organization tracks, as its plan counts them. */
const readPrompts = (orgId: string): Promise<OrgLocationUsage> =>
  getOrgLocationUsage(supabaseAdmin as unknown as Parameters<typeof getOrgLocationUsage>[0], orgId);

/** How many organizations' prompts are counted at once: one small count each. */
const PROMPT_COUNTS_AT_ONCE = 10;

/** The prompt locations each organization tracks. */
async function promptsOf(orgIds: string[]): Promise<Map<string, number>> {
  const totals = new Map<string, number>();
  for (let i = 0; i < orgIds.length; i += PROMPT_COUNTS_AT_ONCE) {
    const ids = orgIds.slice(i, i + PROMPT_COUNTS_AT_ONCE);
    const counts = await Promise.all(ids.map(readPrompts));
    ids.forEach((id, at) => totals.set(id, counts[at].total));
  }
  return totals;
}

/** When each brand's last AI answer was collected, among those that have any lately. */
async function lastAnswersOf(brandIds: string[]): Promise<Map<string, string>> {
  const last = await Promise.all(
    brandIds.map(async (id) => {
      const { data, error } = await supabaseAdmin
        .from('prompt_results')
        .select('created_at')
        .eq('brand_id', id)
        .order('created_at', { ascending: false })
        .limit(1);
      if (error) throw new Error(error.message);
      return [id, data?.[0]?.created_at] as const;
    }),
  );
  return new Map(last.flatMap(([id, at]) => (at ? [[id, at] as const] : [])));
}

/** Each organization's first Admin's e-mail. */
async function ownerEmails(orgIds: string[]): Promise<Map<string, string>> {
  const owners = new Map<string, string>();
  if (orgIds.length === 0) return owners;
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, organization_id, created_at')
    .in('organization_id', orgIds)
    .eq('role', 'admin')
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  const firstAdmin = new Map<string, string>();
  for (const row of data ?? []) {
    if (row.organization_id && !firstAdmin.has(row.organization_id)) {
      firstAdmin.set(row.organization_id, row.id);
    }
  }
  const emails = await readMemberEmails([...firstAdmin.values()]);
  for (const [orgId, userId] of firstAdmin) {
    const email = emails.get(userId);
    if (email) owners.set(orgId, email);
  }
  return owners;
}

/** A brand as the staff pages read it. */
interface StaffBrandRow {
  organization_id?: string;
  id: string;
  name: string;
  is_active: boolean | null;
  staff_stopped_at?: string | null;
}

/**
 * The brands each organization's plan counts, by name: every one but the
 * demo brand (00380).
 */
async function brandsOf(orgIds: string[]): Promise<Map<string, StaffBrandRow[]>> {
  const brands = new Map<string, StaffBrandRow[]>();
  if (orgIds.length === 0) return brands;
  const { data, error } = await supabaseAdmin
    .from('brands')
    .select('organization_id, id, name, is_active, staff_stopped_at')
    .in('organization_id', orgIds)
    .eq('is_demo', false)
    .order('name');
  if (error) throw new Error(error.message);
  for (const row of (data ?? []) as StaffBrandRow[]) {
    const orgId = row.organization_id as string;
    brands.set(orgId, [...(brands.get(orgId) ?? []), row]);
  }
  return brands;
}

/** The organization ids a query names: by id, Stripe customer, a person's e-mail or name. */
async function matchingRows(query: AccountQuery): Promise<AccountRow[]> {
  let ids: string[] | null = null;
  if (query.kind === 'email') {
    const { data, error } = await supabaseAdmin.rpc('staff_organizations_by_email', {
      p_email: query.value,
    });
    if (error) throw new Error(error.message);
    ids = (data ?? []) as string[];
    if (ids.length === 0) return [];
  }
  let select = supabaseAdmin.from('organizations').select(ACCOUNT_COLUMNS);
  if (query.kind === 'id') select = select.eq('id', query.value);
  else if (query.kind === 'customer') select = select.eq('stripe_customer_id', query.value);
  else if (ids) select = select.in('id', ids);
  else select = select.ilike('name', `%${escapeLike(query.value)}%`);
  const { data, error } = await select.order('name').limit(ACCOUNT_SEARCH_LIMIT);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as AccountRow[];
}

/** The list's accounts: their owners, brand counts and usage read beside them. */
async function summariesOf(rows: AccountRow[], now: Date): Promise<AccountSummary[]> {
  const ids = rows.map((row) => row.id);
  const [owners, brands, usage, prompts] = await Promise.all([
    ownerEmails(ids),
    brandsOf(ids),
    readUsage(ids, now),
    promptsOf(ids),
  ]);
  const rate = answerCostUsd();
  return rows.map((row) =>
    summaryOf(
      row,
      owners.get(row.id) ?? null,
      brands.get(row.id) ?? [],
      withEstimate(totalOf(usage.get(row.id)), rate),
      prompts.get(row.id) ?? 0,
    ),
  );
}

/** The accounts a search finds, at most ACCOUNT_SEARCH_LIMIT, by name. */
export async function searchAccounts(
  raw: string | null | undefined,
  now: Date = new Date(),
): Promise<AccountSummary[]> {
  const query = parseAccountQuery(raw);
  if (!query) return [];
  return summariesOf(await matchingRows(query), now);
}

/**
 * The Enterprise accounts set up by hand (no contract plan), as the trials
 * opened for people to try the product were: at most HAND_MADE_LIMIT, the
 * most costly in the last USAGE_DAYS days first.
 */
export async function listHandMadeEnterprise(now: Date = new Date()): Promise<AccountSummary[]> {
  const { data, error } = await supabaseAdmin
    .from('organizations')
    .select(ACCOUNT_COLUMNS)
    .eq('plan', 'enterprise')
    .is('contract_plan', null)
    .order('name')
    .limit(HAND_MADE_LIMIT);
  if (error) throw new Error(error.message);
  const accounts = await summariesOf((data ?? []) as unknown as AccountRow[], now);
  return accounts.sort((a, b) => byCost(a.usage, b.usage));
}

/** A page of a plan's tab, and how many accounts the tab has in all. */
export interface PlanTabPage {
  accounts: AccountSummary[];
  total: number;
  page: number;
}

/**
 * Every account of a plan's tab, the newest first, PLAN_TAB_PAGE_SIZE a
 * page: Starter's (a sign-up with no plan yet too) and Growth's out of
 * their trial, or every account in its free trial. Each with its brands
 * and what it used in the last USAGE_DAYS days.
 */
export async function listPlanTab(
  tab: PlanTab,
  page: number,
  now: Date = new Date(),
): Promise<PlanTabPage> {
  const from = (page - 1) * PLAN_TAB_PAGE_SIZE;
  let select = supabaseAdmin.from('organizations').select(ACCOUNT_COLUMNS, { count: 'exact' });
  if (tab === 'trial') select = select.eq('subscription_status', 'trialing');
  else {
    select = select
      .in('plan', tab === 'starter' ? ['starter', 'free'] : [tab])
      .neq('subscription_status', 'trialing');
  }
  const { data, error, count } = await select
    .order('created_at', { ascending: false })
    .order('id')
    .range(from, from + PLAN_TAB_PAGE_SIZE - 1);
  if (error) throw new Error(error.message);
  return {
    accounts: await summariesOf((data ?? []) as unknown as AccountRow[], now),
    total: count ?? 0,
    page,
  };
}

/**
 * Each brand with its usage, the most costly first, then what isn't tied to
 * a brand when it used anything (Chat, briefs, an AI call whose brand is gone).
 */
export function brandUsageOf(
  brands: StaffBrandRow[],
  usage: Map<string | null, Counts> | undefined,
  rate: number | null,
  tracked: { prompts?: Map<string, number>; lastAnswers?: Map<string, string> } = {},
): BrandUsage[] {
  const rows: BrandUsage[] = brands
    .map((brand) => ({
      id: brand.id,
      name: brand.name,
      active: brand.is_active !== false,
      stoppedAt: brand.staff_stopped_at ?? null,
      prompts: tracked.prompts?.get(brand.id) ?? 0,
      lastAnswerAt: tracked.lastAnswers?.get(brand.id) ?? null,
      usage: withEstimate(usage?.get(brand.id) ?? NO_COUNTS, rate),
    }))
    .sort((a, b) => byCost(a.usage, b.usage));
  const loose = usage?.get(null);
  if (
    loose &&
    (loose.answers ||
      loose.aiUses ||
      loose.contentDrafts ||
      loose.opportunities ||
      loose.siteAudits)
  ) {
    rows.push({
      id: null,
      name: null,
      active: true,
      stoppedAt: null,
      prompts: 0,
      lastAnswerAt: null,
      usage: withEstimate(loose, rate),
    });
  }
  return rows;
}

/** One account in full; null when there is none with this id. */
export async function loadAccount(
  id: string,
  now: Date = new Date(),
): Promise<AccountDetail | null> {
  if (!isUuid(id)) return null;
  const { data, error } = await supabaseAdmin
    .from('organizations')
    .select(ACCOUNT_COLUMNS)
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const row = data as unknown as AccountRow;
  const [owners, brands, members, prompts, usage] = await Promise.all([
    ownerEmails([row.id]),
    brandsOf([row.id]),
    supabaseAdmin
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', row.id),
    readPrompts(row.id),
    readUsage([row.id], now),
  ]);
  if (members.error) throw new Error(members.error.message);
  const limits = usagePlanFromOrgRow(row).plan.limits;
  const rate = answerCostUsd();
  const orgUsage = usage.get(row.id);
  const brandRows = brands.get(row.id) ?? [];
  // Only the brands with answers in the period: the others have none to date.
  const lastAnswers = await lastAnswersOf(
    brandRows.filter((b) => (orgUsage?.get(b.id)?.answers ?? 0) > 0).map((b) => b.id),
  );
  return {
    ...summaryOf(
      row,
      owners.get(row.id) ?? null,
      brandRows,
      withEstimate(totalOf(orgUsage), rate),
      prompts.total,
    ),
    memberCount: members.count ?? 0,
    limits,
    planOverrides: row.plan_overrides ?? null,
    brands: brandUsageOf(brandRows, orgUsage, rate, { prompts: prompts.byBrand, lastAnswers }),
  };
}

/** The staff's latest changes to an account, newest first. */
export async function loadStaffChanges(organizationId: string): Promise<StaffChange[]> {
  const { data, error } = await supabaseAdmin
    .from('staff_account_changes')
    .select('id, staff_email, action, details, created_at')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false })
    .limit(STAFF_CHANGES_LIMIT);
  if (error) throw new Error(error.message);
  const rows = (data ?? []).map((row) => ({
    ...row,
    details: (row.details ?? {}) as StaffChange['details'],
  }));
  // The log keeps the person's id, never their e-mail.
  const removedId = (row: (typeof rows)[number]) =>
    row.action === 'member_removed' ? String(row.details.before?.user_id ?? '') : '';
  const emails = await readMemberEmails(rows.map(removedId).filter(isUuid));
  return rows.map((row) => ({
    id: row.id,
    staffEmail: row.staff_email,
    action: row.action as StaffChange['action'],
    details: row.details,
    person: emails.get(removedId(row)) ?? null,
    createdAt: row.created_at,
  }));
}

/**
 * A workspace's automatic jobs for its staff page (00631): each job's
 * setting, and its AI uses and what they cost us over the last USAGE_DAYS
 * days where the AI usage ledger tells its calls apart (JOB_LEDGER_FEATURE);
 * null for the rest. Null when there is no workspace with this id.
 */
export async function loadAutomationJobs(
  id: string,
  now: Date = new Date(),
): Promise<AutomationJobs | null> {
  if (!isUuid(id)) return null;
  const since = new Date(now.getTime() - USAGE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const [org, ledger, brands] = await Promise.all([
    supabaseAdmin.from('organizations').select('automation_settings').eq('id', id).maybeSingle(),
    supabaseAdmin.rpc('staff_ai_usage_by_feature', { p_organization_id: id, p_since: since }),
    supabaseAdmin
      .from('brands')
      .select('sentiment_enabled')
      .eq('organization_id', id)
      .eq('is_demo', false),
  ]);
  if (org.error) throw new Error(org.error.message);
  if (ledger.error) throw new Error(ledger.error.message);
  if (brands.error) throw new Error(brands.error.message);
  if (!org.data) return null;
  const byFeature = new Map<string, JobUsage>();
  for (const row of (ledger.data ?? []) as {
    feature: string | null;
    uses: number | string | null;
    cost_usd: number | string | null;
  }[]) {
    byFeature.set(row.feature ?? 'other', { uses: num(row.uses), costUsd: num(row.cost_usd) });
  }
  const usage = {} as Record<AutomationJob, JobUsage | null>;
  for (const job of AUTOMATION_JOBS) {
    const feature = JOB_LEDGER_FEATURE[job];
    usage[job] = feature ? (byFeature.get(feature) ?? { uses: 0, costUsd: 0 }) : null;
  }
  const settings = settingsFromStored(
    (org.data as { automation_settings?: unknown }).automation_settings,
  );
  const sentimentBrands = {
    total: (brands.data ?? []).length,
    off: (brands.data ?? []).filter((b) => b.sentiment_enabled === false).length,
  };
  settings.sentiment.enabled = sentimentOn(settings, sentimentBrands);
  return { settings, usage, sentimentBrands };
}

/** A workspace's runs per day (00638), for its staff page. */
export interface DailyRunsState {
  /** The most runs a day its prompts may have, as staff set it: 1 is off. */
  allowance: number;
  /** Its active prompts on more than one run a day. */
  promptsOnMore: number;
  /** The prompt locations their extra runs add to its usage. */
  extraLocations: number;
}

/** Rows read per page: PostgREST stops a read at 1000. */
const DAILY_RUNS_PAGE = 1000;

/**
 * A workspace's runs per day for its staff page (00638): what staff allow
 * it, and what its prompts on more than one run add to its prompt
 * locations. Null when there is no workspace with this id.
 */
export async function loadDailyRuns(id: string): Promise<DailyRunsState | null> {
  if (!isUuid(id)) return null;
  const { data: org, error } = await supabaseAdmin
    .from('organizations')
    .select('max_daily_runs')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!org) return null;
  const allowance = (org as { max_daily_runs?: unknown }).max_daily_runs;

  let promptsOnMore = 0;
  let extraLocations = 0;
  for (let from = 0; ; from += DAILY_RUNS_PAGE) {
    const { data, error: readError } = await supabaseAdmin
      .from('prompts')
      .select(
        'regions, daily_runs, prompt_sets!prompts_prompt_set_id_fkey!inner(brands!prompt_sets_brand_id_fkey!inner(organization_id))',
      )
      .eq('prompt_sets.brands.organization_id', id)
      .eq('is_active', true)
      .gt('daily_runs', 1)
      .order('id')
      .range(from, from + DAILY_RUNS_PAGE - 1);
    if (readError) throw new Error(readError.message);
    const rows = (data ?? []) as unknown as { regions: unknown[] | null; daily_runs: number }[];
    for (const row of rows) {
      promptsOnMore += 1;
      extraLocations += extraRunLocations(promptLocationCount(row.regions), row.daily_runs);
    }
    if (rows.length < DAILY_RUNS_PAGE) break;
  }
  return {
    allowance: isDailyRuns(allowance) ? allowance : 1,
    promptsOnMore,
    extraLocations,
  };
}

/** A workspace's weekly tracking (00659), for its staff page. */
export interface WeeklyTrackingState {
  /** Staff's override: 'on', 'off', or null to follow the plan. */
  override: WeeklyTrackingOverride;
  /** Its active weekly prompts. */
  weeklyPrompts: number;
  /** The prompt locations they take on its plan: a fifth of theirs, rounded up. */
  planLocations: number;
}

/**
 * A workspace's weekly tracking for its staff page (00659): staff's
 * override, and its active weekly prompts with the prompt locations they
 * take. Null when there is no workspace with this id.
 */
export async function loadWeeklyTracking(id: string): Promise<WeeklyTrackingState | null> {
  if (!isUuid(id)) return null;
  const { data: org, error } = await supabaseAdmin
    .from('organizations')
    .select('weekly_tracking')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!org) return null;

  let weeklyPrompts = 0;
  let locations = 0;
  for (let from = 0; ; from += DAILY_RUNS_PAGE) {
    const { data, error: readError } = await supabaseAdmin
      .from('prompts')
      .select(
        'regions, prompt_sets!prompts_prompt_set_id_fkey!inner(brands!prompt_sets_brand_id_fkey!inner(organization_id))',
      )
      .eq('prompt_sets.brands.organization_id', id)
      .eq('is_active', true)
      .eq('tracking_frequency', 'weekly')
      .order('id')
      .range(from, from + DAILY_RUNS_PAGE - 1);
    if (readError) throw new Error(readError.message);
    const rows = (data ?? []) as unknown as { regions: unknown[] | null }[];
    for (const row of rows) {
      weeklyPrompts += 1;
      locations += promptLocationCount(row.regions);
    }
    if (rows.length < DAILY_RUNS_PAGE) break;
  }
  return {
    override: toWeeklyTrackingOverride((org as { weekly_tracking?: unknown }).weekly_tracking),
    weeklyPrompts,
    planLocations: weightedLocations(0, locations),
  };
}
