import type { dbClient } from '@/lib/supabase/scoped';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { promptPlatformsAllowed } from '@/lib/guards/plan-row';
import { ALL_MODELS, ALL_SCRAPERS } from '@/config/prompt-options';
import { getOrgLocationUsage, locationLimitMessage } from '@/lib/prompt-locations';
import { isValidLocation, locationCode } from '@/lib/region';
import { brandSetIds } from '@/lib/prompt-pause';
import { TRIAL_RIGHT, trialPromptRoom } from '@/lib/account-trial-room';
import { NO_TOPICS, NO_TOPICS_MESSAGE, brandHasTopics } from '@/lib/topics-required';
import type { Plan } from '@/config/plans';
import { parseFunnelStage, type FunnelStage } from '@/lib/funnel-stages';
import { askNewPromptVolumes } from '@/lib/new-prompt-volumes';
import { normalizeTags } from '@/lib/prompt-tags';
import { validPromptOrigin, type PromptOrigin } from '@/lib/prompt-origin';
import { readAllRpcRows } from '@/lib/supabase/rpc-pages';

/**
 * Saving new prompts for a brand (PROMPT-005's import, Chat's and MCP's
 * add_prompts), written with the client it is given: the person's own
 * (row-level security decides, lib/actions/prompt) or the service role once
 * the caller's role and brand are checked (MCP, lib/mcp/tracking-writes).
 * The first run is the caller's: it needs the person's session. Plain server
 * module, so nothing here is a Server Action of its own.
 */

export type Client = Awaited<ReturnType<typeof dbClient>>;

/** A prompt's text as two are compared: case and spacing aside (the natural key, CHAT-20 §11c). */
export const textKey = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ');

export function filterByPlan(plan: Plan, platforms: string[], models: string[]) {
  // On a plan with tracking slots, a platform with none is left out (00564).
  const allowedScrapers = promptPlatformsAllowed(plan) ?? new Set(ALL_SCRAPERS.map((s) => s.id));
  const allowedModels = plan.limits.allowedModels
    ? new Set(plan.limits.allowedModels)
    : new Set(ALL_MODELS.map((m) => m.id));
  return {
    platforms: platforms.filter((p) => allowedScrapers.has(p)),
    models: models.filter((m) => allowedModels.has(m)),
  };
}

/**
 * What a new prompt is tracked on when nobody picked (owner, 2026-12-23):
 * every platform the plan includes (the ones with tracking slots where the
 * plan has them), never another prompt's. No API models unless the plan
 * names them. The screens ask first and send their pick; this is for the
 * paths that can't ask (Chat, MCP) and callers that send none.
 */
export function planPromptEngines(plan: Plan): { platforms: string[]; models: string[] } {
  const allowed = promptPlatformsAllowed(plan);
  const platforms = (allowed ? [...allowed] : ALL_SCRAPERS.map((s) => s.id)).filter(
    (p) => p !== 'chatgpt-shopping',
  );
  return { platforms, models: plan.limits.allowedModels ? [...plan.limits.allowedModels] : [] };
}

/**
 * Shopping tracking is opt-in per brand (#155). Every prompt write must pass
 * through this: with the pref OFF, `chatgpt-shopping` is stripped no matter
 * where it came from — the pickers offer the full engine list, and inherited
 * defaults (fan-out Track copies the latest prompt's platforms) would
 * otherwise keep leaking paid shopping scrapes onto brands that can't even
 * see the data.
 */
export function stripShoppingWhenDisabled(
  platforms: string[],
  shoppingEnabled: boolean | null | undefined,
): string[] {
  return shoppingEnabled ? platforms : platforms.filter((p) => p !== 'chatgpt-shopping');
}

/**
 * `region` is the location new prompts start at — the brand's country, or
 * its state when one is set (#691). The brand's state is a DEFAULT here, not
 * a tracking-time override: the worker targets each prompt's own locations,
 * so a brand-wide setting that silently won over them would leave two
 * sources of truth for the same question.
 */
export async function getBrandContext(
  supabase: Client,
  brandId: string,
): Promise<{ organizationId: string; region: string }> {
  const { data } = await supabase
    .from('brands')
    .select('organization_id, region, state')
    .eq('id', brandId)
    .single();

  if (!data?.organization_id) throw new Error('Brand not found');
  const country = (data.region as string | null) ?? 'US';
  const candidate = locationCode(country, data.state as string | null);
  return {
    organizationId: data.organization_id as string,
    region: isValidLocation(candidate) ? candidate : country,
  };
}

/**
 * After a change that adds tracking (a new or resumed prompt, more locations),
 * the platforms past their tracking slots wait, newest first (00564). Logged,
 * never thrown: the change itself is saved.
 */
export async function settleOrgSlots(orgId: string, plan?: Plan): Promise<void> {
  try {
    // Loaded here: it opens the service-role client, which a page that only
    // reads prompts never needs.
    const { settleSlots } = await import('@/lib/prompt-capacity');
    await settleSlots(orgId, (plan ?? (await getOrgPlan(orgId))).slots);
  } catch (err) {
    console.error('[slots] Settling tracking slots failed:', err);
  }
}

export interface ImportPromptRow {
  /** Index in the preview's importable list, echoed back for the imported ones. */
  idx: number;
  text: string;
  topic: string | null;
  /**
   * The topic by its id, when the caller has it (Chat, Generate by topic): never
   * matched or made by name. Only one of this brand's topics; any other id counts as none.
   */
  topicId?: string;
  platforms: string[];
  models: string[];
  regions: string[];
  /** The funnel stage it was written for ("By topic"), kept on the prompt (00610). */
  funnelStage?: FunnelStage | null;
  /** Custom tags (a file's Tags column), kept on the prompt (00634); at most 10. */
  tags?: string[];
  /** Where it was added from, kept on the prompt (prompts.added_from, 00751). */
  addedFrom?: PromptOrigin | null;
}

/** One saved row: tracked, or waiting for a spot when the plan's locations ran out. */
export interface ImportedPromptRow {
  idx: number;
  id: string;
  waiting?: boolean | null;
}

export type ImportPromptRowsResult =
  | {
      imported: ImportedPromptRow[];
      /** Rows not saved because the brand already tracks the text, or an earlier row had it. */
      duplicates: number;
    }
  | { error: string; code?: typeof NO_TOPICS | typeof TRIAL_RIGHT };

/**
 * The brand's prompt set, its oldest, made now when it has none: a brand
 * whose setup saved no prompts gets its first ones from Prompt Suggestions.
 */
export async function ensurePromptSet(
  supabase: Client,
  brandId: string,
): Promise<{ id: string } | { error: string }> {
  const { data: set, error } = await supabase
    .from('prompt_sets')
    .select('id')
    .eq('brand_id', brandId)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) return { error: error.message };
  if (set?.id) return { id: set.id as string };
  const { data: created, error: setErr } = await supabase
    .from('prompt_sets')
    .insert({ brand_id: brandId, name: 'Prompts' })
    .select('id')
    .single();
  if (setErr || !created) return { error: setErr?.message ?? 'Failed to create a prompt set.' };
  return { id: created.id as string };
}

/**
 * The bulk import's write (PROMPT-005). The rows are checked again here
 * (text, locations, duplicates, plan engines) because the caller is not
 * trusted, then written by one locked database call that stops at the plan's
 * tracked-location cap (import_prompts, 00122). New topics are created first,
 * without touching the brand's existing ones. A brand with no topic yet gets
 * `no_topics`. Past the limit, the rest are saved waiting for a spot
 * (p_over_limit 'wait', 00535). Tracking slots are settled after; the first
 * run is the caller's.
 */
export async function importPromptRowsWith(
  supabase: Client,
  brandId: string,
  rows: ImportPromptRow[],
  /** Picked toward a new brand's first 25: asked at once after its first day too. */
  { untilGoal = false }: { untilGoal?: boolean } = {},
): Promise<ImportPromptRowsResult> {
  // Prompts are grouped under topics: a brand without one adds a topic first,
  // even when the file names topics of its own.
  if (!(await brandHasTopics(supabase, brandId))) {
    return { error: NO_TOPICS_MESSAGE, code: NO_TOPICS };
  }

  const set = await ensurePromptSet(supabase, brandId);
  if ('error' in set) return { error: set.error };
  const promptSetId = set.id;

  const { organizationId: orgId } = await getBrandContext(supabase, brandId);
  const [plan, { data: brandRow }, existingRead, { data: topicRows }] = await Promise.all([
    getOrgPlan(orgId, supabase),
    supabase.from('brands').select('shopping_mode_enabled').eq('id', brandId).single(),
    // Every text the brand tracks, page by page: PostgREST returns at most
    // 1,000 rows a request, and a brand with more would let duplicates in.
    readAllRpcRows<{ text: string }>((from, to) =>
      supabase
        .from('prompts')
        .select('text, prompt_sets!inner(brand_id)')
        .eq('prompt_sets.brand_id', brandId)
        .order('id', { ascending: true })
        .range(from, to),
    ).then(
      (rows) => ({ rows, error: null }),
      (err: Error) => ({ rows: [], error: err }),
    ),
    supabase.from('topics').select('id, name').eq('brand_id', brandId),
  ]);
  if (existingRead.error) return { error: existingRead.error.message };
  const shopping = !!brandRow?.shopping_mode_enabled;
  const keyOf = textKey;
  const seen = new Set(existingRead.rows.map((p) => keyOf(p.text)));
  let duplicates = 0;
  const topicIds = new Map((topicRows ?? []).map((t) => [keyOf(t.name as string), t.id as string]));
  // A topic by its id only when it is one of this brand's, under its name now
  // (renamed since the caller read it). Any other id counts as none: the row
  // goes by its name, as one without an id does.
  const topicNames = new Map((topicRows ?? []).map((t) => [t.id as string, t.name as string]));

  const valid = rows.flatMap((r) => {
    const text = r.text.trim().replace(/\s+/g, ' ');
    if (!text || text.length > 500) return [];
    if (seen.has(keyOf(text))) {
      duplicates += 1;
      return [];
    }
    seen.add(keyOf(text));
    const regions = [...new Set(r.regions.map((c) => c.trim().toUpperCase()))].filter(
      isValidLocation,
    );
    if (regions.length === 0) return [];
    const filtered = filterByPlan(plan, r.platforms, r.models);
    const platforms = shopping
      ? Array.from(new Set([...filtered.platforms, 'chatgpt-shopping']))
      : stripShoppingWhenDisabled(filtered.platforms, false);
    if (platforms.length === 0 && filtered.models.length === 0) return [];
    const topicId = r.topicId && topicNames.has(r.topicId) ? r.topicId : undefined;
    const topic = topicId ? topicNames.get(topicId)! : r.topic;
    return [{ ...r, text, regions, platforms, models: filtered.models, topic, topicId }];
  });

  // A trial given by hand adds so many prompts in all: the first ones that fit.
  const room = await trialPromptRoom(plan.limits, orgId);
  if (room === 0 && valid.length > 0) {
    return { error: "This trial's prompts are all added.", code: TRIAL_RIGHT };
  }
  const clean = room === null ? valid : valid.slice(0, room);

  // New topics, once each, alongside the brand's existing ones.
  const newTopics = [
    ...new Map(
      clean
        .filter((r) => r.topic && !r.topicId && !topicIds.has(keyOf(r.topic)))
        .map((r) => [keyOf(r.topic!), r.topic!.trim().slice(0, 60)]),
    ).values(),
  ];
  if (newTopics.length) {
    const { data: created, error } = await supabase
      .from('topics')
      .insert(newTopics.map((name) => ({ brand_id: brandId, name, is_active: true })))
      .select('id, name');
    if (error) return { error: error.message };
    for (const t of created ?? []) topicIds.set(keyOf(t.name as string), t.id as string);
  }

  const { data: inserted, error } = await supabase.rpc('import_prompts', {
    p_prompt_set_id: promptSetId,
    p_organization_id: orgId,
    p_max_locations: plan.limits.maxPrompts,
    p_over_limit: 'wait',
    p_rows: clean.map((r) => ({
      idx: r.idx,
      text: r.text,
      category: r.topic?.trim() ?? '',
      topic_id: r.topicId ?? (r.topic ? (topicIds.get(keyOf(r.topic)) ?? '') : ''),
      platforms: r.platforms,
      models: r.models,
      regions: r.regions,
      // Unknown to import_prompts before 00610, and so left out there.
      funnel_stage: parseFunnelStage(r.funnelStage) ?? '',
      // Unknown to import_prompts before 00634, and so left out there.
      tags: normalizeTags(r.tags ?? []),
      // Unknown to import_prompts before 00751, and so left out there.
      ...(validPromptOrigin(r.addedFrom)
        ? { added_from: { ...validPromptOrigin(r.addedFrom) } }
        : {}),
    })),
  });
  if (error) return { error: error.message };

  // Platforms past their tracking slots wait before the first run.
  await settleOrgSlots(orgId, plan);
  // Their keyword analysis (funnel stage, Demand) within minutes, and on the
  // brand's first day their first answers too.
  if (inserted?.length) {
    await askNewPromptVolumes(brandId, { firstPicks: true, ...(untilGoal && { untilGoal }) });
  }
  return { imported: (inserted ?? []) as ImportedPromptRow[], duplicates };
}

export type AddTopicPromptsResult =
  | {
      ok: true;
      /** partial: some weren't added (CHAT-20 §11a), each with why. */
      code: 'ok' | 'partial';
      /** Tracked from now on. */
      added: { id: string; text: string }[];
      /**
       * Saved waiting for a spot, not tracked: the plan's prompt locations
       * ran out. The person picks which to track once a spot is free (Tracked Prompts).
       * Absent when none waits.
       */
      waiting?: { id: string; text: string }[];
      skipped: { text: string; reason: 'duplicate' | 'plan_limit' | 'invalid' }[];
      analysisStarted: boolean;
    }
  | {
      ok: false;
      reason: 'forbidden_role' | 'not_found' | 'duplicate' | 'quota_exceeded' | 'failed';
      message: string;
    };

/**
 * Add prompts to one of a brand's topics (Chat's and MCP's add_prompts,
 * CHAT-20 §9 row 20), after the caller has checked the role. The topic comes
 * first: one of the brand's active topics, by its id (a new one is
 * add_topic's). Each prompt is tracked on `engines` (the platforms the
 * person picked), else every platform the plan includes (planPromptEngines),
 * at the brand's location,
 * through importPromptRowsWith. A text the brand already tracks is skipped
 * (the natural key, §11c). `startRuns` submits the tracked ones for their
 * first run and says whether it started; without it they wait for the next
 * scheduled run. `origin`: where the texts come from, kept on each prompt;
 * the ones in `suggested` are stored suggestions the caller marks added, and
 * are read through those instead.
 */
export async function addTopicPromptsWith(
  supabase: Client,
  brandId: string,
  topicId: string,
  texts: string[],
  startRuns?: (promptIds: string[]) => Promise<boolean>,
  engines?: { platforms: string[]; models?: string[] },
  origin?: { source: 'chat' | 'mcp' | 'topic'; suggested?: readonly string[] },
): Promise<AddTopicPromptsResult> {
  const { data: topic, error: topicError } = await supabase
    .from('topics')
    .select('id, name')
    .eq('id', topicId)
    .eq('brand_id', brandId)
    .eq('is_active', true)
    .maybeSingle();
  if (topicError) return { ok: false, reason: 'failed', message: topicError.message };
  if (!topic) {
    return {
      ok: false,
      reason: 'not_found',
      message: "That topic isn't one of this brand's topics. Add the topic first.",
    };
  }

  const sets = await brandSetIds(supabase, brandId);
  const existingRead = sets.length
    ? await supabase.from('prompts').select('text').in('prompt_set_id', sets)
    : { data: [], error: null };
  if (existingRead.error) {
    return { ok: false, reason: 'failed', message: existingRead.error.message };
  }

  const { organizationId, region } = await getBrandContext(supabase, brandId);
  const { platforms, models } =
    engines && engines.platforms.length + (engines.models?.length ?? 0) > 0
      ? { platforms: engines.platforms, models: engines.models ?? [] }
      : planPromptEngines(await getOrgPlan(organizationId, supabase));
  const tracked = new Set(
    ((existingRead.data ?? []) as { text: string }[]).map((p) => textKey(p.text)),
  );
  const addedFrom = origin && {
    source: origin.source,
    ...(origin.source === 'topic' ? { detail: topic.name as string } : {}),
  };
  const suggested = new Set((origin?.suggested ?? []).map(textKey));
  const rows: ImportPromptRow[] = [];
  const skipped: Extract<AddTopicPromptsResult, { ok: true }>['skipped'] = [];
  for (const raw of texts) {
    const text = raw.trim().replace(/\s+/g, ' ');
    if (!text || text.length > 500) skipped.push({ text: raw, reason: 'invalid' });
    else if (tracked.has(textKey(text))) skipped.push({ text, reason: 'duplicate' });
    else {
      tracked.add(textKey(text));
      rows.push({
        idx: rows.length,
        text,
        // The topic by its id: a brand may have another, paused or not, of the same name.
        topic: topic.name as string,
        topicId: topic.id as string,
        platforms,
        models,
        regions: [region],
        ...(addedFrom && !suggested.has(textKey(text)) ? { addedFrom } : {}),
      });
    }
  }
  if (rows.length === 0) {
    return skipped.every((s) => s.reason === 'duplicate')
      ? { ok: false, reason: 'duplicate', message: 'The brand already tracks these prompts.' }
      : { ok: false, reason: 'failed', message: 'There was no prompt text to add.' };
  }

  const result = await importPromptRowsWith(supabase, brandId, rows);
  if ('error' in result) return { ok: false, reason: 'failed', message: result.error };
  const saved = result.imported.map((r) => ({ ...r, text: rows[r.idx].text }));
  const added = saved.filter((p) => !p.waiting).map(({ id, text }) => ({ id, text }));
  const waiting = saved.filter((p) => p.waiting).map(({ id, text }) => ({ id, text }));
  const savedIdx = new Set(result.imported.map((r) => r.idx));
  // What the locked write left out: the plan's locations ran out.
  for (const row of rows) {
    if (!savedIdx.has(row.idx)) skipped.push({ text: row.text, reason: 'plan_limit' });
  }
  if (added.length === 0 && waiting.length === 0) {
    const [plan, usage] = await Promise.all([
      getOrgPlan(organizationId, supabase),
      getOrgLocationUsage(supabase, organizationId),
    ]);
    return {
      ok: false,
      reason: 'quota_exceeded',
      message:
        locationLimitMessage(plan, usage.total, 1) ??
        "Your plan's prompt locations are used up, so no prompt was added.",
    };
  }
  // Only the tracked ones get a first run: a waiting prompt isn't tracked.
  const analysisStarted =
    startRuns && added.length > 0 ? await startRuns(added.map((p) => p.id)) : false;
  return {
    ok: true,
    code: skipped.length > 0 ? 'partial' : 'ok',
    added,
    ...(waiting.length > 0 && { waiting }),
    skipped,
    analysisStarted,
  };
}
