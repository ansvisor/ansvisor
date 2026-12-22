// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeSupabase } from './testing/fake-supabase';
import { BRAND, ORG, OTHER_ORG, PEOPLE, seedWorkspace } from './testing/chat-fixtures';

/**
 * Do it for me (growth plan item 18), server side: the brand's agent for
 * the action's ready-made agent (one the person may run, its primary skill
 * the preset's, on the action's brand; active, then paused, then a draft),
 * set up from the preset as a draft when there is none, then run on the
 * action as Run agent runs one. The question before it: Run now's facts for
 * the estimate. None for an action no ready-made agent fits.
 */

vi.mock('@/lib/supabase/admin', async () => ({
  supabaseAdmin: (await import('./testing/fake-supabase')).createFakeSupabase(),
}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({}) }));
vi.mock('@/lib/mcp/account', () => ({
  getAiUsageFor: vi.fn(async () => ({ active_plan: true, unlimited: false, percent_used: 5 })),
}));
vi.mock('./own-key-cap', () => ({
  ownKeyCapReached: vi.fn(async () => null),
  readOwnKeyCap: vi.fn(async () => null),
}));
vi.mock('./key', () => ({
  resolveChatModelKey: vi.fn(async () => ({ source: 'ansvisor' })),
  ownChatKeyProviders: vi.fn(async () => []),
  failingOwnKey: vi.fn(async () => null),
  OwnKeyUnreadableError: class extends Error {},
}));
const shares = vi.hoisted(() => ({
  value: null as {
    unlimited: boolean;
    byAgent: Map<string, { share: number; ownKeyShare: number; runs: number }>;
  } | null,
}));
vi.mock('./agent-shares', () => ({ readAgentShares: vi.fn(async () => shares.value) }));
// The run itself is Run agent's (agent-runs.test.ts): here, what it was asked to run.
const run = vi.hoisted(() => ({ refusal: null as null | { code: string } }));
vi.mock('./agent-runs', () => ({
  runAgentOnAction: vi.fn(async () =>
    run.refusal
      ? {
          ok: false,
          refusal: { kind: 'refused', status: 409, code: run.refusal.code, message: 'No.' },
        }
      : {
          ok: true,
          value: {
            run: {
              brand: 'Brand A',
              status: 'running',
              repeated: false,
              coalesced: false,
              chatId: 'chat-1',
              stopReason: null,
            },
          },
        },
  ),
}));

const { supabaseAdmin } = await import('@/lib/supabase/admin');
const db = supabaseAdmin as unknown as FakeSupabase;
const agents = await import('./agents');
const { runAgentOnAction } = await import('./agent-runs');
const { createAgentInput, DEFAULT_AGENT_SETTINGS } = await import('./agent-rules');
const { doItForMe, doItPlan } = await import('./agent-do-it');

const NOW = new Date('2026-12-10T09:00:00.000Z');
const BRAND_2 = '33333333-3333-4333-8333-333333333333';
const OTHER_BRAND = '77777777-7777-4777-8777-777777777777';
const ACTION = 'acacacac-0000-4000-8000-000000000001';

const ctxOf = async (userId: string) =>
  (await agents.readAgentContext({ userId, email: null, organizationId: ORG }))!;

async function agentOf(over: Record<string, unknown> = {}, status = 'active') {
  const result = await agents.createAgent(
    await ctxOf(PEOPLE.manager),
    createAgentInput.parse({
      name: `Agent ${Math.random()}`,
      skills: ['winback'],
      scope: { brand_ids: [BRAND] },
      ...over,
    }),
    NOW,
  );
  if (!result.ok) throw new Error(JSON.stringify(result.refusal));
  db.tables.chat_agents.find((a) => a.id === result.value.id)!.status = status;
  return result.value.id;
}

const setAction = (over: Record<string, unknown>) => Object.assign(db.tables.actions[0], over);

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  vi.mocked(runAgentOnAction).mockClear();
  run.refusal = null;
  shares.value = { unlimited: false, byAgent: new Map() };
  seedWorkspace(db);
  db.unique = { ...db.unique, chat_agents: [['organization_id', 'name']] };
  const iso = () => NOW.toISOString();
  db.defaults = {
    ...db.defaults,
    chat_agents: () => ({
      created_at: iso(),
      updated_at: iso(),
      activated_at: null,
      archived_at: null,
      paused_reason: null,
    }),
    chat_agent_triggers: () => ({ created_at: iso(), last_fired_at: null }),
  };
  db.tables.brands = [
    { id: BRAND, organization_id: ORG, name: 'Brand A', is_demo: false },
    { id: BRAND_2, organization_id: ORG, name: 'Brand B', is_demo: false },
    { id: OTHER_BRAND, organization_id: OTHER_ORG, name: 'Theirs', is_demo: false },
  ];
  db.tables.actions = [
    {
      id: ACTION,
      action_no: 1258,
      brand_no: 12,
      brand_id: BRAND,
      category: 'recover',
      kind: 'recover_lost_citations',
      status: 'new',
      payload: {},
      deleted_at: null,
    },
  ];
  db.tables.action_tasks = [];
  db.tables.action_events = [];
  db.tables.chat_agents = [];
  db.tables.chat_agent_versions = [];
  db.tables.chat_agent_triggers = [];
  db.tables.chat_agent_runs = [];
  db.rpcs = { action_entity_counts: () => [] };
});

afterEach(() => vi.unstubAllEnvs());

describe('choosing the agent', () => {
  it('picks the brand’s agent for the action’s ready-made agent, with its estimate’s facts', async () => {
    const chosen = await agentOf({ name: 'Win back', maxRunShare: 0.08 });
    await agentOf({ name: 'Brand B win back', scope: { brand_ids: [BRAND_2] } });
    await agentOf({ name: 'Report', skills: ['report'] });
    // /winback second: its primary skill is another's.
    await agentOf({ name: 'FAQ first', skills: ['faq', 'winback'] });
    await agentOf({ name: 'Win back draft' }, 'draft');
    await agentOf({ name: 'Win back archived' }, 'archived');
    shares.value = {
      unlimited: false,
      byAgent: new Map([[chosen, { share: 0.06, ownKeyShare: 0, runs: 3 }]]),
    };

    const plan = await doItPlan(await ctxOf(PEOPLE.manager), ACTION, NOW);
    expect(plan).toEqual({
      ok: true,
      value: {
        preset: 'citation-winback',
        agent: { id: chosen, name: 'Win back', status: 'active' },
        brand: 'Brand A',
        ask: {
          runBrands: 1,
          maxRunShare: 0.08,
          usage30d: { share: 0.06, ownKeyShare: 0, runs: 3 },
          keyProvider: null,
        },
      },
    });
  });

  it('runs an active agent before a paused one, and a paused one before a draft', async () => {
    const draft = await agentOf({ name: 'Draft' }, 'draft');
    const paused = await agentOf({ name: 'Paused' }, 'paused');
    const active = await agentOf({ name: 'Active' });
    const ctx = await ctxOf(PEOPLE.manager);
    const chosen = async () => {
      const plan = await doItPlan(ctx, ACTION, NOW);
      return plan.ok ? plan.value?.agent?.id : null;
    };
    expect(await chosen()).toBe(active);
    db.tables.chat_agents.find((a) => a.id === active)!.status = 'archived';
    expect(await chosen()).toBe(paused);
    db.tables.chat_agents.find((a) => a.id === paused)!.status = 'archived';
    expect(await chosen()).toBe(draft);

    const started = await doItForMe(ctx, ACTION, { name: 'Citation Win-back' }, NOW);
    expect(started).toMatchObject({
      ok: true,
      value: { agent: { id: draft, name: 'Draft', created: false }, run: { chatId: 'chat-1' } },
    });
    expect(runAgentOnAction).toHaveBeenCalledWith(ctx, draft, ACTION, NOW, undefined);
    // Nothing new set up.
    expect(db.tables.chat_agents).toHaveLength(3);
  });

  it('never runs another person’s private agent', async () => {
    const theirs = await agents.createAgent(
      await ctxOf(PEOPLE.otherManager),
      createAgentInput.parse({ name: 'Theirs', skills: ['winback'], scope: { all_brands: true } }),
      NOW,
    );
    expect(theirs.ok).toBe(true);
    const plan = await doItPlan(await ctxOf(PEOPLE.manager), ACTION, NOW);
    expect(plan).toMatchObject({ ok: true, value: { agent: null } });
  });
});

describe('creating it when missing', () => {
  it('asks with a new agent’s facts: Settings › Chat’s Max per run, no runs yet', async () => {
    const plan = await doItPlan(await ctxOf(PEOPLE.manager), ACTION, NOW);
    expect(plan).toEqual({
      ok: true,
      value: {
        preset: 'citation-winback',
        agent: null,
        brand: 'Brand A',
        ask: {
          runBrands: 1,
          maxRunShare: DEFAULT_AGENT_SETTINGS.runShareDefault,
          usage30d: { share: 0, ownKeyShare: 0, runs: 0 },
          keyProvider: null,
        },
      },
    });
    // Not metered (self-hosted): no figures.
    shares.value = { unlimited: true, byAgent: new Map() };
    expect(await doItPlan(await ctxOf(PEOPLE.manager), ACTION, NOW)).toMatchObject({
      ok: true,
      value: { ask: { usage30d: null } },
    });
    expect(db.tables.chat_agents).toEqual([]);
  });

  it('sets it up from the template as a draft on the action’s brand, then runs it', async () => {
    const ctx = await ctxOf(PEOPLE.manager);
    const started = await doItForMe(
      ctx,
      ACTION,
      { name: 'Atıf Geri Kazanımı', timeZone: 'Europe/Istanbul' },
      NOW,
    );
    expect(started.ok).toBe(true);
    const value = started.ok ? started.value! : null;
    expect(value?.agent).toMatchObject({ name: 'Atıf Geri Kazanımı', created: true });

    const [row] = db.tables.chat_agents;
    expect(row).toMatchObject({
      id: value?.agent.id,
      status: 'draft',
      visibility: 'private',
      owner_id: PEOPLE.manager,
    });
    const [version] = db.tables.chat_agent_versions;
    // The preset's skills, mode and brand.
    expect(version).toMatchObject({
      agent_id: row.id,
      skill_ids: ['winback', 'faq'],
      mode: 'auto',
      scope: { brand_ids: [BRAND] },
    });
    // Its trigger is kept for when the person turns it on; a draft's never fires.
    expect(db.tables.chat_agent_triggers).toEqual([
      expect.objectContaining({ agent_id: row.id, kind: 'signal' }),
    ]);
    expect(runAgentOnAction).toHaveBeenCalledWith(ctx, row.id, ACTION, NOW, undefined);

    // The next click runs the one it set up.
    const again = await doItForMe(ctx, ACTION, { name: 'Atıf Geri Kazanımı' }, NOW);
    expect(again).toMatchObject({ ok: true, value: { agent: { id: row.id, created: false } } });
    expect(db.tables.chat_agents).toHaveLength(1);
  });

  it('names it in English without a name from the page, with the brand when taken', async () => {
    await agentOf({ name: 'Citation Win-back', skills: ['report'] });
    const started = await doItForMe(await ctxOf(PEOPLE.manager), ACTION, {}, NOW);
    expect(started).toMatchObject({
      ok: true,
      value: { agent: { name: 'Citation Win-back · Brand A', created: true } },
    });
  });

  it('keeps the draft it set up when the run is then refused', async () => {
    run.refusal = { code: 'ai_limit' };
    const ctx = await ctxOf(PEOPLE.manager);
    expect(await doItForMe(ctx, ACTION, {}, NOW)).toMatchObject({
      ok: false,
      refusal: { code: 'ai_limit' },
    });
    expect(db.tables.chat_agents).toHaveLength(1);
    expect(await doItPlan(ctx, ACTION, NOW)).toMatchObject({
      ok: true,
      value: { agent: { status: 'draft' } },
    });
  });

  it('sets nothing up for someone who may not make agents', async () => {
    const result = await doItForMe(await ctxOf(PEOPLE.analyst), ACTION, {}, NOW);
    expect(result).toMatchObject({ ok: false, refusal: { kind: 'denied', status: 403 } });
    expect(db.tables.chat_agents).toEqual([]);
    expect(runAgentOnAction).not.toHaveBeenCalled();
  });
});

describe('the fallback and the action’s scope', () => {
  it('answers none for an action no ready-made agent fits, and sets nothing up', async () => {
    setAction({ category: 'growth', kind: 'create_content_for_topics' });
    const ctx = await ctxOf(PEOPLE.manager);
    expect(await doItPlan(ctx, ACTION, NOW)).toEqual({ ok: true, value: null });
    expect(await doItForMe(ctx, ACTION, {}, NOW)).toEqual({ ok: true, value: null });
    expect(db.tables.chat_agents).toEqual([]);
    expect(runAgentOnAction).not.toHaveBeenCalled();
  });

  it('reads the action as a run does: the person’s workspace and brands, open', async () => {
    const ctx = await ctxOf(PEOPLE.manager);
    setAction({ brand_id: OTHER_BRAND });
    expect(await doItForMe(ctx, ACTION, {}, NOW)).toMatchObject({
      ok: false,
      refusal: { status: 404, code: 'action_not_found' },
    });
    setAction({ brand_id: BRAND, status: 'completed' });
    expect(await doItPlan(ctx, ACTION, NOW)).toMatchObject({
      ok: false,
      refusal: { status: 409, code: 'action_closed' },
    });
    setAction({ status: 'new' });
    const shared = { ...ctx, viewer: { ...ctx.viewer, brandAccess: [BRAND_2] } };
    expect(await doItForMe(shared, ACTION, {}, NOW)).toMatchObject({
      ok: false,
      refusal: { code: 'action_not_found' },
    });
    expect(db.tables.chat_agents).toEqual([]);
    expect(runAgentOnAction).not.toHaveBeenCalled();
  });
});
