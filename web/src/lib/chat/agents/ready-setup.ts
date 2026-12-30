import { NextResponse } from 'next/server';
import { PLANS } from '@/config/plans';
import { workAreasOf, type WorkAreaId } from '@/lib/menu-access';
import { clientSendingOffered } from '@/lib/agency-plans';
import { createClient } from '@/lib/supabase/server';
import { modeDenial } from '../agent-rules';
import { readAgentContext, type AgentContext } from '../agents';
import { planGateLock } from '../plan-facts';
import { chatActor } from '../run-api';
import {
  AGENT_PRESETS,
  CLIENT_PRESET,
  FULL_AUTO_PLAN,
  presetGate,
  presetOffered,
  presetsOnInstall,
  type AgentPreset,
  type PresetLock,
} from './catalog';

/**
 * What Agent Center's Ready to use cards say about the workspace's plan
 * (AGENTS plan §5): a ready preset whose mode the plan keeps closed shows
 * the plan it needs and the one the workspace is on, by planGateLock as
 * Chat's tools are gated; one an Admin turned off in Settings › Chat says
 * so. Plan names only, never a price. Server only: the plan facts hold the
 * AI budgets.
 */

export function presetLocksFor(
  ctx: Pick<AgentContext, 'plan' | 'settings' | 'viewer'> & {
    actor?: Pick<AgentContext['actor'], 'organizationId'>;
  },
): Record<string, PresetLock> {
  const locks: Record<string, PresetLock> = {};
  for (const preset of AGENT_PRESETS) {
    if (preset.status !== 'ready' || !presetOffered(preset, ctx.actor?.organizationId)) continue;
    const needs = planGateLock(ctx.plan, presetGate(preset));
    const denial = modeDenial(preset.mode, ctx.plan, ctx.settings, ctx.viewer.role);
    if (needs || denial?.denial.code === 'plan_locked') {
      locks[preset.id] = {
        kind: 'plan',
        plan: PLANS[needs ?? FULL_AUTO_PLAN].name,
        current: ctx.plan.planName,
      };
    } else if (denial) {
      locks[preset.id] = { kind: 'policy' };
    }
  }
  return locks;
}

/** The signed-in person's locks; none when they can't be read (New agent checks again). */
export async function readPresetLocks(): Promise<Record<string, PresetLock>> {
  try {
    const actor = await chatActor();
    if (actor instanceof NextResponse) return {};
    const ctx = await readAgentContext(actor);
    return ctx ? presetLocksFor(ctx) : {};
  } catch (err) {
    console.error('[chat/agents] could not read the ready-to-use agents’ plan locks:', err);
    return {};
  }
}

const WITHOUT_CLIENTS = AGENT_PRESETS.filter((preset) => preset.id !== CLIENT_PRESET);

/**
 * The ready-to-use agents as this install offers them to the signed-in
 * person's workspace (presetsOnInstall): the AEO Operator only where
 * CHAT_OPERATOR is on for it, the Agency Client Reporter only where sending
 * to clients is offered. A workspace that can't be read gets the install's
 * list without the agents a workspace flag or plan narrows.
 */
export async function readOfferedPresets(): Promise<AgentPreset[]> {
  try {
    const actor = await chatActor();
    if (actor instanceof NextResponse) return presetsOnInstall(WITHOUT_CLIENTS, null);
    const plan = (await readAgentContext(actor))?.plan;
    const clients =
      !!plan &&
      clientSendingOffered({ isCloud: !plan.selfHosted, contractPlan: plan.contractPlan });
    return presetsOnInstall(clients ? AGENT_PRESETS : WITHOUT_CLIENTS, actor.organizationId);
  } catch (err) {
    console.error('[chat/agents] could not read the workspace for its ready-to-use agents:', err);
    return presetsOnInstall(WITHOUT_CLIENTS, null);
  }
}

/**
 * The signed-in person's work areas (Settings › Menu access, 00374): the
 * Ready to use cards made for them come first, marked For your role. None
 * when they can't be read; the cards then keep the catalog's order.
 */
export async function readMyWorkAreas(): Promise<WorkAreaId[]> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return [];
    const { data, error } = await supabase
      .from('profiles')
      .select('work_areas, work_areas_asked_at')
      .eq('id', user.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return workAreasOf(data);
  } catch (err) {
    console.error('[chat/agents] could not read the person’s work areas:', err);
    return [];
  }
}
