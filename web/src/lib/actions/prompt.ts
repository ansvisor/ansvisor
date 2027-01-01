'use server';

import { z } from 'zod';
import { normalizeTags, planBulkTagChange } from '../prompt-tags';
import { putInTrash, TrashTooLong } from '@/lib/trash';
import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';
import { parseUnsteadyPrompts, type UnsteadyPrompts } from '@/lib/unsteady-prompts';
import type { PromptSet, Prompt, AIPlatform, PromptVolume } from '@/types';
import { ORG_PLAN_COLUMNS, getOrgPlan, planFromOrgRow } from '@/lib/guards/plan-guard';
import { promptPlatformsAllowed } from '@/lib/guards/plan-row';
import { freeSlots, stillWaiting } from '@/lib/prompt-slots';
import { planBulkPlatformChange } from '@/lib/prompt-platform-change';
import { slotPlatform } from '@/config/tracking-slots';
import { platformLabel } from '@/config/platform-labels';
import { dbClient } from '@/lib/supabase/scoped';
import { readAllRpcRows } from '@/lib/supabase/rpc-pages';
import { effectivePlanForBrand } from '@/lib/demo/demo-brand';
import {
  activationDelta,
  getOrgLocationUsage,
  getOrgSlotUsage,
  locationLimitMessage,
  placeNewPrompt,
  planBulkLocationChange,
  promptLocationCount,
  promptsThatFit,
  waitingPromptColumns,
} from '@/lib/prompt-locations';
import { brandPromptRoom } from '@/lib/pitch-usage';
import { DEFAULT_PROMPT_RANGE_DAYS, PROMPT_SCRAPERS } from '@/config/prompt-options';
import { PROMPT_DELETE_BATCH } from '@/lib/prompt-bulk-actions';
import { isValidLocation } from '@/lib/region';
import { effectiveMaxDailyRuns, isDailyRuns } from '@/lib/daily-runs';
import {
  DEFAULT_WEEKLY_DAY,
  isWeeklyDay,
  toWeeklyTrackingOverride,
  weeklyTrackingAllowed,
  type WeeklyTrackingOverride,
} from '@/lib/weekly-tracking';
import { createLimiter } from '@/lib/limiter';
import {
  MATRIX_READS_AT_ONCE,
  MATRIX_REGIONS,
  type PromptLocationCell,
} from '@/lib/prompt-location-matrix';
import type { PlanId } from '@/config/plans';
import { getPromptVolumes, type VolumeQuota } from '@/lib/actions/volumes';
import { getPromptTableViews, type PromptTableViews } from '@/lib/actions/prompt-table-views';
import { readBrandImprovingActions } from '@/lib/improving-actions';
import type { ImprovingAction } from '@/lib/improve-outcome';
import { readUnansweredPromptIds } from '@/lib/prompts-without-answers';
import {
  analyzeNewPrompts,
  getPromptVisibilitySummaries,
  type PromptVisibilitySummary,
} from '@/lib/actions/tracking';
import { POSITION_PLATFORMS, platformAccess } from '@/lib/prompt-positions';
import { citationPositionsByPrompt, type CitationPositionSummary } from '@/lib/citation-position';
import { readCitationPositions } from '@/lib/citation-position-read';
import {
  buildPositionCell,
  previousWindow,
  type PlatformPositionRow,
  type PromptPositionCell,
} from '@/lib/prompt-position-summary';
import type { PlatformFigureRows } from '@/lib/prompt-platform-filter';
import {
  LIVE_SUMMARY_PROMPTS,
  positionRowsFromSummaries,
  promptsAddedSince,
  visibilityFigures,
  visibilityRowsFromSummaries,
  previousScoresFromSummaries,
  withPreviousScores,
  type PromptSummaryRow,
  type StoredPromptSummaries,
  type StoredPromptSummaryColumns,
} from '@/lib/prompt-summaries';
import { rowsFromColumns, type ColumnRows } from '@/lib/column-rows';
import { accountTrialOf } from '@/lib/account-trial';
import { TRIAL_RIGHT, trialPromptRoom } from '@/lib/account-trial-room';
import { assertWritable } from '@/lib/subscription-guard';
import {
  CHANGED_PROMPT,
  logChangedPrompts,
  logPromptChange,
  type ChangedPromptRow,
} from '@/lib/activity-log/prompts';
import { recordPromptChange, sessionActorId } from '@/lib/activity-log/record';
import { cleanPickedEngines, type PickedPromptEngines } from '@/lib/prompt-engines';
import { isManager } from '@/lib/session-role';
import { pausePromptsWith, type PauseBrandPromptsResult } from '@/lib/prompt-pause';
import { NO_TOPICS, NO_TOPICS_MESSAGE, brandHasTopics } from '@/lib/topics-required';
import {
  addTopicPromptsWith,
  filterByPlan,
  getBrandContext,
  importPromptRowsWith,
  settleOrgSlots,
  stripShoppingWhenDisabled,
  type AddTopicPromptsResult,
  type ImportPromptRow,
} from '@/lib/prompt-writes';
import { captureForSessionUser } from '@/lib/posthog-server';
import {
  validPromptSourceData,
  writeWithoutRefused,
  type PromptSourceData,
} from '@/lib/prompt-suggestion-source';
import { parseFunnelStage, type FunnelStage } from '@/lib/funnel-stages';
import { normalizeTargetUrl } from '@/lib/target-url';
import { askNewPromptVolumes } from '@/lib/new-prompt-volumes';
import type { TablesInsert } from '@/types/supabase';
import {
  importOrigin,
  pagePromptOrigin,
  validPromptOrigin,
  type ImportOrigin,
  type PromptOrigin,
} from '@/lib/prompt-origin';

// ─── Row Mappers ──────────────────────────────────────────────────────────────

function mapPromptRow(row: Record<string, unknown>): Prompt {
  return {
    id: row.id as string,
    promptSetId: row.prompt_set_id as string,
    text: row.text as string,
    category: (row.category as string | null) ?? undefined,
    topicId: (row.topic_id as string | null) ?? undefined,
    platforms: ((row.platforms as string[]) ?? []) as AIPlatform[],
    regions: (row.regions as string[]) ?? [],
    models: (row.models as string[]) ?? [],
    tags: normalizeTags((row.tags as string[]) ?? []),
    isActive: row.is_active as boolean,
    workStatus: (row.work_status as Prompt['workStatus']) ?? null,
    // The embed's rows, or the counts brand_prompts_columns gives (00716).
    targetUrlCount: Array.isArray(row.prompt_target_urls)
      ? row.prompt_target_urls.length
      : Number(row.target_urls ?? 0),
    citedUrlCount: Array.isArray(row.prompt_target_urls)
      ? (row.prompt_target_urls as { cited_count: number }[]).filter((t) => t.cited_count > 0)
          .length
      : Number(row.cited_urls ?? 0),
    createdAt: row.created_at as string,
    // Only a prompt waiting for a spot (00535) carries it.
    ...(row.waiting_since ? { waitingSince: row.waiting_since as string } : {}),
    // Only one written for a stage (00610) carries it; none before 00610.
    ...stageField(row.funnel_stage),
    // Only one asked more than once a day (00638) carries it.
    ...(typeof row.daily_runs === 'number' && row.daily_runs > 1
      ? { dailyRuns: row.daily_runs }
      : {}),
    // Only a weekly one (00659) carries its frequency and day.
    ...(row.tracking_frequency === 'weekly'
      ? {
          trackingFrequency: 'weekly' as const,
          weeklyDay: isWeeklyDay(row.weekly_day) ? row.weekly_day : DEFAULT_WEEKLY_DAY,
        }
      : {}),
  };
}

/** A prompt's funnel stage, when its row names a known one. */
function stageField(value: unknown): { funnelStage?: FunnelStage } {
  const stage = parseFunnelStage(typeof value === 'string' ? value : null);
  return stage ? { funnelStage: stage } : {};
}

function mapPromptSetRow(
  set: Record<string, unknown>,
  prompts: Record<string, unknown>[],
): PromptSet {
  return {
    id: set.id as string,
    brandId: set.brand_id as string,
    name: set.name as string,
    prompts: prompts.map(mapPromptRow),
    createdAt: set.created_at as string,
    updatedAt: set.updated_at as string,
  };
}

async function resolveTopicId(
  supabase: Awaited<ReturnType<typeof createClient>>,
  brandId: string,
  category: string | null | undefined,
): Promise<string | null> {
  if (!category) return null;
  const { data } = await supabase
    .from('topics')
    .select('id')
    .eq('brand_id', brandId)
    .eq('name', category)
    .limit(1)
    .maybeSingle();
  return (data?.id as string) ?? null;
}

// ─── Actions ──────────────────────────────────────────────────────────────────

/**
 * A refusal's stable code (UX-17): the English `error` stays for the API,
 * and the client says it in the person's language by this code
 * (lib/server-error.ts serverErrorKey), with `values` filling its words.
 */
export type PromptErrorCode =
  | 'no_platform'
  | 'no_location'
  | 'unknown_location'
  | 'not_found'
  | 'no_prompt'
  | 'no_tag'
  | 'prompts_unavailable'
  | 'text_required'
  | 'limit_check_failed'
  | 'too_many_prompts'
  // More runs a day than the workspace may have (00638).
  | 'daily_runs_not_allowed'
  // Weekly tracking on a workspace without it (00659).
  | 'weekly_not_allowed'
  // A trial's right that is used up (lib/account-trial.ts).
  | 'trial_right';

/** The figures and names a refusal's words carry. */
export type PromptErrorValues = Record<string, string | number>;

/** One prompt as brand_prompts_columns gives it (00716). */
type RosterRow = Record<string, unknown> & { target_urls: number; cited_urls: number };

/**
 * Every prompt of a brand, oldest first, in one read (00716). Null on a
 * database before it, and for a brand the caller can't read: the prompts are
 * then read a page at a time, through row-level security.
 */
async function readRoster(
  supabase: Awaited<ReturnType<typeof createClient>>,
  brandId: string,
): Promise<RosterRow[] | null> {
  const { data, error } = await supabase.rpc('brand_prompts_columns', { p_brand_id: brandId });
  if (error && error.code !== 'PGRST202') throw new Error(error.message);
  return error || !data
    ? null
    : rowsFromColumns<RosterRow>(data as unknown as ColumnRows<RosterRow>);
}

/**
 * A brand's prompt sets with every prompt in them. The prompts are read on
 * their own, in one read of a value per column (readRoster), else a page at
 * a time: embedded in the sets' read, PostgREST cut a
 * set at 1000 prompts without an error, and accepted suggestions all go to
 * the brand's first set, so a large brand's newer prompts never reached the
 * table (they couldn't be found, edited, paused or deleted there).
 */
export async function getPromptSets(brandId: string): Promise<PromptSet[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('prompt_sets')
    .select('*')
    .eq('brand_id', brandId)
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);
  const sets = (data ?? []) as Record<string, unknown>[];
  if (sets.length === 0) return [];

  const prompts =
    (await readRoster(supabase, brandId)) ??
    (await readAllRpcRows<Record<string, unknown>>((from, to) =>
      supabase
        .from('prompts')
        .select('*, prompt_target_urls(cited_count)')
        .in(
          'prompt_set_id',
          sets.map((ps) => ps.id as string),
        )
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
    ));
  const bySet = new Map<string, Record<string, unknown>[]>();
  for (const row of prompts) {
    const setId = row.prompt_set_id as string;
    const list = bySet.get(setId);
    if (list) list.push(row);
    else bySet.set(setId, [row]);
  }

  return sets.map((ps) => mapPromptSetRow(ps, bySet.get(ps.id as string) ?? []));
}

/** A prompt's funnel_stage column, when it was written for a known stage (00610). */
function stageColumn(value: string | null | undefined): { funnel_stage?: FunnelStage } {
  const stage = parseFunnelStage(value);
  return stage ? { funnel_stage: stage } : {};
}

interface SavePromptSetInput {
  brandId: string;
  name: string;
  prompts: {
    text: string;
    category?: string;
    platforms: string[];
    models?: string[];
    isActive?: boolean;
    /** The funnel stage it was written for, in setup (prompts.funnel_stage, 00610). */
    funnelStage?: FunnelStage | null;
    /** Countries and tags from another tool's file (#3841); none: the brand's location. */
    regions?: string[];
    tags?: string[];
    /** Where it was added from (prompts.added_from, 00751); checked before it is written. */
    addedFrom?: PromptOrigin | null;
  }[];
}

export type SavePromptSetResult =
  | {
      promptSet: PromptSet;
      /** How many were saved waiting for a spot; absent when none. */
      waiting?: number;
    }
  | { error: string; code?: 'plan_limit' | PromptErrorCode; values?: PromptErrorValues };

/**
 * How many tracked locations a brand's save may total before hitting the
 * org's plan cap (#691: quota counts prompt × location, not prompt rows —
 * though the wizards only create single-location prompts, so for them one
 * prompt still costs one). `used` counts locations on the org's OTHER brands
 * only — savePromptSet replaces this brand's own set, so its current prompts
 * don't count against a re-save. Lets the setup wizards gate the review step
 * inline (counter + disabled Continue) instead of failing the save after the
 * fact.
 */
export async function getPromptCapacity(
  brandId: string,
): Promise<{ maxPrompts: number; used: number }> {
  const supabase = await createClient();
  const { organizationId: orgId } = await getBrandContext(supabase, brandId);
  // A pitch project (00677) counts its own allowance, not the plan's.
  const { plan, usage } = await brandPromptRoom(supabase, await getOrgPlan(orgId), orgId, brandId);
  return {
    maxPrompts: plan.limits.maxPrompts,
    used: usage.total - (usage.byBrand.get(brandId) ?? 0),
  };
}

/**
 * User-facing failures (plan limit, empty platform selection, DB errors) come
 * back as a VALUE: production masks every error thrown from a server action,
 * so a thrown PlanLimitError would reach users as the meaningless digest
 * message (#427).
 */
export async function savePromptSet(input: SavePromptSetInput): Promise<SavePromptSetResult> {
  await assertWritable({ onboarding: true, brandId: input.brandId });
  const supabase = await createClient();

  const { organizationId: orgId, region: brandRegion } = await getBrandContext(
    supabase,
    input.brandId,
  );
  const orgPlan = await getOrgPlan(orgId);
  // Saving a set replaces the brand's prompts: never in a trial given by hand,
  // whose brand came with its study.
  if (accountTrialOf(orgPlan.limits)) {
    return { error: "A trial's prompts can't be replaced.", code: TRIAL_RIGHT };
  }
  // A pitch project (00677) is measured against its own allowance instead.
  const { plan, usage } = await brandPromptRoom(supabase, orgPlan, orgId, input.brandId);

  // Count existing active locations for this org, excluding this brand's own
  // (its whole set is replaced below, so a re-save doesn't compete with
  // itself). A prompt saved here targets the brand's region, or the
  // countries another tool's file gave it, one location each; paused ones
  // take no room (00128). The cap is inclusive: landing exactly
  // on maxPrompts is allowed (onboarding generates 5 per topic, so hitting
  // the cap there is a normal, recoverable state).
  const otherLocations = usage.total - (usage.byBrand.get(input.brandId) ?? 0);
  const regionsOf = (p: SavePromptSetInput['prompts'][number]) => {
    const own = [...new Set((p.regions ?? []).map((code) => code.trim().toUpperCase()))];
    const valid = own.filter(isValidLocation);
    return valid.length > 0 ? valid : [brandRegion];
  };
  const costs = input.prompts.filter((p) => p.isActive ?? true).map((p) => regionsOf(p).length);
  const adding = costs.length;
  const limitError = locationLimitMessage(
    plan,
    otherLocations,
    costs.reduce((sum, cost) => sum + cost, 0),
  );
  // The active prompts past the limit are saved waiting for a spot, in the
  // order given, instead of the whole save being refused.
  const fitting = limitError ? promptsThatFit(plan, otherLocations, costs) : adding;

  // Delete existing prompt sets for this brand to avoid duplicates
  // (e.g. user navigated back during onboarding and re-submitted)
  const { data: existing } = await supabase
    .from('prompt_sets')
    .select('id')
    .eq('brand_id', input.brandId);

  if (existing && existing.length > 0) {
    const existingIds = existing.map((ps) => ps.id);
    await supabase.from('prompts').delete().in('prompt_set_id', existingIds);
    await supabase.from('prompt_sets').delete().eq('brand_id', input.brandId);
  }

  // Insert the prompt set
  const { data: set, error: setError } = await supabase
    .from('prompt_sets')
    .insert({
      brand_id: input.brandId,
      name: input.name,
    })
    .select()
    .single();

  if (setError || !set) {
    return { error: setError?.message ?? 'Failed to create prompt set' };
  }

  // Insert prompts
  let insertedPrompts: Record<string, unknown>[] = [];

  if (input.prompts.length > 0) {
    const { data: brandRow } = await supabase
      .from('brands')
      .select('shopping_mode_enabled')
      .eq('id', input.brandId)
      .single();
    const shoppingEnabled = !!brandRow?.shopping_mode_enabled;

    const categories = [
      ...new Set(input.prompts.map((p) => p.category).filter(Boolean)),
    ] as string[];
    const topicIdMap = new Map<string, string>();
    await Promise.all(
      categories.map(async (cat) => {
        const tid = await resolveTopicId(supabase, input.brandId, cat);
        if (tid) topicIdMap.set(cat, tid);
      }),
    );

    const rows: TablesInsert<'prompts'>[] = [];
    /** Each row's funnel stage (00610) and source (00751), by place. */
    const extras: { stage: FunnelStage | null | undefined; origin: PromptOrigin | null }[] = [];
    let activeSeen = 0;
    const anyTags = input.prompts.some((p) => p.tags?.length);
    for (const p of input.prompts) {
      const active = p.isActive ?? true;
      const waits = active && activeSeen++ >= fitting;
      const filtered = filterByPlan(plan, p.platforms, p.models ?? []);
      const platforms = stripShoppingWhenDisabled(filtered.platforms, shoppingEnabled);
      if (platforms.length === 0 && filtered.models.length === 0) {
        return {
          error: 'At least one platform or model must be selected for each prompt.',
          code: 'no_platform',
        };
      }
      rows.push({
        prompt_set_id: set.id,
        text: p.text,
        category: p.category || null,
        topic_id: (p.category && topicIdMap.get(p.category)) || null,
        platforms,
        regions: regionsOf(p),
        models: filtered.models,
        // On every row or none: a bulk insert writes null where a row lacks a column.
        ...(anyTags ? { tags: normalizeTags(p.tags ?? []) } : {}),
        ...(waits ? waitingPromptColumns() : { is_active: active }),
      });
      extras.push({ stage: p.funnelStage, origin: validPromptOrigin(p.addedFrom) });
    }

    // Before 00610 the stages aren't kept, before 00751 the sources; the
    // prompts are saved anyway.
    const { data: prompts, error: promptError } = await writeWithoutRefused(
      ['funnel_stage', 'added_from'],
      (kept) =>
        supabase
          .from('prompts')
          .insert(
            rows.map((row, i) => ({
              ...row,
              ...(kept.has('funnel_stage') ? stageColumn(extras[i].stage) : {}),
              ...(kept.has('added_from') && extras[i].origin
                ? { added_from: { ...extras[i].origin } }
                : {}),
            })),
          )
          .select(),
    );

    if (promptError) return { error: promptError.message };
    insertedPrompts = (prompts as Record<string, unknown>[]) ?? [];
  }

  revalidatePath('/dashboard/brands');

  // The core-loop funnel's second step: one event per save, with how many.
  if (insertedPrompts.length > 0) {
    await captureForSessionUser(supabase, 'prompt_tracked', {
      brand_id: input.brandId,
      count: insertedPrompts.length,
      source: 'prompt_set',
    });
    // Their keyword analysis (funnel stage, Demand) within minutes.
    await askNewPromptVolumes(input.brandId);
  }

  await settleOrgSlots(orgId, plan);
  const promptSet = mapPromptSetRow(set as Record<string, unknown>, insertedPrompts);
  const waiting = adding - fitting;
  return waiting > 0 ? { promptSet, waiting } : { promptSet };
}

export async function updatePrompt(
  id: string,
  updates: {
    text?: string;
    category?: string;
    platforms?: string[];
    models?: string[];
    tags?: string[];
  },
): Promise<Prompt> {
  await assertWritable();
  const supabase = await createClient();

  const payload: Record<string, unknown> = {};
  if (updates.text !== undefined) payload.text = updates.text;
  if (updates.category !== undefined) payload.category = updates.category || null;
  if (updates.tags !== undefined) payload.tags = normalizeTags(updates.tags);

  // Both the category and the platform/model branch need context from the
  // prompt's row (its brand, org and shopping pref) — one fetch serves them.
  let ctx: {
    brandId: string;
    organizationId: string;
    shoppingEnabled: boolean | null;
    platforms: string[];
    waiting: string[];
    regions: string[];
    dailyRuns: number;
    frequency: string;
    active: boolean;
  } | null = null;
  if (
    updates.category !== undefined ||
    updates.platforms !== undefined ||
    updates.models !== undefined
  ) {
    const { data: promptRow } = await supabase
      .from('prompts')
      .select(
        'platforms, waiting_platforms, regions, daily_runs, tracking_frequency, is_active, prompt_sets!inner(brand_id, brands!inner(organization_id, shopping_mode_enabled))',
      )
      .eq('id', id)
      .single();
    const set = promptRow?.prompt_sets as unknown as {
      brand_id: string;
      brands: { organization_id: string; shopping_mode_enabled: boolean | null };
    } | null;
    if (!set?.brands?.organization_id) throw new Error('Prompt not found');
    ctx = {
      brandId: set.brand_id,
      organizationId: set.brands.organization_id,
      shoppingEnabled: set.brands.shopping_mode_enabled,
      platforms: (promptRow?.platforms as string[] | null) ?? [],
      waiting: (promptRow?.waiting_platforms as string[] | null) ?? [],
      regions: (promptRow?.regions as string[] | null) ?? [],
      dailyRuns: (promptRow?.daily_runs as number | null) ?? 1,
      frequency: (promptRow?.tracking_frequency as string | null) ?? 'daily',
      active: Boolean(promptRow?.is_active),
    };
  }

  if (updates.category !== undefined && ctx) {
    payload.topic_id = await resolveTopicId(supabase, ctx.brandId, updates.category);
  }

  if ((updates.platforms !== undefined || updates.models !== undefined) && ctx) {
    const plan = await getOrgPlan(ctx.organizationId);
    const filtered = filterByPlan(plan, updates.platforms ?? [], updates.models ?? []);
    const platforms = stripShoppingWhenDisabled(filtered.platforms, ctx.shoppingEnabled);
    if (platforms.length === 0 && filtered.models.length === 0) {
      throw new Error('At least one platform or model must be selected.');
    }
    if (updates.platforms !== undefined) {
      // A platform added past its tracking slots is refused (00564); one
      // that waited and is picked again runs, so it leaves the waiting list.
      if (plan.slots && ctx.active) {
        const added = platforms.filter((p) => slotPlatform(p) && !ctx!.platforms.includes(p));
        if (added.length) {
          const used = await getOrgSlotUsage(supabase, ctx.organizationId);
          const need = promptLocationCount(ctx.regions, ctx.dailyRuns, ctx.frequency);
          const full = added.find((p) => freeSlots(plan.slots!, used, p) < need);
          if (full) {
            throw new Error(
              `${platformLabel(full)} has no free slots. Add slots in Settings › Billing, or remove ${platformLabel(full)} from another prompt.`,
            );
          }
        }
      }
      payload.platforms = platforms;
      payload.waiting_platforms = stillWaiting(ctx.waiting, platforms);
    }
    if (updates.models !== undefined) payload.models = filtered.models;
  }

  const { data, error } = await supabase
    .from('prompts')
    .update(payload)
    .eq('id', id)
    .select()
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? 'Failed to update prompt');
  }

  return mapPromptRow(data as Record<string, unknown>);
}

export type UpdatePromptLocationsResult =
  | { prompt: Prompt }
  | {
      error: string;
      code?: 'plan_limit' | PromptErrorCode;
      limit?: 'locations';
      values?: PromptErrorValues;
    };

/**
 * Retarget a prompt's tracking locations (#691).
 *
 * Its own action rather than a field on `updatePrompt` because locations meter
 * against the plan (as does resuming, see setPromptActive), so this edit can
 * be REFUSED — and a refusal has to reach the user as a value: every
 * error thrown from a server action reaches production as a meaningless
 * digest string (#427).
 *
 * The guard measures the DELTA, not the total: an edit that grows the list
 * from one location to three costs exactly what adding two more
 * single-location prompts would, and fails the same way with the same
 * message. Re-saving an unchanged list at the cap succeeds, and removing
 * locations frees capacity immediately — including for an org left over its
 * limit by a plan downgrade.
 */
export async function updatePromptLocations(
  id: string,
  regionsInput: string[],
): Promise<UpdatePromptLocationsResult> {
  await assertWritable();
  const supabase = await createClient();

  const regions = [...new Set(regionsInput.map((r) => r.trim().toUpperCase()))];
  if (regions.length === 0) {
    return { error: 'Select at least one location.', code: 'no_location' };
  }
  const unknown = regions.filter((r) => !isValidLocation(r));
  if (unknown.length > 0) {
    return {
      error: `Unknown location code${unknown.length === 1 ? '' : 's'}: ${unknown.join(', ')}`,
      code: 'unknown_location',
      values: { codes: unknown.join(', '), count: unknown.length },
    };
  }

  const { data: promptRow } = await supabase
    .from('prompts')
    .select(
      'regions, daily_runs, tracking_frequency, is_active, prompt_sets!inner(brands!inner(organization_id))',
    )
    .eq('id', id)
    .single();
  const orgId = (
    promptRow?.prompt_sets as unknown as { brands: { organization_id: string } } | null
  )?.brands?.organization_id;
  if (!orgId) return { error: 'Prompt not found', code: 'not_found' };

  // A paused prompt takes no room; its locations are counted when resumed.
  // Each location counts once a run (00638), a weekly one a fifth (00659).
  const runs = (promptRow?.daily_runs as number | null) ?? 1;
  const frequency = promptRow?.tracking_frequency as string | null;
  const delta =
    promptLocationCount(regions, runs, frequency) -
    promptLocationCount(promptRow?.regions as string[] | null, runs, frequency);
  if (delta > 0 && promptRow?.is_active !== false) {
    const plan = await getOrgPlan(orgId);
    const usage = await getOrgLocationUsage(supabase, orgId);
    const limitError = locationLimitMessage(plan, usage.total, delta);
    if (limitError) return { error: limitError, code: 'plan_limit', limit: 'locations' };
  }

  const { data, error } = await supabase
    .from('prompts')
    .update({ regions })
    .eq('id', id)
    .select()
    .single();

  if (error || !data) {
    return { error: error?.message ?? 'Failed to update locations' };
  }

  await settleOrgSlots(orgId);
  revalidatePath('/dashboard/brands');
  return { prompt: mapPromptRow(data as Record<string, unknown>) };
}

/**
 * PostgREST takes an `.in()` list in the query string, so a selection of a few
 * hundred prompts would overrun the request line long before the row cap
 * mattered — 100 UUIDs is already ~3.7KB (#427's lesson, same constant as the
 * fan-out roster read). The write itself goes out as a POST body and needs no
 * chunking.
 */
const BULK_LOCATION_READ_CHUNK = 100;

export interface BulkLocationSummary {
  /** Prompts whose locations moved. */
  updated: number;
  /** Already had every added location, or none of the removed ones. */
  unchanged: number;
  /** Skipped: the removal would have left them with no location at all. */
  blocked: number;
  /** Locations the batch added (negative when it freed some). */
  delta: number;
}

export type BulkUpdatePromptLocationsResult =
  | BulkLocationSummary
  | {
      error: string;
      code?: 'plan_limit' | PromptErrorCode;
      limit?: 'locations';
      values?: PromptErrorValues;
    };

/**
 * Add or remove one or more tracking locations across a selection of prompts
 * (#691).
 *
 * Add/remove rather than "set every selected prompt to this list": a selection
 * can hold prompts targeting different places, and assigning one list to all of
 * them would erase that targeting without saying so.
 *
 * The plan cap is measured once, for the whole batch, and the write goes out as
 * a single statement (`apply_prompt_locations`, 00074). Looping the
 * single-prompt action instead would check the cap once per prompt and could
 * stop half-way through, leaving a partly-retargeted selection and a bill for
 * whatever landed before the limit bit.
 *
 * Current locations are re-read here rather than taken from the caller: the
 * quota arithmetic must not rest on numbers the client supplied.
 */
export async function bulkUpdatePromptLocations(
  promptIds: string[],
  action: 'add' | 'remove',
  locationsInput: string[],
): Promise<BulkUpdatePromptLocationsResult> {
  await assertWritable();
  const supabase = await createClient();

  const ids = [...new Set(promptIds)].filter(Boolean);
  if (ids.length === 0) return { error: 'Select at least one prompt.', code: 'no_prompt' };

  const locations = [...new Set(locationsInput.map((r) => r.trim().toUpperCase()))].filter(Boolean);
  if (locations.length === 0)
    return { error: 'Select at least one location.', code: 'no_location' };
  // Only a location being added must be one the product can track: stopping
  // takes off whatever the prompts hold, a code no list names any more too.
  const unknown = action === 'add' ? locations.filter((r) => !isValidLocation(r)) : [];
  if (unknown.length > 0) {
    return {
      error: `Unknown location code${unknown.length === 1 ? '' : 's'}: ${unknown.join(', ')}`,
      code: 'unknown_location',
      values: { codes: unknown.join(', '), count: unknown.length },
    };
  }

  const rows: {
    id: string;
    regions: string[];
    dailyRuns: number;
    trackingFrequency: string;
    isActive: boolean;
    organizationId: string;
  }[] = [];
  for (let i = 0; i < ids.length; i += BULK_LOCATION_READ_CHUNK) {
    const { data, error } = await supabase
      .from('prompts')
      .select(
        'id, regions, daily_runs, tracking_frequency, is_active, prompt_sets!inner(brands!inner(organization_id))',
      )
      .in('id', ids.slice(i, i + BULK_LOCATION_READ_CHUNK));
    if (error) return { error: error.message };
    for (const row of data ?? []) {
      const orgId = (row.prompt_sets as unknown as { brands: { organization_id: string } } | null)
        ?.brands?.organization_id;
      if (!orgId) continue;
      rows.push({
        id: row.id as string,
        regions: (row.regions as string[] | null) ?? [],
        dailyRuns: (row.daily_runs as number | null) ?? 1,
        trackingFrequency: (row.tracking_frequency as string | null) ?? 'daily',
        isActive: row.is_active !== false,
        organizationId: orgId,
      });
    }
  }

  // RLS decides what came back; a selection that resolves to nothing is a
  // stale page, not a request to write.
  if (rows.length === 0)
    return { error: 'None of the selected prompts are available.', code: 'prompts_unavailable' };

  const plan = planBulkLocationChange(rows, action, locations);
  if (plan.changes.length === 0) {
    return { updated: 0, unchanged: plan.unchanged, blocked: plan.blocked, delta: 0 };
  }

  if (plan.delta > 0) {
    const orgId = rows[0].organizationId;
    const [orgPlan, usage] = await Promise.all([
      getOrgPlan(orgId),
      getOrgLocationUsage(supabase, orgId),
    ]);
    const limitError = locationLimitMessage(orgPlan, usage.total, plan.delta);
    if (limitError) return { error: limitError, code: 'plan_limit', limit: 'locations' };
  }

  const { data: written, error } = await supabase.rpc('apply_prompt_locations', {
    p_updates: plan.changes.map((c) => ({ id: c.promptId, regions: c.regions })),
  });
  if (error) return { error: error.message };

  if (plan.delta > 0) await settleOrgSlots(rows[0].organizationId);
  revalidatePath('/dashboard/brands');
  return {
    updated: Number(written ?? 0),
    unchanged: plan.unchanged,
    blocked: plan.blocked,
    delta: plan.delta,
  };
}

export interface BulkTagSummary {
  /** Prompts whose tags changed. */
  updated: number;
  /** Already had every added tag, or none of the removed ones. */
  unchanged: number;
  /** Skipped: adding would have taken them past 10 tags. */
  blocked: number;
}

export type BulkUpdatePromptTagsResult = BulkTagSummary | { error: string; code?: PromptErrorCode };

/**
 * Add or remove one or more custom tags across a selection of prompts
 * (#2378). Add/remove rather than "set every selected prompt to this list",
 * as the bulk location change: a selection can hold prompts carrying
 * different tags, and assigning one list to all of them would erase that
 * without saying so. A prompt that would pass 10 tags is skipped and
 * counted, never silently trimmed. RLS decides which selected prompts may be
 * written (Admins and Managers); a selection that resolves to nothing is a
 * stale page, not a request to write.
 */
export async function bulkUpdatePromptTags(
  promptIds: string[],
  action: 'add' | 'remove',
  tagsInput: string[],
): Promise<BulkUpdatePromptTagsResult> {
  await assertWritable();
  const supabase = await createClient();

  const ids = [...new Set(promptIds)].filter(Boolean);
  if (ids.length === 0) return { error: 'Select at least one prompt.', code: 'no_prompt' };

  const tags = normalizeTags(tagsInput);
  if (tags.length === 0) return { error: 'Enter at least one tag.', code: 'no_tag' };

  const rows: { id: string; tags: string[] }[] = [];
  for (let i = 0; i < ids.length; i += BULK_LOCATION_READ_CHUNK) {
    const { data, error } = await supabase
      .from('prompts')
      .select('id, tags')
      .in('id', ids.slice(i, i + BULK_LOCATION_READ_CHUNK));
    if (error) return { error: error.message };
    for (const row of data ?? []) {
      rows.push({ id: row.id as string, tags: (row.tags as string[] | null) ?? [] });
    }
  }

  // RLS decides what came back.
  if (rows.length === 0)
    return { error: 'None of the selected prompts are available.', code: 'prompts_unavailable' };

  const plan = planBulkTagChange(rows, action, tags);
  if (plan.changes.length === 0) {
    return { updated: 0, unchanged: plan.unchanged, blocked: plan.blocked };
  }

  let updated = 0;
  for (const change of plan.changes) {
    // The select RLS policy is wider than the update one ("prompts:
    // admin/manager update"), so an organization member without the manager
    // role reads the prompts here but their update matches no row — and
    // PostgREST reports that as success with zero rows. Count the rows each
    // write actually changed, not the requests sent.
    const { data, error } = await supabase
      .from('prompts')
      .update({ tags: change.tags })
      .eq('id', change.promptId)
      .select('id');
    if (error) {
      return {
        error:
          updated > 0
            ? `${error.message} (${updated} prompt${updated === 1 ? '' : 's'} updated before this.)`
            : error.message,
      };
    }
    updated += data?.length ?? 0;
  }

  revalidatePath('/dashboard/brands');
  return { updated, unchanged: plan.unchanged, blocked: plan.blocked };
}

export interface BulkPlatformSummary {
  /** Prompts whose platforms changed. */
  updated: number;
  /** Already had every added platform, or none of the removed ones. */
  unchanged: number;
  /** Skipped: removing would have left them with nothing to run. */
  blocked: number;
}

export type BulkUpdatePromptPlatformsResult =
  | BulkPlatformSummary
  | {
      error: string;
      code?: 'plan_limit' | 'slots' | PromptErrorCode;
      limit?: 'platforms';
      values?: PromptErrorValues;
    };

/**
 * Add or remove platforms across a selection of prompts (00564): the way a
 * prompt gets a platform its workspace bought slots for, and the way a
 * platform it waits on runs again. Adding checks each platform's free
 * slots for the active prompts' locations first, and refuses the whole
 * change when one has too few (nothing is written). Only platforms the plan
 * and its slots allow are added; ChatGPT Shopping stays per brand. RLS
 * decides which selected prompts may be written, as the tag change.
 */
export async function bulkUpdatePromptPlatforms(
  promptIds: string[],
  action: 'add' | 'remove',
  platformsInput: string[],
): Promise<BulkUpdatePromptPlatformsResult> {
  await assertWritable();
  const supabase = await createClient();

  const ids = [...new Set(promptIds)].filter(Boolean);
  if (ids.length === 0) return { error: 'Select at least one prompt.', code: 'no_prompt' };
  const known = new Set<string>(PROMPT_SCRAPERS.map((s) => s.id));
  const platforms = [...new Set(platformsInput)].filter(
    (p) => known.has(p) && p !== 'chatgpt-shopping',
  );
  if (platforms.length === 0)
    return { error: 'Select at least one platform.', code: 'no_platform' };

  const rows: {
    id: string;
    platforms: string[];
    waiting_platforms: string[];
    models: string[];
    regions: string[];
    daily_runs: number;
    tracking_frequency: string;
    is_active: boolean;
    organizationId: string;
  }[] = [];
  for (let i = 0; i < ids.length; i += BULK_LOCATION_READ_CHUNK) {
    const { data, error } = await supabase
      .from('prompts')
      .select(
        'id, platforms, waiting_platforms, models, regions, daily_runs, tracking_frequency, is_active, prompt_sets!inner(brands!inner(organization_id))',
      )
      .in('id', ids.slice(i, i + BULK_LOCATION_READ_CHUNK));
    if (error) return { error: error.message };
    for (const row of data ?? []) {
      const orgId = (row.prompt_sets as unknown as { brands: { organization_id: string } } | null)
        ?.brands?.organization_id;
      if (!orgId) continue;
      rows.push({
        id: row.id as string,
        platforms: (row.platforms as string[] | null) ?? [],
        waiting_platforms: (row.waiting_platforms as string[] | null) ?? [],
        models: (row.models as string[] | null) ?? [],
        regions: (row.regions as string[] | null) ?? [],
        daily_runs: (row.daily_runs as number | null) ?? 1,
        tracking_frequency: (row.tracking_frequency as string | null) ?? 'daily',
        is_active: row.is_active !== false,
        organizationId: orgId,
      });
    }
  }
  if (rows.length === 0)
    return { error: 'None of the selected prompts are available.', code: 'prompts_unavailable' };
  const orgId = rows[0].organizationId;

  if (action === 'add') {
    const plan = await getOrgPlan(orgId);
    const allowed = promptPlatformsAllowed(plan);
    const outside = allowed ? platforms.filter((p) => !allowed.has(p)) : [];
    if (outside.length) {
      return {
        error: `${outside.map(platformLabel).join(', ')} ${outside.length === 1 ? "isn't" : "aren't"} in your plan. Add slots in Settings › Billing.`,
        code: 'plan_limit',
        limit: 'platforms',
        values: { platforms: outside.map(platformLabel).join(', '), count: outside.length },
      };
    }
  }

  const change = planBulkPlatformChange(rows, action, platforms);
  if (change.changes.length === 0) {
    return { updated: 0, unchanged: change.unchanged, blocked: change.blocked };
  }

  if (change.needed.size > 0) {
    const plan = await getOrgPlan(orgId);
    if (plan.slots) {
      const used = await getOrgSlotUsage(supabase, orgId);
      const short = [...change.needed].filter(
        ([platform, needed]) => freeSlots(plan.slots!, used, platform) < needed,
      );
      if (short.length) {
        return {
          error: short
            .map(
              ([platform, needed]) =>
                `${platformLabel(platform)} needs ${needed} slots and has ${freeSlots(plan.slots!, used, platform)} free.`,
            )
            .concat('Add slots in Settings › Billing, or pick fewer prompts.')
            .join(' '),
          code: 'slots',
        };
      }
    }
  }

  let updated = 0;
  for (const c of change.changes) {
    // Counted per written row: an update RLS refuses changes nothing and
    // reports success (see bulkUpdatePromptTags).
    const { data, error } = await supabase
      .from('prompts')
      .update({ platforms: c.platforms as AIPlatform[], waiting_platforms: c.waiting_platforms })
      .eq('id', c.promptId)
      .select('id');
    if (error) {
      return {
        error:
          updated > 0
            ? `${error.message} (${updated} prompt${updated === 1 ? '' : 's'} updated before this.)`
            : error.message,
      };
    }
    updated += data?.length ?? 0;
  }

  // Another change may have used the slots meanwhile: the newest wait.
  if (change.needed.size > 0) await settleOrgSlots(orgId);
  revalidatePath('/dashboard/brands');
  return { updated, unchanged: change.unchanged, blocked: change.blocked };
}

/**
 * Org-wide tracked-location usage against the plan cap, for the brand prompts
 * page to bound its location pickers before a save can fail. `maxPrompts` has
 * Enterprise plan_overrides merged. (The Tracked Prompts page reads the same
 * numbers from its usage cards, GET /api/prompts/usage.)
 */
export interface LocationQuota {
  /** Tracked-location cap; -1 = unlimited. */
  maxPrompts: number;
  used: number;
  planId: PlanId;
  planName: string;
  /**
   * The location a new prompt of this brand starts at (its one location);
   * set by getLocationQuota, absent where the quota comes from elsewhere.
   */
  region?: string;
  /**
   * The most runs a day the workspace's prompts may have (00638): 1 unless
   * Ansvisor staff allowed more, on Growth or Enterprise. Set by
   * getLocationQuota.
   */
  maxDailyRuns?: number;
  /**
   * Whether the workspace's prompts may run weekly (00659): its plan, or
   * Ansvisor staff's override. Set by getLocationQuota.
   */
  weeklyTracking?: boolean;
}

export async function getLocationQuota(brandId: string): Promise<LocationQuota> {
  const supabase = await createClient();
  const { organizationId: orgId, region } = await getBrandContext(supabase, brandId);
  const [orgPlan, maxDailyRuns, weeklyOverride] = await Promise.all([
    getOrgPlan(orgId),
    orgDailyRunsAllowance(supabase, orgId),
    orgWeeklyOverride(supabase, orgId),
  ]);
  // A pitch project (00677): its own allowance.
  const { plan, usage, pitch } = await brandPromptRoom(supabase, orgPlan, orgId, brandId);
  return {
    maxPrompts: plan.limits.maxPrompts,
    used: usage.total,
    planId: plan.id,
    planName: plan.name,
    region,
    // A pitch tracks once a day, never weekly (the 00677 guard).
    maxDailyRuns: pitch ? 1 : effectiveMaxDailyRuns(plan.id, maxDailyRuns),
    weeklyTracking: pitch ? false : weeklyTrackingAllowed(plan, weeklyOverride),
  };
}

interface AddPromptInput {
  promptSetId: string;
  text: string;
  /** The one location it is asked from (lib/region.ts); the brand's own unless given. */
  region?: string;
  category?: string;
  platforms: string[];
  models?: string[];
  /**
   * Where it came from, for a prompt accepted from a catalog suggestion
   * (prompts.source_data, 00525); kept only in its own shape.
   */
  sourceData?: PromptSourceData | null;
  /**
   * The funnel stage it was written for, for a prompt accepted from a staged
   * suggestion (prompts.funnel_stage, 00610).
   */
  funnelStage?: FunnelStage | null;
  /** Where it was added from (prompts.added_from, 00751); checked before it is written. */
  addedFrom?: PromptOrigin | null;
  /** Picked on Prompt Suggestions: a new brand's first 25 are asked within a minute. */
  untilGoal?: boolean;
}

/**
 * Why a prompt wasn't added, when the person can do something about it: the
 * plan's prompt locations are full, or the brand has no topic to put it under.
 */
export type PromptAddFailureCode = 'plan_limit' | typeof NO_TOPICS | PromptErrorCode;

export type AddPromptToSetResult =
  | {
      prompt: Prompt;
      /**
       * Saved waiting for a spot, not tracked: the plan's prompt locations
       * were full. Absent when
       * it is tracked.
       */
      waiting?: true;
    }
  | { error: string; code?: PromptAddFailureCode };

/**
 * User-facing failures (plan limit, no topics, empty platform selection, DB
 * errors) come back as a VALUE: production masks every error thrown from a
 * server action, so a thrown PlanLimitError would reach users as the
 * meaningless digest message (#427). Prompts are grouped under topics, so a
 * brand without one gets `no_topics` and nothing is written.
 *
 * With the plan's prompt locations full, the prompt is kept waiting for a
 * spot (inactive, waiting_since now; 00535) and the result says so with
 * `waiting`; it doesn't start by itself when a spot frees up.
 */
export async function addPromptToSet(input: AddPromptInput): Promise<AddPromptToSetResult> {
  await assertWritable();
  const supabase = await createClient();

  const { data: ps } = await supabase
    .from('prompt_sets')
    .select('brand_id')
    .eq('id', input.promptSetId)
    .single();

  if (!ps?.brand_id) return { error: 'Prompt set not found', code: 'not_found' };

  // A topic found by name means the brand has topics; only without one is it asked.
  const topicId = await resolveTopicId(supabase, ps.brand_id as string, input.category);
  if (!topicId && !(await brandHasTopics(supabase, ps.brand_id as string))) {
    return { error: NO_TOPICS_MESSAGE, code: NO_TOPICS };
  }

  const { organizationId: orgId, region: brandRegion } = await getBrandContext(
    supabase,
    ps.brand_id as string,
  );
  const orgPlan = await getOrgPlan(orgId);
  if ((await trialPromptRoom(orgPlan.limits, orgId)) === 0) {
    return { error: "This trial's prompts are all added.", code: TRIAL_RIGHT };
  }

  // A new prompt starts at exactly one location (the brand's region), so the
  // change adds one to the org's tracked-location total (#691), counted
  // across every brand of the organization; in a pitch project (00677), one
  // to its own allowance.
  const room = await brandPromptRoom(supabase, orgPlan, orgId, ps.brand_id as string);
  const waiting = placeNewPrompt(room.plan, room.usage.total, 1) === 'wait';
  const plan = orgPlan;
  const filtered = filterByPlan(plan, input.platforms, input.models ?? []);
  if (filtered.platforms.length === 0 && filtered.models.length === 0) {
    return { error: 'At least one platform or model must be selected.', code: 'no_platform' };
  }

  // #155 — the brand's Shopping pref drives chatgpt-shopping BOTH ways: on
  // means every new prompt gets it appended automatically (the user doesn't
  // flip it per prompt), off means it's stripped even when inherited from a
  // picker default or a copied platform list.
  const { data: brandRow } = await supabase
    .from('brands')
    .select('shopping_mode_enabled')
    .eq('id', ps.brand_id as string)
    .single();
  const platforms = brandRow?.shopping_mode_enabled
    ? Array.from(new Set([...filtered.platforms, 'chatgpt-shopping']))
    : stripShoppingWhenDisabled(filtered.platforms, false);
  if (platforms.length === 0 && filtered.models.length === 0) {
    return { error: 'At least one platform or model must be selected.', code: 'no_platform' };
  }

  const row = {
    prompt_set_id: input.promptSetId,
    text: input.text,
    category: input.category || null,
    topic_id: topicId,
    platforms,
    regions: [input.region && isValidLocation(input.region) ? input.region : brandRegion],
    models: filtered.models,
    // Waiting: inactive, so neither tracked nor counted (00535).
    ...(waiting ? waitingPromptColumns() : { is_active: true }),
  };
  // Only a catalog suggestion's prompt names the column, so every other add
  // works on a database without 00525 too; a staged one's stage likewise
  // (00610).
  const sourceData = validPromptSourceData(input.sourceData);
  const stage = parseFunnelStage(input.funnelStage);
  // And where it was added from, for the Source column (00751).
  const addedFrom = validPromptOrigin(input.addedFrom);
  const { data, error } = await writeWithoutRefused(
    [
      ...(sourceData ? ['source_data'] : []),
      ...(stage ? ['funnel_stage'] : []),
      ...(addedFrom ? ['added_from'] : []),
    ],
    (kept) =>
      supabase
        .from('prompts')
        .insert({
          ...row,
          ...(kept.has('source_data') ? { source_data: sourceData } : {}),
          ...(kept.has('funnel_stage') ? { funnel_stage: stage } : {}),
          ...(kept.has('added_from') ? { added_from: { ...addedFrom } } : {}),
        })
        .select()
        .single(),
  );

  if (error || !data) {
    return { error: error?.message ?? 'Failed to add prompt' };
  }

  await settleOrgSlots(orgId, plan);
  revalidatePath('/dashboard/brands');
  await recordPromptChange('added', {
    organizationId: orgId,
    brandId: ps.brand_id as string,
    actorId: await sessionActorId(supabase),
    prompts: [{ id: data.id as string, text: input.text }],
  });
  await captureForSessionUser(supabase, 'prompt_tracked', {
    brand_id: ps.brand_id,
    count: 1,
    source: 'single',
  });
  // Its keyword analysis (funnel stage, Demand) within minutes, and on the
  // brand's first day its first answers too.
  await askNewPromptVolumes(ps.brand_id as string, {
    firstPicks: true,
    ...(input.untilGoal === true && { untilGoal: true }),
  });
  const prompt = mapPromptRow(data as Record<string, unknown>);
  return waiting ? { prompt, waiting: true } : { prompt };
}

export type AddPromptToBrandResult =
  | { prompt: Prompt; waiting?: true }
  | { error: string; code?: PromptAddFailureCode };

/**
 * Add a single prompt to a brand from the main Prompts page (#460). Same
 * write path as the brand page's Add Prompt card (addPromptToSet with the
 * caller's topic/platform/model choices); the brand's earliest prompt set is
 * the target, created on the fly when the brand has none yet.
 *
 * User-facing failures (plan limit, empty selection) come back as a VALUE:
 * production masks every error thrown from a server action, so a thrown
 * PlanLimitError would reach users as the meaningless digest message (#427).
 */
export async function addPromptToBrand(
  brandId: string,
  input: { text: string; category?: string; platforms: string[]; models?: string[] },
): Promise<AddPromptToBrandResult> {
  await assertWritable({ brandId });
  const supabase = await createClient();
  const trimmed = input.text.trim();
  if (!trimmed) return { error: 'Prompt text is required.', code: 'text_required' };
  if (input.platforms.length === 0 && (input.models ?? []).length === 0) {
    return { error: 'Select at least one platform or model.', code: 'no_platform' };
  }

  const { data: ps, error: psErr } = await supabase
    .from('prompt_sets')
    .select('id')
    .eq('brand_id', brandId)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (psErr) return { error: psErr.message };

  let promptSetId = ps?.id as string | undefined;
  if (!promptSetId) {
    const { data: createdSet, error: setErr } = await supabase
      .from('prompt_sets')
      .insert({ brand_id: brandId, name: 'Prompts' })
      .select('id')
      .single();
    if (setErr || !createdSet) {
      return { error: setErr?.message ?? 'Failed to create a prompt set for this brand.' };
    }
    promptSetId = createdSet.id as string;
  }

  const result = await addPromptToSet({
    promptSetId,
    text: trimmed,
    category: input.category,
    platforms: input.platforms,
    models: input.models ?? [],
    addedFrom: { source: 'manual' },
  });
  if ('error' in result) return { error: result.error, code: result.code };

  revalidatePath('/dashboard/prompts');
  return result.waiting ? { prompt: result.prompt, waiting: true } : { prompt: result.prompt };
}

export type SetPromptActiveResult =
  | { prompt: Prompt }
  | {
      error: string;
      code?: 'plan_limit' | PromptErrorCode;
      limit?: 'locations';
      values?: PromptErrorValues;
    };

type ResumeRow = {
  regions: unknown;
  daily_runs?: number | null;
  tracking_frequency?: string | null;
  is_active: boolean | null;
  prompt_sets: unknown;
};

/**
 * Whether the plan has room for these prompts to be active: the paused ones
 * among them bring all their locations back (activationDelta), so resuming is
 * measured like adding them. Null to allow, or the refusal as a value.
 */
async function resumeLimitError(
  supabase: Awaited<ReturnType<typeof createClient>>,
  rows: ResumeRow[],
): Promise<{
  error: string;
  code?: 'plan_limit' | PromptErrorCode;
  limit?: 'locations';
  values?: PromptErrorValues;
} | null> {
  const adding = activationDelta(
    rows.map((row) => ({
      isActive: row.is_active !== false,
      regions: row.regions as string[] | null,
      dailyRuns: row.daily_runs,
      trackingFrequency: row.tracking_frequency,
    })),
  );
  if (adding <= 0) return null;
  const orgIds = new Set(
    rows.map(
      (row) =>
        (row.prompt_sets as { brands: { organization_id: string } } | null)?.brands
          ?.organization_id,
    ),
  );
  // One brand's prompts, so one organization's plan.
  const [orgId] = orgIds;
  if (orgIds.size !== 1 || !orgId) return { error: 'Prompt not found', code: 'not_found' };
  const brandIds = new Set(
    rows.map((row) => (row.prompt_sets as { brands: { id?: string } } | null)?.brands?.id),
  );
  const [brandId] = brandIds;
  let limitError: string | null;
  try {
    const orgPlan = await getOrgPlan(orgId);
    // One brand's: a pitch project (00677) resumes against its own allowance.
    const { plan, usage } =
      brandIds.size === 1 && brandId
        ? await brandPromptRoom(supabase, orgPlan, orgId, brandId)
        : { plan: orgPlan, usage: await getOrgLocationUsage(supabase, orgId) };
    limitError = locationLimitMessage(plan, usage.total, adding);
  } catch {
    return {
      error: "Couldn't check your plan's prompt locations. Try again.",
      code: 'limit_check_failed',
    };
  }
  return limitError ? { code: 'plan_limit', limit: 'locations', error: limitError } : null;
}

/**
 * The write that pauses or resumes prompts. Resuming also ends any wait for
 * a spot (00535): the database refuses an active prompt that is still
 * waiting, and a waiting prompt is resumed like a paused one, metered first.
 */
function activeColumns(isActive: boolean) {
  return isActive ? { is_active: true, waiting_since: null } : { is_active: false };
}

/**
 * Pause or resume one prompt — the only way a prompt's active state changes
 * after it is created. Pausing frees its locations on the plan (00128).
 * Resuming brings them all back (activationDelta), so it is measured like
 * adding them and refused when the plan has no room: pausing prompts,
 * filling their room with new ones and resuming the old ones can't get past
 * the limit. Errors come back as values (#427).
 */
export async function setPromptActive(
  id: string,
  isActive: boolean,
): Promise<SetPromptActiveResult> {
  await assertWritable();
  const supabase = await createClient();

  let resumedOrg: string | undefined;
  if (isActive) {
    const { data: row, error } = await supabase
      .from('prompts')
      .select(
        'regions, daily_runs, tracking_frequency, is_active, prompt_sets!inner(brands!inner(id, organization_id))',
      )
      .eq('id', id)
      .single();
    if (error || !row) return { error: 'Prompt not found', code: 'not_found' };
    const refused = await resumeLimitError(supabase, [row as ResumeRow]);
    if (refused) return refused;
    resumedOrg = (row.prompt_sets as unknown as { brands: { organization_id: string } } | null)
      ?.brands?.organization_id;
  }

  const { data, error } = await supabase
    .from('prompts')
    .update(activeColumns(isActive))
    .eq('id', id)
    .select()
    .single();
  if (error || !data) return { error: error?.message ?? 'Failed to update the prompt' };
  if (resumedOrg) await settleOrgSlots(resumedOrg);
  await logChangedPrompts(supabase, isActive ? 'resumed' : 'paused', [data as ChangedPromptRow]);
  return { prompt: mapPromptRow(data as Record<string, unknown>) };
}

export type { ImportPromptRow } from '@/lib/prompt-writes';

export type ImportPromptsResult =
  | {
      /** Every row saved, tracked or waiting, with its id at the same place in promptIds. */
      importedIdx: number[];
      promptIds: string[];
      /**
       * The saved rows waiting for a spot (the plan's locations ran out);
       * absent when none waits.
       */
      waitingIdx?: number[];
      /** Rows not saved because the brand already tracks the text (or an earlier row had it). */
      duplicates?: number;
      analysisStarted: boolean;
    }
  | { error: string; code?: typeof NO_TOPICS | PromptErrorCode; values?: PromptErrorValues };

/**
 * Bulk import (PROMPT-005). The rows are the preview's importable ones, in
 * file order; they are checked again here (text, locations, duplicates, plan
 * engines) because the client is not trusted, then written by one locked
 * database call that stops at the plan's tracked-location cap
 * (import_prompts, 00122). New topics are created first, without touching the
 * brand's existing ones. The imported prompts are submitted for their first
 * run in one request. A brand with no topic yet gets `no_topics`.
 *
 * Past the limit, the rest are saved waiting for a spot (p_over_limit
 * 'wait', 00535) and listed in `waitingIdx`; they aren't tracked, so they
 * get no first run. `from`: what they were added with (Add prompt's list, a
 * file, the library, By topic), kept as each prompt's source (00751).
 * `start: false` (Just add) leaves their first answers to the next daily run.
 * `page`: the page they were found for, which each then points at.
 */
export async function importPrompts(
  brandId: string,
  rows: ImportPromptRow[],
  from: ImportOrigin = 'manual',
  { start = true, page }: { start?: boolean; page?: string } = {},
): Promise<ImportPromptsResult> {
  await assertWritable({ brandId });
  const target = page ? normalizeTargetUrl(page) : null;
  if (rows.length === 0) return { importedIdx: [], promptIds: [], analysisStarted: false };
  // The dialog sends a long file in chunks of IMPORT_CHUNK_SIZE (lib/prompt-import).
  if (rows.length > 1000) {
    return {
      error: 'Import at most 1,000 prompts at a time.',
      code: 'too_many_prompts',
      values: { max: 1000 },
    };
  }
  const supabase = await createClient();
  const result = await importPromptRowsWith(
    supabase,
    brandId,
    // By the path alone: a row's own say isn't taken, but for the search a page's prompt is from.
    rows.map((row) => ({
      ...row,
      addedFrom: target ? pagePromptOrigin(row.addedFrom, target) : importOrigin(from, row.topic),
    })),
  );
  if ('error' in result) return result;
  const imported = result.imported;
  if (target && imported.length) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const { error } = await supabase
      .from('prompt_target_urls')
      .insert(
        imported.map(({ id }) => ({ prompt_id: id, url: target, added_by: user?.id ?? null })),
      );
    // They are tracked all the same.
    if (error) console.error('Page target URLs not saved:', error.message);
  }
  // Only the tracked ones get a first run: a waiting prompt isn't tracked.
  const tracked = imported.filter((r) => !r.waiting).map((r) => r.id);
  const { started } = start ? await analyzeNewPrompts(brandId, tracked) : { started: false };
  await logPromptChange(supabase, 'added', brandId, () => {
    const textOf = new Map(rows.map((row) => [row.idx, row.text]));
    return imported.map((r) => ({ id: r.id, text: textOf.get(r.idx) ?? null }));
  });
  revalidatePath('/dashboard/prompts');
  const waitingIdx = imported.filter((r) => r.waiting).map((r) => r.idx);
  return {
    importedIdx: imported.map((r) => r.idx),
    promptIds: imported.map((r) => r.id),
    ...(waitingIdx.length > 0 && { waitingIdx }),
    ...(result.duplicates > 0 && { duplicates: result.duplicates }),
    analysisStarted: started,
  };
}

export type { AddTopicPromptsResult } from '@/lib/prompt-writes';

/**
 * Add prompts to one of a brand's topics: Chat's add_prompts (CHAT-20 §9
 * row 20). Admins and Managers, checked here (isManager). The topic comes
 * first: one of the brand's active topics, by its id (a new one is
 * add_topic's). Each prompt is tracked on the platforms picked (`engines`),
 * else every platform the plan includes, at the brand's location,
 * through addTopicPromptsWith (lib/prompt-writes): the same checks and the
 * same locked write that stops at the plan's locations as importPrompts; the
 * first run is started here, with the person's session. A text the brand already
 * tracks is skipped (the natural key, §11c). `origin`: prompts written for
 * the topic on a screen rather than by Chat (addTopicPromptsWith's). Errors
 * come back as values (#427).
 */
export async function addTopicPrompts(
  brandId: string,
  topicId: string,
  texts: string[],
  engines?: PickedPromptEngines,
  origin?: { source: 'topic'; suggested?: string[] },
): Promise<AddTopicPromptsResult> {
  try {
    await assertWritable({ brandId });
    const suggested = Array.isArray(origin?.suggested) ? origin.suggested : [];
    return await addPromptsToTopic(brandId, topicId, texts, cleanPickedEngines(engines), {
      source: origin?.source === 'topic' ? 'topic' : 'chat',
      suggested: suggested.filter((text) => typeof text === 'string'),
    });
  } catch (err) {
    console.error('Failed to add prompts from Chat:', err);
    return { ok: false, reason: 'failed', message: 'The prompts couldn’t be added. Try again.' };
  }
}

async function addPromptsToTopic(
  brandId: string,
  topicId: string,
  texts: string[],
  engines?: PickedPromptEngines,
  origin?: Parameters<typeof addTopicPromptsWith>[6],
): Promise<AddTopicPromptsResult> {
  const supabase = await createClient();
  if (!(await isManager(supabase))) {
    return {
      ok: false,
      reason: 'forbidden_role',
      message: 'Only an admin or a manager can add prompts.',
    };
  }
  const result = await addTopicPromptsWith(
    supabase,
    brandId,
    topicId,
    texts,
    async (ids) => {
      const { started } = await analyzeNewPrompts(brandId, ids);
      return started;
    },
    engines,
    origin,
  );
  if (result.ok) {
    await logPromptChange(supabase, 'added', brandId, () => [
      ...result.added,
      ...(result.waiting ?? []),
    ]);
    revalidatePath('/dashboard/prompts');
  }
  return result;
}

export type { PauseBrandPromptsResult } from '@/lib/prompt-pause';

/**
 * Pause some of a brand's prompts: Chat's pause_prompts (CHAT-20 §9 row 22,
 * its "archive": a paused prompt stops being tracked, frees its locations
 * and keeps its history). Admins and Managers, checked here. Only the
 * brand's prompts among the ids that are active now, as the table's bulk
 * Pause pauses them (pausing is never metered); the ones paused come back,
 * and none paused is a refusal. Errors come back as values (#427).
 */
export async function pauseBrandPrompts(
  brandId: string,
  ids: string[],
): Promise<PauseBrandPromptsResult> {
  try {
    await assertWritable({ brandId });
    return await pauseSomePrompts(brandId, ids);
  } catch (err) {
    console.error('Failed to pause prompts from Chat:', err);
    return { ok: false, reason: 'failed', message: 'The prompts couldn’t be paused. Try again.' };
  }
}

async function pauseSomePrompts(brandId: string, ids: string[]): Promise<PauseBrandPromptsResult> {
  const supabase = await createClient();
  if (!(await isManager(supabase))) {
    return {
      ok: false,
      reason: 'forbidden_role',
      message: 'Only an admin or a manager can pause prompts.',
    };
  }
  const result = await pausePromptsWith(supabase, brandId, ids);
  if (!result.ok) return result;
  await logPromptChange(supabase, 'paused', brandId, () => result.prompts);
  return { ok: true, paused: result.paused };
}

/**
 * Moves a prompt to the trash with its history (#4240, 00797): it leaves
 * tracking and the plan's count at once, and can come back for 30 days.
 * `tooLong`: its history outran the database's time limit, and it stayed.
 */
export async function deletePrompt(id: string): Promise<{ tooLong: boolean }> {
  await assertWritable();
  const supabase = await createClient();

  // Read first: the activity log names it, and it leaves the table.
  const { data } = await supabase.from('prompts').select(CHANGED_PROMPT).eq('id', id);
  try {
    if (!(await putInTrash(supabase, 'prompt', id))) throw new Error('forbidden');
  } catch (error) {
    if (error instanceof TrashTooLong) return { tooLong: true };
    throw error;
  }
  await logChangedPrompts(supabase, 'deleted', (data ?? []) as ChangedPromptRow[]);
  return { tooLong: false };
}

export type SetPromptsActiveResult =
  | { updated: number }
  | {
      error: string;
      code?: 'plan_limit' | PromptErrorCode;
      limit?: 'locations';
      values?: PromptErrorValues;
    };

/**
 * Pause or resume several prompts in one write, from the prompts table's
 * bulk action bar (PROMPT-006), a page of rows or every one matching the
 * filters, written 100 at a time; RLS keeps it to the
 * caller's prompts, so `updated` can be fewer than asked. Resuming is metered
 * as setPromptActive meters one: when the plan has no room for every paused
 * prompt's locations, nothing is written. Errors come back as values.
 */
export async function setPromptsActive(
  ids: string[],
  isActive: boolean,
): Promise<SetPromptsActiveResult> {
  await assertWritable();
  if (ids.length === 0) return { updated: 0 };
  const supabase = await createClient();

  // In chunks: "Select all matching" sends thousands, more than one URL holds.
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += BULK_LOCATION_READ_CHUNK) {
    chunks.push(ids.slice(i, i + BULK_LOCATION_READ_CHUNK));
  }
  if (isActive) {
    const rows: ResumeRow[] = [];
    for (const chunk of chunks) {
      const { data, error } = await supabase
        .from('prompts')
        .select(
          'regions, daily_runs, tracking_frequency, is_active, prompt_sets!inner(brands!inner(id, organization_id))',
        )
        .in('id', chunk);
      if (error) return { error: error.message };
      rows.push(...((data ?? []) as ResumeRow[]));
    }
    const refused = await resumeLimitError(supabase, rows);
    if (refused) return refused;
  }

  const changed: ChangedPromptRow[] = [];
  let failed: string | null = null;
  for (const chunk of chunks) {
    const { data, error } = await supabase
      .from('prompts')
      .update(activeColumns(isActive))
      .in('id', chunk)
      .select(CHANGED_PROMPT);
    if (error) {
      failed = error.message;
      break;
    }
    changed.push(...((data ?? []) as ChangedPromptRow[]));
  }
  await logChangedPrompts(supabase, isActive ? 'resumed' : 'paused', changed);
  return failed && changed.length === 0 ? { error: failed } : { updated: changed.length };
}

/** What staff allowed the workspace (organizations.max_daily_runs, 00638); 1 when unreadable. */
async function orgDailyRunsAllowance(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
): Promise<number> {
  const { data } = await supabase
    .from('organizations')
    .select('max_daily_runs')
    .eq('id', organizationId)
    .maybeSingle();
  const value = (data as { max_daily_runs?: unknown } | null)?.max_daily_runs;
  return isDailyRuns(value) ? value : 1;
}

/** Staff's weekly tracking override (organizations.weekly_tracking, 00659); null when unreadable. */
async function orgWeeklyOverride(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
): Promise<WeeklyTrackingOverride> {
  const { data } = await supabase
    .from('organizations')
    .select('weekly_tracking')
    .eq('id', organizationId)
    .maybeSingle();
  return toWeeklyTrackingOverride((data as { weekly_tracking?: unknown } | null)?.weekly_tracking);
}

export type SetPromptsDailyRunsResult =
  | { updated: number }
  | {
      error: string;
      code?: 'plan_limit' | PromptErrorCode;
      limit?: 'locations';
      values?: PromptErrorValues;
    };

/**
 * How many times a day these prompts are asked (00638), 1 to what Ansvisor
 * staff allowed the workspace. Each run counts a prompt's locations once on
 * the plan, so raising it is metered like adding locations: when the plan
 * has no room for the active prompts' extra runs, nothing is written. Paused
 * prompts take no room until resumed. The database refuses a prompt above
 * the workspace's allowance too (guard_prompt_daily_runs). RLS decides which
 * prompts the caller may change. Errors come back as values.
 */
export async function setPromptsDailyRuns(
  promptIds: string[],
  runs: number,
): Promise<SetPromptsDailyRunsResult> {
  await assertWritable();
  const ids = [...new Set(promptIds)].filter(Boolean);
  if (!isDailyRuns(runs)) {
    return {
      error: 'Runs a day must be 1 to 4.',
      code: 'daily_runs_not_allowed',
      values: { max: 4 },
    };
  }
  if (ids.length === 0) return { error: 'Select at least one prompt.', code: 'no_prompt' };
  const supabase = await createClient();

  const rows: {
    id: string;
    regions: string[];
    dailyRuns: number;
    weekly: boolean;
    isActive: boolean;
    orgId: string;
  }[] = [];
  for (let i = 0; i < ids.length; i += BULK_LOCATION_READ_CHUNK) {
    const { data, error } = await supabase
      .from('prompts')
      .select(
        'id, regions, daily_runs, tracking_frequency, is_active, prompt_sets!inner(brands!inner(organization_id))',
      )
      .in('id', ids.slice(i, i + BULK_LOCATION_READ_CHUNK));
    if (error) return { error: error.message };
    for (const row of data ?? []) {
      const orgId = (row.prompt_sets as unknown as { brands: { organization_id: string } } | null)
        ?.brands?.organization_id;
      if (!orgId) continue;
      rows.push({
        id: row.id as string,
        regions: (row.regions as string[] | null) ?? [],
        dailyRuns: (row.daily_runs as number | null) ?? 1,
        weekly: row.tracking_frequency === 'weekly',
        isActive: row.is_active !== false,
        orgId,
      });
    }
  }
  const orgIds = new Set(rows.map((row) => row.orgId));
  if (rows.length === 0 || orgIds.size !== 1) {
    return { error: 'None of the selected prompts are available.', code: 'prompts_unavailable' };
  }
  const [orgId] = orgIds;
  // A weekly prompt runs once on its day (00659): more runs leave it as it is.
  const changing = rows.filter((row) => row.dailyRuns !== runs && !(row.weekly && runs > 1));
  if (changing.length === 0) return { updated: 0 };

  const [plan, allowance] = await Promise.all([
    getOrgPlan(orgId),
    orgDailyRunsAllowance(supabase, orgId),
  ]);
  const most = effectiveMaxDailyRuns(plan.id, allowance);
  if (runs > most) {
    return {
      error: `Your workspace's prompts can run at most ${most} ${most === 1 ? 'time' : 'times'} a day.`,
      code: 'daily_runs_not_allowed',
      values: { max: most },
    };
  }

  const adding = changing
    .filter((row) => row.isActive)
    .reduce(
      (sum, row) =>
        sum +
        promptLocationCount(row.regions, runs) -
        promptLocationCount(row.regions, row.dailyRuns),
      0,
    );
  if (adding > 0) {
    let limitError: string | null;
    try {
      const usage = await getOrgLocationUsage(supabase, orgId);
      limitError = locationLimitMessage(plan, usage.total, adding);
    } catch {
      return { error: 'Could not check your plan. Try again.', code: 'limit_check_failed' };
    }
    if (limitError) return { error: limitError, code: 'plan_limit', limit: 'locations' };
  }

  let updated = 0;
  for (let i = 0; i < changing.length; i += BULK_LOCATION_READ_CHUNK) {
    const { data, error } = await supabase
      .from('prompts')
      .update({ daily_runs: runs })
      .in(
        'id',
        changing.slice(i, i + BULK_LOCATION_READ_CHUNK).map((row) => row.id),
      )
      .select('id');
    if (error) return { error: error.message };
    updated += data?.length ?? 0;
  }
  return { updated };
}

/** How often prompts are asked (00638, 00659): daily (1 to 4 runs) or weekly on a day. */
export type PromptFrequencyChoice =
  | { frequency: 'daily'; runs?: number }
  | { frequency: 'weekly'; weeklyDay: number };

export type SetPromptsFrequencyResult = SetPromptsDailyRunsResult;

/**
 * How often these prompts are asked, from the Tracked Prompts Frequency
 * dialog: daily, 1 to what staff allowed the workspace runs a day (00638),
 * or weekly on one ISO weekday (00659), which only a workspace with weekly
 * tracking may choose (its plan or staff's override). A weekly prompt runs
 * once on its day and counts a fifth of its locations, so moving prompts to
 * weekly frees room on the plan and moving them back takes it: that is
 * metered like adding locations, and nothing is written when the plan has
 * no room. Paused prompts take no room until resumed. One write per chunk
 * sets frequency, runs and day together (prompts_weekly_one_run). RLS
 * decides which prompts the caller may change. Errors come back as values.
 */
export async function setPromptsFrequency(
  promptIds: string[],
  choice: PromptFrequencyChoice,
): Promise<SetPromptsFrequencyResult> {
  await assertWritable();
  const ids = [...new Set(promptIds)].filter(Boolean);
  const weekly = choice?.frequency === 'weekly';
  if (weekly ? !isWeeklyDay(choice.weeklyDay) : choice?.frequency !== 'daily') {
    return { error: 'Choose daily or a day of the week.', code: 'weekly_not_allowed' };
  }
  const runs = weekly ? 1 : (choice.runs ?? 1);
  if (!isDailyRuns(runs)) {
    return {
      error: 'Runs a day must be 1 to 4.',
      code: 'daily_runs_not_allowed',
      values: { max: 4 },
    };
  }
  const day = weekly ? choice.weeklyDay : null;
  if (ids.length === 0) return { error: 'Select at least one prompt.', code: 'no_prompt' };
  const supabase = await createClient();

  const rows: {
    id: string;
    regions: string[];
    dailyRuns: number;
    weekly: boolean;
    weeklyDay: number;
    isActive: boolean;
    orgId: string;
  }[] = [];
  for (let i = 0; i < ids.length; i += BULK_LOCATION_READ_CHUNK) {
    const { data, error } = await supabase
      .from('prompts')
      .select(
        'id, regions, daily_runs, tracking_frequency, weekly_day, is_active, prompt_sets!inner(brands!inner(organization_id))',
      )
      .in('id', ids.slice(i, i + BULK_LOCATION_READ_CHUNK));
    if (error) return { error: error.message };
    for (const row of data ?? []) {
      const orgId = (row.prompt_sets as unknown as { brands: { organization_id: string } } | null)
        ?.brands?.organization_id;
      if (!orgId) continue;
      rows.push({
        id: row.id as string,
        regions: (row.regions as string[] | null) ?? [],
        dailyRuns: (row.daily_runs as number | null) ?? 1,
        weekly: row.tracking_frequency === 'weekly',
        weeklyDay: isWeeklyDay(row.weekly_day) ? row.weekly_day : DEFAULT_WEEKLY_DAY,
        isActive: row.is_active !== false,
        orgId,
      });
    }
  }
  const orgIds = new Set(rows.map((row) => row.orgId));
  if (rows.length === 0 || orgIds.size !== 1) {
    return { error: 'None of the selected prompts are available.', code: 'prompts_unavailable' };
  }
  const [orgId] = orgIds;
  const changing = rows.filter((row) =>
    weekly ? !row.weekly || row.weeklyDay !== day : row.weekly || row.dailyRuns !== runs,
  );
  if (changing.length === 0) return { updated: 0 };

  const [plan, allowance, override] = await Promise.all([
    getOrgPlan(orgId),
    orgDailyRunsAllowance(supabase, orgId),
    orgWeeklyOverride(supabase, orgId),
  ]);
  const allowed = weeklyTrackingAllowed(plan, override);
  if (weekly && !allowed) {
    return {
      error: "Your workspace's plan doesn't include weekly tracking.",
      code: 'weekly_not_allowed',
    };
  }
  const most = effectiveMaxDailyRuns(plan.id, allowance);
  if (runs > most) {
    return {
      error: `Your workspace's prompts can run at most ${most} ${most === 1 ? 'time' : 'times'} a day.`,
      code: 'daily_runs_not_allowed',
      values: { max: most },
    };
  }

  // A weekly prompt counts a fifth only where the workspace has weekly
  // tracking; elsewhere it already counts as daily.
  const nextFrequency = weekly ? 'weekly' : 'daily';
  const adding = changing
    .filter((row) => row.isActive)
    .reduce(
      (sum, row) =>
        sum +
        promptLocationCount(row.regions, runs, nextFrequency) -
        promptLocationCount(row.regions, row.dailyRuns, row.weekly && allowed ? 'weekly' : 'daily'),
      0,
    );
  if (adding > 0) {
    let limitError: string | null;
    try {
      const usage = await getOrgLocationUsage(supabase, orgId);
      limitError = locationLimitMessage(plan, usage.total, adding);
    } catch {
      return { error: 'Could not check your plan. Try again.', code: 'limit_check_failed' };
    }
    if (limitError) return { error: limitError, code: 'plan_limit', limit: 'locations' };
  }

  const columns = weekly
    ? { tracking_frequency: 'weekly', daily_runs: 1, weekly_day: day as number }
    : { tracking_frequency: 'daily', daily_runs: runs };
  const changed: ChangedPromptRow[] = [];
  let failed: string | null = null;
  for (let i = 0; i < changing.length; i += BULK_LOCATION_READ_CHUNK) {
    const { data, error } = await supabase
      .from('prompts')
      .update(columns)
      .in(
        'id',
        changing.slice(i, i + BULK_LOCATION_READ_CHUNK).map((row) => row.id),
      )
      .select(CHANGED_PROMPT);
    if (error) {
      failed = error.message;
      break;
    }
    changed.push(...((data ?? []) as ChangedPromptRow[]));
  }
  await logChangedPrompts(
    supabase,
    'frequency_changed',
    changed,
    weekly ? { frequency: 'weekly', day } : { frequency: 'daily', runs },
  );
  return failed ? { error: failed } : { updated: changed.length };
}

/**
 * Move a few prompts and their history to the trash (#4240), once the undo
 * window has passed (PROMPT-006). Each prompt's answers and citations go with it, so
 * a call takes at most PROMPT_DELETE_BATCH prompts and the page calls it in
 * turn (deleteInBatches); a whole page at once outran the statement timeout
 * on big brands. Returns the ids actually deleted, without any the caller
 * can't delete, and stops at one that fails. Errors come back as values.
 */
export async function deletePrompts(
  ids: string[],
): Promise<{ deletedIds: string[]; tooLong?: boolean } | { error: string }> {
  await assertWritable();
  if (ids.length === 0) return { deletedIds: [] };
  if (ids.length > PROMPT_DELETE_BATCH) {
    return { error: `At most ${PROMPT_DELETE_BATCH} prompts per call.` };
  }
  const supabase = await createClient();

  // Read first: the activity log names them, and they leave the table.
  const { data } = await supabase.from('prompts').select(CHANGED_PROMPT).in('id', ids);
  const deletedIds: string[] = [];
  let failed: string | null = null;
  let tooLong = false;
  for (const id of ids) {
    try {
      if (await putInTrash(supabase, 'prompt', id)) deletedIds.push(id);
    } catch (error) {
      if (error instanceof TrashTooLong) tooLong = true;
      else failed = error instanceof Error ? error.message : String(error);
      break;
    }
  }
  await logChangedPrompts(
    supabase,
    'deleted',
    ((data ?? []) as ChangedPromptRow[]).filter((row) => deletedIds.includes(row.id)),
  );
  return failed && deletedIds.length === 0
    ? { error: failed }
    : { deletedIds, ...(tooLong && { tooLong }) };
}

export async function deletePromptSet(id: string): Promise<void> {
  await assertWritable();
  const supabase = await createClient();

  const { error } = await supabase.from('prompt_sets').delete().eq('id', id);
  if (error) throw new Error(error.message);

  revalidatePath('/dashboard/brands');
}

export interface PromptsPageData {
  promptSets: PromptSet[];
  visibility: Record<string, PromptVisibilitySummary>;
  /** The Positions column per prompt id (PROMPT-007). */
  positions: Record<string, PromptPositionCell>;
  volumes: PromptVolume[];
  quota: VolumeQuota | null;
  /** True when the volumes upstream failed/timed out — the table still renders. */
  volumesDegraded: boolean;
  /** True when the visibility summaries failed/timed out — their columns read —. */
  visibilityDegraded: boolean;
  /**
   * The prompts with an Improve action still being tracked (PROMPT-008), by
   * prompt id: the links under the Work chips, with the rows. Empty when
   * unread: the rows look as they always did.
   */
  improving: Record<string, ImprovingAction>;
  /**
   * The prompts AI names the brand in only sometimes, with the platforms
   * (00803): the last 30 days, whatever the window. Null when unread. Read
   * with the rows, so their label never lands after them.
   */
  unsteady?: UnsteadyPrompts | null;
  /**
   * With `withoutAnswers`: the active prompts with no answers yet (Track
   * now), null when unread; undefined when not asked for.
   */
  withoutAnswers?: string[] | null;
  /**
   * With `first`: the table's column views (PROMPT-015a), null when unread
   * (today's columns). Undefined when not asked for.
   */
  tableViews?: PromptTableViews | null;
  /**
   * A brand over the page's threshold (`serverOver`): the table pages on the
   * server (tablePage), so the read answers this summary and no roster
   * (promptSets, visibility, positions empty). Set by /api/prompts/read.
   */
  server?: import('@/lib/prompt-table-page').PromptRosterSummary;
  /** With `server`: the table's first page, for the query the page sent. */
  serverPage?: import('@/lib/prompt-table-page').PromptTablePage;
}

/** What the page asks of getPromptsPageData besides the rows. */
export interface PromptsPageDataOptions {
  days?: number;
  from?: string;
  to?: string;
  region?: string;
  /**
   * The page's first read for the brand: the column views come with the
   * rows, so the table opens with its own columns, and no read of them
   * waits in Next's action queue before it.
   */
  first?: boolean;
  /** The active prompts with no answers yet, for Track now (admins and managers). */
  withoutAnswers?: boolean;
  /**
   * False: leave the volumes out (volumes: [], quota: null). Tracked
   * Prompts reads them on its own, alongside, so the rows never wait for the
   * volumes API, and a range change doesn't read them again.
   */
  volumes?: boolean;
}

/**
 * One consolidated server action for the Prompts page's first load.
 *
 * Next.js runs server actions sequentially — each is its own queued POST — so
 * the page's old three separate calls (volumes + prompt sets + visibility)
 * cost roughly their SUM on a cold load, with the suggestions card queued
 * behind them (the #313 lesson from Insights). This runs them in a real
 * server-side Promise.all: one round trip, genuinely parallel.
 *
 * Volumes come from the aeo-server and are the least reliable dependency, so
 * their failure degrades to an empty list instead of blanking the prompt
 * table — the page's core content must never be hostage to the volumes API.
 * The page says so (volumesDegraded) and reads them again on their own.
 *
 * The rest of the table's first view comes in the same Promise.all: the
 * Improve links under the Work chips, and on request the prompts with no
 * answers yet (Track now) and the column views. Each degrades to "unread"
 * alone. The page sends this read through /api/prompts/read, so it isn't
 * queued behind the menu's and the page's other server actions, and reads
 * the volumes there too, beside it (`volumes: false`).
 */
export async function getPromptsPageData(
  brandId: string,
  opts?: PromptsPageDataOptions,
): Promise<PromptsPageData> {
  // Only the visibility summaries are window- and location-scoped. Prompt
  // sets are the roster itself, and volumes are keyword-level estimates with
  // no date dimension, so neither changes with the selected range or the
  // selected location.
  const days = opts?.days ?? DEFAULT_PROMPT_RANGE_DAYS;
  const window = {
    from: opts?.from ?? new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString(),
    to: opts?.to,
  };
  // The plan-limit numbers aren't here: the usage cards read them from
  // GET /api/prompts/usage, which reads counters instead of counting prompts.
  const promptSetsRead = getPromptSets(brandId);
  // The table opens on the last 30 days, every location: a brand with many
  // prompts has those figures stored once a day (00630), as its 30 days of
  // answers are too many to read here. Any other window or location, and a
  // brand without fresh rows, reads the answers.
  const stored =
    !opts?.from && !opts?.to && !opts?.region && days === DEFAULT_PROMPT_RANGE_DAYS
      ? storedColumns(brandId, window, promptSetsRead).catch((err) => {
          console.error('[prompts] stored 30 days read failed, reading the answers:', err);
          return null;
        })
      : Promise.resolve(null);
  const [
    promptSets,
    [visibility, positionRows],
    volumesResult,
    improving,
    unsteady,
    withoutAnswers,
    tableViews,
  ] = await Promise.all([
    promptSetsRead,
    stored.then(
      (columns) =>
        columns ??
        Promise.all([
          // The visibility columns scan the window's answers too: a timeout
          // shows — in them, with a note, rather than blanking the table as if
          // the brand had no prompts.
          // With the period before, read beside it, for the Visibility
          // column's change; that read failing only leaves the change out.
          Promise.all([
            getPromptVisibilitySummaries(brandId, {
              days,
              from: opts?.from,
              to: opts?.to,
              region: opts?.region,
            }),
            previousVisibilityScores(brandId, window, opts?.region),
          ]).then(
            ([summaries, previous]) => ({
              summaries: withPreviousScores(summaries, previous),
              degraded: false,
            }),
            (err) => {
              console.error(
                '[prompts] visibility summaries fetch failed, rendering without them:',
                err,
              );
              return { summaries: {} as Record<string, PromptVisibilitySummary>, degraded: true };
            },
          ),
          // The Positions column scans every answer in the window and the one
          // before it. A timeout shows — in that column instead of failing the
          // table; the web deploying before 00153 falls back to 00123's rows.
          getPositionRows(brandId, window, opts?.region).catch((err) => {
            console.error(
              '[prompts] position summaries fetch failed, rendering without them:',
              err,
            );
            return noPositionRows();
          }),
        ] as const),
    ),
    opts?.volumes === false
      ? { volumes: [] as PromptVolume[], quota: null, degraded: false }
      : getPromptVolumes(brandId).then(
          (r) => ({ volumes: r.volumes, quota: r.quota ?? null, degraded: false }),
          (err) => {
            console.error('[prompts] volumes fetch failed, rendering without them:', err);
            return { volumes: [] as PromptVolume[], quota: null, degraded: true };
          },
        ),
    createClient()
      .then((supabase) => readBrandImprovingActions(supabase, brandId))
      .then(
        (byPrompt) => Object.fromEntries(byPrompt) as Record<string, ImprovingAction>,
        (err) => {
          console.error('[prompts] Improve actions read failed, rendering without them:', err);
          return {} as Record<string, ImprovingAction>;
        },
      ),
    getUnsteadyPrompts(brandId, opts?.region).catch((err: unknown) => {
      console.error('[prompts] unsteady prompts read failed, rendering without them:', err);
      return null;
    }),
    opts?.withoutAnswers
      ? createClient()
          .then((supabase) => readUnansweredPromptIds(supabase, brandId))
          .catch((err: unknown) => {
            console.error('[prompts] prompts without answers read failed:', err);
            return null;
          })
      : undefined,
    opts?.first
      ? getPromptTableViews(brandId).catch((err: unknown) => {
          console.error("[prompts] column views read failed, today's columns:", err);
          return null;
        })
      : undefined,
  ]);

  const positions: Record<string, PromptPositionCell> = {};
  for (const prompt of promptSets.flatMap((ps) => ps.prompts)) {
    const current = positionRows.current.get(prompt.id) ?? [];
    // A dot for every included engine the prompt tracks, plus any it has
    // answers from in the window, so the dots and the average agree.
    const platforms = positionRows.included.filter(
      (p) =>
        prompt.platforms.includes(p.id as AIPlatform) || current.some((r) => r.platform === p.id),
    );
    positions[prompt.id] = buildPositionCell(
      current,
      positionRows.previous.get(prompt.id) ?? [],
      platforms,
    );
  }

  return {
    promptSets,
    visibility: visibility.summaries,
    positions,
    volumes: volumesResult.volumes,
    quota: volumesResult.quota,
    volumesDegraded: volumesResult.degraded,
    visibilityDegraded: visibility.degraded,
    improving,
    unsteady,
    ...(withoutAnswers !== undefined ? { withoutAnswers } : {}),
    ...(tableViews !== undefined ? { tableViews } : {}),
  };
}

/** The prompts named only sometimes (00803); null on a database before it. */
async function getUnsteadyPrompts(
  brandId: string,
  region?: string,
): Promise<UnsteadyPrompts | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('unsteady_prompts', {
    p_brand_id: brandId,
    p_region: region || undefined,
  });
  if (error?.code === 'PGRST202') return null;
  if (error) throw new Error(error.message);
  return parseUnsteadyPrompts(data);
}

/**
 * The table's columns from the stored 30 days (00630): the visibility
 * figures and position sums as the two reads below give them, the rows of
 * the prompts added since they were stored read from those prompts' own
 * answers. Null when the brand has no rows from the last 36 hours (a brand
 * with few prompts never has), or more prompts were added since than one
 * read takes: the page then reads every answer, as before.
 */
async function storedColumns(
  brandId: string,
  window: { from: string; to?: string },
  promptSetsRead: Promise<PromptSet[]>,
): Promise<
  | readonly [
      { summaries: Record<string, PromptVisibilitySummary>; degraded: boolean },
      PositionRows,
    ]
  | null
> {
  const rows = await storedSummaryRows(
    brandId,
    window,
    promptSetsRead.then((sets) => sets.flatMap((ps) => ps.prompts)),
  );
  if (!rows) return null;

  const included = await includedPositionPlatforms(brandId);
  const summaries: Record<string, PromptVisibilitySummary> = {};
  for (const row of visibilityRowsFromSummaries(rows)) {
    summaries[row.prompt_id] = visibilityFigures(row);
  }
  // The 30 days before's scores, kept with the rows (00654), for the change.
  withPreviousScores(summaries, previousScoresFromSummaries(rows));
  const { current, previous } = positionRowsFromSummaries(rows);
  return [
    { summaries, degraded: false },
    included ? { included, current, previous } : noPositionRows(),
  ] as const;
}

/**
 * The stored 30 days' rows per prompt and platform (00630), with the rows
 * of the prompts added since read from their own answers. Null when the
 * brand has no rows from the last 36 hours, or more prompts were added
 * since than one read takes.
 */
async function storedSummaryRows(
  brandId: string,
  window: { from: string; to?: string },
  promptsRead: Promise<{ id: string; createdAt: string }[]>,
): Promise<PromptSummaryRow[] | null> {
  const supabase = await dbClient();
  const stored = await readStoredSummaries(supabase, brandId);
  if (!stored) return null;

  const added = promptsAddedSince(await promptsRead, stored.computed_at);
  if (added === null) return null;
  if (added.length === 0) return stored.rows;
  const ids = new Set(added);
  return [
    ...stored.rows.filter((r) => !ids.has(r.prompt_id)),
    ...(await liveSummaryRows(brandId, added, window)),
  ];
}

/**
 * The brand's stored rows: as columns (00716), a tenth of the time and a
 * quarter of the size for a large brand, or as rows on a database before it.
 */
async function readStoredSummaries(
  supabase: Awaited<ReturnType<typeof dbClient>>,
  brandId: string,
): Promise<Pick<StoredPromptSummaries, 'computed_at' | 'rows'> | null> {
  const args = { p_brand_id: brandId };
  const columnRead = await supabase.rpc('prompt_summaries_30d_columns', args);
  if (!columnRead.error) {
    const stored = columnRead.data as unknown as StoredPromptSummaryColumns | null;
    return stored
      ? { computed_at: stored.computed_at, rows: rowsFromColumns(stored.columns) }
      : null;
  }
  if (columnRead.error.code !== 'PGRST202') throw new Error(columnRead.error.message);
  const { data, error } = await supabase.rpc('prompt_summaries_30d_read', args);
  // A database before 00630 has no rows to read.
  if (error?.code === 'PGRST202') return null;
  if (error) throw new Error(error.message);
  return data as unknown as StoredPromptSummaries | null;
}

/** The same sums from the answers, for at most 500 prompts (prompt_summaries_live). */
async function liveSummaryRows(
  brandId: string,
  promptIds: string[],
  window: { from: string; to?: string },
): Promise<PromptSummaryRow[]> {
  const supabase = await dbClient();
  const before = previousWindow(window);
  const live = await supabase.rpc('prompt_summaries_live', {
    p_brand_id: brandId,
    p_prompt_ids: promptIds,
    p_prev_from: before.from,
    p_from: window.from,
    p_to: window.to ?? new Date().toISOString(),
  });
  if (live.error) throw new Error(live.error.message);
  return (live.data ?? []) as unknown as PromptSummaryRow[];
}

/** prompt_summaries_live calls the platform filter's read runs side by side. */
const PLATFORM_READS_AT_ONCE = 3;

/**
 * Tracked Prompts' platform filter: each prompt and platform's sums over
 * the table's window, from which the page shows one platform's Visibility,
 * Mentions, Citations, Positions and Performance places
 * (lib/prompt-platform-filter.ts). Read once, when a platform is first
 * picked, for every platform: picking another reads nothing more.
 *
 * The same sources as getPromptsPageData's, kept per platform: the stored
 * 30 days where the page would read them, else the answers through
 * prompt_summaries_live, 500 prompts a call. With a location picked only
 * the Positions sums are kept per platform and location
 * (prompt_position_summaries_json): the visibility sums come back null and
 * their columns read —. Reads only, through the member's session: RLS and
 * the functions' brand checks keep it to the member's organization.
 */
export async function getPromptPlatformFigures(
  brandId: string,
  opts?: { days?: number; from?: string; to?: string; region?: string },
): Promise<PlatformFigureRows> {
  if (!z.guid().safeParse(brandId).success) throw new Error('invalid');
  const days = opts?.days ?? DEFAULT_PROMPT_RANGE_DAYS;
  const window = {
    from: opts?.from ?? new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString(),
    to: opts?.to,
  };
  const record = (map: Map<string, PlatformPositionRow[]>) => Object.fromEntries(map);

  if (opts?.region) {
    const positions = await getPositionRows(brandId, window, opts.region);
    return {
      included: positions.included,
      visibility: null,
      current: record(positions.current),
      previous: record(positions.previous),
    };
  }

  const promptsRead = (async () => {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('prompt_sets')
      .select('prompts(id, created_at)')
      .eq('brand_id', brandId);
    if (error) throw new Error(error.message);
    return (data ?? []).flatMap((ps) =>
      ((ps.prompts ?? []) as { id: string; created_at: string }[]).map((p) => ({
        id: p.id,
        createdAt: p.created_at,
      })),
    );
  })();
  // Where getPromptsPageData reads the stored 30 days, so do these.
  const storedRead =
    !opts?.from && !opts?.to && days === DEFAULT_PROMPT_RANGE_DAYS
      ? storedSummaryRows(brandId, window, promptsRead).catch((err) => {
          console.error('[prompts] stored 30 days read failed, reading the answers:', err);
          return null;
        })
      : Promise.resolve(null);
  const [included, stored] = await Promise.all([includedPositionPlatforms(brandId), storedRead]);
  let rows = stored;
  if (!rows) {
    const ids = (await promptsRead).map((p) => p.id);
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += LIVE_SUMMARY_PROMPTS) {
      chunks.push(ids.slice(i, i + LIVE_SUMMARY_PROMPTS));
    }
    rows = [];
    for (let i = 0; i < chunks.length; i += PLATFORM_READS_AT_ONCE) {
      const reads = await Promise.all(
        chunks
          .slice(i, i + PLATFORM_READS_AT_ONCE)
          .map((chunk) => liveSummaryRows(brandId, chunk, window)),
      );
      rows.push(...reads.flat());
    }
  }
  const { current, previous } = positionRowsFromSummaries(rows);
  return {
    included: included ?? [],
    visibility: rows,
    current: record(current),
    previous: record(previous),
  };
}

/**
 * Tracked Prompts' Citation position column (#3646): each prompt's average
 * rank of the brand's first source among its answers' sources, over the
 * table's window and location, with the change against the period of the
 * same length before, and per platform. Only the platforms the plan
 * includes count, as in Positions. Read when the column shows, through the
 * member's session: the function checks brand access.
 */
export async function getPromptCitationPositions(
  brandId: string,
  opts?: { days?: number; from?: string; to?: string; region?: string },
): Promise<Record<string, CitationPositionSummary>> {
  if (!z.guid().safeParse(brandId).success) throw new Error('invalid');
  const days = opts?.days ?? DEFAULT_PROMPT_RANGE_DAYS;
  const window = {
    from: opts?.from ?? new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString(),
    to: opts?.to,
  };
  const before = previousWindow(window);
  const supabase = await dbClient();
  const [included, rows] = await Promise.all([
    includedPositionPlatforms(brandId),
    readCitationPositions(supabase, {
      brandId,
      from: window.from,
      to: window.to ?? new Date().toISOString(),
      prevFrom: before.from,
      regions: opts?.region ? [opts.region] : null,
      byPrompt: true,
    }),
  ]);
  if (!included) return {};
  return citationPositionsByPrompt(rows, new Set(included.map((p) => p.id)));
}

/**
 * Each prompt's AI Visibility Score over the period just before the window,
 * as long, for the Visibility column's change (owner, 22 Dec 2026): the
 * same read as the window's, over that period. Null when the read fails,
 * so the column shows no change rather than failing the table.
 */
async function previousVisibilityScores(
  brandId: string,
  window: { from: string; to?: string },
  region?: string,
): Promise<Map<string, number | null> | null> {
  const before = previousWindow(window);
  try {
    const summaries = await getPromptVisibilitySummaries(brandId, {
      from: before.from,
      to: before.to,
      region,
    });
    // A prompt with no answers then is absent: it shows no change.
    return new Map(Object.entries(summaries).map(([id, s]) => [id, s.score]));
  } catch (err) {
    console.error('[prompts] previous visibility read failed, no change shown:', err);
    return null;
  }
}

interface PositionRows {
  included: { id: string; label: string }[];
  current: Map<string, PlatformPositionRow[]>;
  previous: Map<string, PlatformPositionRow[]>;
}

/** No position data: every prompt's Positions cell reads —. */
function noPositionRows(): PositionRows {
  return { included: [], current: new Map(), previous: new Map() };
}

/**
 * Per-prompt, per-engine position sums for the Positions column: the window
 * on screen and the period of the same length just before it, for the trend.
 * Only engines the brand's plan includes count (the org's, Growth's on the
 * demo brand), as in the Positions panel.
 */
async function getPositionRows(
  brandId: string,
  window: { from: string; to?: string },
  region?: string,
): Promise<PositionRows> {
  const before = previousWindow(window);
  const [included, current, previous] = await Promise.all([
    includedPositionPlatforms(brandId),
    positionSums(brandId, window, region),
    positionSums(brandId, before, region),
  ]);
  if (!included) return noPositionRows();
  return { included, current, previous };
}

/**
 * The engines the brand's plan includes (the org's, Growth's on the demo
 * brand), as the Positions panel counts them; null without a brand.
 */
async function includedPositionPlatforms(
  brandId: string,
): Promise<{ id: string; label: string }[] | null> {
  // dbClient: the member's session, or the service role the MCP's
  // get_prompt_locations scopes it with (withDbClient), the brand checked.
  const supabase = await dbClient();
  const { data: brand, error } = await supabase
    .from('brands')
    .select(
      `organization_id, is_demo, organizations!brands_organization_id_fkey(${ORG_PLAN_COLUMNS})`,
    )
    .eq('id', brandId)
    .maybeSingle();
  // The column then reads —: said here, so a broken read doesn't pass for no data.
  if (error)
    console.error('[prompts] brand plan read failed, positions without engines:', error.message);
  if (!brand?.organization_id) return null;
  const org = Array.isArray(brand.organizations) ? brand.organizations[0] : brand.organizations;
  const plan = effectivePlanForBrand(planFromOrgRow(org ?? null), brand.is_demo === true);
  return POSITION_PLATFORMS.filter((p) => platformAccess(plan, p.id).state === 'included').map(
    (p) => ({ id: p.id as string, label: p.label as string }),
  );
}

/**
 * Each tracked prompt's figures in each of `regions` (PROMPT-015b): the
 * same reads the table uses for one location, once per location, side by
 * side, so a location's column equals the table filtered to it. Keyed by
 * prompt id, then location code; a prompt with no answers in a location
 * has no cell there.
 */
export async function getPromptLocationMatrix(
  brandId: string,
  opts: { days?: number; from?: string; to?: string; regions: string[] },
): Promise<Record<string, Record<string, PromptLocationCell>>> {
  const regions = [...new Set(opts.regions.filter(isValidLocation))].slice(0, MATRIX_REGIONS);
  if (!z.guid().safeParse(brandId).success) throw new Error('invalid');
  const days = opts.days ?? DEFAULT_PROMPT_RANGE_DAYS;
  const window = {
    from: opts.from ?? new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString(),
    to: opts.to,
  };
  // One round of reads, but at most MATRIX_READS_AT_ONCE of the heavy ones
  // (two per location) at a time: twelve locations at once squeezed the
  // database.
  const limit = createLimiter(MATRIX_READS_AT_ONCE);
  const [platforms, reads] = await Promise.all([
    includedPositionPlatforms(brandId),
    Promise.all(
      regions.map((region) =>
        Promise.all([
          limit(() =>
            getPromptVisibilitySummaries(brandId, { days, from: opts.from, to: opts.to, region }),
          ),
          limit(() => positionSums(brandId, window, region)).catch((err) => {
            console.error('[prompts] location position sums failed:', err);
            return new Map<string, PlatformPositionRow[]>();
          }),
        ]),
      ),
    ),
  ]);
  const included = platforms ?? [];
  const cells: Record<string, Record<string, PromptLocationCell>> = {};
  regions.forEach((region, i) => {
    const [visibility, positions] = reads[i];
    for (const [promptId, vis] of Object.entries(visibility)) {
      (cells[promptId] ??= {})[region] = {
        score: vis.score,
        mentions: vis.totalMentions,
        citations: vis.totalCitations,
        position: buildPositionCell(positions.get(promptId) ?? [], [], included).avg,
        runs: vis.runs,
      };
    }
  });
  return cells;
}

/** A prompt and platform's sums, as prompt_position_summaries_json (00153) returns them. */
interface PositionSummaryRow {
  prompt_id: string;
  platform: string;
  runs: number;
  mention_answers: number;
  position_sum: number;
  position_count: number;
  entity_sum: number;
  entity_count: number;
}

async function positionSums(
  brandId: string,
  window: { from: string; to?: string },
  region?: string,
): Promise<Map<string, PlatformPositionRow[]>> {
  const supabase = await dbClient();
  // One jsonb array (00153). A busy brand's 30 or 90 days come to thousands
  // of prompt × platform rows, past PostgREST's 1000-row cap, which dropped
  // the rest and left most prompts reading —; a single value isn't cut, so
  // one call reads them all at the aggregate's own cost.
  const { data, error } = await supabase.rpc('prompt_position_summaries_json', {
    p_brand_id: brandId,
    p_date_from: window.from,
    p_date_to: window.to ?? undefined,
    p_region: region ?? undefined,
  });
  let rows: PositionSummaryRow[];
  if (error?.code === 'PGRST202') {
    // The web deployed before 00153 was applied: 00123's rows, as before,
    // which only a brand past 1000 prompt × platform rows loses any of.
    const legacy = await supabase.rpc('prompt_position_summaries', {
      p_brand_id: brandId,
      p_date_from: window.from,
      p_date_to: window.to ?? undefined,
      p_region: region ?? undefined,
    });
    if (legacy.error) throw new Error(legacy.error.message);
    rows = legacy.data ?? [];
  } else if (error) {
    throw new Error(error.message);
  } else {
    // Null when the caller isn't a member of the brand's organization.
    rows = (data ?? []) as unknown as PositionSummaryRow[];
  }

  const byPrompt = new Map<string, PlatformPositionRow[]>();
  for (const row of rows) {
    const list = byPrompt.get(row.prompt_id) ?? [];
    list.push({
      platform: row.platform,
      runs: Number(row.runs ?? 0),
      mentionAnswers: Number(row.mention_answers ?? 0),
      positionSum: Number(row.position_sum ?? 0),
      positionCount: Number(row.position_count ?? 0),
      entitySum: Number(row.entity_sum ?? 0),
      entityCount: Number(row.entity_count ?? 0),
    });
    byPrompt.set(row.prompt_id, list);
  }
  return byPrompt;
}

/** How many prompts the brand tracks — the count beside Tracked Prompts in the sidebar (PROMPT-001). */
export async function getTrackedPromptCount(brandId: string): Promise<number> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from('prompts')
    .select('id, prompt_sets!inner(brand_id)', { count: 'exact', head: true })
    .eq('prompt_sets.brand_id', brandId);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/**
 * The brand's tracked prompts as Today counts them (UX audit CP-03,
 * decision D4): the active ones only. A paused prompt, and one waiting for a
 * spot under the plan's limit (00535), is left out.
 */
export async function getActivePromptCount(brandId: string): Promise<number> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from('prompts')
    .select('id, prompt_sets!inner(brand_id)', { count: 'exact', head: true })
    .eq('prompt_sets.brand_id', brandId)
    .eq('is_active', true);
  if (error) throw new Error(error.message);
  return count ?? 0;
}
