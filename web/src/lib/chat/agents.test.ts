// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeSupabase } from './testing/fake-supabase';
import { BRAND, ORG, OTHER_ORG, PEOPLE, seedWorkspace } from './testing/chat-fixtures';

/**
 * Chat's agents (CHAT-21; CHAT-27 §E): created as drafts by Admins and
 * Managers only, each change of what one does a new immutable version, the
 * states as §G has them with the activation checks, the plan's gates and
 * caps, names unique in the workspace whatever their case, every change in
 * the Activity log with the agent, and nothing but shares of the AI limit
 * for the browser.
 */

vi.mock('@/lib/supabase/admin', async () => ({
  supabaseAdmin: (await import('./testing/fake-supabase')).createFakeSupabase(),
}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({}) }));
const usage = vi.hoisted(() => ({
  percent: 10,
  own: false,
  shares: null as unknown,
  keyFailing: null as { class: string; provider: string } | null,
}));
vi.mock('@/lib/mcp/account', () => ({
  getAiUsageFor: vi.fn(async () => ({
    active_plan: true,
    unlimited: false,
    percent_used: usage.percent,
  })),
}));
const keyCap = vi.hoisted(() => ({
  reached: null as { reached: boolean; renewsAt: string | null } | null,
  read: null as { reached: boolean; renewsAt: string | null } | null,
}));
vi.mock('./own-key-cap', () => ({
  ownKeyCapReached: vi.fn(async () => keyCap.reached),
  readOwnKeyCap: vi.fn(async () => keyCap.read),
}));
vi.mock('./key', () => ({
  resolveChatModelKey: vi.fn(async () => ({
    source: usage.own ? 'own' : 'ansvisor',
    config: { provider: 'anthropic' },
  })),
  failingOwnKey: vi.fn(async () => usage.keyFailing ?? null),
  ownChatKeyProviders: vi.fn(async () => []),
}));
vi.mock('./agent-shares', () => ({ readAgentShares: vi.fn(async () => usage.shares) }));

const { supabaseAdmin } = await import('@/lib/supabase/admin');
const db = supabaseAdmin as unknown as FakeSupabase;
const agents = await import('./agents');
const runs = await import('./agent-runs');
const { createAgentInput, updateAgentInput } = await import('./agent-rules');

const NOW = new Date('2026-10-29T12:00:00.000Z');
const BRAND_2 = '33333333-3333-4333-8333-333333333333';
const DEMO = '66666666-6666-4666-8666-666666666666';
const FOREIGN = '77777777-7777-4777-8777-777777777777';

const actor = (userId: string) => ({ userId, email: null, organizationId: ORG });

async function ctxOf(userId: string) {
  const ctx = await agents.readAgentContext(actor(userId));
  if (!ctx) throw new Error('no context');
  return ctx;
}

const input = (over: Record<string, unknown> = {}) =>
  createAgentInput.parse({
    name: 'Win back citations',
    skills: ['winback', 'faq'],
    scope: { brand_ids: [BRAND] },
    ...over,
  });

async function create(userId: string, over: Record<string, unknown> = {}) {
  const result = await agents.createAgent(await ctxOf(userId), input(over), NOW);
  if (!result.ok) throw new Error(JSON.stringify(result.refusal));
  return result.value;
}

const rows = (table: string) => db.tables[table] ?? [];
const agentRow = (id: string) => rows('chat_agents').find((r) => r.id === id)!;
const logRows = (key?: string) =>
  rows('chat_activity_log').filter((r) => !key || r.summary_key === key);

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  seedWorkspace(db);
  usage.percent = 10;
  usage.own = false;
  usage.shares = null;
  usage.keyFailing = null;
  db.unique = {
    ...db.unique,
    chat_agents: [['organization_id', 'name']],
    chat_agent_versions: [['agent_id', 'version']],
  };
  const iso = () => NOW.toISOString();
  db.defaults = {
    ...db.defaults,
    chat_agents: () => ({
      created_at: iso(),
      updated_at: iso(),
      activated_at: null,
      archived_at: null,
      paused_reason: null,
      max_month_share: null,
    }),
    chat_agent_versions: () => ({ created_at: iso() }),
    chat_agent_triggers: () => ({ created_at: iso(), last_fired_at: null }),
    chat_agent_runs: () => ({
      queued_at: iso(),
      started_at: null,
      finished_at: null,
      skipped_reason: null,
      stop_reason: null,
      usage_share: 0,
      outcome: null,
      outcome_confidence: null,
    }),
  };
  db.tables.brands = [
    { id: BRAND, organization_id: ORG, name: 'Brand A', is_demo: false },
    { id: BRAND_2, organization_id: ORG, name: 'Brand B', is_demo: false },
    { id: DEMO, organization_id: ORG, name: 'Demo', is_demo: true },
    { id: FOREIGN, organization_id: OTHER_ORG, name: 'Theirs', is_demo: false },
  ];
  db.tables.profiles = db.tables.profiles.map((p) => ({ ...p, full_name: 'Sam Lee' }));
  db.tables.topics = [];
  db.tables.chat_agents = [];
  db.tables.chat_agent_versions = [];
  db.tables.chat_agent_triggers = [];
  db.tables.chat_agent_runs = [];
  db.tables.chat_conversations = [];
});

afterEach(() => vi.unstubAllEnvs());

describe('creating an agent', () => {
  it('saves a draft with its first version, its triggers and a log row with the agent', async () => {
    db.tables.chat_settings = [
      {
        organization_id: ORG,
        agent_run_share_default: 0.15,
        agents_full_auto: true,
        workspace_agents_admins_only: false,
        full_auto_for_members: true,
      },
    ];
    const detail = await create(PEOPLE.manager, {
      triggers: [
        {
          kind: 'schedule',
          config: { type: 'recurring', rrule: 'FREQ=WEEKLY;BYDAY=MO;BYHOUR=9', timezone: 'UTC' },
        },
      ],
    });
    expect(detail).toMatchObject({
      name: 'Win back citations',
      status: 'draft',
      mine: true,
      ownerInitials: 'SL',
      skills: ['winback', 'faq'],
      mode: 'auto',
      version: 1,
      maxRunShare: 0.15,
      maxMonthShare: null,
      scope: { allBrands: false, brands: ['Brand A'] },
    });
    expect(detail.triggers).toEqual([
      expect.objectContaining({ kind: 'schedule', nextFireAt: '2026-11-02T09:00:00.000Z' }),
    ]);
    expect(agentRow(detail.id)).toMatchObject({ owner_id: PEOPLE.manager, status: 'draft' });
    expect(rows('chat_agent_versions')).toEqual([
      expect.objectContaining({ agent_id: detail.id, version: 1, skill_ids: ['winback', 'faq'] }),
    ]);
    expect(logRows('agentCreated')).toEqual([
      expect.objectContaining({
        agent_id: detail.id,
        user_id: PEOPLE.manager,
        kind: 'change',
        class: 'write',
        approval_kind: 'run',
        tool_key: 'agents',
        target_type: 'chat_agent',
        summary_params: { name: 'Win back citations' },
      }),
    ]);
  });

  it('refuses an Analyst with the out-of-permission answer, and logs the denial', async () => {
    const result = await agents.createAgent(await ctxOf(PEOPLE.analyst), input(), NOW);
    expect(result.ok).toBe(false);
    if (result.ok || result.refusal.kind !== 'denied') throw new Error('expected a denial');
    expect(result.refusal).toMatchObject({ status: 403, code: 'forbidden_role' });
    expect(result.refusal.denial).toMatchObject({
      asked: 'You asked: Create an agent.',
      rule: { kind: 'role' },
      whoCan: 'Admins and Managers can do this.',
      nextActions: ['ask_admin', 'see_access'],
    });
    expect(rows('chat_agents')).toEqual([]);
    expect(rows('chat_activity_log')).toEqual([
      expect.objectContaining({ kind: 'access.denied', denial_code: 'forbidden_role' }),
    ]);
  });

  it('keeps names unique in the workspace whatever their case', async () => {
    await create(PEOPLE.manager);
    const again = await agents.createAgent(
      await ctxOf(PEOPLE.admin),
      input({ name: 'WIN BACK citations' }),
      NOW,
    );
    expect(again).toMatchObject({
      ok: false,
      refusal: { kind: 'refused', status: 409, code: 'name_taken' },
    });
  });

  it('never says a private agent’s name to someone who can’t see it (W2-15)', async () => {
    await create(PEOPLE.otherManager, { name: 'Secret plan' });
    const taken = await agents.createAgent(
      await ctxOf(PEOPLE.manager),
      input({ name: 'secret PLAN' }),
      NOW,
    );
    expect(taken).toMatchObject({
      ok: false,
      refusal: { kind: 'refused', status: 409, code: 'name_taken_hidden' },
    });
    expect(JSON.stringify(taken)).not.toMatch(/secret plan/i);
    // Renaming into it: the same.
    const { id } = await create(PEOPLE.manager, { name: 'Mine' });
    const renamed = await agents.updateAgent(
      await ctxOf(PEOPLE.manager),
      id,
      updateAgentInput.parse({ name: 'Secret plan' }),
    );
    expect(renamed).toMatchObject({ ok: false, refusal: { code: 'name_taken_hidden' } });
    expect(JSON.stringify(renamed)).not.toMatch(/secret plan/i);
    // An Admin sees every agent: the name is said.
    const admin = await agents.createAgent(
      await ctxOf(PEOPLE.admin),
      input({ name: 'Secret plan' }),
      NOW,
    );
    expect(admin).toMatchObject({ ok: false, refusal: { code: 'name_taken' } });
  });

  it('names an agent the person didn’t name by §O against every agent, hidden ones included (W2-15)', async () => {
    await create(PEOPLE.otherManager, { name: 'Win back lost citations' });
    const first = await create(PEOPLE.manager, { name: 'Win back lost citations', autoName: true });
    expect(first.name).toBe('Win back lost citations · Brand A');
    const second = await create(PEOPLE.manager, {
      name: 'Win back lost citations',
      autoName: true,
    });
    expect(second.name).toBe('Win back lost citations 2');
  });

  it('locks Full auto below Growth and the monthly cap to Admins', async () => {
    db.tables.organizations[0].plan = 'starter';
    const fullAuto = await agents.createAgent(
      await ctxOf(PEOPLE.admin),
      input({ mode: 'full_auto' }),
      NOW,
    );
    expect(fullAuto).toMatchObject({
      ok: false,
      refusal: { kind: 'denied', code: 'plan_locked', denial: { needsPlan: 'Growth' } },
    });
    const cap = await agents.createAgent(
      await ctxOf(PEOPLE.manager),
      input({ maxMonthShare: 0.3 }),
      NOW,
    );
    expect(cap).toMatchObject({ ok: false, refusal: { code: 'forbidden_role' } });
    expect((await create(PEOPLE.admin, { maxMonthShare: 0.3 })).maxMonthShare).toBe(0.3);
  });

  it('lets an agent run others of the workspace on Growth: never itself, an archived one or another’s', async () => {
    const callee = (await create(PEOPLE.manager, { name: 'FAQ writer' })).id;
    const caller = await create(PEOPLE.manager, { canCall: [callee] });
    expect(rows('chat_agent_versions').find((v) => v.agent_id === caller.id)?.can_call).toEqual([
      callee,
    ]);
    const ctx = await ctxOf(PEOPLE.manager);
    expect(
      await agents.createAgent(ctx, input({ name: 'Theirs', canCall: [FOREIGN] }), NOW),
    ).toMatchObject({ ok: false, refusal: { status: 400, code: 'agent_not_found' } });
    expect(
      await agents.updateAgent(
        ctx,
        caller.id,
        updateAgentInput.parse({ canCall: [caller.id], expectedVersion: 1 }),
        NOW,
      ),
    ).toMatchObject({ ok: false, refusal: { code: 'agent_not_found' } });
    agentRow(callee).status = 'archived';
    expect(
      await agents.createAgent(ctx, input({ name: 'Another', canCall: [callee] }), NOW),
    ).toMatchObject({ ok: false, refusal: { code: 'agent_not_found' } });
    agentRow(callee).status = 'draft';
    db.tables.organizations[0].plan = 'starter';
    expect(
      await agents.createAgent(
        await ctxOf(PEOPLE.manager),
        input({ name: 'Another', canCall: [callee] }),
        NOW,
      ),
    ).toMatchObject({
      ok: false,
      refusal: { code: 'plan_locked', denial: { needsPlan: 'Growth' } },
    });
  });

  it('lets Can call name only agents the person saving it sees; a copy drops the others', async () => {
    // An Admin's private agent, and a workspace agent naming it.
    const hidden = (await create(PEOPLE.admin, { name: 'Private helper' })).id;
    const shared = (await create(PEOPLE.admin, { name: 'FAQ writer', visibility: 'workspace' })).id;
    const caller = await create(PEOPLE.admin, {
      visibility: 'workspace',
      canCall: [hidden, shared],
    });
    const ctx = await ctxOf(PEOPLE.manager);
    expect(
      await agents.createAgent(ctx, input({ name: 'Mine', canCall: [hidden] }), NOW),
    ).toMatchObject({ ok: false, refusal: { code: 'agent_not_found' } });
    // An Admin's pick stays when a Manager edits the agent; one they add has to be theirs to see.
    agentRow(caller.id).owner_id = PEOPLE.manager;
    const mine = (await create(PEOPLE.manager, { name: 'Their own' })).id;
    expect(
      await agents.updateAgent(
        ctx,
        caller.id,
        updateAgentInput.parse({ canCall: [hidden, shared, mine], expectedVersion: 1 }),
        NOW,
      ),
    ).toMatchObject({ ok: true });
    const copy = await agents.duplicateAgent(ctx, caller.id, NOW);
    expect(copy).toMatchObject({ ok: true });
    const copyId = (copy as { value: { id: string } }).value.id;
    expect(rows('chat_agent_versions').find((v) => v.agent_id === copyId)?.can_call).toEqual([
      shared,
      mine,
    ]);
  });

  it('takes only the workspace’s brands and topics, never the demo brand', async () => {
    const ctx = await ctxOf(PEOPLE.manager);
    expect(
      await agents.createAgent(ctx, input({ scope: { brand_ids: [FOREIGN] } }), NOW),
    ).toMatchObject({ ok: false, refusal: { code: 'brand_not_found' } });
    expect(
      await agents.createAgent(ctx, input({ scope: { brand_ids: [DEMO] } }), NOW),
    ).toMatchObject({ ok: false, refusal: { status: 402, code: 'demo_brand' } });
    db.tables.topics = [{ id: FOREIGN, brand_id: BRAND_2 }];
    expect(
      await agents.createAgent(
        ctx,
        input({ scope: { brand_ids: [BRAND], topic_ids: [FOREIGN] } }),
        NOW,
      ),
    ).toMatchObject({ ok: false, refusal: { code: 'topic_not_found' } });
    expect(await agents.createAgent(ctx, input({ notifyUserIds: [FOREIGN] }), NOW)).toMatchObject({
      ok: false,
      refusal: { code: 'member_not_found' },
    });
    expect(rows('chat_agents')).toEqual([]);
  });

  it('refuses a one-off schedule in the past', async () => {
    const result = await agents.createAgent(
      await ctxOf(PEOPLE.manager),
      input({
        triggers: [{ kind: 'schedule', config: { type: 'once', at: '2026-10-01T09:00:00Z' } }],
      }),
      NOW,
    );
    expect(result).toMatchObject({ ok: false, refusal: { status: 400, code: 'schedule_past' } });
  });

  it('keeps When a brand is added to an agent on All brands, on create and on a change (00482)', async () => {
    const added = { kind: 'brand_added', config: {} };
    const ctx = await ctxOf(PEOPLE.manager);
    expect(await agents.createAgent(ctx, input({ triggers: [added] }), NOW)).toMatchObject({
      ok: false,
      refusal: { status: 400, code: 'brand_added_scope' },
    });
    expect(rows('chat_agents')).toEqual([]);
    const { id } = await create(PEOPLE.manager, {
      scope: { all_brands: true },
      triggers: [added],
    });
    expect(rows('chat_agent_triggers')).toEqual([
      expect.objectContaining({ agent_id: id, kind: 'brand_added', config_json: {} }),
    ]);
    // Narrowing its scope to picked brands while it has one is refused; dropping it with them isn't.
    expect(
      await agents.updateAgent(
        ctx,
        id,
        updateAgentInput.parse({ scope: { brand_ids: [BRAND] } }),
        NOW,
      ),
    ).toMatchObject({ ok: false, refusal: { code: 'brand_added_scope' } });
    expect(
      await agents.updateAgent(
        ctx,
        id,
        updateAgentInput.parse({ scope: { brand_ids: [BRAND] }, triggers: [] }),
        NOW,
      ),
    ).toMatchObject({ ok: true });
  });

  it('keeps workspace agents to Admins when Settings › Chat says so', async () => {
    db.tables.chat_settings = [
      {
        organization_id: ORG,
        agent_run_share_default: 0.1,
        agents_full_auto: true,
        workspace_agents_admins_only: true,
        full_auto_for_members: true,
      },
    ];
    const result = await agents.createAgent(
      await ctxOf(PEOPLE.manager),
      input({ visibility: 'workspace' }),
      NOW,
    );
    expect(result).toMatchObject({
      ok: false,
      refusal: { kind: 'denied', code: 'policy_never' },
    });
    expect((await create(PEOPLE.admin, { visibility: 'workspace' })).visibility).toBe('workspace');
  });
});

describe('changing an agent', () => {
  it('holds an Admin’s change to a Manager’s agent that is on to the mode its owner may use', async () => {
    db.tables.chat_settings = [
      {
        organization_id: ORG,
        agent_run_share_default: 0.1,
        agents_full_auto: true,
        workspace_agents_admins_only: false,
        full_auto_for_members: false,
      },
    ];
    const { id } = await create(PEOPLE.manager);
    const on = await agents.changeAgentState(await ctxOf(PEOPLE.manager), id, 'activate', NOW);
    expect(on).toMatchObject({ ok: true, value: { status: 'active' } });
    const fullAuto = updateAgentInput.parse({ mode: 'full_auto' });

    // Its triggered runs act as the Manager, who may not use Full auto here.
    expect(await agents.updateAgent(await ctxOf(PEOPLE.admin), id, fullAuto, NOW)).toMatchObject({
      ok: false,
      refusal: { kind: 'denied', code: 'policy_never' },
    });
    expect(agentRow(id).version).toBe(1);
    expect(rows('chat_agent_versions')).toHaveLength(1);

    // Once the Admin owns it, it is theirs to choose.
    expect(await agents.takeOverAgent(await ctxOf(PEOPLE.admin), id, NOW)).toMatchObject({
      ok: true,
    });
    expect(await agents.updateAgent(await ctxOf(PEOPLE.admin), id, fullAuto, NOW)).toMatchObject({
      ok: true,
      value: { mode: 'full_auto', version: 2 },
    });
  });

  it('writes a new immutable version for a change to what it does, and keeps the old one', async () => {
    const { id } = await create(PEOPLE.manager);
    const ctx = await ctxOf(PEOPLE.manager);
    const result = await agents.updateAgent(
      ctx,
      id,
      updateAgentInput.parse({ expectedVersion: 1, mode: 'ask_first', instructions: 'Be brief' }),
      NOW,
    );
    expect(result).toMatchObject({ ok: true, value: { version: 2, mode: 'ask_first' } });
    expect(rows('chat_agent_versions').map((v) => [v.version, v.mode, v.instructions])).toEqual([
      [1, 'auto', null],
      [2, 'ask_first', 'Be brief'],
    ]);
    expect(agentRow(id).version).toBe(2);
    expect(logRows('agentUpdated')).toHaveLength(1);
  });

  it('renames in place without a new version, and refuses a name taken', async () => {
    const { id } = await create(PEOPLE.manager);
    await create(PEOPLE.manager, { name: 'Weekly brief' });
    const ctx = await ctxOf(PEOPLE.manager);
    const renamed = await agents.updateAgent(ctx, id, updateAgentInput.parse({ name: 'Recover' }));
    expect(renamed).toMatchObject({ ok: true, value: { name: 'Recover', version: 1 } });
    expect(rows('chat_agent_versions')).toHaveLength(2);
    const taken = await agents.updateAgent(
      ctx,
      id,
      updateAgentInput.parse({ name: 'weekly BRIEF' }),
    );
    expect(taken).toMatchObject({ ok: false, refusal: { code: 'name_taken' } });
  });

  it('refuses a save over another one, numbers past a stray version, and refuses an archived agent', async () => {
    const { id } = await create(PEOPLE.manager);
    const ctx = await ctxOf(PEOPLE.manager);
    await agents.updateAgent(ctx, id, updateAgentInput.parse({ effort: 'high' }));
    const stale = await agents.updateAgent(
      ctx,
      id,
      updateAgentInput.parse({ expectedVersion: 1, effort: 'max' }),
    );
    expect(stale).toMatchObject({ ok: false, refusal: { status: 409, code: 'version_conflict' } });
    // A version a save left without finishing: the next save numbers past it.
    db.tables.chat_agent_versions.push({ ...rows('chat_agent_versions')[1], version: 3 });
    const past = await agents.updateAgent(ctx, id, updateAgentInput.parse({ effort: 'max' }));
    expect(past).toMatchObject({ ok: true, value: { version: 4 } });
    agentRow(id).status = 'archived';
    expect(
      await agents.updateAgent(ctx, id, updateAgentInput.parse({ name: 'Other' })),
    ).toMatchObject({ ok: false, refusal: { code: 'archived' } });
  });

  it('lets one of two saves at once win: the other is refused and leaves no version', async () => {
    const { id } = await create(PEOPLE.manager);
    const ctx = await ctxOf(PEOPLE.manager);
    const [a, b] = await Promise.all([
      agents.updateAgent(ctx, id, updateAgentInput.parse({ effort: 'high' })),
      agents.updateAgent(ctx, id, updateAgentInput.parse({ effort: 'max' })),
    ]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect([a, b].find((r) => !r.ok)).toMatchObject({ refusal: { code: 'version_conflict' } });
    expect(rows('chat_agent_versions').map((v) => v.version)).toEqual([1, 2]);
    expect(agentRow(id).version).toBe(2);
  });

  it('refuses a save over one that made no new version: a name, sharing or triggers (W2-15)', async () => {
    const { id, updatedAt } = await create(PEOPLE.manager);
    const ctx = await ctxOf(PEOPLE.manager);
    // Two editors open the agent; the first renames it (no new version).
    const first = await agents.updateAgent(
      ctx,
      id,
      updateAgentInput.parse({ expectedVersion: 1, expectedUpdatedAt: updatedAt, name: 'Renamed' }),
    );
    expect(first).toMatchObject({ ok: true, value: { name: 'Renamed', version: 1 } });
    // The second changes its triggers from what it opened: refused, the first save kept.
    const second = await agents.updateAgent(
      ctx,
      id,
      updateAgentInput.parse({
        expectedVersion: 1,
        expectedUpdatedAt: updatedAt,
        triggers: [{ kind: 'signal', config: { category: 'recover' } }],
      }),
    );
    expect(second).toMatchObject({ ok: false, refusal: { status: 409, code: 'version_conflict' } });
    expect(rows('chat_agent_triggers').filter((t) => t.agent_id === id)).toHaveLength(0);
    // With what it reads now, it saves; a triggers-only save moves updatedAt too.
    const fresh = first.ok ? first.value.updatedAt : '';
    const third = await agents.updateAgent(
      ctx,
      id,
      updateAgentInput.parse({
        expectedUpdatedAt: fresh,
        triggers: [{ kind: 'signal', config: { category: 'recover' } }],
      }),
    );
    expect(third.ok).toBe(true);
    expect(third.ok && third.value.updatedAt).not.toBe(fresh);
    expect(
      await agents.updateAgent(
        ctx,
        id,
        updateAgentInput.parse({ expectedUpdatedAt: fresh, visibility: 'workspace' }),
      ),
    ).toMatchObject({ ok: false, refusal: { code: 'version_conflict' } });
  });

  it('lets only its owner or an Admin change it; a teammate gets the out-of-permission answer', async () => {
    const { id } = await create(PEOPLE.manager, { visibility: 'workspace' });
    const teammate = await agents.updateAgent(
      await ctxOf(PEOPLE.otherManager),
      id,
      updateAgentInput.parse({ name: 'Mine now' }),
    );
    expect(teammate).toMatchObject({
      ok: false,
      refusal: {
        kind: 'denied',
        code: 'forbidden_role',
        denial: { whoCan: 'Admins can do this.' },
      },
    });
    const admin = await agents.updateAgent(
      await ctxOf(PEOPLE.admin),
      id,
      updateAgentInput.parse({ name: 'Admin’s edit' }),
    );
    expect(admin.ok).toBe(true);
  });

  it('keeps KPI and Signal triggers whose settings came back in another key order', async () => {
    const kpi = {
      kind: 'kpi',
      config: {
        kpi: 'citations',
        direction: 'down',
        threshold: 10,
        unit: 'percent',
        period: 'week',
      },
    };
    const signal = {
      kind: 'signal',
      config: {
        category: 'recover',
        definition_ids: ['win_back_citations'],
        entity_filter: { engines: ['chatgpt-web'], prompt_tags: ['pricing'] },
      },
    };
    const { id } = await create(PEOPLE.manager, { triggers: [kpi, signal] });
    // jsonb keeps its own key order: shorter keys first, then by bytes.
    const reorder = (value: unknown): unknown =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value as Record<string, unknown>)
              .reverse()
              .map(([k, v]) => [k, reorder(v)]),
          )
        : value;
    for (const trigger of rows('chat_agent_triggers')) {
      trigger.config_json = reorder(trigger.config_json);
      trigger.last_fired_at = '2026-10-28T08:00:00.000Z';
      trigger.cooldown_until = '2026-10-28T14:00:00.000Z';
    }
    const before = rows('chat_agent_triggers').map((t) => t.id);
    const result = await agents.updateAgent(
      await ctxOf(PEOPLE.manager),
      id,
      updateAgentInput.parse({ triggers: [kpi, signal] }),
    );
    expect(result.ok).toBe(true);
    expect(rows('chat_agent_triggers').map((t) => t.id)).toEqual(before);
    expect(rows('chat_agent_triggers').map((t) => [t.last_fired_at, t.cooldown_until])).toEqual([
      ['2026-10-28T08:00:00.000Z', '2026-10-28T14:00:00.000Z'],
      ['2026-10-28T08:00:00.000Z', '2026-10-28T14:00:00.000Z'],
    ]);
    // Nothing changed: no log row for it.
    expect(logRows('agentUpdated')).toEqual([]);
  });

  it('lets a one-off that already fired come back with a save, but not a new one in the past', async () => {
    const once = { kind: 'schedule', config: { type: 'once', at: '2026-11-02T09:00:00.000Z' } };
    const { id } = await create(PEOPLE.manager, { triggers: [once] });
    const later = new Date('2026-11-10T12:00:00.000Z');
    const ctx = await ctxOf(PEOPLE.manager);
    const kept = await agents.updateAgent(
      ctx,
      id,
      updateAgentInput.parse({ name: 'Renamed', triggers: [once] }),
      later,
    );
    expect(kept).toMatchObject({ ok: true, value: { name: 'Renamed' } });
    if (kept.ok) expect(kept.value.triggers[0].nextFireAt).toBeNull();
    const past = await agents.updateAgent(
      ctx,
      id,
      updateAgentInput.parse({
        triggers: [
          once,
          { kind: 'schedule', config: { type: 'once', at: '2026-11-05T09:00:00Z' } },
        ],
      }),
      later,
    );
    expect(past).toMatchObject({ ok: false, refusal: { code: 'schedule_past' } });
  });

  it('keeps a trigger kept as it was, with its last fire, and replaces the rest', async () => {
    const weekly = {
      kind: 'schedule',
      config: { type: 'recurring', rrule: 'FREQ=WEEKLY;BYDAY=MO;BYHOUR=9', timezone: 'UTC' },
    };
    const { id } = await create(PEOPLE.manager, {
      triggers: [weekly, { kind: 'signal', config: { category: 'recover' } }],
    });
    const kept = rows('chat_agent_triggers')[0];
    kept.last_fired_at = '2026-10-26T09:00:00.000Z';
    const result = await agents.updateAgent(
      await ctxOf(PEOPLE.manager),
      id,
      updateAgentInput.parse({
        triggers: [weekly, { kind: 'signal', config: { category: 'fix' } }],
      }),
    );
    expect(result.ok).toBe(true);
    expect(rows('chat_agent_triggers').map((t) => [t.kind, t.id === kept.id])).toEqual([
      ['schedule', true],
      ['signal', false],
    ]);
    expect(rows('chat_agent_triggers')[0].last_fired_at).toBe('2026-10-26T09:00:00.000Z');
    // No change to what it does: still version 1.
    expect(agentRow(id).version).toBe(1);
  });
});

describe('states', () => {
  it('refuses Activate and Resume while the workspace’s own key fails, and lets them once it works', async () => {
    const { id } = await create(PEOPLE.manager, { visibility: 'workspace' });
    const admin = await ctxOf(PEOPLE.admin);
    usage.own = true;
    usage.keyFailing = { class: 'invalid', provider: 'anthropic' };
    expect(await agents.changeAgentState(admin, id, 'activate', NOW)).toMatchObject({
      ok: false,
      refusal: {
        status: 409,
        code: 'own_key_failed',
        message:
          'Anthropic turned down your workspace’s key. An Admin can fix it in Settings › AI Providers, then run the agent again.',
      },
    });
    expect(agentRow(id).status).toBe('draft');

    usage.keyFailing = null;
    expect((await agents.changeAgentState(admin, id, 'activate', NOW)).ok).toBe(true);
    // Paused for the key, it stays paused while the key fails.
    db.tables.chat_agents.find((a) => a.id === id)!.status = 'paused';
    db.tables.chat_agents.find((a) => a.id === id)!.paused_reason = 'own_key';
    usage.keyFailing = { class: 'no_credit', provider: 'openai' };
    expect(await agents.changeAgentState(admin, id, 'resume')).toMatchObject({
      ok: false,
      refusal: { code: 'own_key_failed' },
    });
    expect(agentRow(id)).toMatchObject({ status: 'paused', paused_reason: 'own_key' });
  });

  it('activates a draft (the person becomes its owner), pauses, resumes, archives, restores and deletes', async () => {
    const { id } = await create(PEOPLE.manager, { visibility: 'workspace' });
    const admin = await ctxOf(PEOPLE.admin);
    expect(await agents.changeAgentState(admin, id, 'activate', NOW)).toMatchObject({
      ok: true,
      value: { status: 'active' },
    });
    expect(agentRow(id)).toMatchObject({
      owner_id: PEOPLE.admin,
      activated_at: NOW.toISOString(),
      paused_reason: null,
    });
    expect(await agents.changeAgentState(admin, id, 'pause')).toMatchObject({
      ok: true,
      value: { status: 'paused', pausedReason: 'manual' },
    });
    expect(await agents.changeAgentState(admin, id, 'resume')).toMatchObject({
      ok: true,
      value: { status: 'active', pausedReason: null },
    });
    db.tables.chat_agent_runs.push(
      { id: 'run-q', agent_id: id, status: 'queued', queued_at: NOW.toISOString() },
      { id: 'run-r', agent_id: id, status: 'running', queued_at: NOW.toISOString() },
    );
    expect(await agents.changeAgentState(admin, id, 'archive', NOW)).toMatchObject({
      ok: true,
      value: { status: 'archived' },
    });
    // Its waiting run stops; the running one finishes.
    expect(rows('chat_agent_runs').map((r) => [r.id, r.status, r.stop_reason])).toEqual([
      ['run-q', 'stopped', 'user'],
      ['run-r', 'running', undefined],
    ]);
    expect(await agents.changeAgentState(admin, id, 'restore')).toMatchObject({
      ok: true,
      value: { status: 'paused', pausedReason: 'manual' },
    });
    await agents.changeAgentState(admin, id, 'archive');
    expect(await agents.changeAgentState(admin, id, 'delete')).toEqual({
      ok: true,
      value: { deleted: true },
    });
    expect(rows('chat_agents')).toEqual([]);
    expect(logRows().map((r) => r.summary_key)).toEqual([
      'agentCreated',
      'agentActivated',
      'agentPaused',
      'agentResumed',
      'agentArchived',
      'agentRestored',
      'agentArchived',
      'agentDeleted',
    ]);
    // The delete's row keeps the agent as its target only: the agent is gone.
    expect(logRows('agentDeleted')[0]).toMatchObject({ agent_id: null, target_id: id });
  });

  it('refuses what doesn’t follow §G', async () => {
    const { id } = await create(PEOPLE.manager);
    const ctx = await ctxOf(PEOPLE.manager);
    expect(await agents.changeAgentState(ctx, id, 'pause')).toMatchObject({
      ok: false,
      refusal: { status: 409, code: 'wrong_status', detail: { status: 'draft' } },
    });
    expect(await agents.changeAgentState(ctx, id, 'delete')).toMatchObject({
      ok: false,
      refusal: { code: 'wrong_status' },
    });
    expect(await agents.changeAgentState(ctx, id, 'resume')).toMatchObject({
      ok: false,
      refusal: { code: 'wrong_status' },
    });
  });

  it('keeps the plan’s active agents: one in the trial, five on Starter', async () => {
    db.tables.organizations[0] = { ...db.tables.organizations[0], plan: 'starter' };
    const ctx = await ctxOf(PEOPLE.manager);
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push((await create(PEOPLE.manager, { name: `Agent ${i}` })).id);
    for (const id of ids.slice(0, 5)) {
      expect((await agents.changeAgentState(ctx, id, 'activate')).ok).toBe(true);
    }
    expect(await agents.changeAgentState(ctx, ids[5], 'activate')).toMatchObject({
      ok: false,
      refusal: { status: 403, code: 'agent_limit', detail: { limit: 5 } },
    });
    db.tables.organizations[0].subscription_status = 'trialing';
    await agents.changeAgentState(ctx, ids[0], 'pause');
    expect(
      await agents.changeAgentState(await ctxOf(PEOPLE.manager), ids[0], 'resume'),
    ).toMatchObject({ ok: false, refusal: { code: 'agent_limit', detail: { limit: 1 } } });
  });

  it('checks the AI limit, unless the workspace’s own key pays', async () => {
    const { id } = await create(PEOPLE.manager);
    const ctx = await ctxOf(PEOPLE.manager);
    usage.percent = 100;
    expect(await agents.changeAgentState(ctx, id, 'activate')).toMatchObject({
      ok: false,
      refusal: { status: 429, code: 'ai_limit' },
    });
    usage.own = true;
    expect((await agents.changeAgentState(ctx, id, 'activate')).ok).toBe(true);
  });

  it('won’t activate without a brand left, or resume for an owner who can’t own it now', async () => {
    const { id } = await create(PEOPLE.manager);
    const ctx = await ctxOf(PEOPLE.manager);
    db.tables.brands = db.tables.brands.filter((b) => b.id !== BRAND);
    expect(await agents.changeAgentState(ctx, id, 'activate')).toMatchObject({
      ok: false,
      refusal: { code: 'no_brand' },
    });
    db.tables.brands.push({ id: BRAND, organization_id: ORG, name: 'Brand A', is_demo: false });
    await agents.changeAgentState(ctx, id, 'activate');
    await agents.changeAgentState(ctx, id, 'pause');
    db.tables.profiles.find((p) => p.id === PEOPLE.manager)!.role = 'analyst';
    expect(await agents.changeAgentState(await ctxOf(PEOPLE.admin), id, 'resume')).toMatchObject({
      ok: false,
      refusal: { code: 'owner_role' },
    });
  });

  it('won’t activate on a skill that is off, and resumes on its owner’s own skill (CHAT-13, W3-06)', async () => {
    const { skillChecksum } = await import('./skills/store');
    const parts = {
      name: 'my-brief',
      title: 'My brief',
      description: 'Writes my brief.',
      body: 'Read the page first.',
    };
    db.tables.chat_skills = [
      {
        id: 'cccccccc-0000-4000-8000-000000000001',
        organization_id: ORG,
        ...parts,
        status: 'approved',
        visibility: 'private',
        enabled: false,
        created_by: PEOPLE.manager,
        checksum_sha256: skillChecksum(parts),
      },
    ];
    const { id } = await create(PEOPLE.manager, { skills: ['my-brief'] });
    const manager = await ctxOf(PEOPLE.manager);
    expect(await agents.changeAgentState(manager, id, 'activate')).toMatchObject({
      ok: false,
      refusal: {
        status: 409,
        code: 'skill_off',
        message:
          'The skill /my-brief is off or no longer available. Turn it on again, or pick another skill for this agent.',
      },
    });
    db.tables.chat_skills[0].enabled = true;
    expect((await agents.changeAgentState(manager, id, 'activate')).ok).toBe(true);
    await agents.changeAgentState(manager, id, 'pause');
    // An Admin resumes it for its owner, whose private skill it runs.
    expect((await agents.changeAgentState(await ctxOf(PEOPLE.admin), id, 'resume')).ok).toBe(true);
  });

  it('won’t resume while a brand of its scope lacks a Required connection, naming both', async () => {
    const { id } = await create(PEOPLE.manager, {
      skills: ['publish'],
      scope: { brand_ids: [BRAND, BRAND_2] },
    });
    const ctx = await ctxOf(PEOPLE.manager);
    await agents.changeAgentState(ctx, id, 'activate');
    // Its last run found Brand B without a CMS: the runner paused it (agent-driver.ts).
    await agents.pauseAgentForSystem(ORG, id, 'connection');
    db.tables.brand_cms_connections = [
      { brand_id: BRAND, provider: 'wordpress', status: 'connected' },
    ];
    expect(await agents.changeAgentState(ctx, id, 'resume')).toMatchObject({
      ok: false,
      refusal: {
        status: 409,
        code: 'connection_missing',
        detail: { name: 'Any CMS', brand: 'Brand B' },
        message:
          'This agent needs Any CMS, and Brand B doesn’t have it connected. Connect it for that brand, then run the agent again.',
      },
    });
    expect(agentRow(id)).toMatchObject({ status: 'paused', paused_reason: 'connection' });
    expect(logRows('agentResumed')).toEqual([]);

    // Once Brand B sends pages through a workflow webhook, it resumes.
    db.tables.webhook_configs = [
      { brand_id: BRAND_2, events: ['content_draft.sent'], is_active: true },
    ];
    expect(await agents.changeAgentState(ctx, id, 'resume')).toMatchObject({
      ok: true,
      value: { status: 'active', pausedReason: null },
    });
  });

  it('resumes with no connection at all when its connections are Optional', async () => {
    const { id } = await create(PEOPLE.manager, { skills: ['winback'] });
    const ctx = await ctxOf(PEOPLE.manager);
    await agents.changeAgentState(ctx, id, 'activate');
    await agents.pauseAgentForSystem(ORG, id, 'connection');
    expect(await agents.changeAgentState(ctx, id, 'resume')).toMatchObject({
      ok: true,
      value: { status: 'active', pausedReason: null },
    });
  });

  it('pauses an active agent for a reason of the system’s', async () => {
    const { id } = await create(PEOPLE.manager);
    expect(await agents.pauseAgentForSystem(ORG, id, 'failures')).toBe(false);
    await agents.changeAgentState(await ctxOf(PEOPLE.manager), id, 'activate');
    expect(await agents.pauseAgentForSystem(ORG, id, 'failures')).toBe(true);
    expect(agentRow(id)).toMatchObject({ status: 'paused', paused_reason: 'failures' });
    expect(await agents.pauseAgentForSystem(OTHER_ORG, id, 'cap')).toBe(false);
  });
});

describe('taking over', () => {
  it('lets an Admin take over an agent whose owner lost the role, and turns it on again', async () => {
    const { id } = await create(PEOPLE.manager, { visibility: 'workspace' });
    await agents.changeAgentState(await ctxOf(PEOPLE.manager), id, 'activate');
    await agents.pauseAgentForSystem(ORG, id, 'owner_role');
    db.tables.profiles.find((p) => p.id === PEOPLE.manager)!.role = 'analyst';
    const admin = await ctxOf(PEOPLE.admin);
    expect(await agents.changeAgentState(admin, id, 'resume')).toMatchObject({
      ok: false,
      refusal: { code: 'owner_role' },
    });
    const before = await agents.readAgent(admin, id, NOW);
    expect(before?.can.takeOver).toBe(true);

    const taken = await agents.takeOverAgent(admin, id, NOW);
    expect(taken).toMatchObject({ ok: true, value: { status: 'active', pausedReason: null } });
    expect(agentRow(id)).toMatchObject({
      owner_id: PEOPLE.admin,
      status: 'active',
      activated_at: NOW.toISOString(),
    });
    expect(logRows('agentTakenOver')).toEqual([
      expect.objectContaining({ agent_id: id, user_id: PEOPLE.admin }),
    ]);
  });

  it('runs the activation checks under the new owner first, and changes nothing when they fail', async () => {
    const { id } = await create(PEOPLE.manager);
    await agents.changeAgentState(await ctxOf(PEOPLE.manager), id, 'activate');
    usage.percent = 100;
    expect(await agents.takeOverAgent(await ctxOf(PEOPLE.admin), id, NOW)).toMatchObject({
      ok: false,
      refusal: { code: 'ai_limit' },
    });
    expect(agentRow(id).owner_id).toBe(PEOPLE.manager);
    // A draft or a person's pause only changes hands.
    usage.percent = 10;
    const draft = await create(PEOPLE.manager, { name: 'Draft' });
    usage.percent = 100;
    expect(await agents.takeOverAgent(await ctxOf(PEOPLE.admin), draft.id, NOW)).toMatchObject({
      ok: true,
      value: { status: 'draft' },
    });
    expect(agentRow(draft.id).owner_id).toBe(PEOPLE.admin);
  });

  it('is an Admin’s only, never on an archived agent', async () => {
    const { id } = await create(PEOPLE.manager, { visibility: 'workspace' });
    expect(await agents.takeOverAgent(await ctxOf(PEOPLE.otherManager), id, NOW)).toMatchObject({
      ok: false,
      refusal: {
        kind: 'denied',
        code: 'forbidden_role',
        denial: { asked: 'You asked: Take over an agent.', whoCan: 'Admins can do this.' },
      },
    });
    expect(await agents.takeOverAgent(await ctxOf(PEOPLE.manager), id, NOW)).toMatchObject({
      ok: false,
      refusal: { code: 'forbidden_role' },
    });
    await agents.changeAgentState(await ctxOf(PEOPLE.manager), id, 'archive');
    expect(await agents.takeOverAgent(await ctxOf(PEOPLE.admin), id, NOW)).toMatchObject({
      ok: false,
      refusal: { code: 'archived' },
    });
  });
});

describe('duplicating', () => {
  it('copies the current version as a draft “{name} copy”, its triggers switched off', async () => {
    const { id } = await create(PEOPLE.admin, {
      visibility: 'workspace',
      maxMonthShare: 0.2,
      triggers: [{ kind: 'signal', config: { category: 'recover' } }],
    });
    await agents.changeAgentState(await ctxOf(PEOPLE.admin), id, 'activate');
    const copy = await agents.duplicateAgent(await ctxOf(PEOPLE.manager), id, NOW);
    expect(copy).toMatchObject({
      ok: true,
      value: {
        name: 'Win back citations copy',
        status: 'draft',
        mine: true,
        visibility: 'workspace',
        // The monthly cap is an Admin's: a Manager's copy has none.
        maxMonthShare: null,
        triggers: [expect.objectContaining({ kind: 'signal', enabled: false })],
      },
    });
    if (!copy.ok) return;
    expect(agentRow(copy.value.id).owner_id).toBe(PEOPLE.manager);
    expect(logRows('agentDuplicated')[0].summary_params).toEqual({
      name: 'Win back citations copy',
      from: 'Win back citations',
    });
  });
});

describe('duplicating what the plan or the workspace no longer allows', () => {
  it('refuses a copy in Full auto below Growth, and one whose brand is gone', async () => {
    const fullAuto = await create(PEOPLE.admin, { mode: 'full_auto' });
    db.tables.organizations[0].plan = 'starter';
    expect(await agents.duplicateAgent(await ctxOf(PEOPLE.admin), fullAuto.id, NOW)).toMatchObject({
      ok: false,
      refusal: { kind: 'denied', code: 'plan_locked' },
    });
    db.tables.organizations[0].plan = 'growth';
    const { id } = await create(PEOPLE.manager, {
      name: 'Brand B only',
      scope: { brand_ids: [BRAND_2] },
    });
    db.tables.brands = db.tables.brands.filter((b) => b.id !== BRAND_2);
    expect(await agents.duplicateAgent(await ctxOf(PEOPLE.manager), id, NOW)).toMatchObject({
      ok: false,
      refusal: { code: 'brand_not_found' },
    });
    expect(rows('chat_agents')).toHaveLength(2);
  });
});

describe('reading', () => {
  it('says for Run now on how many brands it queues runs, never the demo, and whose key pays (UX-03)', async () => {
    const everywhere = await create(PEOPLE.manager, {
      name: 'Every brand',
      scope: { all_brands: true },
    });
    await create(PEOPLE.manager, { name: 'Brand B only', scope: { brand_ids: [BRAND_2] } });
    const manager = await ctxOf(PEOPLE.manager);
    const byName = async () =>
      new Map(
        (await agents.listAgents(manager, { view: 'mine' }, NOW)).agents.map((a) => [a.name, a]),
      );
    let list = await byName();
    expect(list.get('Every brand')).toMatchObject({ runBrands: 2, keyProvider: null });
    expect(list.get('Brand B only')).toMatchObject({ runBrands: 1, keyProvider: null });

    // On the workspace's own key, Auto runs there: its provider, on the list and the detail.
    usage.own = true;
    list = await byName();
    expect(list.get('Every brand')?.keyProvider).toBe('anthropic');
    const detail = await agents.readAgent(manager, everywhere.id, NOW);
    expect(detail).toMatchObject({ runBrands: 2, keyProvider: 'anthropic' });
  });

  it('lists what the person may see, by tab, with counts, and searches by name or skill', async () => {
    const mine = await create(PEOPLE.manager, { name: 'Mine private' });
    await create(PEOPLE.otherManager, { name: 'Their private' });
    const shared = await create(PEOPLE.otherManager, { name: 'Shared', visibility: 'workspace' });
    await agents.changeAgentState(await ctxOf(PEOPLE.otherManager), shared.id, 'activate');
    await agents.changeAgentState(await ctxOf(PEOPLE.otherManager), shared.id, 'pause');

    const manager = await ctxOf(PEOPLE.manager);
    const list = await agents.listAgents(manager, { view: 'mine' }, NOW);
    expect(list.agents.map((a) => a.name)).toEqual(['Mine private']);
    expect(list.counts).toEqual({ mine: 1, workspace: 1, paused: 1, archived: 0 });
    expect(list).toMatchObject({
      active: 0,
      activeInWorkspace: 0,
      activeLimit: 25,
      keyFailure: null,
    });
    // The own key failing: the banner's class and provider, no dates.
    usage.keyFailing = { class: 'model', provider: 'azure' };
    expect((await agents.listAgents(manager, { view: 'mine' }, NOW)).keyFailure).toEqual({
      class: 'model',
      provider: 'azure',
    });
    usage.keyFailing = null;
    const workspace = await agents.listAgents(manager, { view: 'workspace' }, NOW);
    expect(workspace.agents.map((a) => [a.name, a.mine])).toEqual([['Shared', false]]);

    const admin = await agents.listAgents(await ctxOf(PEOPLE.admin), { view: 'mine' }, NOW);
    expect(admin.counts.mine).toBe(0);
    const all = await agents.listAgents(await ctxOf(PEOPLE.admin), { view: 'paused' }, NOW);
    expect(all.agents.map((a) => a.name)).toEqual(['Shared']);

    expect(
      (await agents.listAgents(manager, { view: 'mine', q: 'weekly' }, NOW)).agents,
    ).toHaveLength(0);
    // By skill or by name, whatever the case.
    for (const q of ['WINBACK', 'mine priv']) {
      expect(
        (await agents.listAgents(manager, { view: 'mine', q }, NOW)).agents.map((a) => a.id),
      ).toEqual([mine.id]);
    }
  });

  it('shows an Admin every agent in use on Workspace, others’ private ones included', async () => {
    const theirs = await create(PEOPLE.manager, { name: 'Manager private' });
    const shared = await create(PEOPLE.otherManager, { name: 'Shared', visibility: 'workspace' });
    const own = await create(PEOPLE.admin, { name: 'Admin private' });
    const archived = await create(PEOPLE.manager, { name: 'Old' });
    await agents.changeAgentState(await ctxOf(PEOPLE.manager), archived.id, 'archive');
    const admin = await ctxOf(PEOPLE.admin);
    const list = await agents.listAgents(admin, { view: 'workspace' }, NOW);
    expect(list.agents.map((a) => a.id).sort()).toEqual([theirs.id, shared.id].sort());
    expect(list.counts).toEqual({ mine: 1, workspace: 2, paused: 0, archived: 1 });
    expect((await agents.listAgents(admin, { view: 'mine' }, NOW)).agents.map((a) => a.id)).toEqual(
      [own.id],
    );
    // A Manager's Workspace stays the shared ones.
    const manager = await agents.listAgents(
      await ctxOf(PEOPLE.manager),
      { view: 'workspace' },
      NOW,
    );
    expect(manager.agents.map((a) => a.id)).toEqual([shared.id]);
  });

  describe('one brand’s agents (the brand on screen)', () => {
    const listOf = async (
      userId: string,
      brandId: string,
      view: 'mine' | 'workspace' | 'paused' | 'archived' = 'mine',
      q?: string,
    ) => agents.listAgents(await ctxOf(userId), { view, brandId, q }, NOW);
    const names = (list: { agents: { name: string }[] }) => list.agents.map((a) => a.name).sort();

    it('lists the ones whose scope has the brand, All brands and several brands too', async () => {
      await create(PEOPLE.manager, { name: 'Only A', scope: { brand_ids: [BRAND] } });
      await create(PEOPLE.manager, { name: 'Only B', scope: { brand_ids: [BRAND_2] } });
      await create(PEOPLE.manager, { name: 'Both', scope: { brand_ids: [BRAND, BRAND_2] } });
      await create(PEOPLE.manager, { name: 'Every', scope: { all_brands: true } });

      const a = await listOf(PEOPLE.manager, BRAND);
      expect(names(a)).toEqual(['Both', 'Every', 'Only A']);
      // Run now from here runs on this brand only.
      expect(a.agents.map((agent) => agent.runBrands)).toEqual([1, 1, 1]);
      expect(a.agents.find((agent) => agent.name === 'Every')?.scope.allBrands).toBe(true);
      expect(names(await listOf(PEOPLE.manager, BRAND_2))).toEqual(['Both', 'Every', 'Only B']);
      // Nothing runs on the demo brand: not even an agent on All brands.
      expect(names(await listOf(PEOPLE.manager, DEMO))).toEqual([]);
      // The search too.
      expect(names(await listOf(PEOPLE.manager, BRAND, 'mine', 'only'))).toEqual(['Only A']);
    });

    it('counts only them, in every tab and beside the title', async () => {
      const other = await ctxOf(PEOPLE.otherManager);
      const manager = await ctxOf(PEOPLE.manager);
      await create(PEOPLE.manager, { name: 'Mine A', scope: { brand_ids: [BRAND] } });
      const shared = await create(PEOPLE.otherManager, {
        name: 'Shared A',
        visibility: 'workspace',
        scope: { brand_ids: [BRAND] },
      });
      await agents.changeAgentState(other, shared.id, 'activate', NOW);
      const paused = await create(PEOPLE.manager, {
        name: 'Paused B',
        scope: { brand_ids: [BRAND_2] },
      });
      await agents.changeAgentState(manager, paused.id, 'activate', NOW);
      await agents.changeAgentState(manager, paused.id, 'pause', NOW);
      const old = await create(PEOPLE.manager, { name: 'Old B', scope: { brand_ids: [BRAND_2] } });
      await agents.changeAgentState(manager, old.id, 'archive', NOW);

      expect(await listOf(PEOPLE.manager, BRAND)).toMatchObject({
        counts: { mine: 1, workspace: 1, paused: 0, archived: 0 },
        total: 2,
        active: 1,
      });
      expect(await listOf(PEOPLE.manager, BRAND_2)).toMatchObject({
        counts: { mine: 1, workspace: 0, paused: 1, archived: 1 },
        total: 1,
        active: 0,
        // The plan's cap is the workspace's, whatever the brand.
        activeInWorkspace: 1,
      });
    });

    it('shows the runs, outcomes and AI use on that brand only', async () => {
      const { id } = await create(PEOPLE.manager, {
        name: 'Both',
        scope: { brand_ids: [BRAND, BRAND_2] },
      });
      const ran = (brand_id: string, usage_share: number, at: string, outcome: string) => ({
        id: `run-${brand_id}-${at}`,
        organization_id: ORG,
        agent_id: id,
        agent_version: 1,
        brand_id,
        trigger_kind: 'manual',
        acting_user_id: PEOPLE.manager,
        status: 'done',
        max_share: 0.1,
        usage_share,
        outcome,
        queued_at: at,
        started_at: at,
        finished_at: at,
      });
      const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
      db.tables.chat_agent_runs.push(
        ran(BRAND, 0.01, ago(3), 'improved'),
        ran(BRAND_2, 0.03, ago(1), 'declined'),
      );
      usage.shares = {
        unlimited: false,
        byAgent: new Map([[id, { share: 0.04, ownKeyShare: 0, runs: 2 }]]),
      };
      const [onA] = (await listOf(PEOPLE.manager, BRAND)).agents;
      expect(onA.lastRun?.at).toBe(ago(3));
      expect(onA.outcomes30d).toMatchObject({ improved: 1, declined: 0 });
      expect(onA.usage30d).toEqual({ share: 0.01, ownKeyShare: 0, runs: 1 });
      const [onB] = (await listOf(PEOPLE.manager, BRAND_2)).agents;
      expect(onB.lastRun?.at).toBe(ago(1));
      expect(onB.outcomes30d).toMatchObject({ improved: 0, declined: 1 });
      expect(onB.usage30d).toEqual({ share: 0.03, ownKeyShare: 0, runs: 1 });
      // Without a brand, all of it, as before.
      const [all] = (await agents.listAgents(await ctxOf(PEOPLE.manager), { view: 'mine' }, NOW))
        .agents;
      expect(all.usage30d).toEqual({ share: 0.04, ownKeyShare: 0, runs: 2 });
    });

    it('keeps an agent whose brands are all gone under each brand, to fix or archive', async () => {
      await create(PEOPLE.manager, { name: 'Lost', scope: { brand_ids: [BRAND_2] } });
      expect(names(await listOf(PEOPLE.manager, BRAND))).toEqual([]);
      db.tables.brands = db.tables.brands.filter((b) => b.id !== BRAND_2);
      expect(names(await listOf(PEOPLE.manager, BRAND))).toEqual(['Lost']);
      expect(names(await listOf(PEOPLE.manager, DEMO))).toEqual([]);
    });

    it('says nothing of a brand the person can’t use, or another workspace’s', async () => {
      await create(PEOPLE.manager, { name: 'Every', scope: { all_brands: true } });
      await create(PEOPLE.manager, {
        name: 'Shared B',
        visibility: 'workspace',
        scope: { brand_ids: [BRAND_2] },
      });
      const manager = await ctxOf(PEOPLE.manager);
      const none = {
        agents: [],
        counts: { mine: 0, workspace: 0, paused: 0, archived: 0 },
        total: 0,
        active: 0,
      };
      const limited = { ...manager, viewer: { ...manager.viewer, brandAccess: [BRAND] } };
      expect(
        await agents.listAgents(limited, { view: 'workspace', brandId: BRAND_2 }, NOW),
      ).toMatchObject(none);
      expect(
        names(await agents.listAgents(limited, { view: 'mine', brandId: BRAND }, NOW)),
      ).toEqual(['Every']);
      expect(
        await agents.listAgents(
          manager,
          { view: 'mine', brandId: '99999999-9999-4999-8999-999999999999' },
          NOW,
        ),
      ).toMatchObject(none);
    });
  });

  it("gives each row the buttons the detail's `can` gives, as Settings › Chat keeps them", async () => {
    const shared = await create(PEOPLE.manager, { name: 'Shared', visibility: 'workspace' });
    const manager = await ctxOf(PEOPLE.manager);
    await agents.changeAgentState(manager, shared.id, 'activate', NOW);
    await agents.changeAgentState(manager, shared.id, 'pause', NOW);
    const rowOf = async (userId: string) =>
      (await agents.listAgents(await ctxOf(userId), { view: 'paused' }, NOW)).agents[0];
    expect((await rowOf(PEOPLE.manager)).can).toEqual({ run: true, pause: false, resume: true });
    expect((await rowOf(PEOPLE.analyst)).can).toEqual({ run: false, pause: false, resume: false });

    // Only Admins keep workspace agents now: its Manager may run it, but not turn it back on.
    db.tables.chat_settings = [
      {
        organization_id: ORG,
        agent_run_share_default: 0.1,
        agents_full_auto: true,
        workspace_agents_admins_only: true,
        full_auto_for_members: true,
      },
    ];
    const row = await rowOf(PEOPLE.manager);
    expect(row.can).toEqual({ run: true, pause: false, resume: false });
    const detail = await agents.readAgent(await ctxOf(PEOPLE.manager), shared.id, NOW);
    expect(detail?.can).toMatchObject(row.can);
    expect((await rowOf(PEOPLE.admin)).can).toEqual({ run: true, pause: false, resume: true });
  });

  it('answers not found for another workspace’s agent and for a teammate’s private one', async () => {
    const theirs = await create(PEOPLE.otherManager);
    const foreign = await create(PEOPLE.manager, { name: 'Moved away' });
    // The agent moves to another workspace: its id means nothing here.
    agentRow(foreign.id).organization_id = OTHER_ORG;
    const ctx = await ctxOf(PEOPLE.manager);
    for (const id of [theirs.id, foreign.id]) {
      expect(await runs.runAgentNow(ctx, id, {}, NOW, null)).toMatchObject({
        ok: false,
        refusal: { status: 404 },
      });
      expect(await agents.listAgentRuns(ctx, id, 50)).toBeNull();
      expect(await agents.duplicateAgent(ctx, id, NOW)).toMatchObject({
        ok: false,
        refusal: { status: 404 },
      });
    }
    expect(
      await agents.updateAgent(ctx, foreign.id, updateAgentInput.parse({ name: 'x' })),
    ).toMatchObject({ ok: false, refusal: { status: 404 } });
    expect(rows('chat_agent_runs')).toEqual([]);
  });

  it('hides a private agent of someone else as not there', async () => {
    const theirs = await create(PEOPLE.otherManager);
    expect(await agents.readAgent(await ctxOf(PEOPLE.manager), theirs.id)).toBeNull();
    expect(await agents.readAgent(await ctxOf(PEOPLE.analyst), theirs.id)).toBeNull();
    expect(
      await agents.updateAgent(
        await ctxOf(PEOPLE.manager),
        theirs.id,
        updateAgentInput.parse({ name: 'x' }),
      ),
    ).toMatchObject({ ok: false, refusal: { status: 404, code: 'not_found' } });
    expect(await agents.readAgent(await ctxOf(PEOPLE.admin), theirs.id)).not.toBeNull();
  });

  it('gives an Analyst a workspace agent read-only, with nothing to click', async () => {
    const { id } = await create(PEOPLE.manager, { visibility: 'workspace' });
    const detail = await agents.readAgent(await ctxOf(PEOPLE.analyst), id, NOW);
    expect(detail?.can).toEqual({
      create: false,
      edit: false,
      activate: false,
      pause: false,
      resume: false,
      archive: false,
      restore: false,
      delete: false,
      duplicate: false,
      run: false,
      takeOver: false,
    });
    const owner = await agents.readAgent(await ctxOf(PEOPLE.manager), id, NOW);
    expect(owner?.can).toMatchObject({ edit: true, activate: true, run: true, pause: false });
  });

  it('shows runs and AI use as shares only: never a dollar, a run’s or a trigger’s id', async () => {
    const { id } = await create(PEOPLE.manager, {
      triggers: [{ kind: 'signal', config: { category: 'recover' } }],
    });
    usage.shares = {
      unlimited: false,
      byAgent: new Map([[id, { share: 0.032, ownKeyShare: 0, runs: 4 }]]),
    };
    db.tables.chat_agent_runs.push({
      id: 'dddddddd-0000-4000-8000-000000000001',
      organization_id: ORG,
      agent_id: id,
      agent_version: 1,
      brand_id: BRAND,
      trigger_kind: 'manual',
      acting_user_id: PEOPLE.manager,
      status: 'done',
      skipped_reason: null,
      stop_reason: null,
      max_share: 0.1,
      usage_share: 0.032,
      outcome: 'improved',
      outcome_confidence: 'medium',
      queued_at: '2026-10-28T09:00:00.000Z',
      started_at: '2026-10-28T09:00:01.000Z',
      finished_at: '2026-10-28T09:05:00.000Z',
    });
    db.tables.chat_conversations.push({
      id: 'cccccccc-0000-4000-8000-000000000009',
      organization_id: ORG,
      user_id: PEOPLE.manager,
      shared_at: null,
      agent_run_id: 'dddddddd-0000-4000-8000-000000000001',
    });
    const detail = await agents.readAgent(await ctxOf(PEOPLE.manager), id, NOW);
    expect(detail).toMatchObject({
      usage30d: { share: 0.032, runs: 4 },
      usagePeriod: { share: 0.032 },
      lastRun: {
        status: 'done',
        at: '2026-10-28T09:05:00.000Z',
        chatId: 'cccccccc-0000-4000-8000-000000000009',
      },
      outcomes30d: { improved: 1, pending: 0 },
      recentRuns: [
        {
          status: 'done',
          triggerKind: 'manual',
          brand: 'Brand A',
          by: 'Sam Lee',
          usageShare: 0.032,
          maxShare: 0.1,
          chatId: 'cccccccc-0000-4000-8000-000000000009',
        },
      ],
    });
    const body = JSON.stringify(detail);
    expect(body).not.toMatch(/usd|cost|\$|dddddddd-0000/i);
    for (const trigger of rows('chat_agent_triggers')) expect(body).not.toContain(trigger.id);
  });

  it('says which agent called a run, and opens a run’s calls with their shares', async () => {
    const caller = await create(PEOPLE.manager, { name: 'Weekly report' });
    const callee = await create(PEOPLE.manager, { name: 'FAQ writer' });
    // Can call offers agents that are on or paused: a draft hasn't passed its checks.
    agentRow(callee.id).status = 'active';
    const run = (id: string, agentId: string, over: Record<string, unknown> = {}) =>
      db.tables.chat_agent_runs.push({
        id,
        organization_id: ORG,
        agent_id: agentId,
        agent_version: 1,
        brand_id: BRAND,
        trigger_kind: 'schedule',
        acting_user_id: PEOPLE.manager,
        status: 'done',
        skipped_reason: null,
        stop_reason: null,
        max_share: 0.1,
        usage_share: 0.04,
        outcome: null,
        outcome_confidence: null,
        queued_at: '2026-10-28T09:00:00.000Z',
        started_at: '2026-10-28T09:00:01.000Z',
        finished_at: '2026-10-28T09:05:00.000Z',
        called_by_run_id: null,
        ...over,
      });
    run('dddddddd-0000-4000-8000-000000000001', caller.id);
    run('dddddddd-0000-4000-8000-000000000002', callee.id, {
      trigger_kind: 'agent',
      called_by_run_id: 'dddddddd-0000-4000-8000-000000000001',
      max_share: 0.06,
      usage_share: 0.015,
      queued_at: '2026-10-28T09:01:00.000Z',
    });
    const ctx = await ctxOf(PEOPLE.manager);
    const callerView = await agents.readAgent(ctx, caller.id, NOW);
    expect(callerView).toMatchObject({
      recentRuns: [
        {
          triggerKind: 'schedule',
          calls: [{ agent: 'FAQ writer', status: 'done', usageShare: 0.015, maxShare: 0.06 }],
        },
      ],
      // Can call's choices: the workspace's other agents, never itself.
      canCall: { options: [{ id: callee.id, name: 'FAQ writer' }], locked: false },
    });
    const calleeView = await agents.readAgent(ctx, callee.id, NOW);
    expect(calleeView).toMatchObject({
      recentRuns: [{ triggerKind: 'agent', calledBy: 'Weekly report' }],
    });
    expect(JSON.stringify(calleeView)).not.toContain('dddddddd-0000');
  });

  it('links the runs a run started, and never names one the person can’t see', async () => {
    // A workspace agent's run that started two: a workspace agent and someone else's private one.
    const caller = await create(PEOPLE.manager, { name: 'AEO Operator', visibility: 'workspace' });
    const shared = await create(PEOPLE.manager, { name: 'FAQ writer', visibility: 'workspace' });
    const theirs = await create(PEOPLE.otherManager, { name: 'Their private' });
    const hiddenCaller = await create(PEOPLE.otherManager, { name: 'Their Operator' });
    const run = (id: string, agentId: string, over: Record<string, unknown> = {}) =>
      db.tables.chat_agent_runs.push({
        id,
        organization_id: ORG,
        agent_id: agentId,
        agent_version: 1,
        brand_id: BRAND,
        trigger_kind: 'agent',
        acting_user_id: PEOPLE.manager,
        status: 'running',
        skipped_reason: null,
        stop_reason: null,
        max_share: 0.02,
        usage_share: 0.01,
        outcome: null,
        outcome_confidence: null,
        queued_at: '2026-10-28T09:01:00.000Z',
        started_at: '2026-10-28T09:01:01.000Z',
        finished_at: null,
        called_by_run_id: 'dddddddd-0000-4000-8000-000000000001',
        ...over,
      });
    run('dddddddd-0000-4000-8000-000000000001', caller.id, {
      trigger_kind: 'schedule',
      called_by_run_id: null,
      queued_at: '2026-10-28T09:00:00.000Z',
    });
    run('dddddddd-0000-4000-8000-000000000002', shared.id);
    run('dddddddd-0000-4000-8000-000000000003', theirs.id, {
      queued_at: '2026-10-28T09:02:00.000Z',
    });
    // A run of the shared agent that someone's private agent started.
    run('dddddddd-0000-4000-8000-000000000004', hiddenCaller.id, {
      trigger_kind: 'schedule',
      acting_user_id: PEOPLE.otherManager,
      called_by_run_id: null,
      status: 'done',
    });
    run('dddddddd-0000-4000-8000-000000000005', shared.id, {
      called_by_run_id: 'dddddddd-0000-4000-8000-000000000004',
      queued_at: '2026-10-28T09:05:00.000Z',
    });
    // Each child's chat, the person's own; and another workspace's run naming the same caller.
    for (const [chat, runId] of [
      ['cccccccc-0000-4000-8000-000000000002', 'dddddddd-0000-4000-8000-000000000002'],
      ['cccccccc-0000-4000-8000-000000000003', 'dddddddd-0000-4000-8000-000000000003'],
    ]) {
      db.tables.chat_conversations.push({
        id: chat,
        organization_id: ORG,
        agent_run_id: runId,
        user_id: PEOPLE.manager,
        shared_at: null,
        deleted_at: null,
      });
    }
    db.tables.chat_agent_runs.push({
      id: 'dddddddd-0000-4000-8000-000000000099',
      organization_id: OTHER_ORG,
      agent_id: 'abababab-0000-4000-8000-000000000999',
      brand_id: FOREIGN,
      trigger_kind: 'agent',
      status: 'done',
      max_share: 0.5,
      usage_share: 0.4,
      queued_at: '2026-10-28T09:03:00.000Z',
      called_by_run_id: 'dddddddd-0000-4000-8000-000000000001',
    });

    const manager = await ctxOf(PEOPLE.manager);
    const callerView = await agents.readAgent(manager, caller.id, NOW);
    expect(callerView?.recentRuns[0].calls).toEqual([
      {
        agent: 'FAQ writer',
        agentId: shared.id,
        chatId: 'cccccccc-0000-4000-8000-000000000002',
        status: 'running',
        usageShare: 0.01,
        maxShare: 0.02,
      },
      // Someone else's private agent: "An agent you can't see", with no name, chat or page.
      {
        agent: '',
        agentId: null,
        chatId: null,
        hidden: true,
        status: 'running',
        usageShare: 0.01,
        maxShare: 0.02,
      },
    ]);
    const body = JSON.stringify(callerView);
    expect(body).not.toContain('Their private');
    expect(body).not.toContain(theirs.id);
    expect(body).not.toContain('cccccccc-0000-4000-8000-000000000003');
    // A run a private agent of someone else's started: no "Called by" its name.
    const sharedRuns = await agents.listAgentRuns(manager, shared.id, 10);
    expect(sharedRuns?.map((r) => [r.triggerKind, r.calledBy])).toEqual([
      ['agent', null],
      ['agent', 'AEO Operator'],
    ]);
    expect(JSON.stringify(sharedRuns)).not.toContain('Their Operator');

    // The private agent's owner sees and names both; chats that aren't theirs stay closed.
    const owner = await agents.readAgent(await ctxOf(PEOPLE.otherManager), caller.id, NOW);
    expect(owner?.recentRuns[0].calls?.map((c) => [c.agent, c.agentId, c.chatId])).toEqual([
      ['FAQ writer', shared.id, null],
      ['Their private', theirs.id, null],
    ]);
  });

  it('gives a run whose chat was deleted no chat to open', async () => {
    const { id } = await create(PEOPLE.manager);
    db.tables.chat_agent_runs.push({
      id: 'dddddddd-0000-4000-8000-000000000002',
      organization_id: ORG,
      agent_id: id,
      agent_version: 1,
      brand_id: BRAND,
      trigger_kind: 'manual',
      acting_user_id: PEOPLE.manager,
      status: 'done',
      max_share: 0.1,
      usage_share: 0.01,
      queued_at: '2026-10-28T09:00:00.000Z',
    });
    db.tables.chat_conversations.push({
      id: 'cccccccc-0000-4000-8000-000000000010',
      organization_id: ORG,
      user_id: PEOPLE.manager,
      shared_at: null,
      agent_run_id: 'dddddddd-0000-4000-8000-000000000002',
      deleted_at: '2026-10-28T10:00:00.000Z',
    });
    const runsOf = await agents.listAgentRuns(await ctxOf(PEOPLE.manager), id, 50);
    expect(runsOf?.map((run) => run.chatId)).toEqual([null]);
  });

  it("links a run's chat only for those who can open it: its author, or anyone once shared", async () => {
    const { id } = await create(PEOPLE.manager, { visibility: 'workspace' });
    const run = (n: number) => ({
      id: `dddddddd-0000-4000-8000-00000000002${n}`,
      organization_id: ORG,
      agent_id: id,
      agent_version: 1,
      brand_id: BRAND,
      trigger_kind: 'manual',
      acting_user_id: PEOPLE.manager,
      status: 'done',
      max_share: 0.1,
      usage_share: 0.01,
      queued_at: `2026-10-28T0${n}:00:00.000Z`,
    });
    db.tables.chat_agent_runs.push(run(1), run(2));
    db.tables.chat_conversations.push(
      {
        id: 'cccccccc-0000-4000-8000-000000000021',
        organization_id: ORG,
        user_id: PEOPLE.manager,
        shared_at: null,
        agent_run_id: run(1).id,
      },
      {
        id: 'cccccccc-0000-4000-8000-000000000022',
        organization_id: ORG,
        user_id: PEOPLE.manager,
        shared_at: '2026-10-28T03:00:00.000Z',
        agent_run_id: run(2).id,
      },
    );
    const chatsFor = async (person: string) =>
      (await agents.listAgentRuns(await ctxOf(person), id, 50))?.map((r) => r.chatId);
    // Newest first: the shared chat, then the private one.
    expect(await chatsFor(PEOPLE.manager)).toEqual([
      'cccccccc-0000-4000-8000-000000000022',
      'cccccccc-0000-4000-8000-000000000021',
    ]);
    // The chat page opens only its author's own chats and shared ones: no link to a private one.
    for (const person of [PEOPLE.admin, PEOPLE.analyst]) {
      expect(await chatsFor(person)).toEqual(['cccccccc-0000-4000-8000-000000000022', null]);
    }
    const detail = await agents.readAgent(await ctxOf(PEOPLE.analyst), id, NOW);
    expect(detail?.recentRuns.map((r) => r.chatId)).toEqual([
      'cccccccc-0000-4000-8000-000000000022',
      null,
    ]);
  });

  it("gives each listed agent its last run's chat, for those who can open it (Action Center › Agents)", async () => {
    const { id } = await create(PEOPLE.manager, { visibility: 'workspace' });
    const quiet = await create(PEOPLE.manager, { name: 'Quiet one', visibility: 'workspace' });
    const run = (n: number, status: string) => ({
      id: `dddddddd-0000-4000-8000-00000000003${n}`,
      organization_id: ORG,
      agent_id: id,
      agent_version: 1,
      brand_id: BRAND,
      trigger_kind: 'schedule',
      acting_user_id: PEOPLE.manager,
      status,
      max_share: 0.1,
      usage_share: 0.01,
      queued_at: `2026-10-28T0${n}:00:00.000Z`,
    });
    // The newest run waits on someone; an older one is done.
    db.tables.chat_agent_runs.push(run(1, 'done'), run(2, 'needs_you'));
    db.tables.chat_conversations.push(
      {
        id: 'cccccccc-0000-4000-8000-000000000031',
        organization_id: ORG,
        user_id: PEOPLE.manager,
        shared_at: null,
        agent_run_id: run(1, 'done').id,
      },
      {
        id: 'cccccccc-0000-4000-8000-000000000032',
        organization_id: ORG,
        user_id: PEOPLE.manager,
        shared_at: null,
        agent_run_id: run(2, 'needs_you').id,
      },
    );
    const lastRunOf = async (person: string, agentId: string) =>
      (await agents.listAgents(await ctxOf(person), { view: 'workspace' }, NOW)).agents.find(
        (a) => a.id === agentId,
      )?.lastRun;
    expect(await lastRunOf(PEOPLE.manager, id)).toEqual({
      status: 'needs_you',
      at: '2026-10-28T02:00:00.000Z',
      chatId: 'cccccccc-0000-4000-8000-000000000032',
    });
    // Its chat is the author's own: an Admin sees the run, with no chat to open.
    expect(await lastRunOf(PEOPLE.admin, id)).toMatchObject({ status: 'needs_you', chatId: null });
    // An agent that never ran has no last run.
    expect(await lastRunOf(PEOPLE.manager, quiet.id)).toBeNull();
    // Its detail says the same.
    expect((await agents.readAgent(await ctxOf(PEOPLE.manager), id, NOW))?.lastRun).toMatchObject({
      chatId: 'cccccccc-0000-4000-8000-000000000032',
    });
  });
});

describe('brand access (Selected brands)', () => {
  /** An Admin narrows the person to these brands (BRAND-ACCESS, 00388). */
  const narrow = (userId: string, ...brandIds: string[]) => {
    db.tables.profiles.find((p) => p.id === userId)!.brand_scope = 'selected';
    db.tables.member_brands = brandIds.map((brand_id) => ({
      user_id: userId,
      organization_id: ORG,
      brand_id,
    }));
  };

  it('changes nothing while everyone has All brands', async () => {
    const ctx = await ctxOf(PEOPLE.manager);
    expect(ctx.viewer.brandAccess).toBe('all');
    expect(
      (await agents.runnableBrands(ORG, { all_brands: true }, ctx.viewer.brandAccess)).map(
        (b) => b.name,
      ),
    ).toEqual(['Brand A', 'Brand B']);
  });

  it('queues nothing on a brand Ansvisor staff stopped (00624)', async () => {
    const ctx = await ctxOf(PEOPLE.manager);
    db.tables.brands.find((b) => b.id === BRAND_2)!.staff_stopped_at = '2026-12-14T10:00:00Z';
    expect(
      (await agents.runnableBrands(ORG, { all_brands: true }, ctx.viewer.brandAccess)).map(
        (b) => b.name,
      ),
    ).toEqual(['Brand A']);
  });

  it('reads All brands as all of theirs, and refuses a brand not shared as one not found', async () => {
    narrow(PEOPLE.manager, BRAND);
    const ctx = await ctxOf(PEOPLE.manager);
    // The demo brand is everyone's to read; nothing runs on it.
    expect(ctx.viewer.brandAccess).toEqual([BRAND, DEMO]);
    expect(
      (await agents.runnableBrands(ORG, { all_brands: true }, ctx.viewer.brandAccess)).map(
        (b) => b.name,
      ),
    ).toEqual(['Brand A']);
    expect(
      await agents.createAgent(ctx, input({ scope: { brand_ids: [BRAND_2] } }), NOW),
    ).toMatchObject({ ok: false, refusal: { code: 'brand_not_found' } });
    // Their own agent on All brands is theirs to see, naming their brands only (Brand B never).
    const own = await create(PEOPLE.manager, { scope: { all_brands: true } });
    const detail = await agents.readAgent(await ctxOf(PEOPLE.manager), own.id, NOW);
    expect(detail?.brands.map((b) => b.name)).toEqual(['Brand A', 'Demo']);
    expect(detail?.scope).toEqual({ allBrands: true, brands: ['Brand A', 'Demo'] });
  });

  it("holds an Admin's Resume to the brands its owner may use, connections included", async () => {
    const agent = await create(PEOPLE.manager, {
      scope: { all_brands: true },
      skills: ['publish'],
    });
    // Brand A sends pages to WordPress; Brand B has no CMS.
    db.tables.brand_cms_connections = [
      { brand_id: BRAND, provider: 'wordpress', status: 'connected' },
    ];
    const manager = await ctxOf(PEOPLE.manager);
    expect(await agents.changeAgentState(manager, agent.id, 'activate', NOW)).toMatchObject({
      ok: true,
    });
    expect(await agents.changeAgentState(manager, agent.id, 'pause', NOW)).toMatchObject({
      ok: true,
    });
    const admin = await ctxOf(PEOPLE.admin);
    // Its runs act as the Manager, who has All brands: Brand B would lack the CMS.
    expect(await agents.changeAgentState(admin, agent.id, 'resume', NOW)).toMatchObject({
      ok: false,
      refusal: { code: 'connection_missing' },
    });
    // Narrowed to Brand A, the owner's brands all have it: the Admin's own don't count.
    narrow(PEOPLE.manager, BRAND);
    expect(await agents.changeAgentState(admin, agent.id, 'resume', NOW)).toMatchObject({
      ok: true,
    });
    expect(await agents.changeAgentState(admin, agent.id, 'pause', NOW)).toMatchObject({
      ok: true,
    });
    // None of its brands left to the owner: nothing to run on.
    narrow(PEOPLE.manager);
    expect(await agents.changeAgentState(admin, agent.id, 'resume', NOW)).toMatchObject({
      ok: false,
      refusal: { code: 'no_brand' },
    });
  });

  it('hides the agents, runs and brand names they may not see', async () => {
    const shared = await create(PEOPLE.otherManager, {
      name: 'On both',
      visibility: 'workspace',
      scope: { brand_ids: [BRAND, BRAND_2] },
    });
    const mine = await create(PEOPLE.manager, { visibility: 'workspace' });
    const run = (n: number, brandId: string | null) => ({
      id: `dddddddd-0000-4000-8000-00000000003${n}`,
      organization_id: ORG,
      agent_id: mine.id,
      agent_version: 1,
      brand_id: brandId,
      trigger_kind: 'manual',
      acting_user_id: PEOPLE.manager,
      status: 'done',
      max_share: 0.1,
      usage_share: 0.01,
      queued_at: `2026-10-28T0${n}:00:00.000Z`,
    });
    // Runs from before they were narrowed: on Brand B, and on a brand since deleted.
    db.tables.chat_agent_runs.push(run(1, BRAND), run(2, BRAND_2), run(3, null));
    expect(await agents.listAgentRuns(await ctxOf(PEOPLE.manager), mine.id, 50)).toHaveLength(3);

    narrow(PEOPLE.manager, BRAND);
    const ctx = await ctxOf(PEOPLE.manager);
    const list = await agents.listAgents(ctx, { view: 'workspace' }, NOW);
    expect(list.agents.map((a) => a.id)).not.toContain(shared.id);
    expect(await agents.readAgent(ctx, shared.id, NOW)).toBeNull();
    const runsSeen = await agents.listAgentRuns(ctx, mine.id, 50);
    expect(runsSeen?.map((r) => r.brand)).toEqual(['Brand A']);
    // An Admin still sees all of it.
    const admin = await ctxOf(PEOPLE.admin);
    expect(await agents.readAgent(admin, shared.id, NOW)).not.toBeNull();
    expect(await agents.listAgentRuns(admin, mine.id, 50)).toHaveLength(3);
  });
});

describe('the demo brand’s sample agents (00475)', () => {
  const DEMO_AGENT = '88888888-8888-4888-8888-000000000475';
  beforeEach(() => {
    db.tables.chat_agents.push({
      id: DEMO_AGENT,
      organization_id: ORG,
      name: 'Brewline visibility watch',
      status: 'active',
      paused_reason: null,
      owner_id: PEOPLE.admin,
      visibility: 'workspace',
      version: 1,
      fail_count: 0,
      max_run_share: 0.1,
      max_month_share: null,
      created_by: PEOPLE.admin,
      created_at: NOW.toISOString(),
      updated_at: NOW.toISOString(),
      activated_at: NOW.toISOString(),
      archived_at: null,
      demo_brand_id: DEMO,
    });
    db.tables.chat_agent_versions.push({
      agent_id: DEMO_AGENT,
      version: 1,
      skill_ids: ['report'],
      instructions: null,
      mode: 'auto',
      connections: [],
      model: 'auto',
      effort: 'normal',
      scope: { brand_ids: [DEMO] },
      notify_user_ids: [],
      followup_days: 14,
      created_at: NOW.toISOString(),
    });
  });

  it('shows one, but never changes, runs or copies it: the plans instead', async () => {
    const admin = await ctxOf(PEOPLE.admin);
    for (const act of ['edit', 'pause', 'archive', 'duplicate', 'run', 'takeOver'] as const) {
      expect(await agents.agentForAct(admin, DEMO_AGENT, act), act).toMatchObject({
        ok: false,
        refusal: { status: 402, code: 'demo_brand' },
      });
    }
    expect(await agents.changeAgentState(admin, DEMO_AGENT, 'pause')).toMatchObject({
      ok: false,
      refusal: { code: 'demo_brand' },
    });
    expect(rows('chat_agents').find((a) => a.id === DEMO_AGENT)).toMatchObject({
      status: 'active',
    });
    expect(await agents.readAgent(admin, DEMO_AGENT, NOW)).not.toBeNull();
  });

  it('leaves it out of the plan’s active agents and of what may run', async () => {
    db.tables.organizations[0] = { ...db.tables.organizations[0], plan: 'starter' };
    const manager = await ctxOf(PEOPLE.manager);
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await create(PEOPLE.manager, { name: `Agent ${i}` })).id);
    // Five of Starter's five, with the demo's agent active beside them.
    for (const id of ids)
      expect((await agents.changeAgentState(manager, id, 'activate')).ok).toBe(true);

    const workspace = await agents.listAgents(manager, { view: 'workspace' }, NOW);
    expect(workspace.agents.map((a) => a.name)).toContain('Brewline visibility watch');
    expect(workspace).toMatchObject({ active: 5, activeInWorkspace: 5, activeLimit: 5 });
    expect((await agents.runnableAgents(manager)).map((a) => a.row.id)).not.toContain(DEMO_AGENT);
  });

  it('never lets Can call name it, not even one stored before: the save is refused', async () => {
    const admin = await ctxOf(PEOPLE.admin);
    const named = await agents.createAgent(
      admin,
      input({ name: 'Caller', canCall: [DEMO_AGENT] }),
      NOW,
    );
    expect(named).toMatchObject({
      ok: false,
      refusal: {
        status: 400,
        code: 'demo_agent',
        message: expect.stringContaining('sample agent of the demo brand'),
      },
    });
    expect(rows('chat_agents').map((a) => a.name)).not.toContain('Caller');

    // One a Can call stored before (picked when nothing refused it): a change keeping it is refused.
    const faq = (await create(PEOPLE.admin, { name: 'FAQ writer' })).id;
    const caller = await create(PEOPLE.admin, { name: 'Weekly report' });
    rows('chat_agent_versions').find((v) => v.agent_id === caller.id)!.can_call = [DEMO_AGENT];
    expect(
      await agents.updateAgent(
        admin,
        caller.id,
        updateAgentInput.parse({ canCall: [DEMO_AGENT, faq], expectedVersion: 1 }),
        NOW,
      ),
    ).toMatchObject({ ok: false, refusal: { code: 'demo_agent' } });
    expect(rows('chat_agent_versions').filter((v) => v.agent_id === caller.id)).toHaveLength(1);
    // Taking it out saves.
    expect(
      await agents.updateAgent(
        admin,
        caller.id,
        updateAgentInput.parse({ canCall: [], expectedVersion: 1 }),
        NOW,
      ),
    ).toMatchObject({ ok: true });
  });
});

// ─── The AEO Operator (AEO Operator plan §4.2, §4.5; PR 4) ──────────────────

describe('the AEO Operator', () => {
  beforeEach(() => {
    vi.stubEnv('CHAT_AGENTIC', 'true');
    vi.stubEnv('CHAT_AGENTIC_ORGS', '');
    vi.stubEnv('CHAT_OPERATOR', 'true');
    vi.stubEnv('CHAT_OPERATOR_ORGS', '');
  });
  const operator = (over: Record<string, unknown> = {}) => ({
    name: 'AEO Operator',
    skills: ['operator'],
    ...over,
  });
  const refusalOf = async (userId: string, over: Record<string, unknown>) => {
    const result = await agents.createAgent(await ctxOf(userId), input(operator(over)), NOW);
    return result.ok ? 'ok' : result.refusal.code;
  };
  const versionRow = (id: string) =>
    rows('chat_agent_versions').find(
      (v) => v.agent_id === id && v.version === agentRow(id).version,
    )!;

  it('makes an Operator of /operator alone: its kind, a 5% daily budget and its settings', async () => {
    const made = await create(PEOPLE.manager, operator({ operator: { maxRuns: 3 } }));
    expect(agentRow(made.id)).toMatchObject({
      kind: 'operator',
      visibility: 'private',
      // Its daily budget: 5% by default, never the workspace's per-run default (10%).
      max_run_share: 0.05,
      status: 'draft',
    });
    expect(versionRow(made.id)).toMatchObject({
      skill_ids: ['operator'],
      operator_json: { allowed: null, include_workspace: false, max_runs: 3, ask_first: true },
    });
    // Settings left out: the defaults, 5 a day.
    const plain = await create(
      PEOPLE.manager,
      operator({ name: 'Operator 2', scope: { brand_ids: [BRAND_2] } }),
    );
    expect(versionRow(plain.id).operator_json).toMatchObject({ max_runs: 5 });
    // Its budget may be set within 1–10%.
    const seven = await create(PEOPLE.manager, operator({ name: 'Operator 3', maxRunShare: 0.07 }));
    expect(agentRow(seven.id).max_run_share).toBe(0.07);
    // Any other agent stays an agent, with no Operator settings.
    const agent = await create(PEOPLE.manager);
    expect(agentRow(agent.id).kind ?? 'agent').toBe('agent');
    expect(versionRow(agent.id).operator_json).toBeUndefined();
  });

  it('refuses an Operator that isn’t one brand, private, 1–10% and without Can call, or isn’t alone', async () => {
    expect(await refusalOf(PEOPLE.manager, { scope: { brand_ids: [BRAND, BRAND_2] } })).toBe(
      'operator_scope',
    );
    expect(await refusalOf(PEOPLE.manager, { scope: { all_brands: true } })).toBe('operator_scope');
    expect(await refusalOf(PEOPLE.admin, { visibility: 'workspace' })).toBe('operator_visibility');
    expect(await refusalOf(PEOPLE.manager, { maxRunShare: 0.2 })).toBe('operator_budget');
    expect(await refusalOf(PEOPLE.manager, { skills: ['operator', 'faq'] })).toBe(
      'operator_skills',
    );
    // An Operator's settings on another agent.
    expect(await refusalOf(PEOPLE.manager, { skills: ['winback'], operator: {} })).toBe(
      'operator_skills',
    );
    const callee = await create(PEOPLE.manager, { name: 'Callee' });
    expect(await refusalOf(PEOPLE.manager, { canCall: [callee.id] })).toBe('operator_can_call');
    expect(rows('chat_agents').map((a) => a.name)).toEqual(['Callee']);
  });

  it('is Growth and up (operatorDenial), and nothing while CHAT_OPERATOR is off for the workspace', async () => {
    db.tables.organizations[0].plan = 'starter';
    const starter = await agents.createAgent(await ctxOf(PEOPLE.admin), input(operator()), NOW);
    expect(starter).toMatchObject({
      ok: false,
      refusal: {
        kind: 'denied',
        code: 'plan_locked',
        asked: 'operator',
        denial: { needsPlan: 'Growth' },
      },
    });
    db.tables.organizations[0].plan = 'growth';
    vi.stubEnv('CHAT_OPERATOR', '');
    expect(await refusalOf(PEOPLE.manager, {})).toBe('operator_off');
    vi.stubEnv('CHAT_OPERATOR', 'true');
    vi.stubEnv('CHAT_OPERATOR_ORGS', OTHER_ORG);
    expect(await refusalOf(PEOPLE.manager, {})).toBe('operator_off');
    vi.stubEnv('CHAT_OPERATOR_ORGS', ORG);
    expect(await refusalOf(PEOPLE.manager, {})).toBe('ok');
  });

  it('keeps its kind and its shape on a change; its settings make a new version', async () => {
    const op = await create(PEOPLE.manager, operator());
    const agent = await create(PEOPLE.manager, { name: 'Win back' });
    const ctx = await ctxOf(PEOPLE.manager);
    const change = async (id: string, patch: Record<string, unknown>) => {
      const result = await agents.updateAgent(ctx, id, updateAgentInput.parse(patch), NOW);
      return result.ok ? 'ok' : result.refusal.code;
    };
    // Never an agent made an Operator, or an Operator made an agent.
    expect(await change(agent.id, { skills: ['operator'] })).toBe('operator_kind');
    expect(await change(op.id, { skills: ['winback'] })).toBe('operator_kind');
    expect(await change(op.id, { skills: ['operator', 'faq'] })).toBe('operator_skills');
    expect(await change(agent.id, { operator: { maxRuns: 2 } })).toBe('operator_skills');
    // An Operator's shape: one brand, private, 1–10%.
    expect(await change(op.id, { scope: { brand_ids: [BRAND, BRAND_2] } })).toBe('operator_scope');
    expect(await change(op.id, { maxRunShare: 0.12 })).toBe('operator_budget');
    expect(await change(op.id, { visibility: 'workspace' })).toBe('operator_visibility');
    expect(agentRow(op.id).version).toBe(1);
    // Its settings: a new version; its budget: on the agent.
    expect(await change(op.id, { operator: { maxRuns: 8, includeWorkspace: true } })).toBe('ok');
    expect(agentRow(op.id).version).toBe(2);
    expect(versionRow(op.id).operator_json).toMatchObject({ max_runs: 8, include_workspace: true });
    expect(await change(op.id, { maxRunShare: 0.1 })).toBe('ok');
    expect(agentRow(op.id)).toMatchObject({ max_run_share: 0.1, kind: 'operator' });
  });

  it('turns on one Operator a brand, and never names the one that is on', async () => {
    const admin = await ctxOf(PEOPLE.admin);
    const mine = await create(PEOPLE.manager, operator());
    const theirs = await create(PEOPLE.admin, operator({ name: 'Admin Operator' }));
    const other = await create(
      PEOPLE.admin,
      operator({ name: 'B', scope: { brand_ids: [BRAND_2] } }),
    );
    expect(await agents.changeAgentState(admin, theirs.id, 'activate', NOW)).toMatchObject({
      ok: true,
    });
    const second = await agents.changeAgentState(
      await ctxOf(PEOPLE.manager),
      mine.id,
      'activate',
      NOW,
    );
    expect(second).toMatchObject({ ok: false, refusal: { code: 'operator_taken' } });
    expect(JSON.stringify(second)).not.toContain('Admin Operator');
    // Another brand's is fine; once the first is paused, the brand is free.
    expect(await agents.changeAgentState(admin, other.id, 'activate', NOW)).toMatchObject({
      ok: true,
    });
    await agents.changeAgentState(admin, theirs.id, 'pause', NOW);
    expect(
      await agents.changeAgentState(await ctxOf(PEOPLE.manager), mine.id, 'activate', NOW),
    ).toMatchObject({ ok: true });
    // Moving one that is on to a brand that has one: refused too.
    const moved = await agents.updateAgent(
      await ctxOf(PEOPLE.admin),
      other.id,
      updateAgentInput.parse({ scope: { brand_ids: [BRAND] } }),
      NOW,
    );
    expect(moved).toMatchObject({ ok: false, refusal: { code: 'operator_taken' } });
    // Resume, too.
    expect(await agents.changeAgentState(admin, theirs.id, 'resume', NOW)).toMatchObject({
      ok: false,
      refusal: { code: 'operator_taken' },
    });
  });

  it('won’t run (runChecks) below Growth, nor with CHAT_OPERATOR off; never on one action', async () => {
    const op = await create(PEOPLE.admin, operator());
    const admin = await ctxOf(PEOPLE.admin);
    expect(await agents.changeAgentState(admin, op.id, 'activate', NOW)).toMatchObject({
      ok: true,
    });
    const loaded = (await agents.loadAgent(ORG, op.id))!;
    expect(await agents.runChecks(admin, loaded, 'admin', [])).toBeNull();
    db.tables.organizations[0].plan = 'starter';
    // A plan gate: the driver pauses a triggered Operator for it (plan).
    expect(await agents.runChecks(await ctxOf(PEOPLE.admin), loaded, 'admin', [])).toMatchObject({
      ok: false,
      refusal: { kind: 'denied', code: 'plan_locked', asked: 'operator' },
    });
    db.tables.organizations[0].plan = 'growth';
    vi.stubEnv('CHAT_OPERATOR', '');
    expect(await agents.runChecks(admin, loaded, 'admin', [])).toMatchObject({
      ok: false,
      refusal: { code: 'operator_off' },
    });
    vi.stubEnv('CHAT_OPERATOR', 'true');
    db.tables.actions = [
      {
        id: 'acacacac-0000-4000-8000-000000000001',
        brand_id: BRAND,
        status: 'new',
        deleted_at: null,
      },
    ];
    expect(
      await runs.runAgentOnAction(admin, op.id, 'acacacac-0000-4000-8000-000000000001', NOW, null),
    ).toMatchObject({ ok: false, refusal: { code: 'operator_action' } });
  });

  it('is never named in another agent’s Can call', async () => {
    const op = await create(PEOPLE.manager, operator());
    const result = await agents.createAgent(
      await ctxOf(PEOPLE.manager),
      input({ name: 'Caller', canCall: [op.id] }),
      NOW,
    );
    expect(result).toMatchObject({ ok: false, refusal: { code: 'agent_not_found' } });
  });

  it('reads today’s plan for its card and its page, never naming an agent the person can’t see', async () => {
    const op = await create(PEOPLE.manager, operator());
    const mine = await create(PEOPLE.manager, { name: 'Mine' });
    const theirs = await create(PEOPLE.otherManager, { name: 'Their private' });
    const plan = (id: string, day: string, status: string, over: Record<string, unknown> = {}) => ({
      id,
      organization_id: ORG,
      agent_id: op.id,
      run_id: `run-${id}`,
      brand_id: BRAND,
      plan_day: day,
      status,
      budget_share: 0.05,
      planned_share: 0.04,
      items: [],
      passed: [],
      created_at: `${day}T07:00:00.000Z`,
      ...over,
    });
    const childRun = (id: string, agentId: string, status: string, usage: number) => ({
      id,
      organization_id: ORG,
      agent_id: agentId,
      brand_id: BRAND,
      called_by_run_id: 'run-p1',
      status,
      usage_share: usage,
    });
    db.tables.chat_agent_plans = [
      plan('p0', '2026-10-28', 'declined'),
      plan('p1', '2026-10-29', 'dispatched', {
        items: [
          {
            agent_id: mine.id,
            share: 0.02,
            cost: 0.012,
            value: 5,
            reasons: [
              { code: 'open_actions', category: 'recover', count: 3 },
              { code: 'never_ran' },
            ],
            child_run_id: 'c1',
          },
          {
            agent_id: theirs.id,
            share: 0.02,
            cost: 0.01,
            value: 3,
            reasons: [],
            child_run_id: 'c2',
          },
          {
            agent_id: mine.id,
            share: 0.01,
            cost: 0.01,
            value: 1,
            reasons: [],
            child_run_id: null,
            skipped: 'busy',
          },
        ],
      }),
      // Another workspace's plan for the same agent id names nothing here.
      {
        ...plan('px', '2026-10-29', 'proposed'),
        organization_id: OTHER_ORG,
        created_at: '2026-10-29T09:00:00.000Z',
      },
    ];
    db.tables.chat_agent_runs = [
      ...rows('chat_agent_runs'),
      {
        id: 'run-p1',
        organization_id: ORG,
        agent_id: op.id,
        brand_id: BRAND,
        status: 'done',
        usage_share: 0.002,
      },
      childRun('c1', mine.id, 'done', 0.011),
      childRun('c2', theirs.id, 'running', 0.004),
    ];
    const manager = await ctxOf(PEOPLE.manager);
    const list = await agents.listAgents(manager, { view: 'mine' }, NOW);
    expect(list.agents.find((a) => a.id === op.id)?.operator).toEqual({
      today: { state: 'approved', agents: 3, started: 2, done: 1 },
    });
    expect(list.agents.find((a) => a.id === mine.id)?.operator).toBeUndefined();

    const page = (await agents.readAgent(manager, op.id, NOW))!;
    expect(page.settings?.operator).toEqual({ allowed: null, includeWorkspace: false, maxRuns: 5 });
    expect(page.operator).toEqual({ today: { state: 'approved', agents: 3, started: 2, done: 1 } });
    const today = page.operatorDay!.today!;
    expect(page.operatorDay!.day).toBe('2026-10-29');
    expect(today).toMatchObject({ state: 'approved', budgetShare: 0.05 });
    expect(today.usedShare).toBeCloseTo(0.017);
    expect(today.items).toEqual([
      {
        agentId: mine.id,
        agent: 'Mine',
        reasons: [{ code: 'open_actions', category: 'recover', count: 3 }, { code: 'never_ran' }],
        share: 0.02,
        cost: 0.012,
        status: 'done',
        skipped: null,
        usageShare: 0.011,
        chatId: null,
      },
      // Another manager's private agent: never named.
      expect.objectContaining({ agentId: null, agent: '', hidden: true, status: 'running' }),
      expect.objectContaining({ agentId: mine.id, status: null, skipped: 'busy' }),
    ]);
    expect(page.operatorDay!.history.map((h) => [h.day, h.state, h.agents])).toEqual([
      ['2026-10-29', 'approved', 2],
      ['2026-10-28', 'skipped', 0],
    ]);
    // Any other agent has no Operator page.
    expect((await agents.readAgent(manager, mine.id, NOW))!.operatorDay).toBeUndefined();
  });

  it('copies an Operator as an Operator draft, with its settings', async () => {
    const op = await create(PEOPLE.admin, operator({ operator: { maxRuns: 4 } }));
    const copy = await agents.duplicateAgent(await ctxOf(PEOPLE.admin), op.id, NOW);
    if (!copy.ok) throw new Error(JSON.stringify(copy.refusal));
    expect(agentRow(copy.value.id)).toMatchObject({ kind: 'operator', status: 'draft' });
    expect(versionRow(copy.value.id).operator_json).toMatchObject({ max_runs: 4 });
  });
});
