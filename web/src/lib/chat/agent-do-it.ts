import { createTranslator } from 'next-intl';
import messages from '../../../messages/en.json';
import { personTimeZone } from '@/lib/account-time-zone';
import { doItPresetId } from '@/lib/action-center/do-it-for-me';
import { coversBrand, readActionForRun } from './agent-action';
import { createBody, formFromPreset, modelKeyProvider } from './agent-form';
import { createAgentInput, type AgentStatus } from './agent-rules';
import { runAgentOnAction, type ActionRunItem } from './agent-runs';
import { readAgentShares } from './agent-shares';
import { presetOnInstall, readyPreset, type AgentPreset } from './agents/catalog';
import {
  createAgent,
  readRunKeys,
  refused,
  runnableAgents,
  type AgentContext,
  type AgentResult,
  type AgentUsageView,
  type LoadedAgent,
} from './agents';

/**
 * Do it for me on an Action Center action (growth plan item 18): one
 * confirm runs the ready-made agent that fits the action's type
 * (action-center/do-it-for-me.ts) on it, as Run agent runs a picked one.
 * The brand's agent for it is one the person may run whose primary skill
 * is the preset's and whose scope covers the action's brand: active first,
 * then paused, then a draft (the one Do it for me set up before). Without
 * one, it is set up from the preset as Agent Center's "Use this agent" and
 * Save as draft do (formFromPreset, createBody, createAgent): a draft, on
 * the action's brand, so its triggers fire only once the person turns it
 * on. Never Full auto: one yes to one run isn't choosing that. The action
 * is read as a run reads it (readActionForRun: the person's workspace and
 * brands, open, never the demo brand's), so no id reaches the admin client
 * unscoped. Server only.
 */

const presetsT = createTranslator({ locale: 'en', messages, namespace: 'chatAgents.presets' });

/** The agents Do it for me may run, best first. */
const STATUS_ORDER: readonly AgentStatus[] = ['active', 'paused', 'draft'];

/** A share read for an agent with no runs, or a new one: nothing to estimate from yet. */
const NO_USAGE: AgentUsageView = { share: 0, ownKeyShare: 0, runs: 0 };

/** What Do it for me runs, and what its question says before anything runs. */
export interface DoItPlan {
  /** The ready-made agent, by its preset id: its name is chatAgents.presets.{id}.name. */
  preset: string;
  /** The brand's agent for it, or null: one is set up from the preset on the person's yes. */
  agent: { id: string; name: string; status: 'active' | 'paused' | 'draft' } | null;
  /** The action's brand, by name. */
  brand: string;
  /**
   * Run now's question's facts (RunNowDialog, UX-03), for one run on the
   * action's brand: its Max per run (a new agent's is Settings › Chat's),
   * its last 30 days' use (none yet for a new one; null when not metered or
   * not read) and the own key its model runs on (absent when not read).
   */
  ask: {
    runBrands: 1;
    maxRunShare: number;
    usage30d: AgentUsageView | null;
    keyProvider?: string | null;
  };
}

/** What Do it for me started: the agent (set up now or not) and its run on the action. */
export interface DoItStarted {
  agent: { id: string; name: string; created: boolean };
  run: ActionRunItem;
}

interface Fit {
  preset: AgentPreset;
  agent: LoadedAgent | null;
  brand: { id: string; name: string };
}

/**
 * The action's ready-made agent and the brand's agent for it; null when
 * none fits the action's type, or this install doesn't offer its preset
 * (Run agent's picker then stays the way).
 */
async function findFit(
  ctx: AgentContext,
  actionId: string,
  now: Date,
): Promise<AgentResult<Fit | null>> {
  const action = await readActionForRun(ctx, actionId, now);
  if (!action.ok) return action;
  const { snapshot, brand } = action.value;
  const org = ctx.actor.organizationId;
  const ready = readyPreset(doItPresetId(snapshot), org);
  if (!ready) return { ok: true, value: null };
  const preset = presetOnInstall(ready, org);
  const primary = preset.skills[0];
  const theirs = (await runnableAgents(ctx, STATUS_ORDER)).filter(
    (agent) =>
      agent.row.kind !== 'operator' &&
      coversBrand(agent, brand.id) &&
      agent.version?.skill_ids[0] === primary,
  );
  // Newest change first within a status, as runnableAgents reads them.
  const rank = (agent: LoadedAgent) => STATUS_ORDER.indexOf(agent.row.status);
  const agent = [...theirs].sort((a, b) => rank(a) - rank(b))[0] ?? null;
  return { ok: true, value: { preset, agent, brand } };
}

/** The question before Do it for me runs anything; null when no ready-made agent fits the action. */
export async function doItPlan(
  ctx: AgentContext,
  actionId: string,
  now = new Date(),
): Promise<AgentResult<DoItPlan | null>> {
  const fit = await findFit(ctx, actionId, now);
  if (!fit.ok) return fit;
  if (!fit.value) return { ok: true, value: null };
  const { preset, agent, brand } = fit.value;
  const [shares, keys] = await Promise.all([
    readAgentShares(ctx.actor.organizationId, 'days30'),
    readRunKeys(ctx),
  ]);
  const usage30d =
    !shares || shares.unlimited
      ? null
      : agent
        ? (shares.byAgent.get(agent.row.id) ?? NO_USAGE)
        : NO_USAGE;
  // A new agent runs Auto, as the preset's form starts it.
  const model = agent?.version?.model ?? 'auto';
  return {
    ok: true,
    value: {
      preset: preset.id,
      agent: agent
        ? {
            id: agent.row.id,
            name: agent.row.name,
            status: agent.row.status as 'active' | 'paused' | 'draft',
          }
        : null,
      brand: brand.name,
      ask: {
        runBrands: 1,
        maxRunShare: agent ? agent.row.max_run_share : ctx.settings.runShareDefault,
        usage30d,
        ...(keys ? { keyProvider: modelKeyProvider(model, keys) } : {}),
      },
    },
  };
}

/**
 * The brand's agent for the preset, set up as Agent Center sets one up from
 * it: named by the preset (in the person's language when the page sends
 * it, with the brand or a number when taken), private, on the action's
 * brand, its schedules on the person's clock. A draft.
 */
async function setUpAgent(
  ctx: AgentContext,
  fit: Fit,
  input: { name?: string; timeZone?: string | null },
  now: Date,
): Promise<AgentResult<{ id: string; name: string }>> {
  const timeZone = await personTimeZone(ctx.actor.userId, input.timeZone);
  const form = formFromPreset(
    // 'policy': Full auto starts on Auto, ask before changes.
    { brands: [fit.brand], runShareDefault: ctx.settings.runShareDefault, fullAuto: 'policy' },
    fit.preset,
    { timeZone, brandId: fit.brand.id },
  );
  const title = input.name?.trim() || presetsT(`${fit.preset.id}.name` as never);
  const body = createAgentInput.safeParse(createBody(form, ctx.viewer.role, title));
  if (!body.success) {
    console.error('[chat/agents] Do it for me could not build its agent:', body.error.message);
    return refused('failed');
  }
  const made = await createAgent(ctx, body.data, now);
  if (!made.ok) return made;
  return { ok: true, value: { id: made.value.id, name: made.value.name } };
}

/**
 * Do it for me, on the person's yes: the brand's agent for the action, set
 * up from its preset when there is none, then its run on the action
 * (runAgentOnAction: its checks, its History line, its queue). Null when
 * no ready-made agent fits the action. An agent set up whose run is then
 * refused stays, a draft: the next click runs it.
 */
export async function doItForMe(
  ctx: AgentContext,
  actionId: string,
  input: { name?: string; timeZone?: string | null } = {},
  now = new Date(),
  driver?: Parameters<typeof runAgentOnAction>[4],
): Promise<AgentResult<DoItStarted | null>> {
  const fit = await findFit(ctx, actionId, now);
  if (!fit.ok) return fit;
  if (!fit.value) return { ok: true, value: null };
  let agent = fit.value.agent
    ? { id: fit.value.agent.row.id, name: fit.value.agent.row.name }
    : null;
  const created = !agent;
  if (!agent) {
    const made = await setUpAgent(ctx, fit.value, input, now);
    if (!made.ok) return made;
    agent = made.value;
  }
  const ran = await runAgentOnAction(ctx, agent.id, actionId, now, driver);
  if (!ran.ok) return ran;
  return { ok: true, value: { agent: { ...agent, created }, run: ran.value.run } };
}
