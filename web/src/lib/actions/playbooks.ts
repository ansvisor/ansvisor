'use server';

/**
 * Playbooks (Action Center's first tab): the brand's playbook as its data
 * shows it, and what only a person can say — the goal picked, a step given
 * to someone or skipped, the day-14 report opened from its step (00584).
 * The steps and their rules are lib/playbooks; reads are the session's, so
 * row-level security decides the brand.
 */

import { createHash } from 'node:crypto';
import { dbClient } from '@/lib/supabase/scoped';
import { createClient } from '@/lib/supabase/server';
import { assertWritable } from '@/lib/subscription-guard';
import { canAccessBrand } from '@/lib/brand-access';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { fetchPromptUsageRow } from '@/lib/prompt-usage-summary';
import { getGettingStartedFacts } from '@/lib/actions/getting-started';
import { capturePostHog } from '@/lib/posthog-server';
import { siteTypeOf, type SiteType } from '@/lib/content/page-types';
import { kpisSet } from '@/lib/getting-started/steps';
import { allPlaybookKeys, optionFor, type PlaybookPage } from '@/lib/playbooks/definitions';
import {
  recommendOption,
  type PlaybookRecommendation,
  type PromptDemand,
} from '@/lib/playbooks/recommend';
import {
  buildPlaybook,
  type PlaybookFacts,
  type PlaybookRecord,
  type PlaybookStatus,
  type PlaybookStepRecord,
} from '@/lib/playbooks/state';

type Client = Awaited<ReturnType<typeof dbClient>>;

/** Getting started's page record (getting_started_page_opened) each playbook page is kept under. */
const PAGE_RECORDS: Record<PlaybookPage, string> = {
  products: 'shopping',
  competitors: 'competitors_page',
  citations: 'citations',
  mentions: 'mentions',
};

interface BrandRow {
  organizationId: string;
  type: SiteType;
}

async function readBrand(supabase: Client, brandId: string): Promise<BrandRow | null> {
  const { data, error } = await supabase
    .from('brands')
    .select('organization_id, site_type, industry, shopping_mode_enabled')
    .eq('id', brandId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return {
    organizationId: data.organization_id,
    type: siteTypeOf({
      siteType: data.site_type,
      industry: data.industry,
      shoppingModeEnabled: data.shopping_mode_enabled === true,
    }),
  };
}

/** A read that may fail without failing the playbook: logged, and taken as nothing. */
function ok<T>(
  what: string,
  result: { data: T | null; error: { message: string } | null },
): T | null {
  if (result.error) console.error(`[playbooks] could not read ${what}:`, result.error.message);
  return result.data;
}

async function readRecord(supabase: Client, brandId: string) {
  const [playbook, steps] = await Promise.all([
    supabase
      .from('brand_playbooks')
      .select('option, started_at, baseline')
      .eq('brand_id', brandId)
      .maybeSingle(),
    supabase
      .from('brand_playbook_steps')
      .select('step, assignee_id, skipped_at, opened_at')
      .eq('brand_id', brandId),
  ]);
  const row = ok('the playbook', playbook);
  const record: PlaybookRecord | null = row
    ? {
        option: row.option,
        startedAt: row.started_at,
        baseline:
          row.baseline && typeof row.baseline === 'object' && !Array.isArray(row.baseline)
            ? {
                prompts:
                  typeof row.baseline.prompts === 'number' ? row.baseline.prompts : undefined,
              }
            : {},
      }
    : null;
  const records: Record<string, PlaybookStepRecord> = {};
  for (const s of ok('the playbook steps', steps) ?? []) {
    records[s.step] = { assigneeId: s.assignee_id, skippedAt: s.skipped_at, openedAt: s.opened_at };
  }
  return { record, records };
}

/** The brand's prompts in use: the account's locations against the plan's, and its own active ones. */
async function readPrompts(supabase: Client, brandId: string, organizationId: string) {
  const [row, plan] = await Promise.all([
    fetchPromptUsageRow(supabase, brandId).catch((error: unknown) => {
      console.error('[playbooks] could not read the prompt usage:', error);
      return null;
    }),
    getOrgPlan(organizationId, supabase),
  ]);
  const max = plan.limits.maxPrompts;
  return {
    promptLocationsUsed: row?.account_locations ?? 0,
    promptLocationLimit: max === -1 ? null : max,
    brandPrompts: row?.brand_active ?? 0,
  };
}

/** What happened since the playbook started: drafts made ready, audits run, agents finished. */
async function readSince(supabase: Client, brandId: string, since: string | null) {
  if (!since) return { drafts: [], audits: 0, agentRuns: 0 };
  const [drafts, audits, runs] = await Promise.all([
    supabase
      .from('content_drafts')
      .select('method, page_type')
      .eq('brand_id', brandId)
      .in('status', ['ready', 'published'])
      .gte('updated_at', since),
    supabase
      .from('site_audits')
      .select('id', { count: 'exact', head: true })
      .eq('brand_id', brandId)
      .eq('source', 'user')
      .eq('status', 'completed')
      .gte('created_at', since),
    supabase
      .from('chat_agent_runs')
      .select('id', { count: 'exact', head: true })
      .eq('brand_id', brandId)
      .eq('status', 'done')
      .gte('created_at', since),
  ]);
  return {
    drafts: (ok('the drafts', drafts) ?? []).map((d) => ({
      method: d.method === 'optimize' ? ('optimize' as const) : ('create' as const),
      pageType: d.page_type,
    })),
    audits: audits.error ? 0 : (audits.count ?? 0),
    agentRuns: runs.error ? 0 : (runs.count ?? 0),
  };
}

async function readFacts(
  supabase: Client,
  brandId: string,
  brand: BrandRow,
  record: PlaybookRecord | null,
): Promise<PlaybookFacts | null> {
  const [started, prompts, firstAnswer, hubspot, since] = await Promise.all([
    getGettingStartedFacts(brandId),
    readPrompts(supabase, brandId, brand.organizationId),
    supabase
      .from('prompt_results')
      .select('created_at')
      .eq('brand_id', brandId)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('integration_connections')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', brand.organizationId)
      .eq('provider', 'hubspot')
      .eq('status', 'connected'),
    readSince(supabase, brandId, record?.startedAt ?? null),
  ]);
  if (!started) return null;
  const opened: PlaybookFacts['opened'] = {};
  for (const [page, key] of Object.entries(PAGE_RECORDS) as [PlaybookPage, string][]) {
    if (started.records[key] === 'opened')
      opened[page] = started.recordedAt[key] ?? record?.startedAt;
  }
  return {
    catalogSynced: started.catalogSynced,
    firstVisit: started.firstVisit,
    gsc: started.gsc,
    ga: started.ga,
    hubspot: !hubspot.error && (hubspot.count ?? 0) > 0,
    ...prompts,
    competitors: started.competitors,
    kpis: kpisSet(started),
    topics: started.topicPrompts.length,
    firstAnswerAt: ok('the first answer', firstAnswer)?.created_at ?? null,
    opened,
    ...since,
  };
}

/** Most prompt_volumes rows read for the recommendation: a brand's active prompts in each of their locations. */
const DEMAND_ROWS = 5000;

/** The intent and AI searches of the brand's active prompts, for the recommendation. */
async function readDemand(supabase: Client, brandId: string): Promise<PromptDemand[]> {
  const result = await supabase
    .from('prompt_volumes')
    .select('intent, est_ai_volume, prompts!inner(is_active, prompt_sets!inner(brand_id))')
    .eq('prompts.prompt_sets.brand_id', brandId)
    .eq('prompts.is_active', true)
    .limit(DEMAND_ROWS);
  return (ok('the prompt demand', result) ?? []).map((row) => ({
    intent: row.intent,
    volume: row.est_ai_volume,
  }));
}

/**
 * What the brand did since the playbook started, as its data shows it: the
 * prompts it tracks then and now, and the pages made ready, agent runs and
 * audits since. Measured only: nothing here is an estimate.
 */
export interface PlaybookResults {
  /** Its active prompts when the playbook started; null for a start before this was kept. */
  promptsAtStart: number | null;
  promptsNow: number;
  pages: number;
  agentRuns: number;
  audits: number;
}

/** The brand's playbook, the goal Ansvisor recommends for it, and what was done since it started. */
export type PlaybookView = PlaybookStatus & {
  recommendation: PlaybookRecommendation;
  /** Null before the playbook starts. */
  results: PlaybookResults | null;
};

/**
 * The brand's playbook: the one started, or the recommended option before
 * one is (lib/playbooks/recommend.ts, from its prompts' intents). Null for
 * a brand the caller can't see.
 */
export async function getPlaybook(brandId: string): Promise<PlaybookView | null> {
  const supabase = await dbClient();
  const brand = await readBrand(supabase, brandId);
  if (!brand) return null;
  const [{ record, records }, demand] = await Promise.all([
    readRecord(supabase, brandId),
    readDemand(supabase, brandId),
  ]);
  const facts = await readFacts(supabase, brandId, brand, record);
  if (!facts) return null;
  const recommendation = recommendOption(brand.type, demand);
  return {
    ...buildPlaybook({
      type: brand.type,
      record,
      facts,
      steps: records,
      shown: recommendation.option,
    }),
    recommendation,
    results: record
      ? {
          promptsAtStart: record.baseline.prompts ?? null,
          promptsNow: facts.brandPrompts,
          pages: facts.drafts.length,
          agentRuns: facts.agentRuns,
          audits: facts.audits,
        }
      : null,
  };
}

export type PlaybookWriteResult =
  | { ok: true }
  | { ok: false; failure: 'option' | 'step' | 'person' | 'failed' };

/**
 * Start the brand's playbook with an option of its type, or switch to
 * another. The first start keeps when it was and the prompts tracked then
 * (the goal's steps read against them); a switch changes the goal only, so
 * the 14 days and the steps done stay. Admins and managers (00584).
 */
export async function startPlaybook(brandId: string, option: string): Promise<PlaybookWriteResult> {
  await assertWritable({ brandId });
  const supabase = await createClient();
  const brand = await readBrand(supabase, brandId);
  if (!brand || !optionFor(brand.type, option)) return { ok: false, failure: 'option' };

  const { data: existing, error: readError } = await supabase
    .from('brand_playbooks')
    .select('brand_id')
    .eq('brand_id', brandId)
    .maybeSingle();
  if (readError) {
    console.error('[playbooks] could not read the playbook:', readError.message);
    return { ok: false, failure: 'failed' };
  }

  if (existing) {
    const { error } = await supabase
      .from('brand_playbooks')
      .update({ option })
      .eq('brand_id', brandId);
    if (error) {
      console.error('[playbooks] could not switch the playbook:', error.message);
      return { ok: false, failure: 'failed' };
    }
    return { ok: true };
  }

  const [{ data: auth }, prompts] = await Promise.all([
    supabase.auth.getUser(),
    readPrompts(supabase, brandId, brand.organizationId),
  ]);
  const { error } = await supabase.from('brand_playbooks').insert({
    brand_id: brandId,
    option,
    started_by: auth.user?.id ?? null,
    baseline: { prompts: prompts.brandPrompts },
  });
  if (error) {
    console.error('[playbooks] could not start the playbook:', error.message);
    return { ok: false, failure: 'failed' };
  }
  // Ids and kinds only (posthog-server.ts); a dropped event never fails the start.
  if (auth.user?.id) {
    await capturePostHog(
      'playbook_started',
      auth.user.id,
      { brand_id: brandId, site_type: brand.type, option, prompts: prompts.brandPrompts },
      { uuid: eventUuid(`playbook_started:${brandId}`) },
    );
  }
  return { ok: true };
}

/**
 * A stable event id from what the event is about (PostHog keeps one event
 * per uuid), so two tabs sending the same step's event count once.
 */
function eventUuid(key: string): string {
  const hex = createHash('sha256').update(key).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Records the steps the brand's data shows done that weren't yet (00585), and
 * sends each one's playbook_step_done event once: the goal, the step, its
 * phase and owner, and the playbook's day. Called by the playbook page as it
 * opens, for admins and managers (who may write a step); a skipped step is
 * not done. Returns how many were new.
 */
export async function recordPlaybookProgress(brandId: string): Promise<number> {
  await assertWritable({ brandId });
  const playbook = await getPlaybook(brandId);
  if (!playbook?.started) return 0;
  const done = playbook.phases.flatMap((phase) => phase.steps).filter((s) => s.state === 'done');
  if (done.length === 0) return 0;

  const supabase = await createClient();
  const { data: rows, error } = await supabase
    .from('brand_playbook_steps')
    .select('step, done_at')
    .eq('brand_id', brandId)
    .in(
      'step',
      done.map((s) => s.key),
    );
  if (error) {
    console.error('[playbooks] could not read the steps done:', error.message);
    return 0;
  }
  const seen = new Set((rows ?? []).filter((r) => r.done_at).map((r) => r.step));
  const fresh = done.filter((s) => !seen.has(s.key));
  if (fresh.length === 0) return 0;

  const now = new Date().toISOString();
  const { error: writeError } = await supabase.from('brand_playbook_steps').upsert(
    fresh.map((s) => ({ brand_id: brandId, step: s.key, done_at: now })),
    { onConflict: 'brand_id,step' },
  );
  if (writeError) {
    console.error('[playbooks] could not keep the steps done:', writeError.message);
    return 0;
  }

  const { data: auth } = await supabase.auth.getUser();
  if (auth.user?.id) {
    const userId = auth.user.id;
    await Promise.all(
      fresh.map((s) =>
        capturePostHog(
          'playbook_step_done',
          userId,
          {
            brand_id: brandId,
            site_type: playbook.type,
            option: playbook.option.key,
            step: s.key,
            phase: s.phase,
            owner: s.owner,
            day: playbook.day,
          },
          { uuid: eventUuid(`playbook_step_done:${brandId}:${s.key}`) },
        ),
      ),
    );
  }
  return fresh.length;
}

const STEP_KEYS = new Set(allPlaybookKeys().steps);

async function writeStep(
  brandId: string,
  step: string,
  values: { assignee_id?: string | null; skipped_at?: string | null; opened_at?: string },
): Promise<PlaybookWriteResult> {
  if (!STEP_KEYS.has(step)) return { ok: false, failure: 'step' };
  const supabase = await createClient();
  const { error } = await supabase
    .from('brand_playbook_steps')
    .upsert({ brand_id: brandId, step, ...values }, { onConflict: 'brand_id,step' });
  if (error) {
    console.error('[playbooks] could not keep a step:', error.message);
    return { ok: false, failure: 'failed' };
  }
  return { ok: true };
}

/**
 * Give a step to a person who can see the brand, or take it back (null), as
 * an action is assigned (assignAction): an id from the browser never
 * reaches someone outside the brand's organization or without the brand.
 */
export async function assignPlaybookStep(
  brandId: string,
  step: string,
  assigneeId: string | null,
): Promise<PlaybookWriteResult> {
  await assertWritable({ brandId });
  if (assigneeId) {
    const supabase = await createClient();
    const brand = await readBrand(supabase, brandId);
    if (!brand) return { ok: false, failure: 'person' };
    try {
      if (!(await canAccessBrand(assigneeId, brandId, brand.organizationId))) {
        return { ok: false, failure: 'person' };
      }
    } catch (err) {
      console.error("[playbooks] could not read the person's access:", err);
      return { ok: false, failure: 'failed' };
    }
  }
  return writeStep(brandId, step, { assignee_id: assigneeId });
}

/** Skip a step (it counts as complete), or bring it back. */
export async function skipPlaybookStep(
  brandId: string,
  step: string,
  skipped: boolean,
): Promise<PlaybookWriteResult> {
  await assertWritable({ brandId });
  return writeStep(brandId, step, { skipped_at: skipped ? new Date().toISOString() : null });
}

/** A step's page opened from its button: the day-14 report is read when it's opened then. */
export async function markPlaybookStepOpened(
  brandId: string,
  step: string,
): Promise<PlaybookWriteResult> {
  await assertWritable({ brandId });
  return writeStep(brandId, step, { opened_at: new Date().toISOString() });
}
