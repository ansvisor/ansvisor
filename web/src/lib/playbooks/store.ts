import { createHash } from 'node:crypto';
import type { dbClient } from '@/lib/supabase/scoped';
import { canAccessBrand } from '@/lib/brand-access';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { fetchPromptUsageRow } from '@/lib/prompt-usage-summary';
import { capturePostHog } from '@/lib/posthog-server';
import { siteTypeOf, type SiteType } from '@/lib/content/page-types';
import { allPlaybookKeys, optionFor } from '@/lib/playbooks/definitions';
import { parseTeamTarget } from '@/lib/playbooks/target';
import { fillIds, openFill, parsePromptFill, type PromptFill } from '@/lib/prompts/fill';

/**
 * What a playbook keeps that only a person says (00584): the goal picked, a
 * step given to someone, skipped or opened. Written with the client it is
 * given: the person's own (row-level security decides, lib/actions/playbooks)
 * or the service role once the caller's role and brand are checked (MCP and
 * Chat, lib/mcp/playbook-writes). Plain server module, so nothing here is a
 * Server Action of its own.
 */

export type Client = Awaited<ReturnType<typeof dbClient>>;

export type PlaybookWriteResult =
  | { ok: true }
  | { ok: false; failure: 'option' | 'step' | 'person' | 'value' | 'failed' };

export interface BrandRow {
  organizationId: string;
  type: SiteType;
}

export async function readBrand(supabase: Client, brandId: string): Promise<BrandRow | null> {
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

/** The brand's prompts in use: the account's locations against the plan's, and its own active ones. */
export async function readPrompts(supabase: Client, brandId: string, organizationId: string) {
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

/**
 * The brand's latest prompt fill (00785) with the suggestions still waiting
 * for a decision; null without one. `brandId`'s rows as the client may see
 * them: a caller with the service role has checked the brand first.
 */
export async function readPromptFill(
  supabase: Client,
  brandId: string,
): Promise<PromptFill | null> {
  const { data, error } = await supabase
    .from('prompt_fills')
    .select('run_id, status, parts, created_at, updated_at')
    .eq('brand_id', brandId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const fill = parsePromptFill(data);
  if (!fill || fill.status === 'writing' || fillIds(fill).length === 0) return fill;
  // A brand's waiting list is capped well under one read's 1,000 rows.
  const open = await supabase
    .from('prompt_suggestions')
    .select('id')
    .eq('brand_id', brandId)
    .eq('status', 'new')
    .limit(1000);
  if (open.error) throw new Error(open.error.message);
  return openFill(fill, new Set((open.data ?? []).map((row) => row.id)));
}

/**
 * A stable event id from what the event is about (PostHog keeps one event
 * per uuid), so two tabs sending the same step's event count once.
 */
export function eventUuid(key: string): string {
  const hex = createHash('sha256').update(key).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Start the brand's playbook with an option of its type, or switch to
 * another. The first start keeps when it was and the prompts tracked then
 * (the goal's steps read against them); a switch changes the goal only, so
 * the 14 days and the steps done stay. `userId`: who started it.
 */
export async function startPlaybookWith(
  supabase: Client,
  brandId: string,
  option: string,
  userId: string | null,
): Promise<PlaybookWriteResult> {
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

  const prompts = await readPrompts(supabase, brandId, brand.organizationId);
  const { error } = await supabase.from('brand_playbooks').insert({
    brand_id: brandId,
    option,
    started_by: userId,
    baseline: { prompts: prompts.brandPrompts },
  });
  if (error) {
    console.error('[playbooks] could not start the playbook:', error.message);
    return { ok: false, failure: 'failed' };
  }
  // Ids and kinds only (posthog-server.ts); a dropped event never fails the start.
  if (userId) {
    await capturePostHog(
      'playbook_started',
      userId,
      { brand_id: brandId, site_type: brand.type, option, prompts: prompts.brandPrompts },
      { uuid: eventUuid(`playbook_started:${brandId}`) },
    );
  }
  return { ok: true };
}

const STEP_KEYS = new Set(allPlaybookKeys().steps);

/** Keeps what a person said about one step: a step that isn't a playbook's is refused. */
export async function writePlaybookStep(
  supabase: Client,
  brandId: string,
  step: string,
  values: { assignee_id?: string | null; skipped_at?: string | null; opened_at?: string },
): Promise<PlaybookWriteResult> {
  if (!STEP_KEYS.has(step)) return { ok: false, failure: 'step' };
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
 * an action is assigned (assignAction): an id from the browser or a model
 * never reaches someone outside the brand's organization or without the brand.
 */
export async function assignPlaybookStepWith(
  supabase: Client,
  brandId: string,
  step: string,
  assigneeId: string | null,
): Promise<PlaybookWriteResult> {
  if (assigneeId) {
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
  return writePlaybookStep(supabase, brandId, step, { assignee_id: assigneeId });
}

/**
 * Keeps the team's target for the playbook's current goal (00646), or takes
 * it back (null) so the card shows the one from the data. A value that isn't
 * a share over 0 and at most 100 is refused; a brand with no playbook, or a
 * person row-level security stops (only admins and managers), writes nothing.
 */
export async function setPlaybookTargetWith(
  supabase: Client,
  brandId: string,
  value: number | null,
  userId: string | null,
): Promise<PlaybookWriteResult> {
  const target = value === null ? null : parseTeamTarget(value);
  if (value !== null && target === null) return { ok: false, failure: 'value' };
  const { data: row, error: readError } = await supabase
    .from('brand_playbooks')
    .select('option')
    .eq('brand_id', brandId)
    .maybeSingle();
  if (readError) {
    console.error('[playbooks] could not read the playbook:', readError.message);
    return { ok: false, failure: 'failed' };
  }
  if (!row) return { ok: false, failure: 'option' };
  const { data, error } = await supabase
    .from('brand_playbooks')
    .update(
      target === null
        ? { target_value: null, target_option: null, target_set_by: null, target_set_at: null }
        : {
            target_value: target,
            target_option: row.option,
            target_set_by: userId,
            target_set_at: new Date().toISOString(),
          },
    )
    .eq('brand_id', brandId)
    .select('brand_id');
  if (error) {
    console.error('[playbooks] could not keep the target:', error.message);
    return { ok: false, failure: 'failed' };
  }
  return data && data.length > 0 ? { ok: true } : { ok: false, failure: 'failed' };
}
