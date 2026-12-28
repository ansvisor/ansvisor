import type { Permission } from '@/lib/permissions';
import { z } from 'zod';
import type { TeamRole } from '@/components/providers/role-provider';
import { PLANS, PLAN_ORDER, type PlanId } from '@/config/plans';
import { ALL_MODELS, ALL_SCRAPERS } from '@/config/prompt-options';
import { ACTION_CATEGORIES } from '@/lib/action-center/registry';
import type { BrandAccess } from '@/lib/brand-access';
import { KPI_KEYS } from '@/lib/kpis/registry';
import { ONCE_MAX_AHEAD_MS, scheduleConfigSchema } from './agent-schedule';
import {
  OPERATOR_DAILY_BUDGET_MAX,
  OPERATOR_DAILY_BUDGET_MIN,
  OPERATOR_MAX_RUNS_DEFAULT,
  OPERATOR_MAX_RUNS_MAX,
  OPERATOR_MAX_RUNS_MIN,
  OPERATOR_SKILL,
  operatorSettingsOf,
  type OperatorSettings,
} from './operator/defaults';
import { capsPlanId, type PlanFacts } from './plan-facts';
import { CHAT_MODES, type ChatMode, type ToolDenial } from './precedence';

/**
 * Chat's agents (CHAT-21; CHAT-27 §E), the rules without the database: what
 * an agent is made of and what a request may hold, who may see and change
 * one, which state may follow which, what the plan allows and how many, and
 * the shares of the AI limit it may spend. lib/chat/agents.ts reads and
 * writes the rows by these rules. Pure.
 *
 * What is kept as JSON (the scope, the connections, a trigger's settings)
 * is accepted and answered in the shape it is stored in, snake_case, so the
 * trigger runner (W2-16) reads what the API wrote.
 */

export const AGENT_STATUSES = ['draft', 'active', 'paused', 'archived'] as const;
export type AgentStatus = (typeof AGENT_STATUSES)[number];

/**
 * Why an agent is paused (§G item 34): `manual` a person paused it; the rest
 * the system did. `own_key`: the workspace's own AI key failed (00440); the
 * agent starts again by itself once the key works.
 */
export const AGENT_PAUSED_REASONS = [
  'cap',
  // All agents reached the month's limit on the workspace's own key (AGENT-OWN-KEY §4.2).
  'own_key_cap',
  'connection',
  'skill_off',
  'failures',
  'owner_role',
  'plan',
  'brand_gone',
  'manual',
  'own_key',
] as const;
export type AgentPausedReason = (typeof AGENT_PAUSED_REASONS)[number];

export const AGENT_VISIBILITIES = ['private', 'workspace'] as const;
export type AgentVisibility = (typeof AGENT_VISIBILITIES)[number];

export const AGENT_EFFORTS = ['normal', 'high', 'max'] as const;
export type AgentEffort = (typeof AGENT_EFFORTS)[number];

/**
 * The triggers kept as rows (§E): Run now and Run agent on an action are
 * always on and have none. `brand_added`: When a brand is added (00482),
 * once per brand, for an agent on All brands. `page_published`: When a page
 * is published (00558), once per page sent live to a CMS; `catalog_synced`:
 * When the catalog syncs (00558), once per sync that changed products. Both
 * on the brands in the agent's scope.
 */
export const AGENT_TRIGGER_KINDS = [
  'schedule',
  'signal',
  'kpi',
  'watch_rule',
  'brand_added',
  'page_published',
  'catalog_synced',
] as const;
export type AgentTriggerKind = (typeof AGENT_TRIGGER_KINDS)[number];

/** Triggers an agent may have (§D item 16); Manual comes on top, always. */
export const MAX_AGENT_TRIGGERS = 5;
/** Runs one agent may have waiting per brand (§M item 58); more fires join the last. */
export const MAX_QUEUED_PER_BRAND = 3;
/** A second Run now within this, by the same person on the same brand, is the first (edge case 14). */
export const RUN_NOW_REPEAT_MS = 60_000;

/** The engines a scope may name: the tracked AI platforms and API models. */
export const AGENT_ENGINES: readonly string[] = [
  ...ALL_SCRAPERS.map((s) => s.id),
  ...ALL_MODELS.map((m) => m.id),
];

// ─── What a request may hold ─────────────────────────────────────────────────

const distinct = <T>(values: readonly T[]) => new Set(values).size === values.length;
const uuid = z.guid();
const ids = (max: number) => z.array(uuid).max(max).refine(distinct, 'No repeats');
const httpUrl = z.url({ protocol: /^https?$/ }).max(2048);
const words = (max: number) => z.string().trim().min(1).max(max);
/**
 * Engines no longer tracked (Perplexity) that a saved scope may still name.
 * Not offered, but a scope that names one still parses, so the agent keeps
 * running.
 */
const RETIRED_ENGINES: readonly string[] = ['perplexity-web'];
const engine = z
  .string()
  .refine((e) => AGENT_ENGINES.includes(e) || RETIRED_ENGINES.includes(e), 'Unknown engine');

/** A whole percent, as a share: 0.07 for 7%. */
const share = (min: number, max: number) =>
  z
    .number()
    .min(min)
    .max(max)
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-9, 'Whole percents only')
    .transform((v) => Math.round(v * 100) / 100);

/** The most one run may spend (CHAT-27 item 19): 1–50% of the monthly AI limit. */
export const runShareSchema = share(0.01, 0.5);
/** The most the agent may spend a month (CHAT-27 item 23): 1–100%. */
export const monthShareSchema = share(0.01, 1);

/** 1–60 characters, spaces folded; unique in the workspace whatever the case (§O). */
export const agentNameSchema = z
  .string()
  .transform((name) => name.replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(1).max(60));

/** A skill by its id (CHAT-13), as chat_agent_versions.skill_ids keeps it. */
const skillId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);

/** Brands (or all), then optional topics, prompt tags, engines and URLs (§D step 2). */
export const agentScopeSchema = z
  .strictObject({
    all_brands: z.literal(true).optional(),
    brand_ids: ids(50).min(1).optional(),
    topic_ids: ids(50).optional(),
    tags: z.array(words(50)).max(20).refine(distinct, 'No repeats').optional(),
    engines: z.array(engine).max(10).refine(distinct, 'No repeats').optional(),
    urls: z.array(httpUrl).max(20).refine(distinct, 'No repeats').optional(),
  })
  .refine((scope) => (scope.all_brands === true) !== (scope.brand_ids !== undefined), {
    message: 'Either all_brands or brand_ids',
  });
export type AgentScope = z.output<typeof agentScopeSchema>;

/** The workspace connections it may use, each Required or Optional (§D step 4). */
export const agentConnectionsSchema = z
  .array(z.strictObject({ key: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/), required: z.boolean() }))
  .max(30)
  .refine((list) => distinct(list.map((c) => c.key)), 'No repeats');
export type AgentConnection = z.output<typeof agentConnectionsSchema>[number];

/** Auto, or a model of the catalog by its id ("anthropic/claude-sonnet-5.5"); never a key. */
const modelSchema = z.union([
  z.literal('auto'),
  z
    .string()
    .max(200)
    .regex(/^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9.:-]*$/),
]);

const instructionsSchema = z
  .string()
  .max(2000)
  .nullable()
  .transform((text) => text?.trim() || null);

/** The most agents an agent may run (CHAT-27 phase 2, Technical T3; 00466's check). */
export const MAX_CAN_CALL = 5;

/** What a version holds, as the API takes it (camelCase; the stored JSON as stored). */
const versionFields = {
  /** The primary skill, then up to 2 follow-on skills, in order. */
  skills: z.array(skillId).min(1).max(3).refine(distinct, 'No repeats'),
  instructions: instructionsSchema,
  mode: z.enum(CHAT_MODES),
  connections: agentConnectionsSchema,
  model: modelSchema,
  effort: z.enum(AGENT_EFFORTS),
  scope: agentScopeSchema,
  notifyUserIds: ids(20),
  followupDays: z.number().int().min(1).max(90),
  /** The agents it may run with run_agent (CHAT-27 item 14; 00466): at most 5, never itself. */
  canCall: ids(MAX_CAN_CALL),
};

// A Signal created in Action Center (§E): its category, optionally its definitions and entities.
const signalConfigSchema = z.strictObject({
  category: z.string().refine((c) => ACTION_CATEGORIES.some((known) => known === c), {
    message: 'Unknown category',
  }),
  definition_ids: z
    .array(z.string().regex(/^[a-z][a-z0-9_]{1,63}$/))
    .min(1)
    .max(10)
    .refine(distinct, 'No repeats')
    .optional(),
  entity_filter: z
    .strictObject({
      prompt_tags: z.array(words(50)).min(1).max(10).optional(),
      urls: z.array(httpUrl).min(1).max(10).optional(),
      engines: z.array(engine).min(1).max(10).optional(),
    })
    .optional(),
});

// A KPI crossing a threshold (§E): which, which way, by how much, over what.
const kpiConfigSchema = z
  .strictObject({
    kpi: z.string().refine((k) => KPI_KEYS.some((known) => known === k), 'Unknown KPI'),
    direction: z.enum(['up', 'down', 'any']),
    threshold: z.number().positive().max(1_000_000),
    unit: z.enum(['absolute', 'percent']),
    period: z.enum(['day', 'week', 'month']),
  })
  .refine((c) => c.unit !== 'percent' || c.threshold <= 1000, {
    message: 'A percent threshold is at most 1000',
    path: ['threshold'],
  });

// A watch rule (CHAT-22) whose THEN runs this agent.
const watchRuleConfigSchema = z.strictObject({ watch_rule_id: uuid });

// A brand added to the workspace (00482): no settings.
const brandAddedConfigSchema = z.strictObject({});

// A page published, a catalog synced (00558): no settings.
const eventConfigSchema = z.strictObject({});

const enabled = z.boolean().default(true);

/** One trigger as the API takes it; `config` is chat_agent_triggers.config_json. */
export const agentTriggerSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('schedule'), config: scheduleConfigSchema, enabled }),
  z.strictObject({ kind: z.literal('signal'), config: signalConfigSchema, enabled }),
  z.strictObject({ kind: z.literal('kpi'), config: kpiConfigSchema, enabled }),
  z.strictObject({ kind: z.literal('watch_rule'), config: watchRuleConfigSchema, enabled }),
  z.strictObject({ kind: z.literal('brand_added'), config: brandAddedConfigSchema, enabled }),
  z.strictObject({ kind: z.literal('page_published'), config: eventConfigSchema, enabled }),
  z.strictObject({ kind: z.literal('catalog_synced'), config: eventConfigSchema, enabled }),
]);
export type AgentTriggerInput = z.output<typeof agentTriggerSchema>;

/** 0–5 triggers, none twice; Manual is always there besides. */
export const agentTriggersSchema = z
  .array(agentTriggerSchema)
  .max(MAX_AGENT_TRIGGERS)
  .refine(
    (list) => distinct(list.map((t) => `${t.kind}:${JSON.stringify(t.config)}`)),
    'The same trigger twice',
  );

/** An Operator's daily budget: its max_run_share, 1–10% of the monthly AI limit (5% by default). */
export const operatorBudgetSchema = share(OPERATOR_DAILY_BUDGET_MIN, OPERATOR_DAILY_BUDGET_MAX);

/**
 * An Operator's settings as the API takes them (decisions 4 and 5): the
 * agents it may run (null: every eligible agent its owner owns), workspace
 * agents too (opt-in), how many a day (1–8, 5 by default), and Ask first,
 * fixed on in v1 (its plan is always a card).
 */
export const operatorSettingsInput = z.strictObject({
  allowed: ids(50).nullable().default(null),
  includeWorkspace: z.boolean().default(false),
  maxRuns: z
    .number()
    .int()
    .min(OPERATOR_MAX_RUNS_MIN)
    .max(OPERATOR_MAX_RUNS_MAX)
    .default(OPERATOR_MAX_RUNS_DEFAULT),
  askFirst: z.literal(true).default(true),
});
export type OperatorSettingsInput = z.output<typeof operatorSettingsInput>;

/** A new agent, saved as a draft (§D item 17). */
export const createAgentInput = z.strictObject({
  name: agentNameSchema,
  /**
   * `name` is the primary skill's title, not one the person typed: the
   * server names it by §O against every agent of the workspace (with its
   * brand, then " 2"…), private ones it can't show the person included.
   */
  autoName: z.boolean().default(false),
  visibility: z.enum(AGENT_VISIBILITIES).default('private'),
  /** Left out: the workspace's default (chat_settings.agent_run_share_default). */
  maxRunShare: runShareSchema.optional(),
  maxMonthShare: monthShareSchema.nullable().default(null),
  skills: versionFields.skills,
  instructions: instructionsSchema.default(null),
  mode: versionFields.mode.default('auto'),
  connections: versionFields.connections.default([]),
  model: versionFields.model.default('auto'),
  effort: versionFields.effort.default('normal'),
  scope: versionFields.scope,
  notifyUserIds: versionFields.notifyUserIds.default([]),
  followupDays: versionFields.followupDays.default(14),
  canCall: versionFields.canCall.default([]),
  triggers: agentTriggersSchema.default([]),
  /** An AEO Operator's settings (skills ['operator'] only); its daily budget is maxRunShare. */
  operator: operatorSettingsInput.optional(),
});
export type CreateAgentInput = z.output<typeof createAgentInput>;

/**
 * A change (Settings, §C item 14): only what it names. `expectedVersion`, the
 * version the editor opened, refuses a save over someone else's. `triggers`
 * replaces them all.
 */
export const updateAgentInput = z
  .strictObject({
    expectedVersion: z.number().int().min(1).optional(),
    /**
     * The agent's `updatedAt` the editor opened: any save since (a name,
     * sharing, a cap or triggers, which make no new version) refuses this one.
     */
    expectedUpdatedAt: z.string().min(1).max(64).optional(),
    name: agentNameSchema.optional(),
    visibility: z.enum(AGENT_VISIBILITIES).optional(),
    maxRunShare: runShareSchema.optional(),
    maxMonthShare: monthShareSchema.nullable().optional(),
    skills: versionFields.skills.optional(),
    instructions: instructionsSchema.optional(),
    mode: versionFields.mode.optional(),
    connections: versionFields.connections.optional(),
    model: versionFields.model.optional(),
    effort: versionFields.effort.optional(),
    scope: versionFields.scope.optional(),
    notifyUserIds: versionFields.notifyUserIds.optional(),
    followupDays: versionFields.followupDays.optional(),
    canCall: versionFields.canCall.optional(),
    triggers: agentTriggersSchema.optional(),
    /** An AEO Operator's settings, all of them: they make a new version. */
    operator: operatorSettingsInput.optional(),
  })
  .refine(
    (patch) =>
      Object.keys(patch).some((key) => key !== 'expectedVersion' && key !== 'expectedUpdatedAt'),
    'Nothing to change',
  );
export type UpdateAgentInput = z.output<typeof updateAgentInput>;

/**
 * Run now (§E Manual): one brand of its scope, or every one, one run each
 * (§H item 41). Run agent on an Action Center action (§F) names the action
 * instead: one run, on the action's brand.
 */
export const runNowInput = z
  .strictObject({ brandId: uuid.optional(), actionId: uuid.optional() })
  .refine((input) => !(input.brandId && input.actionId), 'Either brandId or actionId');

/** The Agents list's tabs (§B item 5) and its search, by name or skill. */
export const AGENT_LIST_VIEWS = ['mine', 'workspace', 'paused', 'archived'] as const;
export type AgentListView = (typeof AGENT_LIST_VIEWS)[number];
export const agentListQuery = z.object({
  view: z.enum(AGENT_LIST_VIEWS).default('mine'),
  q: z.string().trim().max(100).optional(),
  /** Only the agents that work on this brand, the one on screen; every brand's when left out. */
  // guid, not uuid: ids made by hand (the demo brand's) aren't RFC 4122 ones.
  brandId: z.guid().optional(),
});

/** Runs the Runs tab lists (§C item 13). */
export const AGENT_RUNS_MAX = 50;
export const agentRunsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(AGENT_RUNS_MAX).default(AGENT_RUNS_MAX),
});

/**
 * A trigger's settings that the clock makes wrong: a one-off schedule in the
 * past or more than a year ahead. Null when it is fine.
 */
export function triggerTimeProblem(
  trigger: AgentTriggerInput,
  now: Date,
): 'schedule_past' | 'schedule_too_far' | null {
  if (trigger.kind !== 'schedule' || trigger.config.type !== 'once') return null;
  const at = Date.parse(trigger.config.at);
  if (at <= now.getTime()) return 'schedule_past';
  if (at > now.getTime() + ONCE_MAX_AHEAD_MS) return 'schedule_too_far';
  return null;
}

/**
 * A trigger the scope makes wrong: When a brand is added fires for a brand
 * no one picked yet, so it needs All brands. Null when they fit.
 */
export function triggerScopeProblem(
  triggers: readonly Pick<AgentTriggerInput, 'kind'>[],
  scope: Pick<AgentScope, 'all_brands'>,
): 'brand_added_scope' | null {
  return triggers.some((t) => t.kind === 'brand_added') && scope.all_brands !== true
    ? 'brand_added_scope'
    : null;
}

// ─── A version ───────────────────────────────────────────────────────────────

/** What a version holds, as chat_agent_versions keeps it. */
export interface AgentVersionData {
  skill_ids: string[];
  instructions: string | null;
  mode: ChatMode;
  connections: AgentConnection[];
  model: string;
  effort: AgentEffort;
  scope: AgentScope;
  notify_user_ids: string[];
  followup_days: number;
  /** The agents it may run (00466). */
  can_call: string[];
  /** An AEO Operator's settings (00545 operator_json); absent for every other agent. */
  operator_json?: OperatorJson;
}

const VERSION_KEYS = [
  'skills',
  'instructions',
  'mode',
  'connections',
  'model',
  'effort',
  'scope',
  'notifyUserIds',
  'followupDays',
  'canCall',
  'operator',
] as const;

/** The version a new agent starts with. */
export function firstVersion(input: CreateAgentInput): AgentVersionData {
  return {
    skill_ids: input.skills,
    instructions: input.instructions,
    mode: input.mode,
    connections: input.connections,
    model: input.model,
    effort: input.effort,
    scope: input.scope,
    notify_user_ids: input.notifyUserIds,
    followup_days: input.followupDays,
    can_call: input.canCall,
    // An Operator's settings, its defaults where none are given; no other agent has them.
    ...(isOperatorSkills(input.skills)
      ? { operator_json: operatorJsonOf(input.operator ?? operatorSettingsInput.parse({})) }
      : {}),
  };
}

/**
 * The version a change makes, from the current one; null when the change
 * leaves what the agent does as it is (only its name, visibility, caps or
 * triggers): no new version then.
 */
export function nextVersion(
  current: AgentVersionData,
  patch: UpdateAgentInput,
): AgentVersionData | null {
  if (!VERSION_KEYS.some((key) => patch[key] !== undefined)) return null;
  const next: AgentVersionData = {
    skill_ids: patch.skills ?? current.skill_ids,
    instructions: patch.instructions !== undefined ? patch.instructions : current.instructions,
    mode: patch.mode ?? current.mode,
    connections: patch.connections ?? current.connections,
    model: patch.model ?? current.model,
    effort: patch.effort ?? current.effort,
    scope: patch.scope ?? current.scope,
    notify_user_ids: patch.notifyUserIds ?? current.notify_user_ids,
    followup_days: patch.followupDays ?? current.followup_days,
    can_call: patch.canCall ?? current.can_call,
  };
  const operator = patch.operator ? operatorJsonOf(patch.operator) : current.operator_json;
  if (operator) next.operator_json = operator;
  return sameVersion(current, next) ? null : next;
}

/** Whether two versions hold the same, key order aside. */
export function sameVersion(a: AgentVersionData, b: AgentVersionData): boolean {
  const canonical = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(canonical)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value)
              .filter(([, v]) => v !== undefined)
              .sort(([x], [y]) => x.localeCompare(y))
              .map(([k, v]) => [k, canonical(v)]),
          )
        : value;
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

/** A version row as stored, read back defensively: what doesn't parse is left as the default. */
export function versionFromRow(row: {
  skill_ids: string[];
  instructions: string | null;
  mode: string;
  connections: unknown;
  model: string;
  effort: string;
  scope: unknown;
  notify_user_ids: string[];
  followup_days: number;
  can_call?: string[] | null;
  operator_json?: unknown;
}): AgentVersionData {
  const scope = agentScopeSchema.safeParse(row.scope);
  const connections = agentConnectionsSchema.safeParse(row.connections);
  return {
    skill_ids: row.skill_ids,
    instructions: row.instructions,
    mode: CHAT_MODES.find((m) => m === row.mode) ?? 'ask_first',
    connections: connections.success ? connections.data : [],
    model: row.model,
    effort: AGENT_EFFORTS.find((e) => e === row.effort) ?? 'normal',
    // A scope that doesn't read names no brand: the agent can't run until it is fixed.
    scope: scope.success ? scope.data : { brand_ids: [] as string[] },
    notify_user_ids: row.notify_user_ids,
    followup_days: row.followup_days,
    can_call: row.can_call ?? [],
    // An Operator's settings as stored, read back defensively; none for any other agent.
    ...(row.operator_json && typeof row.operator_json === 'object'
      ? { operator_json: operatorJsonFromRow(row.operator_json) }
      : {}),
  };
}

// ─── Names ───────────────────────────────────────────────────────────────────

/** A name's key for the workspace's one-per-name rule (chat_agents_name_uidx). */
export const nameKey = (name: string) => name.toLowerCase();

/**
 * A new agent's name (§O): the primary skill's title; taken in the
 * workspace (whatever the case), with its brand ("Win back lost citations
 * · Brand A"), then " 2", " 3". At most 60 characters.
 */
export function defaultAgentName(
  title: string,
  brand: string | null,
  taken: readonly string[],
): string {
  const used = new Set(taken.map(nameKey));
  const fit = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 60).trimEnd();
  const free = (text: string) => !used.has(nameKey(text));
  const first = fit(title);
  if (free(first)) return first;
  if (brand) {
    const withBrand = fit(`${title} · ${brand}`);
    if (free(withBrand)) return withBrand;
  }
  for (let n = 2; n < 1000; n++) {
    const suffix = ` ${n}`;
    const candidate = `${first.slice(0, 60 - suffix.length).trimEnd()}${suffix}`;
    if (free(candidate)) return candidate;
  }
  return first;
}

/**
 * A duplicate's name (edge case 12): "{name} copy", then " 2", " 3"… past
 * the names taken (lower-cased), the name shortened to stay within 60.
 */
export function copyName(name: string, taken: ReadonlySet<string>): string {
  for (let n = 1; n < 1000; n++) {
    const suffix = n === 1 ? ' copy' : ` copy ${n}`;
    const candidate = `${name.slice(0, 60 - suffix.length).trimEnd()}${suffix}`;
    if (!taken.has(nameKey(candidate))) return candidate;
  }
  return `${name.slice(0, 40).trimEnd()} copy ${Date.now()}`.slice(0, 60);
}

// ─── States ──────────────────────────────────────────────────────────────────

/** A change of state a person asks for (§G item 33); `delete` removes it for good. */
export type AgentLifecycleAction =
  | 'activate'
  | 'pause'
  | 'resume'
  | 'archive'
  | 'restore'
  | 'delete';

/**
 * The states each action leaves from. A draft may be archived too, so a
 * draft no one wants can be deleted. Restore never goes straight to active.
 */
const LIFECYCLE: Record<AgentLifecycleAction, { from: AgentStatus[]; to: AgentStatus | null }> = {
  activate: { from: ['draft'], to: 'active' },
  pause: { from: ['active'], to: 'paused' },
  resume: { from: ['paused'], to: 'active' },
  archive: { from: ['draft', 'active', 'paused'], to: 'archived' },
  restore: { from: ['archived'], to: 'paused' },
  delete: { from: ['archived'], to: null },
};

/** The state an action leads to from `status`: null for deleted, undefined when it can't. */
export function lifecycleTarget(
  action: AgentLifecycleAction,
  status: AgentStatus,
): AgentStatus | null | undefined {
  const rule = LIFECYCLE[action];
  return rule.from.includes(status) ? rule.to : undefined;
}

/** Whether an agent's definition may change: not while archived (restore it first). */
export const editable = (status: AgentStatus) => status !== 'archived';

// ─── Who may ─────────────────────────────────────────────────────────────────

/** What a person asks to do with an agent, as the denial names it (chatAgents.asked). */
export type AgentAsk =
  | 'create'
  | 'edit'
  | 'activate'
  | 'pause'
  | 'resume'
  | 'archive'
  | 'restore'
  | 'delete'
  | 'duplicate'
  | 'run'
  | 'takeOver'
  | 'workspace'
  | 'monthCap'
  | 'fullAuto'
  | 'engines'
  | 'runWithChat'
  /** An agent's permission to publish and send on its own (AUTONOMOUS-GO-LIVE §7.2). */
  | 'goLive'
  /** Letting an agent run other agents (CHAT-27 phase 2): Growth and up. */
  | 'canCall'
  /** An AEO Operator (AEO Operator plan §4.5): Growth and up. */
  | 'operator';

/** A refusal: the precedence's denial, and what was asked in words. */
export interface AgentDenial {
  denial: ToolDenial;
  asked: AgentAsk;
}

export interface AgentViewer {
  userId: string;
  role: TeamRole;
  /** The brands the person may use: all, or the ones shared with them (Selected brands). */
  brandAccess: BrandAccess;
  /** A custom role's permissions (00670); null or absent without one. */
  permissions?: readonly Permission[] | null;
}

/** An agent as the rules need it. */
export interface AgentFacts {
  ownerId: string | null;
  visibility: AgentVisibility;
  scope: AgentScope;
}

export interface AgentSettings {
  /** chat_settings.agent_run_share_default: a new agent's per-run cap. */
  runShareDefault: number;
  /** chat_settings.agents_full_auto: agents may run in Full auto. */
  agentsFullAuto: boolean;
  /** chat_settings.workspace_agents_admins_only. */
  workspaceAgentsAdminsOnly: boolean;
  /** chat_settings.full_auto_for_members: people other than Admins may use Full auto. */
  fullAutoForMembers: boolean;
}

export const DEFAULT_AGENT_SETTINGS: AgentSettings = Object.freeze({
  runShareDefault: 0.1,
  agentsFullAuto: true,
  workspaceAgentsAdminsOnly: false,
  fullAutoForMembers: true,
});

/** Admins and Managers make and run agents (§K item 51); Analysts and Agency partners read. */
export const canWriteAgents = (role: TeamRole) => role === 'admin' || role === 'manager';

const forbidden = (role: TeamRole, roles: TeamRole[], asked: AgentAsk): AgentDenial => ({
  denial: { code: 'forbidden_role', role, roles },
  asked,
});

/** A custom role (00670) without `agents`: it only narrows what the role may do with agents. */
const lacksAgents = (viewer: AgentViewer): boolean =>
  !!viewer.permissions && !viewer.permissions.includes('agents');

const noAgentsPermission = (asked: AgentAsk): AgentDenial => ({
  denial: { code: 'forbidden_permission', permission: 'agents' },
  asked,
});

/**
 * Whether a person sees an agent (§K item 51, CHAT-21 Definition): a
 * workspace agent, every member; a private one, its owner and the Admins.
 * Someone with Selected brands sees only agents whose brands are all shared
 * with them, and their own agent on All brands, which runs on their brands
 * only (BRAND-ACCESS §5.3: all of the owner's). The database's
 * can_see_chat_agent (00436) has the same rule.
 */
export function canSeeAgent(agent: AgentFacts, viewer: AgentViewer): boolean {
  if (viewer.role === 'admin') return true;
  if (agent.visibility === 'private' && agent.ownerId !== viewer.userId) return false;
  if (viewer.brandAccess === 'all') return true;
  const access = viewer.brandAccess;
  if (agent.scope.all_brands) return agent.ownerId === viewer.userId;
  return (agent.scope.brand_ids ?? []).every((id) => access.includes(id));
}

/**
 * Whether Your agents lists an agent under a brand: one whose scope names
 * it, on several brands under each of them, and one on All brands under
 * every brand but the demo, where nothing runs. An agent whose brands are
 * all gone from the workspace (`known`: its brands' ids) belongs to none of
 * them: it stays under every brand but the demo, so it can still be fixed
 * or archived.
 */
export function agentOnBrand(
  scope: Pick<AgentScope, 'all_brands' | 'brand_ids'>,
  brand: { id: string; isDemo: boolean },
  known: ReadonlySet<string>,
): boolean {
  if (scope.all_brands) return !brand.isDemo;
  const ids = scope.brand_ids ?? [];
  if (ids.includes(brand.id)) return true;
  return !brand.isDemo && !ids.some((id) => known.has(id));
}

/** The acts on an existing agent (create and duplicate make a new one). */
export type AgentAct = Exclude<
  AgentAsk,
  | 'workspace'
  | 'monthCap'
  | 'fullAuto'
  | 'engines'
  | 'runWithChat'
  | 'goLive'
  | 'canCall'
  | 'operator'
>;

/** What only an Admin may do to a workspace agent while Settings › Chat keeps them to Admins. */
const ADMINS_ONLY_ACTS: readonly AgentAct[] = ['edit', 'activate', 'resume'];

/**
 * Whether a person may do `act` to an agent they can see (§K item 51, §G):
 * Admins anything; Managers their own agents, and Run now on any workspace
 * agent; Analysts and Agency partners nothing. While only Admins may keep
 * workspace agents, a Manager's own workspace agent can still be paused,
 * archived, restored, deleted and run, but not changed or turned on. Take
 * over is an Admin's alone. Null when they may.
 */
export function agentActDenial(
  act: AgentAct,
  viewer: AgentViewer,
  agent: AgentFacts | null,
  settings: AgentSettings,
): AgentDenial | null {
  // Take over is an Admin's, whoever owns the agent (§G item 34, §K item 51).
  if (act === 'takeOver') {
    return viewer.role === 'admin' ? null : forbidden(viewer.role, ['admin'], act);
  }
  if (!canWriteAgents(viewer.role)) return forbidden(viewer.role, ['admin', 'manager'], act);
  if (lacksAgents(viewer)) return noAgentsPermission(act);
  if (viewer.role === 'admin' || !agent || act === 'create' || act === 'duplicate') return null;
  if (act === 'run' && agent.visibility === 'workspace') return null;
  if (agent.ownerId !== viewer.userId) return forbidden(viewer.role, ['admin'], act);
  if (
    agent.visibility === 'workspace' &&
    settings.workspaceAgentsAdminsOnly &&
    ADMINS_ONLY_ACTS.includes(act)
  ) {
    return { denial: { code: 'policy_never' }, asked: act };
  }
  return null;
}

/**
 * Run with Chat on an Action Center action (CHAT-21 §F item 27): Chat works
 * the action's tasks, which are changes, so Admins and Managers only, as
 * Run agent. Null when they may.
 */
export function runWithChatDenial(viewer: AgentViewer): AgentDenial | null {
  if (!canWriteAgents(viewer.role))
    return forbidden(viewer.role, ['admin', 'manager'], 'runWithChat');
  return lacksAgents(viewer) ? noAgentsPermission('runWithChat') : null;
}

/** Making an agent visible to the workspace: refused for Managers while Admins keep it. */
export function visibilityDenial(
  visibility: AgentVisibility,
  viewer: AgentViewer,
  settings: AgentSettings,
): AgentDenial | null {
  if (visibility !== 'workspace' || viewer.role === 'admin') return null;
  return settings.workspaceAgentsAdminsOnly
    ? { denial: { code: 'policy_never' }, asked: 'workspace' }
    : null;
}

/** The monthly cap is an Admin's (CHAT-27 item 23). */
export function monthCapDenial(viewer: AgentViewer): AgentDenial | null {
  return viewer.role === 'admin' ? null : forbidden(viewer.role, ['admin'], 'monthCap');
}

// ─── What the plan allows ────────────────────────────────────────────────────

const rank = (id: PlanId) => PLAN_ORDER.indexOf(id);

/**
 * Full auto (§D item 19): Growth and up, paid; and on in Settings › Chat for
 * agents, and for people other than Admins. Null when the mode is fine.
 */
export function modeDenial(
  mode: ChatMode,
  plan: PlanFacts,
  settings: AgentSettings,
  role: TeamRole,
): AgentDenial | null {
  if (mode !== 'full_auto') return null;
  if (!plan.fullAuto) {
    return { denial: { code: 'plan_locked', needs: 'growth' }, asked: 'fullAuto' };
  }
  if (!settings.agentsFullAuto || (role !== 'admin' && !settings.fullAutoForMembers)) {
    return { denial: { code: 'policy_never' }, asked: 'fullAuto' };
  }
  return null;
}

/**
 * Can call (CHAT-27 phase 2, decision 4): an agent that runs other agents
 * is Growth and up, with Full auto's plan gate (CHAT-20 §7). Emptying the
 * list is always allowed.
 */
export function canCallDenial(canCall: readonly string[], plan: PlanFacts): AgentDenial | null {
  if (canCall.length === 0 || plan.fullAuto) return null;
  return { denial: { code: 'plan_locked', needs: 'growth' }, asked: 'canCall' };
}

/**
 * An AEO Operator (AEO Operator plan §4.5, decision 8): Growth and up, with
 * Can call's plan gate (the same as canCallDenial). In runChecks too, so a
 * downgrade pauses an Operator (plan) before its next run.
 */
export function operatorDenial(kind: AgentKind, plan: PlanFacts): AgentDenial | null {
  if (kind !== 'operator' || plan.fullAuto) return null;
  return { denial: { code: 'plan_locked', needs: 'growth' }, asked: 'operator' };
}

/** The lowest plan above the workspace's that tracks an engine; Enterprise for API models. */
function engineNeeds(plan: PlanFacts, engineId: string): PlanId | null {
  const isModel = ALL_MODELS.some((m) => m.id === engineId);
  const listOf = (limits: PlanFacts['limits']) =>
    isModel ? limits.allowedModels : limits.allowedScrapers;
  const allowed = listOf(plan.limits);
  if (!allowed || allowed.includes(engineId)) return null;
  for (const id of PLAN_ORDER) {
    const list = listOf(PLANS[id].limits);
    if (rank(id) > rank(plan.planId) && (!list || list.includes(engineId))) return id;
  }
  // API models (Claude) are tracked on Enterprise, set per contract.
  return 'enterprise';
}

/**
 * Engines in scope are the plan's engines (§D item 19): a scope or Signal
 * filter naming one the plan doesn't track is refused with the plan that does.
 */
export function enginesDenial(plan: PlanFacts, engines: readonly string[]): AgentDenial | null {
  if (plan.selfHosted) return null;
  let needs: PlanId | null = null;
  for (const id of engines) {
    const lock = engineNeeds(plan, id);
    if (lock && (!needs || rank(lock) > rank(needs))) needs = lock;
  }
  return needs ? { denial: { code: 'plan_locked', needs }, asked: 'engines' } : null;
}

/** Every engine a version and its triggers name. */
export function enginesNamed(
  scope: AgentScope,
  triggers: readonly AgentTriggerInput[] = [],
): string[] {
  const named = new Set(scope.engines ?? []);
  for (const trigger of triggers) {
    if (trigger.kind === 'signal') {
      for (const id of trigger.config.entity_filter?.engines ?? []) named.add(id);
    }
  }
  return [...named];
}

/** How many agents a plan keeps on, and runs at once (§M item 57). */
export interface AgentPlanLimits {
  /** Active agents at once; null: no cap (self-hosted). */
  activeAgents: number | null;
  /** Agent runs working at once in the workspace; more wait as Queued (§M item 59). */
  runsAtOnce: number;
  /** Event-triggered runs per agent a day (the trigger runner's, W2-16). */
  eventRunsPerDay: number;
}

const AGENT_LIMITS: Record<'trial' | 'starter' | 'growth' | 'enterprise', AgentPlanLimits> = {
  trial: { activeAgents: 1, runsAtOnce: 1, eventRunsPerDay: 2 },
  starter: { activeAgents: 5, runsAtOnce: 2, eventRunsPerDay: 6 },
  growth: { activeAgents: 25, runsAtOnce: 5, eventRunsPerDay: 6 },
  enterprise: { activeAgents: 100, runsAtOnce: 10, eventRunsPerDay: 12 },
};

/**
 * The workspace's agent limits (§M item 57, approved as written, DECISIONS
 * N.4): the trial's in the trial, whatever its plan; Enterprise's active
 * agents from the contract (plan_overrides.maxActiveAgents), 100 without
 * one. Self-hosted has no plan: no cap on agents, Enterprise's runs at once.
 */
export function agentPlanLimits(plan: PlanFacts): AgentPlanLimits {
  if (plan.selfHosted) return { ...AGENT_LIMITS.enterprise, activeAgents: null };
  if (plan.isTrial) return AGENT_LIMITS.trial;
  // An agency contract plan (00618) has Growth's.
  const planId = capsPlanId(plan);
  if (planId === 'enterprise') {
    const contract = (plan.limits as { maxActiveAgents?: unknown }).maxActiveAgents;
    return {
      ...AGENT_LIMITS.enterprise,
      activeAgents:
        typeof contract === 'number' && Number.isInteger(contract) && contract > 0
          ? contract
          : AGENT_LIMITS.enterprise.activeAgents,
    };
  }
  return planId === 'growth' ? AGENT_LIMITS.growth : AGENT_LIMITS.starter;
}

// ─── The AEO Operator (AEO Operator plan §4.2, §4.5; 00545) ─────────────────

/** What an agent is (chat_agents.kind): an agent, or an AEO Operator, which runs agents. */
export type AgentKind = 'agent' | 'operator';

/** Whether a version's skills make an AEO Operator: /operator, its only skill. */
export const isOperatorSkills = (skills: readonly string[]) =>
  skills.length === 1 && skills[0] === OPERATOR_SKILL;

/** An agent's kind by its skills, set when it is made and never changed (00545's trigger). */
export const agentKindOf = (skills: readonly string[]): AgentKind =>
  isOperatorSkills(skills) ? 'operator' : 'agent';

/** An Operator's settings as chat_agent_versions.operator_json keeps them (snake_case). */
export interface OperatorJson {
  allowed: string[] | null;
  include_workspace: boolean;
  max_runs: number;
  ask_first: true;
}

/** The settings as stored, from what the API took. */
export function operatorJsonOf(input: OperatorSettingsInput): OperatorJson {
  return {
    allowed: input.allowed,
    include_workspace: input.includeWorkspace,
    max_runs: input.maxRuns,
    ask_first: true,
  };
}

/**
 * Stored settings read back defensively (operator/defaults.ts bounds them):
 * what doesn't read is the default; Ask first is always on.
 */
export function operatorJsonFromRow(json: unknown): OperatorJson {
  const raw = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  const allowed = Array.isArray(raw.allowed)
    ? raw.allowed.filter((id): id is string => typeof id === 'string').slice(0, 50)
    : null;
  return {
    allowed,
    include_workspace: raw.include_workspace === true,
    max_runs: operatorSettingsOf({
      maxRuns: typeof raw.max_runs === 'number' ? raw.max_runs : undefined,
    }).maxRuns,
    ask_first: true,
  };
}

/**
 * The planner's settings for an Operator's day (operator/plan.ts): its
 * daily budget (max_run_share), its stored settings and the zone its day is
 * counted in, bounded as the planner bounds them.
 */
export function operatorPlanSettings(
  json: OperatorJson | null | undefined,
  dailyBudget: number,
  timeZone: string,
): OperatorSettings {
  const stored = json ?? operatorJsonFromRow(null);
  return operatorSettingsOf({
    dailyBudget,
    maxRuns: stored.max_runs,
    allowed: stored.allowed,
    includeWorkspace: stored.include_workspace,
    timeZone,
  });
}

/**
 * What an Operator's definition gets wrong (decisions 1, 13), as its
 * refusal's code; null when it is fine:
 *   - operator_skills: /operator beside other skills, or an Operator's
 *     settings on an agent that isn't one;
 *   - operator_kind: a change that would make an agent an Operator, or an
 *     Operator an agent (its kind is set when it is made);
 *   - operator_scope: not exactly one brand;
 *   - operator_visibility: shared with the workspace (private only in v1);
 *   - operator_budget: a daily budget outside 1–10%;
 *   - operator_can_call: Can call set (an Operator runs agents by its plan).
 */
export type OperatorProblem =
  | 'operator_skills'
  | 'operator_kind'
  | 'operator_scope'
  | 'operator_visibility'
  | 'operator_budget'
  | 'operator_can_call';

export function operatorProblem(agent: {
  kind: AgentKind;
  skills: readonly string[];
  scope: AgentScope;
  visibility: AgentVisibility;
  maxRunShare: number;
  canCall: readonly string[];
  /** Operator settings were given (operator_json). */
  settings: boolean;
}): OperatorProblem | null {
  const named = agent.skills.includes(OPERATOR_SKILL);
  if (agent.kind === 'agent') {
    if (named) return isOperatorSkills(agent.skills) ? 'operator_kind' : 'operator_skills';
    return agent.settings ? 'operator_skills' : null;
  }
  if (!isOperatorSkills(agent.skills)) return named ? 'operator_skills' : 'operator_kind';
  if (agent.scope.all_brands === true || (agent.scope.brand_ids ?? []).length !== 1) {
    return 'operator_scope';
  }
  if (agent.visibility !== 'private') return 'operator_visibility';
  if (
    agent.maxRunShare < OPERATOR_DAILY_BUDGET_MIN - 1e-9 ||
    agent.maxRunShare > OPERATOR_DAILY_BUDGET_MAX + 1e-9
  ) {
    return 'operator_budget';
  }
  if (agent.canCall.length > 0) return 'operator_can_call';
  return null;
}

/** The one brand an Operator works on (its scope's), or null for a scope that isn't one brand. */
export function operatorBrandOf(scope: AgentScope): string | null {
  const ids = scope.brand_ids ?? [];
  return scope.all_brands !== true && ids.length === 1 ? ids[0] : null;
}
