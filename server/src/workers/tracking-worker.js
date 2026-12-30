/**
 * Tracking job processor.
 * Fetches brand data, runs prompts through AI models / scrapers, stores results.
 */

import { runPrompt } from '../lib/ai-tracker.js';
import { answerSentiment } from '../lib/answer-sentiment.js';
import {
  providerFor,
  supportedCountries as providerCountryLists,
  unavailablePlatforms,
} from '../lib/answer-providers/index.js';
import { chatgptFanoutDue, chatgptFanoutMode } from '../lib/chatgpt-fanout.js';
import { parseResponse, countBrandMentions } from '../lib/response-parser.js';
import supabaseAdmin from '../config/supabase.js';
import { loadTrackedCompetitors } from '../lib/competitor-aliases.js';
import { readBrandAliases } from '../lib/brand-aliases-read.js';
import { hasFeature, getPlan, isCloud, applyNoCardTrial } from '../config/plans.js';
import { applyPlanOverrides, applyTrialAiBudget } from '../lib/plan-guard.js';
import { generateContentOpportunities } from '../lib/opportunity-generator.js';
import { autoSuggestPrompts, firstSuggestPrompts } from '../lib/auto-prompt-suggestions.js';
import { writeLaterParts } from '../lib/prompt-fill.js';
import { firstTopicIdeas } from '../lib/topic-ideas.js';
import { sweepBudgetCheck } from '../lib/sweep-ai-budget.js';
import { recordJobUnits } from '../lib/automation-jobs.js';
import { refreshPromptClusters } from '../lib/prompt-clusters.js';
import { refreshSitePages } from '../lib/site-pages.js';
import { updateTargetUrlStats } from '../lib/target-url-stats.js';
import { persistCitationRows } from '../lib/citation-rows.js';
import { languageColumns, trackedNames } from '../lib/answer-language.js';
import { persistShoppingCards, resultRow } from '../lib/cloro-result-handler.js';
import { isUnknownCity, locationsForModels, locationsForScraper } from '../lib/locations.js';
import { supportedLocations } from '../lib/cloro-countries.js';
import { settleTrackingRun } from '../lib/run-settlement.js';
import {
  FIRST_RUN_LATE_POLL_MS,
  isFirstDay,
  isFirstRun,
  progressiveRollups,
} from '../lib/first-run-rollups.js';
import { flushOutOfRunRollups, noteOutOfRunAnswer } from '../lib/out-of-run-rollups.js';
import { effectiveMaxDailyRuns, promptRuns, runZoneOf, runsDueNow } from '../lib/daily-runs.js';
import { slottedPlatforms } from '../config/tracking-slots.js';
import { answerKey, answeredTodayKeys } from '../lib/answered-today.js';
import { runPromptsFor, weeklyTrackingAllowed } from '../lib/weekly-tracking.js';
import { claimAnswers } from '../lib/answer-claims.js';
import { readActivePrompts } from '../lib/active-prompts.js';
import { modelConcurrency, settlePool } from '../lib/concurrency.js';
import logger from '../lib/logger.js';
import { noteProviderRefusal } from '../lib/provider-usage.js';
import { queueFanoutIntents } from '../lib/fanout-intent-cache.js';
import { missReasonOf, recordMiss } from '../lib/tracking-misses.js';
import {
  catchUpSkips,
  missKey,
  readTodayMisses,
  STALE_PENDING_MS,
} from '../lib/tracking-catch-up.js';

/** The platforms the API models' answers are stored under (resolveModelPlatform). */
const API_MODEL_PLATFORMS = new Set(['claude', 'gemini', 'chatgpt']);
/** The same, as a PostgREST list for `.not('platform', 'in', …)`. */
const API_MODEL_PLATFORM_LIST = `(${[...API_MODEL_PLATFORMS].join(',')})`;

function resolveModelPlatform(model) {
  if (model.startsWith('claude-')) return 'claude';
  if (model.startsWith('gemini-')) return 'gemini';
  return 'chatgpt';
}

/**
 * The platforms a prompt should actually be run against.
 *
 * Prompts keep whatever platform ids they were saved with, so the stored array
 * cannot be trusted at run time: a brand may have turned Shopping off since,
 * and a platform may be down. Both are filtered here rather than at the picker,
 * because every id that survives becomes a paid submission to the answer
 * provider.
 *
 * `slotted` (the cloud) is the set of platforms the workspace's plan and
 * bought tracking slots cover (slottedPlatforms): a platform outside it is
 * never run, whatever the prompt says. ChatGPT Shopping runs beside ChatGPT
 * and has no slots of its own. Null or absent: nothing is limited (self-host).
 */
export function runnablePlatforms(platforms, { shoppingEnabled, slotted } = {}) {
  return (platforms ?? []).filter(
    (platform) =>
      !unavailablePlatforms().includes(platform) &&
      (shoppingEnabled || platform !== 'chatgpt-shopping') &&
      (!slotted || platform === 'chatgpt-shopping' || slotted.has(platform)),
  );
}

/**
 * The organization row the worker plans a run with: its plan, overrides and
 * bought tracking slots. Before 00564 is applied add_on_slots doesn't exist;
 * the row is read again without it, so a deploy that runs ahead of the
 * migration keeps tracking (with only the plan's own platforms).
 */
export async function loadOrgPlanRow(orgId) {
  const read = (columns) =>
    supabaseAdmin.from('organizations').select(columns).eq('id', orgId).single();
  // The no-card trial's columns too (00582): its plan is the trial's.
  const trial =
    'subscription_status, trial_without_card, no_card_trial_plan, no_card_trial_extended_at';
  // Runs per day (00638): what staff allowed; 1 where the column isn't there yet.
  // Weekly tracking (00659): staff's override; the plan's where it isn't there yet.
  const { data, error } = await read(
    `plan, plan_overrides, add_on_slots, max_daily_runs, weekly_tracking, ${trial}`,
  );
  if (!error) return data;
  if (/weekly_tracking/.test(error.message ?? '')) {
    const again = await read(`plan, plan_overrides, add_on_slots, max_daily_runs, ${trial}`);
    if (again.data) return { ...again.data, weekly_tracking: null };
  }
  if (/max_daily_runs/.test(error.message ?? '')) {
    const again = await read(`plan, plan_overrides, add_on_slots, ${trial}`);
    if (again.data) return { ...again.data, max_daily_runs: 1 };
  }
  if (/add_on_slots/.test(error.message ?? '')) {
    const again = await read(`plan, plan_overrides, ${trial}`);
    return again.data ? { ...again.data, add_on_slots: {} } : null;
  }
  return null;
}

/**
 * The plan a run tracks with, as the API's plan-guard reads it: the plan,
 * its overrides, and a free trial without a card (00582), whose Growth start
 * also tracks Google AI Overviews. Without the trial, every AI Overviews
 * task of a Growth-started trial was dropped as unslotted.
 */
export function runPlan(org) {
  return applyNoCardTrial(applyPlanOverrides(getPlan(org?.plan), org), org);
}

/**
 * Whether ChatGPT Shopping is run for a brand: its Shopping mode is on, and
 * its plan has the Shopping page (`shopping_analytics`) that shows the
 * results. On a plan without it, every ChatGPT Shopping task would be a paid
 * Cloro submission nobody can see. `plan` is null on self-host, where every
 * feature is on.
 */
export function shoppingTracked(brand, plan) {
  return Boolean(brand?.shopping_mode_enabled) && (!plan || hasFeature(plan, 'shopping_analytics'));
}

/**
 * PostgREST silently caps an un-paginated select at 1000 rows, so reading a
 * brand's pending tasks in one request under-reports any run that submitted
 * more than that (#714). Page through instead.
 *
 * Exported for the test that pins the paging behaviour; `fetchPage(offset)`
 * resolves to `{ data, error }` exactly as a PostgREST range query does.
 */
export const PENDING_PAGE_SIZE = 1000;

export async function fetchAllPendingRows(fetchPage, pageSize = PENDING_PAGE_SIZE) {
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await fetchPage(offset);
    // A partial read is worse than no read: it looks like progress that never
    // happened. Surface the error and let the caller retry the whole poll.
    if (error) return { rows: null, error };
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) return { rows, error: null };
  }
}

/**
 * How often a webhook run counts its answers while it is still sending its
 * tasks. At the provider's submit pace a large run takes minutes to send,
 * and its first answers are back within a minute.
 */
export const SENDING_PROGRESS_POLL_MS = 15_000;

/**
 * Which drain time budget, if any, has run out (#702).
 *
 * Two budgets rather than one cap measured from submission. Before anything
 * has come back there is nothing to reason about — the stall and ghost exits
 * both compare successive pending counts — so that phase gets its own, longer
 * allowance. Once delivery starts, the tail is measured from the first result,
 * so a slow queue start no longer consumes the time the tail needs.
 *
 * Returns 'no_first_result', 'tail_deadline', or null while within budget.
 */
export function drainBudgetExceeded({
  now,
  drainStartedAt,
  firstResultAt,
  firstResultWaitMs,
  drainTailMs,
}) {
  if (firstResultAt === null || firstResultAt === undefined) {
    return now - drainStartedAt >= firstResultWaitMs ? 'no_first_result' : null;
  }
  return now - firstResultAt >= drainTailMs ? 'tail_deadline' : null;
}

/**
 * True when every still-pending task was submitted longer ago than `maxAgeMs`.
 *
 * Such tasks can no longer be in flight: Cloro accepted them and never called
 * back (google-aio does this whenever a query has no AI Overview). Combined
 * with "no new result for a while", this is what separates a ghost tail from
 * a normal quiet gap mid-burst, where fresh tasks are still outstanding.
 *
 * Deliberately false for an empty list — no pending tasks is a completed
 * drain, handled by the caller before this is consulted.
 */
export function allTasksAreStale(rows, maxAgeMs, now = Date.now()) {
  if (!rows || rows.length === 0) return false;
  const cutoff = now - maxAgeMs;
  return rows.every((r) => r.submitted_at && new Date(r.submitted_at).getTime() < cutoff);
}

/**
 * How many outstanding tasks count as a negligible tail for a run of this size.
 *
 * A floor of 3 rather than a pure percentage, because the fraction alone is
 * useless on a small run: a single-prompt refresh submits about seven tasks,
 * and 5% of that rounds to one, so one ghost would still hold the run open.
 */
export function tailRemainder(expected) {
  return Math.max(3, Math.ceil(expected * 0.05));
}

/**
 * True when an interactive run should stop waiting on the tasks it has left.
 *
 * Interactive runs are watched: a progress bar sits on the Insights page for
 * as long as this loop polls. The ghost thresholds are sized for the slowest
 * brand, where delivery can start an hour after submission, and applying them
 * to a run that finished in four minutes left the bar frozen a couple of tasks
 * short of the total for another twenty-five — reliably, because google-aio
 * accepts a task and never calls back whenever the query has no AI Overview.
 *
 * Leaving early costs the run nothing but an undercounted `result_count`:
 * /cloro/callback matches a late delivery by task id and inserts the result
 * whether or not this loop is still watching for it.
 *
 * Cron runs have no audience and keep the patient thresholds, so a quiet gap
 * mid-burst can never cost them results.
 */
export function interactiveTailExhausted({ pending, expected, quietPolls, quietPollLimit }) {
  if (pending <= 0 || expected <= 0) return false;
  return pending <= tailRemainder(expected) && quietPolls >= quietPollLimit;
}

/**
 * Whether a run's ChatGPT tasks may ask for their fan-out at all: only the
 * nightly run's first attempt. A manual run, a new prompt's first run, a
 * retry or a recovered run would ask again on a day the prompt may already
 * have paid +2 credits for it.
 */
export function runAsksChatgptFanout({ source, attempt }) {
  return source === 'cron' && attempt === 1;
}

/**
 * A run's scraper tasks: one per prompt × engine × location that engine can
 * run. `region` carries the full location code — it is what gets stamped on
 * the result row, so a Google run collapsed to its country is recorded as the
 * country it actually ran in, not the state that was asked for.
 *
 * `chatgptFanout` is `{ mode, date }` when the run may ask (see
 * runAsksChatgptFanout), else null. A prompt's ChatGPT tasks then ask on its
 * day of the week (chatgpt-fanout.js), every location's alike.
 */
export function scraperTasksFor(prompts, { platformsFor, locationsFor, chatgptFanout }) {
  const tasks = [];
  for (const prompt of prompts) {
    for (const scraperId of platformsFor(prompt)) {
      const legacy =
        chatgptFanout != null &&
        scraperId === 'chatgpt-web' &&
        chatgptFanoutDue(prompt.id, chatgptFanout.date, chatgptFanout.mode);
      for (const region of locationsFor(prompt, scraperId)) {
        tasks.push({ prompt, scraperId, region, legacy });
      }
    }
  }
  return tasks;
}

/**
 * Poll one of a run's tasks (polling mode). A legacy ChatGPT task that Cloro
 * took and then failed goes once more without legacy and is polled in its
 * place, so the day keeps its answer; the webhook path does the same in
 * routes/cloro-callback.js. `legacy` is the submission's own record, as
 * polling has no pending row.
 */
export async function pollTrackingTask({ taskId, scraperId, legacy, meta }) {
  const provider = providerFor(scraperId);
  try {
    // The asked place: Gemini on Anakin may answer from another one.
    return await provider.pollScraperResult(taskId, scraperId, { region: meta.region });
  } catch (err) {
    if (!(err?.taskFailed && provider.isLegacyChatgptTask({ scraperId, legacy }))) throw err;
    logger.warn(
      { err, taskId, scraperId, promptId: meta.prompt.id },
      'chatgpt fan-out task failed at cloro; submitting it again without fan-out',
    );
    const again = await provider.submitPromptTask({
      promptText: meta.prompt.text,
      promptId: meta.prompt.id,
      scraperId,
      region: meta.region,
    });
    return provider.pollScraperResult(again.taskId, scraperId, { region: meta.region });
  }
}

/**
 * Core logic: fetch prompts, run them through specified models, store results.
 * `attempt` is the job's attempt number (1 on its first run).
 * `lane` is the run's place in a provider's submit queue (anakin-scraper.js
 * rateLimiter): its job id as `key`, and `priority` for the first run after a
 * sign-up or a payment.
 * `job.releaseSlot`, when given, is called once in webhook mode, when only
 * the providers' answers are left to wait for (job-runner.js).
 * `catchUp`, when given, asks only the day's empty cells (tracking-catch-up.js):
 * `{ kind: 'retry', cells }` a retry's own cells, `{ kind: 'day', askedBefore }`
 * the day's run once more.
 * @param {{ brandId: string, promptId?: string, promptIds?: string[], source?: string, attempt?: number, job?: { progress: function, signal?: AbortSignal, releaseSlot?: function }, lane?: { priority?: boolean, key?: string }, catchUp?: { kind: 'retry' | 'day', cells?: string[], askedBefore?: string } }} opts
 */
export async function processTrackingJob(opts) {
  // The answers this run claims (answer-claims.js), released however it ends.
  const claims = [];
  try {
    return await trackBrand(opts, (claim) => claims.push(claim));
  } finally {
    for (const claim of claims) claim.release();
  }
}

async function trackBrand(
  { brandId, promptId, promptIds, source, attempt, job, lane, catchUp },
  holdClaim,
) {
  const jobStartedAt = new Date().toISOString();
  // 1. Fetch brand info with domains
  const { data: brand, error: brandErr } = await supabaseAdmin
    .from('brands')
    // `state` is deliberately not read: it is the default location offered
    // when new prompts are created, not a tracking-time override (#691).
    // Its tracking time zone sets the hours of its prompts' runs (daily-runs.js).
    .select(
      'id, name, organization_id, shopping_mode_enabled, sentiment_enabled, tracking_time_zone',
    )
    .eq('id', brandId)
    .single();
  if (brandErr || !brand) throw new Error(`Brand not found: ${brandId}`);

  const [{ data: domains }, aliases] = await Promise.all([
    supabaseAdmin.from('brand_domains').select('domain').eq('brand_id', brandId),
    // Its other names (00575): an answer naming one names the brand.
    readBrandAliases(brandId),
  ]);

  const brandInfo = {
    brandName: brand.name,
    domains: (domains || []).map((d) => d.domain),
    aliases,
    // Off (00622): its answers are saved neutral, with no model asked.
    sentimentEnabled: brand.sentiment_enabled !== false,
  };

  // 2. Fetch active prompts
  const { data: promptSets } = await supabaseAdmin
    .from('prompt_sets')
    .select('id')
    .eq('brand_id', brandId);

  if (!promptSets || promptSets.length === 0) {
    logger.info({ brandId }, 'no prompt sets for brand');
    return { resultCount: 0 };
  }

  const setIds = promptSets.map((s) => s.id);

  // Paged: one plain select stopped at PostgREST's 1,000 rows.
  const { data: activePrompts, error: promptErr } = await readActivePrompts(supabaseAdmin, setIds, {
    promptId,
    promptIds,
  });
  if (promptErr) throw new Error(`Failed to fetch prompts: ${promptErr.message}`);
  if (!activePrompts || activePrompts.length === 0) {
    logger.info({ brandId }, 'no active prompts for brand');
    return { resultCount: 0 };
  }

  // Weekly tracking (00659, weekly-tracking.js): a full run asks a weekly
  // prompt only on its weekday in the brand's zone; Track now any day. Off
  // the cloud every workspace has it; on it, the plan or staff decide, and
  // a weekly prompt where they don't runs daily.
  let prompts = activePrompts;
  // A catch-up run (tracking-catch-up.js) asks only the day's empty cells:
  // never a full run, which would stamp a new run row.
  const fullRun = !catchUp && !promptId && (!promptIds || promptIds.length === 0);
  // The day's catch-up pass asks the day's run again: its prompts, as that
  // run read them (weekly ones on their day only, none added after it).
  if (catchUp?.kind === 'day') {
    const before = Date.parse(catchUp.askedBefore ?? '');
    prompts = activePrompts.filter(
      (p) => !Number.isFinite(before) || !(Date.parse(p.created_at) > before),
    );
    if (prompts.length === 0) return { resultCount: 0 };
  }
  const weeklyRead = fullRun || catchUp?.kind === 'day';
  if (weeklyRead && prompts.some((p) => p.tracking_frequency === 'weekly')) {
    let allowed = true;
    if (isCloud()) {
      const org = await loadOrgPlanRow(brand.organization_id);
      allowed = weeklyTrackingAllowed(org?.plan, org?.weekly_tracking);
    }
    prompts = runPromptsFor(prompts, {
      fullRun: true,
      allowed,
      zone: runZoneOf(brand),
      now: new Date(),
    });
    if (prompts.length < activePrompts.length) {
      logger.info(
        { brandId, notToday: activePrompts.length - prompts.length },
        'weekly prompts whose day is not today, not asked',
      );
    }
    if (prompts.length === 0) {
      logger.info({ brandId }, 'every active prompt is weekly on another day');
      return { resultCount: 0 };
    }
  }

  // Tracking-run ledger (00044): FULL runs stamp a row so the insights 24h
  // view can anchor to the last COMPLETED run instead of a wall-clock window
  // that empties and refills every morning. Single/subset-prompt runs must
  // NOT stamp — a completed single-prompt "run" would swing the dashboard
  // window onto one prompt's worth of data.
  //
  // By the time this function returns, this run's scraper results are already
  // inserted (webhook mode drains its own submitted task_ids above; polling
  // mode is inline), so completion is stamped at the end of this function —
  // no webhook-side bookkeeping needed. The stall/deadline caps in the drain
  // loop bound how long a stuck Cloro queue can delay the stamp.
  const isFullRun = fullRun;
  let trackingRunId = null;
  let trackingRunStartedAt = null;
  // A brand's first full run (no run of it ever stamped) fills the rollups as
  // its answers land, and checks for its stamp more often
  // (first-run-rollups.js). Read before this run's own row exists. Not the
  // job's `afterPayment`, which only orders the queue: a new brand's first
  // run need not follow a payment.
  const firstRun = isFullRun && (await isFirstRun(brandId));
  // Any full run on the brand's first day does too: with no complete day to
  // keep, its answers show as they land (prompts added later that day).
  const progressive = isFullRun && (firstRun || (await isFirstDay(brandId)));
  if (isFullRun) {
    // A run that died mid-flight (crash, abort) leaves an uncompleted row;
    // clear those so at most one in-progress row exists per brand.
    await supabaseAdmin
      .from('tracking_runs')
      .delete()
      .eq('brand_id', brandId)
      .is('completed_at', null);

    const { data: runRow, error: runErr } = await supabaseAdmin
      .from('tracking_runs')
      .insert({ brand_id: brandId, source: source || 'manual' })
      .select('id, started_at')
      .single();
    if (runErr) {
      // Ledger failure must never block tracking itself.
      logger.warn({ err: runErr, brandId }, 'failed to create tracking_runs row');
    } else {
      trackingRunId = runRow.id;
      trackingRunStartedAt = runRow.started_at;
    }
  }

  // 3. Fetch competitors for this brand, with the names and domains merged
  // into each (00543), which count as theirs.
  const competitors = await loadTrackedCompetitors(brandId);

  // 3b. Cloud: API-model tracking is plan-gated (Growth has no Claude;
  // Enterprise is per-customer via organizations.plan_overrides.allowedModels).
  // Prompts can still carry disallowed model ids from an earlier plan, so
  // filter at run time instead of trusting the stored arrays. `null` means
  // every model is allowed (self-host, or a plan without the restriction).
  let allowedModels = null;
  let plan = null;
  // Cloud: the platforms the plan and the workspace's tracking slots cover
  // (00564). A prompt can still list one it has no slots for (a plan change,
  // an older save), so it's filtered here: every platform run is paid.
  let slotted = null;
  // Runs per day (daily-runs.js): the most a prompt of this workspace may
  // have now. 1 off the cloud, where every run asks every prompt.
  let maxRuns = 1;
  if (isCloud()) {
    const org = await loadOrgPlanRow(brand.organization_id);
    plan = runPlan(org);
    maxRuns = effectiveMaxDailyRuns(org?.plan, org?.max_daily_runs);
    allowedModels = plan.limits.allowedModels ?? null;
    if (allowedModels) {
      logger.info({ brandId, allowedModels }, 'api-model tracking plan-gated for this org');
    }
    slotted = slottedPlatforms(plan, org?.add_on_slots);
  }
  // ChatGPT Shopping, like the models, only where the plan shows its results.
  const shoppingEnabled = shoppingTracked(brand, plan);
  if (brand.shopping_mode_enabled && !shoppingEnabled) {
    logger.info({ brandId }, 'chatgpt-shopping not tracked: the plan has no Shopping page');
  }
  const allowedModelsFor = (prompt) => {
    // A catch-up run asks the providers' empty cells only, never the models.
    if (catchUp) return [];
    const models = prompt.models && prompt.models.length > 0 ? prompt.models : [];
    return allowedModels ? models.filter((m) => allowedModels.includes(m)) : models;
  };

  const allowedPlatformsFor = (prompt) =>
    runnablePlatforms(prompt.platforms, { shoppingEnabled, slotted });

  // A prompt's tracked locations (#691): country codes, US state codes
  // (`US-CA`) and city codes (`TR~ISTANBUL`, PROMPT-015d) alike. No locations
  // means one untargeted run, which is what an empty list has always meant
  // here. locationsForScraper keeps a city only for Google's engines; the API
  // models take every code (userLocationFor). A city no list names is run by
  // neither: its answers would be the country's, recorded as the city's.
  const locationsFor = (prompt) =>
    prompt.regions && prompt.regions.length > 0 ? prompt.regions : [null];
  const unknownCities = [
    ...new Set(prompts.flatMap((prompt) => locationsFor(prompt).filter(isUnknownCity))),
  ];
  if (unknownCities.length > 0) {
    logger.warn({ brandId, codes: unknownCities }, 'skipping city codes no city list names');
  }

  // The countries each engine answers from on the run's answer provider
  // (PROMPT-015e, Cloro's read daily): an engine isn't asked in a country it
  // doesn't support, which would fail and cost a task. Nothing is skipped
  // when no list was read, nor on a provider that lists none.
  const supportedCountries = await providerCountryLists().catch((err) => {
    logger.error({ err, brandId }, 'engine country lists unreadable; nothing skipped');
    return new Map();
  });
  // One answer a day (answered-today.js): on the cloud, what these prompts
  // were answered on today isn't asked again, whatever started this run.
  // Unreadable: nothing skipped, as tracking must go on. A prompt on more
  // than one run a day (daily-runs.js) is asked again while its answers
  // today are fewer than its run hours that have come.
  let answeredToday = new Map();
  const runZone = runZoneOf(brand);
  const runNow = new Date();
  const due = new Map();
  const runsDue = (prompt) => {
    if (!due.has(prompt.id)) {
      due.set(prompt.id, runsDueNow(promptRuns(prompt, maxRuns), runZone, runNow));
    }
    return due.get(prompt.id);
  };
  // A catch-up run (tracking-catch-up.js) also leaves out the cells it may
  // not ask: no AI Overview is a result, and a retry asks its own cells only.
  let notToAsk = () => false;
  let todayMisses = [];
  const answered = (prompt, key) =>
    notToAsk(key) || (answeredToday.get(key) ?? 0) >= runsDue(prompt);
  if (catchUp) {
    // Unreadable, it asks nothing: asked blind, a cell could be paid twice.
    todayMisses = await readTodayMisses(brandId, runNow);
    notToAsk = catchUpSkips(catchUp, todayMisses);
    answeredToday = await answeredTodayKeys(
      brandId,
      prompts.map((p) => p.id),
      {
        apiPlatforms: API_MODEL_PLATFORMS,
        now: runNow,
        // A task sent over an hour ago and never answered isn't on its way.
        pendingSince: new Date(runNow.getTime() - STALE_PENDING_MS),
      },
    );
  } else if (isCloud()) {
    try {
      answeredToday = await answeredTodayKeys(
        brandId,
        prompts.map((p) => p.id),
        { apiPlatforms: API_MODEL_PLATFORMS, now: runNow },
      );
    } catch (err) {
      logger.error({ err, brandId }, "today's answers unreadable; nothing skipped");
    }
  }
  const supportedScraperLocations = (prompt, scraperId) =>
    supportedLocations(locationsFor(prompt), scraperId, supportedCountries);
  const scraperLocations = (prompt, scraperId) =>
    supportedScraperLocations(prompt, scraperId).filter(
      (region) =>
        !answered(prompt, answerKey({ promptId: prompt.id, platform: scraperId, region })),
    );
  const modelLocations = (prompt, modelName) =>
    locationsForModels(locationsFor(prompt)).filter(
      (region) =>
        !answered(
          prompt,
          answerKey({
            promptId: prompt.id,
            platform: resolveModelPlatform(modelName),
            region,
            model: modelName,
          }),
        ),
    );
  // A run of the brand asking right now (another job, started close to this
  // one) holds what it asks until it ends: those pairs are left out here, and
  // this run holds the rest. Claimed with no await since today's answers
  // were read, so of two runs reading at once the second sees the first's.
  if (isCloud() || catchUp) {
    const toAsk = [];
    for (const prompt of prompts) {
      const ask = (key) => {
        if (!answered(prompt, key)) toAsk.push(key);
      };
      for (const modelName of allowedModelsFor(prompt)) {
        for (const region of locationsForModels(locationsFor(prompt))) {
          ask(
            answerKey({
              promptId: prompt.id,
              platform: resolveModelPlatform(modelName),
              region,
              model: modelName,
            }),
          );
        }
      }
      for (const scraperId of allowedPlatformsFor(prompt)) {
        for (const region of supportedScraperLocations(prompt, scraperId)) {
          ask(answerKey({ promptId: prompt.id, platform: scraperId, region }));
        }
      }
    }
    const claim = claimAnswers(brandId, toAsk);
    holdClaim(claim);
    if (claim.taken.size > 0) {
      logger.info(
        { brandId, skipped: claim.taken.size },
        'prompt × engine × location pairs another run is asking now, not asked again',
      );
    }
    for (const key of claim.taken) answeredToday.set(key, Infinity);
  }

  // 4. Count total tasks: one per prompt × engine × location that engine can
  // actually run: a city only by Google's engines, a US state by every one.
  let totalTasks = 0;
  let unsupported = 0;
  let answeredAlready = 0;
  for (const prompt of prompts) {
    const locations = locationsFor(prompt);
    for (const modelName of allowedModelsFor(prompt)) {
      const runnable = modelLocations(prompt, modelName).length;
      totalTasks += runnable;
      answeredAlready += locationsForModels(locations).length - runnable;
    }
    for (const scraperId of allowedPlatformsFor(prompt)) {
      const supported = supportedScraperLocations(prompt, scraperId).length;
      const runnable = scraperLocations(prompt, scraperId).length;
      totalTasks += runnable;
      unsupported += locationsForScraper(locations, scraperId).length - supported;
      answeredAlready += supported - runnable;
    }
  }
  if (answeredAlready > 0) {
    logger.info(
      { brandId, skipped: answeredAlready },
      'prompt × engine × location pairs answered today, not asked again',
    );
  }
  if (unsupported > 0) {
    logger.info(
      { brandId, skipped: unsupported },
      'engine × country pairs the engine does not support, skipped',
    );
  }

  // 5. Shared counters & helper
  let insertedCount = 0;
  let completedTasks = 0;
  // Tasks the provider refused at submission (no answer will come for them).
  let refusedTasks = 0;
  // Webhook tasks the drain counts as done: those answered while it waits,
  // and all of them once it ends. Apart from completedTasks because in
  // webhook mode the API models run beside the drain (phase 2), and both
  // report the run's progress from the same total.
  let webhookDone = 0;
  const doneSoFar = () => completedTasks + webhookDone;

  const firstRunRollups = progressiveRollups({
    brandId,
    startedAt: trackingRunStartedAt,
    enabled: progressive,
  });
  // Answers landed so far, for the refresher: those this worker stored, and
  // in webhook mode the Cloro tasks answered (the callback stores those).
  let scraperProcessed = 0;
  const landedSoFar = () => insertedCount + scraperProcessed;

  async function insertResult(row) {
    // `created_at` comes back from the insert rather than being stamped here:
    // the citation rows copy it, and a value computed in app code would drift
    // from the column default by the round trip.
    const { data: inserted, error } = await supabaseAdmin
      .from('prompt_results')
      .insert(row)
      .select('id, created_at')
      .single();
    if (error) {
      logger.error({ err: error, brandId }, 'failed to insert tracking result');
      throw error;
    }
    insertedCount++;
    firstRunRollups.note(landedSoFar());
    // Best-effort: mark target URLs cited by this answer (00032).
    await updateTargetUrlStats(row.prompt_id, row.citations, new Date().toISOString());
    // Its sub-queries' intents, classified in the background (Query Fan-out reads them).
    queueFanoutIntents(row.search_queries);
    // Best-effort: expand the citation array into rows (#732). The jsonb
    // column still holds the same data, so anything missed here is recoverable
    // with the backfill rather than lost.
    await persistCitationRows({
      promptResultId: inserted.id,
      brandId: row.brand_id,
      createdAt: inserted.created_at,
      citations: row.citations,
    });
    // A run of some prompts stamps no run: its answers, citation rows
    // written, are folded in within a minute, and once the batch is in (below).
    if (!isFullRun) noteOutOfRunAnswer(brandId, inserted.created_at);
    return inserted;
  }

  // 5b. Phase 2's tasks: the API models (OpenAI, Anthropic, Google), asked
  // directly. Defined before phase 1 because in webhook mode they are asked
  // while the platforms' answers come back (below), not after them.
  const modelTasks = [];
  for (const prompt of prompts) {
    const modelsToRun = allowedModelsFor(prompt);

    for (const modelName of modelsToRun) {
      for (const region of modelLocations(prompt, modelName)) {
        modelTasks.push({ prompt, modelName, region });
      }
    }
  }

  async function runModelTasks() {
    if (modelTasks.length === 0) return;
    // A window, not every call at once: a 10,000-prompt brand has thousands
    // of model calls, which would hit the providers' limits and the memory.
    const limit = modelConcurrency();
    logger.info({ count: modelTasks.length, limit }, 'running ai model tasks concurrently');

    await settlePool(modelTasks, limit, async ({ prompt, modelName, region }) => {
      if (job) {
        job.progress({
          current: doneSoFar(),
          total: totalTasks,
          promptText: prompt.text.slice(0, 80),
          model: modelName,
          region,
          platform: resolveModelPlatform(modelName),
        });
      }

      try {
        const aiResponse = await runPrompt(prompt.text, modelName, region);

        const mentionCount = countBrandMentions(aiResponse.text, brandInfo, competitors);
        // The brand's and the named competitors' sentiment in one call; a
        // failed analysis is saved neutral, and counted (answer-sentiment.js).
        const { sentimentResult, rivalSentiments } = await answerSentiment({
          text: aiResponse.text,
          brandId,
          brandInfo,
          competitors,
          mentionCount,
        });
        const metrics = parseResponse(
          aiResponse,
          brandInfo,
          sentimentResult.sentiment,
          competitors,
          rivalSentiments,
        );

        await insertResult({
          prompt_id: prompt.id,
          brand_id: brandId,
          platform: resolveModelPlatform(modelName),
          response: aiResponse.text,
          citations: aiResponse.citations,
          mention_count: metrics.mentionCount,
          citation_count: metrics.citationCount,
          citation_position: metrics.citationPosition ?? null,
          sentiment: metrics.sentiment,
          visibility_score: metrics.visibilityScore,
          model_used: aiResponse.model,
          region,
          competitor_mentions: metrics.competitorMentions,
          mention_position: metrics.mentionPosition,
          mentioned_entity_count: metrics.mentionedEntityCount,
          mention_place: metrics.mentionPlace ?? null,
          mention_forms: metrics.mentionForms ?? null,
          ...languageColumns({
            response: aiResponse.text,
            prompt: prompt.text,
            names: trackedNames(brandInfo, competitors),
          }),
          // The searches the model ran, where its API gives them (OpenAI's web_search).
          search_queries: Array.isArray(aiResponse.search_queries) ? aiResponse.search_queries : [],
        });
      } catch (err) {
        logger.error({ err, model: modelName, region }, 'ai model task failed');
      }

      completedTasks++;
      if (job) {
        job.progress({
          current: doneSoFar(),
          total: totalTasks,
          promptText: prompt.text.slice(0, 80),
          model: modelName,
          platform: resolveModelPlatform(modelName),
        });
      }
    });
  }

  // 6. Phase 1: Collect & run all scraper (platform) tasks first. A prompt's
  // ChatGPT answer asks for its fan-out on its day of the week
  // (CLORO_CHATGPT_FANOUT), on the nightly run's first attempt only; the
  // mode and the day are read once for the whole run.
  const scraperTasks = scraperTasksFor(prompts, {
    platformsFor: allowedPlatformsFor,
    locationsFor: scraperLocations,
    chatgptFanout: runAsksChatgptFanout({ source, attempt })
      ? { mode: chatgptFanoutMode(), date: new Date() }
      : null,
  });

  // The day's catch-up keeps each cell it asks again that nothing was kept
  // for (it never came back): its answer then counts as caught up, in Data
  // health and staff's Tracking health (00692).
  if (catchUp?.kind === 'day' && scraperTasks.length > 0) {
    const kept = new Set(todayMisses.map(missKey));
    const unkept = scraperTasks.filter(
      (t) =>
        !kept.has(answerKey({ promptId: t.prompt.id, platform: t.scraperId, region: t.region })),
    );
    for (let i = 0; i < unkept.length; i += 20) {
      await Promise.all(
        unkept.slice(i, i + 20).map((t) =>
          recordMiss({
            brandId,
            promptId: t.prompt.id,
            platform: t.scraperId,
            region: t.region,
            reason: 'no_answer',
          }),
        ),
      );
    }
  }

  // Each task goes to its platform's provider (PLATFORM_PROVIDER, or its
  // PLATFORM_PROVIDER_OVERRIDES entry). The run waits on webhooks only when
  // every provider it sends to has one; otherwise it polls every task, so
  // one drain loop or one polling pass covers the whole run.
  const taskProviders = scraperTasks.map((t) => providerFor(t.scraperId));
  const runProviders = [...new Set(taskProviders)];
  const providerLabel = runProviders.map((p) => p.name).join('+') || providerFor(null).name;
  const webhookUrls = new Map(runProviders.map((p) => [p, p.webhookUrl()]));
  const useWebhooks = runProviders.length > 0 && runProviders.every((p) => webhookUrls.get(p));
  // Phase 2 once started beside the drain (webhook mode).
  let modelsDone = null;

  if (scraperTasks.length > 0) {
    logger.info(
      {
        brandId,
        count: scraperTasks.length,
        chatgptFanout: scraperTasks.filter((t) => t.legacy).length,
        mode: useWebhooks ? 'webhook' : 'polling',
        provider: providerLabel,
      },
      'submitting scraper tasks',
    );

    if (job) {
      job.progress({
        current: completedTasks,
        total: totalTasks,
        promptText: 'Preparing platform scans...',
        model: null,
        platform: providerLabel,
      });
    }

    // In webhook mode each task is recorded as pending the moment it is
    // accepted, not once the whole run is (2026-12-15). The callback drops an
    // answer it finds no pending row for, and at the provider's submit pace a
    // large run takes minutes to send while an answer comes back in 20 to
    // 60 s. Recorded at once, the row also outlives a restart: its answer is
    // still stored, and the run started again doesn't ask it twice
    // (answered-today.js).
    let unrecorded = 0;
    async function recordPending({ taskId, scraperId, meta, legacy, provider }) {
      const row = {
        task_id: taskId,
        prompt_id: meta.prompt.id,
        brand_id: brandId,
        scraper_id: scraperId,
        region: meta.region,
        // `legacy` (00378): the task went to ChatGPT's legacy interface, so
        // the callback sends it again without it if Cloro fails it.
        legacy: legacy === true,
        // Whose task it is (00562): each provider's webhook takes its own.
        provider,
      };
      let error;
      try {
        ({ error } = await supabaseAdmin.from('cloro_pending_tasks').insert([row]));
      } catch (err) {
        error = err;
      }
      if (error) {
        unrecorded++;
        logger.error(
          { err: error, brandId, taskId, scraperId },
          'failed to record a pending task — its webhook result will be dropped',
        );
        return;
      }
      recorded.add(taskId);
    }

    // The run's progress moves while it sends, not only once the last task
    // is sent (webhook mode): every SENDING_PROGRESS_POLL_MS it counts the
    // recorded tasks the callback has answered. Without this a large run
    // read 0 answers for its first minutes though its answers were landing.
    // Polling mode asks for its answers only once every task is sent.
    const recorded = new Set();
    let doneSending = false;
    let sendingTimer;
    let wakeSending = () => {};
    async function countWhileSending() {
      while (!doneSending) {
        await new Promise((resolve) => {
          wakeSending = resolve;
          sendingTimer = setTimeout(resolve, SENDING_PROGRESS_POLL_MS);
        });
        if (doneSending || recorded.size === 0) continue;
        // Only the tasks recorded before the read: a row inserted during it
        // may be missing from it, and would count as answered.
        const asked = new Set(recorded);
        try {
          const { rows, error } = await fetchAllPendingRows((offset) =>
            supabaseAdmin
              .from('cloro_pending_tasks')
              .select('task_id')
              .eq('brand_id', brandId)
              .range(offset, offset + PENDING_PAGE_SIZE - 1),
          );
          // A failed read says nothing: the next one counts. Once every task
          // is sent the drain below counts instead.
          if (error || doneSending) continue;
          const answered = asked.size - rows.filter((r) => asked.has(r.task_id)).length;
          scraperProcessed = answered;
          webhookDone = answered;
          firstRunRollups.note(landedSoFar());
          job.progress({
            current: doneSoFar(),
            total: totalTasks,
            promptText: `Sending to AI platforms — ${asked.size} of ${scraperTasks.length} sent`,
            model: null,
            platform: providerLabel,
          });
        } catch (err) {
          logger.warn({ err, brandId }, 'counting answers while sending failed');
        }
      }
    }
    const sending = useWebhooks && job ? countWhileSending() : null;

    // Submit all tasks concurrently
    const submissions = await Promise.allSettled(
      scraperTasks.map((t, i) =>
        taskProviders[i]
          .submitPromptTask({
            promptText: t.prompt.text,
            promptId: t.prompt.id,
            scraperId: t.scraperId,
            region: t.region,
            legacy: t.legacy,
            webhookUrl: useWebhooks ? webhookUrls.get(taskProviders[i]) : null,
            lane,
          })
          .then(async (res) => {
            const task = { ...res, meta: t, provider: taskProviders[i].name };
            if (useWebhooks) await recordPending(task);
            return task;
          }),
      ),
    );
    doneSending = true;
    clearTimeout(sendingTimer);
    wakeSending();
    await sending;

    const submitted = [];
    for (const sub of submissions) {
      if (sub.status === 'fulfilled') {
        logger.debug(
          { scraperId: sub.value.scraperId, taskId: sub.value.taskId },
          'submitted scraper task',
        );
        submitted.push(sub.value);
      } else {
        const index = submissions.indexOf(sub);
        const failedTask = scraperTasks[index];
        logger.error(
          { err: sub.reason, scraperId: failedTask.scraperId },
          'failed to submit scraper task',
        );
        // Counted for staff's Tracking health: a 402 means the credits ran out.
        noteProviderRefusal(taskProviders[index].name, sub.reason);
        // Asked again about 20 minutes later, at most twice (tracking-catch-up.js).
        await recordMiss({
          brandId,
          promptId: failedTask.prompt.id,
          platform: failedTask.scraperId,
          region: failedTask.region,
          reason: 'failed',
        });
        refusedTasks++;
        completedTasks++;
      }
    }

    if (useWebhooks) {
      // Webhook mode: each task was recorded as pending as it was accepted
      // (above); the provider's callback stores its answer when it comes.
      if (submitted.length > 0) {
        logger.info(
          { brandId, count: submitted.length - unrecorded, unrecorded },
          'pending cloro tasks recorded; webhook will deliver results',
        );
      }

      // Every task is sent and recorded, so the API models are asked now,
      // while those answers come back, rather than after the drain. Once
      // they are done the run gives its slot back (job-runner.js
      // takeTrackingSlot): all that is left is waiting on
      // cloro_pending_tasks, a DB poll, and the closing steps, and the next
      // brand can start sending. Polling mode keeps its slot: its polls are
      // calls to the provider, under its rate limit.
      modelsDone = runModelTasks();
      modelsDone.then(
        () => job?.releaseSlot?.(),
        // A failed phase 2 fails the run below, and that frees the slot.
        () => {},
      );

      // Wait for the webhook handler to drain THIS job's pending tasks. The
      // worker stays alive (cheap DB poll) so the job's `active` status drives
      // the UI loading banner until results actually arrive.
      //
      // We count only the task_ids THIS run submitted — not every pending row
      // for the brand. A brand-wide count is poisoned by orphan rows from tasks
      // Cloro never delivered a webhook for (and by concurrent runs), so it
      // never reaches zero: the drain loop runs to the deadline and the progress
      // bar freezes partway even though results keep landing. Counting our own
      // task_ids lets the loop finish as soon as this run's results are in.
      const submittedTaskIds = new Set(submitted.map((s) => s.taskId));
      const expectedSubmitted = submittedTaskIds.size;

      if (expectedSubmitted > 0) {
        const drainPollMs = 15_000;
        // Two separate budgets, because "nothing has come back yet" and "the
        // tail is taking a while" are different situations (#702).
        //
        // A single 60-minute cap measured from submission discarded healthy
        // runs: on the largest brand the first callback landed 62-65 minutes
        // after submission three nights running, so the worker gave up two to
        // five minutes before the delivery it was waiting for. The run then
        // produced zero results at stamp time, the ledger row was deleted, and
        // the dashboard and pulse stayed anchored to the previous day even
        // though ~1800 results landed minutes later.
        //
        // Before the first result there is nothing to measure: the stall and
        // ghost exits below both reason about *changes* in the pending set, so
        // they are meaningless until at least one task has come back. That
        // phase gets its own generous budget.
        const firstResultWaitMs = (Number(process.env.CLORO_FIRST_RESULT_WAIT_MIN) || 90) * 60_000;
        // Once delivery has started, this bounds the tail. Measured from the
        // first result rather than from submission, so a slow queue start no
        // longer eats the time the tail needs.
        const drainTailMs = (Number(process.env.CLORO_DRAIN_TAIL_MIN) || 60) * 60_000;
        // Give up early if delivery stalls — no new result for this many
        // consecutive polls. Cloro delivers in bursts with quiet gaps: a real
        // run went silent for 10+ minutes after the first ~600 results and
        // then delivered the remaining ~1000, so the old ~10-min limit cut a
        // healthy run in half. ~25 min tolerates those gaps while the tail
        // budget above stays the hard cap on a queue that dies mid-delivery.
        // Only counted once the first result has arrived.
        const stallPollLimit = Number(process.env.CLORO_STALL_POLL_LIMIT) || 100;
        // Ghost tasks — accepted by Cloro, never called back (google-aio does
        // this whenever a query has no AI Overview) — used to burn the whole
        // stall window on every run. Once delivery has gone quiet AND every
        // remaining task is old enough that it can no longer be in flight,
        // there is nothing left to wait for. Both conditions are required: a
        // quiet gap alone is normal mid-burst, and old tasks alone are fine as
        // long as results are still landing.
        const ghostStallPolls = Number(process.env.CLORO_GHOST_STALL_POLLS) || 60;
        // How old a still-pending task has to be before it counts as a ghost.
        // Configurable because the safe value tracks Cloro's delivery latency,
        // which moves: one brand's first result has arrived 34 minutes after
        // submission, and another's at 29.7 — seconds under this threshold.
        // Raise it if healthy runs start exiting as 'ghosts'.
        const ghostTaskAgeMs = (Number(process.env.CLORO_GHOST_TASK_AGE_MIN) || 30) * 60_000;
        // A run someone kicked off from the UI is watched while it runs; a
        // nightly cron run is not. Only the watched one pays for the ghost
        // thresholds in user-visible time, so only it gets the short tail —
        // two minutes of quiet is enough to call a negligible remainder done.
        const isInteractive = source !== 'cron';
        const interactiveTailPolls = Number(process.env.CLORO_INTERACTIVE_TAIL_POLLS) || 8;

        let lastPending = expectedSubmitted;
        // Tracks the true count at every poll, unlike lastPending, which only
        // moves when the set shrinks. Reported at exit so the log says how many
        // tasks were abandoned rather than leaving it to be inferred.
        let pendingAtExit = expectedSubmitted;
        let stalledPolls = 0;
        // Consecutive polls where the pending set did not shrink. Distinct from
        // stalledPolls, which advances only after delivery has been confirmed;
        // this one is counted unconditionally so the interactive tail keeps
        // working when that confirmation never comes.
        let quietPolls = 0;
        const drainStartedAt = Date.now();
        const drainStartedIso = new Date(drainStartedAt).toISOString();
        let firstResultAt = null;
        let exitReason = 'drained';

        for (;;) {
          // Budget first, so it also bounds a poll that keeps failing — the
          // retry path below skips the rest of the iteration.
          const budgetExit = drainBudgetExceeded({
            now: Date.now(),
            drainStartedAt,
            firstResultAt,
            firstResultWaitMs,
            drainTailMs,
          });
          if (budgetExit) {
            exitReason = budgetExit;
            break;
          }

          // Brand-scoped read, intersected in memory with our own task_ids —
          // avoids a giant `.in(...)` URL. Paged, because PostgREST caps an
          // un-paginated select at 1000 rows: a run that submitted more than
          // that saw a pending count frozen at 1000, which read as "1130 tasks
          // already finished" on the first poll and as "nothing is moving" on
          // every poll after it (#714).
          const { rows, error: drainErr } = await fetchAllPendingRows((offset) =>
            supabaseAdmin
              .from('cloro_pending_tasks')
              .select('task_id, submitted_at')
              .eq('brand_id', brandId)
              .range(offset, offset + PENDING_PAGE_SIZE - 1),
          );

          // A transient read failure must NOT be read as "0 pending" — that would
          // break the loop early and report the run as finished while tasks are
          // still in flight. Skip this tick and retry on the next poll.
          if (drainErr) {
            logger.warn({ err: drainErr, brandId }, 'pending-task poll failed, retrying');
            await new Promise((r) => setTimeout(r, drainPollMs));
            continue;
          }

          const ourRows = (rows || []).filter((r) => submittedTaskIds.has(r.task_id));
          const pending = ourRows.length;
          pendingAtExit = pending;
          const processed = expectedSubmitted - pending;
          scraperProcessed = processed;
          webhookDone = processed;
          firstRunRollups.note(landedSoFar());
          const allPendingAreOld = allTasksAreStale(ourRows, ghostTaskAgeMs);

          // "Delivery started" has to mean a result actually landed, not just
          // that a pending row went away. The callback handler also deletes
          // rows for FAILED tasks, for a COMPLETED task with no response body,
          // and when the brand lookup fails — none of which produce a result.
          // A shrinking pending set is therefore not proof that anything
          // arrived, and treating it as proof starts the stall clock against a
          // run that has received nothing (#714). The API models' answers
          // are left out: phase 2 stores them while this loop waits.
          if (processed > 0 && firstResultAt === null) {
            const { data: firstRows, error: firstErr } = await supabaseAdmin
              .from('prompt_results')
              .select('id')
              .eq('brand_id', brandId)
              .gte('created_at', drainStartedIso)
              .not('platform', 'in', API_MODEL_PLATFORM_LIST)
              .limit(1);
            if (!firstErr && (firstRows ?? []).length > 0) {
              firstResultAt = Date.now();
              logger.info(
                { brandId, waitedMs: firstResultAt - drainStartedAt, expected: expectedSubmitted },
                'cloro delivery started',
              );
            }
          }

          if (job) {
            // Once delivery has gone quiet and only a negligible remainder is
            // left, "still processing" reads as a hang. Say what is actually
            // happening instead: the run is finishing, waiting on stragglers.
            // The count is answers still outstanding, not platforms — keep the
            // word "platform" away from it, or "10 platform checks" reads as
            // ten engines on a brand that tracks six.
            const finishingUp =
              pending > 0 && quietPolls > 0 && pending <= tailRemainder(expectedSubmitted);
            job.progress({
              current: doneSoFar(),
              total: totalTasks,
              promptText:
                pending === 0
                  ? 'All AI answers received'
                  : finishingUp
                    ? pending === 1
                      ? 'Finishing up — waiting on the last answer'
                      : `Finishing up — waiting on the last ${pending} answers`
                    : `Receiving AI answers — ${pending} still in progress...`,
              model: null,
              platform: providerLabel,
            });
          }

          if (pending === 0) break;

          // Whether the set moved this poll is tracked here, ABOVE the
          // first-result guard. The guard below can hold a run indefinitely if
          // the delivery probe never succeeds, and a measured run sat here for
          // over forty minutes with 292 of its 294 tasks long since resolved —
          // past the stall cap, past the ghost age, exiting on neither because
          // execution never reached them. The interactive tail must not depend
          // on that probe: a pending set that has shrunk to a handful is
          // evidence enough that nothing is left worth waiting for, whether
          // those tasks came back as results, failures or empty responses.
          if (pending < lastPending) {
            lastPending = pending;
            stalledPolls = 0;
            quietPolls = 0;
          } else {
            quietPolls += 1;
          }

          if (
            isInteractive &&
            interactiveTailExhausted({
              pending,
              expected: expectedSubmitted,
              quietPolls,
              quietPollLimit: interactiveTailPolls,
            })
          ) {
            exitReason = 'tail';
            break;
          }

          // Stall and ghost detection reason about results actually arriving,
          // so they only mean anything once one demonstrably has.
          if (firstResultAt === null) {
            await new Promise((r) => setTimeout(r, drainPollMs));
            continue;
          }

          if (quietPolls > 0) {
            if (allPendingAreOld && stalledPolls + 1 >= ghostStallPolls) {
              stalledPolls += 1;
              exitReason = 'ghosts';
              break;
            }
            if (++stalledPolls >= stallPollLimit) {
              exitReason = 'stalled';
              break;
            }
          }

          await new Promise((r) => setTimeout(r, drainPollMs));
        }

        // Always log how the drain ended. Reconstructing this from the database
        // the morning after — which is how #702 was diagnosed — is guesswork,
        // because the timed-out path used to fall out of the loop silently.
        // 'tail' joins 'drained' as an ordinary ending rather than a warning:
        // it means the run delivered everything but a negligible remainder and
        // chose not to make a waiting user sit through the ghost thresholds.
        const healthyExit = exitReason === 'drained' || exitReason === 'tail';
        const log = healthyExit ? logger.info : logger.warn;
        log.call(
          logger,
          {
            brandId,
            exitReason,
            expected: expectedSubmitted,
            pendingAtExit,
            elapsedMs: Date.now() - drainStartedAt,
            firstResultAfterMs: firstResultAt ? firstResultAt - drainStartedAt : null,
          },
          `cloro drain finished (${exitReason})`,
        );
      }

      webhookDone = expectedSubmitted;
    } else {
      logger.info(
        { submitted: submitted.length, total: scraperTasks.length },
        'tasks submitted, polling for results',
      );

      // Polling fallback: wait for each task inline (legacy behavior)
      await Promise.allSettled(
        submitted.map(async ({ taskId, scraperId, meta, legacy }) => {
          try {
            logger.debug({ taskId, scraperId }, 'polling scraper task');
            let aiResponse;
            try {
              aiResponse = await pollTrackingTask({ taskId, scraperId, legacy, meta });
            } catch (err) {
              // The cell stays empty today, with why: a failed one is asked
              // again (tracking-catch-up.js), no AI Overview never is.
              await recordMiss({
                brandId,
                promptId: meta.prompt.id,
                platform: meta.scraperId,
                region: meta.region,
                reason: missReasonOf(err),
              });
              throw err;
            }
            logger.debug({ taskId, scraperId }, 'scraper task completed, inserting result');

            const mentionCount = countBrandMentions(aiResponse.text, brandInfo, competitors);
            // The brand's and the named competitors' sentiment in one call; a
            // failed analysis is saved neutral, and counted (answer-sentiment.js).
            const { sentimentResult, rivalSentiments } = await answerSentiment({
              text: aiResponse.text,
              brandId,
              brandInfo,
              competitors,
              mentionCount,
            });
            const metrics = parseResponse(
              aiResponse,
              brandInfo,
              sentimentResult.sentiment,
              competitors,
              rivalSentiments,
            );

            // The same row and shopping cards as the webhook path
            // (handleScraperResult), so a polled answer's cards reach
            // Product Visibility too.
            const inserted = await insertResult(
              resultRow({
                aiResponse,
                scraperId: meta.scraperId,
                promptId: meta.prompt.id,
                brandId,
                region: meta.region,
                metrics,
                language: languageColumns({
                  response: aiResponse.text,
                  prompt: meta.prompt.text,
                  names: trackedNames(brandInfo, competitors),
                }),
              }),
            );
            await persistShoppingCards({
              promptResultId: inserted.id,
              brandId,
              platform: meta.scraperId,
              region: meta.region,
              rawCards: aiResponse.shopping_cards ?? [],
              rawInlineProducts: aiResponse.inline_products ?? [],
              brandInfo: { brandId, ...brandInfo },
              competitors,
            });

            logger.debug({ taskId, scraperId }, 'scraper task result saved');
          } catch (err) {
            // A platform that gave no answer (Meta AI on some product
            // prompts, #2779) is the prompt's "no answer" for the day, not a
            // failure: nothing is stored and nothing is asked again.
            if (err?.noAnswer === true) {
              logger.info({ taskId, scraperId, reason: err.message }, 'scraper task: no answer');
            } else {
              logger.error({ err, taskId, scraperId }, 'scraper task failed');
            }
          }

          completedTasks++;
          if (job) {
            job.progress({
              current: completedTasks,
              total: totalTasks,
              promptText: meta.prompt.text.slice(0, 80),
              model: scraperId,
              platform: providerLabel,
            });
          }
        }),
      );
    }
  }

  // 7. Phase 2: the API models. In webhook mode they were asked beside the
  // drain (above); polling, or with no platform tasks, they are asked now.
  await (modelsDone ?? runModelTasks());

  logger.info({ brandId, resultCount: insertedCount }, 'tracking results stored');

  try {
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('organization_id')
      .eq('organization_id', brand.organization_id)
      .limit(1)
      .single();

    // A catch-up run only fills the day's empty cells: the run it catches
    // up already set off the clusters, pages and opportunities.
    if (profile && !catchUp) {
      const { data: org } = await supabaseAdmin
        .from('organizations')
        .select(
          'plan, subscription_status, trial_without_card, no_card_trial_plan, no_card_trial_extended_at',
        )
        .eq('id', brand.organization_id)
        .single();

      const plan = getPlan(org?.plan);
      // The suggestions' plan carries the free trial's marks (plan-guard), so
      // a trial's list is the full one (suggestionTarget).
      const suggestionPlan = org ? applyNoCardTrial(applyTrialAiBudget(plan, org), org) : plan;
      // A brand's first list as soon as its first answers are in, beside the
      // opportunities below; the nightly run's own check follows them.
      if (isFullRun && source !== 'cron') {
        firstSuggestPrompts(brandId, {
          orgId: brand.organization_id,
          plan: suggestionPlan,
          subscriptionStatus: org?.subscription_status ?? null,
          log: logger,
        });
        // And its first topic ideas, with the searches these answers made.
        firstTopicIdeas(brandId, {
          plan: suggestionPlan,
          subscriptionStatus: org?.subscription_status ?? null,
          log: logger,
        });
      }
      // The rest of a new brand's prompt fill: ChatGPT's searches and
      // follow-ups, now that its prompts have answers (prompt-fill.js). It
      // waits with the nightly suggestions when the AI budget is used up.
      if (isFullRun) {
        writeLaterParts(brandId, {
          orgId: brand.organization_id,
          plan: suggestionPlan,
          subscriptionStatus: org?.subscription_status ?? null,
          log: logger,
          stopped: () =>
            source === 'cron' &&
            sweepBudgetCheck('[prompt-fill]', { job: 'prompt_suggestions' })(brand.organization_id),
        });
      }
      if (hasFeature(plan, 'content_optimization')) {
        // The nightly run's model calls below (clusters, opportunities, the
        // weekly suggestions) wait while the workspace's AI budget is used
        // up (scale plan PR 7), as a person's own call would be refused; the
        // site's pages are still read (no model). A run someone started runs.
        // Staff may also turn either job off for the workspace, or cap it a
        // month (scale plan PR 6): an opportunities job off or capped skips
        // its clusters too, and the site's pages are still read.
        const orgId = brand.organization_id;
        const nightly = source === 'cron';
        // One budget read for both jobs; each job's own setting after it.
        const budgetSpent = nightly
          ? Boolean(await sweepBudgetCheck('[nightly-opportunities]')(orgId))
          : false;
        const jobStopped = async (job, prefix) =>
          Boolean(await sweepBudgetCheck(prefix, { job, budget: false })(orgId));
        const aiAllowed =
          !nightly ||
          (!budgetSpent && !(await jobStopped('content_opportunities', '[nightly-opportunities]')));
        const suggestionsAllowed =
          nightly &&
          !budgetSpent &&
          !(await jobStopped('prompt_suggestions', '[auto-suggestions]'));
        (aiAllowed ? refreshPromptClusters(brandId) : Promise.resolve())
          .catch((err) => {
            logger.error({ err, brandId }, 'prompt cluster refresh failed');
          })
          .then(() => refreshSitePages(brandId))
          .catch((err) => {
            logger.error({ err, brandId }, 'site page inventory refresh failed');
          })
          // Only the nightly cron run may add another angle (at most one a night).
          .then(() =>
            aiAllowed
              ? generateContentOpportunities(brandId, { nightly: source === 'cron' })
              : null,
          )
          // The night's opportunities count toward the job's monthly cap.
          .then(async (result) => {
            if (nightly) await recordJobUnits(orgId, 'content_opportunities', result?.generated);
            return result;
          })
          // A night with every need covered refreshes the brand's prompt
          // suggestions, at most weekly (auto-prompt-suggestions.js).
          .then(async (result) => {
            if (!suggestionsAllowed) return null;
            const suggested = await autoSuggestPrompts(brandId, {
              orgId,
              plan: suggestionPlan,
              result,
              log: logger,
            });
            if (suggested?.refreshed) await recordJobUnits(orgId, 'prompt_suggestions', 1);
            return suggested;
          })
          .catch((err) => {
            logger.error({ err, brandId }, 'auto opportunity generation failed');
          });
      }
    }
  } catch (err) {
    logger.error({ err, brandId }, 'failed to check opportunity generation eligibility');
  }

  // A run of some prompts only (Track now, a prompt analyzed when added)
  // stamps no row, so no stamp refreshes its days: they are refreshed now,
  // once its answers are in, before the job reports done
  // (out-of-run-rollups.js). Never throws.
  if (!isFullRun && landedSoFar() > 0) {
    noteOutOfRunAnswer(brandId, jobStartedAt);
    await flushOutOfRunRollups(brandId);
  }

  // Stamp the ledger row — or, when Cloro is still delivering, hand back a
  // promise that stamps it once the late answers are in (lib/run-settlement).
  // `stamped` / `lateStamp` gate the Daily Pulse and signal pass (#702): a
  // run whose row never stamped did not move the 24h anchor, so its pulse
  // would recompute the previous run's window and mail numbers the recipient
  // already has.
  const settlement = trackingRunId
    ? await settleTrackingRun(
        {
          brandId,
          runId: trackingRunId,
          startedAt: trackingRunStartedAt,
          plannedTasks: totalTasks,
        },
        // A first run (or one on the first day) also hands over its rollup
        // refresher: the stamp waits for it, and late answers keep the
        // rollups moving. A first run checks for its stamp more often.
        progressive
          ? {
              ...(firstRun ? { pollMs: FIRST_RUN_LATE_POLL_MS } : {}),
              rollups: firstRunRollups,
            }
          : undefined,
      )
    : { stamped: false, lateStamp: null, resultCount: null };

  return {
    // A webhook's answers are stored by /cloro/callback, never through
    // insertResult: the settlement's count, read from the table, has them.
    resultCount: settlement.resultCount ?? insertedCount,
    stamped: settlement.stamped,
    // Still arriving: the run waits for its late answers before it stamps.
    stillArriving: Boolean(settlement.lateStamp),
    lateStamp: settlement.lateStamp,
    // The brand's first full run: its stamp e-mails "Your first results are ready".
    firstRun,
    // Staff's Tracking health: tasks planned and refused at submission.
    plannedTasks: totalTasks,
    refusedTasks,
  };
}
