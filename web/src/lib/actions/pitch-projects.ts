'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { isCloud, isWithinLimit } from '@/config/plans';
import { assertWritable } from '@/lib/subscription-guard';
import { countPlanBrands } from '@/lib/plan-brand-count';
import { getOrgLocationUsage, locationLimitMessage } from '@/lib/prompt-locations';
import { recordActivity, sessionActorId } from '@/lib/activity-log/record';
import { getPitchUsage, pitchActivePrompts } from '@/lib/pitch-usage';
import {
  pitchLimitsOf,
  pitchRefusal,
  pitchState,
  type PitchLimits,
  type PitchRefusal,
  type PitchUsage,
} from '@/lib/pitch-projects';

/**
 * Pitch projects (00677, #3644): what the brand switcher offers, and Convert
 * to brand. A pitch starts through createBrand({ pitch: true }), so it is set
 * up like any brand. Only async functions are exported here.
 */

export interface PitchRoom {
  /** The plan's pitch limits; zeros when it has none. */
  limits: PitchLimits;
  usage: PitchUsage;
  /** Why a new one can't start now, or null when it can. */
  refusal: PitchRefusal | null;
}

/**
 * The caller's workspace's pitch limits and use, for "New pitch project"
 * (2 of 3 running · 7 of 10 this month). Only reads; createBrand enforces.
 * Null for a person without a workspace, or off the cloud.
 */
export async function getPitchRoom(): Promise<PitchRoom | null> {
  if (!isCloud()) return null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase
    .from('profiles')
    .select('organization_id')
    .eq('id', user.id)
    .maybeSingle();
  const orgId = profile?.organization_id as string | undefined;
  if (!orgId) return null;
  const limits = pitchLimitsOf(await getOrgPlan(orgId));
  if (limits.atOnce <= 0) {
    return { limits, usage: { running: 0, startedThisMonth: 0 }, refusal: 'not_offered' };
  }
  const usage = await getPitchUsage(supabase, orgId);
  return { limits, usage, refusal: pitchRefusal(limits, usage) };
}

export type ConvertPitchResult =
  | { ok: true }
  | {
      ok: false;
      reason: 'not_found' | 'not_pitch' | 'not_allowed' | 'brands_full' | 'prompts_full';
      error: string;
    };

/**
 * Convert to brand: the pitch becomes one of the plan's brands and keeps
 * everything (its prompts, competitors, history, reports and share links),
 * the same row with its pitch end cleared. It needs a free brand on the plan
 * and room for its prompts' locations. An ended pitch tracks again, unless
 * Ansvisor staff stopped it. Admins and Managers only, as adding a brand.
 */
export async function convertPitchProject(brandId: string): Promise<ConvertPitchResult> {
  await assertWritable({ brandId });
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: 'not_allowed', error: 'Sign in again to continue.' };

  // Read through the person's session: a brand they can't see is not found.
  const [{ data: profile }, { data: brand }] = await Promise.all([
    supabase.from('profiles').select('organization_id, role').eq('id', user.id).maybeSingle(),
    supabase
      .from('brands')
      .select('id, organization_id, name, is_active, staff_stopped_at, pitch_expires_at')
      .eq('id', brandId)
      .maybeSingle(),
  ]);
  if (!brand || !profile || brand.organization_id !== profile.organization_id) {
    return { ok: false, reason: 'not_found', error: 'This brand isn’t in your workspace.' };
  }
  if (profile.role !== 'admin' && profile.role !== 'manager') {
    return {
      ok: false,
      reason: 'not_allowed',
      error: 'Only Admins and Managers can convert a pitch project.',
    };
  }
  const state = pitchState(brand.pitch_expires_at as string | null);
  if (state.kind === 'brand') {
    return { ok: false, reason: 'not_pitch', error: 'This brand isn’t a pitch project.' };
  }

  const orgId = brand.organization_id as string;
  const plan = await getOrgPlan(orgId);
  const [brands, usage, prompts] = await Promise.all([
    countPlanBrands(supabase, orgId),
    getOrgLocationUsage(supabase, orgId),
    pitchActivePrompts(supabase, brandId),
  ]);
  if (!isWithinLimit(plan, 'maxBrands', brands)) {
    const max = plan.limits.maxBrands;
    return {
      ok: false,
      reason: 'brands_full',
      error: `Your plan's ${max} brand${max === 1 ? '' : 's'} are in use. Remove one, then convert this pitch.`,
    };
  }
  const full = locationLimitMessage(plan, usage.total, prompts);
  if (full) return { ok: false, reason: 'prompts_full', error: full };

  // An ended pitch was paused when it ended; it tracks again, unless staff stopped it.
  const resume = state.kind === 'ended' && !brand.staff_stopped_at;
  // Loaded here only: the brand menu imports this module, and with it every
  // page's tests, which have no Supabase settings.
  const { supabaseAdmin } = await import('@/lib/supabase/admin');
  const { data: converted, error } = await supabaseAdmin
    .from('brands')
    .update({ pitch_expires_at: null, ...(resume && { is_active: true }) })
    .eq('id', brandId)
    .eq('organization_id', orgId)
    .not('pitch_expires_at', 'is', null)
    .select('id');
  if (error) throw new Error(error.message);
  if ((converted ?? []).length !== 1) {
    return { ok: false, reason: 'not_pitch', error: 'This brand isn’t a pitch project.' };
  }
  const { error: logError } = await supabaseAdmin
    .from('brand_pitches')
    .update({ converted_at: new Date().toISOString() })
    .eq('brand_id', brandId)
    .eq('organization_id', orgId);
  if (logError) console.error('[pitch] the conversion was not logged', logError.message);

  await recordActivity({
    organizationId: orgId,
    brandId,
    actorId: await sessionActorId(supabase),
    action: 'brand.settings_saved',
    target: { type: 'brand', id: brandId },
    details: { name: brand.name as string, pitchConverted: true },
  });
  revalidatePath('/dashboard', 'layout');
  return { ok: true };
}

export interface PitchConversion {
  /** The plan's brands in use and its limit (-1 = no limit). */
  brands: { used: number; max: number };
  /** The plan's prompt locations in use and its limit (-1 = no limit). */
  locations: { used: number; max: number };
  /** The pitch's active prompts: the locations it takes once converted. */
  prompts: number;
}

/**
 * What converting the pitch would take of the plan, for the Convert dialog's
 * Now and After. Only reads, through the person's session: null when the
 * brand isn't a pitch they can see. convertPitchProject checks again.
 */
export async function getPitchConversion(brandId: string): Promise<PitchConversion | null> {
  const supabase = await createClient();
  const { data: brand } = await supabase
    .from('brands')
    .select('id, organization_id, pitch_expires_at')
    .eq('id', brandId)
    .maybeSingle();
  if (!brand?.pitch_expires_at) return null;
  const orgId = brand.organization_id as string;
  const [plan, brands, usage, prompts] = await Promise.all([
    getOrgPlan(orgId),
    countPlanBrands(supabase, orgId),
    getOrgLocationUsage(supabase, orgId),
    pitchActivePrompts(supabase, brandId),
  ]);
  return {
    brands: { used: brands, max: plan.limits.maxBrands },
    locations: { used: usage.total, max: plan.limits.maxPrompts },
    prompts,
  };
}
